import React, { useEffect, useState, useCallback } from 'react';
import {
  View, StyleSheet, FlatList, ScrollView, Alert, TouchableOpacity,
  useWindowDimensions, TextInput as RNTextInput, Modal, Linking, Image, Platform,
} from 'react-native';
import { Text, ActivityIndicator } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as Print from 'expo-print';
import { printHtmlOnWeb } from '../../utils/printHtml';
import * as Sharing from 'expo-sharing';
import AsyncStorage from '@react-native-async-storage/async-storage';
import QRCode from 'react-native-qrcode-svg';
import { supabase } from '../../config/supabase';
import { useAuth } from '../../context/AuthContext';
import { useAppTheme } from '../../context/ThemeContext';
import { formatRupiah, formatPhoneIntl } from '../../constants/theme';
import { FONTS, TYPE } from '../../constants/typography';
import { ProductService, Category, Profile, Customer, Outlet, ServiceVariant, ServiceAddon, PromoVoucher, Booking } from '../../types';
import { Chip, EmptyState, SkeletonRows, IconTile, BarberPoleStripe } from '../../components';
import { soundService } from '../../utils/sound';
import { cfdService } from '../../utils/cfdChannel';
import { CheckoutError, createCheckout, offlineQueueService, submitCheckout } from '../../services/offlineQueueService';
import { PrinterError, printerService } from '../../services/printerService';
import { promoDiscount, promoService } from '../../services/promoService';
import { computeTax, taxSettingsOf } from '../../services/taxService';
import { serviceStaffService, staffForServices, ServiceStaffMap } from '../../services/serviceStaffService';
import { shiftService } from '../../services/shiftService';
import { OpeningShiftModal } from '../../components/OpeningShiftModal';
import {
  catalogMetaService,
  getGenderMeta,
} from '../../services/catalogMetaService';

interface CartItem {
  productService: ProductService;
  quantity: number;
  selectedEmployee: Profile | null;
  selectedVariant?: ServiceVariant | null;
  selectedAddons?: ServiceAddon[];
  itemNote?: string;
}

type PayMethod = 'cash' | 'qris' | 'transfer' | 'card';
type DiscountType = 'percent' | 'nominal';

const roundUpTo = (amount: number, denom: number) => Math.ceil(amount / denom) * denom;

