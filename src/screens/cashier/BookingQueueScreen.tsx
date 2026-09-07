import React, { useEffect, useState } from 'react';
import { View, StyleSheet, FlatList, ScrollView, Alert } from 'react-native';
import {
  Text,
  Button,
  Card,
  List,
  IconButton,
  Dialog,
  Portal,
  TextInput,
  ActivityIndicator,
  useTheme,
  SegmentedButtons,
  Chip,
} from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { supabase } from '../../config/supabase';
import { useAuth } from '../../context/AuthContext';
import { useAppTheme } from '../../context/ThemeContext';
import { COLORS } from '../../constants/theme';
import { Booking, Queue, Profile, Customer } from '../../types';

export const BookingQueueScreen: React.FC<{ navigation: any }> = ({ navigation }) => {
  const { user } = useAuth();
  const theme = useTheme();
  const { colors } = useAppTheme();

  // Tab State
  const [activeTab, setActiveTab] = useState<string>('queue'); // 'queue' atau 'booking'

  // Data States
  const [queues, setQueues] = useState<Queue[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [employees, setEmployees] = useState<Profile[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(false);

  // Form Booking States
  const [bookingDialogVisible, setBookingDialogVisible] = useState(false);
  const [selectedCust, setSelectedCust] = useState<Customer | null>(null);
  const [selectedEmp, setSelectedEmp] = useState<Profile | null>(null);
  const [bookingDate, setBookingDate] = useState(new Date().toISOString().split('T')[0]);
  const [bookingTime, setBookingTime] = useState('10:00:00');
  const [saving, setSaving] = useState(false);

  // Form Queue States
  const [queueDialogVisible, setQueueDialogVisible] = useState(false);
  const [walkInName, setWalkInName] = useState('');

  const [custPickerVisible, setCustPickerVisible] = useState(false);
  const [empPickerVisible, setEmpPickerVisible] = useState(false);
  const [services, setServices] = useState<any[]>([]);
  const [selectedService, setSelectedService] = useState<any | null>(null);
  const [servicePickerVisible, setServicePickerVisible] = useState(false);

  const fetchData = async () => {
    if (!user?.outlet_id) return;
    setLoading(true);
    try {
      const today = new Date().toISOString().split('T')[0];

      // 1. Fetch antrean hari ini
      const { data: queueData, error: queueErr } = await supabase
        .from('queues')
        .select('*, booking:bookings(*, customer:customers(*))')
        .eq('outlet_id', user.outlet_id)
        .eq('date', today)
        .order('queue_number');

      if (queueErr) throw queueErr;
      setQueues((queueData as Queue[]) || []);

      // 2. Fetch booking
      const { data: bookingData, error: bookingErr } = await supabase
        .from('bookings')
        .select('*, customer:customers(*), employee:profiles(*)')
        .eq('outlet_id', user.outlet_id)
        .order('booking_date');

      if (bookingErr) throw bookingErr;
      setBookings((bookingData as Booking[]) || []);

      // 3. Fetch karyawan (stylist)
      const { data: empData } = await supabase
        .from('profiles')
        .select('*')
        .eq('outlet_id', user.outlet_id)
        .eq('role', 'employee');
      setEmployees((empData as Profile[]) || []);

      // 4. Fetch pelanggan
      const { data: custData } = await supabase
        .from('customers')
        .select('*')
        .eq('outlet_id', user.outlet_id);
      setCustomers((custData as Customer[]) || []);

      // 5. Fetch Layanan
      const { data: serviceData } = await supabase
        .from('products_services')
        .select('*')
        .eq('outlet_id', user.outlet_id)
        .eq('type', 'service');
      setServices((serviceData as any[]) || []);
    } catch (err) {
      console.error('Error fetching queues/bookings:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [user]);

  const formatRupiah = (val: number) => {
    return new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      minimumFractionDigits: 0,
    }).format(val);
  };

  // Tambah antrean langsung (Walk-in)
  const handleAddWalkInQueue = async () => {
    if (!user?.outlet_id) return;

    try {
      const today = new Date().toISOString().split('T')[0];
      const now = new Date();
      const nowTime = `${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}:00`;

      // 1. Cari atau buat customer Walk-In dengan nama kustom
      let customerId = null;
      const targetName = walkInName.trim() || 'Walk-In';

      const { data: existingCust } = await supabase
        .from('customers')
        .select('id')
        .eq('outlet_id', user.outlet_id)
        .eq('name', targetName)
        .limit(1);

      if (existingCust && existingCust.length > 0) {
        customerId = existingCust[0].id;
      } else {
        const { data: newCust, error: newCustErr } = await supabase
          .from('customers')
          .insert({
            outlet_id: user.outlet_id,
            name: targetName,
          })
          .select()
          .single();
        if (newCustErr) throw newCustErr;
        customerId = newCust.id;
      }

      // 2. Buat booking Walk-In
      const duration = selectedService ? (selectedService.duration || 30) : 30;
      let calculatedEndTime = nowTime;
      const parts = nowTime.split(':');
      if (parts.length >= 2) {
        let hour = parseInt(parts[0], 10);
        let min = parseInt(parts[1], 10);
        min += duration;
        if (min >= 60) {
          hour += Math.floor(min / 60);
          min = min % 60;
        }
        calculatedEndTime = `${hour.toString().padStart(2, '0')}:${min.toString().padStart(2, '0')}:00`;
      }

      const { data: newBooking, error: bookingErr } = await supabase
        .from('bookings')
        .insert({
          outlet_id: user.outlet_id,
          customer_id: customerId,
          booking_date: today,
          start_time: nowTime,
          end_time: calculatedEndTime,
          status: 'confirmed',
          service_id: selectedService ? selectedService.id : null,
        })
        .select()
        .single();

      if (bookingErr) throw bookingErr;

      // 3. Dapatkan nomor antrean berikutnya
      const { data: maxQueue } = await supabase
        .from('queues')
        .select('queue_number')
        .eq('outlet_id', user.outlet_id)
        .eq('date', today)
        .order('queue_number', { ascending: false })
        .limit(1);
      const nextNumber = maxQueue && maxQueue.length > 0 ? maxQueue[0].queue_number + 1 : 1;

      // 4. Insert Antrean baru dengan booking_id
      const { error } = await supabase.from('queues').insert({
        outlet_id: user.outlet_id,
        booking_id: newBooking.id,
        queue_number: nextNumber,
        date: today,
        status: 'waiting',
      });

      if (error) throw error;
      setQueueDialogVisible(false);
      setWalkInName('');
      setSelectedService(null);
      fetchData();
    } catch (err) {
      console.error('Error adding walk-in queue:', err);
    }
  };

  // Buat Booking Baru
  const handleAddBooking = async () => {
    if (!selectedCust || !user?.outlet_id) return;

    setSaving(true);
    try {
      // Hitung end_time berdasarkan durasi layanan (default: 30 menit)
      const duration = selectedService ? (selectedService.duration || 30) : 30;
      let calculatedEndTime = bookingTime;
      const parts = bookingTime.split(':');
      if (parts.length >= 2) {
        let hour = parseInt(parts[0], 10);
        let min = parseInt(parts[1], 10);
        min += duration;
        if (min >= 60) {
          hour += Math.floor(min / 60);
          min = min % 60;
        }
        calculatedEndTime = `${hour.toString().padStart(2, '0')}:${min.toString().padStart(2, '0')}:00`;
      }

      // Validasi: Cek apakah ada jadwal bentrok untuk stylist terpilih di waktu tersebut
      if (selectedEmp) {
        const { data: conflictData, error: conflictErr } = await supabase
          .from('bookings')
          .select('id')
          .eq('booking_date', bookingDate)
          .eq('employee_id', selectedEmp.id)
          .neq('status', 'cancelled')
          .lt('start_time', calculatedEndTime)
          .gt('end_time', bookingTime);

        if (conflictErr) throw conflictErr;

        if (conflictData && conflictData.length > 0) {
          Alert.alert(
            'Jadwal Bentrok',
            'Stylist terpilih sudah memiliki booking pada rentang waktu yang bersinggungan.'
          );
          setSaving(false);
          return;
        }
      }

      const { error } = await supabase.from('bookings').insert({
        outlet_id: user.outlet_id,
        customer_id: selectedCust.id,
        employee_id: selectedEmp ? selectedEmp.id : null,
        booking_date: bookingDate,
        start_time: bookingTime,
        end_time: calculatedEndTime,
        status: 'pending',
        service_id: selectedService ? selectedService.id : null,
      });

      if (error) throw error;
      setBookingDialogVisible(false);
      setSelectedCust(null);
      setSelectedEmp(null);
      setSelectedService(null);
      fetchData();
    } catch (err) {
      console.error('Error adding booking:', err);
    } finally {
      setSaving(false);
    }
  };

  // Update Status Antrean
  const updateQueueStatus = async (id: string, newStatus: 'waiting' | 'serving' | 'done' | 'skipped') => {
    try {
      // Ambil data antrean lengkap sebelum di-update statusnya
      const { data: queueItem } = await supabase
        .from('queues')
        .select('*, booking:bookings(*, customer:customers(*), product_service:products_services(*))')
        .eq('id', id)
        .single();

      const { error } = await supabase
        .from('queues')
        .update({ status: newStatus })
        .eq('id', id);

      if (error) throw error;

      if (newStatus === 'done' && queueItem && queueItem.booking) {
        // Otomatis update status booking terkait menjadi 'done'
        await supabase
          .from('bookings')
          .update({ status: 'done' })
          .eq('id', queueItem.booking.id);

        // Arahkan ke POS dengan data pelanggan & layanan terisi
        Alert.alert(
          'Antrean Selesai',
          'Apakah Anda ingin langsung memproses pembayaran pelanggan ini ke POS?',
          [
            { text: 'Nanti saja', onPress: () => fetchData() },
            {
              text: 'Bayar Sekarang',
              onPress: () => {
                fetchData();
                navigation.navigate('POS', {
                  customer: queueItem.booking.customer,
                  service: queueItem.booking.product_service,
                });
              },
            },
          ]
        );
      } else {
        fetchData();
      }
    } catch (err) {
      console.error('Error updating queue status:', err);
    }
  };

  // Update Status Booking (Konfirmasi / Batal / Selesai)
  const updateBookingStatus = async (id: string, newStatus: 'pending' | 'confirmed' | 'cancelled' | 'done') => {
    try {
      const { error } = await supabase
        .from('bookings')
        .update({ status: newStatus })
        .eq('id', id);

      if (error) throw error;

      // Jika booking dikonfirmasi, otomatis tambahkan ke antrean hari ini (MAX + 1)
      if (newStatus === 'confirmed') {
        const today = new Date().toISOString().split('T')[0];
        const { data: maxQueue } = await supabase
          .from('queues')
          .select('queue_number')
          .eq('outlet_id', user?.outlet_id)
          .eq('date', today)
          .order('queue_number', { ascending: false })
          .limit(1);
        const nextNumber = maxQueue && maxQueue.length > 0 ? maxQueue[0].queue_number + 1 : 1;
        
        await supabase.from('queues').insert({
          outlet_id: user?.outlet_id,
          booking_id: id,
          queue_number: nextNumber,
          date: today,
          status: 'waiting',
        });
      }

      fetchData();
    } catch (err) {
      console.error('Error updating booking status:', err);
    }
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Header */}
      <View style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <IconButton icon="arrow-left" size={24} onPress={() => navigation.goBack()} />
        <Text variant="titleLarge" style={[styles.headerTitle, { color: colors.text }]}>
          Jadwal & Antrean
        </Text>
        <IconButton icon="refresh" size={22} onPress={fetchData} />
      </View>

      <View style={[styles.tabsRow, { backgroundColor: colors.surface }]}>
        <SegmentedButtons
          value={activeTab}
          onValueChange={setActiveTab}
          buttons={[
            { value: 'queue', label: 'Antrean Hari Ini' },
            { value: 'booking', label: 'Daftar Booking' },
          ]}
          style={styles.segmented}
        />
      </View>

      {loading ? (
        <ActivityIndicator style={styles.centered} size="large" />
      ) : activeTab === 'queue' ? (
        // TABEL ANTREAN
        <View style={{ flex: 1 }}>
          <FlatList
            data={queues}
            keyExtractor={item => item.id}
            contentContainerStyle={styles.listContainer}
            renderItem={({ item }) => (
              <Card style={[styles.listItem, { backgroundColor: colors.surface }]}>
                <Card.Content style={styles.queueCardContent}>
                  <View style={[styles.queueNumberBox, { borderRightColor: colors.border }]}>
                    <Text variant="headlineMedium" style={{ fontWeight: 'bold', color: colors.accent }}>
                      {item.queue_number}
                    </Text>
                    <Text variant="labelSmall" style={{ color: colors.textSecondary }}>ANTREAN</Text>
                  </View>

                  <View style={{ flex: 1, paddingLeft: 15 }}>
                    <Text variant="titleMedium" style={{ fontWeight: 'bold' }}>
                      {item.booking?.customer?.name || 'Pelanggan Langsung'}
                    </Text>
                    <Text variant="bodySmall" style={{ color: colors.textSecondary }}>
                      Status: {item.status.toUpperCase()}
                    </Text>
                  </View>

                  <View style={styles.queueActions}>
                    {item.status === 'waiting' && (
                      <Button
                        mode="contained"
                        compact
                        onPress={() => updateQueueStatus(item.id, 'serving')}
                      >
                        Layani
                      </Button>
                    )}
                    {item.status === 'serving' && (
                      <Button
                        mode="contained"
                        compact
                        buttonColor="#43a047"
                        onPress={() => updateQueueStatus(item.id, 'done')}
                      >
                        Selesai
                      </Button>
                    )}
                    {item.status !== 'done' && item.status !== 'skipped' && (
                      <IconButton
                        icon="close-circle"
                        iconColor={theme.colors.error}
                        size={22}
                        onPress={() => updateQueueStatus(item.id, 'skipped')}
                      />
                    )}
                  </View>
                </Card.Content>
              </Card>
            )}
            ListEmptyComponent={
              <View style={styles.emptyContainer}>
                <Text style={[styles.emptyText, { color: colors.textSecondary }]}>Tidak ada antrean hari ini. Klik + untuk walk-in.</Text>
              </View>
            }
          />
          <FAB
            icon="plus"
            style={styles.fab}
            label="Antrean Walk-in"
            onPress={() => setQueueDialogVisible(true)}
          />
        </View>
      ) : (
        // TABEL BOOKING
        <View style={{ flex: 1 }}>
          <FlatList
            data={bookings}
            keyExtractor={item => item.id}
            contentContainerStyle={styles.listContainer}
            renderItem={({ item }) => (
              <Card style={[styles.listItem, { backgroundColor: colors.surface }]}>
                <Card.Content>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Text variant="titleMedium" style={{ fontWeight: 'bold', color: colors.text }}>
                      {item.customer?.name}
                    </Text>
                    <Chip
                      compact
                      style={{
                        backgroundColor:
                          item.status === 'confirmed'
                            ? '#E8F5E9'
                            : item.status === 'pending'
                            ? '#FFF8E1'
                            : '#FFEBEE',
                      }}
                    >
                      {item.status.toUpperCase()}
                    </Chip>
                  </View>

                  <Text variant="bodyMedium" style={{ marginTop: 5, color: colors.textSecondary }}>
                    📅 {item.booking_date} | ⏰ {item.start_time.substring(0, 5)}
                  </Text>
                  <Text variant="bodySmall" style={{ color: colors.textSecondary, marginTop: 2 }}>
                    Stylist: {item.employee?.name || 'Bebas / Stylist mana saja'}
                  </Text>

                  {item.status === 'pending' && (
                    <View style={styles.bookingActionRow}>
                      <Button
                        mode="outlined"
                        compact
                        onPress={() => updateBookingStatus(item.id, 'confirmed')}
                        style={{ marginRight: 10 }}
                      >
                        Konfirmasi (Antrean)
                      </Button>
                      <Button
                        mode="outlined"
                        compact
                        textColor={theme.colors.error}
                        style={{ borderColor: theme.colors.error }}
                        onPress={() => updateBookingStatus(item.id, 'cancelled')}
                      >
                        Batalkan
                      </Button>
                    </View>
                  )}
                </Card.Content>
              </Card>
            )}
            ListEmptyComponent={
              <View style={styles.emptyContainer}>
                <Text style={[styles.emptyText, { color: colors.textSecondary }]}>Tidak ada jadwal booking yang terdaftar.</Text>
              </View>
            }
          />
          <FAB
            icon="plus"
            style={styles.fab}
            label="Booking Baru"
            onPress={() => setBookingDialogVisible(true)}
          />
        </View>
      )}

      {/* PORTAL DIALOGS */}
      <Portal>
        {/* Dialog Booking Baru */}
        <Dialog visible={bookingDialogVisible} onDismiss={() => setBookingDialogVisible(false)}>
          <Dialog.Title>Tambah Booking Baru</Dialog.Title>
          <Dialog.Content>
            <ScrollView style={{ maxHeight: 300 }}>
              {/* Pilih Pelanggan */}
              <Button
                mode="outlined"
                onPress={() => setCustPickerVisible(true)}
                style={styles.pickerButton}
              >
                Pelanggan: {selectedCust ? selectedCust.name : 'Pilih Pelanggan *'}
              </Button>

              {/* Pilih Stylist */}
              <Button
                mode="outlined"
                onPress={() => setEmpPickerVisible(true)}
                style={styles.pickerButton}
              >
                Stylist: {selectedEmp ? selectedEmp.name : 'Bebas / Pilih Stylist'}
              </Button>

              {/* Pilih Layanan */}
              <Button
                mode="outlined"
                onPress={() => setServicePickerVisible(true)}
                style={styles.pickerButton}
              >
                Layanan: {selectedService ? selectedService.name : 'Bebas / Pilih Layanan'}
              </Button>

              <TextInput
                label="Tanggal (YYYY-MM-DD) *"
                value={bookingDate}
                onChangeText={setBookingDate}
                mode="outlined"
                style={styles.input}
              />

              <TextInput
                label="Waktu Mulai (HH:MM) *"
                value={bookingTime}
                onChangeText={setBookingTime}
                mode="outlined"
                style={styles.input}
              />
            </ScrollView>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setBookingDialogVisible(false)} disabled={saving}>
              Batal
            </Button>
            <Button
              onPress={handleAddBooking}
              loading={saving}
              disabled={saving || !selectedCust}
              mode="contained"
            >
              Simpan Booking
            </Button>
          </Dialog.Actions>
        </Dialog>

        {/* Picker Pelanggan Dialog */}
        <Dialog visible={custPickerVisible} onDismiss={() => setCustPickerVisible(false)}>
          <Dialog.Title>Pilih Pelanggan</Dialog.Title>
          <Dialog.Content>
            <ScrollView style={{ maxHeight: 200 }}>
              {customers.map(cust => (
                <List.Item
                  key={cust.id}
                  title={cust.name}
                  onPress={() => {
                    setSelectedCust(cust);
                    setCustPickerVisible(false);
                  }}
                />
              ))}
            </ScrollView>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setCustPickerVisible(false)}>Tutup</Button>
          </Dialog.Actions>
        </Dialog>

        {/* Picker Stylist Dialog */}
        <Dialog visible={empPickerVisible} onDismiss={() => setEmpPickerVisible(false)}>
          <Dialog.Title>Pilih Stylist</Dialog.Title>
          <Dialog.Content>
            <ScrollView style={{ maxHeight: 200 }}>
              <List.Item
                title="Bebas / Stylist mana saja"
                onPress={() => {
                  setSelectedEmp(null);
                  setEmpPickerVisible(false);
                }}
              />
              {employees.map(emp => (
                <List.Item
                  key={emp.id}
                  title={emp.name}
                  onPress={() => {
                    setSelectedEmp(emp);
                    setEmpPickerVisible(false);
                  }}
                />
              ))}
            </ScrollView>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setEmpPickerVisible(false)}>Tutup</Button>
          </Dialog.Actions>
        </Dialog>

        {/* Dialog Walk-In Baru */}
        <Dialog visible={queueDialogVisible} onDismiss={() => setQueueDialogVisible(false)}>
          <Dialog.Title>Antrean Walk-in Baru</Dialog.Title>
          <Dialog.Content>
            <ScrollView style={{ maxHeight: 250 }}>
              <TextInput
                label="Nama Pelanggan"
                value={walkInName}
                onChangeText={setWalkInName}
                mode="outlined"
                style={styles.input}
              />
              <Button
                mode="outlined"
                onPress={() => setServicePickerVisible(true)}
                style={[styles.pickerButton, { marginTop: 10 }]}
              >
                Layanan: {selectedService ? selectedService.name : 'Bebas / Pilih Layanan'}
              </Button>
            </ScrollView>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setQueueDialogVisible(false)}>Batal</Button>
            <Button mode="contained" onPress={handleAddWalkInQueue}>
              Tambah Antrean
            </Button>
          </Dialog.Actions>
        </Dialog>

        {/* Picker Layanan Dialog */}
        <Dialog visible={servicePickerVisible} onDismiss={() => setServicePickerVisible(false)}>
          <Dialog.Title>Pilih Layanan</Dialog.Title>
          <Dialog.Content>
            <ScrollView style={{ maxHeight: 200 }}>
              <List.Item
                title="Bebas / Tanpa Layanan Khusus"
                onPress={() => {
                  setSelectedService(null);
                  setServicePickerVisible(false);
                }}
              />
              {services.map(srv => (
                <List.Item
                  key={srv.id}
                  title={srv.name}
                  description={`${formatRupiah(srv.price)} | ⏱️ ${srv.duration || 30} menit`}
                  onPress={() => {
                    setSelectedService(srv);
                    setServicePickerVisible(false);
                  }}
                />
              ))}
            </ScrollView>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setServicePickerVisible(false)}>Tutup</Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </SafeAreaView>
  );
};

