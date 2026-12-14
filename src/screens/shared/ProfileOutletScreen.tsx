import React, { useState } from 'react';
import { View, StyleSheet, ScrollView, TouchableOpacity, Alert, RefreshControl } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Text, ActivityIndicator } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import * as Location from 'expo-location';
import * as Network from 'expo-network';
import { useAuth } from '../../context/AuthContext';
import { useAppTheme } from '../../context/ThemeContext';
import { formatRupiah } from '../../constants/theme';
import { supabase } from '../../config/supabase';
import { FONTS, TYPE } from '../../constants/typography';
import { FormField, Sheet } from '../../components';

function parseGoogleMapsLink(text: string): { lat: number; lng: number } | null {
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

export const ProfileOutletScreen: React.FC = () => {
  const navigation = useNavigation();
  const { user, outlet, refreshProfile } = useAuth();
  const { colors } = useAppTheme();

  const [editProfileOpen, setEditProfileOpen] = useState(false);
  const [editOutletOpen, setEditOutletOpen] = useState(false);

  const [profileName, setProfileName] = useState(user?.name || '');
  const [profilePhone, setProfilePhone] = useState(user?.phone || '');

  const [outletName, setOutletName] = useState(outlet?.name || '');
  const [outletPhone, setOutletPhone] = useState(outlet?.phone || '');
  const [outletAddress, setOutletAddress] = useState(outlet?.address || '');
  const [outletShiftStart, setOutletShiftStart] = useState(outlet?.shift_start_time?.slice(0, 5) || '09:00');
  const [outletShiftEnd, setOutletShiftEnd] = useState(outlet?.shift_end_time?.slice(0, 5) || '21:00');
  const [outletLat, setOutletLat] = useState(outlet?.latitude?.toString() || '');
  const [outletLng, setOutletLng] = useState(outlet?.longitude?.toString() || '');
  const [outletRadius, setOutletRadius] = useState(outlet?.geofence_radius_m?.toString() || '100');
  const [outletWifi, setOutletWifi] = useState(outlet?.wifi_ssid || '');
  const [outletQris, setOutletQris] = useState(outlet?.qris_data || '');
  const [outletRequiresDp, setOutletRequiresDp] = useState(outlet?.requires_dp || false);
  const [outletDpType, setOutletDpType] = useState<'fixed' | 'percentage'>(outlet?.dp_type || 'fixed');
  const [outletDpAmount, setOutletDpAmount] = useState(outlet?.dp_amount?.toString() || '0');
  // Aturan poin pelanggan. 0 berarti mati.
  const [pointsEarnPer, setPointsEarnPer] = useState(String(outlet?.points_earn_per ?? 0));
  const [taxRate, setTaxRate] = useState(String(outlet?.tax_rate ?? 0));
  const [taxInclusive, setTaxInclusive] = useState(outlet?.tax_inclusive ? 'yes' : 'no');
  const [taxName, setTaxName] = useState(outlet?.tax_name || 'PPN');
  const [lateTolerance, setLateTolerance] = useState(String(outlet?.late_tolerance_minutes ?? 0));
  const [maxShiftHours, setMaxShiftHours] = useState(String(outlet?.max_shift_hours ?? 0));
  const [pointValue, setPointValue] = useState(String(outlet?.point_value ?? 0));
  const [pointsMinRedeem, setPointsMinRedeem] = useState(String(outlet?.points_min_redeem ?? 0));
  const [pointsMaxPct, setPointsMaxPct] = useState(String(outlet?.points_max_pct ?? 100));
  const [mapsLink, setMapsLink] = useState('');
  const [saving, setSaving] = useState(false);
  const [detectingLocation, setDetectingLocation] = useState(false);
  const [detectingWifi, setDetectingWifi] = useState(false);

  const initials = (user?.name || 'U').split(' ').map((w: string) => w[0]).join('').substring(0, 2).toUpperCase();
  const getRoleLabel = (role?: string) => {
    switch (role) { case 'owner': return 'Pemilik'; case 'cashier': return 'Kasir'; case 'employee': return 'Karyawan'; default: return '-'; }
  };

  const saveProfile = async () => {
    if (!profileName.trim()) { Alert.alert('Gagal', 'Nama tidak boleh kosong'); return; }
    setSaving(true);
    try {
      const { error } = await supabase.from('profiles').update({ name: profileName.trim(), phone: profilePhone.trim() }).eq('id', user?.id);
      if (error) throw error;
      await refreshProfile();
      setEditProfileOpen(false);
      Alert.alert('Berhasil', 'Profil berhasil diperbarui');
    } catch (err: any) { Alert.alert('Gagal', err.message); } finally { setSaving(false); }
  };

  const saveOutlet = async () => {
    if (!outletName.trim()) { Alert.alert('Gagal', 'Nama outlet tidak boleh kosong'); return; }
    setSaving(true);
    try {
      const payload: Record<string, any> = {
        name: outletName.trim(), phone: outletPhone.trim(), address: outletAddress.trim(),
        shift_start_time: outletShiftStart.trim() || '09:00',
        shift_end_time: outletShiftEnd.trim() || '21:00',
        latitude: outletLat ? parseFloat(outletLat) : null, longitude: outletLng ? parseFloat(outletLng) : null,
        geofence_radius_m: parseInt(outletRadius) || 100, wifi_ssid: outletWifi.trim() || null, qris_data: outletQris.trim() || null,
        requires_dp: outletRequiresDp,
        dp_type: outletDpType,
        dp_amount: parseFloat(outletDpAmount) || 0,
      };
      // Kolom poin baru ada setelah migrasi promo/tip/poin dijalankan.
      if (outlet && 'point_value' in outlet) {
        payload.points_earn_per = Math.max(0, parseFloat(pointsEarnPer) || 0);
        payload.point_value = Math.max(0, parseFloat(pointValue) || 0);
        payload.points_min_redeem = Math.max(0, parseInt(pointsMinRedeem, 10) || 0);
        payload.points_max_pct = Math.min(100, Math.max(0, parseFloat(pointsMaxPct) || 0));
      }
      // Kolom pajak dan kebijakan absensi baru ada setelah migrasi tahap 6 dijalankan.
      if (outlet && 'tax_rate' in outlet) {
        payload.tax_rate = Math.min(100, Math.max(0, parseFloat(taxRate.replace(',', '.')) || 0));
        payload.tax_inclusive = taxInclusive === 'yes';
        payload.tax_name = taxName.trim() || 'PPN';
        payload.late_tolerance_minutes = Math.min(240, Math.max(0, parseInt(lateTolerance, 10) || 0));
        payload.max_shift_hours = Math.min(24, Math.max(0, parseInt(maxShiftHours, 10) || 0));
      }
      const { error } = await supabase.from('outlets').update(payload).eq('id', outlet?.id);
      if (error && error.message?.includes('schema cache')) {
        const { error: e2 } = await supabase.from('outlets').update({ name: outletName.trim(), phone: outletPhone.trim(), address: outletAddress.trim() }).eq('id', outlet?.id);
        if (e2) throw e2;
        await refreshProfile();
        setEditOutletOpen(false);
        Alert.alert('Sebagian Tersimpan', 'Data dasar outlet tersimpan, tapi kolom lokasi/WiFi/QRIS belum ada di database.');
        return;
      }
      if (error) throw error;
      await refreshProfile();
      setEditOutletOpen(false);
      Alert.alert('Berhasil', 'Data outlet berhasil diperbarui');
    } catch (err: any) { Alert.alert('Gagal', err.message); } finally { setSaving(false); }
  };

  const handleParseMapsLink = () => {
    const coords = parseGoogleMapsLink(mapsLink);
    if (coords) { setOutletLat(coords.lat.toString()); setOutletLng(coords.lng.toString()); setMapsLink(''); Alert.alert('Berhasil', `Koordinat: ${coords.lat}, ${coords.lng}`); }
    else { Alert.alert('Gagal', 'Tidak bisa membaca koordinat dari link tersebut.'); }
  };

  const handleDetectLocation = async () => {
    setDetectingLocation(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') { Alert.alert('Gagal', 'Izin lokasi ditolak'); return; }
      const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      setOutletLat(loc.coords.latitude.toString()); setOutletLng(loc.coords.longitude.toString());
      Alert.alert('Berhasil', `Lat: ${loc.coords.latitude.toFixed(6)}, Lng: ${loc.coords.longitude.toFixed(6)}`);
    } catch { Alert.alert('Gagal', 'Gagal mendapatkan lokasi'); } finally { setDetectingLocation(false); }
  };

  const handleDetectWifi = async () => {
    setDetectingWifi(true);
    try {
      const ns = await Network.getNetworkStateAsync();
      if (ns.type === Network.NetworkStateType.WIFI) {
        const ip = await Network.getIpAddressAsync();
        Alert.alert('WiFi Terdeteksi', `IP: ${ip}. Masukkan nama SSID WiFi secara manual.`);
      } else { Alert.alert('Tidak Terhubung WiFi', 'Perangkat tidak terhubung WiFi.'); }
    } catch { Alert.alert('Gagal', 'Gagal memeriksa koneksi WiFi'); } finally { setDetectingWifi(false); }
  };

  const openEditProfile = () => {
    setProfileName(user?.name || '');
    setProfilePhone(user?.phone || '');
    setEditProfileOpen(true);
  };

  const openEditOutlet = () => {
    setOutletName(outlet?.name || ''); setOutletPhone(outlet?.phone || ''); setOutletAddress(outlet?.address || '');
    setOutletShiftStart(outlet?.shift_start_time?.slice(0, 5) || '09:00');
    setOutletShiftEnd(outlet?.shift_end_time?.slice(0, 5) || '21:00');
    setOutletLat(outlet?.latitude?.toString() || ''); setOutletLng(outlet?.longitude?.toString() || '');
    setOutletRadius(outlet?.geofence_radius_m?.toString() || '100'); setOutletWifi(outlet?.wifi_ssid || '');
    setOutletQris(outlet?.qris_data || ''); setMapsLink('');
    setOutletRequiresDp(outlet?.requires_dp || false);
    setOutletDpType(outlet?.dp_type || 'fixed');
    setOutletDpAmount(outlet?.dp_amount?.toString() || '0');
    setEditOutletOpen(true);
  };

  const SheetFooter = ({ onCancel, onSave }: { onCancel: () => void; onSave: () => void }) => (
    <View style={{ flexDirection: 'row', gap: 10 }}>
      <TouchableOpacity style={[st.cancelBtn, { borderColor: colors.border }]} onPress={onCancel}>
        <Text style={[TYPE.body, { color: colors.text }]}>Batal</Text>
      </TouchableOpacity>
      <TouchableOpacity style={[st.saveBtn, { backgroundColor: colors.accent, opacity: saving ? 0.7 : 1 }]} onPress={onSave} disabled={saving}>
        {saving ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Text style={[TYPE.body, { color: '#FFFFFF' }]}>Simpan</Text>}
      </TouchableOpacity>
    </View>
  );

  const InfoRow = ({ icon, label, value, onPress }: { icon: string; label: string; value: string; onPress?: () => void }) => (
    <TouchableOpacity style={[st.infoRow, { borderBottomColor: colors.divider }]} activeOpacity={onPress ? 0.7 : 1} onPress={onPress} disabled={!onPress}>
      <View style={[st.infoIcon, { backgroundColor: colors.fill }]}>
        <MaterialCommunityIcons name={icon as any} size={18} color={colors.text} />
      </View>
      <View style={{ flex: 1, marginLeft: 12 }}>
        <Text style={[TYPE.label, { color: colors.textLight }]}>{label}</Text>
        <Text style={[TYPE.body, { color: colors.text, marginTop: 2 }]}>{value || '-'}</Text>
      </View>
      {onPress && <MaterialCommunityIcons name="pencil-outline" size={18} color={colors.textLight} />}
    </TouchableOpacity>
  );

  return (
    <SafeAreaView style={[st.container, { backgroundColor: colors.background }]} edges={['top']}>
      {/* Header */}
      <View style={st.header}>
        <TouchableOpacity style={[st.backBtn, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]} onPress={() => navigation.goBack()} activeOpacity={0.7}>
          <MaterialCommunityIcons name="arrow-left" size={20} color={colors.text} />
        </TouchableOpacity>
        <Text style={[TYPE.h3, { color: colors.text, marginLeft: 12 }]}>Profil & Outlet</Text>
      </View>

      <ScrollView contentContainerStyle={{ paddingBottom: 40 }} showsVerticalScrollIndicator={false} refreshControl={<RefreshControl refreshing={false} onRefresh={refreshProfile} />}>
        {/* Profile card */}
        <TouchableOpacity style={[st.profileCard, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]} activeOpacity={0.7} onPress={openEditProfile}>
          <View style={[st.avatar, { backgroundColor: colors.text }]}>
            <Text style={{ fontSize: 18, fontWeight: '700', color: colors.surface, fontFamily: FONTS.sansBold }}>{initials}</Text>
          </View>
          <View style={{ flex: 1, marginLeft: 16 }}>
            <Text style={[TYPE.title, { color: colors.text }]}>{user?.name || '-'}</Text>
            <Text style={[TYPE.bodyMuted, { color: colors.textSecondary, marginTop: 2 }]}>{getRoleLabel(user?.role)}</Text>
            {user?.phone ? <Text style={[TYPE.monoSm, { color: colors.textLight, marginTop: 2 }]}>{user.phone}</Text> : null}
            <Text style={[TYPE.monoXs, { color: colors.textLight, marginTop: 2 }]}>{user?.email}</Text>
          </View>
          <MaterialCommunityIcons name="pencil-outline" size={18} color={colors.textLight} />
        </TouchableOpacity>

        {/* Outlet section */}
        <View style={st.section}>
          <View style={st.sectionHeader}>
            <Text style={[TYPE.overline, { color: colors.textLight }]}>OUTLET</Text>
            {user?.role === 'owner' && (
              <TouchableOpacity onPress={openEditOutlet}>
                <Text style={[TYPE.labelSemiBold, { color: colors.accent }]}>Edit</Text>
              </TouchableOpacity>
            )}
          </View>
          <View style={[st.card, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
            <InfoRow icon="storefront-outline" label="Nama Outlet" value={outlet?.name || '-'} />
            <InfoRow icon="phone-outline" label="Telepon" value={outlet?.phone || '-'} />
            <InfoRow icon="map-marker-outline" label="Alamat" value={outlet?.address || '-'} />
          </View>
        </View>

        {/* Location section */}
        <View style={st.section}>
          <Text style={[TYPE.overline, { color: colors.textLight, paddingHorizontal: 18 }]}>LOKASI & ABSENSI</Text>
          <View style={[st.card, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
            <InfoRow
              icon="crosshairs-gps"
              label="Koordinat GPS"
              value={outlet?.latitude && outlet?.longitude ? `${outlet.latitude.toFixed(5)}, ${outlet.longitude.toFixed(5)}` : 'Belum diatur'}
            />
            <InfoRow
              icon="map-marker-radius-outline"
              label="Radius Geofence"
              value={outlet?.geofence_radius_m ? `${outlet.geofence_radius_m} meter` : 'Belum diatur'}
            />
            <InfoRow
              icon="wifi"
              label="WiFi SSID"
              value={outlet?.wifi_ssid || 'Belum diatur'}
            />
            <InfoRow
              icon="clock-outline"
              label="Jam Operasional"
              value={outlet?.shift_start_time ? `${outlet.shift_start_time.slice(0, 5)} – ${(outlet.shift_end_time || '21:00').slice(0, 5)}` : 'Belum diatur'}
            />
          </View>
        </View>

        {/* QRIS & DP section */}
        <View style={st.section}>
          <Text style={[TYPE.overline, { color: colors.textLight, paddingHorizontal: 18 }]}>PEMBAYARAN & UANG MUKA</Text>
          <View style={[st.card, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
            <InfoRow
              icon="qrcode"
              label="QRIS Outlet"
              value={outlet?.qris_data ? 'Sudah diatur (Bisa scan bayar)' : 'Belum diatur'}
            />
            <InfoRow
              icon="cash-clock"
              label="Uang Muka (DP) Online"
              value={outlet?.requires_dp
                ? (outlet.dp_type === 'percentage'
                    ? `Wajib DP (${outlet.dp_amount}%)`
                    : `Wajib DP (${formatRupiah(outlet.dp_amount || 0)})`)
                : 'Nonaktif (Pelanggan Booking Bebas DP)'}
            />
          </View>
        </View>

        {/* Stats */}
        <View style={st.section}>
          <Text style={[TYPE.overline, { color: colors.textLight, paddingHorizontal: 18 }]}>INFO</Text>
          <View style={[st.card, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
            <InfoRow icon="identifier" label="Outlet ID" value={outlet?.id?.substring(0, 8).toUpperCase() || '-'} />
            <View style={[st.infoRow, { borderBottomWidth: 0 }]}>
              <View style={[st.infoIcon, { backgroundColor: colors.fill }]}>
                <MaterialCommunityIcons name="calendar-outline" size={18} color={colors.text} />
              </View>
              <View style={{ flex: 1, marginLeft: 12 }}>
                <Text style={[TYPE.label, { color: colors.textLight }]}>Terdaftar sejak</Text>
                <Text style={[TYPE.monoSm, { color: colors.text, marginTop: 2 }]}>
                  {outlet?.created_at ? new Date(outlet.created_at).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' }) : '-'}
                </Text>
              </View>
            </View>
          </View>
        </View>
      </ScrollView>

      {/* Edit Profile Sheet */}
      <Sheet visible={editProfileOpen} onClose={() => setEditProfileOpen(false)} title="Edit Profil" footer={<SheetFooter onCancel={() => setEditProfileOpen(false)} onSave={saveProfile} />}>
        <FormField label="NAMA" value={profileName} onChangeText={setProfileName} placeholder="Nama lengkap" />
        <FormField label="NO. HP" value={profilePhone} onChangeText={setProfilePhone} placeholder="08xxxxxxxxxx" />
      </Sheet>

      {/* Edit Outlet Sheet */}
      <Sheet visible={editOutletOpen} onClose={() => setEditOutletOpen(false)} title="Edit Outlet" footer={<SheetFooter onCancel={() => setEditOutletOpen(false)} onSave={saveOutlet} />}>
        <FormField label="NAMA OUTLET" value={outletName} onChangeText={setOutletName} placeholder="Nama outlet" />
        <FormField label="NO. HP OUTLET" value={outletPhone} onChangeText={setOutletPhone} placeholder="08xxxxxxxxxx" />
        <FormField label="ALAMAT" value={outletAddress} onChangeText={setOutletAddress} placeholder="Alamat lengkap" />
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <View style={{ flex: 1 }}>
            <FormField label="JAM BUKA (HH:MM)" value={outletShiftStart} onChangeText={setOutletShiftStart} placeholder="09:00" />
          </View>
          <View style={{ flex: 1 }}>
            <FormField label="JAM TUTUP (HH:MM)" value={outletShiftEnd} onChangeText={setOutletShiftEnd} placeholder="21:00" />
          </View>
        </View>

        <View style={[st.sheetDivider, { borderTopColor: colors.divider }]} />
        <Text style={[TYPE.overline, { color: colors.textLight, marginBottom: 10 }]}>LOKASI (GPS ABSENSI)</Text>

        <FormField label="PASTE LINK GOOGLE MAPS" value={mapsLink} onChangeText={setMapsLink} placeholder="https://maps.google.com/..." />
        {mapsLink.length > 5 && (
          <TouchableOpacity style={[st.smallBtn, { borderColor: colors.borderSubtle }]} onPress={handleParseMapsLink}>
            <Text style={[TYPE.label, { color: colors.accent }]}>Parse Koordinat</Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity style={[st.smallBtn, { borderColor: colors.borderSubtle }]} onPress={handleDetectLocation} disabled={detectingLocation}>
          <MaterialCommunityIcons name="crosshairs-gps" size={16} color={colors.accent} />
          <Text style={[TYPE.label, { color: colors.accent, marginLeft: 6 }]}>{detectingLocation ? 'Mendeteksi...' : 'Pakai Lokasi Saat Ini'}</Text>
        </TouchableOpacity>

        <View style={{ flexDirection: 'row', gap: 8 }}>
          <View style={{ flex: 1 }}><FormField label="LATITUDE" type="num" value={outletLat} onChangeText={setOutletLat} placeholder="0" /></View>
          <View style={{ flex: 1 }}><FormField label="LONGITUDE" type="num" value={outletLng} onChangeText={setOutletLng} placeholder="0" /></View>
        </View>
        <FormField label="RADIUS (METER)" type="num" value={outletRadius} onChangeText={setOutletRadius} placeholder="100" />

        {outletLat && outletLng ? (
          <View style={[st.coordBadge, { backgroundColor: colors.successLight }]}>
            <MaterialCommunityIcons name="map-marker-check" size={16} color={colors.successInk} />
            <Text style={[TYPE.label, { color: colors.successInk, marginLeft: 6 }]}>
              Lokasi: {parseFloat(outletLat).toFixed(5)}, {parseFloat(outletLng).toFixed(5)}
            </Text>
          </View>
        ) : null}

        <View style={[st.sheetDivider, { borderTopColor: colors.divider }]} />
        <Text style={[TYPE.overline, { color: colors.textLight, marginBottom: 10 }]}>WIFI OUTLET</Text>
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
          <View style={{ flex: 1 }}><FormField label="NAMA SSID" value={outletWifi} onChangeText={setOutletWifi} placeholder="WiFi-Outlet" /></View>
          <TouchableOpacity style={[st.smallBtn, { borderColor: colors.borderSubtle, marginBottom: 14 }]} onPress={handleDetectWifi} disabled={detectingWifi}>
            <MaterialCommunityIcons name="wifi" size={16} color={colors.accent} />
            <Text style={[TYPE.label, { color: colors.accent, marginLeft: 4 }]}>{detectingWifi ? '...' : 'Cek'}</Text>
          </TouchableOpacity>
        </View>

        <View style={[st.sheetDivider, { borderTopColor: colors.divider }]} />
        <Text style={[TYPE.overline, { color: colors.textLight, marginBottom: 10 }]}>PEMBAYARAN QRIS</Text>
        <FormField label="DATA QRIS" value={outletQris} onChangeText={setOutletQris} placeholder="Paste data QRIS" />

        <View style={[st.sheetDivider, { borderTopColor: colors.divider }]} />
        <Text style={[TYPE.overline, { color: colors.textLight, marginBottom: 10 }]}>UANG MUKA (DP) BOOKING ONLINE</Text>
        <FormField
          label="STATUS DP BOOKING"
          type="chips"
          value={outletRequiresDp ? 'yes' : 'no'}
          options={[
            { label: 'Nonaktif (Gratis)', value: 'no' },
            { label: 'Wajib DP', value: 'yes' },
          ]}
          onSelect={(v) => setOutletRequiresDp(v === 'yes')}
        />
        {outletRequiresDp && (
          <>
            <FormField
              label="TIPE NOMINAL DP"
              type="chips"
              value={outletDpType}
              options={[
                { label: 'Nominal Tetap (Rp)', value: 'fixed' },
                { label: 'Persentase (%)', value: 'percentage' },
              ]}
              onSelect={(v) => setOutletDpType(v as any)}
            />
            <FormField
              label={outletDpType === 'percentage' ? 'PERSENTASE DP (%)' : 'NOMINAL DP (RP)'}
              type="num"
              value={outletDpAmount}
              onChangeText={setOutletDpAmount}
              placeholder={outletDpType === 'percentage' ? 'cth: 30' : 'cth: 20000'}
            />
          </>
        )}
        {outlet && 'point_value' in outlet && (
          <>
            <Text style={[TYPE.overline, { color: colors.textSecondary, marginTop: 16, marginBottom: 4 }]}>POIN PELANGGAN</Text>
            <Text style={[TYPE.label, { color: colors.textLight, marginBottom: 8 }]}>
              Isi 0 untuk mematikan. Contoh: 10000 dan 100 berarti belanja Rp10.000 dapat 1 poin, dan 1 poin bernilai Rp100 saat ditukar.
            </Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1 }}><FormField label="BELANJA PER 1 POIN (RP)" type="num" value={pointsEarnPer} onChangeText={setPointsEarnPer} placeholder="0" /></View>
              <View style={{ flex: 1 }}><FormField label="NILAI 1 POIN (RP)" type="num" value={pointValue} onChangeText={setPointValue} placeholder="0" /></View>
            </View>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1 }}><FormField label="MINIMAL TUKAR (POIN)" type="num" value={pointsMinRedeem} onChangeText={setPointsMinRedeem} placeholder="0" /></View>
              <View style={{ flex: 1 }}><FormField label="MAKS POTONGAN (% BELANJA)" type="num" value={pointsMaxPct} onChangeText={setPointsMaxPct} placeholder="100" /></View>
            </View>
          </>
        )}
        {outlet && 'tax_rate' in outlet && (
          <>
            <Text style={[TYPE.overline, { color: colors.textSecondary, marginTop: 16, marginBottom: 4 }]}>PAJAK</Text>
            <Text style={[TYPE.label, { color: colors.textLight, marginBottom: 8 }]}>
              Isi tarif 0 untuk mematikan. Berlaku untuk transaksi berikutnya; transaksi lama tidak berubah.
            </Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1 }}><FormField label="NAMA PAJAK" value={taxName} onChangeText={setTaxName} placeholder="PPN" /></View>
              <View style={{ flex: 1 }}><FormField label="TARIF (%)" type="num" value={taxRate} onChangeText={setTaxRate} placeholder="0" /></View>
            </View>
            <FormField
              label="HARGA DI KATALOG"
              type="seg"
              value={taxInclusive}
              options={[{ label: 'Belum termasuk pajak', value: 'no' }, { label: 'Sudah termasuk pajak', value: 'yes' }]}
              onSelect={setTaxInclusive}
            />
            <Text style={[TYPE.overline, { color: colors.textSecondary, marginTop: 16, marginBottom: 4 }]}>KEBIJAKAN ABSENSI</Text>
            <Text style={[TYPE.label, { color: colors.textLight, marginBottom: 8 }]}>
              Isi 0 untuk tanpa toleransi telat dan tanpa batas jam shift.
            </Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1 }}><FormField label="TOLERANSI TELAT (MENIT)" type="num" value={lateTolerance} onChangeText={setLateTolerance} placeholder="0" /></View>
              <View style={{ flex: 1 }}><FormField label="MAKS JAM SHIFT" type="num" value={maxShiftHours} onChangeText={setMaxShiftHours} placeholder="0" /></View>
            </View>
          </>
        )}
      </Sheet>
    </SafeAreaView>
  );
};

const st = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingTop: 14, paddingBottom: 10 },
  backBtn: { width: 38, height: 38, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  profileCard: { flexDirection: 'row', alignItems: 'center', marginHorizontal: 18, borderRadius: 20, padding: 18, borderWidth: 1, marginBottom: 6 },
  avatar: { width: 52, height: 52, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  section: { marginTop: 18 },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 18, marginBottom: 8 },
  card: { marginHorizontal: 18, borderRadius: 20, borderWidth: 1, overflow: 'hidden' },
  infoRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 14, paddingHorizontal: 16, borderBottomWidth: 1 },
  infoIcon: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  cancelBtn: { flex: 1, borderWidth: 1, borderRadius: 14, paddingVertical: 15, alignItems: 'center' },
  saveBtn: { flex: 1.6, borderRadius: 14, paddingVertical: 15, alignItems: 'center' },
  sheetDivider: { borderTopWidth: 1, marginVertical: 14 },
  smallBtn: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 10, paddingVertical: 8, paddingHorizontal: 14, alignSelf: 'flex-start', marginBottom: 10 },
  coordBadge: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6, paddingHorizontal: 12, borderRadius: 8, marginBottom: 12 },
});
