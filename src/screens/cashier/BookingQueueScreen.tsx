import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { View, StyleSheet, FlatList, ScrollView, Alert, Platform, TouchableOpacity, Linking } from 'react-native';
import { Text, ActivityIndicator } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { supabase } from '../../config/supabase';
import { useAuth } from '../../context/AuthContext';
import { useAppTheme } from '../../context/ThemeContext';
import { formatRupiah } from '../../constants/theme';
import { TYPE, FONTS } from '../../constants/typography';
import { Booking, Queue, Profile, Customer, ProductService, Category, TargetGender } from '../../types';
import { StatCard, EmptyState, Sheet, FormField, SkeletonRows } from '../../components';
import { catalogMetaService } from '../../services/catalogMetaService';

const STATUS_MAP: Record<string, { label: string; colorKey: 'successInk' | 'warningInk' | 'error' | 'textLight'; bgKey: 'successLight' | 'warningLight' | 'errorLight' | 'fill' }> = {
  waiting: { label: 'Menunggu', colorKey: 'warningInk', bgKey: 'warningLight' },
  serving: { label: 'Dilayani', colorKey: 'successInk', bgKey: 'successLight' },
  done: { label: 'Selesai', colorKey: 'successInk', bgKey: 'successLight' },
  skipped: { label: 'Dilewati', colorKey: 'textLight', bgKey: 'fill' },
  pending: { label: 'Pending', colorKey: 'warningInk', bgKey: 'warningLight' },
  confirmed: { label: 'Dikonfirmasi', colorKey: 'successInk', bgKey: 'successLight' },
  cancelled: { label: 'Dibatalkan', colorKey: 'error', bgKey: 'errorLight' },
};

const DAYS_ID = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
const MONTHS_ID = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