// Reusable Custom Floating Action Button (FAB)
const FAB: React.FC<{ icon: string; label: string; style: any; onPress: () => void }> = ({
  icon,
  label,
  style,
  onPress,
}) => {
  return (
    <Button
      mode="contained"
      icon={icon}
      onPress={onPress}
      style={[styles.floatingButton, style]}
      contentStyle={{ paddingHorizontal: 15, paddingVertical: 5 }}
    >
      {label}
    </Button>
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
    justifyContent: 'space-between',
  },
  headerTitle: {
    fontWeight: 'bold',
  },
  tabsRow: {
    padding: 10,
    backgroundColor: '#ffffff',
  },
  segmented: {
    borderRadius: 8,
  },
  listContainer: {
    padding: 10,
    paddingBottom: 80,
  },
  listItem: {
    backgroundColor: '#ffffff',
    borderRadius: 8,
    marginBottom: 8,
    elevation: 1,
  },
  queueCardContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  queueNumberBox: {
    alignItems: 'center',
    justifyContent: 'center',
    borderRightWidth: 1,
    borderRightColor: '#eee',
    paddingRight: 15,
  },
  queueActions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  bookingActionRow: {
    flexDirection: 'row',
    marginTop: 15,
    borderTopWidth: 1,
    borderTopColor: '#f0f0f0',
    paddingTop: 10,
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  emptyContainer: {
    padding: 40,
    alignItems: 'center',
  },
  emptyText: {
    color: '#888',
    textAlign: 'center',
  },
  floatingButton: {
    position: 'absolute',
    margin: 16,
    right: 0,
    bottom: 28,
    backgroundColor: COLORS.accent,
    borderRadius: 30,
    elevation: 5,
  },
  fab: {
    // Styling handled by floatingButton
  },
  input: {
    marginBottom: 10,
  },
  pickerButton: {
    marginVertical: 8,
    borderRadius: 4,
  },
});
