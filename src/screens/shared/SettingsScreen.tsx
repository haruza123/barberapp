import React, { useState } from 'react';
import { View, StyleSheet, ScrollView, TouchableOpacity, Alert, Linking } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Text, Portal, Modal, TextInput, Button, Divider, IconButton, Chip } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import * as Network from 'expo-network';
import { useAuth } from '../../context/AuthContext';
import { useAppTheme } from '../../context/ThemeContext';
import { supabase } from '../../config/supabase';
import { COLORS } from '../../constants/theme';

function parseGoogleMapsLink(text: string): { lat: number; lng: number } | null {
  // Format: @-6.123456,106.654321 or ?q=-6.123,106.654 or /place/-6.123,106.654
  const patterns = [
    /@(-?\d+\.\d+),(-?\d+\.\d+)/,
    /[?&]q=(-?\d+\.\d+),(-?\d+\.\d+)/,
    /\/place\/(-?\d+\.\d+),(-?\d+\.\d+)/,
    /ll=(-?\d+\.\d+),(-?\d+\.\d+)/,
    /(-?\d+\.\d{4,}),\s*(-?\d+\.\d{4,})/,
  ];
  for (const p of patterns) {
    const m = text.match(p);
    if (m) return { lat: parseFloat(m[1]), lng: parseFloat(m[2]) };
  }
  return null;
}