const TIME_SLOTS = Array.from({ length: 26 }, (_, i) => {
  const h = Math.floor(i / 2) + 8;
  const m = (i % 2) * 30;
  return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`;
});

function getWeekDates(baseDate: Date): Date[] {
  const d = new Date(baseDate);
  const day = d.getDay();
  const start = new Date(d);
  start.setDate(d.getDate() - day);
  return Array.from({ length: 7 }, (_, i) => {
    const dt = new Date(start);
    dt.setDate(start.getDate() + i);
    return dt;
  });
}

function fmt(d: Date): string {
  return `${d.getFullYear()}-${(d.getMonth() + 1).toString().padStart(2, '0')}-${d.getDate().toString().padStart(2, '0')}`;
}

function isSameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

export const BookingQueueScreen: React.FC<{ navigation: any }> = ({ navigation }) => {
  const { user, outlet } = useAuth();
  const { colors } = useAppTheme();

  const [activeTab, setActiveTab] = useState<'queue' | 'booking'>('queue');
  const [queues, setQueues] = useState<Queue[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [employees, setEmployees] = useState<Profile[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [services, setServices] = useState<ProductService[]>([]);
  const [loading, setLoading] = useState(false);

  // Calendar
  const [selectedDate, setSelectedDate] = useState(new Date());
  const weekDates = useMemo(() => getWeekDates(selectedDate), [selectedDate.toDateString()]);
  const selectedDateStr = fmt(selectedDate);
  const today = new Date();
  const todayStr = fmt(today);

  // Walk-in form
  const [walkInOpen, setWalkInOpen] = useState(false);
  const [walkInName, setWalkInName] = useState('');
  const [walkInGenderFilter, setWalkInGenderFilter] = useState<'all' | TargetGender>('all');
  const [walkInServiceId, setWalkInServiceId] = useState('');
  const [walkInEmpId, setWalkInEmpId] = useState('');

  // Booking form
  const [bookingOpen, setBookingOpen] = useState(false);
  const [bkCustId, setBkCustId] = useState('');
  const [bkEmpId, setBkEmpId] = useState('');
  const [bkGenderFilter, setBkGenderFilter] = useState<'all' | TargetGender>('all');
  const [bkServiceId, setBkServiceId] = useState('');
  const [bkDate, setBkDate] = useState(todayStr);
  const [bkTime, setBkTime] = useState('10:00');
  const [bkNewCustName, setBkNewCustName] = useState('');
  const [bkNewCustPhone, setBkNewCustPhone] = useState('');
  const [bkNotes, setBkNotes] = useState('');
  const [saving, setSaving] = useState(false);

  // Detail sheet
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailBooking, setDetailBooking] = useState<Booking | null>(null);

  const fetchData = useCallback(async () => {
    if (!user?.outlet_id) return;
    setLoading(true);
    try {
      const [qRes, bRes, eRes, cRes, sRes, catRes] = await Promise.all([
        supabase.from('queues').select('*, booking:bookings(*, customer:customers(*), employee:profiles(*), product_service:products_services(*))').eq('outlet_id', user.outlet_id).eq('date', selectedDateStr).order('queue_number'),
        supabase.from('bookings').select('*, customer:customers(*), employee:profiles(*), product_service:products_services(*)').eq('outlet_id', user.outlet_id).eq('booking_date', selectedDateStr).order('start_time'),
        supabase.from('profiles').select('*').eq('outlet_id', user.outlet_id).eq('role', 'employee'),
        supabase.from('customers').select('*').eq('outlet_id', user.outlet_id).order('name'),
        supabase.from('products_services').select('*, category:categories(*)').eq('outlet_id', user.outlet_id).eq('type', 'service'),
        supabase.from('categories').select('*').eq('outlet_id', user.outlet_id),
      ]);
      const enrichedCats = await catalogMetaService.enrichCategories((catRes.data as Category[]) || []);
      const enrichedProds = await catalogMetaService.enrichProducts((sRes.data as ProductService[]) || [], enrichedCats);
      const enrichedEmps = await catalogMetaService.enrichBarbers((eRes.data as Profile[]) || []);
      setQueues((qRes.data as Queue[]) || []);
      setBookings((bRes.data as Booking[]) || []);
      setEmployees(enrichedEmps);
      setCustomers((cRes.data as Customer[]) || []);
      setServices(enrichedProds);
    } catch { Alert.alert('Gagal', 'Tidak dapat memuat data antrean.'); } finally { setLoading(false); }
  }, [user?.outlet_id, selectedDateStr]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const confirmDeposit = (booking: Booking) => {
    const message = `Tandai DP ${formatRupiah(booking.dp_amount || 0)} sebagai sudah diterima?`;
    const save = async () => {
      const { error } = await supabase.rpc('confirm_booking_deposit', { p_booking_id: booking.id });
      if (error) {
        if (Platform.OS === 'web') window.alert(error.message);
        else Alert.alert('Gagal Mencatat DP', error.message);
        return;
      }
      setDetailBooking(current => current?.id === booking.id ? { ...current, dp_paid: true } : current);
      void fetchData();
    };
    if (Platform.OS === 'web') {
      if (window.confirm(message)) void save();
    } else {
      Alert.alert('Konfirmasi Penerimaan DP', message, [
        { text: 'Batal', style: 'cancel' },
        { text: 'Sudah Diterima', onPress: () => { void save(); } },
      ]);
    }
  };

  const waitingCount = queues.filter((q) => q.status === 'waiting').length;
  const servingCount = queues.filter((q) => q.status === 'serving').length;
  const pendingBookings = bookings.filter((b) => b.status === 'pending').length;
  const confirmedBookings = bookings.filter((b) => b.status === 'confirmed').length;

  const addTimeMinutes = (time: string, mins: number) => {
    const parts = time.split(':');
    let h = parseInt(parts[0], 10);
    let m = parseInt(parts[1], 10);
    m += mins;
    if (m >= 60) { h += Math.floor(m / 60); m = m % 60; }
    return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:00`;
  };

  const handleAddWalkIn = async () => {
    if (!user?.outlet_id) return;
    setSaving(true);
    try {
      const now = new Date();
      const nowTime = `${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}:00`;
      const svc = services.find((s) => s.id === walkInServiceId);
      const duration = svc?.duration || 30;

      let customerId = null;
      const targetName = walkInName.trim() || 'Walk-In';
      const { data: existingCust } = await supabase.from('customers').select('id').eq('outlet_id', user.outlet_id).eq('name', targetName).limit(1);
      if (existingCust && existingCust.length > 0) {
        customerId = existingCust[0].id;
      } else {
        const { data: newCust, error: err } = await supabase.from('customers').insert({ outlet_id: user.outlet_id, name: targetName }).select().single();
        if (err) throw err;
        customerId = newCust.id;
      }

      const { data: newBooking, error: bErr } = await supabase.from('bookings').insert({
        outlet_id: user.outlet_id, customer_id: customerId, booking_date: todayStr,
        start_time: nowTime, end_time: addTimeMinutes(nowTime.substring(0, 5), duration),
        status: 'confirmed', service_id: walkInServiceId || null,
        employee_id: walkInEmpId || null,
      }).select().single();
      if (bErr) throw bErr;

      const { data: nextNumber } = await supabase.rpc('next_queue_number', { p_outlet_id: user.outlet_id, p_date: todayStr });

      await supabase.from('queues').insert({ outlet_id: user.outlet_id, booking_id: newBooking.id, queue_number: nextNumber || 1, date: todayStr, status: 'waiting' });
      setWalkInOpen(false); setWalkInName(''); setWalkInServiceId(''); setWalkInEmpId(''); fetchData();
    } catch (err: any) { Alert.alert('Gagal', err.message); } finally { setSaving(false); }
  };

  const handleAddBooking = async () => {
    if (!user?.outlet_id) return;

    let customerId = bkCustId;
    if (!customerId && !bkNewCustName.trim()) {
      Alert.alert('Gagal', 'Pilih pelanggan atau isi nama pelanggan baru');
      return;
    }

    setSaving(true);
    try {
      if (!customerId && bkNewCustName.trim()) {
        const { data: newCust, error: custErr } = await supabase.from('customers').insert({
          outlet_id: user.outlet_id,
          name: bkNewCustName.trim(),
          phone: bkNewCustPhone.trim() || null,
        }).select().single();
        if (custErr) throw custErr;
        customerId = newCust.id;
      }

      const svc = services.find((s) => s.id === bkServiceId);
      const duration = svc?.duration || 30;
      const startTime = bkTime.length === 5 ? bkTime + ':00' : bkTime;
      const endTime = addTimeMinutes(bkTime, duration);

      if (bkEmpId) {
        const { data: conflicts } = await supabase.from('bookings').select('id').eq('booking_date', bkDate).eq('employee_id', bkEmpId).neq('status', 'cancelled').lt('start_time', endTime).gt('end_time', startTime);
        if (conflicts && conflicts.length > 0) {
          Alert.alert('Jadwal Bentrok', 'Barber sudah memiliki booking pada waktu tersebut.');
          setSaving(false); return;
        }
      }

      await supabase.from('bookings').insert({
        outlet_id: user.outlet_id, customer_id: customerId, employee_id: bkEmpId || null,
        booking_date: bkDate, start_time: startTime, end_time: endTime,
        status: 'pending', service_id: bkServiceId || null,
      });
      setBookingOpen(false); setBkCustId(''); setBkEmpId(''); setBkServiceId('');
      setBkNewCustName(''); setBkNewCustPhone('');
      fetchData();
    } catch (err: any) { Alert.alert('Gagal', err.message); } finally { setSaving(false); }
  };

  const updateQueueStatus = async (id: string, newStatus: 'waiting' | 'serving' | 'done' | 'skipped') => {
    try {
      const { data: queueItem } = await supabase.from('queues').select('*, booking:bookings(*, customer:customers(*), product_service:products_services(*))').eq('id', id).single();
      await supabase.from('queues').update({ status: newStatus }).eq('id', id);

      if (newStatus === 'done' && queueItem?.booking) {
        await supabase.from('bookings').update({ status: 'done' }).eq('id', queueItem.booking.id);
        Alert.alert('Antrean Selesai', 'Proses pembayaran di POS?', [
          { text: 'Nanti', onPress: () => fetchData() },
          { text: 'Bayar', onPress: () => { fetchData(); navigation.navigate('POS', { customer: queueItem.booking.customer, service: queueItem.booking.product_service, booking: queueItem.booking }); } },
        ]);
      } else { fetchData(); }
    } catch { Alert.alert('Gagal', 'Tidak dapat memperbarui status antrean.'); }
  };

  const updateBookingStatus = async (id: string, newStatus: 'pending' | 'confirmed' | 'cancelled' | 'done') => {
    try {
      await supabase.from('bookings').update({ status: newStatus }).eq('id', id);
      if (newStatus === 'confirmed') {
        const { data: nextNumber } = await supabase.rpc('next_queue_number', { p_outlet_id: user?.outlet_id, p_date: selectedDateStr });
        await supabase.from('queues').insert({ outlet_id: user?.outlet_id, booking_id: id, queue_number: nextNumber || 1, date: selectedDateStr, status: 'waiting' });
      }
      setDetailOpen(false);
      fetchData();
    } catch { Alert.alert('Gagal', 'Tidak dapat memperbarui status booking.'); }
  };

  const navigateWeek = (dir: -1 | 1) => {
    const next = new Date(selectedDate);
    next.setDate(next.getDate() + 7 * dir);
    setSelectedDate(next);
  };

  const openBookingForm = () => {
    setBkDate(selectedDateStr);
    setBkTime('10:00');
    setBkCustId('');
    setBkEmpId('');
    setBkServiceId('');
    setBkNewCustName('');
    setBkNewCustPhone('');
    setBookingOpen(true);
  };

  const sendWhatsAppReminder = (b: Booking) => {
    const rawPhone = b.customer?.phone;
    if (!rawPhone || !rawPhone.trim()) {
      Alert.alert('Nomor WA Tidak Ada', 'Data pelanggan ini belum memiliki nomor telepon/WhatsApp.');
      return;
    }
    let phone = rawPhone.replace(/[^0-9]/g, '');
    if (phone.startsWith('0')) {
      phone = '62' + phone.slice(1);
    } else if (!phone.startsWith('62')) {
      phone = '62' + phone;
    }
    const custName = b.customer?.name || 'Pelanggan';
    const sName = b.product_service?.name || 'Perawatan Rambut';
    const barberStr = b.employee?.name ? ` dengan Barber *${b.employee.name}*` : '';
    const timeStr = (b.start_time || '').substring(0, 5);
    const dateStr = b.booking_date;
    const outletName = outlet?.name || 'Barbershop';
    const dpInfo = (b.dp_amount && b.dp_amount > 0)
      ? `\n💰 *DP Terbayar:* ${formatRupiah(b.dp_amount)}`
      : '';

    const text =
      `Halo Kak *${custName}*,\n\n` +
      `Kami dari *${outletName}* ingin mengingatkan jadwal booking potong rambut Anda:\n\n` +
      `🗓 *Tanggal:* ${dateStr}\n` +
      `⏰ *Waktu:* ${timeStr} WIB\n` +
      `💈 *Layanan:* ${sName}${barberStr}${dpInfo}\n\n` +
      `Mohon hadir 10 menit lebih awal ya Kak. Jika ada perubahan jadwal, silakan hubungi kami kembali. Terima kasih! 🙏`;

    const appUrl = `whatsapp://send?phone=${phone}&text=${encodeURIComponent(text)}`;
    const webUrl = `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;

    Linking.canOpenURL(appUrl).then((can) => {
      if (can) {
        Linking.openURL(appUrl);
      } else {
        Linking.openURL(webUrl);
      }
    }).catch(() => {
      Linking.openURL(webUrl);
    });
  };

  const openBookingDetail = (booking: Booking) => {
    setDetailBooking(booking);
    setDetailOpen(true);
  };

  const tabs = [
    { label: 'Antrean', value: 'queue' as const, icon: 'account-clock-outline' },
    { label: 'Booking', value: 'booking' as const, icon: 'calendar-month-outline' },
  ];

  return (
    <SafeAreaView style={[st.container, { backgroundColor: colors.background }]} edges={['top']}>
      {/* Header */}
      <View style={st.header}>
        <TouchableOpacity style={[st.backBtn, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]} onPress={() => navigation.goBack()}>
          <MaterialCommunityIcons name="chevron-left" size={22} color={colors.text} />
        </TouchableOpacity>
        <View style={{ flex: 1, marginLeft: 12 }}>
          <Text style={[TYPE.h3, { color: colors.text }]}>Jadwal & Antrean</Text>
          <Text style={[TYPE.monoXs, { color: colors.textLight }]}>
            {selectedDate.getDate()} {MONTHS_ID[selectedDate.getMonth()]} {selectedDate.getFullYear()}
          </Text>
        </View>
        <TouchableOpacity onPress={() => { setSelectedDate(new Date()); }} style={[st.todayBtn, { borderColor: colors.border }]}>
          <Text style={[TYPE.label, { color: colors.accent }]}>Hari Ini</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => navigation.navigate('CustomerBooking', { outletId: user?.outlet_id })} style={{ padding: 6, marginLeft: 6 }}>
          <MaterialCommunityIcons name="link-variant" size={22} color={colors.accent} />
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => navigation.navigate('QueueDisplay', { outletId: user?.outlet_id })}
          accessibilityLabel="Buka layar antrean untuk TV"
          style={{ padding: 6, marginLeft: 2 }}
        >
          <MaterialCommunityIcons name="television" size={22} color={colors.accent} />
        </TouchableOpacity>
        <TouchableOpacity onPress={fetchData} style={{ padding: 6, marginLeft: 2 }}>
          <MaterialCommunityIcons name="refresh" size={22} color={colors.textSecondary} />
        </TouchableOpacity>
      </View>

      {/* Mini Calendar Strip */}
      <View style={[st.calendarStrip, { backgroundColor: colors.surface, borderBottomColor: colors.borderSubtle }]}>
        <TouchableOpacity onPress={() => navigateWeek(-1)} style={st.weekNav}>
          <MaterialCommunityIcons name="chevron-left" size={20} color={colors.textSecondary} />
        </TouchableOpacity>
        {weekDates.map((d) => {
          const isSelected = isSameDay(d, selectedDate);
          const isToday = isSameDay(d, today);
          const hasBooking = isSelected && bookings.length > 0;
          return (
            <TouchableOpacity
              key={d.toISOString()}
              style={[
                st.calDay,
                isSelected && { backgroundColor: colors.accent },
                !isSelected && isToday && { borderWidth: 1.5, borderColor: colors.accent },
              ]}
              onPress={() => setSelectedDate(new Date(d))}
              activeOpacity={0.7}
            >
              <Text style={[
                st.calDayLabel,
                { color: isSelected ? '#FFFFFF' : colors.textLight, fontFamily: FONTS.sansMedium },
              ]}>{DAYS_ID[d.getDay()]}</Text>
              <Text style={[
                st.calDayNum,
                { color: isSelected ? '#FFFFFF' : colors.text, fontFamily: isSelected ? FONTS.sansBold : FONTS.sansSemiBold },
              ]}>{d.getDate()}</Text>
              {isToday && !isSelected && (
                <View style={[st.calDot, { backgroundColor: colors.accent }]} />
              )}
            </TouchableOpacity>
          );
        })}
        <TouchableOpacity onPress={() => navigateWeek(1)} style={st.weekNav}>
          <MaterialCommunityIcons name="chevron-right" size={20} color={colors.textSecondary} />
        </TouchableOpacity>
      </View>

      {/* Tab Segmented */}
      <View style={[st.tabRow, { paddingHorizontal: 18 }]}>
        {tabs.map((t) => (
          <TouchableOpacity
            key={t.value}
            style={[st.tabBtn, { backgroundColor: activeTab === t.value ? colors.text : colors.surface, borderColor: colors.borderSubtle }]}
            onPress={() => setActiveTab(t.value)}
          >
            <MaterialCommunityIcons
              name={t.icon as any}
              size={16}
              color={activeTab === t.value ? colors.surface : colors.textSecondary}
              style={{ marginRight: 6 }}
            />
            <Text style={[TYPE.body, { color: activeTab === t.value ? colors.surface : colors.text }]}>{t.label}</Text>
            {t.value === 'queue' && waitingCount > 0 && (
              <View style={[st.tabBadge, { backgroundColor: activeTab === t.value ? colors.accent : colors.accentLight }]}>
                <Text style={[st.tabBadgeText, { color: activeTab === t.value ? '#FFFFFF' : colors.accentDark, fontFamily: FONTS.monoSemiBold }]}>{waitingCount}</Text>
              </View>
            )}
            {t.value === 'booking' && pendingBookings > 0 && (
              <View style={[st.tabBadge, { backgroundColor: activeTab === t.value ? colors.warning : colors.warningLight }]}>
                <Text style={[st.tabBadgeText, { color: activeTab === t.value ? '#FFFFFF' : colors.warningInk, fontFamily: FONTS.monoSemiBold }]}>{pendingBookings}</Text>
              </View>
            )}
          </TouchableOpacity>
        ))}
      </View>

      {/* Stats */}
      <View style={st.statsRow}>
        {activeTab === 'queue' ? (
          <>
            <StatCard label="Menunggu" value={String(waitingCount)} />
            <StatCard label="Dilayani" value={String(servingCount)} />
            <StatCard label="Selesai" value={String(queues.filter(q => q.status === 'done').length)} />
          </>
        ) : (
          <>
            <StatCard label="Pending" value={String(pendingBookings)} />
            <StatCard label="Konfirmasi" value={String(confirmedBookings)} />
            <StatCard label="Total" value={String(bookings.length)} />
          </>
        )}
      </View>

      {/* Status Kursi Barber / Stylist Strip */}
      {employees.length > 0 && (
        <View style={{ marginBottom: 10 }}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 18, gap: 8 }}>
            {employees.map((emp) => {
              const dayName = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'][selectedDate.getDay()];
              const isOffDay = (emp.off_days || []).some((d) => String(d).toLowerCase() === dayName.toLowerCase() || String(d) === String(selectedDate.getDay()));
              const servingQ = queues.find((q) => q.status === 'serving' && (q as any).booking?.employee_id === emp.id);
              const waitingCountForEmp = queues.filter((q) => q.status === 'waiting' && (q as any).booking?.employee_id === emp.id).length;
              return (
                <View
                  key={emp.id}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 8,
                    paddingHorizontal: 12,
                    paddingVertical: 8,
                    borderRadius: 12,
                    borderWidth: 1,
                    backgroundColor: isOffDay ? colors.fill : servingQ ? colors.accentLight : colors.surface,
                    borderColor: servingQ ? colors.accent : colors.borderSubtle,
                  }}
                >
                  <View style={{
                    width: 8,
                    height: 8,
                    borderRadius: 4,
                    backgroundColor: isOffDay ? colors.textLight : servingQ ? colors.accent : colors.success,
                  }} />
                  <View>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                      <Text style={{ fontSize: 12, fontFamily: FONTS.sansBold, color: colors.text }}>{emp.name}</Text>
                      <Text style={{ fontSize: 10, color: colors.textLight }}>
                        {emp.serves_gender === 'female' ? '👩' : emp.serves_gender === 'male' ? '👨' : '✨'}
                      </Text>
                    </View>
                    <Text style={{ fontSize: 10, fontFamily: FONTS.monoMedium, color: isOffDay ? colors.error : servingQ ? colors.accentDark : colors.successInk }}>
                      {isOffDay
                        ? 'Libur'
                        : servingQ
                          ? `Kursi Sibuk (#${servingQ.queue_number})`
                          : waitingCountForEmp > 0
                            ? `Siap · ${waitingCountForEmp} antre`
                            : 'Kursi Kosong'}
                    </Text>
                  </View>
                </View>
              );
            })}
          </ScrollView>
        </View>
      )}

      {loading ? (
        <View style={{ paddingHorizontal: 18 }}>
          <SkeletonRows rows={4} />
        </View>
      ) : activeTab === 'queue' ? (
        /* QUEUE LIST */
        <FlatList
          data={queues}
          keyExtractor={(item) => item.id}
          contentContainerStyle={queues.length === 0 ? { flex: 1 } : { paddingHorizontal: 18, paddingBottom: 90 }}
          renderItem={({ item }) => {
            const st2 = STATUS_MAP[item.status] || STATUS_MAP.waiting;
            const bk = (item as any).booking;
            return (
              <View style={[st.card, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }, item.status === 'serving' && { borderColor: colors.accent, borderWidth: 1.5 }]}>
                <View style={[st.queueNum, { borderRightColor: colors.borderSubtle }]}>
                  <Text style={[{ fontSize: 22, fontFamily: FONTS.monoSemiBold }, { color: item.status === 'serving' ? colors.accent : colors.text }]}>{item.queue_number}</Text>
                  <Text style={[TYPE.overline, { color: colors.textLight, fontSize: 10 }]}>ANTRI</Text>
                </View>
                <View style={{ flex: 1, paddingLeft: 14 }}>
                  <Text style={[TYPE.body, { color: colors.text }]} numberOfLines={1}>
                    {bk?.customer?.name || 'Pelanggan'}
                  </Text>
                  {bk?.product_service && (
                    <Text style={[TYPE.monoXs, { color: colors.textSecondary, marginTop: 2 }]}>
                      {bk.product_service.name} · {formatRupiah(bk.product_service.price)}
                    </Text>
                  )}
                  <View style={[st.badge, { backgroundColor: colors[st2.bgKey] }]}>
                    <Text style={[st.badgeText, { color: colors[st2.colorKey] }]}>{st2.label}</Text>
                  </View>
                </View>
                <View style={st.actions}>
                  {item.status === 'waiting' && (
                    <TouchableOpacity style={[st.actionBtn, { backgroundColor: colors.accent }]} onPress={() => updateQueueStatus(item.id, 'serving')}>
                      <MaterialCommunityIcons name="play" size={14} color="#FFFFFF" style={{ marginRight: 4 }} />
                      <Text style={[TYPE.label, { color: '#FFFFFF' }]}>Layani</Text>
                    </TouchableOpacity>
                  )}
                  {item.status === 'serving' && (
                    <TouchableOpacity style={[st.actionBtn, { backgroundColor: colors.success }]} onPress={() => updateQueueStatus(item.id, 'done')}>
                      <MaterialCommunityIcons name="check" size={14} color="#FFFFFF" style={{ marginRight: 4 }} />
                      <Text style={[TYPE.label, { color: '#FFFFFF' }]}>Selesai</Text>
                    </TouchableOpacity>
                  )}
                  {item.status !== 'done' && item.status !== 'skipped' && (
                    <TouchableOpacity onPress={() => updateQueueStatus(item.id, 'skipped')} style={{ marginLeft: 6 }}>
                      <MaterialCommunityIcons name="close-circle-outline" size={22} color={colors.error} />
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            );
          }}
          ListEmptyComponent={<EmptyState icon="account-clock-outline" message="Belum ada antrean hari ini" />}
        />
      ) : (
        /* BOOKING LIST — timeline style */
        <FlatList
          data={bookings}
          keyExtractor={(item) => item.id}
          contentContainerStyle={bookings.length === 0 ? { flex: 1 } : { paddingHorizontal: 18, paddingBottom: 90 }}
          renderItem={({ item }) => {
            const st2 = STATUS_MAP[item.status] || STATUS_MAP.pending;
            const startTime = (item.start_time || '').substring(0, 5);
            const endTime = (item.end_time || '').substring(0, 5);
            return (
              <TouchableOpacity
                style={[st.bookingCard, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}
                onPress={() => openBookingDetail(item)}
                activeOpacity={0.7}
              >
                <View style={[st.timeStrip, { backgroundColor: item.status === 'pending' ? colors.warningLight : item.status === 'confirmed' ? colors.accentLight : colors.fill }]}>
                  <Text style={[{ fontSize: 15, fontFamily: FONTS.monoSemiBold, color: item.status === 'pending' ? colors.warningInk : item.status === 'confirmed' ? colors.accentDark : colors.textLight }]}>
                    {startTime}
                  </Text>
                  <Text style={[TYPE.monoXs, { color: colors.textLight }]}>{endTime}</Text>
                </View>
                <View style={{ flex: 1, paddingLeft: 14, paddingVertical: 12 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Text style={[TYPE.body, { color: colors.text, flex: 1 }]} numberOfLines={1}>{item.customer?.name}</Text>
                    <View style={[st.badge, { backgroundColor: colors[st2.bgKey], marginTop: 0 }]}>
                      <Text style={[st.badgeText, { color: colors[st2.colorKey] }]}>{st2.label}</Text>
                    </View>
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 4, gap: 8 }}>
                    {item.product_service && (
                      <Text style={[TYPE.monoXs, { color: colors.textSecondary }]}>
                        {item.product_service.name}
                      </Text>
                    )}
                    <Text style={[TYPE.bodyMuted, { color: colors.textLight, fontSize: 12 }]}>
                      {item.employee?.name || 'Barber bebas'}
                    </Text>
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 6 }}>
                    {item.product_service ? (
                      <Text style={[TYPE.monoSm, { color: colors.text }]}>
                        {formatRupiah(item.product_service.price)}
                      </Text>
                    ) : <View />}
                    {item.dp_amount && item.dp_amount > 0 ? (
                      <View style={[st.dpBadge, { backgroundColor: item.dp_paid ? colors.successLight : colors.warningLight }]}>
                        <Text style={[st.dpBadgeText, { color: item.dp_paid ? colors.successInk : colors.warningInk }]}>
                          DP {formatRupiah(item.dp_amount)} {item.dp_paid ? '✓' : ''}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', paddingRight: 10, gap: 4 }}>
                  <TouchableOpacity
                    style={[st.waQuickBtn, { backgroundColor: '#25D36618', borderColor: '#25D36640' }]}
                    onPress={() => sendWhatsAppReminder(item)}
                    activeOpacity={0.7}
                  >
                    <MaterialCommunityIcons name="whatsapp" size={18} color="#25D366" />
                  </TouchableOpacity>
                  <MaterialCommunityIcons name="chevron-right" size={20} color={colors.textLight} />
                </View>
              </TouchableOpacity>
            );
          }}
          ListEmptyComponent={<EmptyState icon="calendar-blank-outline" message={`Belum ada booking ${selectedDateStr === todayStr ? 'hari ini' : 'tanggal ini'}`} />}
        />
      )}

      {/* FAB */}
      <TouchableOpacity
        style={[st.fab, { backgroundColor: colors.accent }]}
        onPress={() => activeTab === 'queue' ? setWalkInOpen(true) : openBookingForm()}
        activeOpacity={0.85}
      >
        <MaterialCommunityIcons name="plus" size={24} color="#FFFFFF" />
        <Text style={[TYPE.body, { color: '#FFFFFF', marginLeft: 8 }]}>
          {activeTab === 'queue' ? 'Walk-in' : 'Booking Baru'}
        </Text>
      </TouchableOpacity>

      {/* Walk-in Sheet */}
      <Sheet
        visible={walkInOpen}
        onClose={() => setWalkInOpen(false)}
        title="Antrean Walk-in"
        footer={
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <TouchableOpacity style={{ flex: 1, borderWidth: 1, borderColor: colors.border, borderRadius: 14, paddingVertical: 15, alignItems: 'center' }} onPress={() => setWalkInOpen(false)}>
              <Text style={[TYPE.body, { color: colors.text }]}>Batal</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={{ flex: 1.6, backgroundColor: colors.accent, borderRadius: 14, paddingVertical: 15, alignItems: 'center', opacity: saving ? 0.7 : 1 }}
              onPress={handleAddWalkIn} disabled={saving}
            >
              {saving ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Text style={[TYPE.body, { color: '#FFFFFF' }]}>Tambah</Text>}
            </TouchableOpacity>
          </View>
        }
      >
        <FormField label="NAMA PELANGGAN" value={walkInName} onChangeText={setWalkInName} placeholder="Walk-In" />
        <FormField
          label="FILTER SEGMEN GENDER"
          type="chips"
          value={walkInGenderFilter}
          options={[
            { label: 'Semua', value: 'all' },
            { label: '👨 Pria', value: 'male' },
            { label: '👩 Wanita', value: 'female' },
            { label: '👦 Anak', value: 'kids' },
          ]}
          onSelect={(v) => setWalkInGenderFilter(v as any)}
        />
        {services.length > 0 && (
          <FormField
            label="LAYANAN"
            type="chips"
            value={walkInServiceId}
            options={[
              { label: 'Bebas', value: '' },
              ...services
                .filter((s) => {
                  if (walkInGenderFilter === 'all') return true;
                  const g = s.target_gender || 'unisex';
                  return g === walkInGenderFilter || g === 'unisex';
                })
                .map((s) => ({ label: `${s.name} · ${formatRupiah(s.price)}`, value: s.id })),
            ]}
            onSelect={setWalkInServiceId}
          />
        )}
        {employees.length > 0 && (
          <FormField
            label="PILIH BARBER / STYLIST"
            type="chips"
            value={walkInEmpId}
            options={[
              { label: 'Bebas / Siapa Saja', value: '' },
              ...employees.map((e) => ({ label: `${e.name}${e.tier ? ` (${e.tier})` : ''}`, value: e.id })),
            ]}
            onSelect={setWalkInEmpId}
          />
        )}
      </Sheet>

      {/* Booking Sheet */}
      <Sheet
        visible={bookingOpen}
        onClose={() => setBookingOpen(false)}
        title="Booking Baru"
        footer={
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <TouchableOpacity style={{ flex: 1, borderWidth: 1, borderColor: colors.border, borderRadius: 14, paddingVertical: 15, alignItems: 'center' }} onPress={() => setBookingOpen(false)}>
              <Text style={[TYPE.body, { color: colors.text }]}>Batal</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={{ flex: 1.6, backgroundColor: colors.accent, borderRadius: 14, paddingVertical: 15, alignItems: 'center', opacity: saving ? 0.7 : 1 }}
              onPress={handleAddBooking} disabled={saving}
            >
              {saving ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Text style={[TYPE.body, { color: '#FFFFFF' }]}>Simpan</Text>}
            </TouchableOpacity>
          </View>
        }
      >
        {customers.length > 0 && (
          <FormField
            label="PELANGGAN TERDAFTAR"
            type="chips"
            value={bkCustId}
            options={[{ label: 'Baru', value: '' }, ...customers.map((c) => ({ label: c.name, value: c.id }))]}
            onSelect={(v) => { setBkCustId(v); if (v) { setBkNewCustName(''); setBkNewCustPhone(''); } }}
          />
        )}
        {!bkCustId && (
          <>
            <FormField label="NAMA PELANGGAN BARU" value={bkNewCustName} onChangeText={setBkNewCustName} placeholder="Nama lengkap" />
            <FormField label="NO. HP (OPSIONAL)" value={bkNewCustPhone} onChangeText={setBkNewCustPhone} placeholder="08xxxxxxxxxx" />
          </>
        )}
        <FormField
          label="FILTER SEGMEN GENDER"
          type="chips"
          value={bkGenderFilter}
          options={[
            { label: 'Semua', value: 'all' },
            { label: '👨 Pria', value: 'male' },
            { label: '👩 Wanita', value: 'female' },
            { label: '👦 Anak', value: 'kids' },
          ]}
          onSelect={(v) => setBkGenderFilter(v as any)}
        />
        {services.length > 0 && (
          <FormField
            label="LAYANAN"
            type="chips"
            value={bkServiceId}
            options={[
              { label: 'Bebas', value: '' },
              ...services
                .filter((s) => {
                  if (bkGenderFilter === 'all') return true;
                  const g = s.target_gender || 'unisex';
                  return g === bkGenderFilter || g === 'unisex';
                })
                .map((s) => ({ label: `${s.name} · ${formatRupiah(s.price)}`, value: s.id })),
            ]}
            onSelect={setBkServiceId}
          />
        )}
        {employees.length > 0 && (
          <FormField
            label="BARBER / STYLIST"
            type="chips"
            value={bkEmpId}
            options={[
              { label: 'Bebas', value: '' },
              ...employees.map((e) => ({ label: `${e.name}${e.tier ? ` (${e.tier})` : ''}`, value: e.id })),
            ]}
            onSelect={setBkEmpId}
          />
        )}

        <Text style={[TYPE.overline, { color: colors.textSecondary, marginBottom: 8, fontSize: 12 }]}>WAKTU</Text>
        <View style={{ flexDirection: 'row', gap: 10, marginBottom: 16 }}>
          <View style={{ flex: 1 }}>
            <FormField label="TANGGAL" type="date" value={bkDate} onChangeText={setBkDate} placeholder="2026-01-01" />
          </View>
          <View style={{ flex: 1 }}>
            <FormField label="JAM MULAI" value={bkTime} onChangeText={setBkTime} placeholder="10:00" />
          </View>
        </View>

        {bkServiceId && (
          <View style={[st.infoBox, { backgroundColor: colors.fill, borderColor: colors.borderSubtle }]}>
            <MaterialCommunityIcons name="information-outline" size={16} color={colors.textSecondary} />
            <Text style={[TYPE.label, { color: colors.textSecondary, marginLeft: 8, flex: 1 }]}>
              Durasi: {services.find(s => s.id === bkServiceId)?.duration || 30} menit
            </Text>
          </View>
        )}
      </Sheet>

      {/* Booking Detail Sheet */}
      <Sheet
        visible={detailOpen}
        onClose={() => setDetailOpen(false)}
        title="Detail Booking"
        footer={
          detailBooking?.status === 'pending' ? (
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <TouchableOpacity
                style={{ flex: 1, borderWidth: 1, borderColor: colors.error, borderRadius: 14, paddingVertical: 15, alignItems: 'center' }}
                onPress={() => detailBooking && updateBookingStatus(detailBooking.id, 'cancelled')}
              >
                <Text style={[TYPE.body, { color: colors.error }]}>Batalkan</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={{ flex: 1.6, backgroundColor: colors.accent, borderRadius: 14, paddingVertical: 15, alignItems: 'center' }}
                onPress={() => detailBooking && updateBookingStatus(detailBooking.id, 'confirmed')}
              >
                <Text style={[TYPE.body, { color: '#FFFFFF' }]}>Konfirmasi</Text>
              </TouchableOpacity>
            </View>
          ) : detailBooking?.status === 'confirmed' ? (
            <TouchableOpacity
              style={{ backgroundColor: colors.error, borderRadius: 14, paddingVertical: 15, alignItems: 'center' }}
              onPress={() => detailBooking && updateBookingStatus(detailBooking.id, 'cancelled')}
            >
              <Text style={[TYPE.body, { color: '#FFFFFF' }]}>Batalkan Booking</Text>
            </TouchableOpacity>
          ) : undefined
        }
      >
        {detailBooking && (
          <View>
            <View style={[st.detailRow, { borderBottomColor: colors.divider }]}>
              <Text style={[TYPE.bodyMuted, { color: colors.textSecondary }]}>Pelanggan</Text>
              <Text style={[TYPE.body, { color: colors.text }]}>{detailBooking.customer?.name}</Text>
            </View>
            <View style={[st.detailRow, { borderBottomColor: colors.divider }]}>
              <Text style={[TYPE.bodyMuted, { color: colors.textSecondary }]}>Tanggal</Text>
              <Text style={[TYPE.monoSm, { color: colors.text }]}>{detailBooking.booking_date}</Text>
            </View>
            <View style={[st.detailRow, { borderBottomColor: colors.divider }]}>
              <Text style={[TYPE.bodyMuted, { color: colors.textSecondary }]}>Waktu</Text>
              <Text style={[TYPE.monoSm, { color: colors.text }]}>
                {(detailBooking.start_time || '').substring(0, 5)} – {(detailBooking.end_time || '').substring(0, 5)}
              </Text>
            </View>
            <View style={[st.detailRow, { borderBottomColor: colors.divider }]}>
              <Text style={[TYPE.bodyMuted, { color: colors.textSecondary }]}>Layanan</Text>
              <Text style={[TYPE.body, { color: colors.text }]}>{detailBooking.booking_items?.map(item => item.service_name).join(', ') || detailBooking.product_service?.name || '-'}</Text>
            </View>
            <View style={[st.detailRow, { borderBottomColor: colors.divider }]}>
              <Text style={[TYPE.bodyMuted, { color: colors.textSecondary }]}>Barber</Text>
              <Text style={[TYPE.body, { color: colors.text }]}>{detailBooking.employee?.name || 'Bebas'}</Text>
            </View>
            {(detailBooking.total_price != null || detailBooking.product_service) && (
              <View style={[st.detailRow, { borderBottomColor: colors.divider }]}>
                <Text style={[TYPE.bodyMuted, { color: colors.textSecondary }]}>Harga</Text>
                <Text style={[TYPE.monoSm, { color: colors.accent }]}>{formatRupiah(detailBooking.total_price ?? detailBooking.product_service?.price ?? 0)}</Text>
              </View>
            )}
            {detailBooking.dp_amount && detailBooking.dp_amount > 0 ? (
              <View style={[st.detailRow, { borderBottomColor: colors.divider }]}>
                <Text style={[TYPE.bodyMuted, { color: colors.textSecondary }]}>Uang Muka (DP)</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Text style={[TYPE.monoSm, { color: colors.text }]}>{formatRupiah(detailBooking.dp_amount)}</Text>
                  <View style={[st.dpBadge, { backgroundColor: detailBooking.dp_paid ? colors.successLight : colors.warningLight }]}>
                    <Text style={[st.dpBadgeText, { color: detailBooking.dp_paid ? colors.successInk : colors.warningInk }]}>
                      {detailBooking.dp_paid ? 'Lunas' : 'Belum Bayar'}
                    </Text>
                  </View>
                </View>
              </View>
            ) : null}
            {!detailBooking.dp_paid && Number(detailBooking.dp_amount) > 0
              && ['pending', 'confirmed'].includes(detailBooking.status)
              && ['owner', 'cashier'].includes(user?.role || '') && (
              <TouchableOpacity onPress={() => confirmDeposit(detailBooking)} style={{ paddingVertical: 8 }}>
                <Text style={{ color: colors.accent }}>Tandai DP Sudah Diterima</Text>
              </TouchableOpacity>
            )}
            <View style={[st.detailRow, { borderBottomWidth: 0 }]}>
              <Text style={[TYPE.bodyMuted, { color: colors.textSecondary }]}>Status</Text>
              <View style={[st.badge, { backgroundColor: colors[(STATUS_MAP[detailBooking.status] || STATUS_MAP.pending).bgKey] }]}>
                <Text style={[st.badgeText, { color: colors[(STATUS_MAP[detailBooking.status] || STATUS_MAP.pending).colorKey] }]}>
                  {(STATUS_MAP[detailBooking.status] || STATUS_MAP.pending).label}
                </Text>
              </View>
            </View>

            <TouchableOpacity
              style={[st.waDetailBtn, { backgroundColor: '#25D366' }]}
              activeOpacity={0.85}
              onPress={() => sendWhatsAppReminder(detailBooking)}
            >
              <MaterialCommunityIcons name="whatsapp" size={20} color="#FFFFFF" />
              <Text style={[TYPE.body, { color: '#FFFFFF', marginLeft: 8, fontFamily: FONTS.sansSemiBold }]}>
                Kirim Pengingat WhatsApp
              </Text>
            </TouchableOpacity>
          </View>
        )}
      </Sheet>
    </SafeAreaView>
  );
};