export const POSScreen: React.FC<{ route: any; navigation: any }> = ({ route, navigation }) => {
  const { user, activeCashier } = useAuth();
  const { colors, currency } = useAppTheme();
  const DENOMINATIONS = currency.QuickDenominations;
  const { width: windowWidth } = useWindowDimensions();
  const isTablet = windowWidth >= 600;
  const numCatalogCols = windowWidth >= 1050 ? 3 : (windowWidth >= 600 ? 2 : 1);

  const [items, setItems] = useState<ProductService[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [promos, setPromos] = useState<PromoVoucher[]>([]);
  const [serviceStaff, setServiceStaff] = useState<ServiceStaffMap>({});
  const [employees, setEmployees] = useState<Profile[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [outletData, setOutletData] = useState<Outlet | null>(null);

  const [cart, setCart] = useState<CartItem[]>([]);
  const [query, setQuery] = useState('');
  const [cat, setCat] = useState<'all' | 'male' | 'female' | 'kids' | 'service' | 'product'>('all');
  const [posCategoryId, setPosCategoryId] = useState<string>('all');
  const [variantModalItem, setVariantModalItem] = useState<ProductService | null>(null);
  const [pickedPosVariant, setPickedPosVariant] = useState<ServiceVariant | null>(null);
  const [pickedPosAddons, setPickedPosAddons] = useState<ServiceAddon[]>([]);
  const [discountType, setDiscountType] = useState<DiscountType>('percent');
  const [discountValue, setDiscountValue] = useState<number>(0);
  const [customDiscountOpen, setCustomDiscountOpen] = useState(false);
  const [customDiscountType, setCustomDiscountType] = useState<DiscountType>('percent');
  const [customDiscountInput, setCustomDiscountInput] = useState('');
  const [payMethod, setPayMethod] = useState<PayMethod>('cash');
  const [cashReceived, setCashReceived] = useState('');
  // Bayar gabungan: metode kedua menanggung sebagian, metode utama menanggung sisanya.
  const [splitOn, setSplitOn] = useState(false);
  const [splitMethod, setSplitMethod] = useState<PayMethod>('qris');
  const [splitAmount, setSplitAmount] = useState('');
  // Promo, tip, dan poin. Server menghitung ulang ketiganya saat checkout.
  const [extrasOpen, setExtrasOpen] = useState(false);
  const [appliedPromo, setAppliedPromo] = useState<PromoVoucher | null>(null);
  const [promoInput, setPromoInput] = useState('');
  const [tipInput, setTipInput] = useState('');
  const [tipEmployeeId, setTipEmployeeId] = useState<string | null>(null);
  const [pointsInput, setPointsInput] = useState('');
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [appliedDp, setAppliedDp] = useState<number>(0);
  const [activeBookingId, setActiveBookingId] = useState<string | null>(null);

  const [sheetOpen, setSheetOpen] = useState(false);
  const [receiptData, setReceiptData] = useState<any>(null);
  const [printed, setPrinted] = useState(false);
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [custPickerOpen, setCustPickerOpen] = useState(false);
  const [waModalOpen, setWaModalOpen] = useState(false);
  const [waPhone, setWaPhone] = useState('');
  const [customerVisits, setCustomerVisits] = useState<Record<string, number>>({});
  const [confirmCheckoutOpen, setConfirmCheckoutOpen] = useState(false);
  const [offlineCount, setOfflineCount] = useState<number>(0);
  const [syncingOffline, setSyncingOffline] = useState<boolean>(false);
  const [custSearchQuery, setCustSearchQuery] = useState<string>('');
  const searchInputRef = React.useRef<any>(null);

  const checkoutInProgress = React.useRef(false);
  const syncInProgress = React.useRef(false);

  useEffect(() => {
    const outletId = user?.outlet_id;
    setOfflineCount(0);
    if (!outletId) return;
    let active = true;
    const refreshCount = () => {
      offlineQueueService.getQueueCount(outletId)
        .then(count => { if (active) setOfflineCount(count); })
        .catch(error => console.warn('Gagal membaca antrean transaksi:', error));
    };
    const unsubscribe = offlineQueueService.subscribe(refreshCount);
    refreshCount();
    return () => {
      active = false;
      unsubscribe();
    };
  }, [user?.outlet_id]);

  /** Barber yang boleh mengerjakan item ini (semua barber bila layanannya tidak dibatasi). */
  const staffFor = (item: ProductService) => staffForServices(serviceStaff, [item.id], employees);
  const defaultStaffFor = (item: ProductService) => {
    const allowed = staffFor(item);
    return allowed.find(e => e.role === 'employee') || allowed.find(e => e.id === user?.id) || allowed[0] || null;
  };

  const handleSyncOffline = async () => {
    if (syncInProgress.current || checkoutInProgress.current || !offlineCount || !user?.outlet_id) return;
    syncInProgress.current = true;
    setSyncingOffline(true);
    try {
      const result = await offlineQueueService.syncQueue(user.outlet_id);
      const message = `${result.success} transaksi tersinkron. ${result.failed} masih tersimpan di antrean.`;
      if (Platform.OS === 'web') window.alert(message);
      else Alert.alert('Sinkronisasi', message);
      if (result.success > 0) fetchData();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Terjadi kesalahan sistem.';
      if (Platform.OS === 'web') window.alert(message);
      else Alert.alert('Gagal Sinkronisasi', message);
    } finally {
      syncInProgress.current = false;
      setSyncingOffline(false);
    }
  };

  const fetchData = useCallback(async () => {
    if (!user?.outlet_id) return;
    if (items.length === 0) setLoading(true);
    try {
      const [itemsRes, catRes, empRes, custRes, olRes, promoList] = await Promise.all([
        supabase.from('products_services').select('*').eq('outlet_id', user.outlet_id),
        supabase.from('categories').select('*').eq('outlet_id', user.outlet_id),
        supabase.from('profiles').select('*').eq('outlet_id', user.outlet_id).in('role', ['employee', 'cashier']),
        supabase.from('customers').select('*').eq('outlet_id', user.outlet_id),
        supabase.from('outlets').select('*').eq('id', user.outlet_id).single(),
        promoService.list(user.outlet_id),
      ]);
      const rawItems = (itemsRes.data as ProductService[]) || [];
      const rawCats = (catRes.data as Category[]) || [];
      const enrichedCats = await catalogMetaService.enrichCategories(user.outlet_id, rawCats, rawItems);
      const enrichedItems = await catalogMetaService.enrichServices(user.outlet_id, rawItems, enrichedCats);
      const enrichedEmps = await catalogMetaService.enrichBarbers(user.outlet_id, (empRes.data as Profile[]) || []);

      if (itemsRes.error || catRes.error) throw itemsRes.error || catRes.error;
      setCategories(enrichedCats);
      setItems(enrichedItems);
      setEmployees(enrichedEmps);
      serviceStaffService.load(user.outlet_id).then(setServiceStaff).catch(() => {});
      setCustomers((custRes.data as Customer[]) || []);
      setPromos(promoList);
      if (olRes.data) setOutletData(olRes.data as Outlet);
      setLoading(false);

      // Non-blocking loyalty visit counter
      supabase
        .from('transactions')
        .select('customer_id')
        .eq('outlet_id', user.outlet_id)
        .eq('status', 'success')
        .not('customer_id', 'is', null)
        .then(({ data: txData }) => {
          if (txData) {
            const vMap: Record<string, number> = {};
            txData.forEach((t: any) => {
              if (t.customer_id) {
                vMap[t.customer_id] = (vMap[t.customer_id] || 0) + 1;
              }
            });
            setCustomerVisits(vMap);
          }
        });
    } catch {
      Alert.alert('Gagal', 'Tidak dapat memuat data.');
      setLoading(false);
    }
  }, [user?.outlet_id, items.length]);

  useEffect(() => { fetchData(); }, [fetchData]);

  // Status buka kasir (shift) dari server. Transaksi tetap bisa dibuat tanpa shift, tetapi
  // tidak akan masuk rekap tutup kasir, jadi kasir diingatkan untuk membukanya dulu.
  const [shiftOpen, setShiftOpen] = useState<boolean | null>(null);
  const [openShiftModal, setOpenShiftModal] = useState(false);
  const refreshShift = useCallback(() => {
    shiftService.current().then((res) => { if (res.ok) setShiftOpen(res.data !== null); });
  }, []);
  useEffect(() => { refreshShift(); }, [refreshShift]);

  // Keyboard shortcut untuk kasir pada desktop / web
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSheetOpen(false);
        setCustPickerOpen(false);
        setCustomDiscountOpen(false);
        setWaModalOpen(false);
      } else if (e.key === 'F2') {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const handledRouteParams = React.useRef<unknown>(null);
  useEffect(() => {
    if (!route.params || handledRouteParams.current === route.params) return;
    const { customer, service, booking, dpAmount } = route.params as {
      customer?: Customer;
      service?: ProductService;
      booking?: Booking;
      dpAmount?: number;
    };
    if (booking?.booking_items?.length && loading) return;

    handledRouteParams.current = route.params;
    if (customer) setSelectedCustomer(customer);
    if (!booking) {
      if (service) addToCart(service);
      if (dpAmount) setAppliedDp(dpAmount);
      return;
    }

    const employee = employees.find(candidate => candidate.id === booking.employee_id) || null;
    if (booking.booking_items?.length) {
      const bookingLines = booking.booking_items.flatMap(line => {
        const product = items.find(item => item.id === line.service_id);
        if (!product) return [];
        const details = [line.variant_name, ...(line.addons || []).map(addon => addon.name)].filter(Boolean);
        return [{
          productService: {
            ...product,
            name: details.length ? `${product.name} (${details.join(' + ')})` : product.name,
            price: Number(line.unit_price),
          },
          quantity: 1,
          selectedEmployee: employee,
          selectedAddons: line.addons || [],
          itemNote: line.notes,
        }];
      });
      if (bookingLines.length !== booking.booking_items.length) {
        const message = 'Ada layanan booking yang sudah tidak tersedia. Periksa katalog sebelum menagih pelanggan.';
        if (Platform.OS === 'web') window.alert(message);
        else Alert.alert('Layanan Tidak Tersedia', message);
        return;
      }
      setCart(bookingLines);
      setDiscountType('nominal');
      setDiscountValue(Number(booking.discount_amount || 0));
    } else if (service) {
      setCart([{ productService: service, quantity: 1, selectedEmployee: employee }]);
      setDiscountType('percent');
      setDiscountValue(0);
    }
    setSelectedCustomer(customer || null);
    setActiveBookingId(booking.id);
    setAppliedDp(booking.dp_paid ? Number(booking.dp_amount || 0) : 0);
  }, [route.params, items, employees, loading]);

  // Real-time broadcast ke Customer Facing Display (CFD) / Layar Pembeli
  useEffect(() => {
    if (receiptData) return; // tetap pertahankan tampilan nota sukses sampai kasir tekan transaksi baru
    const subtotalVal = cart.reduce((s, i) => s + i.productService.price * i.quantity, 0);
    const discountAmt = discountType === 'percent' ? Math.round(subtotalVal * (discountValue / 100)) : Math.min(subtotalVal, discountValue);
    const totalVal = payable;
    const cashVal = parseFloat(cashReceived) || 0;
    const changeVal = Math.max(0, cashVal - totalVal);
    const status = cart.length === 0 ? 'idle' : (payMethod === 'qris' || cashVal > 0 ? 'payment_pending' : 'ordering');

    cfdService.broadcast({
      status,
      outletId: user?.outlet_id || undefined,
      outletName: outletData?.name || 'BarberEase POS',
      cashierName: activeCashier?.name || 'Kasir',
      customerName: selectedCustomer?.name,
      items: cart.map(c => ({
        id: c.productService.id,
        name: c.productService.name,
        price: c.productService.price,
        quantity: c.quantity,
        type: c.productService.type,
        employeeName: c.selectedEmployee?.name,
      })),
      subtotal: subtotalVal,
      discountValue,
      discountType,
      discountAmount: totalDiscount,
      total: totalVal,
      payMethod,
      cashReceived: cashVal,
      change: changeVal,
    });
  }, [cart, discountType, discountValue, appliedDp, cashReceived, payMethod, outletData?.name, activeCashier?.name, selectedCustomer?.name, receiptData, appliedPromo, tipInput, pointsInput, outletData?.point_value]);

  const skipBookingLookup = React.useRef(false);
  useEffect(() => {
    if (!selectedCustomer || !user?.outlet_id || activeBookingId || skipBookingLookup.current) return;
    let active = true;
    const today = new Date();
    const date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    supabase.from('bookings').select('id, dp_amount')
      .eq('outlet_id', user.outlet_id).eq('customer_id', selectedCustomer.id)
      .eq('booking_date', date).in('status', ['pending', 'confirmed'])
      .eq('dp_paid', true).gt('dp_amount', 0).order('created_at', { ascending: false }).limit(1)
      .then(({ data }) => {
        if (active && data?.length) {
          setActiveBookingId(data[0].id);
          setAppliedDp(Number(data[0].dp_amount || 0));
        }
      });
    return () => { active = false; };
  }, [selectedCustomer, user?.outlet_id, activeBookingId]);

  const visiblePosCategories = categories.filter((c) => {
    if (cat === 'all') return true;
    if (cat === 'product') return c.type === 'product';
    if (cat === 'service') return c.type === 'service';
    return c.type === 'service' && (c.target_gender === cat || c.target_gender === 'unisex');
  });

  const filteredItems = items.filter((item) => {
    if (query) return item.name.toLowerCase().includes(query.toLowerCase());
    if (cat === 'product' && item.type !== 'product') return false;
    if (cat === 'service' && item.type !== 'service') return false;
    if (cat === 'male' || cat === 'female' || cat === 'kids') {
      if (item.type !== 'service') return false;
      if ((item.target_gender || 'unisex') !== cat) return false;
    }
    if (posCategoryId !== 'all' && item.category_id !== posCategoryId) {
      return false;
    }
    return true;
  });

  const addToCart = (item: ProductService, chosenVariant?: ServiceVariant | null, chosenAddons?: ServiceAddon[]) => {
    // Jika layanan memiliki varian harga dan belum dipilih, buka modal pilih varian/add-on
    if (
      chosenVariant === undefined &&
      item.type === 'service' &&
      item.variants &&
      item.variants.length > 0
    ) {
      setVariantModalItem(item);
      setPickedPosVariant(item.variants[0]);
      setPickedPosAddons([]);
      return;
    }

    soundService.playCartAdd();
    let assignedEmp: Profile | null = null;
    if (item.type === 'service' || item.commission_value > 0) {
      assignedEmp = defaultStaffFor(item);
    }

    const addonsTotal = (chosenAddons || []).reduce((s, a) => s + a.price, 0);
    const effectivePrice = (chosenVariant ? chosenVariant.price : item.price) + addonsTotal;
    const suffixParts: string[] = [];
    if (chosenVariant) suffixParts.push(chosenVariant.name.split(' ')[0]);
    if (chosenAddons && chosenAddons.length > 0) {
      suffixParts.push(...chosenAddons.map((a) => a.name.replace(/^\+\s*/, '')));
    }
    const effectiveItem: ProductService =
      suffixParts.length > 0
        ? {
            ...item,
            name: `${item.name} (${suffixParts.join(' + ')})`,
            price: effectivePrice,
          }
        : item;

    setCart((prev) => {
      const idx = prev.findIndex(
        (c) => c.productService.id === effectiveItem.id && c.productService.name === effectiveItem.name
      );
      if (idx > -1) {
        const next = [...prev];
        next[idx] = { ...next[idx], quantity: next[idx].quantity + 1 };
        return next;
      }
      return [
        ...prev,
        {
          productService: effectiveItem,
          quantity: 1,
          selectedEmployee: assignedEmp,
          selectedVariant: chosenVariant || null,
          selectedAddons: chosenAddons || [],
        },
      ];
    });
  };

  const updateQty = (index: number, delta: number) => {
    if (delta > 0) soundService.playCartAdd();
    else soundService.playCartRemove();
    setCart((prev) => {
      const next = [...prev];
      next[index] = { ...next[index], quantity: next[index].quantity + delta };
      if (next[index].quantity <= 0) next.splice(index, 1);
      return next;
    });
  };

  const removeItem = (index: number) => {
    soundService.playCartRemove();
    setCart((prev) => { const n = [...prev]; n.splice(index, 1); return n; });
  };

  const subtotal = cart.reduce((s, i) => s + i.productService.price * i.quantity, 0);
  const discountAmt = discountType === 'percent'
    ? Math.round(subtotal * (Math.min(100, Math.max(0, discountValue)) / 100))
    : Math.min(subtotal, Math.max(0, discountValue));
  // Promo dihitung dari subtotal; poin ditukar sebagai potongan; tip dibayar di atas total.
  const promoDisc = promoDiscount(appliedPromo, subtotal);
  const pointValue = Number(outletData?.point_value || 0);
  const pointsMin = Math.max(1, Number(outletData?.points_min_redeem || 0));
  const customerPoints = Number(selectedCustomer?.loyalty_points || 0);
  const pointsCap = pointValue > 0 && selectedCustomer
    ? Math.max(0, Math.min(
        customerPoints,
        Math.floor((subtotal * Number(outletData?.points_max_pct ?? 100)) / 100 / pointValue),
        Math.floor(Math.max(0, subtotal - discountAmt - promoDisc) / pointValue),
      ))
    : 0;
  const pointsWanted = Math.floor(parseFloat(pointsInput) || 0);
  const pointsUse = pointsWanted >= pointsMin && pointsCap >= pointsMin ? Math.min(pointsWanted, pointsCap) : 0;
  const pointsDisc = pointsUse * pointValue;
  const totalDiscount = Math.min(subtotal, discountAmt + promoDisc + pointsDisc);
  // Pajak outlet dihitung dari belanja sesudah diskon; pajak di atas harga ikut ditagih.
  const taxInfo = computeTax(subtotal - totalDiscount, taxSettingsOf(outletData));
  const total = Math.max(0, subtotal - totalDiscount + taxInfo.added - appliedDp);
  const tipAmt = Math.max(0, Math.floor(parseFloat(tipInput) || 0));
  const cartEmployees = cart
    .map((i) => i.selectedEmployee)
    .filter((e, idx, all): e is Profile => !!e && all.findIndex((o) => o?.id === e.id) === idx);
  const tipEmployee = tipAmt > 0 ? (cartEmployees.find((e) => e.id === tipEmployeeId) || cartEmployees[0] || null) : null;
  // Yang ditagih ke pelanggan.
  const payable = total + tipAmt;
  const totalItems = cart.reduce((s, i) => s + i.quantity, 0);
  const splitRaw = splitOn ? Math.floor(parseFloat(splitAmount) || 0) : 0;
  const splitActive = splitOn && splitRaw > 0 && splitRaw < payable && splitMethod !== payMethod;
  const splitAmt = splitActive ? splitRaw : 0;
  const splitIsCash = splitActive && splitMethod === 'cash';
  // Bagian tagihan yang dibayar tunai lewat metode utama (dasar hitung kembalian).
  const cashDue = payMethod === 'cash' ? payable - splitAmt : 0;
  const showQris = payMethod === 'qris' || (splitActive && splitMethod === 'qris');
  const cashVal = parseFloat(cashReceived) || 0;
  const changeAmt = Math.max(0, cashVal - cashDue);
  const discountLabel = discountType === 'percent' ? `${discountValue}%` : formatRupiah(discountAmt);

  const isInCart = (id: string) => cart.some((c) => c.productService.id === id);

  const getCustomerBadge = (customerId: string) => {
    const visits = customerVisits[customerId] || 0;
    if (visits === 0) return { label: 'Baru', color: colors.textLight, icon: 'account-outline' };
    if (visits < 3) return { label: `${visits}x Kunjungan`, color: colors.textSecondary, icon: 'account-check-outline' };
    if (visits < 8) return { label: `⭐ Langganan (${visits}x)`, color: colors.accent, icon: 'star' };
    return { label: `👑 VIP (${visits}x)`, color: '#D97706', icon: 'crown-outline' };
  };

  const handleCheckout = () => {
    if (cart.length === 0 || !user?.outlet_id) return;

    if (splitOn && !splitActive) {
      soundService.playWarning();
      const message = 'Isi nominal metode kedua. Nominalnya harus lebih dari 0 dan kurang dari total tagihan.';
      if (Platform.OS === 'web' && typeof window !== 'undefined') window.alert(message);
      else Alert.alert('Bayar gabungan', message);
      return;
    }

    let finalCashVal = parseFloat(cashReceived) || 0;
    if (payMethod === 'cash') {
      if (!cashReceived || finalCashVal === 0) {
        finalCashVal = cashDue;
        setCashReceived(String(cashDue));
      }
      if (finalCashVal < cashDue) {
        soundService.playWarning();
        if (Platform.OS === 'web' && typeof window !== 'undefined') {
          window.alert(`Uang Kurang!\nBagian tunai: ${formatRupiah(cashDue)}\nUang diterima: ${formatRupiah(finalCashVal)}`);
        } else {
          Alert.alert('Uang Kurang', 'Jumlah uang yang diterima kurang dari total.');
        }
        return;
      }
    }

    // Tampilkan popup konfirmasi pembayaran
    setConfirmCheckoutOpen(true);
  };

  const executeCheckout = async () => {
    if (checkoutInProgress.current || syncInProgress.current || !cart.length || !user?.outlet_id) return;
    checkoutInProgress.current = true;

    const resolvedCart = cart.map((i) => {
      const defaultEmp = i.productService.type === 'service' && !i.selectedEmployee ? defaultStaffFor(i.productService) : null;
      return defaultEmp ? { ...i, selectedEmployee: defaultEmp } : i;
    });

    let finalCashVal = parseFloat(cashReceived) || 0;
    if (payMethod === 'cash') {
      if (!cashReceived || finalCashVal === 0) {
        finalCashVal = cashDue;
        setCashReceived(String(cashDue));
      }
    }

    setConfirmCheckoutOpen(false);
    setCheckoutLoading(true);

    try {
      const itemsPayload = resolvedCart.map((item) => {
        let comm = 0;
        if (item.selectedEmployee) {
          const r = Number(item.productService.commission_value || 0);
          if (r > 0) {
            comm = item.productService.commission_type === 'percentage'
              ? Math.round((item.productService.price * (r / 100)) * item.quantity)
              : r * item.quantity;
          } else if (item.productService.type === 'service') {
            const matPct = outletData?.material_deduction_pct ?? 30;
            const afterMat = item.productService.price * (1 - matPct / 100);
            const empPct = item.selectedEmployee.commission_percentage || 0;
            comm = Math.round(afterMat * (empPct / 100) * item.quantity);
          }
        }
        return {
          product_service_id: item.productService.id,
          quantity: item.quantity,
          price: item.productService.price,
          employee_id: item.selectedEmployee?.id || null,
          commission_amount: comm,
          variant_name: item.selectedVariant?.name || null,
          addons_selected: item.selectedAddons || [],
          item_notes: item.itemNote || null,
        };
      });

      const request = createCheckout({
        outlet_id: user.outlet_id,
        cashier_id: activeCashier?.id || user.id,
        customer_id: selectedCustomer?.id || null,
        total_amount: total,
        discount: totalDiscount,
        promo_code: promoDisc > 0 ? appliedPromo?.code : null,
        tip_amount: tipAmt,
        tip_employee_id: tipEmployee?.id || null,
        points_redeemed: pointsUse,
        payment_method: payMethod,
        cash_received: payMethod === 'cash' ? finalCashVal : (splitIsCash ? splitAmt : null),
        payments: splitActive
          ? [{ method: payMethod, amount: payable - splitAmt }, { method: splitMethod, amount: splitAmt }]
          : undefined,
        items: itemsPayload,
        active_booking_id: activeBookingId,
        applied_dp: activeBookingId ? appliedDp : undefined,
      });

      await offlineQueueService.enqueue(request);
      let txId = request.id;
      let invoiceNumber: string | null = null;
      let pointsEarned = 0;
      let isOffline = false;
      try {
        const result = await submitCheckout(request);
        txId = result.id;
        invoiceNumber = result.invoiceNumber;
        pointsEarned = result.pointsEarned;
      } catch (error) {
        if (error instanceof CheckoutError && !error.canRetryOffline) {
          await offlineQueueService.remove(request.id);
          throw error;
        }
        isOffline = true;
      }

      if (!isOffline) {
        // A failed local cleanup can be retried using the same server request ID.
        await offlineQueueService.remove(request.id).catch(error =>
          console.warn('Gagal membersihkan antrean transaksi:', error),
        );
      }

      // Mainkan efek suara lonceng kasir "Cha-Ching"
      soundService.playChaChing();

      setSheetOpen(false);
      const changeAmtVal = payMethod === 'cash' ? Math.max(0, finalCashVal - cashDue) : 0;
      const receiptObj = {
        id: isOffline ? `${txId} (OFFLINE)` : txId,
        isOffline,
        invoiceNumber,
        method: payMethod,
        payments: splitActive
          ? [{ method: payMethod, amount: payable - splitAmt }, { method: splitMethod, amount: splitAmt }]
          : [{ method: payMethod, amount: payable }],
        total,
        payable,
        deductions: [
          ...(promoDisc > 0 ? [{ label: `Promo (${appliedPromo?.code})`, amount: promoDisc }] : []),
          ...(pointsDisc > 0 ? [{ label: `Tukar ${pointsUse} poin`, amount: pointsDisc }] : []),
        ],
        taxLine: taxInfo.tax > 0 ? { label: taxInfo.label, amount: taxInfo.tax } : null,
        tipAmt,
        tipName: tipEmployee?.name || null,
        pointsEarned,
        subtotal,
        discountAmt,
        discountType,
        discountValue,
        discountLabel,
        appliedDp,
        cashReceived: payMethod === 'cash' ? finalCashVal : (splitIsCash ? splitAmt : 0),
        changeAmt: changeAmtVal,
        items: resolvedCart.map(i => ({
          name: i.productService.name,
          qty: i.quantity,
          price: i.productService.price,
          employee: i.selectedEmployee?.name || null,
          type: i.productService.type,
        })),
        customerName: selectedCustomer?.name || 'Pelanggan Umum',
        customerPhone: selectedCustomer?.phone || '',
        cashierName: activeCashier?.name || '-',
        outletName: outletData?.name || 'BarberEase POS',
        outletAddress: outletData?.address || '',
      };

      setReceiptData(receiptObj);
      if (selectedCustomer?.phone) {
        setWaPhone(selectedCustomer.phone);
      } else {
        setWaPhone('');
      }

      // Sync ke Layar Pembeli (CFD) -> Memunculkan layar sukses & review rating bintang/emoji
      cfdService.broadcast({
        status: 'success',
        outletId: user?.outlet_id || undefined,
        outletName: outletData?.name || 'BarberEase POS',
        cashierName: activeCashier?.name || 'Kasir',
        customerName: selectedCustomer?.name,
        items: resolvedCart.map(c => ({
          id: c.productService.id,
          name: c.productService.name,
          price: c.productService.price,
          quantity: c.quantity,
          type: c.productService.type,
          employeeName: c.selectedEmployee?.name,
        })),
        total: payable,
        payMethod,
        cashReceived: payMethod === 'cash' ? finalCashVal : (splitIsCash ? splitAmt : 0),
        change: changeAmtVal,
      });

      setPrinted(false);
      if (isOffline) {
        const message = 'Transaksi tersimpan di perangkat dan menunggu sinkronisasi. Struk dapat dicetak.';
        if (Platform.OS === 'web') window.alert(message);
        else Alert.alert('Transaksi Offline', message);
      }

      void AsyncStorage.getItem('@barberease_auto_print_receipt')
        .then(value => {
          if (value === 'true') setTimeout(() => { void printReceiptWithData(receiptObj); }, 500);
        })
        .catch(error => console.warn('Gagal membaca pengaturan cetak struk:', error));
    } catch (error) {
      soundService.playWarning();
      const message = error instanceof Error ? error.message : 'Gagal memproses transaksi.';
      if (Platform.OS === 'web') window.alert(message);
      else Alert.alert('Gagal', message);
    } finally {
      checkoutInProgress.current = false;
      setCheckoutLoading(false);
    }
  };

  const printReceiptWithData = async (rd: any) => {
    if (!rd) return;
    try {
      const paperSize = await AsyncStorage.getItem('@barberease_printer_paper_size');
      const maxWidth = paperSize === '80mm' ? '300px' : '220px';
      const fontSize = paperSize === '80mm' ? '12px' : '10px';
      const now = new Date();
      const dateStr = now.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
      const timeStr = now.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
      // Printer thermal Bluetooth (Android) bila sudah dipilih di Pengaturan.
      if (await printerService.isReady()) {
        const multi = rd.payments?.length > 1;
        await printerService.printReceipt({
          outletName: rd.outletName,
          outletAddress: rd.outletAddress,
          meta: [
            ['Tanggal', `${dateStr} ${timeStr}`],
            ['No', receiptNo(rd)],
            ['Kasir', rd.cashierName],
            ['Pelanggan', rd.customerName],
          ],
          items: rd.items.map((i: any) => ({
            name: i.name, qty: i.qty, total: formatRupiah(i.price * i.qty), note: i.employee,
          })),
          totals: [
            { label: 'Subtotal', value: formatRupiah(rd.subtotal) },
            ...(rd.discountAmt > 0 ? [{ label: `Diskon (${rd.discountLabel})`, value: `-${formatRupiah(rd.discountAmt)}` }] : []),
            ...(rd.deductions || []).map((d: any) => ({ label: d.label, value: `-${formatRupiah(d.amount)}` })),
            ...(rd.taxLine ? [{ label: rd.taxLine.label, value: formatRupiah(rd.taxLine.amount) }] : []),
            ...(rd.appliedDp > 0 ? [{ label: 'DP Booking', value: `-${formatRupiah(rd.appliedDp)}` }] : []),
            { label: 'TOTAL', value: formatRupiah(rd.total), bold: true },
            ...(rd.tipAmt > 0 ? [
              { label: tipLabel(rd), value: formatRupiah(rd.tipAmt) },
              { label: 'TOTAL BAYAR', value: formatRupiah(rd.payable), bold: true },
            ] : []),
          ],
          payments: [
            ...(multi
              ? rd.payments.map((p: any) => ({ label: methodLabel(p.method), value: formatRupiah(p.amount) }))
              : [{ label: 'Bayar', value: methodLabel(rd.method) }]),
            ...(rd.cashReceived > 0 ? [
              { label: 'Tunai diterima', value: formatRupiah(rd.cashReceived) },
              { label: 'Kembalian', value: formatRupiah(rd.changeAmt), bold: true },
            ] : []),
          ],
          footer: 'Terima kasih!',
        });
        setPrinted(true);
        return;
      }
      const rows = rd.items.map((i: any) =>
        `<tr><td>${i.name}${i.employee ? `<br><small>${i.employee}</small>` : ''}</td><td style="text-align:center">${i.qty}</td><td style="text-align:right">${formatRupiah(i.price * i.qty)}</td></tr>`
      ).join('');
      const cashSection = rd.cashReceived > 0
        ? `<tr><td>Tunai</td><td></td><td style="text-align:right">${formatRupiah(rd.cashReceived)}</td></tr><tr class="total"><td>Kembalian</td><td></td><td style="text-align:right">${formatRupiah(rd.changeAmt)}</td></tr>`
        : '';
      const html = `<html><head><meta charset="utf-8"/><style>body{font-family:monospace;font-size:${fontSize};padding:8px;max-width:${maxWidth};margin:0 auto}h2{text-align:center;margin:5px 0}.center{text-align:center}.line{border-top:1px dashed #000;margin:6px 0}table{width:100%;border-collapse:collapse}td{padding:2px 0}.total{font-weight:bold;font-size:13px}small{color:#666}</style></head><body><h2>${rd.outletName}</h2><p class="center">${rd.outletAddress}</p><div class="line"></div><p>${dateStr} ${timeStr}</p><p>Kasir: ${rd.cashierName}</p><p>Pelanggan: ${rd.customerName}</p><p>No: ${receiptNo(rd)}</p><div class="line"></div><table>${rows}</table><div class="line"></div><table><tr><td>Subtotal</td><td></td><td style="text-align:right">${formatRupiah(rd.subtotal)}</td></tr>${rd.discountAmt > 0 ? `<tr><td>Diskon (${rd.discountLabel})</td><td></td><td style="text-align:right">-${formatRupiah(rd.discountAmt)}</td></tr>` : ''}${(rd.deductions || []).map((d: any) => `<tr><td>${d.label}</td><td></td><td style="text-align:right">-${formatRupiah(d.amount)}</td></tr>`).join('')}${rd.taxLine ? `<tr><td>${rd.taxLine.label}</td><td></td><td style="text-align:right">${formatRupiah(rd.taxLine.amount)}</td></tr>` : ''}${rd.appliedDp > 0 ? `<tr><td>DP Booking</td><td></td><td style="text-align:right">-${formatRupiah(rd.appliedDp)}</td></tr>` : ''}<tr class="total"><td>TOTAL</td><td></td><td style="text-align:right">${formatRupiah(rd.total)}</td></tr>${rd.tipAmt > 0 ? `<tr><td>${tipLabel(rd)}</td><td></td><td style="text-align:right">${formatRupiah(rd.tipAmt)}</td></tr><tr class="total"><td>TOTAL BAYAR</td><td></td><td style="text-align:right">${formatRupiah(rd.payable)}</td></tr>` : ''}</table><div class="line"></div><table><tr><td>Bayar</td><td></td><td style="text-align:right">${payLabel(rd)}</td></tr>${cashSection}</table><div class="line"></div><p class="center">Terima Kasih!</p></body></html>`;
      if (Platform.OS === 'web') {
        await printHtmlOnWeb(html);
      } else {
        const { uri } = await Print.printToFileAsync({ html });
        await Sharing.shareAsync(uri, { UTI: '.pdf', mimeType: 'application/pdf' });
      }
      setPrinted(true);
    } catch (error) {
      Alert.alert('Gagal', error instanceof PrinterError ? error.message : 'Gagal mencetak struk.');
    }
  };

  const printReceipt = () => printReceiptWithData(receiptData);

  const sendWhatsAppReceipt = (targetPhone?: string) => {
    if (!receiptData) return;
    const rd = receiptData;
    const rawPhone = targetPhone || waPhone || rd.customerPhone;
    if (!rawPhone || !rawPhone.trim()) {
      setWaModalOpen(true);
      return;
    }

    const formatted = formatPhoneIntl(rawPhone);

    const now = new Date();
    const dateStr = now.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
    const timeStr = now.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });

    const itemRows = rd.items.map((i: any) =>
      `• *${i.name}* (x${i.qty}) : ${formatRupiah(i.price * i.qty)}${i.employee ? `\n   _Stylist: ${i.employee}_` : ''}`
    ).join('\n');

    const msg =
`💈 *${rd.outletName.toUpperCase()}*
${rd.outletAddress ? `📍 ${rd.outletAddress}\n` : ''}--------------------------------
*STRUK PEMBAYARAN*
No. Nota : ${receiptNo(rd)}
Tanggal  : ${dateStr} ${timeStr}
Kasir    : ${rd.cashierName}
Pelanggan: ${rd.customerName}
--------------------------------
${itemRows}
--------------------------------
Subtotal : ${formatRupiah(rd.subtotal)}
${rd.discountAmt > 0 ? `Diskon (${rd.discountLabel}) : -${formatRupiah(rd.discountAmt)}\n` : ''}${(rd.deductions || []).map((d: any) => `${d.label} : -${formatRupiah(d.amount)}\n`).join('')}${rd.taxLine ? `${rd.taxLine.label} : ${formatRupiah(rd.taxLine.amount)}\n` : ''}${rd.appliedDp > 0 ? `DP Terbayar : -${formatRupiah(rd.appliedDp)}\n` : ''}*TOTAL    : ${formatRupiah(rd.total)}*
${rd.tipAmt > 0 ? `${tipLabel(rd)} : ${formatRupiah(rd.tipAmt)}\n*TOTAL BAYAR : ${formatRupiah(rd.payable)}*\n` : ''}Metode   : ${payLabel(rd)}
${rd.cashReceived > 0 ? `Tunai    : ${formatRupiah(rd.cashReceived)}\nKembalian: ${formatRupiah(rd.changeAmt)}\n` : ''}--------------------------------
Terima kasih atas kunjungan Anda! 🙏💈`;

    const waUri = `whatsapp://send?phone=${formatted}&text=${encodeURIComponent(msg)}`;
    Linking.canOpenURL(waUri).then((can) => {
      if (can) {
        Linking.openURL(waUri);
      } else {
        Linking.openURL(`https://wa.me/${formatted}?text=${encodeURIComponent(msg)}`);
      }
    }).catch(() => {
      Linking.openURL(`https://wa.me/${formatted}?text=${encodeURIComponent(msg)}`);
    });
    setWaModalOpen(false);
  };

  const resetPOS = () => {
    skipBookingLookup.current = false;
    setCart([]);
    setAppliedDp(0);
    setActiveBookingId(null);
    setDiscountType('percent');
    setDiscountValue(0);
    setSelectedCustomer(null);
    setPayMethod('cash');
    setCashReceived('');
    setSplitOn(false);
    setSplitAmount('');
    setExtrasOpen(false);
    setAppliedPromo(null);
    setPromoInput('');
    setTipInput('');
    setTipEmployeeId(null);
    setPointsInput('');
    setQuery('');
    setCat('all');
    setReceiptData(null);
    setPrinted(false);
    setWaModalOpen(false);
    setWaPhone('');
    fetchData();
    cfdService.broadcast({
      status: 'idle',
      outletId: user?.outlet_id || undefined,
      outletName: outletData?.name || 'BarberEase POS',
      cashierName: activeCashier?.name || 'Kasir',
      items: [],
      subtotal: 0,
      total: 0,
    });
  };

  const methodLabel = (m: PayMethod) => {
    switch (m) {
      case 'cash': return 'Tunai';
      case 'qris': return 'QRIS';
      case 'transfer': return 'Transfer';
      case 'card': return 'Kartu/Debit';
    }
  };

  // Nomor faktur dari server; transaksi offline memakai potongan ID sampai tersinkron.
  const receiptNo = (rd: any) => rd.invoiceNumber || `#${String(rd.id).substring(0, 8).toUpperCase()}`;
  const payLabel = (rd: any) => rd.payments?.length > 1
    ? rd.payments.map((p: any) => `${methodLabel(p.method)} ${formatRupiah(p.amount)}`).join(' + ')
    : methodLabel(rd.method);

  const tipLabel = (rd: any) => (rd.tipName ? `Tip (${rd.tipName})` : 'Tip');

  const methodIcon = (m: PayMethod) => {
    switch (m) {
      case 'cash': return 'cash';
      case 'qris': return 'qrcode';
      case 'transfer': return 'bank-outline';
      case 'card': return 'credit-card-outline';
    }
  };

  const getItemVisual = (item: ProductService) => {
    if (item.type === 'product') {
      return { icon: 'package-variant-closed', color: '#10B981', bg: 'rgba(16,185,129,0.12)' };
    }
    const lower = item.name.toLowerCase();
    if (lower.includes('shave') || lower.includes('kumis') || lower.includes('jenggot') || lower.includes('cukur')) {
      return { icon: 'razor-double-edge', color: '#F59E0B', bg: 'rgba(245,158,11,0.12)' };
    }
    if (lower.includes('warna') || lower.includes('color') || lower.includes('semir') || lower.includes('bleach')) {
      return { icon: 'palette-outline', color: '#8B5CF6', bg: 'rgba(139,92,246,0.12)' };
    }
    if (lower.includes('pijat') || lower.includes('massage') || lower.includes('spa')) {
      return { icon: 'spa-outline', color: '#EC4899', bg: 'rgba(236,72,153,0.12)' };
    }
    if (lower.includes('creambath') || lower.includes('cuci') || lower.includes('shampoo')) {
      return { icon: 'shower-head', color: '#06B6D4', bg: 'rgba(6,182,212,0.12)' };
    }
    return { icon: 'content-cut', color: '#D97706', bg: 'rgba(217,119,6,0.12)' };
  };

  // ─── Render helpers ───

  const renderCatalogItem = ({ item }: { item: ProductService }) => {
    const inCart = isInCart(item.id);
    const disabled = item.type === 'product' && item.stock <= 0;
    const isLowStock = item.type === 'product' && item.stock > 0 && item.stock <= 5;
    const visual = getItemVisual(item);
    const gMeta = getGenderMeta(item.target_gender);
    const catObj = categories.find((c) => c.id === item.category_id);
    const hasVariants = item.variants && item.variants.length > 0;

    if (isTablet) {
      return (
        <TouchableOpacity
          style={[
            s.tabletCard,
            {
              backgroundColor: colors.surface,
              borderColor: inCart ? colors.accent : colors.borderSubtle,
              borderWidth: inCart ? 1.5 : 1,
            },
          ]}
          activeOpacity={0.7}
          onPress={() => !disabled && addToCart(item)}
          disabled={disabled}
        >
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 8 }}>
            {item.image_url ? (
              <Image
                source={{ uri: item.image_url }}
                style={{ width: 52, height: 52, borderRadius: 14, backgroundColor: colors.fill }}
              />
            ) : (
              <IconTile
                icon={visual.icon}
                size={22}
                tileSize={46}
                radius={14}
                color={visual.color}
                bg={visual.bg}
              />
            )}
            <View style={{ alignItems: 'flex-end', gap: 4 }}>
              <View style={[s.addIndicator, inCart ? { backgroundColor: colors.accent } : { backgroundColor: colors.fill }]}>
                <MaterialCommunityIcons name={inCart ? 'check' : 'plus'} size={16} color={inCart ? '#FFFFFF' : colors.text} />
              </View>
              <View
                style={{
                  backgroundColor: item.type === 'product' ? colors.warningLight : gMeta.bg,
                  paddingHorizontal: 6,
                  paddingVertical: 2,
                  borderRadius: 5,
                }}
              >
                <Text
                  style={{
                    fontSize: 9,
                    fontFamily: FONTS.sansBold,
                    color: item.type === 'product' ? colors.warningInk : gMeta.color,
                  }}
                >
                  {item.type === 'product' ? 'PRODUK' : gMeta.shortLabel.toUpperCase()}
                </Text>
              </View>
            </View>
          </View>

          {catObj ? (
            <Text style={{ fontSize: 10, color: colors.textSecondary, marginBottom: 2 }} numberOfLines={1}>
              {catObj.name}
            </Text>
          ) : null}

          <Text style={[TYPE.body, { color: disabled ? colors.textLight : colors.text }]} numberOfLines={2}>{item.name}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 4, flexWrap: 'wrap', gap: 6 }}>
            <Text style={[TYPE.monoBody, { color: colors.numberInk }]}>{formatRupiah(item.price)}</Text>
            {item.type === 'service' && item.duration ? (
              <Text style={[TYPE.label, { color: colors.textLight }]}>{item.duration} mnt</Text>
            ) : null}
            {hasVariants ? (
              <View style={{ backgroundColor: '#EEF2FF', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 5 }}>
                <Text style={{ fontSize: 9, fontFamily: FONTS.sansBold, color: '#4F46E5' }}>
                  {item.variants!.length} Varian
                </Text>
              </View>
            ) : null}
          </View>
          {item.type === 'product' && (
            <Text
              style={[
                TYPE.label,
                {
                  color: disabled ? colors.error : isLowStock ? colors.warningInk : colors.textLight,
                  marginTop: 2,
                },
              ]}
            >
              {disabled ? 'Stok Habis' : isLowStock ? `⚠️ Sisa ${item.stock}` : `Stok ${item.stock}`}
            </Text>
          )}
        </TouchableOpacity>
      );
    }

    return (
      <View
        style={[
          s.phoneRow,
          {
            backgroundColor: colors.surface,
            borderColor: inCart ? colors.accent : colors.borderSubtle,
            borderWidth: inCart ? 1.5 : 1,
          },
        ]}
      >
        {item.image_url ? (
          <Image
            source={{ uri: item.image_url }}
            style={{ width: 46, height: 46, borderRadius: 14, backgroundColor: colors.fill }}
          />
        ) : (
          <IconTile
            icon={visual.icon}
            size={22}
            tileSize={46}
            radius={14}
            color={visual.color}
            bg={visual.bg}
          />
        )}
        <View style={s.itemInfo}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginBottom: 2 }}>
            <View
              style={{
                backgroundColor: item.type === 'product' ? colors.warningLight : gMeta.bg,
                paddingHorizontal: 5,
                paddingVertical: 1,
                borderRadius: 4,
              }}
            >
              <Text
                style={{
                  fontSize: 9,
                  fontFamily: FONTS.sansBold,
                  color: item.type === 'product' ? colors.warningInk : gMeta.color,
                }}
              >
                {item.type === 'product' ? 'PRODUK' : gMeta.shortLabel.toUpperCase()}
              </Text>
            </View>
            {catObj ? (
              <Text style={{ fontSize: 10, color: colors.textSecondary }} numberOfLines={1}>
                • {catObj.name}
              </Text>
            ) : null}
          </View>
          <Text style={[TYPE.body, { color: disabled ? colors.textLight : colors.text }]} numberOfLines={1}>{item.name}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Text style={[TYPE.monoSm, { color: colors.numberInk }]}>{formatRupiah(item.price)}</Text>
            {item.type === 'service' && item.duration ? (
              <Text style={[TYPE.label, { color: colors.textLight }]}>{item.duration} mnt</Text>
            ) : item.type === 'product' ? (
              <Text
                style={[
                  TYPE.label,
                  {
                    color: disabled ? colors.error : isLowStock ? colors.warningInk : colors.textLight,
                  },
                ]}
              >
                {disabled ? 'Habis' : isLowStock ? `⚠️ sisa ${item.stock}` : `stok ${item.stock}`}
              </Text>
            ) : null}
            {hasVariants ? (
              <View style={{ backgroundColor: '#EEF2FF', paddingHorizontal: 5, paddingVertical: 1, borderRadius: 4 }}>
                <Text style={{ fontSize: 9, fontFamily: FONTS.sansBold, color: '#4F46E5' }}>
                  {item.variants!.length} Varian
                </Text>
              </View>
            ) : null}
          </View>
        </View>
        <TouchableOpacity
          style={[s.addBtn, inCart ? { backgroundColor: colors.accent } : { backgroundColor: colors.fill }]}
          onPress={() => !disabled && addToCart(item)}
          disabled={disabled}
          activeOpacity={0.7}
        >
          <MaterialCommunityIcons name={inCart ? 'check' : 'plus'} size={18} color={inCart ? '#FFFFFF' : colors.text} />
        </TouchableOpacity>
      </View>
    );
  };

  const renderPayMethodBtn = (m: PayMethod) => {
    const active = payMethod === m;
    return (
      <TouchableOpacity
        key={m}
        style={[
          s.payMethodCard,
          active
            ? { backgroundColor: colors.accentLight, borderColor: colors.accent, borderWidth: 1.5 }
            : { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1 },
        ]}
        onPress={() => {
          setPayMethod(m);
          if (m === splitMethod) setSplitMethod(m === 'cash' ? 'qris' : 'cash');
        }}
        activeOpacity={0.7}
      >
        <MaterialCommunityIcons name={methodIcon(m)} size={20} color={active ? colors.accentDark : colors.text} />
        <Text style={[TYPE.monoXs, { color: active ? colors.accentDark : colors.text, marginTop: 4, textAlign: 'center' }]} numberOfLines={1}>{methodLabel(m)}</Text>
      </TouchableOpacity>
    );
  };

  const renderSplitSection = () => {
    if (cart.length === 0 || payable <= 0) return null;
    if (!splitOn) {
      return (
        <TouchableOpacity
          style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6 }}
          onPress={() => { setSplitMethod(payMethod === 'cash' ? 'qris' : 'cash'); setSplitOn(true); }}
          activeOpacity={0.7}
        >
          <MaterialCommunityIcons name="call-split" size={16} color={colors.accent} />
          <Text style={[TYPE.label, { color: colors.accent }]}>Bayar dengan dua metode</Text>
        </TouchableOpacity>
      );
    }
    return (
      <View style={{ borderWidth: 1, borderColor: colors.borderSubtle, borderRadius: 12, padding: 10, backgroundColor: colors.fill }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
          <Text style={[TYPE.overline, { color: colors.textSecondary }]}>METODE KEDUA</Text>
          <TouchableOpacity onPress={() => { setSplitOn(false); setSplitAmount(''); }} hitSlop={8}>
            <MaterialCommunityIcons name="close" size={16} color={colors.textLight} />
          </TouchableOpacity>
        </View>
        <View style={{ flexDirection: 'row', gap: 6, marginBottom: 8 }}>
          {(['cash', 'qris', 'transfer', 'card'] as PayMethod[]).filter(m => m !== payMethod).map(m => {
            const active = splitMethod === m;
            return (
              <TouchableOpacity
                key={m}
                style={[s.denomBtn, { backgroundColor: active ? colors.text : colors.surface }]}
                onPress={() => setSplitMethod(m)}
              >
                <Text style={[TYPE.label, { color: active ? '#FFFFFF' : colors.text }]}>{methodLabel(m)}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
        <RNTextInput
          value={splitAmount}
          onChangeText={(v) => setSplitAmount(v.replace(/[^0-9]/g, ''))}
          placeholder={`Nominal ${methodLabel(splitMethod)}`}
          placeholderTextColor={colors.textLight}
          keyboardType="number-pad"
          style={[s.cashInput, { borderColor: colors.border, backgroundColor: colors.surface, color: colors.text, fontFamily: FONTS.mono, paddingVertical: 10, fontSize: 14 }]}
        />
        <Text style={[TYPE.monoXs, { color: splitActive ? colors.textSecondary : colors.textLight, marginTop: 8 }]}>
          {splitActive
            ? `${methodLabel(payMethod)} ${formatRupiah(payable - splitAmt)} + ${methodLabel(splitMethod)} ${formatRupiah(splitAmt)}`
            : `Isi nominal di bawah ${formatRupiah(payable)}. Sisanya dibayar ${methodLabel(payMethod)}.`}
        </Text>
      </View>
    );
  };

  const applyPromo = (code?: string) => {
    const target = (code || promoInput).trim().toUpperCase();
    if (!target) return;
    const found = promos.find((p) => p.is_active && p.code.toUpperCase() === target);
    if (!found) {
      const message = `Kode promo ${target} tidak ditemukan atau tidak aktif.`;
      if (Platform.OS === 'web' && typeof window !== 'undefined') window.alert(message);
      else Alert.alert('Promo', message);
      return;
    }
    setAppliedPromo(found);
    setPromoInput('');
  };

  const renderExtraRows = () => (
    <>
      {promoDisc > 0 && (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
          <Text style={[TYPE.bodyMuted, { color: colors.textSecondary }]}>Promo ({appliedPromo?.code})</Text>
          <Text style={[TYPE.monoSm, { color: colors.error }]}>-{formatRupiah(promoDisc)}</Text>
        </View>
      )}
      {pointsDisc > 0 && (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
          <Text style={[TYPE.bodyMuted, { color: colors.textSecondary }]}>Tukar {pointsUse} poin</Text>
          <Text style={[TYPE.monoSm, { color: colors.error }]}>-{formatRupiah(pointsDisc)}</Text>
        </View>
      )}
      {taxInfo.tax > 0 && (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
          <Text style={[TYPE.bodyMuted, { color: colors.textSecondary }]}>{taxInfo.label}</Text>
          <Text style={[TYPE.monoSm, { color: colors.numberInk }]}>{taxInfo.added > 0 ? '+' : ''}{formatRupiah(taxInfo.tax)}</Text>
        </View>
      )}
      {tipAmt > 0 && (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
          <Text style={[TYPE.bodyMuted, { color: colors.textSecondary }]}>Tip{tipEmployee ? ` (${tipEmployee.name})` : ''}</Text>
          <Text style={[TYPE.monoSm, { color: colors.numberInk }]}>+{formatRupiah(tipAmt)}</Text>
        </View>
      )}
    </>
  );

  const renderExtrasSection = () => {
    if (cart.length === 0) return null;
    const activePromos = promos.filter((p) => p.is_active);
    const canRedeem = pointValue > 0 && !!selectedCustomer;
    const inputStyle = [s.cashInput, { borderColor: colors.border, backgroundColor: colors.surface, color: colors.text, fontFamily: FONTS.mono, paddingVertical: 10, fontSize: 14 }];
    if (!extrasOpen) {
      const used = [promoDisc > 0 && 'promo', tipAmt > 0 && 'tip', pointsUse > 0 && 'poin'].filter(Boolean).join(', ');
      return (
        <TouchableOpacity
          style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6 }}
          onPress={() => setExtrasOpen(true)}
          activeOpacity={0.7}
        >
          <MaterialCommunityIcons name="ticket-percent-outline" size={16} color={colors.accent} />
          <Text style={[TYPE.label, { color: colors.accent }]}>
            {used ? `Promo, tip, poin (terpakai: ${used})` : 'Promo, tip, poin'}
          </Text>
        </TouchableOpacity>
      );
    }
    return (
      <View style={{ borderWidth: 1, borderColor: colors.borderSubtle, borderRadius: 12, padding: 10, backgroundColor: colors.fill }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
          <Text style={[TYPE.overline, { color: colors.textSecondary }]}>PROMO</Text>
          <TouchableOpacity onPress={() => setExtrasOpen(false)} hitSlop={8}>
            <MaterialCommunityIcons name="chevron-up" size={18} color={colors.textLight} />
          </TouchableOpacity>
        </View>
        {appliedPromo ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <View style={{ flex: 1 }}>
              <Text style={[TYPE.labelBold, { color: colors.text }]}>{appliedPromo.code} · {appliedPromo.title}</Text>
              <Text style={[TYPE.monoXs, { color: promoDisc > 0 ? colors.textSecondary : colors.error, marginTop: 2 }]}>
                {promoDisc > 0
                  ? `Potongan ${formatRupiah(promoDisc)}`
                  : `Belum berlaku: minimal belanja ${formatRupiah(appliedPromo.min_order)}`}
              </Text>
            </View>
            <TouchableOpacity onPress={() => setAppliedPromo(null)} hitSlop={8}>
              <MaterialCommunityIcons name="close-circle" size={18} color={colors.textLight} />
            </TouchableOpacity>
          </View>
        ) : (
          <>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              <RNTextInput
                value={promoInput}
                onChangeText={(v) => setPromoInput(v.toUpperCase())}
                placeholder="Kode promo"
                placeholderTextColor={colors.textLight}
                autoCapitalize="characters"
                style={[inputStyle, { flex: 1 }]}
              />
              <TouchableOpacity style={[s.denomBtn, { backgroundColor: colors.text, justifyContent: 'center' }]} onPress={() => applyPromo()}>
                <Text style={[TYPE.label, { color: '#FFFFFF' }]}>Pakai</Text>
              </TouchableOpacity>
            </View>
            {activePromos.length > 0 && (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                {activePromos.slice(0, 6).map((p) => (
                  <TouchableOpacity key={p.id} style={[s.denomBtn, { backgroundColor: colors.surface }]} onPress={() => applyPromo(p.code)}>
                    <Text style={[TYPE.monoXs, { color: colors.text }]}>{p.code}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}
          </>
        )}

        <Text style={[TYPE.overline, { color: colors.textSecondary, marginTop: 12, marginBottom: 8 }]}>TIP</Text>
        <RNTextInput
          value={tipInput}
          onChangeText={(v) => setTipInput(v.replace(/[^0-9]/g, ''))}
          placeholder="Nominal tip (dibayar di atas total)"
          placeholderTextColor={colors.textLight}
          keyboardType="number-pad"
          style={inputStyle}
        />
        {tipAmt > 0 && cartEmployees.length > 1 && (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
            {cartEmployees.map((e) => {
              const active = tipEmployee?.id === e.id;
              return (
                <TouchableOpacity key={e.id} style={[s.denomBtn, { backgroundColor: active ? colors.text : colors.surface }]} onPress={() => setTipEmployeeId(e.id)}>
                  <Text style={[TYPE.label, { color: active ? '#FFFFFF' : colors.text }]}>{e.name}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        )}
        {tipAmt > 0 && (
          <Text style={[TYPE.monoXs, { color: colors.textSecondary, marginTop: 6 }]}>
            {tipEmployee ? `Tip untuk ${tipEmployee.name}` : 'Tip tanpa penerima (belum ada barber di keranjang)'}
          </Text>
        )}

        {canRedeem && (
          <>
            <Text style={[TYPE.overline, { color: colors.textSecondary, marginTop: 12, marginBottom: 8 }]}>TUKAR POIN</Text>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              <RNTextInput
                value={pointsInput}
                onChangeText={(v) => setPointsInput(v.replace(/[^0-9]/g, ''))}
                placeholder={`Maks ${pointsCap} poin`}
                placeholderTextColor={colors.textLight}
                keyboardType="number-pad"
                style={[inputStyle, { flex: 1 }]}
              />
              <TouchableOpacity
                style={[s.denomBtn, { backgroundColor: colors.surface, justifyContent: 'center' }]}
                onPress={() => setPointsInput(pointsCap >= pointsMin ? String(pointsCap) : '')}
              >
                <Text style={[TYPE.label, { color: colors.text }]}>Maks</Text>
              </TouchableOpacity>
            </View>
            <Text style={[TYPE.monoXs, { color: colors.textSecondary, marginTop: 6 }]}>
              {pointsUse > 0
                ? `${pointsUse} poin = potongan ${formatRupiah(pointsDisc)}`
                : `${selectedCustomer?.name} punya ${customerPoints} poin. 1 poin = ${formatRupiah(pointValue)}${pointsMin > 1 ? `, minimal tukar ${pointsMin}` : ''}.`}
            </Text>
          </>
        )}
      </View>
    );
  };

  const renderDiscountSection = () => {
    const isCustom = discountValue > 0 && (discountType === 'nominal' || ![5, 10, 20].includes(discountValue));
    return (
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
        {[0, 5, 10, 20].map((pct) => {
          const active = !isCustom && discountType === 'percent' && discountValue === pct;
          const label = pct === 0 ? 'Tanpa' : `${pct}%`;
          return (
            <TouchableOpacity
              key={`disc-${pct}`}
              style={[
                s.discChip,
                active ? { backgroundColor: colors.text } : { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.borderSubtle },
              ]}
              onPress={() => {
                setDiscountType('percent');
                setDiscountValue(pct);
              }}
              activeOpacity={0.7}
            >
              <Text style={[TYPE.labelSemiBold, { color: active ? '#FFFFFF' : colors.text }]}>{label}</Text>
            </TouchableOpacity>
          );
        })}
        <TouchableOpacity
          style={[
            s.discChip,
            isCustom
              ? { backgroundColor: colors.accent }
              : { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.borderSubtle },
          ]}
          onPress={() => {
            setCustomDiscountType(discountType);
            setCustomDiscountInput(discountValue > 0 ? String(discountValue) : '');
            setCustomDiscountOpen(true);
          }}
          activeOpacity={0.7}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <MaterialCommunityIcons
              name="tune-variant"
              size={13}
              color={isCustom ? '#FFFFFF' : colors.text}
            />
            <Text style={[TYPE.labelSemiBold, { color: isCustom ? '#FFFFFF' : colors.text }]}>
              {isCustom
                ? `Kustom (${discountLabel})`
                : 'Kustom...'}
            </Text>
          </View>
        </TouchableOpacity>
      </View>
    );
  };

  // ─── Phone floating cart bar ───
  const renderCartBar = () => {
    if (isTablet || cart.length === 0) return null;
    return (
      <TouchableOpacity
        style={[s.cartBar, { backgroundColor: colors.text }]}
        activeOpacity={0.85}
        onPress={() => setSheetOpen(true)}
      >
        <View style={s.cartBadge}>
          <Text style={[TYPE.monoBody, { color: '#FFFFFF' }]}>{totalItems}</Text>
        </View>
        <View style={{ flex: 1, marginLeft: 12 }}>
          <Text style={[{ fontSize: 12, fontWeight: '500', fontFamily: FONTS.sansMedium }, { color: colors.textLight }]}>Total</Text>
          <Text style={[{ fontSize: 17, fontWeight: '600', fontFamily: FONTS.monoSemiBold }, { color: '#FFFFFF' }]}>{formatRupiah(payable)}</Text>
        </View>
        <View style={[s.payBarBtn, { backgroundColor: colors.accent }]}>
          <Text style={[TYPE.body, { color: '#FFFFFF' }]}>Bayar</Text>
        </View>
      </TouchableOpacity>
    );
  };

  // ─── Tablet order panel ───
  const renderOrderPanel = () => {
    const panelWidth = Math.min(360, Math.max(280, windowWidth * 0.38));
    return (
      <View style={[s.orderPanel, { width: panelWidth, backgroundColor: colors.surface, borderLeftColor: colors.borderSubtle }]}>
      <BarberPoleStripe height={4} />
      <View style={[s.orderHeader, { borderBottomColor: colors.divider }]}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={[TYPE.h4, { color: colors.text }]}>Keranjang Pesanan</Text>
          <View style={{ backgroundColor: colors.fill, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 }}>
            <Text style={[TYPE.monoXs, { color: colors.accent, fontWeight: '700' }]}>KURSI AKTIF</Text>
          </View>
        </View>
        <TouchableOpacity
          style={[s.custCard, { backgroundColor: colors.background }]}
          onPress={() => setCustPickerOpen(true)}
          activeOpacity={0.7}
        >
          <View style={[s.custAvatar, { backgroundColor: colors.text }]}>
            <Text style={{ fontSize: 12, fontWeight: '700', color: colors.surface, fontFamily: FONTS.sansBold }}>
              {(selectedCustomer?.name || 'U')[0].toUpperCase()}
            </Text>
          </View>
          <View style={{ flex: 1, marginLeft: 8 }}>
            <Text style={[TYPE.bodyMuted, { color: colors.text, fontWeight: '600' }]}>{selectedCustomer?.name || 'Pelanggan Umum'}</Text>
            {selectedCustomer ? (
              <View style={{ marginTop: 2 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  {(selectedCustomer.member_card_id || selectedCustomer.member_code) ? (
                    <Text style={[TYPE.monoXs, { color: colors.accent, fontWeight: '700' }]}>
                      [{selectedCustomer.member_card_id || selectedCustomer.member_code}]
                    </Text>
                  ) : null}
                  {selectedCustomer.phone ? (
                    <Text style={[TYPE.monoXs, { color: colors.textLight }]}>{selectedCustomer.phone}</Text>
                  ) : null}
                  <Text style={[TYPE.monoXs, { color: getCustomerBadge(selectedCustomer.id).color, fontWeight: '600' }]}>
                    {selectedCustomer.phone ? '• ' : ''}{getCustomerBadge(selectedCustomer.id).label}
                  </Text>
                </View>
                {selectedCustomer.haircut_notes ? (
                  <View style={{ backgroundColor: colors.accentLight, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, marginTop: 4, alignSelf: 'flex-start' }}>
                    <Text style={{ fontSize: 10, color: colors.accent, fontFamily: FONTS.sansMedium }} numberOfLines={2}>
                      ✂️ {selectedCustomer.haircut_notes}
                    </Text>
                  </View>
                ) : null}
              </View>
            ) : null}
          </View>
          <MaterialCommunityIcons name="swap-horizontal" size={20} color={colors.textLight} />
        </TouchableOpacity>
      </View>

      <ScrollView style={s.orderBody} contentContainerStyle={{ paddingVertical: 16, paddingHorizontal: 20 }}>
        {cart.length === 0 ? (
          <EmptyState
            icon="shopping-outline"
            title="Pesanan Kosong"
            message="Ketuk item di katalog untuk menambahkan pesanan cukur atau produk"
          />
        ) : (
          cart.map((item, idx) => (
            <View key={idx} style={[s.orderItem, { borderBottomColor: colors.divider }]}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 8 }}>
                <Text style={[TYPE.body, { color: colors.text, flex: 1 }]} numberOfLines={1}>{item.productService.name}</Text>
                <Text style={[TYPE.monoBody, { color: colors.numberInk }]}>{formatRupiah(item.productService.price * item.quantity)}</Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <TouchableOpacity
                    style={[s.stepBtn36, { borderColor: colors.border }]}
                    onPress={() => updateQty(idx, -1)}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <MaterialCommunityIcons name="minus" size={16} color={colors.text} />
                  </TouchableOpacity>
                  <Text style={[TYPE.monoBody, { color: colors.numberInk, marginHorizontal: 12 }]}>{item.quantity}</Text>
                  <TouchableOpacity
                    style={[s.stepBtn36, { backgroundColor: colors.text }]}
                    onPress={() => updateQty(idx, 1)}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <MaterialCommunityIcons name="plus" size={16} color="#FFFFFF" />
                  </TouchableOpacity>
                </View>
                <TouchableOpacity onPress={() => removeItem(idx)}>
                  <Text style={[TYPE.labelSemiBold, { color: colors.error }]}>Hapus</Text>
                </TouchableOpacity>
              </View>
              {(item.productService.type === 'service' || item.productService.commission_value > 0) && employees.length > 0 && (
                <View style={[s.capsterBox, { backgroundColor: colors.fill, borderColor: colors.borderSubtle }]}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                      <MaterialCommunityIcons name="content-cut" size={12} color={colors.accent} />
                      <Text style={[TYPE.monoXs, { color: colors.textSecondary, fontWeight: '700' }]}>
                        CAPSTER:
                      </Text>
                    </View>
                    <Text style={[TYPE.monoXs, { color: item.selectedEmployee ? colors.accent : colors.error, fontWeight: '700' }]}>
                      {item.selectedEmployee ? `${item.selectedEmployee.name} ✓` : 'Wajib Dipilih'}
                    </Text>
                  </View>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    {staffFor(item.productService).map((emp) => {
                      const isSelected = item.selectedEmployee?.id === emp.id;
                      return (
                        <TouchableOpacity
                          key={emp.id}
                          style={[
                            s.capsterChip,
                            isSelected
                              ? { backgroundColor: colors.accent, borderColor: colors.accent }
                              : { backgroundColor: colors.surface, borderColor: colors.borderSubtle },
                          ]}
                          onPress={() => {
                            const next = [...cart];
                            next[idx] = { ...next[idx], selectedEmployee: emp };
                            setCart(next);
                          }}
                          activeOpacity={0.7}
                        >
                          <MaterialCommunityIcons
                            name={isSelected ? 'check-circle' : 'account-outline'}
                            size={12}
                            color={isSelected ? '#FFFFFF' : colors.textLight}
                          />
                          <Text
                            style={[
                              TYPE.labelSemiBold,
                              {
                                color: isSelected ? '#FFFFFF' : colors.text,
                                fontSize: 11,
                              },
                            ]}
                          >
                            {emp.name}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              )}
            </View>
          ))
        )}
      </ScrollView>

      <View style={[s.orderFooter, { borderTopColor: colors.divider, backgroundColor: colors.surface }]}>
        <ScrollView
          showsVerticalScrollIndicator={false}
          style={{ maxHeight: 420 }}
          contentContainerStyle={{ paddingBottom: 2 }}
        >
          <View style={{ flexDirection: 'row', gap: 6, marginBottom: 8 }}>
            {(['cash', 'qris', 'transfer', 'card'] as PayMethod[]).map(renderPayMethodBtn)}
          </View>
          <View style={{ marginBottom: 12 }}>
            {renderSplitSection()}
          </View>
          <View style={{ marginBottom: 12 }}>
            {renderDiscountSection()}
          </View>
          <View style={{ marginBottom: 12 }}>
            {renderExtrasSection()}
          </View>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
            <Text style={[TYPE.bodyMuted, { color: colors.textSecondary }]}>{totalItems} item</Text>
            <Text style={[TYPE.monoSm, { color: colors.numberInk }]}>{formatRupiah(subtotal)}</Text>
          </View>
          {discountAmt > 0 && (
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
              <Text style={[TYPE.bodyMuted, { color: colors.textSecondary }]}>Diskon ({discountLabel})</Text>
              <Text style={[TYPE.monoSm, { color: colors.error }]}>-{formatRupiah(discountAmt)}</Text>
            </View>
          )}
          {renderExtraRows()}
          {appliedDp > 0 && (
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Text style={[TYPE.bodyMuted, { color: colors.accent }]}>DP Terbayar</Text>
                <TouchableOpacity onPress={() => { skipBookingLookup.current = true; setAppliedDp(0); setActiveBookingId(null); }} style={{ marginLeft: 6 }}>
                  <MaterialCommunityIcons name="close-circle" size={16} color={colors.textLight} />
                </TouchableOpacity>
              </View>
              <Text style={[TYPE.monoSm, { color: colors.accent }]}>-{formatRupiah(appliedDp)}</Text>
            </View>
          )}
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 8, marginBottom: 10 }}>
            <Text style={[TYPE.cardTitle, { color: colors.text }]}>Total</Text>
            <Text style={[{ fontSize: 24, fontWeight: '600', fontFamily: FONTS.monoSemiBold }, { color: colors.numberInk }]}>{formatRupiah(payable)}</Text>
          </View>

          {/* Cash denomination section */}
          {payMethod === 'cash' && cart.length > 0 && (
            <View style={{ marginBottom: 10 }}>
              <RNTextInput
                value={cashReceived}
                onChangeText={setCashReceived}
                placeholder="Uang diterima"
                placeholderTextColor={colors.textLight}
                keyboardType="number-pad"
                style={[s.cashInput, { borderColor: colors.border, color: colors.text, fontFamily: FONTS.mono, paddingVertical: 10, fontSize: 14 }]}
              />
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                <TouchableOpacity
                  style={[s.denomBtn, { backgroundColor: colors.accent }]}
                  onPress={() => setCashReceived(String(cashDue))}
                >
                  <Text style={[TYPE.label, { color: '#FFFFFF' }]}>Uang Pas</Text>
                </TouchableOpacity>
                {DENOMINATIONS.filter(d => d >= cashDue).slice(0, 3).map(d => (
                  <TouchableOpacity
                    key={d}
                    style={[s.denomBtn, { backgroundColor: String(d) === cashReceived ? colors.text : colors.fill }]}
                    onPress={() => setCashReceived(String(d))}
                  >
                    <Text style={[TYPE.monoXs, { color: String(d) === cashReceived ? '#FFFFFF' : colors.text }]}>{formatRupiah(d)}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              {cashVal >= cashDue && cashDue > 0 ? (
                <View style={[s.changeHeroBox, { backgroundColor: colors.successLight, borderColor: colors.success, borderWidth: 1.5 }]}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <MaterialCommunityIcons name="cash-check" size={20} color={colors.successInk} />
                    <Text style={[TYPE.labelSemiBold, { color: colors.successInk, textTransform: 'uppercase', letterSpacing: 0.5 }]}>Kembalian Pelanggan</Text>
                  </View>
                  <Text style={[{ fontSize: 24, fontWeight: '700', fontFamily: FONTS.monoSemiBold, color: colors.successInk, marginTop: 4 }]}>
                    {formatRupiah(changeAmt)}
                  </Text>
                </View>
              ) : cashVal > 0 && cashVal < cashDue ? (
                <View style={[s.changeHeroBox, { backgroundColor: colors.errorLight, borderColor: colors.error, borderWidth: 1 }]}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <MaterialCommunityIcons name="alert-circle-outline" size={18} color={colors.error} />
                    <Text style={[TYPE.labelSemiBold, { color: colors.error }]}>Uang Belum Cukup</Text>
                  </View>
                  <Text style={[{ fontSize: 16, fontWeight: '700', fontFamily: FONTS.monoSemiBold, color: colors.error, marginTop: 2 }]}>
                    Kurang {formatRupiah(cashDue - cashVal)}
                  </Text>
                </View>
              ) : null}
            </View>
          )}

          {/* QRIS inline for tablet */}
          {showQris && cart.length > 0 && outletData?.qris_data && (
            <View style={{ alignItems: 'center', marginBottom: 10, paddingVertical: 8 }}>
              <View style={{ backgroundColor: '#FFFFFF', padding: 12, borderRadius: 12, borderWidth: 1, borderColor: colors.borderSubtle }}>
                <QRCode value={outletData.qris_data} size={140} />
              </View>
              <Text style={[TYPE.label, { color: colors.textLight, marginTop: 8, textAlign: 'center' }]}>Scan QR untuk membayar</Text>
            </View>
          )}

          {/* Card info for tablet */}
          {payMethod === 'card' && cart.length > 0 && (
            <View style={{ alignItems: 'center', marginBottom: 12, padding: 12, backgroundColor: colors.fill, borderRadius: 12 }}>
              <MaterialCommunityIcons name="credit-card-outline" size={32} color={colors.accent} />
              <Text style={[TYPE.bodyMuted, { color: colors.text, marginTop: 4, fontWeight: '600' }]}>Pembayaran Kartu / EDC</Text>
              <Text style={[TYPE.label, { color: colors.textSecondary, marginTop: 2, textAlign: 'center' }]}>
                Gesek / tap kartu pada mesin EDC.{'\n'}Konfirmasi setelah transaksi EDC sukses.
              </Text>
            </View>
          )}

          {/* Capster Commission Summary */}
          {cart.some(i => i.productService.type === 'service') && (
            <View style={[s.stylistSummaryRow, { backgroundColor: colors.fill, borderColor: colors.borderSubtle }]}>
              <MaterialCommunityIcons name="content-cut" size={14} color={colors.accent} />
              <Text style={[TYPE.monoXs, { color: colors.textSecondary, flex: 1 }]} numberOfLines={1}>
                Komisi Capster: {cart.filter(i => i.productService.type === 'service').map(i => `${i.productService.name} (${i.selectedEmployee?.name || '?'})`).join(' • ')}
              </Text>
            </View>
          )}

          <TouchableOpacity
            style={[s.payFullBtn, { backgroundColor: cart.length > 0 ? colors.accent : colors.border }]}
            disabled={cart.length === 0}
            onPress={handleCheckout}
            activeOpacity={0.8}
          >
            {checkoutLoading ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Text style={[TYPE.cardTitle, { color: '#FFFFFF' }]}>Bayar sekarang</Text>
            )}
          </TouchableOpacity>
        </ScrollView>
      </View>
    </View>
  );
};

  // ─── Payment sheet (phone) ───
  const renderPaymentSheet = () => (
    <Modal visible={sheetOpen} transparent animationType="slide" onRequestClose={() => setSheetOpen(false)}>
      <View style={s.sheetOverlay}>
        <TouchableOpacity style={StyleSheet.absoluteFill} onPress={() => setSheetOpen(false)} activeOpacity={1} />
        <View style={[s.sheetCard, { backgroundColor: colors.surface }]}>
          <View style={[s.sheetHandle, { backgroundColor: colors.border }]} />
          <View style={s.sheetHeader}>
            <Text style={[{ ...TYPE.h3, fontSize: 18, fontWeight: '800' }, { color: colors.text }]}>Pembayaran</Text>
            <TouchableOpacity onPress={() => setSheetOpen(false)}>
              <MaterialCommunityIcons name="close" size={22} color={colors.textLight} />
            </TouchableOpacity>
          </View>

          <ScrollView style={{ paddingHorizontal: 18 }} showsVerticalScrollIndicator={false}>
            {cart.map((item, idx) => (
              <View key={idx} style={[s.sheetItem, { borderBottomColor: colors.divider }]}>
                <View style={{ flex: 1 }}>
                  <Text style={[TYPE.body, { color: colors.text }]}>{item.productService.name}</Text>
                  {(item.productService.type === 'service' || item.productService.commission_value > 0) && employees.length > 0 && (
                    <View style={[s.capsterBox, { backgroundColor: colors.fill, borderColor: colors.borderSubtle, marginTop: 8 }]}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 5 }}>
                        <Text style={[TYPE.monoXs, { color: colors.textSecondary, fontWeight: '700' }]}>CAPSTER:</Text>
                        <Text style={[TYPE.monoXs, { color: colors.accent, fontWeight: '700' }]}>{item.selectedEmployee?.name || 'Pilih'}</Text>
                      </View>
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                        {staffFor(item.productService).map((emp) => {
                          const isSel = item.selectedEmployee?.id === emp.id;
                          return (
                            <TouchableOpacity
                              key={emp.id}
                              style={[
                                s.capsterChip,
                                isSel
                                  ? { backgroundColor: colors.accent, borderColor: colors.accent }
                                  : { backgroundColor: colors.surface, borderColor: colors.borderSubtle },
                              ]}
                              onPress={() => { const n = [...cart]; n[idx] = { ...n[idx], selectedEmployee: emp }; setCart(n); }}
                              activeOpacity={0.7}
                            >
                              <Text style={[TYPE.labelSemiBold, { color: isSel ? '#FFFFFF' : colors.text, fontSize: 11 }]}>{emp.name}</Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    </View>
                  )}
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={[TYPE.monoBody, { color: colors.numberInk, marginBottom: 6 }]}>{formatRupiah(item.productService.price * item.quantity)}</Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <TouchableOpacity
                      style={[s.stepBtn36, { borderColor: colors.border }]}
                      onPress={() => updateQty(idx, -1)}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    >
                      <MaterialCommunityIcons name="minus" size={16} color={colors.text} />
                    </TouchableOpacity>
                    <Text style={[TYPE.monoBody, { color: colors.numberInk, marginHorizontal: 12 }]}>{item.quantity}</Text>
                    <TouchableOpacity
                      style={[s.stepBtn36, { backgroundColor: colors.text }]}
                      onPress={() => updateQty(idx, 1)}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    >
                      <MaterialCommunityIcons name="plus" size={16} color="#FFFFFF" />
                    </TouchableOpacity>
                  </View>
                </View>
              </View>
            ))}

            <View style={[s.totalBlock, { borderTopColor: colors.border }]}>
              <View style={s.sumRow}>
                <Text style={[TYPE.body, { color: colors.text }]}>Subtotal</Text>
                <Text style={[TYPE.monoBody, { color: colors.numberInk }]}>{formatRupiah(subtotal)}</Text>
              </View>
              <View style={[s.sumRow, { alignItems: 'flex-start' }]}>
                <Text style={[TYPE.body, { color: colors.text, marginTop: 4 }]}>Diskon</Text>
                <View style={{ flex: 1, alignItems: 'flex-end', marginLeft: 10 }}>
                  {renderDiscountSection()}
                </View>
              </View>
              {discountAmt > 0 && (
                <View style={[s.sumRow, { marginTop: -4 }]}>
                  <Text style={[TYPE.label, { color: colors.textSecondary }]}>Potongan ({discountLabel})</Text>
                  <Text style={[TYPE.monoSm, { color: colors.error }]}>-{formatRupiah(discountAmt)}</Text>
                </View>
              )}
              {renderExtraRows()}
          {appliedDp > 0 && (
                <View style={[s.sumRow, { marginTop: 4 }]}>
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <Text style={[TYPE.label, { color: colors.accent }]}>DP Terbayar</Text>
                    <TouchableOpacity onPress={() => { skipBookingLookup.current = true; setAppliedDp(0); setActiveBookingId(null); }} style={{ marginLeft: 6 }}>
                      <MaterialCommunityIcons name="close-circle" size={16} color={colors.textLight} />
                    </TouchableOpacity>
                  </View>
                  <Text style={[TYPE.monoSm, { color: colors.accent }]}>-{formatRupiah(appliedDp)}</Text>
                </View>
              )}
              <View style={s.sumRow}>
                <Text style={[TYPE.cardTitle, { color: colors.text }]}>Total</Text>
                <Text style={[{ fontSize: 22, fontWeight: '600', fontFamily: FONTS.monoSemiBold }, { color: colors.numberInk }]}>{formatRupiah(payable)}</Text>
              </View>
            </View>

            <Text style={[TYPE.overline, { color: colors.textSecondary, marginTop: 18, marginBottom: 10 }]}>METODE BAYAR</Text>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              {(['cash', 'qris', 'transfer', 'card'] as PayMethod[]).map(renderPayMethodBtn)}
            </View>
            <View style={{ marginTop: 10 }}>
              {renderSplitSection()}
            </View>
            <View style={{ marginTop: 10 }}>
              {renderExtrasSection()}
            </View>

            {payMethod === 'cash' && (
              <View style={{ marginTop: 14 }}>
                <Text style={[TYPE.overline, { color: colors.textSecondary, marginBottom: 8 }]}>UANG DITERIMA</Text>
                <RNTextInput
                  value={cashReceived}
                  onChangeText={setCashReceived}
                  placeholder="0"
                  placeholderTextColor={colors.textLight}
                  keyboardType="number-pad"
                  style={[s.cashInput, { borderColor: colors.border, color: colors.text, fontFamily: FONTS.mono }]}
                />
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
                  <TouchableOpacity
                    style={[s.denomBtn, { backgroundColor: colors.accent }]}
                    onPress={() => setCashReceived(String(cashDue))}
                  >
                    <Text style={[TYPE.label, { color: '#FFFFFF' }]}>Uang Pas</Text>
                  </TouchableOpacity>
                  {DENOMINATIONS.filter(d => d >= cashDue).slice(0, 4).map(d => (
                    <TouchableOpacity
                      key={d}
                      style={[s.denomBtn, {
                        backgroundColor: String(d) === cashReceived ? colors.text : colors.fill,
                      }]}
                      onPress={() => setCashReceived(String(d))}
                    >
                      <Text style={[TYPE.monoXs, {
                        color: String(d) === cashReceived ? '#FFFFFF' : colors.text,
                      }]}>{formatRupiah(d)}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
                {cashVal >= cashDue && cashDue > 0 ? (
                  <View style={[s.changeHeroBox, { backgroundColor: colors.successLight, borderColor: colors.success, borderWidth: 1.5 }]}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <MaterialCommunityIcons name="cash-check" size={22} color={colors.successInk} />
                      <Text style={[TYPE.labelSemiBold, { color: colors.successInk, textTransform: 'uppercase', letterSpacing: 0.5 }]}>Kembalian Pelanggan</Text>
                    </View>
                    <Text style={[{ fontSize: 26, fontWeight: '700', fontFamily: FONTS.monoSemiBold, color: colors.successInk, marginTop: 4 }]}>
                      {formatRupiah(changeAmt)}
                    </Text>
                  </View>
                ) : cashVal > 0 && cashVal < cashDue ? (
                  <View style={[s.changeHeroBox, { backgroundColor: colors.errorLight, borderColor: colors.error, borderWidth: 1 }]}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <MaterialCommunityIcons name="alert-circle-outline" size={20} color={colors.error} />
                      <Text style={[TYPE.labelSemiBold, { color: colors.error }]}>Uang Belum Cukup</Text>
                    </View>
                    <Text style={[{ fontSize: 18, fontWeight: '700', fontFamily: FONTS.monoSemiBold, color: colors.error, marginTop: 2 }]}>
                      Kurang {formatRupiah(cashDue - cashVal)}
                    </Text>
                  </View>
                ) : null}
              </View>
            )}

            {showQris && (
              <View style={{ alignItems: 'center', marginTop: 14 }}>
                <View style={[s.qrisAmountBox, { backgroundColor: colors.fill }]}>
                  <Text style={[TYPE.bodyMuted, { color: colors.textSecondary }]}>Total yang harus dibayar</Text>
                  <Text style={[{ fontSize: 22, fontWeight: '600', fontFamily: FONTS.monoSemiBold }, { color: colors.numberInk, marginTop: 4 }]}>
                    {formatRupiah(payable)}
                  </Text>
                </View>
                {outletData?.qris_data ? (
                  <>
                    <View style={[s.qrisFrame, { backgroundColor: '#FFFFFF', borderColor: colors.borderSubtle }]}>
                      <QRCode value={outletData.qris_data} size={180} />
                    </View>
                    <Text style={[TYPE.bodyMuted, { color: colors.textSecondary, marginTop: 10, textAlign: 'center' }]}>
                      Scan QR code di atas menggunakan{'\n'}aplikasi e-wallet atau mobile banking
                    </Text>
                  </>
                ) : (
                  <View style={{ alignItems: 'center', paddingVertical: 20 }}>
                    <MaterialCommunityIcons name="qrcode-remove" size={40} color={colors.border} />
                    <Text style={[TYPE.bodyMuted, { color: colors.textLight, marginTop: 8, textAlign: 'center' }]}>
                      QR Code belum diatur.{'\n'}Atur di menu Pengaturan Outlet.
                    </Text>
                  </View>
                )}
              </View>
            )}

            {payMethod === 'transfer' && (
              <View style={{ marginTop: 14, alignItems: 'center' }}>
                <View style={[s.qrisAmountBox, { backgroundColor: colors.fill }]}>
                  <Text style={[TYPE.bodyMuted, { color: colors.textSecondary }]}>Total yang harus ditransfer</Text>
                  <Text style={[{ fontSize: 22, fontWeight: '600', fontFamily: FONTS.monoSemiBold }, { color: colors.numberInk, marginTop: 4 }]}>
                    {formatRupiah(payable)}
                  </Text>
                </View>
                <View style={{ alignItems: 'center', paddingVertical: 16 }}>
                  <MaterialCommunityIcons name="bank-transfer" size={44} color={colors.textLight} />
                  <Text style={[TYPE.bodyMuted, { color: colors.textSecondary, marginTop: 8, textAlign: 'center' }]}>
                    Pastikan pelanggan sudah menyelesaikan{'\n'}transfer sebelum menekan tombol Bayar
                  </Text>
                </View>
              </View>
            )}

            {payMethod === 'card' && (
              <View style={{ marginTop: 14, alignItems: 'center' }}>
                <View style={[s.qrisAmountBox, { backgroundColor: colors.fill }]}>
                  <Text style={[TYPE.bodyMuted, { color: colors.textSecondary }]}>Total Pembayaran Kartu / EDC</Text>
                  <Text style={[{ fontSize: 22, fontWeight: '600', fontFamily: FONTS.monoSemiBold }, { color: colors.numberInk, marginTop: 4 }]}>
                    {formatRupiah(payable)}
                  </Text>
                </View>
                <View style={{ alignItems: 'center', paddingVertical: 16 }}>
                  <MaterialCommunityIcons name="credit-card-outline" size={44} color={colors.accent} />
                  <Text style={[TYPE.bodyMuted, { color: colors.textSecondary, marginTop: 8, textAlign: 'center' }]}>
                    Gesek atau tap kartu pada mesin EDC.{'\n'}Pastikan transaksi EDC sukses sebelum menekan Bayar
                  </Text>
                </View>
              </View>
            )}
          </ScrollView>

          <View style={{ paddingHorizontal: 18, paddingTop: 14, paddingBottom: 26 }}>
            <TouchableOpacity
              style={[s.payFullBtn, { backgroundColor: colors.accent }]}
              onPress={handleCheckout}
              activeOpacity={0.8}
              disabled={checkoutLoading}
            >
              {checkoutLoading ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={[TYPE.title, { color: '#FFFFFF' }]}>Bayar {formatRupiah(payable)}</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );

  // ─── Receipt success modal ───
  const renderReceipt = () => {
    if (!receiptData) return null;
    const rd = receiptData;
    return (
      <Modal visible transparent animationType="fade">
        <View style={[s.receiptOverlay, { backgroundColor: colors.backdrop }]}>
          <View style={[s.receiptCard, { backgroundColor: colors.surface }]}>
            <ScrollView showsVerticalScrollIndicator={false} style={{ width: '100%' }}>
              {/* Success header */}
              <View style={{ alignItems: 'center', paddingTop: 6 }}>
                <View style={[s.receiptCircle, { backgroundColor: colors.successLight }]}>
                  <MaterialCommunityIcons name="check" size={32} color={colors.success} />
                </View>
                <Text style={[TYPE.h3, { color: colors.text, marginTop: 14 }]}>
                  {rd.isOffline ? 'Pembayaran Berhasil (Offline)' : 'Pembayaran Berhasil'}
                </Text>
                {rd.isOffline && (
                  <View style={{ backgroundColor: colors.warningLight, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8, marginTop: 6 }}>
                    <Text style={{ fontSize: 11, color: colors.warningInk, fontFamily: FONTS.sansBold }}>
                      ⚠️ Tersimpan di Antrean Offline (Akan sinkron saat online)
                    </Text>
                  </View>
                )}
                <Text style={[{ fontSize: 28, fontWeight: '600', fontFamily: FONTS.monoSemiBold }, { color: colors.numberInk, marginTop: 8 }]}>
                  {formatRupiah(rd.total)}
                </Text>
              </View>

              {/* Info row */}
              <View style={[s.receiptInfoRow, { backgroundColor: colors.fill, marginTop: 16 }]}>
                <View style={s.receiptInfoItem}>
                  <Text style={[TYPE.monoXs, { color: colors.textLight }]}>NOTA</Text>
                  <Text style={[TYPE.monoSm, { color: colors.text }]} numberOfLines={1} adjustsFontSizeToFit>{receiptNo(rd)}</Text>
                </View>
                <View style={[s.receiptInfoDivider, { backgroundColor: colors.border }]} />
                <View style={s.receiptInfoItem}>
                  <Text style={[TYPE.monoXs, { color: colors.textLight }]}>METODE</Text>
                  <Text style={[TYPE.monoSm, { color: colors.text }]}>{rd.payments?.length > 1 ? 'GABUNGAN' : methodLabel(rd.method).toUpperCase()}</Text>
                </View>
                <View style={[s.receiptInfoDivider, { backgroundColor: colors.border }]} />
                <View style={s.receiptInfoItem}>
                  <Text style={[TYPE.monoXs, { color: colors.textLight }]}>KASIR</Text>
                  <Text style={[TYPE.label, { color: colors.text }]} numberOfLines={1}>{rd.cashierName}</Text>
                </View>
              </View>

              {/* Items */}
              <View style={[s.receiptDivider, { borderTopColor: colors.border }]} />
              {rd.items.map((item: any, idx: number) => (
                <View key={idx} style={s.receiptItemRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={[TYPE.body, { color: colors.text }]} numberOfLines={1}>{item.name}</Text>
                    {item.employee && (
                      <Text style={[TYPE.monoXs, { color: colors.textLight }]}>{item.employee}</Text>
                    )}
                  </View>
                  <Text style={[TYPE.monoXs, { color: colors.textLight, marginHorizontal: 8 }]}>x{item.qty}</Text>
                  <Text style={[TYPE.monoSm, { color: colors.numberInk }]}>{formatRupiah(item.price * item.qty)}</Text>
                </View>
              ))}

              {/* Totals */}
              <View style={[s.receiptDivider, { borderTopColor: colors.border }]} />
              <View style={s.receiptTotalRow}>
                <Text style={[TYPE.bodyMuted, { color: colors.textSecondary }]}>Subtotal</Text>
                <Text style={[TYPE.monoSm, { color: colors.numberInk }]}>{formatRupiah(rd.subtotal)}</Text>
              </View>
              {rd.discountAmt > 0 && (
                <View style={s.receiptTotalRow}>
                  <Text style={[TYPE.bodyMuted, { color: colors.textSecondary }]}>Diskon ({rd.discountLabel})</Text>
                  <Text style={[TYPE.monoSm, { color: colors.error }]}>-{formatRupiah(rd.discountAmt)}</Text>
                </View>
              )}
              {(rd.deductions || []).map((d: any) => (
                <View key={d.label} style={s.receiptTotalRow}>
                  <Text style={[TYPE.bodyMuted, { color: colors.textSecondary }]}>{d.label}</Text>
                  <Text style={[TYPE.monoSm, { color: colors.error }]}>-{formatRupiah(d.amount)}</Text>
                </View>
              ))}
              {rd.taxLine && (
                <View style={s.receiptTotalRow}>
                  <Text style={[TYPE.bodyMuted, { color: colors.textSecondary }]}>{rd.taxLine.label}</Text>
                  <Text style={[TYPE.monoSm, { color: colors.text }]}>{formatRupiah(rd.taxLine.amount)}</Text>
                </View>
              )}
              {rd.appliedDp > 0 && (
                <View style={s.receiptTotalRow}>
                  <Text style={[TYPE.bodyMuted, { color: colors.accent }]}>DP Terbayar</Text>
                  <Text style={[TYPE.monoSm, { color: colors.accent }]}>-{formatRupiah(rd.appliedDp)}</Text>
                </View>
              )}
              <View style={[s.receiptTotalRow, { marginTop: 4 }]}>
                <Text style={[TYPE.cardTitle, { color: colors.text }]}>Total</Text>
                <Text style={[TYPE.monoBody, { color: colors.numberInk }]}>{formatRupiah(rd.total)}</Text>
              </View>

              {rd.tipAmt > 0 && (
                <>
                  <View style={[s.receiptTotalRow, { marginTop: 4 }]}>
                    <Text style={[TYPE.bodyMuted, { color: colors.textSecondary }]}>{tipLabel(rd)}</Text>
                    <Text style={[TYPE.monoSm, { color: colors.numberInk }]}>{formatRupiah(rd.tipAmt)}</Text>
                  </View>
                  <View style={[s.receiptTotalRow, { marginTop: 4 }]}>
                    <Text style={[TYPE.cardTitle, { color: colors.text }]}>Total bayar</Text>
                    <Text style={[TYPE.monoBody, { color: colors.numberInk }]}>{formatRupiah(rd.payable)}</Text>
                  </View>
                </>
              )}
              {rd.pointsEarned > 0 && (
                <Text style={[TYPE.label, { color: colors.accent, marginTop: 6 }]}>Pelanggan mendapat {rd.pointsEarned} poin</Text>
              )}
              {rd.payments?.length > 1 && rd.payments.map((p: any) => (
                <View key={p.method} style={[s.receiptTotalRow, { marginTop: 4 }]}>
                  <Text style={[TYPE.bodyMuted, { color: colors.textSecondary }]}>{methodLabel(p.method)}</Text>
                  <Text style={[TYPE.monoSm, { color: colors.numberInk }]}>{formatRupiah(p.amount)}</Text>
                </View>
              ))}

              {/* Cash received / change */}
              {rd.cashReceived > 0 && (
                <View style={[s.receiptCashBox, { backgroundColor: colors.fill }]}>
                  <View style={s.receiptTotalRow}>
                    <Text style={[TYPE.bodyMuted, { color: colors.textSecondary }]}>Tunai diterima</Text>
                    <Text style={[TYPE.monoSm, { color: colors.numberInk }]}>{formatRupiah(rd.cashReceived)}</Text>
                  </View>
                  <View style={[s.receiptTotalRow, { marginTop: 4 }]}>
                    <Text style={[TYPE.cardTitle, { color: colors.successInk }]}>Kembalian</Text>
                    <Text style={[{ fontSize: 18, fontWeight: '600', fontFamily: FONTS.monoSemiBold }, { color: colors.successInk }]}>
                      {formatRupiah(rd.changeAmt)}
                    </Text>
                  </View>
                </View>
              )}

              {/* Customer */}
              <View style={[s.receiptTotalRow, { marginTop: 10 }]}>
                <Text style={[TYPE.label, { color: colors.textLight }]}>Pelanggan</Text>
                <Text style={[TYPE.label, { color: colors.text }]}>{rd.customerName}</Text>
              </View>
            </ScrollView>

            {/* Action buttons */}
            <View style={{ width: '100%', marginTop: 16, gap: 10 }}>
              <View style={{ flexDirection: 'row', gap: 10, width: '100%' }}>
                <TouchableOpacity
                  style={[s.receiptBtn, printed ? { borderColor: colors.success } : { borderColor: colors.border }]}
                  onPress={printReceipt}
                  activeOpacity={0.7}
                >
                  <MaterialCommunityIcons
                    name={printed ? 'check-circle' : 'printer-outline'}
                    size={18}
                    color={printed ? colors.successInk : colors.text}
                    style={{ marginRight: 6 }}
                  />
                  <Text style={[TYPE.body, { color: printed ? colors.successInk : colors.text }]}>
                    {printed ? 'Tercetak' : 'Cetak PDF'}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[s.receiptBtn, { borderColor: '#25D366', backgroundColor: 'rgba(37,211,102,0.08)' }]}
                  onPress={() => {
                    if (rd.customerPhone && rd.customerPhone.trim()) {
                      sendWhatsAppReceipt(rd.customerPhone);
                    } else {
                      setWaPhone('');
                      setWaModalOpen(true);
                    }
                  }}
                  activeOpacity={0.7}
                >
                  <MaterialCommunityIcons
                    name="whatsapp"
                    size={20}
                    color="#25D366"
                    style={{ marginRight: 6 }}
                  />
                  <Text style={[TYPE.body, { color: '#128C7E', fontWeight: '600' }]}>
                    WhatsApp
                  </Text>
                </TouchableOpacity>
              </View>

              <TouchableOpacity
                style={[s.receiptBtnDone, { backgroundColor: colors.text }]}
                onPress={resetPOS}
                activeOpacity={0.8}
              >
                <Text style={[TYPE.body, { color: '#FFFFFF' }]}>Transaksi Baru</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    );
  };

  // ─── Customer picker ───
  const renderCustPicker = () => {
    const filteredCusts = customers.filter((c) => {
      if (!custSearchQuery.trim()) return true;
      const q = custSearchQuery.toLowerCase().trim();
      return (
        c.name.toLowerCase().includes(q) ||
        (c.phone && c.phone.includes(q)) ||
        ((c.member_card_id || c.member_code) && (c.member_card_id || c.member_code)!.toLowerCase().includes(q))
      );
    });

    return (
      <Modal visible={custPickerOpen} transparent animationType="slide" onRequestClose={() => setCustPickerOpen(false)}>
        <View style={s.sheetOverlay}>
          <TouchableOpacity style={StyleSheet.absoluteFill} onPress={() => setCustPickerOpen(false)} activeOpacity={1} />
          <View style={[s.sheetCard, { backgroundColor: colors.surface, maxHeight: 560 }]}>
            <View style={[s.sheetHandle, { backgroundColor: colors.border }]} />
            <View style={s.sheetHeader}>
              <View>
                <Text style={[TYPE.h3, { color: colors.text }]}>Pilih Pelanggan</Text>
                <Text style={[TYPE.monoXs, { color: colors.textLight, marginTop: 2 }]}>
                  {customers.length} pelanggan terdaftar
                </Text>
              </View>
              <TouchableOpacity onPress={() => setCustPickerOpen(false)}>
                <MaterialCommunityIcons name="close" size={22} color={colors.textLight} />
              </TouchableOpacity>
            </View>

            {/* Input Pencarian Pelanggan / Scan ID Member / NFC */}
            <View style={{ paddingHorizontal: 18, marginBottom: 10 }}>
              <View style={[s.searchBar, { backgroundColor: colors.background, borderColor: colors.borderSubtle, height: 42 }]}>
                <MaterialCommunityIcons name="card-account-details-outline" size={18} color={colors.textLight} />
                <RNTextInput
                  value={custSearchQuery}
                  onChangeText={setCustSearchQuery}
                  placeholder="Cari nama, No. HP, atau scan Member ID..."
                  placeholderTextColor={colors.textLight}
                  style={[s.searchInput, { color: colors.text, fontSize: 13 }]}
                  autoFocus={Platform.OS === 'web'}
                />
                {custSearchQuery.length > 0 && (
                  <TouchableOpacity onPress={() => setCustSearchQuery('')}>
                    <MaterialCommunityIcons name="close-circle" size={16} color={colors.textLight} />
                  </TouchableOpacity>
                )}
              </View>
            </View>

            <ScrollView style={{ paddingHorizontal: 18 }}>
              {!custSearchQuery && (
                <TouchableOpacity
                  style={[s.custPickRow, { borderBottomColor: colors.divider }]}
                  onPress={() => {
                    setSelectedCustomer(null);
                    setActiveBookingId(null);
                    setAppliedDp(0);
                    setCustSearchQuery('');
                    setCustPickerOpen(false);
                  }}
                >
                  <MaterialCommunityIcons name="account-off-outline" size={20} color={colors.textLight} />
                  <Text style={[TYPE.body, { color: colors.text, marginLeft: 12 }]}>Pelanggan Umum (Tanpa Akun)</Text>
                </TouchableOpacity>
              )}

              {filteredCusts.length === 0 ? (
                <View style={{ paddingVertical: 24, alignItems: 'center' }}>
                  <Text style={[TYPE.bodyMuted, { color: colors.textLight }]}>
                    Tidak ditemukan pelanggan dengan kata kunci "{custSearchQuery}".
                  </Text>
                </View>
              ) : (
                filteredCusts.map((c) => {
                  const badge = getCustomerBadge(c.id);
                  return (
                    <TouchableOpacity
                      key={c.id}
                      style={[s.custPickRow, { borderBottomColor: colors.divider, paddingVertical: 10 }]}
                      onPress={() => {
                        if (selectedCustomer?.id !== c.id) {
                          skipBookingLookup.current = false;
                          setActiveBookingId(null);
                          setAppliedDp(0);
                        }
                        setSelectedCustomer(c);
                        setCustSearchQuery('');
                        setCustPickerOpen(false);
                      }}
                    >
                      <View style={[s.custAvatar, { backgroundColor: colors.text }]}>
                        <Text style={{ fontSize: 12, fontWeight: '700', color: colors.surface, fontFamily: FONTS.sansBold }}>
                          {c.name[0].toUpperCase()}
                        </Text>
                      </View>
                      <View style={{ marginLeft: 12, flex: 1 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          <Text style={[TYPE.body, { color: colors.text, fontWeight: '600' }]}>{c.name}</Text>
                          {(c.member_card_id || c.member_code) ? (
                            <View style={{ backgroundColor: colors.accentLight, paddingHorizontal: 5, paddingVertical: 1, borderRadius: 4 }}>
                              <Text style={{ fontSize: 9, fontFamily: FONTS.monoSemiBold, color: colors.accent }}>
                                {c.member_card_id || c.member_code}
                              </Text>
                            </View>
                          ) : null}
                        </View>
                        {c.phone ? <Text style={[TYPE.monoXs, { color: colors.textLight }]}>{c.phone}</Text> : null}
                        {c.haircut_notes ? (
                          <Text style={{ fontSize: 11, color: colors.accent, marginTop: 2, fontFamily: FONTS.sansMedium }} numberOfLines={1}>
                            ✂️ {c.haircut_notes}
                          </Text>
                        ) : null}
                      </View>
                      <View style={[s.loyaltyBadge, { backgroundColor: colors.fill }]}>
                        <Text style={[TYPE.monoXs, { color: badge.color, fontWeight: '600' }]}>
                          {badge.label}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  );
                })
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>
    );
  };

  // ─── Custom discount modal ───
  const renderCustomDiscountModal = () => {
    const parsedVal = parseFloat(customDiscountInput) || 0;
    const previewDiscount = customDiscountType === 'percent'
      ? Math.round(subtotal * (Math.min(100, Math.max(0, parsedVal)) / 100))
      : Math.min(subtotal, Math.max(0, parsedVal));
    const previewTotal = Math.max(0, subtotal - previewDiscount);

    return (
      <Modal visible={customDiscountOpen} transparent animationType="fade" onRequestClose={() => setCustomDiscountOpen(false)}>
        <View style={s.modalOverlay}>
          <View style={[s.modalCard, { backgroundColor: colors.surface }]}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <MaterialCommunityIcons name="tag-outline" size={22} color={colors.accent} />
                <Text style={[TYPE.h3, { color: colors.text }]}>Diskon Kustom</Text>
              </View>
              <TouchableOpacity onPress={() => setCustomDiscountOpen(false)}>
                <MaterialCommunityIcons name="close" size={22} color={colors.textLight} />
              </TouchableOpacity>
            </View>

            {/* Mode switch */}
            <View style={[s.discountTypeSelector, { backgroundColor: colors.fill }]}>
              <TouchableOpacity
                style={[
                  s.discountTypeBtn,
                  customDiscountType === 'percent' && { backgroundColor: colors.text },
                ]}
                onPress={() => setCustomDiscountType('percent')}
              >
                <Text style={[TYPE.labelSemiBold, { color: customDiscountType === 'percent' ? '#FFFFFF' : colors.text }]}>
                  % Persentase
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  s.discountTypeBtn,
                  customDiscountType === 'nominal' && { backgroundColor: colors.text },
                ]}
                onPress={() => setCustomDiscountType('nominal')}
              >
                <Text style={[TYPE.labelSemiBold, { color: customDiscountType === 'nominal' ? '#FFFFFF' : colors.text }]}>
                  Rp Nominal
                </Text>
              </TouchableOpacity>
            </View>

            {/* Input field */}
            <View style={{ marginVertical: 14 }}>
              <Text style={[TYPE.overline, { color: colors.textSecondary, marginBottom: 6 }]}>
                {customDiscountType === 'percent' ? 'MASUKKAN PERSEN (1 - 100%)' : 'MASUKKAN POTONGAN (RUPIAH)'}
              </Text>
              <View style={[s.customDiscInputWrap, { borderColor: colors.border, backgroundColor: colors.background }]}>
                {customDiscountType === 'nominal' && (
                  <Text style={[TYPE.bodyMuted, { color: colors.textSecondary, marginRight: 6 }]}>Rp</Text>
                )}
                <RNTextInput
                  value={customDiscountInput}
                  onChangeText={setCustomDiscountInput}
                  placeholder={customDiscountType === 'percent' ? 'Contoh: 15' : 'Contoh: 10000'}
                  placeholderTextColor={colors.textLight}
                  keyboardType="numeric"
                  style={[s.customDiscInput, { color: colors.text, fontFamily: FONTS.mono }]}
                />
                {customDiscountType === 'percent' && (
                  <Text style={[TYPE.bodyMuted, { color: colors.textSecondary, marginLeft: 6 }]}>%</Text>
                )}
              </View>
            </View>

            {/* Quick suggestions */}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 16 }}>
              {customDiscountType === 'percent' ? (
                [15, 25, 30, 50].map((p) => (
                  <TouchableOpacity
                    key={`qp-${p}`}
                    style={[s.quickPill, { backgroundColor: colors.fill }]}
                    onPress={() => setCustomDiscountInput(String(p))}
                  >
                    <Text style={[TYPE.monoXs, { color: colors.text }]}>{p}%</Text>
                  </TouchableOpacity>
                ))
              ) : (
                [5000, 10000, 20000, 50000].map((n) => (
                  <TouchableOpacity
                    key={`qn-${n}`}
                    style={[s.quickPill, { backgroundColor: colors.fill }]}
                    onPress={() => setCustomDiscountInput(String(n))}
                  >
                    <Text style={[TYPE.monoXs, { color: colors.text }]}>{formatRupiah(n)}</Text>
                  </TouchableOpacity>
                ))
              )}
            </View>

            {/* Preview */}
            <View style={[s.previewBox, { backgroundColor: colors.fill }]}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
                <Text style={[TYPE.label, { color: colors.textSecondary }]}>Potongan:</Text>
                <Text style={[TYPE.monoSm, { color: colors.error }]}>-{formatRupiah(previewDiscount)}</Text>
              </View>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text style={[TYPE.labelSemiBold, { color: colors.text }]}>Total Bayar:</Text>
                <Text style={[TYPE.monoBody, { color: colors.numberInk }]}>{formatRupiah(previewTotal)}</Text>
              </View>
            </View>

            {/* Action buttons */}
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 18 }}>
              <TouchableOpacity
                style={[s.modalBtnOutlined, { borderColor: colors.border }]}
                onPress={() => setCustomDiscountOpen(false)}
              >
                <Text style={[TYPE.body, { color: colors.text }]}>Batal</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[s.modalBtnPrimary, { backgroundColor: colors.accent }]}
                onPress={() => {
                  const val = parseFloat(customDiscountInput) || 0;
                  setDiscountType(customDiscountType);
                  setDiscountValue(val);
                  setCustomDiscountOpen(false);
                }}
              >
                <Text style={[TYPE.body, { color: '#FFFFFF', fontWeight: '600' }]}>Terapkan</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    );
  };

  // ─── WhatsApp modal ───
  const renderWhatsAppModal = () => (
    <Modal visible={waModalOpen} transparent animationType="fade" onRequestClose={() => setWaModalOpen(false)}>
      <View style={s.modalOverlay}>
        <View style={[s.modalCard, { backgroundColor: colors.surface }]}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <MaterialCommunityIcons name="whatsapp" size={24} color="#25D366" />
              <Text style={[TYPE.h3, { color: colors.text }]}>Kirim via WhatsApp</Text>
            </View>
            <TouchableOpacity onPress={() => setWaModalOpen(false)}>
              <MaterialCommunityIcons name="close" size={22} color={colors.textLight} />
            </TouchableOpacity>
          </View>

          <Text style={[TYPE.bodyMuted, { color: colors.textSecondary, marginBottom: 14 }]}>
            Masukkan nomor WhatsApp pelanggan untuk mengirimkan bukti pembayaran digital.
          </Text>

          <View style={[s.customDiscInputWrap, { borderColor: colors.border, backgroundColor: colors.background, marginBottom: 16 }]}>
            <MaterialCommunityIcons name="phone-outline" size={20} color={colors.textLight} style={{ marginRight: 8 }} />
            <RNTextInput
              value={waPhone}
              onChangeText={setWaPhone}
              placeholder="08123456789"
              placeholderTextColor={colors.textLight}
              keyboardType="phone-pad"
              style={[s.customDiscInput, { color: colors.text, fontFamily: FONTS.mono }]}
            />
          </View>

          <View style={{ flexDirection: 'row', gap: 10 }}>
            <TouchableOpacity
              style={[s.modalBtnOutlined, { borderColor: colors.border }]}
              onPress={() => setWaModalOpen(false)}
            >
              <Text style={[TYPE.body, { color: colors.text }]}>Batal</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[s.modalBtnPrimary, { backgroundColor: '#25D366' }]}
              onPress={() => sendWhatsAppReceipt(waPhone)}
              disabled={!waPhone.trim()}
            >
              <MaterialCommunityIcons name="send" size={16} color="#FFFFFF" style={{ marginRight: 6 }} />
              <Text style={[TYPE.body, { color: '#FFFFFF', fontWeight: '600' }]}>Kirim Sekarang</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );

  // ─── Confirmation modal before finalizing payment ───
  const renderConfirmModal = () => {
    if (!confirmCheckoutOpen) return null;

    const resolvedCart = cart.map((i) => {
      const defaultEmp = i.productService.type === 'service' && !i.selectedEmployee ? defaultStaffFor(i.productService) : null;
      return defaultEmp ? { ...i, selectedEmployee: defaultEmp } : i;
    });

    const finalCashVal = parseFloat(cashReceived) || cashDue;
    const changeAmtVal = payMethod === 'cash' ? Math.max(0, finalCashVal - cashDue) : 0;

    return (
      <Modal visible={confirmCheckoutOpen} transparent animationType="fade" onRequestClose={() => setConfirmCheckoutOpen(false)}>
        <View style={s.modalBackdrop}>
          <View style={[s.confirmCard, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
            {/* Header */}
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <View style={[s.confirmIconCircle, { backgroundColor: colors.accentLight }]}>
                  <MaterialCommunityIcons name="clipboard-check-outline" size={22} color={colors.accentDark} />
                </View>
                <View>
                  <Text style={[TYPE.h4, { color: colors.text }]}>Konfirmasi Pembayaran</Text>
                  <Text style={[TYPE.label, { color: colors.textSecondary }]}>Periksa capster & tagihan sebelum cetak</Text>
                </View>
              </View>
              <TouchableOpacity onPress={() => setConfirmCheckoutOpen(false)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                <MaterialCommunityIcons name="close" size={20} color={colors.textLight} />
              </TouchableOpacity>
            </View>

            {/* Customer Box */}
            <View style={[s.confirmCustBox, { backgroundColor: colors.fill, borderColor: colors.borderSubtle }]}>
              <MaterialCommunityIcons name="account" size={18} color={colors.accent} />
              <Text style={[TYPE.labelBold, { color: colors.text }]}>
                {selectedCustomer?.name || 'Pelanggan Umum'}
              </Text>
              {selectedCustomer?.phone ? (
                <Text style={[TYPE.monoXs, { color: colors.textLight, marginLeft: 'auto' }]}>{selectedCustomer.phone}</Text>
              ) : null}
            </View>

            {/* Item & Capster List */}
            <Text style={[TYPE.overline, { color: colors.textSecondary, marginTop: 12, marginBottom: 6 }]}>LAYANAN & CAPSTER PENERIMA KOMISI</Text>
            <ScrollView style={{ maxHeight: 180, marginBottom: 12 }} showsVerticalScrollIndicator={false}>
              {resolvedCart.map((item, idx) => (
                <View key={idx} style={[s.confirmItemRow, { borderBottomColor: colors.divider }]}>
                  <View style={{ flex: 1, paddingRight: 8 }}>
                    <Text style={[TYPE.body, { color: colors.text }]} numberOfLines={1}>
                      {item.productService.name} <Text style={{ color: colors.textSecondary }}>x{item.quantity}</Text>
                    </Text>
                    {item.productService.type === 'service' ? (
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 3 }}>
                        <MaterialCommunityIcons name="content-cut" size={13} color={colors.accent} />
                        <Text style={[TYPE.labelSemiBold, { color: colors.accent }]}>
                          Capster: {item.selectedEmployee?.name || 'Otomatis'}
                        </Text>
                      </View>
                    ) : (
                      <Text style={[TYPE.monoXs, { color: colors.textLight, marginTop: 2 }]}>Produk Ritel</Text>
                    )}
                  </View>
                  <Text style={[TYPE.monoBody, { color: colors.numberInk }]}>
                    {formatRupiah(item.productService.price * item.quantity)}
                  </Text>
                </View>
              ))}
            </ScrollView>

            {/* Payment Summary */}
            <View style={[s.confirmPaySummary, { backgroundColor: colors.fill, borderColor: colors.borderSubtle }]}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
                <Text style={[TYPE.label, { color: colors.textSecondary }]}>Metode Bayar</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <MaterialCommunityIcons name={methodIcon(payMethod)} size={14} color={colors.accent} />
                  <Text style={[TYPE.labelBold, { color: colors.text }]}>
                    {splitActive
                      ? `${methodLabel(payMethod)} ${formatRupiah(payable - splitAmt)} + ${methodLabel(splitMethod)} ${formatRupiah(splitAmt)}`
                      : methodLabel(payMethod)}
                  </Text>
                </View>
              </View>
              {discountAmt > 0 && (
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
                  <Text style={[TYPE.label, { color: colors.textSecondary }]}>Diskon ({discountLabel})</Text>
                  <Text style={[TYPE.monoXs, { color: colors.error }]}>-{formatRupiah(discountAmt)}</Text>
                </View>
              )}
              {renderExtraRows()}
          {appliedDp > 0 && (
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
                  <Text style={[TYPE.label, { color: colors.accent }]}>DP Booking</Text>
                  <Text style={[TYPE.monoXs, { color: colors.accent }]}>-{formatRupiah(appliedDp)}</Text>
                </View>
              )}
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 4, paddingTop: 6, borderTopWidth: 1, borderTopColor: colors.borderSubtle }}>
                <Text style={[TYPE.cardTitle, { color: colors.text }]}>Total Tagihan</Text>
                <Text style={[{ fontSize: 20, fontWeight: '700', fontFamily: FONTS.monoSemiBold }, { color: colors.numberInk }]}>
                  {formatRupiah(payable)}
                </Text>
              </View>
              {payMethod === 'cash' && (
                <View style={{ marginTop: 6, paddingTop: 6, borderTopWidth: 1, borderTopColor: colors.borderSubtle }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Text style={[TYPE.label, { color: colors.textSecondary }]}>Uang Diterima</Text>
                    <Text style={[TYPE.monoXs, { color: colors.text }]}>{formatRupiah(finalCashVal)}</Text>
                  </View>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 2 }}>
                    <Text style={[TYPE.labelBold, { color: colors.successInk }]}>Kembalian</Text>
                    <Text style={[TYPE.monoBody, { color: colors.successInk, fontWeight: '700' }]}>{formatRupiah(changeAmtVal)}</Text>
                  </View>
                </View>
              )}
            </View>

            {/* Actions */}
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 16 }}>
              <TouchableOpacity
                style={[s.modalBtnOutlined, { borderColor: colors.border, flex: 1 }]}
                onPress={() => setConfirmCheckoutOpen(false)}
                activeOpacity={0.7}
              >
                <Text style={[TYPE.body, { color: colors.text }]}>Periksa Lagi</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[s.modalBtnPrimary, { backgroundColor: colors.accent, flex: 1.5 }]}
                onPress={executeCheckout}
                disabled={checkoutLoading}
                activeOpacity={0.8}
              >
                {checkoutLoading ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <MaterialCommunityIcons name="check-circle-outline" size={18} color="#FFFFFF" />
                    <Text style={[TYPE.body, { color: '#FFFFFF', fontWeight: '700' }]}>Konfirmasi & Bayar</Text>
                  </View>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    );
  };

  // ─── Main render ───
  return (
    <SafeAreaView style={[s.container, { backgroundColor: colors.background }]} edges={['top']}>
      <OpeningShiftModal visible={openShiftModal} onClose={() => setOpenShiftModal(false)} onSuccess={refreshShift} />
      <View style={[s.mainLayout, { flexDirection: isTablet ? 'row' : 'column' }]}>
        {/* Catalog */}
        <View style={[s.catalogSide, isTablet && { paddingHorizontal: 22 }]}>
          {shiftOpen === false ? (
            <TouchableOpacity
              onPress={() => setOpenShiftModal(true)}
              activeOpacity={0.8}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.errorLight, borderColor: colors.error, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 9, marginBottom: 8 }}
            >
              <MaterialCommunityIcons name="cash-register" size={18} color={colors.error} />
              <Text style={[TYPE.label, { color: colors.error, flex: 1 }]}>Kasir belum dibuka. Transaksi tidak masuk rekap tutup kasir.</Text>
              <Text style={[TYPE.label, { color: colors.error, fontFamily: FONTS.sansSemiBold }]}>Buka ›</Text>
            </TouchableOpacity>
          ) : null}
          {/* Header */}
          <View style={s.catHeader}>
            <TouchableOpacity
              style={[s.backBtn, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}
              onPress={() => navigation.goBack()}
              activeOpacity={0.7}
            >
              <MaterialCommunityIcons name="arrow-left" size={20} color={colors.text} />
            </TouchableOpacity>
            <View style={{ flex: 1, marginLeft: 12 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Text style={[TYPE.h3, { color: colors.text }]}>Barber Station POS</Text>
                <View style={{ backgroundColor: colors.fill, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6, borderWidth: 1, borderColor: colors.borderSubtle }}>
                  <Text style={[TYPE.monoXs, { color: colors.accent, fontWeight: '700' }]}>{shiftOpen ? 'KASIR BUKA' : 'STATION AKTIF'}</Text>
                </View>
              </View>
              <Text style={[TYPE.label, { color: colors.textSecondary }]}>Layanan Pangkas & Grooming</Text>
            </View>

            {/* CFD Dual Screen Button */}
            <TouchableOpacity
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                backgroundColor: colors.surface,
                borderColor: '#C59B27',
                borderWidth: 1.5,
                paddingHorizontal: 12,
                paddingVertical: 8,
                borderRadius: 12,
                marginRight: 8,
                gap: 6,
              }}
              onPress={() => cfdService.openDisplayWindow()}
              activeOpacity={0.7}
            >
              <MaterialCommunityIcons name="monitor-dashboard" size={18} color="#C59B27" />
              <Text style={{ fontSize: 12, fontWeight: '700', color: '#C59B27', fontFamily: FONTS.sansBold }}>
                Layar CFD
              </Text>
            </TouchableOpacity>

            {!isTablet && (
              <TouchableOpacity
                style={[s.custBtn, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}
                onPress={() => setCustPickerOpen(true)}
                activeOpacity={0.7}
              >
                <MaterialCommunityIcons name="account-circle-outline" size={20} color={colors.text} />
              </TouchableOpacity>
            )}
          </View>

          {/* Banner Antrean Transaksi Offline */}
          {offlineCount > 0 && (
            <TouchableOpacity
              style={{
                backgroundColor: colors.warningLight,
                borderColor: colors.warningInk,
                borderWidth: 1,
                borderRadius: 12,
                paddingHorizontal: 14,
                paddingVertical: 9,
                marginBottom: 12,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
              onPress={handleSyncOffline}
              disabled={syncingOffline}
              activeOpacity={0.8}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                <MaterialCommunityIcons name="cloud-sync" size={20} color={colors.warningInk} />
                <View style={{ flex: 1 }}>
                  <Text style={[TYPE.labelSemiBold, { color: colors.warningInk }]}>
                    {offlineCount} Transaksi Offline Tersimpan
                  </Text>
                  <Text style={[TYPE.monoXs, { color: colors.warningInk, fontSize: 11 }]}>
                    Tersimpan di memori lokal • Ketuk untuk sinkronkan
                  </Text>
                </View>
              </View>
              {syncingOffline ? (
                <ActivityIndicator size="small" color={colors.warningInk} />
              ) : (
                <View style={{ backgroundColor: colors.warningInk, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8 }}>
                  <Text style={{ color: '#FFFFFF', fontSize: 11, fontFamily: FONTS.sansBold }}>Sinkronkan</Text>
                </View>
              )}
            </TouchableOpacity>
          )}

          {/* Search */}
          <View style={[s.searchBar, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }, isTablet && { maxWidth: 320 }]}>
            <MaterialCommunityIcons name="magnify" size={20} color={colors.textLight} />
            <RNTextInput
              ref={searchInputRef}
              value={query}
              onChangeText={setQuery}
              placeholder={Platform.OS === 'web' ? 'Cari layanan/pomade (Tekan F2)' : 'Cari layanan atau pomade'}
              placeholderTextColor={colors.textLight}
              style={[s.searchInput, { color: colors.text, fontFamily: FONTS.sansMedium }]}
            />
            {query.length > 0 && (
              <TouchableOpacity onPress={() => setQuery('')}>
                <MaterialCommunityIcons name="close" size={18} color={colors.textLight} />
              </TouchableOpacity>
            )}
          </View>

          {/* Level 1: Segmen Gender & Tipe Item */}
          {!query && (
            <View style={{ marginBottom: 8 }}>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={[s.chipRow, { marginBottom: 6 }]}
              >
                <Chip
                  label="Semua Item"
                  active={cat === 'all'}
                  onPress={() => {
                    setCat('all');
                    setPosCategoryId('all');
                  }}
                />
                <Chip
                  label="👨 Pria (Gentlemen)"
                  active={cat === 'male'}
                  onPress={() => {
                    setCat(cat === 'male' ? 'all' : 'male');
                    setPosCategoryId('all');
                  }}
                />
                <Chip
                  label="👩 Wanita (Ladies)"
                  active={cat === 'female'}
                  onPress={() => {
                    setCat(cat === 'female' ? 'all' : 'female');
                    setPosCategoryId('all');
                  }}
                />
                <Chip
                  label="👦 Anak (Kids)"
                  active={cat === 'kids'}
                  onPress={() => {
                    setCat(cat === 'kids' ? 'all' : 'kids');
                    setPosCategoryId('all');
                  }}
                />
                <Chip
                  label="💈 Pomade & Ritel"
                  active={cat === 'product'}
                  onPress={() => {
                    setCat(cat === 'product' ? 'all' : 'product');
                    setPosCategoryId('all');
                  }}
                />
              </ScrollView>

              {/* Level 2: Sub-Kategori Dinamis di dalam Segmen Terpilih */}
              {visiblePosCategories.length > 0 && (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ paddingHorizontal: 18, gap: 6, paddingBottom: 4 }}
                >
                  <TouchableOpacity
                    onPress={() => setPosCategoryId('all')}
                    style={{
                      paddingHorizontal: 11,
                      paddingVertical: 6,
                      borderRadius: 9,
                      borderWidth: 1,
                      backgroundColor: posCategoryId === 'all' ? colors.accentLight : colors.surface,
                      borderColor: posCategoryId === 'all' ? colors.accent : colors.borderSubtle,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 11,
                        fontFamily: FONTS.sansBold,
                        color: posCategoryId === 'all' ? colors.accent : colors.textSecondary,
                      }}
                    >
                      Semua Kategori ({visiblePosCategories.length})
                    </Text>
                  </TouchableOpacity>

                  {visiblePosCategories.map((cObj) => {
                    const activeSub = posCategoryId === cObj.id;
                    const gMeta = getGenderMeta(cObj.target_gender);
                    return (
                      <TouchableOpacity
                        key={cObj.id}
                        onPress={() => setPosCategoryId(activeSub ? 'all' : cObj.id)}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 5,
                          paddingHorizontal: 11,
                          paddingVertical: 6,
                          borderRadius: 9,
                          borderWidth: 1,
                          backgroundColor: activeSub ? gMeta.color : colors.surface,
                          borderColor: activeSub ? gMeta.color : colors.borderSubtle,
                        }}
                      >
                        <MaterialCommunityIcons
                          name={(cObj.icon_name || 'content-cut') as any}
                          size={13}
                          color={activeSub ? '#FFFFFF' : gMeta.color}
                        />
                        <Text
                          style={{
                            fontSize: 11,
                            fontFamily: FONTS.sansSemiBold,
                            color: activeSub ? '#FFFFFF' : colors.text,
                          }}
                        >
                          {cObj.name}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              )}
            </View>
          )}

          {/* Catalog list */}
          {loading ? (
            <SkeletonRows rows={5} />
          ) : (
            <FlatList
              key={`cat-${numCatalogCols}`}
              data={filteredItems}
              numColumns={numCatalogCols}
              keyExtractor={(item) => item.id}
              contentContainerStyle={[
                { paddingBottom: cart.length > 0 && !isTablet ? 100 : 20 },
                !isTablet && { paddingHorizontal: 18 },
                isTablet && { gap: 12 },
              ]}
              columnWrapperStyle={isTablet ? { gap: 12 } : undefined}
              renderItem={renderCatalogItem}
              ListEmptyComponent={<EmptyState icon="magnify-close" message={query ? 'Tidak ditemukan' : 'Katalog kosong'} />}
            />
          )}
        </View>

        {/* Tablet: order panel */}
        {isTablet && renderOrderPanel()}
      </View>

      {/* Phone: floating cart bar */}
      {renderCartBar()}

      {/* Phone: payment sheet */}
      {renderPaymentSheet()}

      {/* Receipt modal */}
      {renderReceipt()}

      {/* Customer picker */}
      {renderCustPicker()}

      {/* Custom discount modal */}
      {renderCustomDiscountModal()}

      {/* WhatsApp modal */}
      {renderWhatsAppModal()}

      {/* Confirmation modal before finalizing payment */}
      {renderConfirmModal()}

      {/* Cashier Variant & Add-on Picker Modal */}
      <Modal
        visible={!!variantModalItem}
        transparent
        animationType="fade"
        onRequestClose={() => setVariantModalItem(null)}
      >
        <View style={s.modalOverlay}>
          <View style={[s.modalCard, { backgroundColor: colors.surface }]}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <View style={{ flex: 1 }}>
                <Text style={[TYPE.h4, { color: colors.text }]}>{variantModalItem?.name}</Text>
                <Text style={[TYPE.label, { color: colors.textSecondary }]}>
                  Pilih varian layanan & tambahan opsional
                </Text>
              </View>
              <TouchableOpacity onPress={() => setVariantModalItem(null)}>
                <MaterialCommunityIcons name="close" size={22} color={colors.textLight} />
              </TouchableOpacity>
            </View>

            {variantModalItem?.variants && variantModalItem.variants.length > 0 && (
              <View style={{ marginBottom: 12 }}>
                <Text style={[TYPE.overline, { color: colors.textSecondary, marginBottom: 6 }]}>
                  PILIH VARIAN HARGA
                </Text>
                {variantModalItem.variants.map((v) => {
                  const active = pickedPosVariant?.id === v.id;
                  return (
                    <TouchableOpacity
                      key={v.id}
                      onPress={() => setPickedPosVariant(v)}
                      style={{
                        flexDirection: 'row',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: 11,
                        borderRadius: 11,
                        borderWidth: 1.5,
                        marginBottom: 6,
                        backgroundColor: active ? colors.accentLight : colors.fill,
                        borderColor: active ? colors.accent : colors.borderSubtle,
                      }}
                    >
                      <View>
                        <Text style={{ fontSize: 13, fontFamily: FONTS.sansBold, color: colors.text }}>
                          {v.name}
                        </Text>
                        <Text style={{ fontSize: 11, color: colors.textSecondary }}>
                          ⏱ {v.duration} menit
                        </Text>
                      </View>
                      <Text style={{ fontSize: 13, fontFamily: FONTS.monoSemiBold, color: colors.accent }}>
                        {formatRupiah(v.price)}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}

            {variantModalItem?.addons && variantModalItem.addons.length > 0 && (
              <View style={{ marginBottom: 12 }}>
                <Text style={[TYPE.overline, { color: colors.textSecondary, marginBottom: 6 }]}>
                  TAMBAHAN OPSIONAL (ADD-ONS)
                </Text>
                {variantModalItem.addons.map((a) => {
                  const checked = pickedPosAddons.some((x) => x.id === a.id);
                  return (
                    <TouchableOpacity
                      key={a.id}
                      onPress={() => {
                        if (checked) {
                          setPickedPosAddons(pickedPosAddons.filter((x) => x.id !== a.id));
                        } else {
                          setPickedPosAddons([...pickedPosAddons, a]);
                        }
                      }}
                      style={{
                        flexDirection: 'row',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: 10,
                        borderRadius: 10,
                        borderWidth: 1,
                        marginBottom: 6,
                        backgroundColor: checked ? '#ECFDF5' : colors.fill,
                        borderColor: checked ? '#059669' : colors.borderSubtle,
                      }}
                    >
                      <Text style={{ fontSize: 12, fontFamily: FONTS.sansSemiBold, color: colors.text }}>
                        {checked ? '✓ ' : '+ '}
                        {a.name}
                      </Text>
                      <Text style={{ fontSize: 12, fontFamily: FONTS.monoSemiBold, color: '#059669' }}>
                        +{formatRupiah(a.price)}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}

            <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
              <TouchableOpacity
                style={[s.modalBtnOutlined, { borderColor: colors.border }]}
                onPress={() => setVariantModalItem(null)}
              >
                <Text style={[TYPE.body, { color: colors.text }]}>Batal</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[s.modalBtnPrimary, { backgroundColor: colors.accent }]}
                onPress={() => {
                  if (variantModalItem) {
                    addToCart(variantModalItem, pickedPosVariant, pickedPosAddons);
                  }
                  setVariantModalItem(null);
                }}
              >
                <Text style={[TYPE.body, { color: '#FFFFFF', fontWeight: '700' }]}>
                  Masukkan Keranjang
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
};

const s = StyleSheet.create({
  container: { flex: 1 },
  mainLayout: { flex: 1 },
  catalogSide: { flex: 1 },
  catHeader: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingTop: 14, paddingBottom: 10 },
  backBtn: { width: 38, height: 38, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  custBtn: { width: 38, height: 38, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  searchBar: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 13, paddingHorizontal: 14, paddingVertical: 11, marginHorizontal: 18, marginBottom: 10 },
  searchInput: { flex: 1, fontSize: 13, fontWeight: '500', marginLeft: 8 },
  chipRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 18, marginBottom: 10 },

  // Phone catalog row
  phoneRow: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 16, padding: 14, marginBottom: 10 },
  iconTile44: { width: 44, height: 44, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  itemInfo: { flex: 1, marginLeft: 12, marginRight: 8 },
  addBtn: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },

  // Tablet catalog card
  tabletCard: { flex: 1, borderWidth: 1, borderRadius: 18, padding: 16 },
  addIndicator: { width: 30, height: 30, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },

  // Cart bar (phone)
  cartBar: {
    position: 'absolute', left: 14, right: 14, bottom: 90,
    borderRadius: 18, padding: 14, paddingHorizontal: 16,
    flexDirection: 'row', alignItems: 'center',
    elevation: 12, shadowColor: '#000', shadowOffset: { width: 0, height: 12 }, shadowOpacity: 0.4, shadowRadius: 30,
  },
  cartBadge: { width: 34, height: 34, borderRadius: 11, backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' },
  payBarBtn: { paddingVertical: 11, paddingHorizontal: 20, borderRadius: 12 },

  // Order panel (tablet)
  orderPanel: { width: 350, borderLeftWidth: 1, height: '100%' },
  orderHeader: { paddingHorizontal: 20, paddingTop: 18, paddingBottom: 14, borderBottomWidth: 1, flexShrink: 0 },
  custCard: { flexDirection: 'row', alignItems: 'center', borderRadius: 13, padding: 10, paddingHorizontal: 12, marginTop: 10 },
  custAvatar: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  orderBody: { flex: 1 },
  orderItem: { borderBottomWidth: 1, paddingBottom: 14, marginBottom: 14 },
  stepBtn28: { width: 28, height: 28, borderRadius: 10, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  stepBtn36: { width: 34, height: 34, borderRadius: 11, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  empChip: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8, marginRight: 6 },
  capsterBox: { borderRadius: 10, padding: 8, borderWidth: 1, marginTop: 10 },
  capsterChip: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingVertical: 5, borderRadius: 7, borderWidth: 1, gap: 4 },
  stylistSummaryRow: { flexDirection: 'row', alignItems: 'center', borderRadius: 9, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 7, marginBottom: 10, gap: 6 },
  toastBanner: { position: 'absolute', top: 12, left: 20, right: 20, zIndex: 999, flexDirection: 'row', alignItems: 'center', borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10, gap: 8, elevation: 8, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.15, shadowRadius: 10 },
  orderFooter: { borderTopWidth: 1, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 16, flexShrink: 0, marginTop: 'auto' },
  payMethodCard: { flex: 1, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 6, alignItems: 'center' },
  discChip: { paddingVertical: 6, paddingHorizontal: 12, borderRadius: 8 },
  payFullBtn: { borderRadius: 15, paddingVertical: 15, alignItems: 'center' },

  // Payment sheet (phone)
  sheetOverlay: { flex: 1, justifyContent: 'flex-end' },
  sheetCard: { borderTopLeftRadius: 26, borderTopRightRadius: 26, maxHeight: '85%' },
  sheetHandle: { width: 42, height: 4, borderRadius: 2, alignSelf: 'center', marginTop: 10 },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingTop: 16, paddingBottom: 14 },
  sheetItem: { flexDirection: 'row', paddingVertical: 14, borderBottomWidth: 1 },
  stepBtn30: { width: 30, height: 30, borderRadius: 10, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  totalBlock: { borderTopWidth: 1, borderStyle: 'dashed', marginTop: 14, paddingTop: 14 },
  sumRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  cashInput: { borderWidth: 1, borderRadius: 13, paddingHorizontal: 14, paddingVertical: 14, fontSize: 16, fontWeight: '500' },
  denomBtn: { paddingVertical: 8, paddingHorizontal: 12, borderRadius: 10 },
  changeBox: { borderRadius: 14, padding: 14, marginTop: 10, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  changeHeroBox: { borderRadius: 14, padding: 14, marginTop: 10, alignItems: 'center', justifyContent: 'center' },
  qrisAmountBox: { borderRadius: 14, padding: 16, width: '100%', alignItems: 'center', marginBottom: 14 },
  qrisFrame: { padding: 16, borderRadius: 14, borderWidth: 1 },

  // Receipt
  receiptOverlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 20 },
  receiptCard: { borderRadius: 24, padding: 22, alignItems: 'center', width: '100%', maxWidth: 400, maxHeight: '85%' },
  receiptCircle: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  receiptDivider: { borderTopWidth: 1, borderStyle: 'dashed', width: '100%', marginVertical: 14 },
  receiptBtn: { flex: 1, borderWidth: 1, borderRadius: 14, paddingVertical: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  receiptBtnDone: { flex: 1, borderRadius: 14, paddingVertical: 14, alignItems: 'center' },
  receiptInfoRow: { borderRadius: 12, padding: 12, flexDirection: 'row', alignItems: 'center' },
  receiptInfoItem: { flex: 1, alignItems: 'center', gap: 3 },
  receiptInfoDivider: { width: 1, height: 28, marginHorizontal: 4 },
  receiptItemRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6 },
  receiptTotalRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  receiptCashBox: { borderRadius: 12, padding: 12, marginTop: 10 },

  // Customer picker
  custPickRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 14, borderBottomWidth: 1 },
  loyaltyBadge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 },

  // Modals & Discount Selector
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center', padding: 20 },
  modalCard: { width: '100%', maxWidth: 400, borderRadius: 20, padding: 20 },
  discountTypeSelector: { flexDirection: 'row', borderRadius: 12, padding: 4 },
  discountTypeBtn: { flex: 1, paddingVertical: 10, alignItems: 'center', borderRadius: 9 },
  customDiscInputWrap: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 12, paddingHorizontal: 12 },
  customDiscInput: { flex: 1, paddingVertical: 12, fontSize: 16 },
  quickPill: { paddingVertical: 6, paddingHorizontal: 12, borderRadius: 8 },
  previewBox: { borderRadius: 12, padding: 12 },
  modalBtnOutlined: { flex: 1, borderWidth: 1, borderRadius: 12, paddingVertical: 12, alignItems: 'center' },
  modalBtnPrimary: { flex: 1, borderRadius: 12, paddingVertical: 12, alignItems: 'center', flexDirection: 'row', justifyContent: 'center' },

  // Confirmation Modal
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.65)', justifyContent: 'center', alignItems: 'center', padding: 20 },
  confirmCard: { width: '100%', maxWidth: 460, borderRadius: 22, borderWidth: 1, padding: 22, elevation: 14, shadowColor: '#000', shadowOffset: { width: 0, height: 10 }, shadowOpacity: 0.35, shadowRadius: 24 },
  confirmIconCircle: { width: 42, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  confirmCustBox: { flexDirection: 'row', alignItems: 'center', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, borderWidth: 1, gap: 8 },
  confirmItemRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 9, borderBottomWidth: 1 },
  confirmPaySummary: { borderRadius: 14, padding: 14, borderWidth: 1 },
});
