import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';

// Salinan lokal PIN, hanya dipakai saat server tidak terjangkau (kasir offline).
// Android/iOS: tersimpan terenkripsi di Keystore/Keychain lewat SecureStore.
// Web/desktop: SecureStore tidak tersedia, jadi yang disimpan hanya hash bergaram.

const LEGACY_PLAINTEXT_KEY = '@barberease_user_pin';
const WEB_PREFIX = '@barberease_pin_verifier_';

const nativeKey = (userId: string) => `barberease_pin_${userId.replace(/[^A-Za-z0-9._-]/g, '_')}`;

const subtle = (): SubtleCrypto | null => {
  const c = (globalThis as any).crypto;
  return c && c.subtle ? (c.subtle as SubtleCrypto) : null;
};

const toHex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

async function webHash(salt: string, pin: string): Promise<string | null> {
  const s = subtle();
  if (!s) return null;
  const digest = await s.digest('SHA-256', new TextEncoder().encode(`${salt}:${pin}`));
  return toHex(new Uint8Array(digest));
}

export const pinVault = {
  async remember(userId: string, pin: string): Promise<void> {
    try {
      await AsyncStorage.removeItem(LEGACY_PLAINTEXT_KEY);
      if (Platform.OS !== 'web') {
        await SecureStore.setItemAsync(nativeKey(userId), pin);
        return;
      }
      const saltBytes = new Uint8Array(16);
      (globalThis as any).crypto.getRandomValues(saltBytes);
      const salt = toHex(saltBytes);
      const hash = await webHash(salt, pin);
      if (hash) await AsyncStorage.setItem(`${WEB_PREFIX}${userId}`, `${salt}:${hash}`);
    } catch {
      // Tanpa salinan lokal, verifikasi tetap jalan saat online.
    }
  },

  async has(userId: string): Promise<boolean> {
    try {
      if (Platform.OS !== 'web') return (await SecureStore.getItemAsync(nativeKey(userId))) !== null;
      return (await AsyncStorage.getItem(`${WEB_PREFIX}${userId}`)) !== null;
    } catch {
      return false;
    }
  },

  async matches(userId: string, pin: string): Promise<boolean> {
    try {
      if (Platform.OS !== 'web') return (await SecureStore.getItemAsync(nativeKey(userId))) === pin;
      const stored = await AsyncStorage.getItem(`${WEB_PREFIX}${userId}`);
      if (!stored) return false;
      const [salt, hash] = stored.split(':');
      return (await webHash(salt, pin)) === hash;
    } catch {
      return false;
    }
  },

  async forget(userId?: string): Promise<void> {
    try {
      await AsyncStorage.removeItem(LEGACY_PLAINTEXT_KEY);
      if (!userId) return;
      if (Platform.OS !== 'web') await SecureStore.deleteItemAsync(nativeKey(userId));
      else await AsyncStorage.removeItem(`${WEB_PREFIX}${userId}`);
    } catch {
      // non-blocking
    }
  },
};
