import React, { useState, useEffect } from 'react';
import {
  View,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  Platform,
  Switch,
  TextInput,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Text, ActivityIndicator } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import * as Print from 'expo-print';
import { printHtmlOnWeb } from '../../utils/printHtml';
import { useAuth } from '../../context/AuthContext';
import { useAppTheme } from '../../context/ThemeContext';
import { CURRENCIES, CurrencyCode, formatRupiah } from '../../constants/theme';
import { supabase } from '../../config/supabase';
import { FONTS, TYPE } from '../../constants/typography';
import {
  Sheet,
  FormField,
  IconTile,
  AppDownloadModal,
  BarberPoleStripe,
  OpeningShiftModal,
  ClosingShiftModal,
} from '../../components';
import { soundService } from '../../utils/sound';
import { cfdService } from '../../utils/cfdChannel';
import { biometricService } from '../../services/biometricService';
import { backupService } from '../../services/backupService';
import { PairedPrinter, printerService } from '../../services/printerService';
import { BiometricPinLockModal } from '../../components/BiometricPinLockModal';

export const SettingsScreen: React.FC = () => {
  const { user, outlet, logout } = useAuth();
  const { colors, mode, setMode, currency, language, setLocale } = useAppTheme();
  const isEn = language === 'en';
  const navigation = useNavigation<any>();

  // Modals
  const [resetPwVisible, setResetPwVisible] = useState(false);
  const [currencySheetOpen, setCurrencySheetOpen] = useState(false);
  const [downloadModalOpen, setDownloadModalOpen] = useState(false);
  const [openingShiftOpen, setOpeningShiftOpen] = useState(false);
  const [closingShiftOpen, setClosingShiftOpen] = useState(false);
  const [bepModalOpen, setBepModalOpen] = useState(false);
  const [barberTargetModalOpen, setBarberTargetModalOpen] = useState(false);

  // Biometrics & PIN State
  const [biometricEnabled, setBiometricEnabled] = useState(false);
  const [biometricHardware, setBiometricHardware] = useState(false);
  const [hasPin, setHasPin] = useState(false);
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [newPinInput, setNewPinInput] = useState('');
  const [lockModalOpen, setLockModalOpen] = useState(false);

  // Backup State
  const [backingUp, setBackingUp] = useState(false);
  const [lastBackupDate, setLastBackupDate] = useState<string | null>(null);

  // Settings State
  const [printerSize, setPrinterSize] = useState<'58mm' | '80mm'>('58mm');
  const [autoPrint, setAutoPrint] = useState(false);
  const [btPrinter, setBtPrinter] = useState<PairedPrinter | null>(null);
  const [btDevices, setBtDevices] = useState<PairedPrinter[] | null>(null);
  const [btBusy, setBtBusy] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(soundService.isEnabled());
  const [dailyTargetInput, setDailyTargetInput] = useState('8');
  const [dailyTarget, setDailyTarget] = useState(8);

  // Fixed Costs / BEP for Owner
  const [rentCost, setRentCost] = useState('0');
  const [utilityCost, setUtilityCost] = useState('0');
  const [salaryCost, setSalaryCost] = useState('0');
  const [savingBep, setSavingBep] = useState(false);

  // Password reset state
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPw, setSavingPw] = useState(false);

  useEffect(() => {
    // Load printer size
    AsyncStorage.getItem('@barberease_printer_paper_size').then((val) => {
      if (val === '80mm' || val === '58mm') setPrinterSize(val);
    });

    printerService.getSaved().then(setBtPrinter);

    // Load auto print
    AsyncStorage.getItem('@barberease_auto_print_receipt').then((val) => {
      if (val !== null) setAutoPrint(val === 'true');
    });

    // Load barber target
    if (user?.id) {
      AsyncStorage.getItem(`@barberease_daily_cuts_target_${user.id}`).then((val) => {
        if (val) {
          setDailyTarget(parseInt(val, 10) || 8);
          setDailyTargetInput(val);
        }
      });
    }

    // Load fixed costs for owner
    if (user?.outlet_id && user?.role === 'owner') {
      AsyncStorage.getItem(`@barberease_fixed_costs_${user.outlet_id}`).then((raw) => {
        if (raw) {
          try {
            const parsed = JSON.parse(raw);
            setRentCost(String(parsed.rent || 0));
            setUtilityCost(String(parsed.utility || 0));
            setSalaryCost(String(parsed.salary || 0));
          } catch {
            // ignore
          }
        }
      });
    }

    setSoundEnabled(soundService.isEnabled());

    // Load biometrics, PIN, and backup timestamp
    biometricService.isHardwareSupported().then(setBiometricHardware);
    biometricService.isBiometricEnabled().then(setBiometricEnabled);
    biometricService.hasPin(user?.id).then(setHasPin);
    backupService.getLastBackupTimestamp().then(setLastBackupDate);
  }, [user?.id, user?.outlet_id, user?.role]);

  const handleToggleBiometric = async (val: boolean) => {
    if (val && !hasPin) {
      Alert.alert('Perhatian', 'Harap atur PIN 6 Digit terlebih dahulu sebagai metode cadangan sidik jari.');
      setPinModalOpen(true);
      return;
    }
    setBiometricEnabled(val);
    await biometricService.setBiometricEnabled(val);
    soundService.playCartAdd();
  };

  const handleSavePin = async () => {
    if (newPinInput.length !== 6 || !/^\d{6}$/.test(newPinInput)) {
      Alert.alert('Gagal', 'PIN harus terdiri dari tepat 6 digit angka.');
      return;
    }
    const saved = await biometricService.savePin(newPinInput, user?.id);
    if (!saved.success) {
      Alert.alert('Gagal', saved.message);
      return;
    }
    setHasPin(true);
    setPinModalOpen(false);
    setNewPinInput('');
    soundService.playChaChing();
    Alert.alert('Berhasil', 'PIN 6 Digit akses cepat berhasil disimpan.');
  };

  const handleDownloadBackup = async () => {
    if (!outlet?.id) return;
    setBackingUp(true);
    soundService.playCartAdd();
    try {
      const res = await backupService.exportFullExcelBackup(outlet.id, outlet.name || 'BarberEase');
      if (res.success) {
        soundService.playChaChing();
        setLastBackupDate(new Date().toISOString());
        Alert.alert('Berhasil', `Cadangan toko berhasil diekspor!\nTotal: ${res.totalTransactions} transaksi dicadangkan.`);
      } else {
        Alert.alert('Gagal', res.message);
      }
    } catch (err: any) {
      Alert.alert('Gagal', err?.message || 'Gagal mengekspor cadangan.');
    } finally {
      setBackingUp(false);
    }
  };

  const handlePrinterPresetChange = async (size: '58mm' | '80mm') => {
    setPrinterSize(size);
    await AsyncStorage.setItem('@barberease_printer_paper_size', size);
    soundService.playCartAdd();
  };

  const handleLoadPrinters = async () => {
    setBtBusy(true);
    try {
      setBtDevices(await printerService.listPaired());
    } catch (error) {
      Alert.alert('Printer Bluetooth', error instanceof Error ? error.message : 'Gagal membaca daftar perangkat.');
    } finally {
      setBtBusy(false);
    }
  };

  const handlePickPrinter = async (printer: PairedPrinter) => {
    await printerService.save(printer);
    setBtPrinter(printer);
    setBtDevices(null);
  };

  const handleForgetPrinter = async () => {
    await printerService.clear();
    setBtPrinter(null);
    setBtDevices(null);
  };

  const handleBtTestPrint = async () => {
    setBtBusy(true);
    try {
      await printerService.printTest(outlet?.name || 'BarberEase POS');
    } catch (error) {
      Alert.alert('Tes cetak gagal', error instanceof Error ? error.message : 'Gagal mencetak.');
    } finally {
      setBtBusy(false);
    }
  };

  const handleToggleAutoPrint = async (val: boolean) => {
    setAutoPrint(val);
    await AsyncStorage.setItem('@barberease_auto_print_receipt', val ? 'true' : 'false');
  };

  const handleToggleSound = async (enabled: boolean) => {
    setSoundEnabled(enabled);
    await soundService.setEnabled(enabled);
    if (enabled) {
      soundService.playChaChing();
    }
  };

  const handleSaveBarberTarget = async () => {
    const num = parseInt(dailyTargetInput, 10);
    if (isNaN(num) || num <= 0) {
      Alert.alert('Gagal', 'Target harus berupa angka positif (contoh: 8, 10).');
      return;
    }
    setDailyTarget(num);
    if (user?.id) {
      await AsyncStorage.setItem(`@barberease_daily_cuts_target_${user.id}`, String(num));
    }
    setBarberTargetModalOpen(false);
    soundService.playChaChing();
    Alert.alert('Berhasil', `Target harian Anda disetel menjadi ${num} kepala.`);
  };

  const handleSaveFixedCosts = async () => {
    if (!user?.outlet_id) return;
    setSavingBep(true);
    try {
      const payload = {
        rent: parseFloat(rentCost) || 0,
        utility: parseFloat(utilityCost) || 0,
        salary: parseFloat(salaryCost) || 0,
      };
      await AsyncStorage.setItem(`@barberease_fixed_costs_${user.outlet_id}`, JSON.stringify(payload));
      setBepModalOpen(false);
      soundService.playChaChing();
      Alert.alert('Tersimpan', 'Target operasional dan BEP outlet berhasil diperbarui.');
    } catch {
      Alert.alert('Gagal', 'Tidak dapat menyimpan target BEP.');
    } finally {
      setSavingBep(false);
    }
  };

  const handleTestPrint = async () => {
    soundService.playCartAdd();
    const paperWidthPx = printerSize === '58mm' ? 384 : 576;
    const is58 = printerSize === '58mm';
    const sampleHtml = `
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="utf-8" />
          <style>
            @page { margin: 0; size: auto; }
            body {
              font-family: 'Courier New', monospace;
              width: ${paperWidthPx}px;
              margin: 0 auto;
              padding: 12px ${is58 ? '8px' : '16px'};
              font-size: ${is58 ? '11px' : '13px'};
              color: #000000;
              line-height: 1.35;
            }
            .center { text-align: center; }
            .right { text-align: right; }
            .bold { font-weight: bold; }
            .title { font-size: ${is58 ? '14px' : '16px'}; font-weight: bold; margin-bottom: 2px; }
            .divider { border-top: 1px dashed #000; margin: 8px 0; }
            .row { display: flex; justify-content: space-between; margin-bottom: 4px; }
            .tag { border: 1px solid #000; padding: 2px 6px; font-size: 10px; display: inline-block; margin-top: 4px; }
          </style>
        </head>
        <body>
          <div class="center">
            <div class="title">${(outlet?.name || 'BARBEREASE POS').toUpperCase()}</div>
            <div>${outlet?.address || 'Premium Barbershop & Grooming'}</div>
            <div class="tag">UJI COBA CETAK STRUK (${printerSize.toUpperCase()})</div>
          </div>
          <div class="divider"></div>
          <div class="row"><span>Waktu:</span><span>${new Date().toLocaleString('id-ID')}</span></div>
          <div class="row"><span>Kasir:</span><span>${user?.name || 'Kasir'}</span></div>
          <div class="divider"></div>
          <div class="row"><span class="bold">Gentleman Cut & Wash</span><span class="bold">Rp 65.000</span></div>
          <div class="row" style="color: #444; font-size: 10px;"><span>Capster: Budi Stylist</span><span>x1</span></div>
          <div class="row"><span class="bold">Pomade Matte Clay</span><span class="bold">Rp 85.000</span></div>
          <div class="divider"></div>
          <div class="row bold" style="font-size: ${is58 ? '13px' : '15px'};"><span>TOTAL:</span><span>Rp 150.000</span></div>
          <div class="row"><span>Metode:</span><span>QRIS Dinamis</span></div>
          <div class="divider"></div>
          <div class="center" style="font-size: 10px;">
            <div>*** STRUK BERHASIL DICETAK ***</div>
            <div>Printer thermal ${printerSize} berfungsi normal.</div>
          </div>
        </body>
      </html>
    `;
    try {
      if (Platform.OS === 'web') await printHtmlOnWeb(sampleHtml);
      else await Print.printAsync({ html: sampleHtml });
    } catch {
      Alert.alert('Info Cetak', 'Perangkat siap mencetak pada format ' + printerSize + '. Hubungkan printer thermal Anda via Bluetooth atau USB.');
    }
  };

  const resetPassword = async () => {
    if (newPassword.length < 6) {
      Alert.alert(isEn ? 'Failed' : 'Gagal', isEn ? 'Minimum 6 characters' : 'Minimal 6 karakter');
      return;
    }
    if (newPassword !== confirmPassword) {
      Alert.alert(isEn ? 'Failed' : 'Gagal', isEn ? 'Confirmation does not match' : 'Konfirmasi tidak cocok');
      return;
    }
    setSavingPw(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw error;
      setResetPwVisible(false);
      setNewPassword('');
      setConfirmPassword('');
      soundService.playChaChing();
      Alert.alert(isEn ? 'Success' : 'Berhasil', isEn ? 'Password updated' : 'Password berhasil diubah');
    } catch (err: any) {
      soundService.playWarning();
      Alert.alert(isEn ? 'Failed' : 'Gagal', err.message);
    } finally {
      setSavingPw(false);
    }
  };

  const confirmLogout = () => {
    const message = isEn ? 'Are you sure you want to sign out?' : 'Yakin ingin keluar dari akun BarberEase?';
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      if (window.confirm(message)) void logout();
      return;
    }
    Alert.alert(isEn ? 'Sign Out' : 'Keluar Akun', message, [
      { text: isEn ? 'Cancel' : 'Batal', style: 'cancel' },
      { text: isEn ? 'Sign Out' : 'Keluar', style: 'destructive', onPress: () => void logout() },
    ]);
  };

  const confirmDeleteAccount = () => {
    Alert.alert(
      isEn ? 'Delete User Account' : 'Hapus Akun Pengguna',
      isEn
        ? 'Are you sure you want to permanently delete your account? This action cannot be undone.'
        : 'Apakah Anda yakin ingin menghapus akun Anda secara permanen? Seluruh riwayat hak akses akan dicabut.',
      [
        { text: isEn ? 'Cancel' : 'Batal', style: 'cancel' },
        {
          text: isEn ? 'Delete My Account' : 'Hapus Akun Saya',
          style: 'destructive',
          onPress: async () => {
            try {
              if (user?.id) {
                const { error } = await supabase.rpc('delete_own_account');
                if (error) throw error;
                await logout();
                Alert.alert('Akun Dihapus', 'Akun dan profil Anda telah berhasil dihapus.');
              }
            } catch (err: any) {
              Alert.alert('Gagal', err.message || 'Tidak dapat memproses penghapusan akun.');
            }
          },
        },
      ]
    );
  };

  const showPrivacyPolicy = () => {
    Alert.alert(
      'Kebijakan Privasi BarberEase POS',
      'BarberEase POS menghormati privasi Anda. Aplikasi ini mengumpulkan dan memproses:\n\n' +
        '• Informasi Akun: Nama, email, dan no telepon untuk otentikasi login.\n' +
        '• Lokasi Geofence: Digunakan secara eksklusif saat absensi karyawan untuk verifikasi dalam perimeter outlet.\n' +
        '• Kamera & Foto: Digunakan saat selfie verifikasi absensi dan upload foto produk.\n' +
        '• Data Transaksi & Keuangan: Disimpan aman di Supabase untuk operasional outlet Anda.\n\n' +
        'Data Anda tidak pernah dijual atau diserahkan kepada pihak ketiga mana pun.'
    );
  };

  const showBarberLocationCheck = () => {
    if (outlet?.latitude && outlet?.longitude) {
      Alert.alert(
        'Status GPS Outlet',
        `Outlet: ${outlet.name}\n` +
        `Koordinat: ${Number(outlet.latitude).toFixed(5)}, ${Number(outlet.longitude).toFixed(5)}\n` +
        `Radius Absensi: ${(outlet as any).radius_meters || 100} meter\n\n` +
        'Perangkat Anda terhubung dengan verifikasi lokasi outlet untuk absensi presisi.'
      );
    } else {
      Alert.alert('Status GPS', 'Owner belum mengaktifkan koordinat GPS outlet ini.');
    }
  };

  const initials = (user?.name || 'U')
    .split(' ')
    .map((w: string) => w[0])
    .join('')
    .substring(0, 2)
    .toUpperCase();

  // Flag Badge component that avoids raw text "ID" on Windows
  const renderFlagBadge = (code: string, flag: string) => {
    if (code === 'IDR') {
      return (
        <View style={st.customFlagBox}>
          <View style={{ flex: 1, backgroundColor: '#EF4444' }} />
          <View style={{ flex: 1, backgroundColor: '#FFFFFF' }} />
        </View>
      );
    }
    if (code === 'MYR') {
      return (
        <View style={st.customFlagBox}>
          <View style={{ height: 4, backgroundColor: '#EF4444' }} />
          <View style={{ height: 4, backgroundColor: '#FFFFFF' }} />
          <View style={{ height: 4, backgroundColor: '#EF4444' }} />
          <View style={{ flex: 1, backgroundColor: '#002B7F' }} />
        </View>
      );
    }
    if (code === 'SGD') {
      return (
        <View style={st.customFlagBox}>
          <View style={{ flex: 1, backgroundColor: '#EF4444' }} />
          <View style={{ flex: 1, backgroundColor: '#FFFFFF' }} />
        </View>
      );
    }
    return <Text style={{ fontSize: 18 }}>{flag}</Text>;
  };

  return (
    <SafeAreaView style={[st.container, { backgroundColor: colors.background }]} edges={['top']}>
      <ScrollView
        contentContainerStyle={st.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <View style={st.centerColumn}>
          {/* Screen Title */}
          <View style={st.headerWrap}>
            <Text style={[TYPE.h1, { color: colors.text }]}>
              {isEn ? 'Settings & Preferences' : 'Pengaturan & Preferensi'}
            </Text>
            <Text style={[TYPE.bodyMuted, { color: colors.textSecondary, marginTop: 4 }]}>
              {isEn ? 'Manage system, printing, audio, and barbershop profile' : 'Kelola sistem kasir, cetak struk, audio, dan profil barbershop'}
            </Text>
          </View>

          {/* ══════════════ Profile Hero Pass Card ══════════════ */}
          <TouchableOpacity
            style={[st.profileHeroCard, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}
            activeOpacity={0.8}
            onPress={() => navigation.navigate('ProfileOutlet')}
          >
            <BarberPoleStripe height={4} style={{ borderTopLeftRadius: 20, borderTopRightRadius: 20 }} />
            <View style={st.profileHeroBody}>
              <View style={st.avatarOuterRing}>
                <View style={[st.avatarInner, { backgroundColor: '#18181B' }]}>
                  <Text style={[st.avatarText, { color: '#E5B842' }]}>{initials}</Text>
                </View>
                <View style={[st.avatarBadge, { backgroundColor: colors.accent }]}>
                  <MaterialCommunityIcons
                    name={user?.role === 'owner' ? 'crown' : user?.role === 'cashier' ? 'cash-register' : 'content-cut'}
                    size={11}
                    color="#FFFFFF"
                  />
                </View>
              </View>

              <View style={{ flex: 1, marginLeft: 14 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <Text style={[TYPE.title, { color: colors.text, fontSize: 17 }]}>{user?.name || '-'}</Text>
                  <View style={[st.roleEnamelBadge, { backgroundColor: '#18181B', borderColor: 'rgba(197,155,39,0.4)' }]}>
                    <Text style={[st.roleEnamelText, { color: '#E5B842' }]}>
                      {user?.role === 'owner' ? '👑 OWNER' : user?.role === 'cashier' ? '💈 KASIR' : '✂️ STYLIST'}
                    </Text>
                  </View>
                </View>

                <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 4, gap: 4 }}>
                  <MaterialCommunityIcons name="storefront-outline" size={14} color={colors.textLight} />
                  <Text style={[TYPE.label, { color: colors.textSecondary }]}>
                    {outlet?.name || 'Semua Cabang'}
                  </Text>
                  <Text style={[TYPE.label, { color: colors.textLight }]}>•</Text>
                  <Text style={[TYPE.label, { color: colors.success, fontWeight: '600' }]}>
                    🟢 Terverifikasi
                  </Text>
                </View>
              </View>

              <View style={[st.editPassPill, { backgroundColor: colors.fill, borderColor: colors.borderSubtle }]}>
                <Text style={[TYPE.labelSemiBold, { color: colors.accent, fontSize: 12 }]}>
                  {isEn ? 'Edit' : 'Ubah'}
                </Text>
                <MaterialCommunityIcons name="chevron-right" size={16} color={colors.accent} />
              </View>
            </View>
          </TouchableOpacity>

          {/* ══════════════ ROLE-SPECIFIC FEATURES ══════════════ */}

          {/* 1. KASIR & OWNER: Printing, Cash Drawer, Audio POS */}
          {(user?.role === 'cashier' || user?.role === 'owner') && (
            <View style={[st.groupCard, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
              <View style={st.groupHeader}>
                <MaterialCommunityIcons name="printer-pos" size={18} color={colors.accent} />
                <Text style={[TYPE.overline, { color: colors.textLight, marginLeft: 6 }]}>
                  SISTEM KASIR & HARDWARE CETAK
                </Text>
              </View>
              <Text style={[TYPE.labelXs, { color: colors.textSecondary, marginTop: -6, marginBottom: 12 }]}>
                Konfigurasi printer thermal 58/80mm, auto-print nota, audio dering kasir, dan CFD
              </Text>

              {/* Format Kertas Thermal */}
              <View style={[st.rowContainer, { borderBottomColor: colors.divider }]}>
                <View style={{ flex: 1, paddingRight: 10 }}>
                  <Text style={[TYPE.body, { color: colors.text, fontWeight: '600' }]}>
                    Ukuran Kertas Struk Kasir
                  </Text>
                  <Text style={[TYPE.label, { color: colors.textLight, marginTop: 2 }]}>
                    Sesuaikan dengan lebar printer thermal kasir Anda
                  </Text>
                </View>
                <View style={[st.printerPresetBox, { backgroundColor: colors.fillStrong }]}>
                  <TouchableOpacity
                    style={[st.presetBtn, printerSize === '58mm' && { backgroundColor: '#18181B' }]}
                    onPress={() => handlePrinterPresetChange('58mm')}
                  >
                    <Text style={[st.presetBtnText, { color: printerSize === '58mm' ? '#FFFFFF' : colors.textSecondary }]}>
                      58mm Mini
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[st.presetBtn, printerSize === '80mm' && { backgroundColor: '#18181B' }]}
                    onPress={() => handlePrinterPresetChange('80mm')}
                  >
                    <Text style={[st.presetBtnText, { color: printerSize === '80mm' ? '#FFFFFF' : colors.textSecondary }]}>
                      80mm Standar
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>

              {/* Printer thermal Bluetooth (Android) */}
              {Platform.OS === 'android' && (
                <View style={[st.rowContainer, { borderBottomColor: colors.divider, flexDirection: 'column', alignItems: 'stretch' }]}>
                  <Text style={[TYPE.body, { color: colors.text, fontWeight: '600' }]}>
                    Printer Bluetooth
                  </Text>
                  {!printerService.isSupported() ? (
                    <Text style={[TYPE.label, { color: colors.textLight, marginTop: 2 }]}>
                      Versi aplikasi ini belum mendukung printer Bluetooth. Pasang APK terbaru.
                    </Text>
                  ) : (
                    <>
                      <Text style={[TYPE.label, { color: colors.textLight, marginTop: 2 }]}>
                        {btPrinter
                          ? `Terpilih: ${btPrinter.name}. Struk dicetak langsung ke printer ini.`
                          : 'Pasangkan printer di pengaturan Bluetooth Android, lalu pilih di sini.'}
                      </Text>
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
                        <TouchableOpacity
                          style={[st.presetBtn, { backgroundColor: '#18181B' }]}
                          onPress={handleLoadPrinters}
                          disabled={btBusy}
                        >
                          <Text style={[st.presetBtnText, { color: '#FFFFFF' }]}>
                            {btPrinter ? 'Ganti printer' : 'Pilih printer'}
                          </Text>
                        </TouchableOpacity>
                        {btPrinter && (
                          <>
                            <TouchableOpacity
                              style={[st.presetBtn, { backgroundColor: colors.fillStrong }]}
                              onPress={handleBtTestPrint}
                              disabled={btBusy}
                            >
                              <Text style={[st.presetBtnText, { color: colors.text }]}>Tes cetak</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                              style={[st.presetBtn, { backgroundColor: colors.fillStrong }]}
                              onPress={handleForgetPrinter}
                              disabled={btBusy}
                            >
                              <Text style={[st.presetBtnText, { color: colors.textSecondary }]}>Lepas</Text>
                            </TouchableOpacity>
                          </>
                        )}
                        {btBusy && <ActivityIndicator size="small" color={colors.accent} />}
                      </View>
                      {btDevices && (
                        <View style={{ marginTop: 10 }}>
                          {btDevices.length === 0 ? (
                            <Text style={[TYPE.label, { color: colors.textSecondary }]}>
                              Belum ada perangkat terpasang. Pasangkan printer di pengaturan Bluetooth Android dulu.
                            </Text>
                          ) : btDevices.map((device) => (
                            <TouchableOpacity
                              key={device.address}
                              style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 }}
                              onPress={() => handlePickPrinter(device)}
                            >
                              <MaterialCommunityIcons
                                name={btPrinter?.address === device.address ? 'radiobox-marked' : 'radiobox-blank'}
                                size={18}
                                color={btPrinter?.address === device.address ? colors.accent : colors.textLight}
                              />
                              <View style={{ flex: 1 }}>
                                <Text style={[TYPE.body, { color: colors.text }]}>{device.name}</Text>
                                <Text style={[TYPE.monoXs, { color: colors.textLight }]}>{device.address}</Text>
                              </View>
                            </TouchableOpacity>
                          ))}
                        </View>
                      )}
                    </>
                  )}
                </View>
              )}

              {/* Auto-Cetak Struk Switch */}
              <View style={[st.rowContainer, { borderBottomColor: colors.divider }]}>
                <View style={{ flex: 1, paddingRight: 12 }}>
                  <Text style={[TYPE.body, { color: colors.text, fontWeight: '600' }]}>
                    Auto-Cetak Nota Transaksi
                  </Text>
                  <Text style={[TYPE.label, { color: colors.textLight, marginTop: 2 }]}>
                    Otomatis mengirim perintah print sesaat setelah pembayaran berhasil
                  </Text>
                </View>
                <Switch
                  value={autoPrint}
                  onValueChange={handleToggleAutoPrint}
                  trackColor={{ false: colors.border, true: colors.accent }}
                  thumbColor="#FFFFFF"
                />
              </View>

              {/* Efek Suara Kasir & POS */}
              <View style={[st.rowContainer, { borderBottomColor: colors.divider }]}>
                <View style={{ flex: 1, paddingRight: 12 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Text style={[TYPE.body, { color: colors.text, fontWeight: '600' }]}>
                      Audio POS & Dering Kasir
                    </Text>
                    {soundEnabled && (
                      <TouchableOpacity
                        onPress={() => soundService.playChaChing()}
                        style={[st.testBellPill, { backgroundColor: colors.accentLight }]}
                        activeOpacity={0.7}
                      >
                        <MaterialCommunityIcons name="bell-ring-outline" size={13} color={colors.accent} />
                        <Text style={[st.testBellText, { color: colors.accent }]}>Tes Bel</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                  <Text style={[TYPE.label, { color: colors.textLight, marginTop: 2 }]}>
                    Suara pop saat pilih item dan dering lonceng koin Cha-Ching saat bayar
                  </Text>
                </View>
                <Switch
                  value={soundEnabled}
                  onValueChange={handleToggleSound}
                  trackColor={{ false: colors.border, true: colors.accent }}
                  thumbColor="#FFFFFF"
                />
              </View>

              {/* Tes Cetak Nota & Shift Drawer Shortcuts */}
              <TouchableOpacity
                style={[st.rowContainer, { borderBottomColor: colors.divider }]}
                onPress={handleTestPrint}
                activeOpacity={0.7}
              >
                <IconTile icon="receipt-text-check-outline" size={20} tileSize={38} radius={12} color="#0284C7" bg="#E0F2FE" />
                <View style={{ flex: 1, marginLeft: 14 }}>
                  <Text style={[TYPE.body, { color: colors.text, fontWeight: '600' }]}>
                    Uji Coba Cetak Struk ({printerSize})
                  </Text>
                  <Text style={[TYPE.label, { color: colors.textLight }]}>
                    Kirim contoh struk pangkas ke printer thermal yang terhubung
                  </Text>
                </View>
                <MaterialCommunityIcons name="printer" size={20} color={colors.textLight} />
              </TouchableOpacity>

              {/* Layar Pembeli / Customer Facing Display (CFD) */}
              <TouchableOpacity
                style={[st.rowContainer, { borderBottomColor: colors.divider }]}
                onPress={() => cfdService.openDisplayWindow()}
                activeOpacity={0.7}
              >
                <IconTile icon="monitor-dashboard" size={20} tileSize={38} radius={12} color="#D97706" bg="#FEF3C7" />
                <View style={{ flex: 1, marginLeft: 14 }}>
                  <Text style={[TYPE.body, { color: colors.text, fontWeight: '600' }]}>
                    Layar Pembeli / Dual Screen (CFD)
                  </Text>
                  <Text style={[TYPE.label, { color: colors.textLight }]}>
                    Buka jendela layar monitor kedua yang menghadap pelanggan
                  </Text>
                </View>
                <View style={[st.editPassPill, { backgroundColor: colors.fill, borderColor: colors.borderSubtle }]}>
                  <Text style={[TYPE.labelSemiBold, { color: colors.accent, fontSize: 12 }]}>
                    Buka Layar
                  </Text>
                  <MaterialCommunityIcons name="open-in-new" size={15} color={colors.accent} />
                </View>
              </TouchableOpacity>

              <TouchableOpacity
                style={[st.rowContainer, { borderBottomWidth: 0 }]}
                onPress={() => setOpeningShiftOpen(true)}
                activeOpacity={0.7}
              >
                <IconTile icon="cash-fast" size={20} tileSize={38} radius={12} color="#16A34A" bg="#DCFCE7" />
                <View style={{ flex: 1, marginLeft: 14 }}>
                  <Text style={[TYPE.body, { color: colors.text, fontWeight: '600' }]}>
                    Kelola Modal Awal Kasir (Shift Cash Drawer)
                  </Text>
                  <Text style={[TYPE.label, { color: colors.textLight }]}>
                    Input uang modal pecahan kecil di laci kasir saat buka toko
                  </Text>
                </View>
                <MaterialCommunityIcons name="chevron-right" size={20} color={colors.textLight} />
              </TouchableOpacity>
            </View>
          )}

          {/* 2. OWNER: Outlet Profile, BEP Target, Audit Log, Export */}
          {user?.role === 'owner' && (
            <View style={[st.groupCard, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
              <View style={st.groupHeader}>
                <MaterialCommunityIcons name="shield-crown-outline" size={18} color={colors.accent} />
                <Text style={[TYPE.overline, { color: colors.textLight, marginLeft: 6 }]}>
                  MANAJEMEN OUTLET & TARGET BISNIS
                </Text>
              </View>
              <Text style={[TYPE.labelXs, { color: colors.textSecondary, marginTop: -6, marginBottom: 12 }]}>
                Profil outlet, target omzet BEP harian, audit transaksi kasir, dan backup database
              </Text>

              <TouchableOpacity
                style={[st.rowContainer, { borderBottomColor: colors.divider }]}
                onPress={() => navigation.navigate('ProfileOutlet')}
                activeOpacity={0.7}
              >
                <IconTile icon="store-cog-outline" size={20} tileSize={38} radius={12} />
                <View style={{ flex: 1, marginLeft: 14 }}>
                  <Text style={[TYPE.body, { color: colors.text, fontWeight: '600' }]}>
                    Profil Cabang & Geofence GPS Absensi
                  </Text>
                  <Text style={[TYPE.label, { color: colors.textLight }]}>
                    Alamat toko, jam operasional, titik koordinat GPS, dan WiFi
                  </Text>
                </View>
                <MaterialCommunityIcons name="chevron-right" size={20} color={colors.textLight} />
              </TouchableOpacity>

              <TouchableOpacity
                style={[st.rowContainer, { borderBottomColor: colors.divider }]}
                onPress={() => setBepModalOpen(true)}
                activeOpacity={0.7}
              >
                <IconTile icon="target" size={20} tileSize={38} radius={12} color="#D97706" bg="#FEF3C7" />
                <View style={{ flex: 1, marginLeft: 14 }}>
                  <Text style={[TYPE.body, { color: colors.text, fontWeight: '600' }]}>
                    Target BEP & Biaya Tetap Bulanan
                  </Text>
                  <Text style={[TYPE.label, { color: colors.textLight }]}>
                    Sewa gedung, beban listrik, dan gaji dasar untuk hitungan BEP harian
                  </Text>
                </View>
                <MaterialCommunityIcons name="chevron-right" size={20} color={colors.textLight} />
              </TouchableOpacity>

              <TouchableOpacity
                style={[st.rowContainer, { borderBottomColor: colors.divider }]}
                onPress={() => navigation.navigate('AuditLog')}
                activeOpacity={0.7}
              >
                <IconTile icon="shield-search" size={20} tileSize={38} radius={12} color="#4F46E5" bg="#EEF2FF" />
                <View style={{ flex: 1, marginLeft: 14 }}>
                  <Text style={[TYPE.body, { color: colors.text, fontWeight: '600' }]}>
                    Audit Log & Keamanan Transaksi
                  </Text>
                  <Text style={[TYPE.label, { color: colors.textLight }]}>
                    Pantau riwayat void kasir, pembatalan nota, dan pergantian shift
                  </Text>
                </View>
                <MaterialCommunityIcons name="chevron-right" size={20} color={colors.textLight} />
              </TouchableOpacity>

              {/* Cadangan Database Toko (Backup Excel) */}
              <TouchableOpacity
                style={[st.rowContainer, { borderBottomColor: colors.divider }]}
                onPress={handleDownloadBackup}
                disabled={backingUp}
                activeOpacity={0.7}
              >
                <IconTile icon="database-export-outline" size={20} tileSize={38} radius={12} color="#059669" bg="#D1FAE5" />
                <View style={{ flex: 1, marginLeft: 14 }}>
                  <Text style={[TYPE.body, { color: colors.text, fontWeight: '600' }]}>
                    Cadangan Lengkap Toko (Excel .XLSX)
                  </Text>
                  <Text style={[TYPE.label, { color: colors.textLight }]}>
                    {lastBackupDate
                      ? `Terakhir dicadangkan: ${new Date(lastBackupDate).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`
                      : 'Unduh seluruh riwayat transaksi, pelanggan & keuangan'}
                  </Text>
                </View>
                {backingUp ? (
                  <ActivityIndicator size="small" color={colors.accent} />
                ) : (
                  <View style={[st.targetPill, { backgroundColor: '#DCFCE7' }]}>
                    <Text style={[st.targetPillText, { color: '#16A34A' }]}>Unduh</Text>
                  </View>
                )}
              </TouchableOpacity>

              {/* Sound & Printer Preset for Owner too */}
              <View style={[st.rowContainer, { borderBottomWidth: 0 }]}>
                <View style={{ flex: 1, paddingRight: 12 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Text style={[TYPE.body, { color: colors.text, fontWeight: '600' }]}>
                      Audio POS & Dering Kasir
                    </Text>
                    {soundEnabled && (
                      <TouchableOpacity
                        onPress={() => soundService.playChaChing()}
                        style={[st.testBellPill, { backgroundColor: colors.accentLight }]}
                        activeOpacity={0.7}
                      >
                        <MaterialCommunityIcons name="bell-ring-outline" size={13} color={colors.accent} />
                        <Text style={[st.testBellText, { color: colors.accent }]}>Tes Bel</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                  <Text style={[TYPE.label, { color: colors.textLight, marginTop: 2 }]}>
                    Bunyi pop dan dering lonceng koin saat transaksi selesai
                  </Text>
                </View>
                <Switch
                  value={soundEnabled}
                  onValueChange={handleToggleSound}
                  trackColor={{ false: colors.border, true: colors.accent }}
                  thumbColor="#FFFFFF"
                />
              </View>
            </View>
          )}

          {/* 3. BARBER / EMPLOYEE: Target Pangkas, GPS Check, Payslip */}
          {user?.role === 'employee' && (
            <View style={[st.groupCard, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
              <View style={st.groupHeader}>
                <MaterialCommunityIcons name="scissors-cutting" size={18} color={colors.accent} />
                <Text style={[TYPE.overline, { color: colors.textLight, marginLeft: 6 }]}>
                  STASIUN KERJA & TARGET PANGKAS
                </Text>
              </View>

              <TouchableOpacity
                style={[st.rowContainer, { borderBottomColor: colors.divider }]}
                onPress={() => setBarberTargetModalOpen(true)}
                activeOpacity={0.7}
              >
                <IconTile icon="bullseye-arrow" size={20} tileSize={38} radius={12} color="#D97706" bg="#FEF3C7" />
                <View style={{ flex: 1, marginLeft: 14 }}>
                  <Text style={[TYPE.body, { color: colors.text, fontWeight: '600' }]}>
                    Target Pangkas Harian
                  </Text>
                  <Text style={[TYPE.label, { color: colors.textLight }]}>
                    Target saat ini: {dailyTarget} kepala/hari • Ketuk untuk ubah
                  </Text>
                </View>
                <View style={[st.targetPill, { backgroundColor: colors.accentLight }]}>
                  <Text style={[st.targetPillText, { color: colors.accent }]}>{dailyTarget} Kepala</Text>
                </View>
              </TouchableOpacity>

              <TouchableOpacity
                style={[st.rowContainer, { borderBottomColor: colors.divider }]}
                onPress={showBarberLocationCheck}
                activeOpacity={0.7}
              >
                <IconTile icon="map-marker-radius-outline" size={20} tileSize={38} radius={12} color="#059669" bg="#D1FAE5" />
                <View style={{ flex: 1, marginLeft: 14 }}>
                  <Text style={[TYPE.body, { color: colors.text, fontWeight: '600' }]}>
                    Cek Sinyal GPS & Lokasi Outlet
                  </Text>
                  <Text style={[TYPE.label, { color: colors.textLight }]}>
                    Periksa status verifikasi radius geofence untuk absensi
                  </Text>
                </View>
                <MaterialCommunityIcons name="chevron-right" size={20} color={colors.textLight} />
              </TouchableOpacity>

              <TouchableOpacity
                style={[st.rowContainer, { borderBottomWidth: 0 }]}
                onPress={() => navigation.navigate('Attendance')}
                activeOpacity={0.7}
              >
                <IconTile icon="fingerprint" size={20} tileSize={38} radius={12} color="#4F46E5" bg="#EEF2FF" />
                <View style={{ flex: 1, marginLeft: 14 }}>
                  <Text style={[TYPE.body, { color: colors.text, fontWeight: '600' }]}>
                    Riwayat Presensi & Absensi Mandiri
                  </Text>
                  <Text style={[TYPE.label, { color: colors.textLight }]}>
                    Lihat jam masuk, pulang, dan foto selfie absensi
                  </Text>
                </View>
                <MaterialCommunityIcons name="chevron-right" size={20} color={colors.textLight} />
              </TouchableOpacity>
            </View>
          )}

          {/* ══════════════ TAMPILAN & PREFERENSI ══════════════ */}
          <View style={[st.groupCard, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
            <View style={st.groupHeader}>
              <MaterialCommunityIcons name="palette-outline" size={18} color={colors.accent} />
              <Text style={[TYPE.overline, { color: colors.textLight, marginLeft: 6 }]}>
                {isEn ? 'APPEARANCE & LANGUAGE' : 'TAMPILAN & REGIONAL'}
              </Text>
            </View>
            <Text style={[TYPE.labelXs, { color: colors.textSecondary, marginTop: -6, marginBottom: 12 }]}>
              {isEn ? 'Theme mode, multi-currency formatting, and application language' : 'Tema gelap/terang, format mata uang (Rupiah/Valas), dan bahasa'}
            </Text>

            {/* Tema Pilihan (Terang / Gelap / Sistem) */}
            <View style={[st.rowContainer, { borderBottomColor: colors.divider }]}>
              <View style={{ flex: 1, paddingRight: 10 }}>
                <Text style={[TYPE.body, { color: colors.text, fontWeight: '600' }]}>
                  {isEn ? 'Color Theme' : 'Tema Aplikasi'}
                </Text>
                <Text style={[TYPE.label, { color: colors.textLight, marginTop: 2 }]}>
                  {isEn ? 'Visual comfort for day and night' : 'Kenyamanan visual siang & malam'}
                </Text>
              </View>
              <View style={[st.themeToggleBox, { backgroundColor: colors.fillStrong }]}>
                {[
                  { key: 'light' as const, icon: 'weather-sunny', label: isEn ? 'Light' : 'Terang' },
                  { key: 'dark' as const, icon: 'weather-night', label: isEn ? 'Dark' : 'Gelap' },
                  { key: 'system' as const, icon: 'cellphone-cog', label: isEn ? 'Auto' : 'Sistem' },
                ].map((t) => (
                  <TouchableOpacity
                    key={t.key}
                    onPress={() => setMode(t.key)}
                    style={[
                      st.themeBtn,
                      mode === t.key && { backgroundColor: '#18181B' },
                    ]}
                  >
                    <MaterialCommunityIcons
                      name={t.icon as any}
                      size={14}
                      color={mode === t.key ? '#E5B842' : colors.textSecondary}
                    />
                    <Text
                      style={[
                        st.themeBtnText,
                        { color: mode === t.key ? '#FFFFFF' : colors.textSecondary },
                      ]}
                    >
                      {t.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>

            {/* Bahasa Indonesia / English */}
            <View style={[st.rowContainer, { borderBottomColor: colors.divider }]}>
              <View style={{ flex: 1, paddingRight: 10 }}>
                <Text style={[TYPE.body, { color: colors.text, fontWeight: '600' }]}>
                  {isEn ? 'Language' : 'Bahasa'}
                </Text>
                <Text style={[TYPE.label, { color: colors.textLight, marginTop: 2 }]}>
                  {isEn ? 'Active language for menus and receipts' : 'Bahasa tampilan menu & laporan'}
                </Text>
              </View>
              <View style={[st.themeToggleBox, { backgroundColor: colors.fillStrong }]}>
                {[
                  { key: 'id' as const, label: 'Indonesia' },
                  { key: 'en' as const, label: 'English' },
                ].map((l) => (
                  <TouchableOpacity
                    key={l.key}
                    onPress={() => setLocale(currency.code, l.key)}
                    style={[
                      st.themeBtn,
                      language === l.key && { backgroundColor: '#18181B' },
                    ]}
                  >
                    <Text
                      style={[
                        st.themeBtnText,
                        { color: language === l.key ? '#FFFFFF' : colors.textSecondary },
                      ]}
                    >
                      {l.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>

            {/* Mata Uang Aktif */}
            <TouchableOpacity
              style={[st.rowContainer, { borderBottomWidth: 0 }]}
              onPress={() => setCurrencySheetOpen(true)}
              activeOpacity={0.7}
            >
              <View style={{ marginRight: 12 }}>
                {renderFlagBadge(currency.code, currency.flag)}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[TYPE.body, { color: colors.text, fontWeight: '600' }]}>
                  {currency.code} ({currency.symbol}) — {currency.name}
                </Text>
                <Text style={[TYPE.label, { color: colors.textLight, marginTop: 2 }]}>
                  {isEn
                    ? `WhatsApp Prefix: +${currency.dialCode} • Auto formatting`
                    : `Awalan WhatsApp: +${currency.dialCode} • Format nota otomatis`}
                </Text>
              </View>
              <View style={[st.editPassPill, { backgroundColor: colors.fill, borderColor: colors.borderSubtle }]}>
                <Text style={[TYPE.labelSemiBold, { color: colors.accent, fontSize: 12 }]}>
                  {isEn ? 'Change' : 'Ubah'}
                </Text>
                <MaterialCommunityIcons name="chevron-right" size={16} color={colors.accent} />
              </View>
            </TouchableOpacity>
          </View>

          {/* ══════════════ KEAMANAN & KUNCI CEPAT (BIOMETRIK / PIN) ══════════════ */}
          <View style={[st.groupCard, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
            <View style={st.groupHeader}>
              <MaterialCommunityIcons name="shield-lock-outline" size={18} color={colors.accent} />
              <Text style={[TYPE.overline, { color: colors.textLight, marginLeft: 6 }]}>
                {isEn ? 'QUICK LOCK & BIOMETRICS' : 'KUNCI CEPAT & SIDIK JARI (BIOMETRIK)'}
              </Text>
            </View>
            <Text style={[TYPE.labelXs, { color: colors.textSecondary, marginTop: -6, marginBottom: 12 }]}>
              {isEn ? 'Device biometric authentication, 4-digit quick lock PIN, and screen auto-lock' : 'Otentikasi sensor sidik jari, PIN kasir 4-digit instan, dan kunci layar cepat'}
            </Text>

            {/* Login Sidik Jari / Biometrik */}
            <View style={[st.rowContainer, { borderBottomColor: colors.divider }]}>
              <IconTile icon="fingerprint" size={20} tileSize={38} radius={12} color="#C59B27" bg="rgba(197,155,39,0.12)" />
              <View style={{ flex: 1, marginLeft: 14, paddingRight: 10 }}>
                <Text style={[TYPE.body, { color: colors.text, fontWeight: '600' }]}>
                  Login Sidik Jari / Biometrik
                </Text>
                <Text style={[TYPE.label, { color: colors.textLight, marginTop: 2 }]}>
                  Buka aplikasi kasir cepat dengan sensor sidik jari HP / tablet
                </Text>
              </View>
              <Switch
                value={biometricEnabled}
                onValueChange={handleToggleBiometric}
                trackColor={{ false: colors.border, true: colors.accent }}
                thumbColor="#FFFFFF"
              />
            </View>

            {/* Set / Change PIN 6 Digit */}
            <TouchableOpacity
              style={[st.rowContainer, { borderBottomColor: colors.divider }]}
              onPress={() => setPinModalOpen(true)}
              activeOpacity={0.7}
            >
              <IconTile icon="numeric" size={20} tileSize={38} radius={12} color="#2563EB" bg="#E8F0FE" />
              <View style={{ flex: 1, marginLeft: 14 }}>
                <Text style={[TYPE.body, { color: colors.text, fontWeight: '600' }]}>
                  PIN 6 Digit Akses Cepat
                </Text>
                <Text style={[TYPE.label, { color: colors.textLight }]}>
                  {hasPin
                    ? 'PIN sudah aktif • Ketuk untuk ubah PIN baru'
                    : 'Belum diatur • Buat PIN untuk akses cepat tanpa email & sandi'}
                </Text>
              </View>
              <View style={[st.editPassPill, { backgroundColor: colors.fill, borderColor: colors.borderSubtle }]}>
                <Text style={[TYPE.labelSemiBold, { color: colors.accent, fontSize: 12 }]}>
                  {hasPin ? 'Ubah PIN' : 'Atur PIN'}
                </Text>
              </View>
            </TouchableOpacity>

            {/* Kunci Aplikasi Sekarang (Test Lock Screen) */}
            <TouchableOpacity
              style={[st.rowContainer, { borderBottomWidth: 0 }]}
              onPress={() => {
                if (!hasPin) {
                  Alert.alert('Perhatian', 'Harap atur PIN 6 Digit terlebih dahulu sebelum mengunci aplikasi.');
                  setPinModalOpen(true);
                  return;
                }
                setLockModalOpen(true);
              }}
              activeOpacity={0.7}
            >
              <IconTile icon="lock-alert-outline" size={20} tileSize={38} radius={12} color="#DC2626" bg="#FEE2E2" />
              <View style={{ flex: 1, marginLeft: 14 }}>
                <Text style={[TYPE.body, { color: colors.text, fontWeight: '600' }]}>
                  Kunci Layar Aplikasi Sekarang
                </Text>
                <Text style={[TYPE.label, { color: colors.textLight }]}>
                  Amankan layar saat kasir atau barber sedang meninggalkan meja
                </Text>
              </View>
              <View style={[st.editPassPill, { backgroundColor: '#FEE2E2', borderColor: '#FECACA' }]}>
                <Text style={[TYPE.labelSemiBold, { color: '#DC2626', fontSize: 12 }]}>
                  Kunci Layar
                </Text>
              </View>
            </TouchableOpacity>
          </View>

          {/* ══════════════ APLIKASI, KEAMANAN & AKUN ══════════════ */}
          <View style={[st.groupCard, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
            <View style={st.groupHeader}>
              <MaterialCommunityIcons name="devices" size={18} color={colors.accent} />
              <Text style={[TYPE.overline, { color: colors.textLight, marginLeft: 6 }]}>
                {isEn ? 'APPS & SECURITY' : 'APLIKASI, DATA & KEAMANAN AKUN'}
              </Text>
            </View>
            <Text style={[TYPE.labelXs, { color: colors.textSecondary, marginTop: -6, marginBottom: 12 }]}>
              {isEn ? 'App installers (.exe/.apk), local database backup, and password management' : 'Installer aplikasi (.EXE/.APK), unduh backup data JSON, dan reset kata sandi'}
            </Text>

            <TouchableOpacity
              style={[st.rowContainer, { borderBottomColor: colors.divider }]}
              onPress={() => setDownloadModalOpen(true)}
              activeOpacity={0.7}
            >
              <IconTile icon="download-box-outline" size={20} tileSize={38} radius={12} color="#2563EB" bg="#E8F0FE" />
              <View style={{ flex: 1, marginLeft: 14 }}>
                <Text style={[TYPE.body, { color: colors.text, fontWeight: '600' }]}>
                  {isEn ? 'Download Apps (.EXE / .APK / PWA)' : 'Unduh Aplikasi (.EXE / .APK / Web PWA)'}
                </Text>
                <Text style={[TYPE.label, { color: colors.textLight }]}>
                  {isEn ? 'Install on Windows PC, Mac & Android smartphone' : 'Pasang di PC Kasir Windows, Laptop Mac & HP Android'}
                </Text>
              </View>
              <MaterialCommunityIcons name="chevron-right" size={20} color={colors.textLight} />
            </TouchableOpacity>

            <TouchableOpacity
              style={[st.rowContainer, { borderBottomColor: colors.divider }]}
              onPress={() => navigation.navigate('CustomerBooking', { outletId: outlet?.id })}
              activeOpacity={0.7}
            >
              <IconTile icon="calendar-account-outline" size={20} tileSize={38} radius={12} color="#7C3AED" bg="#F5F3FF" />
              <View style={{ flex: 1, marginLeft: 14 }}>
                <Text style={[TYPE.body, { color: colors.text, fontWeight: '600' }]}>
                  {isEn ? 'Customer Self-Booking Portal' : 'Portal Booking Mandiri Pelanggan'}
                </Text>
                <Text style={[TYPE.label, { color: colors.textLight }]}>
                  {isEn ? 'Open public booking web link' : 'Buka halaman website antrean & booking mandiri'}
                </Text>
              </View>
              <MaterialCommunityIcons name="chevron-right" size={20} color={colors.textLight} />
            </TouchableOpacity>

            <TouchableOpacity
              style={[st.rowContainer, { borderBottomColor: colors.divider }]}
              onPress={() => setResetPwVisible(true)}
              activeOpacity={0.7}
            >
              <IconTile icon="key-change" size={20} tileSize={38} radius={12} color="#D97706" bg="#FEF3C7" />
              <View style={{ flex: 1, marginLeft: 14 }}>
                <Text style={[TYPE.body, { color: colors.text, fontWeight: '600' }]}>
                  {isEn ? 'Change Password' : 'Ganti Kata Sandi Akun'}
                </Text>
                <Text style={[TYPE.label, { color: colors.textLight }]}>
                  {isEn ? 'Update your secure login password' : 'Perbarui kata sandi login untuk keamanan'}
                </Text>
              </View>
              <MaterialCommunityIcons name="chevron-right" size={20} color={colors.textLight} />
            </TouchableOpacity>

            <TouchableOpacity
              style={[st.rowContainer, { borderBottomColor: colors.divider }]}
              onPress={showPrivacyPolicy}
              activeOpacity={0.7}
            >
              <IconTile icon="shield-check-outline" size={20} tileSize={38} radius={12} color="#059669" bg="#D1FAE5" />
              <View style={{ flex: 1, marginLeft: 14 }}>
                <Text style={[TYPE.body, { color: colors.text, fontWeight: '600' }]}>
                  {isEn ? 'Privacy Policy' : 'Kebijakan Privasi & Keamanan Data'}
                </Text>
                <Text style={[TYPE.label, { color: colors.textLight }]}>
                  {isEn ? 'Information on data usage and encryption' : 'Standar perlindungan data toko & transaksi Anda'}
                </Text>
              </View>
              <MaterialCommunityIcons name="chevron-right" size={20} color={colors.textLight} />
            </TouchableOpacity>

            <TouchableOpacity
              style={[st.rowContainer, { borderBottomWidth: 0 }]}
              onPress={() =>
                Alert.alert(
                  'BarberEase POS',
                  'Versi 2.0.0 Global Edition\n\n' +
                  '• Platform: Windows (.EXE), Mac (.DMG), Android (.APK), Web PWA\n' +
                  '• Enkripsi: TLS 1.3 / Supabase RLS\n' +
                  '• Audio: Web Audio API Low-Latency Synthesizer\n' +
                  '• Thermal Engine: ESC/POS 58mm & 80mm'
                )
              }
              activeOpacity={0.7}
            >
              <IconTile icon="information-outline" size={20} tileSize={38} radius={12} color="#0891B2" bg="#E0F7FA" />
              <View style={{ flex: 1, marginLeft: 14 }}>
                <Text style={[TYPE.body, { color: colors.text, fontWeight: '600' }]}>
                  {isEn ? 'About BarberEase POS' : 'Tentang BarberEase POS'}
                </Text>
                <Text style={[TYPE.label, { color: colors.textLight }]}>
                  v2.0.0 Global Edition • Siap Operasional
                </Text>
              </View>
              <MaterialCommunityIcons name="chevron-right" size={20} color={colors.textLight} />
            </TouchableOpacity>
          </View>

          {/* ══════════════ ACTION BUTTONS (LOGOUT & DANGER) ══════════════ */}
          <TouchableOpacity
            style={[st.logoutBtn, { backgroundColor: '#18181B', borderColor: 'rgba(212,175,55,0.4)', borderWidth: 1 }]}
            onPress={confirmLogout}
            activeOpacity={0.8}
          >
            <MaterialCommunityIcons name="logout-variant" size={20} color="#E5B842" />
            <Text style={[st.logoutBtnText, { color: '#FFFFFF' }]}>
              {isEn ? 'Sign Out from BarberEase' : 'Keluar dari Akun BarberEase'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={st.deleteAccountBtn}
            onPress={confirmDeleteAccount}
            activeOpacity={0.7}
          >
            <MaterialCommunityIcons name="account-remove-outline" size={16} color={colors.error} />
            <Text style={[st.deleteAccountText, { color: colors.error }]}>
              {isEn ? 'Delete Account Permanently' : 'Hapus Akun Pengguna Secara Permanen'}
            </Text>
          </TouchableOpacity>

          <Text style={[TYPE.monoXs, { color: colors.textLight, textAlign: 'center', marginTop: 14, marginBottom: 8 }]}>
            BarberEase POS v2.0.0 • Artisan Barbershop System
          </Text>
        </View>
      </ScrollView>

      {/* ══════════════ MODALS & SHEETS ══════════════ */}

      {/* Currency Picker Sheet */}
      <Sheet
        visible={currencySheetOpen}
        onClose={() => setCurrencySheetOpen(false)}
        title={isEn ? 'Select Currency & Country' : 'Pilih Mata Uang & Negara'}
      >
        <View style={{ gap: 8 }}>
          {(Object.keys(CURRENCIES) as CurrencyCode[]).map((code) => {
            const c = CURRENCIES[code];
            const active = currency.code === code;
            return (
              <TouchableOpacity
                key={code}
                style={[
                  st.currOptionRow,
                  {
                    backgroundColor: active ? colors.accentLight : colors.background,
                    borderColor: active ? colors.accent : colors.borderSubtle,
                  },
                ]}
                onPress={() => {
                  setLocale(code, language);
                  setCurrencySheetOpen(false);
                }}
              >
                {renderFlagBadge(c.code, c.flag)}
                <View style={{ flex: 1, marginLeft: 12 }}>
                  <Text style={[TYPE.cardTitle, { color: colors.text }]}>
                    {c.code} ({c.symbol}) — {c.name}
                  </Text>
                  <Text style={[TYPE.label, { color: colors.textSecondary }]}>
                    Awalan WhatsApp: +{c.dialCode} • Pecahan: {c.QuickDenominations.slice(0, 3).map((d) => `${c.symbol}${d}`).join(', ')}
                  </Text>
                </View>
                {active && <MaterialCommunityIcons name="check-circle" size={22} color={colors.accent} />}
              </TouchableOpacity>
            );
          })}
        </View>
      </Sheet>

      {/* Reset Password Sheet */}
      <Sheet
        visible={resetPwVisible}
        onClose={() => setResetPwVisible(false)}
        title={isEn ? 'Reset Password' : 'Atur Ulang Kata Sandi'}
        footer={
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <TouchableOpacity
              style={[st.modalActionBtn, { borderColor: colors.border, borderWidth: 1 }]}
              onPress={() => setResetPwVisible(false)}
            >
              <Text style={[TYPE.body, { color: colors.text }]}>{isEn ? 'Cancel' : 'Batal'}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                st.modalActionBtn,
                {
                  backgroundColor: colors.accent,
                  opacity: savingPw ? 0.7 : 1,
                  flex: 1.6,
                },
              ]}
              onPress={resetPassword}
              disabled={savingPw || newPassword.length < 6 || newPassword !== confirmPassword}
            >
              {savingPw ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={[TYPE.body, { color: '#FFFFFF', fontWeight: '700' }]}>
                  {isEn ? 'Update Password' : 'Ubah Password'}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        }
      >
        <FormField
          label={isEn ? 'NEW PASSWORD' : 'KATA SANDI BARU'}
          value={newPassword}
          onChangeText={setNewPassword}
          placeholder="Minimal 6 karakter"
          secure
        />
        <FormField
          label={isEn ? 'CONFIRM PASSWORD' : 'KONFIRMASI KATA SANDI'}
          value={confirmPassword}
          onChangeText={setConfirmPassword}
          placeholder="Ulangi kata sandi baru"
          secure
        />
      </Sheet>

      {/* BEP & Fixed Cost Modal for Owner */}
      <Sheet
        visible={bepModalOpen}
        onClose={() => setBepModalOpen(false)}
        title="Target BEP & Biaya Tetap Bulanan"
        footer={
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <TouchableOpacity
              style={[st.modalActionBtn, { borderColor: colors.border, borderWidth: 1 }]}
              onPress={() => setBepModalOpen(false)}
            >
              <Text style={[TYPE.body, { color: colors.text }]}>Batal</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[st.modalActionBtn, { backgroundColor: colors.accent, flex: 1.6 }]}
              onPress={handleSaveFixedCosts}
              disabled={savingBep}
            >
              {savingBep ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={[TYPE.body, { color: '#FFFFFF', fontWeight: '700' }]}>Simpan Target BEP</Text>
              )}
            </TouchableOpacity>
          </View>
        }
      >
        <Text style={[TYPE.label, { color: colors.textSecondary, marginBottom: 14 }]}>
          Masukkan estimasi pengeluaran rutin bulanan untuk menghitung target Break-Even Point (BEP) harian toko secara otomatis.
        </Text>
        <FormField
          label="SEWA TEMPAT / GEDUNG (PER BULAN)"
          value={rentCost}
          onChangeText={setRentCost}
          type="num"
          placeholder="Contoh: 3000000"
        />
        <FormField
          label="LISTRIK, AIR & WIFI (PER BULAN)"
          value={utilityCost}
          onChangeText={setUtilityCost}
          type="num"
          placeholder="Contoh: 1200000"
        />
        <FormField
          label="GAJI DASAR STAFF / KASIR (PER BULAN)"
          value={salaryCost}
          onChangeText={setSalaryCost}
          type="num"
          placeholder="Contoh: 2500000"
        />
        <View style={[st.bepSummaryBox, { backgroundColor: colors.fill, borderColor: colors.borderSubtle }]}>
          <Text style={[TYPE.labelXs, { color: colors.textLight }]}>ESTIMASI TARGET BEP HARIAN</Text>
          <Text style={[TYPE.h3, { color: colors.accent, marginTop: 4 }]}>
            {formatRupiah(Math.round(((parseFloat(rentCost) || 0) + (parseFloat(utilityCost) || 0) + (parseFloat(salaryCost) || 0)) / 30))} / hari
          </Text>
        </View>
      </Sheet>

      {/* Barber Target Modal */}
      <Sheet
        visible={barberTargetModalOpen}
        onClose={() => setBarberTargetModalOpen(false)}
        title="Atur Target Pangkas Harian"
        footer={
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <TouchableOpacity
              style={[st.modalActionBtn, { borderColor: colors.border, borderWidth: 1 }]}
              onPress={() => setBarberTargetModalOpen(false)}
            >
              <Text style={[TYPE.body, { color: colors.text }]}>Batal</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[st.modalActionBtn, { backgroundColor: colors.accent, flex: 1.6 }]}
              onPress={handleSaveBarberTarget}
            >
              <Text style={[TYPE.body, { color: '#FFFFFF', fontWeight: '700' }]}>Simpan Target</Text>
            </TouchableOpacity>
          </View>
        }
      >
        <Text style={[TYPE.label, { color: colors.textSecondary, marginBottom: 14 }]}>
          Tentukan target jumlah kepala/pelanggan yang ingin Anda pangkas setiap hari untuk memantau performa di dashboard.
        </Text>
        <FormField
          label="JUMLAH KEPALA PER HARI"
          value={dailyTargetInput}
          onChangeText={setDailyTargetInput}
          type="num"
          placeholder="Contoh: 8, 10, atau 12"
        />
      </Sheet>

      {/* Opening & Closing Modals for Cashier */}
      <OpeningShiftModal visible={openingShiftOpen} onClose={() => setOpeningShiftOpen(false)} />
      <ClosingShiftModal visible={closingShiftOpen} onClose={() => setClosingShiftOpen(false)} />

      {/* App Download Modal */}
      <AppDownloadModal
        visible={downloadModalOpen}
        onClose={() => setDownloadModalOpen(false)}
        isOwner={user?.role === 'owner'}
      />

      {/* Set PIN 6 Digit Modal */}
      <Sheet
        visible={pinModalOpen}
        onClose={() => setPinModalOpen(false)}
        title="Atur PIN 6 Digit Akses Cepat"
        footer={
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <TouchableOpacity
              style={[st.modalActionBtn, { borderColor: colors.border, borderWidth: 1 }]}
              onPress={() => setPinModalOpen(false)}
            >
              <Text style={[TYPE.body, { color: colors.text }]}>Batal</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[st.modalActionBtn, { backgroundColor: colors.accent, flex: 1.6 }]}
              onPress={handleSavePin}
              disabled={newPinInput.length !== 6}
            >
              <Text style={[TYPE.body, { color: '#FFFFFF', fontWeight: '700' }]}>Simpan PIN</Text>
            </TouchableOpacity>
          </View>
        }
      >
        <Text style={[TYPE.label, { color: colors.textSecondary, marginBottom: 14 }]}>
          Masukkan 6 angka rahasia untuk membuka kunci aplikasi dan akses cepat kasir/barber tanpa repot mengetik email.
        </Text>
        <TextInput
          value={newPinInput}
          onChangeText={(txt) => setNewPinInput(txt.replace(/\D/g, '').slice(0, 6))}
          placeholder="••••••"
          placeholderTextColor={colors.textLight}
          keyboardType="number-pad"
          maxLength={6}
          secureTextEntry
          style={{
            borderWidth: 1.5,
            borderColor: colors.accent,
            borderRadius: 14,
            paddingVertical: 14,
            paddingHorizontal: 16,
            fontSize: 26,
            fontFamily: FONTS.monoSemiBold,
            textAlign: 'center',
            letterSpacing: 12,
            color: colors.text,
            backgroundColor: colors.fill,
            marginBottom: 10,
          }}
        />
      </Sheet>

      {/* Biometric & PIN Lock Modal */}
      <BiometricPinLockModal
        visible={lockModalOpen}
        userId={user?.id}
        userName={user?.name || 'Kasir'}
        userRole={user?.role || 'kasir'}
        outletName={outlet?.name || 'BarberEase POS'}
        onSuccess={() => setLockModalOpen(false)}
        onLogout={() => {
          setLockModalOpen(false);
          logout();
        }}
      />
    </SafeAreaView>
  );
};

const st = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 130, // Space for bottom tab bar and fab scissors
  },
  centerColumn: {
    maxWidth: 680,
    width: '100%',
    alignSelf: 'center',
  },
  headerWrap: {
    marginBottom: 16,
    paddingTop: 8,
  },
  profileHeroCard: {
    borderRadius: 20,
    borderWidth: 1,
    overflow: 'hidden',
    marginBottom: 18,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
  },
  profileHeroBody: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
  },
  avatarOuterRing: {
    width: 54,
    height: 54,
    borderRadius: 27,
    borderWidth: 2,
    borderColor: '#C59B27',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  avatarInner: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontSize: 16,
    fontWeight: '700',
    fontFamily: FONTS.sansBold,
  },
  avatarBadge: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  roleEnamelBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    borderWidth: 1,
  },
  roleEnamelText: {
    fontSize: 10,
    fontWeight: '700',
    fontFamily: FONTS.monoSemiBold,
    letterSpacing: 0.5,
  },
  editPassPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
    gap: 2,
  },
  groupCard: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 16,
    marginBottom: 16,
  },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  rowContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  printerPresetBox: {
    flexDirection: 'row',
    borderRadius: 10,
    padding: 3,
    gap: 4,
  },
  presetBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    alignItems: 'center',
  },
  presetBtnText: {
    fontSize: 11,
    fontWeight: '700',
    fontFamily: FONTS.sansSemiBold,
  },
  testBellPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    gap: 4,
  },
  testBellText: {
    fontSize: 11,
    fontWeight: '700',
    fontFamily: FONTS.sansSemiBold,
  },
  targetPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  targetPillText: {
    fontSize: 12,
    fontWeight: '700',
    fontFamily: FONTS.monoSemiBold,
  },
  themeToggleBox: {
    flexDirection: 'row',
    borderRadius: 10,
    padding: 3,
    gap: 4,
  },
  themeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    gap: 4,
  },
  themeBtnText: {
    fontSize: 11,
    fontWeight: '600',
  },
  customFlagBox: {
    width: 26,
    height: 18,
    borderRadius: 3,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#D4D0C5',
  },
  currOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 14,
    borderWidth: 1.5,
  },
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 16,
    borderRadius: 16,
    marginTop: 8,
    gap: 8,
  },
  logoutBtnText: {
    fontSize: 14,
    fontWeight: '700',
    fontFamily: FONTS.sansBold,
  },
  deleteAccountBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    marginTop: 10,
    gap: 6,
  },
  deleteAccountText: {
    fontSize: 12,
    fontWeight: '600',
  },
  modalActionBtn: {
    flex: 1,
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bepSummaryBox: {
    borderRadius: 14,
    padding: 14,
    marginTop: 12,
    borderWidth: 1,
    alignItems: 'center',
  },
});
