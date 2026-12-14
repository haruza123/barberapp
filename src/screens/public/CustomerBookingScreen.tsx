import React, { useEffect, useState, useMemo, useRef } from 'react';
import {
  View,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  TextInput as RNTextInput,
  Image,
  Linking,
} from 'react-native';
import { Text, ActivityIndicator } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import QRCode from 'react-native-qrcode-svg';
import { supabase } from '../../config/supabase';
import { useAppTheme } from '../../context/ThemeContext';
import { formatRupiah } from '../../constants/theme';
import { TYPE, FONTS } from '../../constants/typography';
import {
  Outlet,
  ProductService,
  Category,
  Profile,
  Booking,
  TargetGender,
  ServiceVariant,
  ServiceAddon,
  BookingCartItem,
  PromoVoucher,
} from '../../types';
import { EmptyState, Sheet, SkeletonRows } from '../../components';
import {
  catalogMetaService,
  GENDER_SEGMENTS,
  getGenderMeta,
} from '../../services/catalogMetaService';
import { promoDiscount as computePromoDiscount, promoService } from '../../services/promoService';
import { serviceStaffService, staffForServices, ServiceStaffMap } from '../../services/serviceStaffService';
import {
  publicBookingService, PublicBooking, BusySlot, PUBLIC_OUTLET_COLUMNS, PUBLIC_SERVICE_COLUMNS,
  BOOKING_STATUS_LABEL, bookingTitle, isValidPhone, slotIsBusy,
} from '../../services/publicBookingService';

const DAYS_ID = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
const DAYS_FULL_ID = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const MONTHS_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

function fmt(d: Date): string {
  return `${d.getFullYear()}-${(d.getMonth() + 1).toString().padStart(2, '0')}-${d
    .getDate()
    .toString()
    .padStart(2, '0')}`;
}

function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function generateTimeSlots(startHour: number, endHour: number): string[] {
  const slots: string[] = [];
  for (let h = startHour; h < endHour; h++) {
    slots.push(`${h.toString().padStart(2, '0')}:00`);
    slots.push(`${h.toString().padStart(2, '0')}:30`);
  }
  return slots;
}

function getNext14Days(): Date[] {
  const days: Date[] = [];
  const today = new Date();
  for (let i = 0; i < 14; i++) {
    const d = new Date(today);
    d.setDate(today.getDate() + i);
    days.push(d);
  }
  return days;
}

type Step = 'service' | 'barber' | 'datetime' | 'info' | 'confirm' | 'success';
type PortalTab = 'book' | 'status';

interface Props {
  route?: { params?: { outletId?: string } };
  navigation?: any;
  outletId?: string;
}

