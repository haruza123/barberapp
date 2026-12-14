import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  View, StyleSheet, FlatList, Alert, ScrollView, Image,
  TouchableOpacity, useWindowDimensions, Modal, Platform, TextInput as RNTextInput,
} from 'react-native';
import { Text, ActivityIndicator } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Location from 'expo-location';
import * as ImagePicker from 'expo-image-picker';
import * as Network from 'expo-network';
import { CameraView, useCameraPermissions } from 'expo-camera';
import QRCode from 'react-native-qrcode-svg';
import { decode } from 'base64-arraybuffer';
import { supabase } from '../../config/supabase';
import { AttendanceRequestsCard } from '../../components/AttendanceRequestsCard';
import { isLateCheckIn, exceedsShiftLimit } from '../../services/attendanceRequestService';
import { useAuth } from '../../context/AuthContext';
import { useAppTheme } from '../../context/ThemeContext';
import { TYPE, FONTS } from '../../constants/typography';
import { StatCard, EmptyState, SkeletonRows, DateBox, Chip, Sheet, FormField } from '../../components';
import { Attendance, Outlet, Profile } from '../../types';

type VerificationStatus = {
  qr: 'idle' | 'ok' | 'fail';
  qrMessage: string;
  gps: 'idle' | 'checking' | 'ok' | 'fail';
  gpsMessage: string;
  photo: 'idle' | 'ok';
  photoUri: string | null;
  wifi: 'idle' | 'checking' | 'ok' | 'fail' | 'skip';
  wifiMessage: string;
};

const initialVerification: VerificationStatus = {
  qr: 'idle',
  qrMessage: '',
  gps: 'idle',
  gpsMessage: '',
  photo: 'idle',
  photoUri: null,
  wifi: 'idle',
  wifiMessage: '',
};

