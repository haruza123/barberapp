import * as LocalAuthentication from 'expo-local-authentication';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { supabase } from '../config/supabase';
import { pinVault } from './pinVault';

const STORAGE_KEY_BIOMETRIC_ENABLED = '@barberease_biometric_enabled';
const STORAGE_KEY_LOCK_STATE = '@barberease_quick_lock_state';

/** Hasil pemeriksaan PIN. 'locked' = terlalu banyak salah, tunggu beberapa menit. */
export type PinCheck = 'ok' | 'wrong' | 'locked' | 'no_pin';

const isSixDigits = (pin: string) => /^\d{6}$/.test(pin || '');

class BiometricService {
  /**
   * Cek apakah perangkat mendukung autentikasi biometrik (sidik jari / wajah)
   */
  async isHardwareSupported(): Promise<boolean> {
    try {
      // Web/desktop tidak punya sensor yang bisa dipanggil dari sini: kunci layar memakai PIN.
      if (Platform.OS === 'web') return false;
      const hasHardware = await LocalAuthentication.hasHardwareAsync();
      const isEnrolled = await LocalAuthentication.isEnrolledAsync();
      return hasHardware && isEnrolled;
    } catch {
      return false;
    }
  }

  /**
   * Dapatkan jenis biometrik yang didukung (Sidik Jari / Face ID)
   */
  async getBiometricTypeName(): Promise<string> {
    try {
      if (Platform.OS === 'web') return 'Sidik Jari / Windows Hello';
      const types = await LocalAuthentication.supportedAuthenticationTypesAsync();
      if (types.includes(LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION)) {
        return 'Pengenalan Wajah (Face Unlock)';
      }
      if (types.includes(LocalAuthentication.AuthenticationType.FINGERPRINT)) {
        return 'Sidik Jari (Fingerprint)';
      }
      if (types.includes(LocalAuthentication.AuthenticationType.IRIS)) {
        return 'Pemindai Iris Mata';
      }
      return 'Biometrik';
    } catch {
      return 'Sidik Jari';
    }
  }

  /**
   * Cek apakah pengguna sudah mengaktifkan biometrik di aplikasi
   */
  async isBiometricEnabled(): Promise<boolean> {
    try {
      const val = await AsyncStorage.getItem(STORAGE_KEY_BIOMETRIC_ENABLED);
      return val === 'true';
    } catch {
      return false;
    }
  }

  /**
   * Aktifkan atau nonaktifkan biometrik
   */
  async setBiometricEnabled(enabled: boolean): Promise<void> {
    await AsyncStorage.setItem(STORAGE_KEY_BIOMETRIC_ENABLED, enabled ? 'true' : 'false');
  }

  /**
   * Simpan PIN 6 digit milik pengguna yang sedang login.
   * PIN di-hash di server (RPC set_staff_pin); perlu koneksi internet.
   */
  async savePin(pin: string, userId?: string): Promise<{ success: boolean; message: string }> {
    if (!isSixDigits(pin)) return { success: false, message: 'PIN harus terdiri dari 6 angka.' };
    if (!userId) return { success: false, message: 'Sesi login tidak ditemukan.' };
    try {
      const { error } = await supabase.rpc('set_staff_pin', { p_staff_id: userId, p_pin: pin });
      if (error) return { success: false, message: error.message };
      await pinVault.remember(userId, pin);
      return { success: true, message: 'PIN berhasil disimpan.' };
    } catch (err: any) {
      return { success: false, message: err?.message || 'Gagal menyimpan PIN. Periksa koneksi internet.' };
    }
  }

  /**
   * Cek apakah PIN sudah dibuat. Server yang menentukan; saat offline memakai salinan lokal.
   */
  async hasPin(userId?: string): Promise<boolean> {
    if (!userId) return false;
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('has_pin')
        .eq('id', userId)
        .maybeSingle();
      if (!error && data) return data.has_pin === true;
    } catch {
      // offline: lanjut ke salinan lokal
    }
    return pinVault.has(userId);
  }

  /**
   * Verifikasi PIN. Server yang menentukan dan membatasi percobaan (5 kali salah = terkunci
   * 5 menit). Salinan lokal hanya dipakai bila server tidak terjangkau.
   */
  async verifyPin(inputPin: string, userId?: string): Promise<PinCheck> {
    if (!userId || !isSixDigits(inputPin)) return 'wrong';
    try {
      const { data, error } = await supabase.rpc('verify_staff_pin', { p_staff_id: userId, p_pin: inputPin });
      if (!error && typeof data === 'string') {
        if (data === 'ok') {
          await pinVault.remember(userId, inputPin);
          return 'ok';
        }
        if (data === 'no_pin') {
          await pinVault.forget(userId);
          return 'no_pin';
        }
        if (data === 'locked') return 'locked';
        return 'wrong';
      }
    } catch {
      // offline: lanjut ke salinan lokal
    }
    return (await pinVault.matches(userId, inputPin)) ? 'ok' : 'wrong';
  }

  /**
   * Owner mengatur PIN untuk karyawan / kasir tertentu
   */
  async setStaffPin(staffId: string, newPin: string): Promise<{ success: boolean; message: string }> {
    try {
      if (!isSixDigits(newPin)) {
        return { success: false, message: 'PIN harus terdiri dari 6 angka numerik.' };
      }
      const { error } = await supabase.rpc('set_staff_pin', { p_staff_id: staffId, p_pin: newPin });
      if (error) throw error;
      return { success: true, message: 'PIN staf berhasil diperbarui.' };
    } catch (err: any) {
      return { success: false, message: err?.message || 'Gagal menyimpan PIN staf.' };
    }
  }

  /**
   * Owner menghapus PIN karyawan (reset)
   */
  async clearStaffPin(staffId: string): Promise<boolean> {
    try {
      const { error } = await supabase.rpc('clear_staff_pin', { p_staff_id: staffId });
      return !error;
    } catch {
      return false;
    }
  }

  /**
   * Hapus PIN & data biometrik dari perangkat ini (misal saat logout permanen)
   */
  async clearCredentials(userId?: string): Promise<void> {
    try {
      await pinVault.forget(userId);
      await AsyncStorage.removeItem(STORAGE_KEY_BIOMETRIC_ENABLED);
      await AsyncStorage.removeItem(STORAGE_KEY_LOCK_STATE);
    } catch {
      // non-blocking
    }
  }

  /**
   * Panggil sensor biometrik (sidik jari / wajah)
   */
  async authenticateBiometric(promptMessage = 'Sentuh sensor sidik jari untuk masuk'): Promise<boolean> {
    try {
      if (Platform.OS === 'web') return false;
      const result = await LocalAuthentication.authenticateAsync({
        promptMessage,
        cancelLabel: 'Batal',
        fallbackLabel: 'Gunakan PIN',
        disableDeviceFallback: false,
      });
      return result.success;
    } catch {
      return false;
    }
  }
}

export const biometricService = new BiometricService();
