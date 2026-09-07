import React, { useEffect, useState, useCallback } from 'react';
import { View, StyleSheet, FlatList, Alert, ScrollView, Image } from 'react-native';
import {
  Text,
  Button,
  Card,
  List,
  IconButton,
  ActivityIndicator,
  Chip,
} from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Location from 'expo-location';
import * as ImagePicker from 'expo-image-picker';
import * as Network from 'expo-network';
import { supabase } from '../../config/supabase';
import { useAuth } from '../../context/AuthContext';
import { useAppTheme } from '../../context/ThemeContext';
import { Attendance, Outlet } from '../../types';

type VerificationStatus = {
  gps: 'idle' | 'checking' | 'ok' | 'fail';
  gpsMessage: string;
  photo: 'idle' | 'ok';
  photoUri: string | null;
  wifi: 'idle' | 'checking' | 'ok' | 'fail' | 'skip';
  wifiMessage: string;
};

const initialVerification: VerificationStatus = {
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

export const AttendanceScreen: React.FC<{ navigation: any }> = ({ navigation }) => {
  const { user } = useAuth();
  const { colors } = useAppTheme();

  const [attendanceToday, setAttendanceToday] = useState<Attendance | null>(null);
  const [history, setHistory] = useState<Attendance[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [outlet, setOutlet] = useState<Outlet | null>(null);
  const [verification, setVerification] = useState<VerificationStatus>(initialVerification);
  const [mode, setMode] = useState<'checkin' | 'checkout' | null>(null);

  const fetchAttendanceData = useCallback(async () => {
    if (!user?.id) return;
    setLoading(true);
    try {
      const today = new Date().toISOString().split('T')[0];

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
          .gte('date', new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().split('T')[0])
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
    } catch (err) {
      console.error('Error fetching attendance:', err);
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    fetchAttendanceData();
  }, [fetchAttendanceData]);

  const startVerification = (m: 'checkin' | 'checkout') => {
    setMode(m);
    setVerification(initialVerification);
  };

  const cancelVerification = () => {
    setMode(null);
    setVerification(initialVerification);
  };

  const verifyGPS = async () => {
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
          gpsMessage: `Lokasi tercatat (${loc.coords.latitude.toFixed(5)}, ${loc.coords.longitude.toFixed(5)}). Outlet belum diatur koordinat.`,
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
    } catch (err) {
      setVerification(prev => ({ ...prev, gps: 'fail', gpsMessage: 'Gagal mendapatkan lokasi' }));
    }
  };

  const takePhoto = async () => {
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
  };

  const checkWifi = async () => {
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

  const canSubmit = (): boolean => {
    const gpsOk = verification.gps === 'ok';
    const photoOk = verification.photo === 'ok';
    const wifiOk = verification.wifi === 'ok' || verification.wifi === 'skip';
    return gpsOk && photoOk && wifiOk;
  };

  const handleSubmitAttendance = async () => {
    if (!user?.id || !mode) return;

    setSubmitting(true);
    try {
      const today = new Date().toISOString().split('T')[0];
      const now = new Date();
      const nowTime = `${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}:${now.getSeconds().toString().padStart(2, '0')}`;

      let loc: Location.LocationObject | null = null;
      try {
        loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      } catch {}

      if (mode === 'checkin') {
        let shiftStart = '09:00:00';
        if (outlet?.shift_start_time) {
          shiftStart = outlet.shift_start_time;
        }

        const isLate = nowTime > shiftStart;
        const status = isLate ? 'late' : 'present';

        const { error } = await supabase.from('attendance').insert({
          user_id: user.id,
          date: today,
          check_in: nowTime,
          status,
          notes: isLate ? 'Terlambat check-in' : 'Tepat waktu',
          check_in_photo: verification.photoUri,
          check_in_latitude: loc?.coords.latitude ?? null,
          check_in_longitude: loc?.coords.longitude ?? null,
          check_in_wifi: verification.wifiMessage || null,
        });

        if (error) throw error;
        Alert.alert('Sukses', `Absen masuk berhasil pukul ${nowTime}.`);
      } else {
        if (!attendanceToday) return;

        const { error } = await supabase
          .from('attendance')
          .update({
            check_out: nowTime,
            check_out_photo: verification.photoUri,
            check_out_latitude: loc?.coords.latitude ?? null,
            check_out_longitude: loc?.coords.longitude ?? null,
            check_out_wifi: verification.wifiMessage || null,
          })
          .eq('id', attendanceToday.id);

        if (error) throw error;
        Alert.alert('Sukses', `Absen pulang berhasil pukul ${nowTime}.`);
      }

      cancelVerification();
      fetchAttendanceData();
    } catch (err) {
      console.error('Error submitting attendance:', err);
      Alert.alert('Gagal', 'Gagal melakukan absensi.');
    } finally {
      setSubmitting(false);
    }
  };

  const statusIcon = (s: string) => {
    if (s === 'ok') return 'check-circle';
    if (s === 'fail') return 'close-circle';
    if (s === 'checking') return 'loading';
    if (s === 'skip') return 'minus-circle';
    return 'circle-outline';
  };

  const statusColor = (s: string) => {
    if (s === 'ok' || s === 'skip') return '#43a047';
    if (s === 'fail') return '#e53935';
    if (s === 'checking') return '#fb8c00';
    return '#999';
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <IconButton icon="arrow-left" size={24} onPress={() => navigation.goBack()} />
        <Text variant="titleLarge" style={[styles.headerTitle, { color: colors.text }]}>
          Absensi Karyawan
        </Text>
      </View>

      {loading ? (
        <ActivityIndicator style={styles.centered} size="large" />
      ) : (
        <ScrollView contentContainerStyle={styles.scrollContainer}>
          <Card style={[styles.todayCard, { backgroundColor: colors.surface }]}>
            <Card.Content style={{ alignItems: 'center' }}>
              <Text variant="titleMedium" style={{ color: colors.textSecondary }}>
                Absensi Hari Ini
              </Text>
              <Text variant="headlineSmall" style={{ fontWeight: 'bold', marginVertical: 10 }}>
                {new Date().toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
              </Text>

              {attendanceToday ? (
                <View style={styles.timeBlockRow}>
                  <View style={styles.timeBlock}>
                    <Text variant="bodySmall" style={{ color: colors.textSecondary }}>JAM MASUK</Text>
                    <Text variant="titleLarge" style={{ fontWeight: 'bold', color: '#43a047' }}>
                      {attendanceToday.check_in?.substring(0, 5) || '--:--'}
                    </Text>
                    <Text variant="labelSmall" style={{ color: attendanceToday.status === 'late' ? '#e53935' : '#43a047', fontWeight: 'bold', marginTop: 4 }}>
                      {attendanceToday.status.toUpperCase()}
                    </Text>
                  </View>
                  <View style={styles.timeBlock}>
                    <Text variant="bodySmall" style={{ color: colors.textSecondary }}>JAM PULANG</Text>
                    <Text variant="titleLarge" style={{ fontWeight: 'bold', color: '#e53935' }}>
                      {attendanceToday.check_out?.substring(0, 5) || '--:--'}
                    </Text>
                  </View>
                </View>
              ) : (
                <Text style={styles.noAbsenceText}>Anda belum melakukan absensi masuk hari ini.</Text>
              )}

              {!mode && (
                <View style={styles.btnRow}>
                  {!attendanceToday && (
                    <Button
                      mode="contained"
                      icon="login"
                      onPress={() => startVerification('checkin')}
                      style={styles.absenBtn}
                      buttonColor="#43a047"
                    >
                      Absen Masuk
                    </Button>
                  )}
                  {attendanceToday && !attendanceToday.check_out && (
                    <Button
                      mode="contained"
                      icon="logout"
                      onPress={() => startVerification('checkout')}
                      style={styles.absenBtn}
                      buttonColor="#e53935"
                    >
                      Absen Pulang
                    </Button>
                  )}
                  {attendanceToday && attendanceToday.check_out && (
                    <Button mode="outlined" disabled style={styles.absenBtn} textColor="#43a047">
                      Sudah Absen Hari Ini
                    </Button>
                  )}
                </View>
              )}
            </Card.Content>
          </Card>

          {mode && (
            <Card style={[styles.verificationCard, { backgroundColor: colors.surface }]}>
              <Card.Content>
                <Text variant="titleMedium" style={{ fontWeight: 'bold', marginBottom: 12, textAlign: 'center' }}>
                  Verifikasi {mode === 'checkin' ? 'Absen Masuk' : 'Absen Pulang'}
                </Text>

                {/* GPS */}
                <View style={styles.verifyRow}>
                  <IconButton
                    icon={statusIcon(verification.gps)}
                    iconColor={statusColor(verification.gps)}
                    size={24}
                  />
                  <View style={{ flex: 1 }}>
                    <Text variant="bodyMedium" style={{ fontWeight: '600' }}>Lokasi GPS</Text>
                    {verification.gpsMessage ? (
                      <Text variant="bodySmall" style={{ color: statusColor(verification.gps) }}>
                        {verification.gpsMessage}
                      </Text>
                    ) : null}
                  </View>
                  {verification.gps === 'idle' && (
                    <Button mode="outlined" compact onPress={verifyGPS}>Cek Lokasi</Button>
                  )}
                  {verification.gps === 'fail' && (
                    <Button mode="outlined" compact onPress={verifyGPS}>Ulangi</Button>
                  )}
                  {verification.gps === 'checking' && <ActivityIndicator size="small" />}
                </View>

                {/* Photo */}
                <View style={styles.verifyRow}>
                  <IconButton
                    icon={statusIcon(verification.photo)}
                    iconColor={statusColor(verification.photo)}
                    size={24}
                  />
                  <View style={{ flex: 1 }}>
                    <Text variant="bodyMedium" style={{ fontWeight: '600' }}>Foto Selfie</Text>
                    {verification.photoUri && (
                      <Image
                        source={{ uri: verification.photoUri }}
                        style={styles.previewPhoto}
                      />
                    )}
                  </View>
                  <Button mode="outlined" compact onPress={takePhoto}>
                    {verification.photo === 'ok' ? 'Ulang' : 'Ambil Foto'}
                  </Button>
                </View>

                {/* WiFi */}
                <View style={styles.verifyRow}>
                  <IconButton
                    icon={statusIcon(verification.wifi)}
                    iconColor={statusColor(verification.wifi)}
                    size={24}
                  />
                  <View style={{ flex: 1 }}>
                    <Text variant="bodyMedium" style={{ fontWeight: '600' }}>Koneksi WiFi</Text>
                    {verification.wifiMessage ? (
                      <Text variant="bodySmall" style={{ color: statusColor(verification.wifi) }}>
                        {verification.wifiMessage}
                      </Text>
                    ) : null}
                  </View>
                  {(verification.wifi === 'idle' || verification.wifi === 'fail') && (
                    <Button mode="outlined" compact onPress={checkWifi}>Cek WiFi</Button>
                  )}
                  {verification.wifi === 'checking' && <ActivityIndicator size="small" />}
                </View>

                <View style={styles.verifyActions}>
                  <Button
                    mode="outlined"
                    onPress={cancelVerification}
                    style={{ marginRight: 10, flex: 1 }}
                  >
                    Batal
                  </Button>
                  <Button
                    mode="contained"
                    onPress={handleSubmitAttendance}
                    loading={submitting}
                    disabled={!canSubmit() || submitting}
                    buttonColor={mode === 'checkin' ? '#43a047' : '#e53935'}
                    style={{ flex: 1 }}
                  >
                    {mode === 'checkin' ? 'Konfirmasi Masuk' : 'Konfirmasi Pulang'}
                  </Button>
                </View>
              </Card.Content>
            </Card>
          )}

          {/* Verification chips for today's record */}
          {attendanceToday && (attendanceToday.check_in_photo || attendanceToday.check_in_latitude) && (
            <View style={styles.chipRow}>
              {attendanceToday.check_in_latitude && (
                <Chip icon="map-marker" style={styles.chip}>
                  GPS: {Number(attendanceToday.check_in_latitude).toFixed(4)}, {Number(attendanceToday.check_in_longitude).toFixed(4)}
                </Chip>
              )}
              {attendanceToday.check_in_wifi && (
                <Chip icon="wifi" style={styles.chip}>
                  {attendanceToday.check_in_wifi.substring(0, 30)}
                </Chip>
              )}
              {attendanceToday.check_in_photo && (
                <Chip icon="camera" style={styles.chip}>Foto tercatat</Chip>
              )}
            </View>
          )}

          <Text variant="titleMedium" style={[styles.sectionTitle, { color: colors.text }]}>
            Riwayat Bulan Ini
          </Text>
          <FlatList
            scrollEnabled={false}
            data={history}
            keyExtractor={item => item.id}
            renderItem={({ item }) => (
              <List.Item
                title={new Date(item.date).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}
                description={`Masuk: ${item.check_in?.substring(0, 5) || '--'} | Pulang: ${item.check_out?.substring(0, 5) || '--'}${item.check_in_photo ? ' | Foto' : ''}${item.check_in_latitude ? ' | GPS' : ''}`}
                left={props => (
                  <List.Icon
                    {...props}
                    icon={item.status === 'present' ? 'check-circle' : item.status === 'late' ? 'alert-circle' : 'close-circle'}
                    color={item.status === 'present' ? '#43a047' : item.status === 'late' ? '#fb8c00' : '#e53935'}
                  />
                )}
                style={[styles.historyItem, { backgroundColor: colors.surface }]}
              />
            )}
            ListEmptyComponent={
              <View style={{ padding: 20, alignItems: 'center' }}>
                <Text style={{ color: colors.textLight, fontSize: 12 }}>Belum ada riwayat absensi.</Text>
              </View>
            }
          />
        </ScrollView>
      )}
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F5F7FA',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#eee',
  },
  headerTitle: {
    fontWeight: 'bold',
    marginLeft: 10,
  },
  scrollContainer: {
    padding: 15,
    paddingBottom: 40,
  },
  todayCard: {
    backgroundColor: '#ffffff',
    borderRadius: 8,
    elevation: 3,
    marginBottom: 16,
    paddingVertical: 10,
  },
  timeBlockRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    width: '100%',
    marginVertical: 15,
  },
  timeBlock: {
    alignItems: 'center',
    flex: 1,
  },
  btnRow: {
    marginTop: 15,
    width: '90%',
  },
  absenBtn: {
    borderRadius: 8,
    paddingVertical: 4,
  },
  noAbsenceText: {
    color: '#888',
    marginVertical: 15,
    textAlign: 'center',
  },
  verificationCard: {
    backgroundColor: '#ffffff',
    borderRadius: 8,
    elevation: 3,
    marginBottom: 16,
  },
  verifyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#f0f0f0',
  },
  previewPhoto: {
    width: 60,
    height: 60,
    borderRadius: 8,
    marginTop: 6,
  },
  verifyActions: {
    flexDirection: 'row',
    marginTop: 16,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginBottom: 16,
    gap: 6,
  },
  chip: {
    backgroundColor: '#e8f5e9',
  },
  sectionTitle: {
    fontWeight: 'bold',
    marginBottom: 10,
    color: '#333',
  },
  historyItem: {
    backgroundColor: '#ffffff',
    borderRadius: 8,
    marginBottom: 8,
    elevation: 1,
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
});