function getDistance(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function toYMD(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

async function generateDailyOutletPin(outletId: string, dateStr: string): Promise<string> {
  const encoder = new TextEncoder();
  const keyData = encoder.encode(outletId);
  const key = await crypto.subtle.importKey('raw', keyData, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(`${dateStr}:BARBEREASE_ATT`));
  const arr = new Uint8Array(sig);
  const num = ((arr[0] << 24) | (arr[1] << 16) | (arr[2] << 8) | arr[3]) >>> 0;
  return String(num % 1000000).padStart(6, '0');
}

async function buildQrPayload(outletId: string, dateStr: string): Promise<string> {
  const pin = await generateDailyOutletPin(outletId, dateStr);
  return `BARBEREASE_ATT|${outletId}|${dateStr}|${pin}`;
}

export const AttendanceScreen: React.FC<{ navigation: any }> = ({ navigation }) => {
  const { user } = useAuth();
  const { colors } = useAppTheme();
  const { width: windowWidth } = useWindowDimensions();
  const isTablet = windowWidth >= 768;
  const isOwnerOrCashier = user?.role === 'owner' || user?.role === 'cashier';

  const [activeTab, setActiveTab] = useState<'self' | 'team'>(user?.role === 'owner' ? 'team' : 'self');
  const [attendanceToday, setAttendanceToday] = useState<Attendance | null>(null);
  const [history, setHistory] = useState<Attendance[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [outlet, setOutlet] = useState<Outlet | null>(null);
  const [verification, setVerification] = useState<VerificationStatus>(initialVerification);
  const [mode, setMode] = useState<'checkin' | 'checkout' | null>(null);

  // QR Scanner & Generator States
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannedLock, setScannedLock] = useState(false);
  const [manualPinInput, setManualPinInput] = useState('');
  const [showQrModal, setShowQrModal] = useState(false);

  // Team Attendance Monitoring States (Owner / Cashier)
  const todayYMD = toYMD(new Date());
  const firstOfMonthYMD = toYMD(new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [teamStartDate, setTeamStartDate] = useState(firstOfMonthYMD);
  const [teamEndDate, setTeamEndDate] = useState(todayYMD);
  const [teamEmployees, setTeamEmployees] = useState<Profile[]>([]);
  const [teamRecords, setTeamRecords] = useState<(Attendance & { profile?: Profile })[]>([]);
  const [selectedEmpFilter, setSelectedEmpFilter] = useState<string>('all');
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);

  // Add Manual Leave/Permit Sheet (for Owner)
  const [leaveSheetOpen, setLeaveSheetOpen] = useState(false);
  const [leaveEmpId, setLeaveEmpId] = useState('');
  const [leaveDate, setLeaveDate] = useState(todayYMD);
  const [leaveStatus, setLeaveStatus] = useState<'leave' | 'absent' | 'present'>('leave');
  const [leaveNotes, setLeaveNotes] = useState('');
  const [savingLeave, setSavingLeave] = useState(false);

  const fetchAttendanceData = useCallback(async () => {
    if (!user?.id) return;
    setLoading(true);
    try {
      const today = toYMD(new Date());

      const [todayRes, histRes, outletRes] = await Promise.all([
        supabase
          .from('attendance')
          .select('*')
          .eq('user_id', user.id)
          .eq('date', today),
        supabase
          .from('attendance')
          .select('*')
          .eq('user_id', user.id)
          .gte('date', firstOfMonthYMD)
          .order('date', { ascending: false }),
        user.outlet_id
          ? supabase.from('outlets').select('*').eq('id', user.outlet_id).single()
          : Promise.resolve({ data: null, error: null }),
      ]);

      if (!todayRes.error && todayRes.data && todayRes.data.length > 0) {
        setAttendanceToday(todayRes.data[0] as Attendance);
      } else {
        setAttendanceToday(null);
      }

      if (!histRes.error && histRes.data) {
        setHistory(histRes.data as Attendance[]);
      }

      if (outletRes.data) {
        setOutlet(outletRes.data as Outlet);
      }
    } catch {
      Alert.alert('Gagal', 'Tidak dapat memuat data absensi.');
    } finally {
      setLoading(false);
    }
  }, [user, firstOfMonthYMD]);

  const fetchTeamAttendance = useCallback(async () => {
    if (!user?.outlet_id || !isOwnerOrCashier) return;
    setLoading(true);
    try {
      const { data: empData } = await supabase
        .from('profiles')
        .select('*')
        .eq('outlet_id', user.outlet_id)
        .order('name');

      const emps = (empData as Profile[]) || [];
      setTeamEmployees(emps);

      const empIds = emps.map((e) => e.id);
      if (empIds.length === 0) {
        setTeamRecords([]);
        setLoading(false);
        return;
      }

      const empMap: Record<string, Profile> = {};
      emps.forEach((e) => { empMap[e.id] = e; });

      const { data: attData } = await supabase
        .from('attendance')
        .select('*')
        .in('user_id', empIds)
        .gte('date', teamStartDate)
        .lte('date', teamEndDate)
        .order('date', { ascending: false });

      const enriched = ((attData as Attendance[]) || []).map((rec) => ({
        ...rec,
        profile: empMap[rec.user_id],
      }));
      setTeamRecords(enriched);
    } catch {
      Alert.alert('Gagal', 'Tidak dapat memuat rekap kehadiran karyawan.');
    } finally {
      setLoading(false);
    }
  }, [user?.outlet_id, isOwnerOrCashier, teamStartDate, teamEndDate]);

  useEffect(() => {
    fetchAttendanceData();
  }, [fetchAttendanceData]);

  useEffect(() => {
    if (activeTab === 'team') {
      fetchTeamAttendance();
    }
  }, [activeTab, fetchTeamAttendance]);

  const startVerification = (m: 'checkin' | 'checkout') => {
    setMode(m);
    setVerification(initialVerification);
  };

  // --- QR Code Scanner & PIN Verification ---
  const openQrScanner = async () => {
    const isWorking = !!attendanceToday && !attendanceToday.check_out;
    if (!mode) {
      startVerification(isWorking ? 'checkout' : 'checkin');
    }
    setManualPinInput('');
    setScannedLock(false);
    if (Platform.OS !== 'web' && (!cameraPermission || !cameraPermission.granted)) {
      await requestCameraPermission();
    }
    setScannerOpen(true);
  };

  const validateScannedPayload = async (raw: string) => {
    if (!user?.outlet_id) return;
    const today = toYMD(new Date());
    const expectedPin = await generateDailyOutletPin(user.outlet_id, today);
    const expectedFull = await buildQrPayload(user.outlet_id, today);

    const trimmed = raw.trim();
    if (trimmed === expectedFull || trimmed === expectedPin) {
      setScannedLock(true);
      setScannerOpen(false);
      setVerification((prev) => ({
        ...prev,
        qr: 'ok',
        qrMessage: `QR Toko Terverifikasi (${today})`,
        gps: 'ok',
        gpsMessage: 'Terverifikasi via Scan QR Toko',
        wifi: 'skip',
        wifiMessage: 'Terverifikasi via Scan QR Toko',
      }));
      Alert.alert(
        'QR Absensi Valid!',
        'Kode QR Outlet berhasil diverifikasi. Silakan tekan tombol Check-in / Check-out (atau ambil foto selfie bila diperlukan).'
      );
    } else {
      setScannedLock(true);
      Alert.alert(
        'QR / Kode Tidak Sesuai',
        'QR Code bukan milik outlet ini atau sudah kedaluwarsa (berbeda tanggal).',
        [{ text: 'Coba Lagi', onPress: () => setScannedLock(false) }]
      );
    }
  };

  const verifyGPS = async () => {
    const isWorking = !!attendanceToday && !attendanceToday.check_out;
    if (!mode) startVerification(isWorking ? 'checkout' : 'checkin');

    setVerification(prev => ({ ...prev, gps: 'checking', gpsMessage: 'Meminta izin lokasi...' }));

    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== 'granted') {
      setVerification(prev => ({ ...prev, gps: 'fail', gpsMessage: 'Izin lokasi ditolak' }));
      return;
    }

    setVerification(prev => ({ ...prev, gpsMessage: 'Mendapatkan lokasi...' }));
    try {
      const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });

      if (!outlet?.latitude || !outlet?.longitude) {
        setVerification(prev => ({
          ...prev,
          gps: 'ok',
          gpsMessage: `Lokasi tercatat (${loc.coords.latitude.toFixed(5)}, ${loc.coords.longitude.toFixed(5)}).`,
        }));
        return;
      }

      const dist = getDistance(loc.coords.latitude, loc.coords.longitude, outlet.latitude, outlet.longitude);
      const radius = outlet.geofence_radius_m || 100;

      if (dist <= radius) {
        setVerification(prev => ({
          ...prev,
          gps: 'ok',
          gpsMessage: `Dalam radius outlet (${Math.round(dist)}m dari titik)`,
        }));
      } else {
        setVerification(prev => ({
          ...prev,
          gps: 'fail',
          gpsMessage: `Di luar radius outlet (${Math.round(dist)}m, maks ${radius}m)`,
        }));
      }
    } catch {
      setVerification(prev => ({ ...prev, gps: 'fail', gpsMessage: 'Gagal mendapatkan lokasi' }));
    }
  };

  const takePhoto = async () => {
    const isWorking = !!attendanceToday && !attendanceToday.check_out;
    if (!mode) startVerification(isWorking ? 'checkout' : 'checkin');

    try {
      if (Platform.OS === 'web') {
        let result = await ImagePicker.launchCameraAsync({
          mediaTypes: ['images'],
          allowsEditing: false,
          quality: 0.5,
          cameraType: ImagePicker.CameraType.front,
        }).catch(async () => {
          return await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ['images'],
            allowsEditing: false,
            quality: 0.5,
          });
        });

        if (!result.canceled && result.assets && result.assets.length > 0) {
          setVerification(prev => ({
            ...prev,
            photo: 'ok',
            photoUri: result.assets[0].uri,
          }));
        }
        return;
      }

      const { status } = await ImagePicker.requestCameraPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Gagal', 'Izin kamera ditolak');
        return;
      }

      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 0.5,
        cameraType: ImagePicker.CameraType.front,
      });

      if (!result.canceled && result.assets.length > 0) {
        setVerification(prev => ({
          ...prev,
          photo: 'ok',
          photoUri: result.assets[0].uri,
        }));
      }
    } catch {
      const pickRes = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 0.5,
      });
      if (!pickRes.canceled && pickRes.assets.length > 0) {
        setVerification(prev => ({
          ...prev,
          photo: 'ok',
          photoUri: pickRes.assets[0].uri,
        }));
      }
    }
  };

  const checkWifi = async () => {
    const isWorking = !!attendanceToday && !attendanceToday.check_out;
    if (!mode) startVerification(isWorking ? 'checkout' : 'checkin');

    setVerification(prev => ({ ...prev, wifi: 'checking', wifiMessage: 'Memeriksa WiFi...' }));

    if (!outlet?.wifi_ssid) {
      setVerification(prev => ({
        ...prev,
        wifi: 'skip',
        wifiMessage: 'Outlet belum diatur SSID WiFi, dilewati',
      }));
      return;
    }

    try {
      const networkState = await Network.getNetworkStateAsync();

      if (networkState.type !== Network.NetworkStateType.WIFI) {
        setVerification(prev => ({
          ...prev,
          wifi: 'fail',
          wifiMessage: 'Tidak terhubung ke WiFi',
        }));
        return;
      }

      const ip = await Network.getIpAddressAsync();
      if (ip) {
        setVerification(prev => ({
          ...prev,
          wifi: 'ok',
          wifiMessage: `Terhubung WiFi (IP: ${ip})`,
        }));
      } else {
        setVerification(prev => ({
          ...prev,
          wifi: 'fail',
          wifiMessage: 'Tidak bisa membaca info WiFi',
        }));
      }
    } catch {
      setVerification(prev => ({
        ...prev,
        wifi: 'fail',
        wifiMessage: 'Gagal memeriksa WiFi',
      }));
    }
  };

  // Can submit if QR is verified OR (GPS + Photo + WiFi are verified)
  const canSubmit = (): boolean => {
    if (verification.qr === 'ok') return true;
    const gpsOk = verification.gps === 'ok';
    const photoOk = verification.photo === 'ok';
    const wifiOk = verification.wifi === 'ok' || verification.wifi === 'skip';
    return gpsOk && photoOk && wifiOk;
  };

  const uploadSelfie = async (photoUri: string | null): Promise<string | null> => {
    if (!photoUri || !user?.id) return null;
    try {
      const response = await fetch(photoUri);
      const blob = await response.blob();
      const reader = new FileReader();
      const base64 = await new Promise<string>((resolve) => {
        reader.onloadend = () => {
          const result = reader.result as string;
          resolve(result.split(',')[1]);
        };
        reader.readAsDataURL(blob);
      });

      const fileName = `${user.outlet_id || 'general'}/${user.id}_${Date.now()}.jpg`;
      const { error } = await supabase.storage
        .from('attendance-photos')
        .upload(fileName, decode(base64), {
          contentType: 'image/jpeg',
          upsert: true,
        });
      if (error) return photoUri;

      const { data: urlData } = supabase.storage
        .from('attendance-photos')
        .getPublicUrl(fileName);
      return urlData.publicUrl || photoUri;
    } catch {
      return photoUri;
    }
  };

  const handleSubmitAttendance = async () => {
    const isWorking = !!attendanceToday && !attendanceToday.check_out;
    const activeMode = mode || (isWorking ? 'checkout' : 'checkin');
    if (!user?.id) return;

    setSubmitting(true);
    try {
      const today = toYMD(new Date());
      const now = new Date();
      const nowTime = `${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}:${now.getSeconds().toString().padStart(2, '0')}`;

      let loc: Location.LocationObject | null = null;
      try {
        loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      } catch {}

      const photoUrl = await uploadSelfie(verification.photoUri);
      const methodNote = verification.qr === 'ok' ? 'Scan QR Toko' : 'GPS + Selfie';

      if (activeMode === 'checkin') {
        const shiftStart = outlet?.shift_start_time || '09:00:00';
        const isLate = isLateCheckIn(nowTime, shiftStart, outlet?.late_tolerance_minutes || 0);
        const status = isLate ? 'late' : 'present';

        const { error } = await supabase.from('attendance').insert({
          user_id: user.id,
          date: today,
          check_in: nowTime,
          status,
          notes: `${isLate ? 'Terlambat' : 'Tepat waktu'} (${methodNote})`,
          check_in_photo: photoUrl,
          check_in_latitude: loc?.coords.latitude ?? null,
          check_in_longitude: loc?.coords.longitude ?? null,
          check_in_wifi: verification.qr === 'ok' ? 'QR Verified' : (verification.wifiMessage || null),
        });

        if (error) throw error;
        Alert.alert('Sukses', `Absen masuk berhasil pukul ${nowTime} (${methodNote}).`);
      } else {
        if (!attendanceToday) return;

        // Kebijakan outlet: jam kerja yang melewati batas shift ditandai di catatan.
        const overLimit = !!attendanceToday.check_in
          && exceedsShiftLimit(attendanceToday.check_in, nowTime, outlet?.max_shift_hours || 0);

        const { error } = await supabase
          .from('attendance')
          .update({
            ...(overLimit ? {
              notes: `${attendanceToday.notes ? `${attendanceToday.notes}. ` : ''}Melebihi batas ${outlet?.max_shift_hours} jam shift`,
            } : {}),
            check_out: nowTime,
            check_out_photo: photoUrl,
            check_out_latitude: loc?.coords.latitude ?? null,
            check_out_longitude: loc?.coords.longitude ?? null,
            check_out_wifi: verification.qr === 'ok' ? 'QR Verified' : (verification.wifiMessage || null),
          })
          .eq('id', attendanceToday.id);

        if (error) throw error;
        Alert.alert('Sukses', `Absen pulang berhasil pukul ${nowTime} (${methodNote}).`);
      }

      setMode(null);
      setVerification(initialVerification);
      fetchAttendanceData();
      if (isOwnerOrCashier) fetchTeamAttendance();
    } catch {
      Alert.alert('Gagal', 'Gagal melakukan absensi.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveManualAttendance = async () => {
    if (!leaveEmpId || !leaveDate) {
      Alert.alert('Perhatian', 'Pilih karyawan dan tanggal terlebih dahulu.');
      return;
    }
    setSavingLeave(true);
    try {
      const { data: existing } = await supabase
        .from('attendance')
        .select('id')
        .eq('user_id', leaveEmpId)
        .eq('date', leaveDate);

      if (existing && existing.length > 0) {
        const { error } = await supabase
          .from('attendance')
          .update({ status: leaveStatus, notes: leaveNotes.trim() || 'Diinput oleh Owner' })
          .eq('id', existing[0].id);
        if (error) throw error;
      } else {
        const { error } = await supabase
          .from('attendance')
          .insert({
            user_id: leaveEmpId,
            date: leaveDate,
            check_in: leaveStatus === 'present' ? '09:00:00' : null,
            status: leaveStatus,
            notes: leaveNotes.trim() || 'Diinput oleh Owner',
          });
        if (error) throw error;
      }

      setLeaveSheetOpen(false);
      setLeaveNotes('');
      fetchTeamAttendance();
      Alert.alert('Berhasil', 'Data kehadiran karyawan berhasil disimpan.');
    } catch {
      Alert.alert('Gagal', 'Tidak dapat menyimpan absensi manual.');
    } finally {
      setSavingLeave(false);
    }
  };

  const presentCount = history.filter(h => h.status === 'present').length;
  const lateCount = history.filter(h => h.status === 'late').length;
  const absentCount = history.filter(h => h.status === 'absent' || h.status === 'leave').length;

  const filteredTeamRecords = useMemo(() => {
    if (selectedEmpFilter === 'all') return teamRecords;
    return teamRecords.filter((r) => r.user_id === selectedEmpFilter);
  }, [teamRecords, selectedEmpFilter]);

  const teamStats = useMemo(() => {
    let p = 0, l = 0, a = 0;
    filteredTeamRecords.forEach((r) => {
      if (r.status === 'present') p += 1;
      else if (r.status === 'late') l += 1;
      else a += 1;
    });
    return { present: p, late: l, absent: a };
  }, [filteredTeamRecords]);

  const [dailyQrValue, setDailyQrValue] = useState('BARBEREASE');
  const [dailyPinCode, setDailyPinCode] = useState('000000');
  useEffect(() => {
    if (user?.outlet_id) {
      buildQrPayload(user.outlet_id, todayYMD).then(setDailyQrValue);
      generateDailyOutletPin(user.outlet_id, todayYMD).then(setDailyPinCode);
    }
  }, [user?.outlet_id, todayYMD]);

  return (
    <SafeAreaView style={[s.container, { backgroundColor: colors.background }]} edges={['top']}>
      {/* Header */}
      <View style={s.header}>
        <TouchableOpacity
          style={[s.backBtn, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}
          onPress={() => navigation.goBack()}
        >
          <MaterialCommunityIcons name="chevron-left" size={22} color={colors.text} />
        </TouchableOpacity>
        <View style={{ flex: 1, marginLeft: 12 }}>
          <Text style={[TYPE.h3, { color: colors.text }]}>Absensi & QR</Text>
          <Text style={[TYPE.monoXs, { color: colors.textLight }]}>{outlet?.name || 'Outlet'}</Text>
        </View>
        {isOwnerOrCashier && (
          <TouchableOpacity
            style={[s.qrHeaderBtn, { backgroundColor: colors.accent }]}
            onPress={() => setShowQrModal(true)}
            activeOpacity={0.8}
          >
            <MaterialCommunityIcons name="qrcode" size={18} color="#FFFFFF" />
            <Text style={[TYPE.labelSemiBold, { color: '#FFFFFF', marginLeft: 6 }]}>QR Toko</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Segmented Switcher for Owner/Cashier */}
      {isOwnerOrCashier && (
        <View style={s.tabSwitchRow}>
          <TouchableOpacity
            style={[
              s.tabSwitchBtn,
              { backgroundColor: activeTab === 'self' ? colors.text : colors.surface, borderColor: colors.borderSubtle },
            ]}
            onPress={() => setActiveTab('self')}
          >
            <MaterialCommunityIcons name="qrcode-scan" size={16} color={activeTab === 'self' ? colors.surface : colors.textSecondary} />
            <Text style={[TYPE.body, { color: activeTab === 'self' ? colors.surface : colors.text, marginLeft: 6 }]}>
              Absen Saya & Scan
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[
              s.tabSwitchBtn,
              { backgroundColor: activeTab === 'team' ? colors.text : colors.surface, borderColor: colors.borderSubtle },
            ]}
            onPress={() => setActiveTab('team')}
          >
            <MaterialCommunityIcons name="account-group-outline" size={16} color={activeTab === 'team' ? colors.surface : colors.textSecondary} />
            <Text style={[TYPE.body, { color: activeTab === 'team' ? colors.surface : colors.text, marginLeft: 6 }]}>
              Rekap Semua Karyawan
            </Text>
          </TouchableOpacity>
        </View>
      )}

      {loading ? (
        <View style={s.centered}>
          <SkeletonRows rows={4} />
        </View>
      ) : activeTab === 'team' && isOwnerOrCashier ? (
        /* ================= TEAM ATTENDANCE MONITORING (OWNER / CASHIER) ================= */
        <ScrollView contentContainerStyle={s.scrollContent}>
          <AttendanceRequestsCard mode="team" onDecided={fetchTeamAttendance} />
          <View style={s.dateFilterRow}>
            <DateBox label="Mulai" value={teamStartDate} onChange={setTeamStartDate} />
            <DateBox label="Sampai" value={teamEndDate} onChange={setTeamEndDate} />
          </View>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }} contentContainerStyle={{ gap: 8 }}>
            <Chip label="Semua Karyawan" active={selectedEmpFilter === 'all'} onPress={() => setSelectedEmpFilter('all')} />
            {teamEmployees.map((emp) => (
              <Chip key={emp.id} label={emp.name} active={selectedEmpFilter === emp.id} onPress={() => setSelectedEmpFilter(emp.id)} />
            ))}
          </ScrollView>

          <View style={s.statsRow}>
            <StatCard label="Hadir Tepat" value={String(teamStats.present)} />
            <StatCard label="Terlambat" value={String(teamStats.late)} />
            <StatCard label="Izin / Absen" value={String(teamStats.absent)} />
          </View>

          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <Text style={[TYPE.overline, { color: colors.textSecondary }]}>
              DAFTAR KEHADIRAN ({filteredTeamRecords.length})
            </Text>
            {user?.role === 'owner' && (
              <TouchableOpacity
                style={[s.outlineSmBtn, { borderColor: colors.accent, backgroundColor: colors.accentLight, flexDirection: 'row', alignItems: 'center' }]}
                onPress={() => {
                  setLeaveEmpId(teamEmployees[0]?.id || '');
                  setLeaveDate(todayYMD);
                  setLeaveSheetOpen(true);
                }}
              >
                <MaterialCommunityIcons name="plus" size={15} color={colors.accent} />
                <Text style={[TYPE.labelSemiBold, { color: colors.accent, marginLeft: 4 }]}>Catat Izin / Manual</Text>
              </TouchableOpacity>
            )}
          </View>

          {filteredTeamRecords.length === 0 ? (
            <EmptyState icon="calendar-blank-outline" message="Belum ada data absensi karyawan pada periode ini." />
          ) : (
            filteredTeamRecords.map((item) => {
              const histStatusColor =
                item.status === 'present' ? colors.successInk
                : item.status === 'late' ? colors.warningInk
                : colors.error;
              const histStatusBg =
                item.status === 'present' ? colors.successLight
                : item.status === 'late' ? colors.warningLight
                : colors.errorLight;
              const statusLabel =
                item.status === 'present' ? 'Hadir'
                : item.status === 'late' ? 'Terlambat'
                : item.status === 'leave' ? 'Izin/Sakit'
                : 'Absen';

              const checkIn = item.check_in?.substring(0, 5) || '--:--';
              const checkOut = item.check_out?.substring(0, 5) || '--:--';
              const isQr = item.check_in_wifi === 'QR Verified' || (item.notes || '').includes('QR');

              return (
                <View key={item.id} style={[s.historyRow, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
                  <View style={[s.historyIcon, { backgroundColor: histStatusBg }]}>
                    <MaterialCommunityIcons
                      name={isQr ? 'qrcode-scan' : 'account-check-outline'}
                      size={20}
                      color={histStatusColor}
                    />
                  </View>
                  <View style={{ flex: 1, marginLeft: 12 }}>
                    <Text style={[{ fontSize: 14, fontWeight: '700', fontFamily: FONTS.sansBold }, { color: colors.text }]}>
                      {item.profile?.name || 'Karyawan'}
                    </Text>
                    <Text style={[TYPE.monoXs, { color: colors.textSecondary, marginTop: 2 }]}>
                      {new Date(item.date).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })} · Masuk {checkIn} · Pulang {checkOut}
                    </Text>
                    {item.notes ? (
                      <Text style={[TYPE.label, { color: colors.textLight, marginTop: 2 }]}>{item.notes}</Text>
                    ) : null}
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 4 }}>
                    <View style={[s.badge, { backgroundColor: histStatusBg, marginTop: 0 }]}>
                      <Text style={[TYPE.label, { color: histStatusColor, fontWeight: '600' }]}>{statusLabel}</Text>
                    </View>
                    {item.check_in_photo ? (
                      <TouchableOpacity
                        style={[s.photoPill, { backgroundColor: colors.fill }]}
                        onPress={() => setPhotoPreviewUrl(item.check_in_photo)}
                      >
                        <MaterialCommunityIcons name="camera-outline" size={13} color={colors.accent} />
                        <Text style={[TYPE.monoXs, { color: colors.accent, marginLeft: 4 }]}>Foto</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                </View>
              );
            })
          )}
        </ScrollView>
      ) : (
        /* ================= SELF ATTENDANCE + QR SCANNER ================= */
        <ScrollView contentContainerStyle={s.scrollContent}>
          <AttendanceRequestsCard mode="self" />
          {/* Stats row */}
          <View style={s.statsRow}>
            <StatCard label="Hadir" value={String(presentCount)} />
            <StatCard label="Terlambat" value={String(lateCount)} />
            <StatCard label="Izin/Absen" value={String(absentCount)} />
          </View>

          <View style={isTablet ? s.tabletRow : undefined}>
            <View style={isTablet ? s.tabletCol : undefined}>
              {/* Hero Status + QR Scan CTA */}
              {(() => {
                const isWorking = !!attendanceToday && !attendanceToday.check_out;
                const isDone = !!attendanceToday?.check_out;
                const cardBg = isWorking ? colors.text : colors.surface;
                const cardTextPrimary = isWorking ? colors.surface : colors.text;
                const cardTextSecondary = isWorking ? colors.textLight : colors.textSecondary;
                const shiftStart = outlet?.shift_start_time?.substring(0, 5) || '09:00';

                return (
                  <View style={[s.card, {
                    backgroundColor: cardBg,
                    borderColor: isWorking ? 'transparent' : colors.borderSubtle,
                  }]}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                      <Text style={[{ fontSize: 13, fontWeight: '600', fontFamily: FONTS.sansSemiBold }, { color: cardTextSecondary }]}>
                        {!attendanceToday ? 'Belum check-in' : isWorking ? 'Sedang bekerja' : 'Shift selesai'}
                      </Text>
                      <Text style={[TYPE.monoXs, { color: cardTextSecondary }]}>
                        {user?.name || '-'}
                      </Text>
                    </View>

                    <Text style={[{
                      fontFamily: FONTS.monoSemiBold,
                      fontSize: isTablet ? 40 : 34,
                      textAlign: 'center',
                      marginVertical: 8,
                    }, { color: cardTextPrimary }]}>
                      {attendanceToday?.check_in?.substring(0, 5) || '--:--'}
                    </Text>

                    <Text style={[{ fontSize: 12, fontWeight: '500', fontFamily: FONTS.sansMedium, textAlign: 'center' }, { color: cardTextSecondary }]}>
                      {!attendanceToday
                        ? `Shift dimulai ${shiftStart}`
                        : isWorking
                          ? `Check-in ${attendanceToday.check_in?.substring(0, 5) || '--:--'}`
                          : `Masuk ${attendanceToday.check_in?.substring(0, 5)} · Keluar ${attendanceToday.check_out?.substring(0, 5)}`
                      }
                    </Text>

                    {/* Dual Action Slot: Scan QR Toko OR Selfie */}
                    {!isDone && (
                      <View style={{ flexDirection: 'row', gap: 10, marginTop: 16 }}>
                        <TouchableOpacity
                          style={[s.dualSlot, {
                            backgroundColor: verification.qr === 'ok' ? colors.successLight : colors.accent,
                          }]}
                          onPress={openQrScanner}
                          activeOpacity={0.8}
                        >
                          <MaterialCommunityIcons
                            name={verification.qr === 'ok' ? 'check-decagram' : 'qrcode-scan'}
                            size={28}
                            color={verification.qr === 'ok' ? colors.successInk : '#FFFFFF'}
                          />
                          <Text style={[{ fontSize: 13, fontWeight: '700', fontFamily: FONTS.sansBold, marginTop: 6, textAlign: 'center' }, {
                            color: verification.qr === 'ok' ? colors.successInk : '#FFFFFF',
                          }]}>
                            {verification.qr === 'ok' ? 'QR Terverifikasi' : 'Scan QR Absen'}
                          </Text>
                          <Text style={[TYPE.monoXs, { color: verification.qr === 'ok' ? colors.successInk : 'rgba(255,255,255,0.85)', marginTop: 2, textAlign: 'center' }]}>
                            {verification.qr === 'ok' ? 'siap kirim absen' : 'cepat · scan di kasir'}
                          </Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                          style={[s.dualSlot, {
                            backgroundColor: verification.photo === 'ok' ? colors.successLight : (isWorking ? 'rgba(255,255,255,0.1)' : colors.fill),
                          }]}
                          onPress={takePhoto}
                          activeOpacity={0.7}
                        >
                          <MaterialCommunityIcons
                            name={verification.photo === 'ok' ? 'check-circle' : 'camera'}
                            size={28}
                            color={verification.photo === 'ok' ? colors.success : cardTextSecondary}
                          />
                          <Text style={[{ fontSize: 13, fontWeight: '600', fontFamily: FONTS.sansSemiBold, marginTop: 6, textAlign: 'center' }, {
                            color: verification.photo === 'ok' ? colors.successInk : cardTextSecondary,
                          }]}>
                            {verification.photo === 'ok' ? 'Selfie OK' : 'Ambil Selfie'}
                          </Text>
                          <Text style={[TYPE.monoXs, { color: cardTextSecondary, marginTop: 2, textAlign: 'center' }]}>
                            {verification.photo === 'ok' ? 'foto tersimpan' : 'opsional jika QR'}
                          </Text>
                          {verification.photoUri && (
                            <Image source={{ uri: verification.photoUri }} style={s.selfiePreview} />
                          )}
                        </TouchableOpacity>
                      </View>
                    )}
                  </View>
                );
              })()}

              {/* Verification rows */}
              <View style={[s.verifyCard, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
                <View style={[s.verifyRowNew, { borderBottomColor: colors.divider }]}>
                  <View style={[s.verifyTile, {
                    backgroundColor: verification.qr === 'ok' ? colors.successLight : colors.accentLight,
                  }]}>
                    <MaterialCommunityIcons name="qrcode-scan" size={19}
                      color={verification.qr === 'ok' ? colors.success : colors.accent} />
                  </View>
                  <View style={{ flex: 1, marginLeft: 12 }}>
                    <Text style={[{ fontSize: 13, fontWeight: '600', fontFamily: FONTS.sansSemiBold }, { color: colors.text }]}>
                      {verification.qr === 'ok' ? 'Scan QR Toko Berhasil' : 'Metode 1: Scan QR / PIN Toko'}
                    </Text>
                    <Text style={[TYPE.monoXs, { color: colors.textSecondary }]}>
                      {verification.qrMessage || 'Scan QR di layar Kasir/Owner untuk absen instan'}
                    </Text>
                  </View>
                  {verification.qr !== 'ok' && (
                    <TouchableOpacity style={[s.outlineSmBtn, { borderColor: colors.accent }]} onPress={openQrScanner}>
                      <Text style={[TYPE.label, { color: colors.accent }]}>Scan</Text>
                    </TouchableOpacity>
                  )}
                </View>

                <View style={[s.verifyRowNew, { borderBottomColor: colors.divider }]}>
                  <View style={[s.verifyTile, {
                    backgroundColor: verification.gps === 'ok' ? colors.successLight : verification.gps === 'fail' ? colors.errorLight : colors.fill,
                  }]}>
                    <MaterialCommunityIcons name="crosshairs-gps" size={19}
                      color={verification.gps === 'ok' ? colors.success : verification.gps === 'fail' ? colors.error : colors.textSecondary} />
                  </View>
                  <View style={{ flex: 1, marginLeft: 12 }}>
                    <Text style={[{ fontSize: 13, fontWeight: '600', fontFamily: FONTS.sansSemiBold }, { color: colors.text }]}>
                      {verification.gps === 'ok' ? 'Lokasi Terverifikasi' : verification.gps === 'fail' ? 'Di luar radius' : 'Metode 2: Lokasi GPS'}
                    </Text>
                    {verification.gpsMessage ? (
                      <Text style={[TYPE.monoXs, { color: colors.textSecondary }]}>{verification.gpsMessage}</Text>
                    ) : null}
                  </View>
                  {(verification.gps === 'idle' || verification.gps === 'fail') && (
                    <TouchableOpacity style={[s.outlineSmBtn, { borderColor: colors.borderSubtle }]} onPress={verifyGPS}>
                      <Text style={[TYPE.label, { color: colors.text }]}>{verification.gps === 'fail' ? 'Ulangi' : 'Cek'}</Text>
                    </TouchableOpacity>
                  )}
                  {verification.gps === 'checking' && <ActivityIndicator size="small" />}
                </View>

                <View style={s.verifyRowNew}>
                  <View style={[s.verifyTile, {
                    backgroundColor: (verification.wifi === 'ok' || verification.wifi === 'skip') ? colors.successLight : verification.wifi === 'fail' ? colors.errorLight : colors.fill,
                  }]}>
                    <MaterialCommunityIcons name="wifi" size={19}
                      color={(verification.wifi === 'ok' || verification.wifi === 'skip') ? colors.success : verification.wifi === 'fail' ? colors.error : colors.textSecondary} />
                  </View>
                  <View style={{ flex: 1, marginLeft: 12 }}>
                    <Text style={[{ fontSize: 13, fontWeight: '600', fontFamily: FONTS.sansSemiBold }, { color: colors.text }]}>
                      {verification.wifi === 'ok' ? 'Wi-Fi outlet' : verification.wifi === 'skip' ? 'Wi-Fi dilewati' : 'Koneksi WiFi'}
                    </Text>
                    {verification.wifiMessage ? (
                      <Text style={[TYPE.monoXs, { color: colors.textSecondary }]}>{verification.wifiMessage}</Text>
                    ) : null}
                  </View>
                  {(verification.wifi === 'idle' || verification.wifi === 'fail') && (
                    <TouchableOpacity style={[s.outlineSmBtn, { borderColor: colors.borderSubtle }]} onPress={checkWifi}>
                      <Text style={[TYPE.label, { color: colors.text }]}>Cek</Text>
                    </TouchableOpacity>
                  )}
                  {verification.wifi === 'checking' && <ActivityIndicator size="small" />}
                </View>
              </View>

              {/* Action button */}
              {(() => {
                const isDone = !!attendanceToday?.check_out;
                const isWorking = !!attendanceToday && !attendanceToday.check_out;
                const btnLocked = !canSubmit();
                const btnLabel = isDone
                  ? 'Shift sudah ditutup'
                  : isWorking
                    ? 'Check-out sekarang'
                    : 'Check-in sekarang';
                const btnColor = isDone || btnLocked ? '#D8D8D8' : colors.accent;
                const reasonText = isDone
                  ? ''
                  : canSubmit()
                    ? 'Verifikasi lengkap · Tekan tombol di atas untuk menyimpan absen'
                    : 'Gunakan Scan QR Absen (instan) atau selesaikan Selfie + GPS + WiFi';

                return (
                  <View style={{ marginBottom: 14 }}>
                    <TouchableOpacity
                      style={[s.primaryBtn, { backgroundColor: btnColor, borderRadius: 16, paddingVertical: 17 }]}
                      onPress={() => {
                        if (isDone) return;
                        if (canSubmit()) handleSubmitAttendance();
                      }}
                      disabled={isDone || !canSubmit() || submitting}
                      activeOpacity={0.8}
                    >
                      {submitting ? (
                        <ActivityIndicator size="small" color="#FFFFFF" />
                      ) : (
                        <Text style={[{ fontSize: 16, fontWeight: '700', fontFamily: FONTS.sansBold }, { color: '#FFFFFF' }]}>
                          {btnLabel}
                        </Text>
                      )}
                    </TouchableOpacity>
                    {reasonText ? (
                      <Text style={[{ fontSize: 12, fontWeight: '500', fontFamily: FONTS.sansMedium, textAlign: 'center', marginTop: 8 }, { color: colors.textSecondary }]}>
                        {reasonText}
                      </Text>
                    ) : null}
                  </View>
                );
              })()}
            </View>

            {/* Right column: history */}
            <View style={isTablet ? s.tabletCol : undefined}>
              <Text style={[TYPE.overline, { color: colors.textSecondary, marginBottom: 10 }]}>RIWAYAT SAYA BULAN INI</Text>
              <FlatList
                scrollEnabled={false}
                data={history}
                keyExtractor={item => item.id}
                renderItem={({ item }) => {
                  const histStatusColor =
                    item.status === 'present' ? colors.successInk
                    : item.status === 'late' ? colors.warningInk
                    : colors.error;
                  const histStatusIcon =
                    item.status === 'present' ? 'check-circle'
                    : item.status === 'late' ? 'alert-circle'
                    : 'close-circle';
                  const histStatusBg =
                    item.status === 'present' ? colors.successLight
                    : item.status === 'late' ? colors.warningLight
                    : colors.errorLight;

                  const checkIn = item.check_in?.substring(0, 5) || '--';
                  const checkOut = item.check_out?.substring(0, 5) || '--';
                  let durationStr = '';
                  if (item.check_in && item.check_out) {
                    const [hi, mi] = item.check_in.split(':').map(Number);
                    const [ho, mo] = item.check_out.split(':').map(Number);
                    const mins = (ho * 60 + mo) - (hi * 60 + mi);
                    if (mins > 0) {
                      const hours = Math.floor(mins / 60);
                      const rem = mins % 60;
                      durationStr = `${hours}j ${rem}m`;
                    }
                  }

                  return (
                    <View style={[s.historyRow, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
                      <View style={[s.historyIcon, { backgroundColor: histStatusBg }]}>
                        <MaterialCommunityIcons name={histStatusIcon} size={20} color={histStatusColor} />
                      </View>
                      <View style={{ flex: 1, marginLeft: 12 }}>
                        <Text style={[{ fontSize: 13, fontWeight: '600', fontFamily: FONTS.sansSemiBold }, { color: colors.text }]}>
                          {new Date(item.date).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}
                        </Text>
                        <Text style={[TYPE.monoXs, { color: colors.textSecondary, marginTop: 2 }]}>
                          Masuk {checkIn} · Keluar {checkOut}
                        </Text>
                      </View>
                      <View style={{ alignItems: 'flex-end' }}>
                        <View style={[s.badge, { backgroundColor: histStatusBg }]}>
                          <Text style={[TYPE.label, { color: histStatusColor, fontWeight: '600' }]}>
                            {item.status === 'present' ? 'Hadir' : item.status === 'late' ? 'Terlambat' : 'Absen'}
                          </Text>
                        </View>
                        {durationStr ? (
                          <Text style={[TYPE.monoXs, { color: colors.textSecondary, marginTop: 4 }]}>{durationStr}</Text>
                        ) : null}
                      </View>
                    </View>
                  );
                }}
                ListEmptyComponent={<EmptyState icon="calendar-blank-outline" message="Belum ada riwayat absensi bulan ini." />}
              />
            </View>
          </View>
        </ScrollView>
      )}

      {/* ================= MODAL: QR CODE SCANNER (CAMERA + MANUAL PIN) ================= */}
      <Modal visible={scannerOpen} transparent animationType="slide" onRequestClose={() => setScannerOpen(false)}>
        <View style={s.modalBackdrop}>
          <View style={[s.scannerCard, { backgroundColor: colors.surface }]}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <View>
                <Text style={[TYPE.h3, { color: colors.text }]}>Scan QR Absensi Toko</Text>
                <Text style={[TYPE.label, { color: colors.textSecondary }]}>
                  Arahkan kamera ke QR Code di Kasir/Owner
                </Text>
              </View>
              <TouchableOpacity onPress={() => setScannerOpen(false)}>
                <MaterialCommunityIcons name="close" size={24} color={colors.textLight} />
              </TouchableOpacity>
            </View>

            {Platform.OS !== 'web' && cameraPermission?.granted ? (
              <View style={s.cameraFrame}>
                <CameraView
                  style={StyleSheet.absoluteFill}
                  facing="back"
                  onBarcodeScanned={scannedLock ? undefined : ({ data }) => validateScannedPayload(data)}
                  barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                />
                <View style={s.qrTargetBox} />
              </View>
            ) : (
              <View style={[s.cameraFallback, { backgroundColor: colors.fill }]}>
                <MaterialCommunityIcons name="qrcode-scan" size={44} color={colors.accent} />
                <Text style={[TYPE.bodyMuted, { color: colors.textSecondary, textAlign: 'center', marginTop: 8 }]}>
                  {Platform.OS === 'web'
                    ? 'Pada mode Web, masukkan 6 digit Kode PIN Absensi Harian yang tertera di layar QR Kasir/Owner.'
                    : 'Izin kamera belum aktif. Aktifkan kamera atau masukkan 6 digit Kode PIN Absensi di bawah.'}
                </Text>
                {Platform.OS !== 'web' && (
                  <TouchableOpacity
                    style={[s.outlineSmBtn, { borderColor: colors.accent, marginTop: 10 }]}
                    onPress={requestCameraPermission}
                  >
                    <Text style={[TYPE.labelSemiBold, { color: colors.accent }]}>Izinkan Kamera</Text>
                  </TouchableOpacity>
                )}
              </View>
            )}

            {/* Fallback / Alternative: 6-digit Daily Outlet PIN */}
            <Text style={[TYPE.overline, { color: colors.textSecondary, marginTop: 14, marginBottom: 6 }]}>
              ATAU MASUKKAN KODE PIN HARIAN TOKO (6 DIGIT)
            </Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <RNTextInput
                value={manualPinInput}
                onChangeText={setManualPinInput}
                placeholder="Contoh: 123456"
                placeholderTextColor={colors.textLight}
                keyboardType="number-pad"
                maxLength={6}
                style={[s.pinInput, { borderColor: colors.border, color: colors.text, fontFamily: FONTS.monoSemiBold }]}
              />
              <TouchableOpacity
                style={[s.pinVerifyBtn, { backgroundColor: colors.accent }]}
                onPress={() => validateScannedPayload(manualPinInput)}
              >
                <Text style={[TYPE.body, { color: '#FFFFFF', fontFamily: FONTS.sansSemiBold }]}>Verifikasi</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* ================= MODAL: DISPLAY OUTLET QR CODE (FOR OWNER / CASHIER) ================= */}
      <Modal visible={showQrModal} transparent animationType="fade" onRequestClose={() => setShowQrModal(false)}>
        <View style={s.modalBackdrop}>
          <View style={[s.qrDisplayCard, { backgroundColor: colors.surface }]}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', width: '100%', marginBottom: 14 }}>
              <Text style={[TYPE.h3, { color: colors.text }]}>QR Absensi Outlet</Text>
              <TouchableOpacity onPress={() => setShowQrModal(false)}>
                <MaterialCommunityIcons name="close" size={24} color={colors.textLight} />
              </TouchableOpacity>
            </View>

            <Text style={[TYPE.bodyMuted, { color: colors.textSecondary, textAlign: 'center', marginBottom: 16 }]}>
              Tunjukkan QR Code ini kepada karyawan untuk Scan Check-in / Check-out hari ini ({todayYMD}).
            </Text>

            <View style={[s.qrWhiteBox, { borderColor: colors.borderSubtle }]}>
              <QRCode value={dailyQrValue} size={210} />
            </View>

            <View style={[s.pinDisplayBox, { backgroundColor: colors.fill }]}>
              <Text style={[TYPE.overline, { color: colors.textLight }]}>KODE PIN ABSENSI HARI INI</Text>
              <Text style={[{ fontFamily: FONTS.monoSemiBold, fontSize: 28, letterSpacing: 6, marginTop: 4 }, { color: colors.accent }]}>
                {dailyPinCode}
              </Text>
            </View>

            <Text style={[TYPE.monoXs, { color: colors.textLight, marginTop: 10, textAlign: 'center' }]}>
              QR & PIN otomatis berubah setiap hari khusus untuk {outlet?.name || 'Outlet'}
            </Text>
          </View>
        </View>
      </Modal>

      {/* ================= MODAL: PHOTO PREVIEW ================= */}
      <Modal visible={!!photoPreviewUrl} transparent animationType="fade" onRequestClose={() => setPhotoPreviewUrl(null)}>
        <View style={s.modalBackdrop}>
          <View style={[s.qrDisplayCard, { backgroundColor: colors.surface }]}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', width: '100%', marginBottom: 12 }}>
              <Text style={[TYPE.h3, { color: colors.text }]}>Foto Bukti Absensi</Text>
              <TouchableOpacity onPress={() => setPhotoPreviewUrl(null)}>
                <MaterialCommunityIcons name="close" size={24} color={colors.textLight} />
              </TouchableOpacity>
            </View>
            {photoPreviewUrl && (
              <Image source={{ uri: photoPreviewUrl }} style={{ width: 260, height: 260, borderRadius: 16 }} resizeMode="cover" />
            )}
          </View>
        </View>
      </Modal>

      {/* ================= SHEET: ADD MANUAL LEAVE / ATTENDANCE (OWNER) ================= */}
      <Sheet
        visible={leaveSheetOpen}
        onClose={() => setLeaveSheetOpen(false)}
        title="Catat Kehadiran / Izin Karyawan"
        footer={
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <TouchableOpacity
              style={{ flex: 1, borderWidth: 1, borderColor: colors.border, borderRadius: 14, paddingVertical: 14, alignItems: 'center' }}
              onPress={() => setLeaveSheetOpen(false)}
            >
              <Text style={[TYPE.body, { color: colors.text }]}>Batal</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={{ flex: 1.5, backgroundColor: colors.accent, borderRadius: 14, paddingVertical: 14, alignItems: 'center', opacity: savingLeave ? 0.6 : 1 }}
              onPress={handleSaveManualAttendance}
              disabled={savingLeave}
            >
              {savingLeave ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Text style={[TYPE.body, { color: '#FFFFFF', fontFamily: FONTS.sansSemiBold }]}>Simpan</Text>}
            </TouchableOpacity>
          </View>
        }
      >
        <FormField
          label="PILIH KARYAWAN"
          type="chips"
          value={leaveEmpId}
          options={teamEmployees.map((e) => ({ label: e.name, value: e.id }))}
          onSelect={setLeaveEmpId}
        />
        <FormField
          label="TANGGAL"
          type="date"
          value={leaveDate}
          onChangeText={setLeaveDate}
        />
        <FormField
          label="STATUS KEHADIRAN"
          type="seg"
          value={leaveStatus}
          options={[
            { label: 'Izin / Sakit', value: 'leave' },
            { label: 'Alpa (Absen)', value: 'absent' },
            { label: 'Hadir', value: 'present' },
          ]}
          onSelect={(v) => setLeaveStatus(v as any)}
        />
        <FormField
          label="KETERANGAN / CATATAN"
          value={leaveNotes}
          onChangeText={setLeaveNotes}
          placeholder="Contoh: Izin sakit dengan surat dokter"
        />
      </Sheet>
    </SafeAreaView>
  );
};

const s = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingTop: 14, paddingBottom: 10 },
  backBtn: { width: 38, height: 38, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  qrHeaderBtn: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12 },
  tabSwitchRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 18, marginBottom: 6 },
  tabSwitchBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: 10, borderRadius: 12, borderWidth: 1 },
  dateFilterRow: { flexDirection: 'row', gap: 10, marginBottom: 12 },
  scrollContent: { padding: 18, paddingBottom: 40 },
  statsRow: { flexDirection: 'row', gap: 10, marginBottom: 14 },
  card: { borderWidth: 1, borderRadius: 16, padding: 18, marginBottom: 14 },
  badge: { paddingVertical: 2, paddingHorizontal: 8, borderRadius: 6, marginTop: 6 },
  primaryBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderRadius: 14, paddingVertical: 15 },
  outlineSmBtn: { borderWidth: 1, borderRadius: 8, paddingVertical: 6, paddingHorizontal: 12 },
  historyRow: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 16, padding: 14, marginBottom: 10 },
  historyIcon: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 18 },
  tabletRow: { flexDirection: 'row' as const, gap: 16 },
  tabletCol: { flex: 1 },
  dualSlot: { flex: 1, borderRadius: 16, padding: 16, alignItems: 'center' as const, justifyContent: 'center' as const },
  selfiePreview: { width: 44, height: 44, borderRadius: 10, marginTop: 8 },
  verifyCard: { borderWidth: 1, borderRadius: 14, marginBottom: 14, overflow: 'hidden' as const },
  verifyRowNew: { flexDirection: 'row' as const, alignItems: 'center', paddingVertical: 13, paddingHorizontal: 14, borderBottomWidth: 1 },
  verifyTile: { width: 34, height: 34, borderRadius: 11, alignItems: 'center' as const, justifyContent: 'center' as const },
  photoPill: { flexDirection: 'row', alignItems: 'center', paddingVertical: 3, paddingHorizontal: 8, borderRadius: 6 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'center', alignItems: 'center', padding: 20 },
  scannerCard: { width: '100%', maxWidth: 420, borderRadius: 22, padding: 20 },
  cameraFrame: { width: '100%', height: 260, borderRadius: 16, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: '#000' },
  qrTargetBox: { width: 170, height: 170, borderWidth: 2, borderColor: '#FD541D', borderRadius: 16 },
  cameraFallback: { width: '100%', borderRadius: 16, padding: 24, alignItems: 'center', justifyContent: 'center' },
  pinInput: { flex: 1, borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 18, letterSpacing: 4 },
  pinVerifyBtn: { borderRadius: 12, paddingHorizontal: 18, justifyContent: 'center', alignItems: 'center' },
  qrDisplayCard: { width: '100%', maxWidth: 380, borderRadius: 24, padding: 22, alignItems: 'center' },
  qrWhiteBox: { padding: 18, backgroundColor: '#FFFFFF', borderRadius: 18, borderWidth: 1 },
  pinDisplayBox: { width: '100%', borderRadius: 14, paddingVertical: 12, alignItems: 'center', marginTop: 16 },
});