const st = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingTop: 14, paddingBottom: 8 },
  backBtn: { width: 38, height: 38, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  todayBtn: { borderWidth: 1, borderRadius: 10, paddingVertical: 6, paddingHorizontal: 12 },
  calendarStrip: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, paddingHorizontal: 6, borderBottomWidth: 1 },
  weekNav: { padding: 4 },
  calDay: { flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: 14, marginHorizontal: 2 },
  calDayLabel: { fontSize: 11 },
  calDayNum: { fontSize: 16, marginTop: 2 },
  calDot: { width: 5, height: 5, borderRadius: 3, marginTop: 3 },
  tabRow: { flexDirection: 'row', gap: 8, marginTop: 14, marginBottom: 10 },
  tabBtn: { flex: 1, flexDirection: 'row', paddingVertical: 10, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  tabBadge: { marginLeft: 6, paddingHorizontal: 6, paddingVertical: 1, borderRadius: 7, minWidth: 20, alignItems: 'center' },
  tabBadgeText: { fontSize: 11 },
  statsRow: { flexDirection: 'row', gap: 10, paddingHorizontal: 18, marginBottom: 10 },
  card: { borderWidth: 1, borderRadius: 16, padding: 14, marginBottom: 10, flexDirection: 'row', alignItems: 'center' },
  bookingCard: { borderWidth: 1, borderRadius: 16, padding: 0, marginBottom: 10, flexDirection: 'row', alignItems: 'center', overflow: 'hidden' },
  timeStrip: { width: 64, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center', paddingVertical: 14 },
  queueNum: { alignItems: 'center', justifyContent: 'center', borderRightWidth: 1, paddingRight: 14, minWidth: 56 },
  badge: { paddingVertical: 2, paddingHorizontal: 8, borderRadius: 6, alignSelf: 'flex-start', marginTop: 4 },
  badgeText: { fontSize: 12, fontWeight: '600' },
  dpBadge: { paddingVertical: 2, paddingHorizontal: 6, borderRadius: 6 },
  dpBadgeText: { fontSize: 11, fontFamily: FONTS.monoSemiBold },
  waQuickBtn: { width: 32, height: 32, borderRadius: 10, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  waDetailBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderRadius: 14, paddingVertical: 13, marginTop: 14 },
  actions: { flexDirection: 'row', alignItems: 'center' },
  actionBtn: { paddingVertical: 8, paddingHorizontal: 14, borderRadius: 10, flexDirection: 'row', alignItems: 'center' },
  fab: { position: 'absolute', bottom: 28, right: 18, flexDirection: 'row', alignItems: 'center', paddingVertical: 14, paddingHorizontal: 20, borderRadius: 20, elevation: 5 },
  infoBox: { flexDirection: 'row', alignItems: 'center', padding: 12, borderRadius: 12, borderWidth: 1 },
  detailRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 14, borderBottomWidth: 1 },
});