export const SettingsScreen: React.FC = () => {
  const { user, outlet, logout, refreshProfile } = useAuth();
  const { colors, isDark, mode, setMode } = useAppTheme();

  const [editProfileVisible, setEditProfileVisible] = useState(false);
  const [editOutletVisible, setEditOutletVisible] = useState(false);
  const [resetPwVisible, setResetPwVisible] = useState(false);

  const [profileName, setProfileName] = useState(user?.name || '');
  const [profilePhone, setProfilePhone] = useState(user?.phone || '');
  const [outletName, setOutletName] = useState(outlet?.name || '');
  const [outletPhone, setOutletPhone] = useState(outlet?.phone || '');
  const [outletAddress, setOutletAddress] = useState(outlet?.address || '');
  const [outletLat, setOutletLat] = useState(outlet?.latitude?.toString() || '');
  const [outletLng, setOutletLng] = useState(outlet?.longitude?.toString() || '');
  const [outletRadius, setOutletRadius] = useState(outlet?.geofence_radius_m?.toString() || '100');
  const [outletWifi, setOutletWifi] = useState(outlet?.wifi_ssid || '');
  const [outletQris, setOutletQris] = useState(outlet?.qris_data || '');
  const [mapsLink, setMapsLink] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [detectingLocation, setDetectingLocation] = useState(false);
  const [detectingWifi, setDetectingWifi] = useState(false);

  const saveProfile = async () => {
    if (!profileName.trim()) {
      Alert.alert('Gagal', 'Nama tidak boleh kosong');
      return;
    }
    setSaving(true);
    try {
      const { error } = await supabase
        .from('profiles')
        .update({ name: profileName.trim(), phone: profilePhone.trim() })
        .eq('id', user?.id);
      if (error) throw error;
      await refreshProfile();
      setEditProfileVisible(false);
      Alert.alert('Berhasil', 'Profil berhasil diperbarui');
    } catch (err: any) {
      Alert.alert('Gagal', err.message);
    } finally {
      setSaving(false);
    }
  };

  const saveOutlet = async () => {
    if (!outletName.trim()) {
      Alert.alert('Gagal', 'Nama outlet tidak boleh kosong');
      return;
    }
    setSaving(true);
    try {
      const fullPayload: Record<string, any> = {
        name: outletName.trim(),
        phone: outletPhone.trim(),
        address: outletAddress.trim(),
        latitude: outletLat ? parseFloat(outletLat) : null,
        longitude: outletLng ? parseFloat(outletLng) : null,
        geofence_radius_m: parseInt(outletRadius) || 100,
        wifi_ssid: outletWifi.trim() || null,
        qris_data: outletQris.trim() || null,
      };

      const { error } = await supabase
        .from('outlets')
        .update(fullPayload)
        .eq('id', outlet?.id);

      if (error && error.message?.includes('schema cache')) {
        const { error: basicError } = await supabase
          .from('outlets')
          .update({
            name: outletName.trim(),
            phone: outletPhone.trim(),
            address: outletAddress.trim(),
          })
          .eq('id', outlet?.id);

        if (basicError) throw basicError;
        await refreshProfile();
        setEditOutletVisible(false);
        Alert.alert(
          'Sebagian Tersimpan',
          'Data dasar outlet tersimpan, tapi kolom lokasi/WiFi/QRIS belum ada di database.\n\nJalankan file migration_attendance_security.sql di Supabase SQL Editor terlebih dahulu.'
        );
        return;
      }

      if (error) throw error;
      await refreshProfile();
      setEditOutletVisible(false);
      Alert.alert('Berhasil', 'Data outlet berhasil diperbarui');
    } catch (err: any) {
      Alert.alert('Gagal', err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleParseMapsLink = () => {
    const coords = parseGoogleMapsLink(mapsLink);
    if (coords) {
      setOutletLat(coords.lat.toString());
      setOutletLng(coords.lng.toString());
      setMapsLink('');
      Alert.alert('Berhasil', `Koordinat terdeteksi:\nLat: ${coords.lat}\nLng: ${coords.lng}`);
    } else {
      Alert.alert('Gagal', 'Tidak bisa membaca koordinat dari link tersebut. Coba paste link Google Maps yang mengandung koordinat.');
    }
  };

  const handleDetectLocation = async () => {
    setDetectingLocation(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Gagal', 'Izin lokasi ditolak');
        return;
      }
      const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      setOutletLat(loc.coords.latitude.toString());
      setOutletLng(loc.coords.longitude.toString());
      Alert.alert('Berhasil', `Lokasi saat ini:\nLat: ${loc.coords.latitude.toFixed(6)}\nLng: ${loc.coords.longitude.toFixed(6)}`);
    } catch {
      Alert.alert('Gagal', 'Gagal mendapatkan lokasi');
    } finally {
      setDetectingLocation(false);
    }
  };

  const handleDetectWifi = async () => {
    setDetectingWifi(true);
    try {
      const networkState = await Network.getNetworkStateAsync();
      if (networkState.type === Network.NetworkStateType.WIFI) {
        const ip = await Network.getIpAddressAsync();
        Alert.alert(
          'WiFi Terdeteksi',
          `Anda terhubung ke WiFi (IP: ${ip}).\n\nSayangnya Expo tidak bisa membaca nama SSID secara langsung di semua perangkat. Silakan masukkan nama SSID WiFi Anda secara manual.`,
          [{ text: 'OK' }]
        );
      } else {
        Alert.alert('Tidak Terhubung WiFi', 'Perangkat Anda tidak terhubung ke WiFi saat ini.');
      }
    } catch {
      Alert.alert('Gagal', 'Gagal memeriksa koneksi WiFi');
    } finally {
      setDetectingWifi(false);
    }
  };

  const resetPassword = async () => {
    if (newPassword.length < 6) {
      Alert.alert('Gagal', 'Kata sandi minimal 6 karakter');
      return;
    }
    if (newPassword !== confirmPassword) {
      Alert.alert('Gagal', 'Konfirmasi kata sandi tidak cocok');
      return;
    }
    setSaving(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw error;
      setResetPwVisible(false);
      setNewPassword('');
      setConfirmPassword('');
      Alert.alert('Berhasil', 'Password berhasil diubah');
    } catch (err: any) {
      Alert.alert('Gagal', err.message);
    } finally {
      setSaving(false);
    }
  };

  const confirmLogout = () => {
    Alert.alert('Keluar Akun', 'Yakin ingin keluar dari akun?', [
      { text: 'Batal', style: 'cancel' },
      { text: 'Keluar', style: 'destructive', onPress: logout },
    ]);
  };

  const getRoleLabel = (role?: string) => {
    switch (role) {
      case 'owner': return 'Pemilik';
      case 'cashier': return 'Kasir';
      case 'employee': return 'Karyawan';
      default: return '-';
    }
  };

  interface SettingsMenuItem {
    icon: string;
    title: string;
    onPress: () => void;
    color?: string;
    showChevron?: boolean;
    rightText?: string;
    roles?: string[];
  }

  const menuItems: SettingsMenuItem[] = [
    { icon: 'lock-reset', title: 'Atur Ulang Kata Sandi', onPress: () => setResetPwVisible(true), showChevron: true },
    { icon: 'information-outline', title: 'Tentang Aplikasi', onPress: () => Alert.alert('BarberEase POS', 'Versi 1.0.0\nDikembangkan oleh Muhammad Rizqi Winassyabani & BHC\n\nAplikasi manajemen barbershop lengkap.'), showChevron: true },
  ];

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]} edges={['top']}>
      <View style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <Text style={[styles.headerTitle, { color: colors.text }]}>Pengaturan</Text>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* Profile Card */}
        <TouchableOpacity style={[styles.profileCard, { backgroundColor: colors.surface, borderColor: colors.border }]} activeOpacity={0.7} onPress={() => {
          setProfileName(user?.name || '');
          setProfilePhone(user?.phone || '');
          setEditProfileVisible(true);
        }}>
          <View style={styles.profileAvatar}>
            <MaterialCommunityIcons name="account" size={28} color={colors.primary} />
          </View>
          <View style={styles.profileInfo}>
            <Text style={[styles.profileName, { color: colors.text }]}>{user?.name || '-'}</Text>
            <Text style={[styles.profileRole, { color: colors.textSecondary }]}>{getRoleLabel(user?.role)}</Text>
          </View>
          <MaterialCommunityIcons name="pencil-outline" size={20} color={colors.success} />
        </TouchableOpacity>

        {/* Outlet Card */}
        {user?.role === 'owner' && (
          <TouchableOpacity style={[styles.outletCard, { backgroundColor: colors.surface, borderColor: colors.border }]} activeOpacity={0.7} onPress={() => {
            setOutletName(outlet?.name || '');
            setOutletPhone(outlet?.phone || '');
            setOutletAddress(outlet?.address || '');
            setOutletLat(outlet?.latitude?.toString() || '');
            setOutletLng(outlet?.longitude?.toString() || '');
            setOutletRadius(outlet?.geofence_radius_m?.toString() || '100');
            setOutletWifi(outlet?.wifi_ssid || '');
            setOutletQris(outlet?.qris_data || '');
            setMapsLink('');
            setEditOutletVisible(true);
          }}>
            <View style={styles.outletAvatar}>
              <MaterialCommunityIcons name="store" size={24} color={colors.accent} />
            </View>
            <View style={styles.profileInfo}>
              <Text style={[styles.profileName, { color: colors.text }]}>{outlet?.name || '-'}</Text>
              <Text style={[styles.profileRole, { color: colors.textSecondary }]}>{outlet?.address || '-'}</Text>
            </View>
            <MaterialCommunityIcons name="pencil-outline" size={20} color={colors.success} />
          </TouchableOpacity>
        )}

        {/* Menu Items */}
        <View style={styles.menuSection}>
          <Text style={[styles.menuSectionTitle, { color: colors.textSecondary }]}>Menu</Text>
          {menuItems.map((item, index) => (
            <TouchableOpacity key={index} style={[styles.menuItem, { backgroundColor: colors.surface, borderBottomColor: colors.divider }]} activeOpacity={0.6} onPress={item.onPress}>
              <View style={styles.menuItemIcon}>
                <MaterialCommunityIcons name={item.icon as any} size={22} color={item.color || colors.text} />
              </View>
              <Text style={[styles.menuItemTitle, { color: colors.text }, item.color ? { color: item.color } : null]}>{item.title}</Text>
              {item.rightText && <Text style={[styles.menuItemRight, { color: colors.textSecondary }]}>{item.rightText}</Text>}
              {item.showChevron && <MaterialCommunityIcons name="chevron-right" size={20} color={colors.textLight} />}
            </TouchableOpacity>
          ))}
        </View>

        {/* Theme Toggle */}
        <View style={[styles.menuSection, { backgroundColor: colors.surface, borderRadius: 12, padding: 14, borderWidth: 1, borderColor: colors.border }]}>
          <Text style={[styles.menuSectionTitle, { color: colors.text }]}>Tema Aplikasi</Text>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
            {([
              { key: 'light' as const, icon: 'white-balance-sunny', label: 'Terang' },
              { key: 'dark' as const, icon: 'moon-waning-crescent', label: 'Gelap' },
              { key: 'system' as const, icon: 'cellphone', label: 'Sistem' },
            ]).map(opt => (
              <TouchableOpacity
                key={opt.key}
                onPress={() => setMode(opt.key)}
                activeOpacity={0.7}
                style={{
                  flex: 1,
                  paddingVertical: 10,
                  borderRadius: 10,
                  alignItems: 'center',
                  backgroundColor: mode === opt.key ? colors.accent : colors.background,
                  borderWidth: 1,
                  borderColor: mode === opt.key ? colors.accent : colors.border,
                }}
              >
                <MaterialCommunityIcons
                  name={opt.icon as any}
                  size={20}
                  color={mode === opt.key ? '#FFFFFF' : colors.textSecondary}
                />
                <Text style={{
                  fontSize: 11,
                  marginTop: 4,
                  fontWeight: mode === opt.key ? '600' : '400',
                  color: mode === opt.key ? '#FFFFFF' : colors.textSecondary,
                }}>
                  {opt.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* Logout */}
        <TouchableOpacity style={[styles.logoutButton, { backgroundColor: colors.surface, borderColor: colors.border }]} activeOpacity={0.7} onPress={confirmLogout}>
          <MaterialCommunityIcons name="logout" size={22} color={colors.error} />
          <Text style={[styles.logoutText, { color: colors.error }]}>Keluar</Text>
        </TouchableOpacity>

        <Text style={[styles.versionText, { color: colors.textLight }]}>BarberEase POS v1.0.0</Text>
      </ScrollView>

      {/* Edit Profile Modal */}
      <Portal>
        <Modal visible={editProfileVisible} onDismiss={() => setEditProfileVisible(false)} contentContainerStyle={styles.modal}>
          <View style={styles.modalHeaderRow}>
            <Text style={styles.modalTitle}>Edit Profil</Text>
            <IconButton icon="close" size={20} onPress={() => setEditProfileVisible(false)} />
          </View>
          <Divider />
          <View style={styles.modalBody}>
            <TextInput label="Nama" value={profileName} onChangeText={setProfileName} mode="outlined" style={styles.input} outlineColor={colors.border} activeOutlineColor={colors.primary} />
            <TextInput label="No. HP" value={profilePhone} onChangeText={setProfilePhone} mode="outlined" style={styles.input} keyboardType="phone-pad" outlineColor={colors.border} activeOutlineColor={colors.primary} />
            <Button mode="contained" onPress={saveProfile} loading={saving} disabled={saving} style={styles.saveButton} buttonColor={colors.accent}>
              Simpan
            </Button>
          </View>
        </Modal>
      </Portal>

      {/* Edit Outlet Modal */}
      <Portal>
        <Modal visible={editOutletVisible} onDismiss={() => setEditOutletVisible(false)} contentContainerStyle={styles.modal}>
          <View style={styles.modalHeaderRow}>
            <Text style={styles.modalTitle}>Edit Outlet</Text>
            <IconButton icon="close" size={20} onPress={() => setEditOutletVisible(false)} />
          </View>
          <Divider />
          <ScrollView style={{ maxHeight: 500 }}>
            <View style={styles.modalBody}>
              <TextInput label="Nama Outlet" value={outletName} onChangeText={setOutletName} mode="outlined" style={styles.input} outlineColor={colors.border} activeOutlineColor={colors.primary} />
              <TextInput label="No. HP Outlet" value={outletPhone} onChangeText={setOutletPhone} mode="outlined" style={styles.input} keyboardType="phone-pad" outlineColor={colors.border} activeOutlineColor={colors.primary} />
              <TextInput label="Alamat" value={outletAddress} onChangeText={setOutletAddress} mode="outlined" style={styles.input} multiline numberOfLines={2} outlineColor={colors.border} activeOutlineColor={colors.primary} />

              <Divider style={{ marginVertical: 10 }} />
              <Text style={styles.sectionLabel}>Lokasi Outlet (untuk absensi GPS)</Text>

              {/* Google Maps link input */}
              <TextInput
                label="Paste link Google Maps"
                value={mapsLink}
                onChangeText={setMapsLink}
                mode="outlined"
                style={styles.input}
                outlineColor={colors.border}
                activeOutlineColor={colors.primary}
                placeholder="https://maps.google.com/..."
                right={
                  mapsLink.length > 5
                    ? <TextInput.Icon icon="check" onPress={handleParseMapsLink} />
                    : undefined
                }
              />
              <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
                <Button
                  mode="outlined"
                  compact
                  icon="crosshairs-gps"
                  onPress={handleDetectLocation}
                  loading={detectingLocation}
                  disabled={detectingLocation}
                  style={{ flex: 1 }}
                  labelStyle={{ fontSize: 11 }}
                >
                  Pakai Lokasi Saat Ini
                </Button>
              </View>

              <View style={{ flexDirection: 'row', gap: 8 }}>
                <TextInput label="Latitude" value={outletLat} onChangeText={setOutletLat} mode="outlined" style={[styles.input, { flex: 1 }]} keyboardType="numeric" outlineColor={colors.border} activeOutlineColor={colors.primary} />
                <TextInput label="Longitude" value={outletLng} onChangeText={setOutletLng} mode="outlined" style={[styles.input, { flex: 1 }]} keyboardType="numeric" outlineColor={colors.border} activeOutlineColor={colors.primary} />
              </View>
              <TextInput label="Radius Geofence (meter)" value={outletRadius} onChangeText={setOutletRadius} mode="outlined" style={styles.input} keyboardType="numeric" outlineColor={colors.border} activeOutlineColor={colors.primary} />

              {outletLat && outletLng && (
                <Chip icon="map-marker-check" style={{ marginBottom: 12, backgroundColor: '#E8F5E9' }}>
                  Lokasi: {parseFloat(outletLat).toFixed(5)}, {parseFloat(outletLng).toFixed(5)}
                </Chip>
              )}

              <Divider style={{ marginVertical: 10 }} />
              <Text style={styles.sectionLabel}>WiFi Outlet (untuk verifikasi absensi)</Text>
              <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
                <TextInput
                  label="Nama SSID WiFi"
                  value={outletWifi}
                  onChangeText={setOutletWifi}
                  mode="outlined"
                  style={[styles.input, { flex: 1 }]}
                  outlineColor={colors.border}
                  activeOutlineColor={colors.primary}
                  placeholder="cth: BarberShop-WiFi"
                />
                <Button
                  mode="outlined"
                  compact
                  icon="wifi"
                  onPress={handleDetectWifi}
                  loading={detectingWifi}
                  disabled={detectingWifi}
                  style={{ marginTop: 6 }}
                  labelStyle={{ fontSize: 10 }}
                >
                  Cek
                </Button>
              </View>
              <Text style={{ fontSize: 11, color: colors.textLight, marginBottom: 12, marginTop: -8 }}>
                Masukkan nama WiFi outlet Anda. Karyawan harus terhubung WiFi ini saat absensi.
              </Text>

              <Divider style={{ marginVertical: 10 }} />
              <Text style={styles.sectionLabel}>Pembayaran QRIS</Text>
              <TextInput
                label="Data QRIS"
                value={outletQris}
                onChangeText={setOutletQris}
                mode="outlined"
                style={styles.input}
                outlineColor={colors.border}
                activeOutlineColor={colors.primary}
                placeholder="Paste string QRIS dari provider"
                multiline
                numberOfLines={3}
              />
              <View style={{ backgroundColor: '#E3F2FD', borderRadius: 8, padding: 12, marginBottom: 14 }}>
                <Text style={{ fontSize: 12, color: '#1565C0', lineHeight: 18 }}>
                  Cara mendapatkan data QRIS:{'\n'}
                  1. Buka aplikasi e-wallet merchant (GoPay/OVO/Dana/ShopeePay){'\n'}
                  2. Masuk ke menu "QRIS Merchant" atau "Terima Pembayaran"{'\n'}
                  3. Screenshot QR code lalu scan ulang pakai app QR scanner{'\n'}
                  4. Copy teks yang muncul (biasanya diawali "0002..."){'\n'}
                  5. Paste string tersebut di sini
                </Text>
              </View>

              <Button mode="contained" onPress={saveOutlet} loading={saving} disabled={saving} style={styles.saveButton} buttonColor={colors.accent}>
                Simpan
              </Button>
            </View>
          </ScrollView>
        </Modal>
      </Portal>

      {/* Atur Ulang Kata Sandi Modal */}
      <Portal>
        <Modal visible={resetPwVisible} onDismiss={() => setResetPwVisible(false)} contentContainerStyle={styles.modal}>
          <View style={styles.modalHeaderRow}>
            <Text style={styles.modalTitle}>Atur Ulang Kata Sandi</Text>
            <IconButton icon="close" size={20} onPress={() => setResetPwVisible(false)} />
          </View>
          <Divider />
          <View style={styles.modalBody}>
            <TextInput label="Kata Sandi Baru" value={newPassword} onChangeText={setNewPassword} mode="outlined" style={styles.input} secureTextEntry outlineColor={colors.border} activeOutlineColor={colors.primary} />
            <TextInput label="Konfirmasi Kata Sandi" value={confirmPassword} onChangeText={setConfirmPassword} mode="outlined" style={styles.input} secureTextEntry outlineColor={colors.border} activeOutlineColor={colors.primary} />
            <Button mode="contained" onPress={resetPassword} loading={saving} disabled={saving} style={styles.saveButton} buttonColor={colors.accent}>
              Ubah Password
            </Button>
          </View>
        </Modal>
      </Portal>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  header: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 16 },
  headerTitle: { fontSize: 24, fontWeight: 'bold', color: COLORS.text },
  scrollContent: { paddingHorizontal: 16, paddingBottom: 40 },
  profileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.primaryLight,
    borderRadius: 14,
    padding: 16,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#D1E3F6',
  },
  profileAvatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
  },
  profileInfo: { flex: 1 },
  profileName: { fontSize: 16, fontWeight: '700', color: COLORS.text },
  profileRole: { fontSize: 13, color: COLORS.textSecondary, marginTop: 2 },
  outletCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderRadius: 14,
    padding: 16,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  outletAvatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: COLORS.accentLight,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
  },
  menuSection: { marginBottom: 20 },
  menuSectionTitle: { fontSize: 14, fontWeight: '600', color: COLORS.textSecondary, marginBottom: 10, marginLeft: 4 },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.divider,
  },
  menuItemIcon: { marginRight: 14 },
  menuItemTitle: { flex: 1, fontSize: 15, color: COLORS.text },
  menuItemRight: { fontSize: 13, color: COLORS.textSecondary, marginRight: 8 },
  logoutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.errorLight,
    borderRadius: 12,
    padding: 14,
    marginBottom: 16,
    gap: 8,
  },
  logoutText: { fontSize: 15, fontWeight: '600', color: COLORS.error },
  versionText: { textAlign: 'center', fontSize: 12, color: COLORS.textLight, marginBottom: 20 },
  modal: { backgroundColor: COLORS.surface, margin: 20, borderRadius: 16 },
  modalHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingLeft: 20, paddingRight: 8, paddingVertical: 4 },
  modalTitle: { fontSize: 18, fontWeight: 'bold', color: COLORS.text },
  modalBody: { padding: 20 },
  input: { marginBottom: 14, backgroundColor: COLORS.surface },
  saveButton: { marginTop: 8, borderRadius: 8 },
  sectionLabel: { fontSize: 14, fontWeight: '600', color: COLORS.textSecondary, marginBottom: 10 },
});