export const CustomerBookingScreen: React.FC<Props> = ({
  route,
  navigation,
  outletId: propOutletId,
}) => {
  const { colors } = useAppTheme();
  const initialOutletId = propOutletId || route?.params?.outletId || '';

  const [portalTab, setPortalTab] = useState<PortalTab>('book');
  const [activeOutletId, setActiveOutletId] = useState<string>(initialOutletId);
  const [availableOutlets, setAvailableOutlets] = useState<Outlet[]>([]);
  const [step, setStep] = useState<Step>('service');
  const [outlet, setOutlet] = useState<Outlet | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [services, setServices] = useState<ProductService[]>([]);
  const [barbers, setBarbers] = useState<Profile[]>([]);
  const [promos, setPromos] = useState<PromoVoucher[]>([]);
  const [serviceStaff, setServiceStaff] = useState<ServiceStaffMap>({});
  const [existingBookings, setExistingBookings] = useState<Booking[]>([]);
  const [liveQueueCount, setLiveQueueCount] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [loadAttempt, setLoadAttempt] = useState(0);
  const submission = useRef(false);
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Level 1 (Gender) & Level 2 (Category) selection in Customer Catalog
  const [activeGenderTab, setActiveGenderTab] = useState<TargetGender | 'all'>('male');
  const [activeCategoryId, setActiveCategoryId] = useState<string>('all');

  // Variant & Add-on Picker Modal state
  const [configService, setConfigService] = useState<ProductService | null>(null);
  const [pickedVariant, setPickedVariant] = useState<ServiceVariant | null>(null);
  const [pickedAddons, setPickedAddons] = useState<ServiceAddon[]>([]);
  const [itemNoteInput, setItemNoteInput] = useState('');

  // Multi-service Cart & Booking Selections
  const [selectedCart, setSelectedCart] = useState<BookingCartItem[]>([]);
  const [selectedBarber, setSelectedBarber] = useState<Profile | null>(null);
  const [selectedDate, setSelectedDate] = useState<Date>(new Date());
  const [selectedTime, setSelectedTime] = useState<string>('');
  const [custName, setCustName] = useState('');
  const [custPhone, setCustPhone] = useState('');
  const [custNotes, setCustNotes] = useState('');
  const [appliedPromo, setAppliedPromo] = useState<PromoVoucher | null>(null);
  const [promoInput, setPromoInput] = useState('');
  const [createdBookingId, setCreatedBookingId] = useState<string>('');

  // Tab Cek Status & Antrean
  const [searchPhoneOrName, setSearchPhoneOrName] = useState('');
  const [myBookings, setMyBookings] = useState<PublicBooking[]>([]);
  const [searchingStatus, setSearchingStatus] = useState(false);
  const [statusSearched, setStatusSearched] = useState(false);
  const [statusError, setStatusError] = useState('');
  // Booking yang sedang dikonfirmasi batal / dijadwal ulang oleh pelanggan.
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);
  const [rescheduleId, setRescheduleId] = useState<string | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState<Date>(new Date());
  const [rescheduleTime, setRescheduleTime] = useState('');
  const [rescheduleBusy, setRescheduleBusy] = useState<BusySlot[]>([]);
  const [changingBooking, setChangingBooking] = useState(false);

  const dates = useMemo(() => getNext14Days(), []);
  const selectedDateStr = fmt(selectedDate);
  const today = new Date();

  const shiftStart = outlet?.shift_start_time
    ? parseInt(outlet.shift_start_time.split(':')[0], 10)
    : 9;
  const shiftEnd = outlet?.shift_end_time
    ? parseInt(outlet.shift_end_time.split(':')[0], 10)
    : 21;
  const timeSlots = useMemo(() => generateTimeSlots(shiftStart, shiftEnd), [shiftStart, shiftEnd]);

  useEffect(() => {
    if (initialOutletId) {
      setActiveOutletId(initialOutletId);
      return;
    }
    if (activeOutletId) return;

    let active = true;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    setLoading(true);
    setLoadError('');

    const fetchOutlets = async () => {
      try {
        const { data, error } = await supabase
          .from('outlets')
          .select(PUBLIC_OUTLET_COLUMNS)
          .order('created_at', { ascending: true })
          .abortSignal(controller.signal);
        if (!active) return;
        if (error) throw error;
        const list = (data || []) as unknown as Outlet[];
        setAvailableOutlets(list);
        if (!list.length) {
          setLoadError('Belum ada outlet yang tersedia untuk booking.');
          setLoading(false);
          return;
        }
        setActiveOutletId(current => list.some(outlet => outlet.id === current) ? current : list[0].id);
      } catch {
        if (active) {
          setLoadError('Daftar outlet gagal dimuat. Periksa koneksi lalu coba lagi.');
          setLoading(false);
        }
      } finally {
        clearTimeout(timeout);
      }
    };

    void fetchOutlets();
    return () => {
      active = false;
      clearTimeout(timeout);
      controller.abort();
    };
  }, [initialOutletId, loadAttempt]);

  useEffect(() => {
    if (!activeOutletId) return;

    let active = true;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    setLoading(true);
    setLoadError('');

    const load = async () => {
      try {
        const [olRes, catRes, svcRes, promoList, qRes, barberRes] = await Promise.all([
          supabase.from('outlets').select(PUBLIC_OUTLET_COLUMNS).eq('id', activeOutletId).abortSignal(controller.signal).single(),
          supabase.from('categories').select('*').eq('outlet_id', activeOutletId).abortSignal(controller.signal),
          supabase.from('products_services').select(PUBLIC_SERVICE_COLUMNS).eq('outlet_id', activeOutletId)
            .eq('type', 'service').order('name').abortSignal(controller.signal),
          promoService.listPublic(activeOutletId),
          publicBookingService.queue(activeOutletId),
          supabase.from('barbers_public').select('*').eq('outlet_id', activeOutletId).abortSignal(controller.signal),
        ]);
        if (controller.signal.aborted || olRes.error || catRes.error || svcRes.error) {
          throw new Error('Gagal memuat katalog outlet.');
        }

        let rawBarbers = (barberRes.data || []) as Profile[];
        if (barberRes.error) {
          const { data } = await supabase.from('profiles').select('id, name, outlet_id, role')
            .eq('outlet_id', activeOutletId).eq('role', 'employee').abortSignal(controller.signal);
          rawBarbers = (data || []) as Profile[];
        }

        const rawServices = (svcRes.data || []) as unknown as ProductService[];
        const enrichedCategories = await catalogMetaService.enrichCategories(
          activeOutletId, (catRes.data || []) as Category[], rawServices,
        );
        const [enrichedServices, enrichedBarbers] = await Promise.all([
          catalogMetaService.enrichServices(activeOutletId, rawServices, enrichedCategories),
          catalogMetaService.enrichBarbers(activeOutletId, rawBarbers),
        ]);
        if (!active) return;
        setOutlet(olRes.data as unknown as Outlet);
        setLiveQueueCount(qRes ? qRes.serving.length + qRes.waiting.length : 0);
        setPromos(promoList);
        serviceStaffService.loadPublic(activeOutletId).then((map) => { if (active) setServiceStaff(map); }).catch(() => {});
        setCategories(enrichedCategories);
        setServices(enrichedServices);
        setBarbers(enrichedBarbers);
      } catch {
        if (active) setLoadError('Data outlet gagal dimuat. Periksa koneksi lalu coba lagi.');
      } finally {
        clearTimeout(timeout);
        if (active) setLoading(false);
      }
    };

    void load();
    return () => {
      active = false;
      clearTimeout(timeout);
      controller.abort();
    };
  }, [activeOutletId, loadAttempt]);

  useEffect(() => {
    if (!activeOutletId || !selectedDateStr) return;
    let active = true;
    setExistingBookings([]);
    publicBookingService.busySlots(activeOutletId, selectedDateStr).then((data) => {
      if (active) setExistingBookings(data as unknown as Booking[]);
    });
    return () => { active = false; };
  }, [activeOutletId, selectedDateStr]);

  // Categories filtered by Level 1 Gender Tab
  const categoriesForGender = useMemo(() => {
    return categories.filter((c) => {
      if (c.type !== 'service') return false;
      if (activeGenderTab === 'all') return true;
      return c.target_gender === activeGenderTab || c.target_gender === 'unisex';
    });
  }, [categories, activeGenderTab]);

  // Services filtered by Level 1 Gender Tab & Level 2 Category
  const filteredServices = useMemo(() => {
    return services.filter((s) => {
      if (activeGenderTab !== 'all' && s.target_gender !== activeGenderTab) {
        return false;
      }
      if (activeCategoryId !== 'all' && s.category_id !== activeCategoryId) {
        return false;
      }
      return true;
    });
  }, [services, activeGenderTab, activeCategoryId]);

  // Group filteredServices by category for structured accordion/section display
  const groupedServicesByCategory = useMemo(() => {
    const groups: { category: Category; items: ProductService[] }[] = [];
    const catMap = new Map(categories.map((c) => [c.id, c]));
    const byCatId = new Map<string, ProductService[]>();

    filteredServices.forEach((svc) => {
      const key = svc.category_id || 'uncategorized';
      if (!byCatId.has(key)) byCatId.set(key, []);
      byCatId.get(key)!.push(svc);
    });

    byCatId.forEach((list, key) => {
      const cat =
        catMap.get(key) || {
          id: key,
          outlet_id: activeOutletId,
          name: 'Layanan Umum',
          type: 'service',
          target_gender: activeGenderTab === 'all' ? 'unisex' : activeGenderTab,
          icon_name: 'content-cut',
          created_at: '',
        };
      groups.push({ category: cat, items: list });
    });

    return groups;
  }, [filteredServices, categories, activeOutletId, activeGenderTab]);

  // Totals from Multi-Service Cart
  const cartSubtotal = useMemo(
    () => selectedCart.reduce((sum, item) => sum + item.unit_price, 0),
    [selectedCart]
  );
  const cartTotalDuration = useMemo(
    () => selectedCart.reduce((sum, item) => sum + (item.duration || 30), 0),
    [selectedCart]
  );
  // Rumus yang sama dengan server; server memotong klaim yang melebihi aturan promo.
  const promoDiscount = useMemo(() => computePromoDiscount(appliedPromo, cartSubtotal), [appliedPromo, cartSubtotal]);

  const finalTotalPrice = Math.max(0, cartSubtotal - promoDiscount);

  // Filter Barbers matching the selected services' gender
  const recommendedBarbers = useMemo(() => {
    const hasFemaleService = selectedCart.some((i) => i.target_gender === 'female');
    const hasMaleService = selectedCart.some((i) => i.target_gender === 'male');
    // Hanya barber yang ditugaskan untuk semua layanan yang dipilih.
    const assigned = staffForServices(serviceStaff, selectedCart.map((i) => i.service_id), barbers);
    return assigned.filter((b) => {
      if (hasFemaleService && !hasMaleService) {
        return b.serves_gender === 'female' || b.serves_gender === 'all' || !b.serves_gender;
      }
      if (hasMaleService && !hasFemaleService) {
        return b.serves_gender === 'male' || b.serves_gender === 'all' || !b.serves_gender;
      }
      return true;
    });
  }, [barbers, selectedCart, serviceStaff]);

  // Barber yang sudah dipilih dilepas bila layanan yang ditambahkan bukan tugasnya.
  useEffect(() => {
    if (selectedBarber && !recommendedBarbers.some((b) => b.id === selectedBarber.id)) {
      setSelectedBarber(null);
    }
  }, [recommendedBarbers, selectedBarber]);

  const openServiceConfigurator = (svc: ProductService) => {
    setConfigService(svc);
    setPickedVariant(svc.variants && svc.variants.length > 0 ? svc.variants[0] : null);
    setPickedAddons([]);
    setItemNoteInput('');
  };

  const confirmAddServiceToCart = () => {
    if (!configService) return;
    const catName =
      categories.find((c) => c.id === configService.category_id)?.name || 'Layanan';
    const basePrice = pickedVariant ? pickedVariant.price : configService.price;
    const baseDur = pickedVariant ? pickedVariant.duration : configService.duration || 30;
    const addonsPrice = pickedAddons.reduce((s, a) => s + a.price, 0);
    const addonsDur = pickedAddons.reduce((s, a) => s + (a.duration || 0), 0);

    const newItem: BookingCartItem = {
      service_id: configService.id,
      service_name: configService.name,
      category_name: catName,
      target_gender: configService.target_gender || 'unisex',
      variant_id: pickedVariant?.id || null,
      variant_name: pickedVariant?.name || null,
      addons: pickedAddons,
      unit_price: basePrice + addonsPrice,
      duration: baseDur + addonsDur,
      notes: itemNoteInput.trim() || undefined,
    };

    setSelectedCart([...selectedCart, newItem]);
    setConfigService(null);
  };

  const removeCartIndex = (idx: number) => {
    setSelectedCart(selectedCart.filter((_, i) => i !== idx));
  };

  const isSlotBooked = (slot: string): boolean => {
    const now = new Date();
    if (isSameDay(selectedDate, today)) {
      const [h, m] = slot.split(':').map(Number);
      if (h < now.getHours() || (h === now.getHours() && m <= now.getMinutes())) {
        return true;
      }
    }
    // Cek hari libur rutin kapster
    if (selectedBarber && selectedBarber.off_days && selectedBarber.off_days.length > 0) {
      const dayName = DAYS_FULL_ID[selectedDate.getDay()];
      if (selectedBarber.off_days.includes(dayName)) return true;
    }

    const slotStart = `${slot}:00`;
    const slotEnd = addMinutes(slot, cartTotalDuration || 30);
    if (slotEnd <= slotStart || slotEnd > `${String(shiftEnd).padStart(2, '0')}:00:00`) return true;
    return existingBookings.some((b) => {
      if (selectedBarber && b.employee_id && b.employee_id !== selectedBarber.id) return false;
      return b.start_time < slotEnd && b.end_time > slotStart;
    });
  };

  const addMinutes = (time: string, mins: number): string => {
    const [h, m] = time.split(':').map(Number);
    const total = h * 60 + m + mins;
    const nh = Math.floor(total / 60);
    const nm = total % 60;
    return `${nh.toString().padStart(2, '0')}:${nm.toString().padStart(2, '0')}:00`;
  };

  const handleApplyPromoCode = (codeStr?: string) => {
    const target = (codeStr || promoInput).trim().toUpperCase();
    if (!target) return;
    const found = promos.find((p) => p.code.toUpperCase() === target && p.is_active);
    if (!found) {
      Alert.alert('Kode Tidak Ditemukan', 'Kode voucher tidak valid atau sudah berakhir.');
      return;
    }
    if (cartSubtotal < found.min_order) {
      Alert.alert(
        'Belum Memenuhi Minimum',
        `Voucher ${found.code} membutuhkan minimal transaksi ${formatRupiah(found.min_order)}.`
      );
      return;
    }
    setAppliedPromo(found);
    setPromoInput(found.code);
  };

  const handleSubmit = async () => {
    if (submission.current || !selectedCart.length || !selectedTime || !activeOutletId) return;
    setSubmitError('');
    if (!custName.trim() || custPhone.replace(/\D/g, '').length < 9) {
      setSubmitError('Masukkan nama dan nomor WhatsApp yang valid.');
      return;
    }
    if (selectedCart.some(item => !services.some(service => service.id === item.service_id))) {
      setSubmitError('Layanan sudah tidak tersedia. Silakan pilih ulang.');
      return;
    }
    if (isSlotBooked(selectedTime)) {
      setSubmitError('Jadwal sudah terisi. Silakan pilih waktu lain.');
      return;
    }

    submission.current = true;
    setSubmitting(true);
    try {
      const { data, error } = await supabase.rpc('submit_public_booking_v2', {
        p_outlet_id: activeOutletId,
        p_customer_name: custName.trim(),
        p_customer_phone: custPhone.trim(),
        p_employee_id: selectedBarber?.id || null,
        p_booking_date: selectedDateStr,
        p_start_time: `${selectedTime}:00`,
        p_end_time: addMinutes(selectedTime, cartTotalDuration || 30),
        p_booking_items: selectedCart,
        p_customer_notes: custNotes.trim() || null,
        p_total_price: finalTotalPrice,
        p_total_duration: cartTotalDuration || 30,
        p_promo_code: promoDiscount > 0 ? appliedPromo?.code : null,
        p_discount_amount: promoDiscount,
      });

      if (error) throw new Error(error.message);
      if (!data) throw new Error('Server tidak mengembalikan nomor booking.');
      setCreatedBookingId(data);
      setStep('success');
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : 'Gagal membuat booking. Silakan coba lagi.');
    } finally {
      submission.current = false;
      setSubmitting(false);
    }
  };

  const rescheduleDateStr = fmt(rescheduleDate);
  useEffect(() => {
    if (!rescheduleId || !activeOutletId) return;
    let active = true;
    setRescheduleBusy([]);
    publicBookingService.busySlots(activeOutletId, rescheduleDateStr).then((data) => {
      if (active) setRescheduleBusy(data);
    });
    return () => { active = false; };
  }, [rescheduleId, activeOutletId, rescheduleDateStr]);

  const handleCheckMyStatus = async () => {
    if (!activeOutletId) return;
    if (!isValidPhone(searchPhoneOrName)) {
      setStatusError('Masukkan nomor HP lengkap yang dipakai saat booking.');
      return;
    }
    setSearchingStatus(true);
    setStatusError('');
    setConfirmCancelId(null);
    setRescheduleId(null);
    try {
      setMyBookings(await publicBookingService.find(activeOutletId, searchPhoneOrName));
    } catch (error) {
      setMyBookings([]);
      setStatusError(error instanceof Error ? error.message : 'Gagal memuat booking.');
    } finally {
      setStatusSearched(true);
      setSearchingStatus(false);
    }
  };

  const handleCancelMyBooking = async (bookingId: string) => {
    if (changingBooking) return;
    setChangingBooking(true);
    setStatusError('');
    try {
      await publicBookingService.cancel(bookingId, searchPhoneOrName);
      setConfirmCancelId(null);
      await handleCheckMyStatus();
    } catch (error) {
      setStatusError(error instanceof Error ? error.message : 'Gagal membatalkan booking.');
    } finally {
      setChangingBooking(false);
    }
  };

  const openReschedule = (booking: PublicBooking) => {
    setConfirmCancelId(null);
    setStatusError('');
    setRescheduleId(booking.id);
    setRescheduleTime('');
    setRescheduleDate(new Date());
  };

  const handleRescheduleMyBooking = async (bookingId: string) => {
    if (changingBooking || !rescheduleTime) return;
    setChangingBooking(true);
    setStatusError('');
    try {
      await publicBookingService.reschedule(bookingId, searchPhoneOrName, fmt(rescheduleDate), rescheduleTime);
      setRescheduleId(null);
      await handleCheckMyStatus();
    } catch (error) {
      setStatusError(error instanceof Error ? error.message : 'Gagal mengubah jadwal.');
    } finally {
      setChangingBooking(false);
    }
  };

  const resetBooking = () => {
    setSubmitError('');
    setSelectedCart([]);
    setSelectedBarber(null);
    setSelectedDate(new Date());
    setSelectedTime('');
    setCustName('');
    setCustPhone('');
    setCustNotes('');
    setAppliedPromo(null);
    setPromoInput('');
    setStep('service');
  };

  const stepIndex = ['service', 'barber', 'datetime', 'info', 'confirm'].indexOf(step);

  if (loadError) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: colors.background, justifyContent: 'center' }]}>
        <EmptyState
          icon="calendar-alert-outline"
          title="Booking belum bisa dibuka"
          message={loadError}
          actionLabel="Coba lagi"
          onAction={() => setLoadAttempt(attempt => attempt + 1)}
        />
        {navigation?.canGoBack?.() && (
          <TouchableOpacity onPress={() => navigation.goBack()} style={{ alignSelf: 'center' }}>
            <Text style={{ color: colors.accent }}>Kembali</Text>
          </TouchableOpacity>
        )}
      </SafeAreaView>
    );
  }

  if (loading) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
        <View style={{ padding: 20 }}>
          <SkeletonRows rows={5} />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Header Outlet & Navigasi Portal */}
      <View style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.borderSubtle }]}>
        <View style={styles.headerTop}>
          {navigation?.canGoBack?.() ? (
            <TouchableOpacity onPress={() => navigation.goBack()} style={{ marginRight: 10 }}>
              <MaterialCommunityIcons name="arrow-left" size={22} color={colors.text} />
            </TouchableOpacity>
          ) : null}

          <View style={[styles.logoBox, { backgroundColor: colors.text }]}>
            <MaterialCommunityIcons name="content-cut" size={20} color={colors.accent} />
          </View>

          <View style={{ flex: 1, marginLeft: 10 }}>
            <Text style={[TYPE.cardTitle, { color: colors.text, fontSize: 16 }]}>
              {outlet?.name || 'BarberEase Grooming & Salon'}
            </Text>
            <Text style={[TYPE.bodyMuted, { color: colors.textSecondary, fontSize: 11 }]} numberOfLines={1}>
              📍 {outlet?.address || 'Cabang Utama'} • 🕒 {outlet?.shift_start_time?.slice(0, 5) || '09:00'} -{' '}
              {outlet?.shift_end_time?.slice(0, 5) || '21:00'}
            </Text>
          </View>

          {/* Live Queue Pill */}
          <View style={[styles.liveQueueBadge, { backgroundColor: colors.successLight }]}>
            <View style={[styles.liveDot, { backgroundColor: colors.successInk }]} />
            <Text style={{ fontSize: 11, fontFamily: FONTS.sansBold, color: colors.successInk }}>
              Antrean Live: {liveQueueCount}
            </Text>
          </View>
        </View>

        {/* Outlet Switcher (if multiple branches) */}
        {availableOutlets.length > 1 && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 8, marginTop: 10 }}
          >
            {availableOutlets.map((ol) => {
              const isSelected = ol.id === activeOutletId;
              return (
                <TouchableOpacity
                  key={ol.id}
                  onPress={() => {
                    setActiveOutletId(ol.id);
                    resetBooking();
                  }}
                  style={{
                    paddingHorizontal: 12,
                    paddingVertical: 5,
                    borderRadius: 14,
                    backgroundColor: isSelected ? colors.accent : colors.fill,
                  }}
                >
                  <Text
                    style={{
                      fontSize: 11,
                      fontFamily: FONTS.sansSemiBold,
                      color: isSelected ? '#FFFFFF' : colors.textSecondary,
                    }}
                  >
                    📍 {ol.name}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        )}

        {/* Mode Switcher: Booking Baru vs Cek Status & Antrean */}
        <View style={[styles.portalTabs, { backgroundColor: colors.fill }]}>
          <TouchableOpacity
            onPress={() => setPortalTab('book')}
            style={[
              styles.portalTabBtn,
              portalTab === 'book' && { backgroundColor: colors.surface },
            ]}
          >
            <MaterialCommunityIcons
              name="calendar-plus"
              size={16}
              color={portalTab === 'book' ? colors.accent : colors.textSecondary}
            />
            <Text
              style={{
                fontSize: 12,
                fontFamily: FONTS.sansBold,
                color: portalTab === 'book' ? colors.text : colors.textSecondary,
              }}
            >
              Booking Layanan
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => setPortalTab('status')}
            style={[
              styles.portalTabBtn,
              portalTab === 'status' && { backgroundColor: colors.surface },
            ]}
          >
            <MaterialCommunityIcons
              name="ticket-confirmation-outline"
              size={16}
              color={portalTab === 'status' ? colors.accent : colors.textSecondary}
            />
            <Text
              style={{
                fontSize: 12,
                fontFamily: FONTS.sansBold,
                color: portalTab === 'status' ? colors.text : colors.textSecondary,
              }}
            >
              Cek Booking & Antrean
            </Text>
          </TouchableOpacity>
        </View>

        {/* Progress Step Indicator */}
        {portalTab === 'book' && step !== 'success' && (
          <View style={styles.progressRow}>
            {['1. Layanan', '2. Kapster', '3. Jadwal', '4. Data Diri', '5. Review'].map((label, i) => (
              <View key={label} style={styles.progressItem}>
                <View
                  style={[
                    styles.progressBar,
                    { backgroundColor: i <= stepIndex ? colors.accent : colors.borderSubtle },
                  ]}
                />
                <Text
                  style={{
                    fontSize: 10,
                    marginTop: 4,
                    fontFamily: i === stepIndex ? FONTS.sansBold : FONTS.sansMedium,
                    color: i <= stepIndex ? colors.accent : colors.textLight,
                  }}
                >
                  {label}
                </Text>
              </View>
            ))}
          </View>
        )}
      </View>

      {/* TAB 2: CEK STATUS BOOKING & ANTREAN SAYA */}
      {portalTab === 'status' ? (
        <ScrollView contentContainerStyle={styles.scrollContent}>
          <View style={[styles.statusCard, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
            <Text style={[TYPE.title, { color: colors.text, marginBottom: 4 }]}>
              Pantau Antrean & Riwayat Booking
            </Text>
            <Text style={[TYPE.bodyMuted, { color: colors.textSecondary, marginBottom: 14 }]}>
              Masukkan nomor WhatsApp yang Anda pakai saat memesan. Dari sini booking bisa dibatalkan atau dijadwal ulang.
            </Text>

            <View style={{ flexDirection: 'row', gap: 8 }}>
              <RNTextInput
                value={searchPhoneOrName}
                onChangeText={setSearchPhoneOrName}
                placeholder="Nomor WhatsApp, mis. 0812..."
                keyboardType="phone-pad"
                onSubmitEditing={handleCheckMyStatus}
                placeholderTextColor={colors.textLight}
                style={[
                  styles.input,
                  { flex: 1, backgroundColor: colors.fill, color: colors.text, borderColor: colors.borderSubtle },
                ]}
              />
              <TouchableOpacity
                onPress={handleCheckMyStatus}
                style={[styles.searchStatusBtn, { backgroundColor: colors.accent }]}
              >
                {searchingStatus ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={{ color: '#FFFFFF', fontFamily: FONTS.sansBold, fontSize: 13 }}>Cek</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>

          {!!statusError && (
            <Text style={{ color: colors.error, fontSize: 13, marginBottom: 10 }}>{statusError}</Text>
          )}

          {myBookings.length === 0 ? (
            <EmptyState
              icon="calendar-search"
              message={statusSearched && !statusError
                ? 'Tidak ada booking untuk nomor ini di outlet ini.'
                : 'Ketik nomor HP Anda lalu tekan Cek untuk melihat booking.'}
            />
          ) : (
            myBookings.map((bk) => {
              const good = bk.status === 'confirmed' || bk.status === 'done';
              const cancelled = bk.status === 'cancelled';
              const duration = bk.total_duration || 30;
              return (
                <View
                  key={bk.id}
                  style={[
                    styles.card,
                    { backgroundColor: colors.surface, borderColor: colors.borderSubtle, flexDirection: 'column', alignItems: 'stretch' },
                  ]}
                >
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <Text style={[TYPE.cardTitle, { color: colors.text, flex: 1 }]} numberOfLines={2}>
                      {bookingTitle(bk)}
                    </Text>
                    <View
                      style={{
                        backgroundColor: cancelled ? colors.fill : good ? colors.successLight : colors.warningLight,
                        paddingHorizontal: 8,
                        paddingVertical: 3,
                        borderRadius: 8,
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 11,
                          fontFamily: FONTS.sansBold,
                          color: cancelled ? colors.textSecondary : good ? colors.successInk : colors.warningInk,
                        }}
                      >
                        {BOOKING_STATUS_LABEL[bk.status] || bk.status}
                      </Text>
                    </View>
                  </View>
                  <Text style={{ fontSize: 12, color: colors.textSecondary, marginTop: 4 }}>
                    {bk.booking_date} · {bk.start_time?.slice(0, 5)} - {bk.end_time?.slice(0, 5)} · Barber:{' '}
                    {bk.employee_name || 'siapa saja'}
                  </Text>

                  {bk.can_change && confirmCancelId !== bk.id && rescheduleId !== bk.id && (
                    <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
                      <TouchableOpacity
                        onPress={() => openReschedule(bk)}
                        style={[styles.statusAction, { borderColor: colors.borderSubtle }]}
                      >
                        <Text style={{ color: colors.text, fontFamily: FONTS.sansBold, fontSize: 13 }}>Jadwal ulang</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => { setRescheduleId(null); setConfirmCancelId(bk.id); }}
                        style={[styles.statusAction, { borderColor: colors.borderSubtle }]}
                      >
                        <Text style={{ color: colors.error, fontFamily: FONTS.sansBold, fontSize: 13 }}>Batalkan</Text>
                      </TouchableOpacity>
                    </View>
                  )}

                  {confirmCancelId === bk.id && (
                    <View style={{ marginTop: 12 }}>
                      <Text style={{ color: colors.text, fontSize: 13, marginBottom: 8 }}>
                        Batalkan booking ini? Jadwalnya akan dibuka untuk pelanggan lain.
                      </Text>
                      <View style={{ flexDirection: 'row', gap: 8 }}>
                        <TouchableOpacity
                          onPress={() => setConfirmCancelId(null)}
                          disabled={changingBooking}
                          style={[styles.statusAction, { borderColor: colors.borderSubtle }]}
                        >
                          <Text style={{ color: colors.text, fontFamily: FONTS.sansBold, fontSize: 13 }}>Tidak jadi</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => handleCancelMyBooking(bk.id)}
                          disabled={changingBooking}
                          style={[styles.statusAction, { borderColor: colors.error, backgroundColor: colors.error }]}
                        >
                          {changingBooking ? (
                            <ActivityIndicator size="small" color="#FFFFFF" />
                          ) : (
                            <Text style={{ color: '#FFFFFF', fontFamily: FONTS.sansBold, fontSize: 13 }}>Ya, batalkan</Text>
                          )}
                        </TouchableOpacity>
                      </View>
                    </View>
                  )}

                  {rescheduleId === bk.id && (
                    <View style={{ marginTop: 12 }}>
                      <Text style={{ color: colors.textSecondary, fontSize: 12, marginBottom: 6 }}>Tanggal baru</Text>
                      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                        {dates.map((d) => {
                          const active = isSameDay(d, rescheduleDate);
                          return (
                            <TouchableOpacity
                              key={fmt(d)}
                              onPress={() => { setRescheduleDate(d); setRescheduleTime(''); }}
                              style={[
                                styles.statusChip,
                                { borderColor: active ? colors.accent : colors.borderSubtle, backgroundColor: active ? colors.accentLight : colors.surface },
                              ]}
                            >
                              <Text style={{ fontSize: 12, color: active ? colors.accent : colors.text, fontFamily: FONTS.sansBold }}>
                                {DAYS_ID[d.getDay()]} {d.getDate()}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </ScrollView>
                      <Text style={{ color: colors.textSecondary, fontSize: 12, marginTop: 10, marginBottom: 6 }}>Jam baru</Text>
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                        {timeSlots.map((slot) => {
                          const [sh, sm] = slot.split(':').map(Number);
                          const now = new Date();
                          const past = isSameDay(rescheduleDate, now) && sh * 60 + sm <= now.getHours() * 60 + now.getMinutes();
                          const overEnd = sh * 60 + sm + duration > shiftEnd * 60;
                          const taken = past || overEnd || slotIsBusy(
                            slot, duration,
                            // Jadwal lamanya sendiri tidak dihitung bentrok.
                            rescheduleBusy.filter((b) => !(bk.booking_date === rescheduleDateStr && b.start_time === bk.start_time && b.employee_id === bk.employee_id)),
                            bk.employee_id,
                          );
                          const active = rescheduleTime === slot;
                          return (
                            <TouchableOpacity
                              key={slot}
                              disabled={taken}
                              onPress={() => setRescheduleTime(slot)}
                              style={[
                                styles.statusChip,
                                {
                                  borderColor: active ? colors.accent : colors.borderSubtle,
                                  backgroundColor: active ? colors.accentLight : colors.surface,
                                  opacity: taken ? 0.35 : 1,
                                },
                              ]}
                            >
                              <Text style={{ fontSize: 12, color: active ? colors.accent : colors.text }}>{slot}</Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                      <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
                        <TouchableOpacity
                          onPress={() => setRescheduleId(null)}
                          disabled={changingBooking}
                          style={[styles.statusAction, { borderColor: colors.borderSubtle }]}
                        >
                          <Text style={{ color: colors.text, fontFamily: FONTS.sansBold, fontSize: 13 }}>Tutup</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => handleRescheduleMyBooking(bk.id)}
                          disabled={changingBooking || !rescheduleTime}
                          style={[
                            styles.statusAction,
                            { borderColor: colors.accent, backgroundColor: colors.accent, opacity: rescheduleTime ? 1 : 0.5 },
                          ]}
                        >
                          {changingBooking ? (
                            <ActivityIndicator size="small" color="#FFFFFF" />
                          ) : (
                            <Text style={{ color: '#FFFFFF', fontFamily: FONTS.sansBold, fontSize: 13 }}>Simpan jadwal</Text>
                          )}
                        </TouchableOpacity>
                      </View>
                    </View>
                  )}

                  {!bk.can_change && (bk.status === 'pending' || bk.status === 'confirmed') && (
                    <Text style={{ fontSize: 12, color: colors.textSecondary, marginTop: 8 }}>
                      Sudah terlalu dekat dengan jadwal untuk diubah sendiri. Hubungi outlet.
                    </Text>
                  )}
                </View>
              );
            })
          )}
        </ScrollView>
      ) : (
        /* TAB 1: ALUR BOOKING BERTINGKAT */
        <ScrollView contentContainerStyle={[styles.scrollContent, { paddingBottom: selectedCart.length > 0 ? 120 : 40 }]}>
          {/* STEP 1: PILIH LAYANAN (GENDER -> KATEGORI -> LAYANAN -> VARIAN/ADDON) */}
          {step === 'service' && (
            <>
              <Text style={[TYPE.title, { color: colors.text, marginBottom: 2 }]}>
                Pilih Segmen & Layanan
              </Text>
              <Text style={[TYPE.bodyMuted, { color: colors.textSecondary, marginBottom: 14 }]}>
                Pilih kategori Pria (Gentlemen), Wanita (Ladies), atau Anak. Anda dapat memilih lebih dari 1 layanan.
              </Text>

              {/* LEVEL 1: TAB SEGMEN GENDER (PRIA / WANITA / ANAK / SEMUA) */}
              <View style={{ flexDirection: 'row', gap: 8, marginBottom: 14 }}>
                {[
                  { value: 'male', label: 'Pria', sub: 'Gentlemen', icon: 'face-man', color: '#2563EB', bg: '#DBEAFE' },
                  { value: 'female', label: 'Wanita', sub: 'Ladies', icon: 'face-woman', color: '#DB2777', bg: '#FCE7F3' },
                  { value: 'kids', label: 'Anak', sub: 'Kids', icon: 'human-child', color: '#D97706', bg: '#FEF3C7' },
                  { value: 'all', label: 'Semua', sub: 'Katalog', icon: 'apps', color: colors.accent, bg: colors.accentLight },
                ].map((tab) => {
                  const active = activeGenderTab === tab.value;
                  return (
                    <TouchableOpacity
                      key={tab.value}
                      onPress={() => {
                        setActiveGenderTab(tab.value as any);
                        setActiveCategoryId('all');
                      }}
                      style={[
                        styles.genderHeroTab,
                        {
                          backgroundColor: active ? tab.bg : colors.surface,
                          borderColor: active ? tab.color : colors.borderSubtle,
                        },
                      ]}
                    >
                      <MaterialCommunityIcons
                        name={tab.icon as any}
                        size={22}
                        color={active ? tab.color : colors.textSecondary}
                      />
                      <Text
                        style={{
                          fontSize: 13,
                          fontFamily: FONTS.sansBold,
                          color: active ? tab.color : colors.text,
                          marginTop: 4,
                        }}
                      >
                        {tab.label}
                      </Text>
                      <Text style={{ fontSize: 10, color: colors.textSecondary }}>{tab.sub}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* LEVEL 2: CHIP KATEGORI DI DALAM GENDER TERPILIH */}
              <View style={{ marginBottom: 14 }}>
                <Text style={[TYPE.overline, { color: colors.textSecondary, fontSize: 11, marginBottom: 8 }]}>
                  KATEGORI LAYANAN ({categoriesForGender.length} KATEGORI)
                </Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                  <TouchableOpacity
                    onPress={() => setActiveCategoryId('all')}
                    style={[
                      styles.catFilterChip,
                      {
                        backgroundColor: activeCategoryId === 'all' ? colors.text : colors.surface,
                        borderColor: activeCategoryId === 'all' ? colors.text : colors.borderSubtle,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        fontSize: 12,
                        fontFamily: FONTS.sansBold,
                        color: activeCategoryId === 'all' ? colors.surface : colors.text,
                      }}
                    >
                      Semua Kategori
                    </Text>
                  </TouchableOpacity>

                  {categoriesForGender.map((cat) => {
                    const isCatSelected = activeCategoryId === cat.id;
                    const gMeta = getGenderMeta(cat.target_gender);
                    return (
                      <TouchableOpacity
                        key={cat.id}
                        onPress={() => setActiveCategoryId(cat.id)}
                        style={[
                          styles.catFilterChip,
                          {
                            backgroundColor: isCatSelected ? gMeta.color : colors.surface,
                            borderColor: isCatSelected ? gMeta.color : colors.borderSubtle,
                          },
                        ]}
                      >
                        <MaterialCommunityIcons
                          name={(cat.icon_name || 'content-cut') as any}
                          size={15}
                          color={isCatSelected ? '#FFFFFF' : gMeta.color}
                        />
                        <Text
                          style={{
                            fontSize: 12,
                            fontFamily: FONTS.sansSemiBold,
                            color: isCatSelected ? '#FFFFFF' : colors.text,
                          }}
                        >
                          {cat.name}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              </View>

              {/* LEVEL 3: DAFTAR LAYANAN PER GRUP KATEGORI */}
              {groupedServicesByCategory.length === 0 ? (
                <EmptyState icon="content-cut" message="Belum ada layanan tersedia di kategori ini" />
              ) : (
                groupedServicesByCategory.map((group) => {
                  const gMeta = getGenderMeta(group.category.target_gender);
                  return (
                    <View key={group.category.id} style={{ marginBottom: 18 }}>
                      {/* Header Seksi Kategori */}
                      <View style={styles.categorySectionHeader}>
                        <View style={[styles.catHeaderIcon, { backgroundColor: gMeta.bg }]}>
                          <MaterialCommunityIcons
                            name={(group.category.icon_name || 'content-cut') as any}
                            size={16}
                            color={gMeta.color}
                          />
                        </View>
                        <Text style={[TYPE.cardTitle, { color: colors.text, flex: 1 }]}>
                          {group.category.name}
                        </Text>
                        <Text style={[TYPE.monoXs, { color: colors.textSecondary }]}>
                          {group.items.length} layanan
                        </Text>
                      </View>

                      {group.items.map((svc) => {
                        const inCartCount = selectedCart.filter((c) => c.service_id === svc.id).length;
                        const hasVariants = svc.variants && svc.variants.length > 0;
                        const svcGenderMeta = getGenderMeta(svc.target_gender);

                        return (
                          <TouchableOpacity
                            key={svc.id}
                            activeOpacity={0.8}
                            onPress={() => openServiceConfigurator(svc)}
                            style={[
                              styles.richServiceCard,
                              {
                                backgroundColor: colors.surface,
                                borderColor: inCartCount > 0 ? colors.accent : colors.borderSubtle,
                                borderWidth: inCartCount > 0 ? 1.5 : 1,
                              },
                            ]}
                          >
                            <View style={{ flexDirection: 'row', gap: 12 }}>
                              {svc.image_url ? (
                                <Image source={{ uri: svc.image_url }} style={styles.svcImage} />
                              ) : (
                                <View style={[styles.svcImage, { backgroundColor: svcGenderMeta.bg, alignItems: 'center', justifyContent: 'center' }]}>
                                  <MaterialCommunityIcons
                                    name={svcGenderMeta.icon as any}
                                    size={26}
                                    color={svcGenderMeta.color}
                                  />
                                </View>
                              )}

                              <View style={{ flex: 1 }}>
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 3 }}>
                                  <View style={{ backgroundColor: svcGenderMeta.bg, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 5 }}>
                                    <Text style={{ fontSize: 10, fontFamily: FONTS.sansBold, color: svcGenderMeta.color }}>
                                      {svcGenderMeta.shortLabel}
                                    </Text>
                                  </View>

                                  {svc.badge_text ? (
                                    <View style={{ backgroundColor: colors.accentLight, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 5 }}>
                                      <Text style={{ fontSize: 10, fontFamily: FONTS.sansBold, color: colors.accent }}>
                                        ★ {svc.badge_text}
                                      </Text>
                                    </View>
                                  ) : null}

                                  <Text style={{ fontSize: 11, color: colors.textSecondary }}>
                                    ⏱ ±{svc.duration || 30} mnt
                                  </Text>
                                </View>

                                <Text style={[TYPE.cardTitle, { color: colors.text, fontSize: 15 }]}>
                                  {svc.name}
                                </Text>

                                {svc.description ? (
                                  <Text style={{ fontSize: 12, color: colors.textSecondary, marginTop: 3 }} numberOfLines={2}>
                                    {svc.description}
                                  </Text>
                                ) : null}

                                {/* Checklist Fasilitas */}
                                {svc.service_includes && svc.service_includes.length > 0 && (
                                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 6 }}>
                                    {svc.service_includes.slice(0, 4).map((inc, i) => (
                                      <View
                                        key={i}
                                        style={{
                                          flexDirection: 'row',
                                          alignItems: 'center',
                                          backgroundColor: colors.fill,
                                          paddingHorizontal: 6,
                                          paddingVertical: 2,
                                          borderRadius: 5,
                                        }}
                                      >
                                        <MaterialCommunityIcons name="check" size={10} color={colors.successInk} />
                                        <Text style={{ fontSize: 10, color: colors.textSecondary, marginLeft: 3 }}>
                                          {inc}
                                        </Text>
                                      </View>
                                    ))}
                                  </View>
                                )}

                                {/* Baris Harga & Tombol Pilih Varian */}
                                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10 }}>
                                  <View>
                                    {svc.original_price && svc.original_price > svc.price ? (
                                      <Text style={{ fontSize: 11, color: colors.textLight, textDecorationLine: 'line-through' }}>
                                        {formatRupiah(svc.original_price)}
                                      </Text>
                                    ) : null}
                                    <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 4 }}>
                                      {hasVariants && (
                                        <Text style={{ fontSize: 10, color: colors.textSecondary }}>Mulai</Text>
                                      )}
                                      <Text style={[TYPE.cardTitle, { color: colors.accent, fontSize: 16 }]}>
                                        {formatRupiah(svc.price)}
                                      </Text>
                                    </View>
                                  </View>

                                  <View
                                    style={{
                                      flexDirection: 'row',
                                      alignItems: 'center',
                                      backgroundColor: inCartCount > 0 ? colors.accent : colors.fill,
                                      paddingHorizontal: 12,
                                      paddingVertical: 7,
                                      borderRadius: 10,
                                      gap: 4,
                                    }}
                                  >
                                    <MaterialCommunityIcons
                                      name={inCartCount > 0 ? 'check-circle' : 'plus-circle-outline'}
                                      size={15}
                                      color={inCartCount > 0 ? '#FFFFFF' : colors.text}
                                    />
                                    <Text
                                      style={{
                                        fontSize: 12,
                                        fontFamily: FONTS.sansBold,
                                        color: inCartCount > 0 ? '#FFFFFF' : colors.text,
                                      }}
                                    >
                                      {inCartCount > 0
                                        ? `Terpilih (${inCartCount})`
                                        : hasVariants
                                        ? 'Pilih Varian'
                                        : 'Pilih'}
                                    </Text>
                                  </View>
                                </View>
                              </View>
                            </View>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  );
                })
              )}
            </>
          )}

          {/* STEP 2: PILIH KAPSTER / STYLIST */}
          {step === 'barber' && (
            <>
              <TouchableOpacity onPress={() => setStep('service')} style={styles.backBtn}>
                <MaterialCommunityIcons name="arrow-left" size={18} color={colors.accent} />
                <Text style={[TYPE.body, { color: colors.accent, marginLeft: 4 }]}>
                  Kembali ke Katalog Layanan
                </Text>
              </TouchableOpacity>

              <Text style={[TYPE.title, { color: colors.text, marginBottom: 4 }]}>
                Pilih Kapster / Hair Stylist
              </Text>
              <Text style={[TYPE.bodyMuted, { color: colors.textSecondary, marginBottom: 16 }]}>
                Kapster difilter sesuai segmen layanan pilihan Anda ({selectedCart.length} layanan • {cartTotalDuration} mnt).
              </Text>

              {/* Opsi Siapa Saja */}
              <TouchableOpacity
                style={[
                  styles.card,
                  { backgroundColor: colors.surface, borderColor: colors.accent, borderWidth: 1.5 },
                ]}
                onPress={() => {
                  setSelectedBarber(null);
                  setStep('datetime');
                }}
              >
                <View style={[styles.cardIcon, { backgroundColor: colors.accentLight }]}>
                  <MaterialCommunityIcons name="account-question" size={24} color={colors.accent} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[TYPE.cardTitle, { color: colors.text }]}>
                    Siapa Saja yang Tersedia (Rekomendasi Cepat)
                  </Text>
                  <Text style={[TYPE.bodyMuted, { color: colors.textSecondary, marginTop: 2 }]}>
                    Dipilihkan otomatis kapster/stylist terbaik yang langsung kosong pada jam Anda
                  </Text>
                </View>
                <MaterialCommunityIcons name="chevron-right" size={22} color={colors.textLight} />
              </TouchableOpacity>

              {recommendedBarbers.map((b) => {
                const genderBadge =
                  b.serves_gender === 'female'
                    ? '👩 Stylist Wanita'
                    : b.serves_gender === 'male'
                    ? '👨 Barber Pria'
                    : '✨ Pria & Wanita';
                return (
                  <TouchableOpacity
                    key={b.id}
                    style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}
                    onPress={() => {
                      setSelectedBarber(b);
                      setStep('datetime');
                    }}
                  >
                    <View style={[styles.cardIcon, { backgroundColor: colors.text }]}>
                      <Text style={{ fontSize: 15, fontFamily: FONTS.sansBold, color: colors.surface }}>
                        {b.name.slice(0, 2).toUpperCase()}
                      </Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <Text style={[TYPE.cardTitle, { color: colors.text }]}>{b.name}</Text>
                        <View style={{ backgroundColor: colors.accentLight, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 5 }}>
                          <Text style={{ fontSize: 10, fontFamily: FONTS.sansBold, color: colors.accent }}>
                            {b.tier || 'Senior Barber'}
                          </Text>
                        </View>
                        {!!b.rating_count && (
                          <Text style={{ fontSize: 11, fontFamily: FONTS.sansBold, color: '#D97706' }}>
                            ★ {b.rating_avg}
                          </Text>
                        )}
                      </View>

                      <Text style={{ fontSize: 11, color: colors.textSecondary, marginTop: 2 }}>
                        {genderBadge} {b.off_days && b.off_days.length > 0 ? `• Libur: ${b.off_days.join(', ')}` : '• Siap Melayani'}
                      </Text>

                      {b.specialties && b.specialties.length > 0 && (
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 6 }}>
                          {b.specialties.slice(0, 3).map((sp, idx) => (
                            <View
                              key={idx}
                              style={{
                                backgroundColor: colors.fill,
                                paddingHorizontal: 6,
                                paddingVertical: 2,
                                borderRadius: 5,
                              }}
                            >
                              <Text style={{ fontSize: 10, color: colors.textSecondary }}>✂️ {sp}</Text>
                            </View>
                          ))}
                        </View>
                      )}
                    </View>
                    <MaterialCommunityIcons name="chevron-right" size={22} color={colors.textLight} />
                  </TouchableOpacity>
                );
              })}
            </>
          )}

          {/* STEP 3: PILIH TANGGAL & JAM */}
          {step === 'datetime' && (
            <>
              <TouchableOpacity onPress={() => setStep('barber')} style={styles.backBtn}>
                <MaterialCommunityIcons name="arrow-left" size={18} color={colors.accent} />
                <Text style={[TYPE.body, { color: colors.accent, marginLeft: 4 }]}>Kembali Pilih Kapster</Text>
              </TouchableOpacity>

              <Text style={[TYPE.title, { color: colors.text, marginBottom: 4 }]}>Pilih Tanggal & Jam</Text>
              <Text style={[TYPE.bodyMuted, { color: colors.textSecondary, marginBottom: 16 }]}>
                Total durasi layanan Anda: ±{cartTotalDuration} menit bersama {selectedBarber?.name || 'Kapster Tersedia'}.
              </Text>

              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 20 }}>
                {dates.map((d) => {
                  const selected = isSameDay(d, selectedDate);
                  const dayNameFull = DAYS_FULL_ID[d.getDay()];
                  const isBarberOff = selectedBarber?.off_days?.includes(dayNameFull);
                  return (
                    <TouchableOpacity
                      key={fmt(d)}
                      style={[
                        styles.datePill,
                        {
                          backgroundColor: selected ? colors.accent : colors.surface,
                          borderColor: selected ? colors.accent : colors.borderSubtle,
                          opacity: isBarberOff ? 0.45 : 1,
                        },
                      ]}
                      onPress={() => {
                        setSelectedDate(d);
                        setSelectedTime('');
                      }}
                    >
                      <Text style={{ fontSize: 11, fontWeight: '600', color: selected ? '#FFF' : colors.textSecondary }}>
                        {DAYS_ID[d.getDay()]}
                      </Text>
                      <Text style={{ fontSize: 18, fontWeight: '700', color: selected ? '#FFF' : colors.text, marginTop: 2 }}>
                        {d.getDate()}
                      </Text>
                      <Text style={{ fontSize: 10, color: selected ? 'rgba(255,255,255,0.85)' : colors.textLight }}>
                        {isBarberOff ? 'Libur' : MONTHS_ID[d.getMonth()].slice(0, 3)}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              <Text style={[TYPE.overline, { color: colors.textSecondary, marginBottom: 10 }]}>
                JAM TERSEDIA
              </Text>
              <View style={styles.slotsGrid}>
                {timeSlots.map((slot) => {
                  const booked = isSlotBooked(slot);
                  const active = selectedTime === slot;
                  return (
                    <TouchableOpacity
                      key={slot}
                      disabled={booked}
                      style={[
                        styles.slotChip,
                        {
                          backgroundColor: active ? colors.accent : booked ? colors.fill : colors.surface,
                          borderColor: active ? colors.accent : colors.borderSubtle,
                          opacity: booked ? 0.4 : 1,
                        },
                      ]}
                      onPress={() => setSelectedTime(slot)}
                    >
                      <Text
                        style={{
                          fontFamily: FONTS.monoSemiBold,
                          fontSize: 13,
                          color: active ? '#FFF' : booked ? colors.textLight : colors.text,
                        }}
                      >
                        {slot}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {selectedTime ? (
                <TouchableOpacity
                  style={[styles.primaryBtn, { backgroundColor: colors.accent, marginTop: 24 }]}
                  onPress={() => setStep('info')}
                >
                  <Text style={styles.primaryBtnText}>Lanjut Isi Data Diri & Promo</Text>
                </TouchableOpacity>
              ) : null}
            </>
          )}

          {/* STEP 4: DATA DIRI, VOUCHER PROMO & CATATAN */}
          {step === 'info' && (
            <>
              <TouchableOpacity onPress={() => setStep('datetime')} style={styles.backBtn}>
                <MaterialCommunityIcons name="arrow-left" size={18} color={colors.accent} />
                <Text style={[TYPE.body, { color: colors.accent, marginLeft: 4 }]}>Kembali Pilih Jadwal</Text>
              </TouchableOpacity>

              <Text style={[TYPE.title, { color: colors.text, marginBottom: 4 }]}>
                Data Pelanggan & Voucher Promo
              </Text>
              <Text style={[TYPE.bodyMuted, { color: colors.textSecondary, marginBottom: 16 }]}>
                Masukkan nama, nomor WhatsApp, dan klaim voucher promo yang tersedia.
              </Text>

              <Text style={[TYPE.overline, { color: colors.textSecondary, marginBottom: 6 }]}>NAMA LENGKAP *</Text>
              <RNTextInput
                value={custName}
                onChangeText={setCustName}
                placeholder="Contoh: Budi Santoso / Siska Putri"
                placeholderTextColor={colors.textLight}
                style={[styles.input, { backgroundColor: colors.surface, color: colors.text, borderColor: colors.borderSubtle }]}
              />

              <Text style={[TYPE.overline, { color: colors.textSecondary, marginBottom: 6, marginTop: 14 }]}>
                NOMOR WHATSAPP *
              </Text>
              <RNTextInput
                value={custPhone}
                onChangeText={setCustPhone}
                placeholder="08xxxxxxxxxx"
                placeholderTextColor={colors.textLight}
                keyboardType="phone-pad"
                style={[styles.input, { backgroundColor: colors.surface, color: colors.text, borderColor: colors.borderSubtle }]}
              />

              <Text style={[TYPE.overline, { color: colors.textSecondary, marginBottom: 6, marginTop: 14 }]}>
                CATATAN PERMINTAAN KHUSUS (OPSIONAL)
              </Text>
              <RNTextInput
                value={custNotes}
                onChangeText={setCustNotes}
                placeholder="Contoh: Samping fade tipis 1 jari / Siapkan cat rambut Ash Brown"
                placeholderTextColor={colors.textLight}
                style={[styles.input, { backgroundColor: colors.surface, color: colors.text, borderColor: colors.borderSubtle }]}
              />

              {/* Klaim Voucher Promo */}
              <View style={{ marginTop: 18 }}>
                <Text style={[TYPE.overline, { color: colors.textSecondary, marginBottom: 8 }]}>
                  KODE VOUCHER PROMO
                </Text>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <RNTextInput
                    value={promoInput}
                    onChangeText={(v) => setPromoInput(v.toUpperCase())}
                    placeholder="Ketik kode promo..."
                    placeholderTextColor={colors.textLight}
                    style={[
                      styles.input,
                      { flex: 1, backgroundColor: colors.surface, color: colors.text, borderColor: colors.borderSubtle },
                    ]}
                  />
                  <TouchableOpacity
                    onPress={() => handleApplyPromoCode()}
                    style={{
                      backgroundColor: colors.text,
                      paddingHorizontal: 18,
                      borderRadius: 14,
                      justifyContent: 'center',
                    }}
                  >
                    <Text style={{ color: colors.surface, fontFamily: FONTS.sansBold, fontSize: 13 }}>
                      Pakai
                    </Text>
                  </TouchableOpacity>
                </View>

                {/* Daftar Voucher Tersedia */}
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, marginTop: 10 }}>
                  {promos.map((pr) => {
                    const isUsed = appliedPromo?.code === pr.code;
                    return (
                      <TouchableOpacity
                        key={pr.id}
                        onPress={() => handleApplyPromoCode(pr.code)}
                        style={{
                          paddingHorizontal: 12,
                          paddingVertical: 8,
                          borderRadius: 10,
                          borderWidth: 1,
                          backgroundColor: isUsed ? colors.accentLight : colors.surface,
                          borderColor: isUsed ? colors.accent : colors.borderSubtle,
                        }}
                      >
                        <Text style={{ fontSize: 11, fontFamily: FONTS.monoSemiBold, color: colors.accent }}>
                          🎟️ {pr.code}
                        </Text>
                        <Text style={{ fontSize: 11, color: colors.text, marginTop: 2 }}>{pr.title}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              </View>

              <TouchableOpacity
                style={[
                  styles.primaryBtn,
                  { backgroundColor: colors.accent, marginTop: 24, opacity: custName.trim() ? 1 : 0.5 },
                ]}
                disabled={!custName.trim()}
                onPress={() => setStep('confirm')}
              >
                <Text style={styles.primaryBtnText}>Lanjut ke Ringkasan Booking</Text>
              </TouchableOpacity>
            </>
          )}

          {/* STEP 5: KONFIRMASI RINCIAN MULTI-LAYANAN */}
          {step === 'confirm' && (
            <>
              <TouchableOpacity onPress={() => setStep('info')} style={styles.backBtn}>
                <MaterialCommunityIcons name="arrow-left" size={18} color={colors.accent} />
                <Text style={[TYPE.body, { color: colors.accent, marginLeft: 4 }]}>Kembali</Text>
              </TouchableOpacity>

              <Text style={[TYPE.title, { color: colors.text, marginBottom: 4 }]}>Konfirmasi Booking Anda</Text>
              <Text style={[TYPE.bodyMuted, { color: colors.textSecondary, marginBottom: 16 }]}>
                Periksa kembali rincian layanan, varian, jadwal, dan total biaya.
              </Text>

              <View style={[styles.summaryCard, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
                <Text style={[TYPE.overline, { color: colors.textSecondary, marginBottom: 10 }]}>
                  DAFTAR LAYANAN TERPILIH ({selectedCart.length})
                </Text>

                {selectedCart.map((c, idx) => (
                  <View
                    key={idx}
                    style={{
                      paddingVertical: 8,
                      borderBottomWidth: 1,
                      borderBottomColor: colors.borderSubtle,
                    }}
                  >
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                      <Text style={{ fontSize: 13, fontFamily: FONTS.sansBold, color: colors.text }}>
                        {c.service_name}
                      </Text>
                      <Text style={{ fontSize: 13, fontFamily: FONTS.monoSemiBold, color: colors.text }}>
                        {formatRupiah(c.unit_price)}
                      </Text>
                    </View>
                    <Text style={{ fontSize: 11, color: colors.textSecondary, marginTop: 2 }}>
                      {c.category_name} {c.variant_name ? `• Varian: ${c.variant_name}` : ''} • {c.duration} mnt
                    </Text>
                    {c.addons && c.addons.length > 0 && (
                      <Text style={{ fontSize: 11, color: '#059669', marginTop: 2 }}>
                        Add-on: {c.addons.map((a) => a.name).join(', ')}
                      </Text>
                    )}
                  </View>
                ))}

                <SummaryRow label="Kapster / Stylist" value={selectedBarber?.name || 'Siapa Saja yang Tersedia'} colors={colors} />
                <SummaryRow
                  label="Tanggal & Jam"
                  value={`${DAYS_ID[selectedDate.getDay()]}, ${selectedDate.getDate()} ${
                    MONTHS_ID[selectedDate.getMonth()]
                  } • ${selectedTime}`}
                  colors={colors}
                />
                <SummaryRow label="Estimasi Durasi" value={`${cartTotalDuration} Menit`} colors={colors} />
                <SummaryRow label="Pelanggan" value={`${custName} (${custPhone})`} colors={colors} />
                {custNotes ? <SummaryRow label="Catatan" value={custNotes} colors={colors} /> : null}
                {promoDiscount > 0 && (
                  <SummaryRow
                    label={`Diskon Voucher (${appliedPromo?.code})`}
                    value={`-${formatRupiah(promoDiscount)}`}
                    colors={colors}
                  />
                )}
                <SummaryRow label="Total Tagihan" value={formatRupiah(finalTotalPrice)} colors={colors} highlight isLast />
              </View>

              {!!submitError && (
                <Text accessibilityRole="alert" style={{ color: colors.error, marginTop: 12 }}>
                  {submitError}
                </Text>
              )}
              <TouchableOpacity
                style={[styles.primaryBtn, { backgroundColor: colors.accent, marginTop: 20, opacity: submitting ? 0.7 : 1 }]}
                disabled={submitting}
                onPress={handleSubmit}
              >
                {submitting ? (
                  <ActivityIndicator size="small" color="#FFF" />
                ) : (
                  <Text style={styles.primaryBtnText}>Konfirmasi & Buat Booking Sekarang</Text>
                )}
              </TouchableOpacity>
            </>
          )}

          {/* STEP 6: SUKSES BOOKING */}
          {step === 'success' && (
            <View style={{ alignItems: 'center', paddingVertical: 28 }}>
              <View style={[styles.successCircle, { backgroundColor: colors.successLight }]}>
                <MaterialCommunityIcons name="check-decagram" size={52} color={colors.successInk} />
              </View>
              <Text style={[TYPE.display, { color: colors.text, marginTop: 16, textAlign: 'center' }]}>
                Booking Berhasil!
              </Text>
              <Text style={[TYPE.bodyMuted, { color: colors.textSecondary, marginTop: 6, textAlign: 'center' }]}>
                Tunjukkan tiket ini kepada kasir saat tiba di {outlet?.name}.
                {outlet?.requires_dp && Number(outlet.dp_amount) > 0 ? ' DP menunggu konfirmasi pembayaran.' : ''}
              </Text>

              {createdBookingId ? (
                <View style={{ marginTop: 18, padding: 14, backgroundColor: '#FFFFFF', borderRadius: 16 }}>
                  <QRCode value={`BOOKING:${createdBookingId}`} size={130} />
                </View>
              ) : null}

              <View
                style={[
                  styles.summaryCard,
                  { backgroundColor: colors.surface, borderColor: colors.borderSubtle, width: '100%', marginTop: 20 },
                ]}
              >
                <SummaryRow
                  label="Layanan"
                  value={selectedCart.map((c) => c.service_name).join(', ')}
                  colors={colors}
                />
                <SummaryRow label="Kapster" value={selectedBarber?.name || 'Siapa Saja'} colors={colors} />
                <SummaryRow label="Jadwal" value={`${selectedDateStr} Pukul ${selectedTime}`} colors={colors} />
                <SummaryRow label="Total Biaya" value={formatRupiah(finalTotalPrice)} colors={colors} highlight isLast />
              </View>

              <TouchableOpacity
                style={[styles.primaryBtn, { backgroundColor: colors.accent, marginTop: 20, width: '100%' }]}
                onPress={resetBooking}
              >
                <Text style={styles.primaryBtnText}>Buat Booking Lainnya</Text>
              </TouchableOpacity>
            </View>
          )}
        </ScrollView>
      )}

      {/* FLOATING MULTI-SERVICE CART BAR (STEP 1) */}
      {portalTab === 'book' && step === 'service' && selectedCart.length > 0 && (
        <View style={[styles.floatingCartBar, { backgroundColor: colors.surface, borderTopColor: colors.borderSubtle }]}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, marginBottom: 8 }}>
            {selectedCart.map((item, idx) => (
              <View
                key={idx}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  backgroundColor: colors.fill,
                  paddingHorizontal: 10,
                  paddingVertical: 4,
                  borderRadius: 8,
                  gap: 6,
                }}
              >
                <Text style={{ fontSize: 11, fontFamily: FONTS.sansSemiBold, color: colors.text }}>
                  {item.service_name}
                  {item.variant_name ? ` (${item.variant_name.split(' ')[0]})` : ''}
                </Text>
                <TouchableOpacity onPress={() => removeCartIndex(idx)}>
                  <MaterialCommunityIcons name="close-circle" size={14} color={colors.error} />
                </TouchableOpacity>
              </View>
            ))}
          </ScrollView>

          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <View>
              <Text style={{ fontSize: 11, color: colors.textSecondary }}>
                {selectedCart.length} Layanan • ±{cartTotalDuration} Menit
              </Text>
              <Text style={[TYPE.title, { color: colors.accent }]}>{formatRupiah(cartSubtotal)}</Text>
            </View>

            <TouchableOpacity
              onPress={() => setStep('barber')}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                backgroundColor: colors.accent,
                paddingHorizontal: 18,
                paddingVertical: 12,
                borderRadius: 14,
                gap: 6,
              }}
            >
              <Text style={{ fontSize: 13, fontFamily: FONTS.sansBold, color: '#FFFFFF' }}>
                Pilih Kapster
              </Text>
              <MaterialCommunityIcons name="arrow-right" size={18} color="#FFFFFF" />
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* SHEET KONFIGURASI VARIAN & ADD-ON LAYANAN */}
      <Sheet
        visible={!!configService}
        onClose={() => setConfigService(null)}
        title={configService?.name || 'Detail Layanan'}
        footer={
          <TouchableOpacity
            onPress={confirmAddServiceToCart}
            style={[styles.primaryBtn, { backgroundColor: colors.accent }]}
          >
            <Text style={styles.primaryBtnText}>
              + Tambahkan ke Booking (
              {formatRupiah(
                (pickedVariant ? pickedVariant.price : configService?.price || 0) +
                  pickedAddons.reduce((s, a) => s + a.price, 0)
              )}
              )
            </Text>
          </TouchableOpacity>
        }
      >
        {configService && (
          <>
            {configService.description ? (
              <Text style={{ fontSize: 13, color: colors.textSecondary, marginBottom: 12 }}>
                {configService.description}
              </Text>
            ) : null}

            {/* Pilihan Varian (Short / Medium / Long atau Senior / Master) */}
            {configService.variants && configService.variants.length > 0 && (
              <View style={{ marginBottom: 16 }}>
                <Text style={[TYPE.overline, { color: colors.textSecondary, marginBottom: 8 }]}>
                  PILIH VARIAN LAYANAN / PANJANG RAMBUT
                </Text>
                {configService.variants.map((v) => {
                  const selected = pickedVariant?.id === v.id;
                  return (
                    <TouchableOpacity
                      key={v.id}
                      onPress={() => setPickedVariant(v)}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: 12,
                        borderRadius: 12,
                        borderWidth: 1.5,
                        marginBottom: 8,
                        backgroundColor: selected ? colors.accentLight : colors.fill,
                        borderColor: selected ? colors.accent : colors.borderSubtle,
                      }}
                    >
                      <View>
                        <Text style={{ fontSize: 13, fontFamily: FONTS.sansBold, color: colors.text }}>
                          {v.name}
                        </Text>
                        <Text style={{ fontSize: 11, color: colors.textSecondary }}>
                          Estimasi {v.duration} menit
                        </Text>
                      </View>
                      <Text style={{ fontSize: 14, fontFamily: FONTS.monoSemiBold, color: colors.accent }}>
                        {formatRupiah(v.price)}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}

            {/* Pilihan Add-on Opsional */}
            {configService.addons && configService.addons.length > 0 && (
              <View style={{ marginBottom: 16 }}>
                <Text style={[TYPE.overline, { color: colors.textSecondary, marginBottom: 8 }]}>
                  TAMBAHAN OPSIONAL (ADD-ONS)
                </Text>
                {configService.addons.map((addon) => {
                  const checked = pickedAddons.some((a) => a.id === addon.id);
                  return (
                    <TouchableOpacity
                      key={addon.id}
                      onPress={() => {
                        if (checked) {
                          setPickedAddons(pickedAddons.filter((a) => a.id !== addon.id));
                        } else {
                          setPickedAddons([...pickedAddons, addon]);
                        }
                      }}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: 11,
                        borderRadius: 12,
                        borderWidth: 1,
                        marginBottom: 6,
                        backgroundColor: checked ? '#ECFDF5' : colors.fill,
                        borderColor: checked ? '#059669' : colors.borderSubtle,
                      }}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        <MaterialCommunityIcons
                          name={checked ? 'checkbox-marked' : 'checkbox-blank-outline'}
                          size={18}
                          color={checked ? '#059669' : colors.textSecondary}
                        />
                        <Text style={{ fontSize: 13, fontFamily: FONTS.sansSemiBold, color: colors.text }}>
                          {addon.name}
                        </Text>
                      </View>
                      <Text style={{ fontSize: 12, fontFamily: FONTS.monoSemiBold, color: '#059669' }}>
                        +{formatRupiah(addon.price)}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}
          </>
        )}
      </Sheet>
    </SafeAreaView>
  );
};

function SummaryRow({
  label,
  value,
  colors,
  highlight,
  isLast,
}: {
  label: string;
  value: string;
  colors: any;
  highlight?: boolean;
  isLast?: boolean;
}) {
  return (
    <View
      style={[
        styles.summaryRow,
        !isLast && { borderBottomWidth: 1, borderBottomColor: colors.borderSubtle },
      ]}
    >
      <Text style={[TYPE.bodyMuted, { color: colors.textSecondary }]}>{label}</Text>
      <Text
        style={[
          highlight ? TYPE.cardTitle : TYPE.body,
          { color: highlight ? colors.accent : colors.text, fontWeight: highlight ? '700' : '600' },
        ]}
      >
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 12,
    borderBottomWidth: 1,
  },
  headerTop: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  logoBox: {
    width: 38,
    height: 38,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  liveQueueBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 12,
    gap: 5,
  },
  liveDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  portalTabs: {
    flexDirection: 'row',
    padding: 4,
    borderRadius: 12,
    marginTop: 12,
    gap: 6,
  },
  portalTabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    borderRadius: 9,
    gap: 6,
  },
  progressRow: {
    flexDirection: 'row',
    gap: 6,
    marginTop: 12,
  },
  progressItem: {
    flex: 1,
    alignItems: 'center',
  },
  progressBar: {
    height: 3,
    width: '100%',
    borderRadius: 2,
  },
  scrollContent: {
    padding: 18,
  },
  genderHeroTab: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 6,
    borderRadius: 14,
    borderWidth: 1.5,
  },
  catFilterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
  },
  categorySectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  catHeaderIcon: {
    width: 28,
    height: 28,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  richServiceCard: {
    padding: 14,
    borderRadius: 16,
    marginBottom: 10,
  },
  svcImage: {
    width: 60,
    height: 60,
    borderRadius: 14,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    marginBottom: 10,
    gap: 12,
  },
  cardIcon: {
    width: 46,
    height: 46,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 14,
  },
  datePill: {
    width: 62,
    paddingVertical: 11,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    marginRight: 8,
  },
  slotsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  slotChip: {
    paddingVertical: 11,
    paddingHorizontal: 16,
    borderRadius: 12,
    borderWidth: 1,
  },
  input: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
  },
  primaryBtn: {
    borderRadius: 14,
    paddingVertical: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  summaryCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 10,
  },
  successCircle: {
    width: 84,
    height: 84,
    borderRadius: 42,
    alignItems: 'center',
    justifyContent: 'center',
  },
  floatingCartBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 16,
    borderTopWidth: 1,
    elevation: 12,
  },
  statusCard: {
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    marginBottom: 16,
  },
  statusAction: {
    flex: 1,
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  statusChip: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    minHeight: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchStatusBtn: {
    paddingHorizontal: 20,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
