import React, { useState, useCallback, useRef, useEffect } from 'react';
import { View, StyleSheet, ScrollView, TouchableOpacity, useWindowDimensions, Alert, RefreshControl, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Text } from 'react-native-paper';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../config/supabase';
import { useAppTheme } from '../../context/ThemeContext';
import { formatRupiah } from '../../constants/theme';
import { FONTS, TYPE } from '../../constants/typography';
import { Sheet, FormField, ClosingShiftModal, IconTile, BarberPoleStripe } from '../../components';
import { shiftService } from '../../services/shiftService';

interface ChartSeries {
  labels: string[];
  income: number[];
  expense: number[];
}

interface TopItem {
  name: string;
  count: number;
  revenue: number;
}

interface TopBarber {
  name: string;
  txCount: number;
  commission: number;
}

export const OwnerDashboard: React.FC = () => {
  const { user, outlet, outlets, switchOutlet, switchingOutlet, addBranch } = useAuth();
  const navigation = useNavigation<any>();
  const { colors } = useAppTheme();
  const { width: windowWidth } = useWindowDimensions();

  const isTablet = windowWidth >= 600;

  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [closingOpen, setClosingOpen] = useState(false);
  const [dailyIncome, setDailyIncome] = useState(0);
  const [yesterdayIncome, setYesterdayIncome] = useState<number | null>(null);
  const [pctChange, setPctChange] = useState<number>(0);
  const [dailyTxCount, setDailyTxCount] = useState(0);
  const [dailyExpense, setDailyExpense] = useState(0);
  const [chartMode, setChartMode] = useState<'daily' | 'monthly'>('daily');
  const [dailyChart, setDailyChart] = useState<ChartSeries>({ labels: [], income: [], expense: [] });
  const [monthlyChart, setMonthlyChart] = useState<ChartSeries>({ labels: [], income: [], expense: [] });
  const [topProducts, setTopProducts] = useState<TopItem[]>([]);
  const [topBarbers, setTopBarbers] = useState<TopBarber[]>([]);
  const [notifSheetOpen, setNotifSheetOpen] = useState(false);
  const [pendingBookingCount, setPendingBookingCount] = useState(0);
  const [notifications, setNotifications] = useState<Array<{ id: string; icon: string; color: string; title: string; subtitle: string; route: string }>>([]);

  // BHC-Style Quick Operational Health Metrics
  const [presentStaffCount, setPresentStaffCount] = useState(0);
  const [totalStaffCount, setTotalStaffCount] = useState(0);
  const [cashierShiftStatus, setCashierShiftStatus] = useState<string>('Memeriksa...');
  const [serviceRevenue, setServiceRevenue] = useState(0);
  const [productRevenue, setProductRevenue] = useState(0);
  const [pendingVoidCount, setPendingVoidCount] = useState(0);
  const [lowSuppliesCount, setLowSuppliesCount] = useState(0);

  const lastOutletRef = useRef<string | null>(null);
  const lastFetchTimeRef = useRef<number>(0);

  // Outlet switcher state
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [addBranchMode, setAddBranchMode] = useState(false);
  const [branchName, setBranchName] = useState('');
  const [branchPhone, setBranchPhone] = useState('');
  const [branchAddress, setBranchAddress] = useState('');
  const [addingBranch, setAddingBranch] = useState(false);

  // BHC-style Monthly Fixed Cost & Daily BEP (Break-Even Point) Tracker
  const [bepSheetOpen, setBepSheetOpen] = useState(false);
  const [rentCost, setRentCost] = useState('0');
  const [utilityCost, setUtilityCost] = useState('0');
  const [baseSalaryCost, setBaseSalaryCost] = useState('0');

  useEffect(() => {
    if (!user?.outlet_id) return;
    AsyncStorage.getItem(`@barberease_fixed_costs_${user.outlet_id}`).then((raw) => {
      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          setRentCost(String(parsed.rent || 0));
          setUtilityCost(String(parsed.utility || 0));
          setBaseSalaryCost(String(parsed.salary || 0));
        } catch {
          // ignore
        }
      }
    });
  }, [user?.outlet_id]);

  const saveFixedCosts = async () => {
    if (!user?.outlet_id) return;
    const payload = {
      rent: parseFloat(rentCost) || 0,
      utility: parseFloat(utilityCost) || 0,
      salary: parseFloat(baseSalaryCost) || 0,
    };
    await AsyncStorage.setItem(`@barberease_fixed_costs_${user.outlet_id}`, JSON.stringify(payload));
    setBepSheetOpen(false);
  };

  const totalMonthlyFixed = (parseFloat(rentCost) || 0) + (parseFloat(utilityCost) || 0) + (parseFloat(baseSalaryCost) || 0);
  const dailyFixedAmortized = Math.round(totalMonthlyFixed / 30);
  const dailyBepTarget = dailyFixedAmortized + dailyExpense;
  const bepProgressPct = dailyBepTarget > 0 ? Math.min(100, Math.round((dailyIncome / dailyBepTarget) * 100)) : 100;

  const handleSwitchOutlet = async (outletId: string) => {
    setSwitcherOpen(false);
    await switchOutlet(outletId);
  };

  const handleAddBranch = async () => {
    if (!branchName.trim()) {
      Alert.alert('Gagal', 'Nama cabang wajib diisi');
      return;
    }
    setAddingBranch(true);
    const { error } = await addBranch(branchName.trim(), branchPhone.trim(), branchAddress.trim());
    setAddingBranch(false);
    if (error) {
      Alert.alert('Gagal', error);
    } else {
      setAddBranchMode(false);
      setSwitcherOpen(false);
      setBranchName('');
      setBranchPhone('');
      setBranchAddress('');
      Alert.alert('Berhasil', `Cabang "${branchName.trim()}" berhasil ditambahkan dan diaktifkan.`);
    }
  };

  const openSwitcher = () => {
    setAddBranchMode(false);
    setSwitcherOpen(true);
  };

  const fetchStats = useCallback(async (force = false) => {
    if (!user?.outlet_id) return;
    const isSameOutlet = lastOutletRef.current === user.outlet_id;
    if (!force && isSameOutlet && Date.now() - lastFetchTimeRef.current < 15000) {
      return;
    }
    if (!isSameOutlet) {
      setLoading(true);
    }
    try {
      const now = new Date();
      const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
      const endOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();
      const todayLocal = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

      const startMonth6 = new Date(now.getFullYear(), now.getMonth() - 5, 1);
      const endMonth6 = new Date(now.getFullYear(), now.getMonth() + 1, 0);
      const startStrMonthly = startMonth6.toISOString().split('T')[0];
      const endStrMonthly = endMonth6.toISOString().split('T')[0];
      const startOfCurrMonthISO = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();

      // Consolidated parallel fetch
      // Fetch staff first so we can query attendance by their user_ids
      const staffRes = await supabase.from('profiles').select('id, name')
        .eq('outlet_id', user.outlet_id).in('role', ['employee', 'cashier']);
      const staffIds = (staffRes.data || []).map((s: any) => s.id);

      const [txResM, expResM, bookRes, supRes, prodLowRes, attTodayRes, voidReqRes] = await Promise.all([
        supabase.from('transactions').select('id, total_amount, created_at')
          .eq('outlet_id', user.outlet_id).eq('status', 'success')
          .gte('created_at', `${startStrMonthly}T00:00:00Z`).lte('created_at', `${endStrMonthly}T23:59:59Z`),
        supabase.from('expenses').select('amount, expense_date')
          .eq('outlet_id', user.outlet_id)
          .gte('expense_date', startStrMonthly).lte('expense_date', endStrMonthly),
        supabase.from('bookings').select('id, status, start_time')
          .eq('outlet_id', user.outlet_id).eq('booking_date', todayLocal)
          .in('status', ['pending', 'confirmed']),
        supabase.from('internal_supplies').select('id, name, stock, min_stock, unit')
          .eq('outlet_id', user.outlet_id),
        supabase.from('products_services').select('id, name, stock')
          .eq('outlet_id', user.outlet_id).eq('type', 'product').lte('stock', 5),
        staffIds.length > 0
          ? supabase.from('attendance').select('id, user_id, status')
              .in('user_id', staffIds).eq('date', todayLocal)
          : Promise.resolve({ data: [], error: null }),
        supabase.from('transactions').select('id')
          .eq('outlet_id', user.outlet_id).eq('status', 'pending_void'),
      ]);

      // Status kasir dibaca dari server (shift yang sedang terbuka).
      const shiftRes = await shiftService.current();
      if (shiftRes.ok) {
        setCashierShiftStatus(shiftRes.data ? `Buka (${formatRupiah(Number(shiftRes.data.opening_cash))})` : 'Belum Dibuka');
      }

      // Operational Attendance counts
      const presentList = (attTodayRes.data || []).filter((a: any) => a.status === 'present' || a.status === 'late');
      setPresentStaffCount(presentList.length);
      setTotalStaffCount((staffRes.data || []).length);

      // Pending Void count
      const pendingVoids = voidReqRes.data || [];
      setPendingVoidCount(pendingVoids.length);

      const activeBookings = bookRes.data || [];
      setPendingBookingCount(activeBookings.length);

      const notifList: Array<{ id: string; icon: string; color: string; title: string; subtitle: string; route: string }> = [];

      // Top priority alert: Void approval required
      if (pendingVoids.length > 0) {
        notifList.push({
          id: 'void_requests',
          icon: 'shield-alert',
          color: '#EF4444',
          title: `${pendingVoids.length} Pengajuan Batal (Void) Butuh Review`,
          subtitle: 'Kasir mengajukan pembatalan transaksi. Ketuk untuk verifikasi & setujui.',
          route: 'TransaksiTab',
        });
      }

      if (activeBookings.length > 0) {
        notifList.push({
          id: 'bookings',
          icon: 'calendar-clock',
          color: '#8B5CF6',
          title: `${activeBookings.length} Antrean Booking Hari Ini`,
          subtitle: 'Ketuk untuk kelola jadwal & antrean pelanggan',
          route: 'BookingQueue',
        });
      }
      const lowSupplies = (supRes.data || []).filter((s: any) => Number(s.stock) <= Number(s.min_stock));
      setLowSuppliesCount(lowSupplies.length);
      if (lowSupplies.length > 0) {
        notifList.push({
          id: 'supplies',
          icon: 'package-variant-closed-remove',
          color: '#EA580C',
          title: `${lowSupplies.length} Bahan Habis Pakai Menipis`,
          subtitle: lowSupplies.map((s: any) => `${s.name} (${s.stock} ${s.unit})`).slice(0, 3).join(', '),
          route: 'ManageInternalSupplies',
        });
      }
      const lowProds = prodLowRes.data || [];
      if (lowProds.length > 0) {
        notifList.push({
          id: 'products',
          icon: 'alert-circle-outline',
          color: '#DC2626',
          title: `${lowProds.length} Stok Produk Jual Hampir Habis`,
          subtitle: lowProds.map((p: any) => `${p.name} (sisa ${p.stock})`).slice(0, 3).join(', '),
          route: 'ManageProducts',
        });
      }
      setNotifications(notifList);

      const allTx = txResM.data || [];
      const allExp = expResM.data || [];

      // 1. Daily summary
      let dIncSum = 0, dCount = 0;
      const todayTxIds: string[] = [];
      const currMonthTxIds: string[] = [];
      const txByDate: Record<string, number> = {};
      const txByMo: Record<string, number> = {};

      allTx.forEach((t: any) => {
        const amt = Number(t.total_amount || 0);
        const ts = new Date(t.created_at).getTime();
        if (ts >= startOfDay && ts < endOfDay) {
          dIncSum += amt;
          dCount += 1;
          todayTxIds.push(t.id);
        }
        if (t.created_at >= startOfCurrMonthISO) {
          currMonthTxIds.push(t.id);
        }
        const dKey = t.created_at.split('T')[0];
        txByDate[dKey] = (txByDate[dKey] || 0) + amt;
        const mKey = t.created_at.substring(0, 7);
        txByMo[mKey] = (txByMo[mKey] || 0) + amt;
      });

      let dExpSum = 0;
      const expByDate: Record<string, number> = {};
      const expByMo: Record<string, number> = {};
      allExp.forEach((e: any) => {
        const amt = Number(e.amount || 0);
        if (e.expense_date === todayLocal) {
          dExpSum += amt;
        }
        expByDate[e.expense_date] = (expByDate[e.expense_date] || 0) + amt;
        const mKey = e.expense_date.substring(0, 7);
        expByMo[mKey] = (expByMo[mKey] || 0) + amt;
      });

      setDailyIncome(dIncSum);
      setDailyTxCount(dCount);
      setDailyExpense(dExpSum);

      const yesterday = new Date(now);
      yesterday.setDate(yesterday.getDate() - 1);
      const yKey = `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, '0')}-${String(yesterday.getDate()).padStart(2, '0')}`;
      const yAmt = txByDate[yKey] || 0;
      setYesterdayIncome(yAmt);
      if (yAmt > 0) {
        setPctChange(Math.round(((dIncSum - yAmt) / yAmt) * 100));
      } else if (dIncSum > 0) {
        setPctChange(100);
      } else {
        setPctChange(0);
      }

      // 2. Charts
      const dLabels: string[] = [], dInc: number[] = [], dExp: number[] = [];
      for (let i = 6; i >= 0; i--) {
        const d = new Date(now); d.setDate(d.getDate() - i);
        const ds = d.toISOString().split('T')[0];
        dLabels.push(d.toLocaleDateString('id-ID', { weekday: 'short' }).substring(0, 3));
        dInc.push(txByDate[ds] || 0);
        dExp.push(expByDate[ds] || 0);
      }
      setDailyChart({ labels: dLabels, income: dInc, expense: dExp });

      const mLabels: string[] = [], mInc: number[] = [], mExp: number[] = [];
      for (let i = 5; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        mLabels.push(d.toLocaleDateString('id-ID', { month: 'short' }));
        mInc.push(txByMo[k] || 0);
        mExp.push(expByMo[k] || 0);
      }
      setMonthlyChart({ labels: mLabels, income: mInc, expense: mExp });

      lastOutletRef.current = user.outlet_id;
      lastFetchTimeRef.current = Date.now();
      setLoading(false);

      // 3. Non-blocking top items fetch & service vs product revenue breakdown
      if (currMonthTxIds.length === 0) {
        setTopProducts([]);
        setTopBarbers([]);
        setServiceRevenue(0);
        setProductRevenue(0);
      } else {
        const { data: items } = await supabase
          .from('transaction_items')
          .select('transaction_id, quantity, price, commission_amount, product_service:products_services(name, type), employee:profiles(name)')
          .in('transaction_id', currMonthTxIds);

        if (items) {
          const prodMap: Record<string, { count: number; revenue: number }> = {};
          const barberMap: Record<string, { txCount: number; commission: number }> = {};
          let sRevToday = 0;
          let pRevToday = 0;
          const todaySet = new Set(todayTxIds);

          items.forEach((item: any) => {
            const pName = item.product_service?.name || 'Unknown';
            const itemType = item.product_service?.type || 'service';
            const itemRevenue = (Number(item.price) || 0) * (Number(item.quantity) || 1);

            // Calculate today's revenue breakdown
            if (todaySet.has(item.transaction_id)) {
              if (itemType === 'product') {
                pRevToday += itemRevenue;
              } else {
                sRevToday += itemRevenue;
              }
            }

            if (!prodMap[pName]) prodMap[pName] = { count: 0, revenue: 0 };
            prodMap[pName].count += item.quantity;
            prodMap[pName].revenue += itemRevenue;

            const eName = item.employee?.name;
            if (eName) {
              if (!barberMap[eName]) barberMap[eName] = { txCount: 0, commission: 0 };
              barberMap[eName].txCount += 1;
              barberMap[eName].commission += Number(item.commission_amount || 0);
            }
          });

          setServiceRevenue(sRevToday);
          setProductRevenue(pRevToday);

          setTopProducts(
            Object.entries(prodMap)
              .map(([name, v]) => ({ name, count: v.count, revenue: v.revenue }))
              .sort((a, b) => b.count - a.count)
              .slice(0, 5)
          );
          setTopBarbers(
            Object.entries(barberMap)
              .map(([name, v]) => ({ name, txCount: v.txCount, commission: v.commission }))
              .sort((a, b) => b.txCount - a.txCount)
              .slice(0, 5)
          );
        }
      }
    } catch {
      Alert.alert('Gagal', 'Tidak dapat memuat data dashboard.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user?.outlet_id]);

  useFocusEffect(useCallback(() => { fetchStats(false); }, [fetchStats]));

  const activeChart = chartMode === 'daily' ? dailyChart : monthlyChart;
  const maxVal = Math.max(...activeChart.income, ...activeChart.expense, 1);
  const chartHeight = 132;

  const MENU_GROUPS = [
    {
      title: 'MASTER DATA',
      items: [
        { title: 'Kategori', icon: 'view-grid-plus-outline', route: 'ManageCategories' },
        { title: 'Layanan &\nProduk', icon: 'content-cut', route: 'ManageProducts' },
        { title: 'Pelanggan', icon: 'account-circle-outline', route: 'ManageCustomers' },
      ],
    },
    {
      title: 'KEUANGAN',
      items: [
        { title: 'Pengeluaran', icon: 'wallet-outline', route: 'RecordExpense' },
        { title: 'Kategori\nBiaya', icon: 'label-multiple-outline', route: 'ManageExpenseCategories' },
        { title: 'Laporan', icon: 'chart-bar', route: 'Reports' },
      ],
    },
    {
      title: 'SDM',
      items: [
        { title: 'Karyawan', icon: 'badge-account-outline', route: 'ManageEmployees' },
        { title: 'Kehadiran', icon: 'fingerprint', route: 'Attendance' },
        { title: 'Slip Gaji', icon: 'receipt-text-check-outline', route: 'ManagePayslips' },
      ],
    },
    {
      title: 'OPERASIONAL & STOK',
      items: [
        { title: 'Bahan Habis\nPakai', icon: 'package-variant-closed', route: 'ManageInternalSupplies' },
        { title: 'Audit Log', icon: 'shield-check-outline', route: 'AuditLog' },
        { title: 'Komisi', icon: 'cash-multiple', route: 'CommissionReport' },
      ],
    },
  ];

  const userName = user?.name?.split(' ')[0] || 'Owner';
  const initials = (user?.name || 'O').split(' ').map((w: string) => w[0]).join('').substring(0, 2).toUpperCase();
  const todayStr = new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
  const dailyNetProfit = dailyIncome - dailyExpense;

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]} edges={['top']}>
      <ScrollView
        contentContainerStyle={{ paddingBottom: 120 }}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); fetchStats(true); }} />}
      >
        <View style={styles.centerWrapper}>
          {/* Header */}
        <View style={styles.header}>
          <TouchableOpacity
            style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}
            activeOpacity={0.75}
            onPress={() => navigation.navigate('ProfileOutlet')}
          >
            <View style={[styles.avatar, { backgroundColor: colors.text }]}>
              <Text style={[styles.avatarText, { color: colors.surface }]}>{initials}</Text>
            </View>
            <View style={{ marginLeft: 12, flex: 1 }}>
              <Text style={[{ ...TYPE.bodyMuted }, { color: colors.textSecondary }]}>Halo, {userName}</Text>
              <Text style={[{ ...TYPE.title }, { color: colors.text }]}>{outlet?.name || 'Outlet'}</Text>
            </View>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.notifBtn, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}
            activeOpacity={0.75}
            onPress={() => setNotifSheetOpen(true)}
          >
            <MaterialCommunityIcons name="bell-outline" size={20} color={colors.text} />
            {notifications.length > 0 && (
              <View style={[styles.notifDot, { backgroundColor: colors.accent, borderColor: colors.surface }]} />
            )}
          </TouchableOpacity>
        </View>

        {/* Multi-Branch Selector Card */}
        <View style={styles.branchBarContainer}>
          <TouchableOpacity
            style={[styles.branchSelectorCard, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}
            activeOpacity={0.7}
            onPress={openSwitcher}
          >
            <View style={[styles.branchIconWrapper, { backgroundColor: colors.fill }]}>
              <MaterialCommunityIcons name="storefront-outline" size={20} color={colors.accent} />
            </View>
            <View style={{ flex: 1, marginLeft: 12 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Text style={[{ ...TYPE.monoXs }, { color: colors.textSecondary, letterSpacing: 0.5 }]}>CABANG AKTIF</Text>
                {outlets.length > 1 && (
                  <View style={[styles.branchCountPill, { backgroundColor: colors.accentLight }]}>
                    <Text style={[styles.branchCountText, { color: colors.accent }]}>{outlets.length} Cabang</Text>
                  </View>
                )}
              </View>
              <Text style={[{ ...TYPE.title }, { color: colors.text, fontSize: 15, marginTop: 2 }]} numberOfLines={1}>
                {outlet?.name || 'Pilih Cabang'}
              </Text>
            </View>
            <View style={[styles.switchChevronPill, { backgroundColor: colors.fill, borderColor: colors.borderSubtle }]}>
              <Text style={[{ ...TYPE.labelSemiBold }, { color: colors.text, fontSize: 12, marginRight: 2 }]}>Ganti</Text>
              <MaterialCommunityIcons name="chevron-down" size={16} color={colors.text} />
            </View>
          </TouchableOpacity>
        </View>

        {/* Hero Card with Barber Pole & Gold Trim */}
        <View style={[styles.heroCard, { backgroundColor: '#18181B', borderColor: 'rgba(212,175,55,0.3)', borderWidth: 1 }]}>
          <BarberPoleStripe height={4} style={{ marginBottom: 14 }} />
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <MaterialCommunityIcons name="finance" size={16} color={colors.accent} />
              <Text style={[{ ...TYPE.labelXs }, { color: '#A1A1AA', letterSpacing: 0.5 }]}>PENDAPATAN TOKO HARI INI</Text>
            </View>
            <Text style={[{ ...TYPE.monoXs }, { color: '#A1A1AA' }]}>{todayStr}</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', flexWrap: 'wrap' }}>
            <Text style={[styles.heroAmount, { fontFamily: FONTS.monoSemiBold, color: '#FFFFFF' }]}>
              {loading ? '—' : formatRupiah(dailyIncome)}
            </Text>
            {yesterdayIncome !== null && (
              <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: pctChange >= 0 ? 'rgba(45,159,92,0.25)' : 'rgba(239,68,68,0.25)', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, marginTop: 4 }}>
                <MaterialCommunityIcons name={pctChange >= 0 ? 'trending-up' : 'trending-down'} size={15} color={pctChange >= 0 ? '#4ADE80' : '#F87171'} />
                <Text style={{ color: pctChange >= 0 ? '#4ADE80' : '#F87171', fontSize: 11, fontFamily: FONTS.monoSemiBold, marginLeft: 4 }}>
                  {pctChange >= 0 ? `+${pctChange}%` : `${pctChange}%`} vs kemarin
                </Text>
              </View>
            )}
          </View>

          {/* Laba Bersih Hari Ini */}
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8, marginTop: 10 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <MaterialCommunityIcons name="wallet-outline" size={16} color={colors.textLight} />
              <Text style={[TYPE.labelSemiBold, { color: colors.textLight }]}>Laba Bersih Hari Ini</Text>
            </View>
            <Text style={[{ fontSize: 15, fontWeight: '700', fontFamily: FONTS.monoSemiBold, color: dailyNetProfit >= 0 ? '#4ADE80' : '#F87171' }]}>
              {loading ? '—' : (dailyNetProfit >= 0 ? `+${formatRupiah(dailyNetProfit)}` : `-${formatRupiah(Math.abs(dailyNetProfit))}`)}
            </Text>
          </View>

          {/* Mini 7-Day Trend Sparkline Visual */}
          {dailyChart.labels.length > 0 && (
            <View style={{ marginTop: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.1)' }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <Text style={[{ ...TYPE.labelXs }, { color: colors.textLight, letterSpacing: 0.5 }]}>TREN OMZET 7 HARI TERAKHIR</Text>
                <Text style={[{ ...TYPE.monoXs }, { color: colors.accent, fontWeight: '600' }]}>
                  Puncak: {formatRupiah(Math.max(...dailyChart.income, 0))}
                </Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: 44, gap: 4 }}>
                {dailyChart.labels.map((dayLabel, idx) => {
                  const val = dailyChart.income[idx] || 0;
                  const maxInc = Math.max(...dailyChart.income, 1);
                  const barH = Math.max(5, Math.round((val / maxInc) * 36));
                  const isToday = idx === dailyChart.labels.length - 1;
                  return (
                    <View key={dayLabel + idx} style={{ flex: 1, alignItems: 'center', justifyContent: 'flex-end' }}>
                      <View
                        style={{
                          width: '80%',
                          maxWidth: 18,
                          height: barH,
                          borderRadius: 4,
                          backgroundColor: isToday ? colors.accent : (val > 0 ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.15)'),
                        }}
                      />
                      <Text style={[{ fontSize: 10, fontFamily: FONTS.mono, marginTop: 4, color: isToday ? colors.accent : colors.textLight }]}>
                        {dayLabel}
                      </Text>
                    </View>
                  );
                })}
              </View>
            </View>
          )}

          <View style={[styles.heroDivider, { backgroundColor: 'rgba(255,255,255,0.12)' }]} />

          <View style={{ flexDirection: 'row' }}>
            <TouchableOpacity style={styles.heroStat} onPress={() => navigation.navigate('TransaksiTab')}>
              <Text style={[{ ...TYPE.label }, { color: '#A1A1AA' }]}>Transaksi</Text>
              <Text style={[{ ...TYPE.monoTitle }, { color: '#FFFFFF' }]}>{loading ? '—' : dailyTxCount}</Text>
            </TouchableOpacity>
            <View style={[styles.heroStatDivider, { backgroundColor: 'rgba(255,255,255,0.12)' }]} />
            <TouchableOpacity style={styles.heroStat} onPress={() => navigation.navigate('RecordExpense')}>
              <Text style={[{ ...TYPE.label }, { color: '#A1A1AA' }]}>Pengeluaran</Text>
              <Text style={[{ ...TYPE.monoTitle }, { color: '#FFFFFF' }]}>{loading ? '—' : formatRupiah(dailyExpense)}</Text>
            </TouchableOpacity>
            <View style={[styles.heroStatDivider, { backgroundColor: 'rgba(255,255,255,0.12)' }]} />
            <TouchableOpacity style={styles.heroStat} onPress={() => navigation.navigate('LaporanTab')}>
              <Text style={[{ ...TYPE.label }, { color: '#A1A1AA' }]}>Laporan</Text>
              <MaterialCommunityIcons name="arrow-right" size={18} color="#A1A1AA" style={{ marginTop: 4 }} />
            </TouchableOpacity>
          </View>
        </View>

        {/* BHC-Style Daily BEP & Fixed Cost Amortization Card */}
        <TouchableOpacity
          style={[styles.chartCard, { backgroundColor: colors.surface, borderColor: colors.borderSubtle, marginTop: 0, marginBottom: 14 }]}
          activeOpacity={0.8}
          onPress={() => setBepSheetOpen(true)}
        >
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
              <IconTile icon="trending-up" size={18} tileSize={34} radius={10} />
              <View style={{ marginLeft: 10, flex: 1 }}>
                <Text style={[TYPE.cardTitle, { color: colors.text, fontSize: 13 }]}>
                  Target Titik Impas (BEP) Harian
                </Text>
                <Text style={[TYPE.label, { color: colors.textSecondary, fontSize: 11 }]}>
                  {dailyBepTarget > 0
                    ? `Beban Harian: ${formatRupiah(dailyBepTarget)} (Tetap ${formatRupiah(dailyFixedAmortized)} + Ops ${formatRupiah(dailyExpense)})`
                    : 'Ketuk untuk atur beban tetap bulanan (Sewa, Listrik, Gaji)'}
                </Text>
              </View>
            </View>
            <View
              style={{
                paddingHorizontal: 8,
                paddingVertical: 4,
                borderRadius: 8,
                backgroundColor: dailyIncome >= dailyBepTarget && dailyBepTarget > 0 ? colors.successLight : colors.warningLight,
              }}
            >
              <Text
                style={{
                  fontSize: 11,
                  fontFamily: FONTS.monoSemiBold,
                  color: dailyIncome >= dailyBepTarget && dailyBepTarget > 0 ? colors.successInk : colors.warningInk,
                }}
              >
                {dailyBepTarget > 0 ? `${bepProgressPct}% BEP` : 'Atur BEP'}
              </Text>
            </View>
          </View>
          {dailyBepTarget > 0 && (
            <View style={[styles.barBg, { backgroundColor: colors.fill, marginTop: 10, height: 7 }]}>
              <View
                style={[
                  styles.barFill,
                  {
                    width: `${bepProgressPct}%`,
                    height: 7,
                    backgroundColor: dailyIncome >= dailyBepTarget ? colors.success : colors.accent,
                  },
                ]}
              />
            </View>
          )}
        </TouchableOpacity>

        {/* BHC-Style Ringkasan Cepat Toko (Live Store Health 4-Widget Grid) */}
        <View style={{ marginBottom: 14 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, paddingHorizontal: 2 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <MaterialCommunityIcons name="view-dashboard-variant-outline" size={16} color={colors.accent} />
              <Text style={[{ ...TYPE.overline }, { color: colors.textLight, letterSpacing: 0.6 }]}>
                RINGKASAN OPERASIONAL OUTLET
              </Text>
            </View>
            <Text style={[{ ...TYPE.monoXs }, { color: colors.textSecondary }]}>Realtime</Text>
          </View>

          {/* Pending Void Urgent Callout (if any) */}
          {pendingVoidCount > 0 && (
            <TouchableOpacity
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                backgroundColor: 'rgba(239, 68, 68, 0.1)',
                borderColor: 'rgba(239, 68, 68, 0.4)',
                borderWidth: 1,
                borderRadius: 14,
                padding: 12,
                marginBottom: 10,
              }}
              activeOpacity={0.8}
              onPress={() => navigation.navigate('TransaksiTab')}
            >
              <MaterialCommunityIcons name="shield-alert" size={24} color="#EF4444" />
              <View style={{ flex: 1, marginLeft: 10 }}>
                <Text style={[{ ...TYPE.title }, { fontSize: 13, color: '#EF4444' }]}>
                  {pendingVoidCount} Pengajuan Void Butuh Review
                </Text>
                <Text style={[{ ...TYPE.label }, { color: colors.textSecondary, fontSize: 11 }]}>
                  Kasir mengajukan pembatalan nota. Ketuk untuk tinjau & setujui.
                </Text>
              </View>
              <MaterialCommunityIcons name="chevron-right" size={20} color="#EF4444" />
            </TouchableOpacity>
          )}

          {/* 4 Health Widgets Grid */}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            {/* Widget 1: Barber Hadir */}
            <TouchableOpacity
              style={{
                flex: 1,
                minWidth: '47%',
                backgroundColor: colors.surface,
                borderColor: colors.borderSubtle,
                borderWidth: 1,
                borderRadius: 14,
                padding: 12,
              }}
              activeOpacity={0.7}
              onPress={() => navigation.navigate('Attendance')}
            >
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <View style={{ width: 32, height: 32, borderRadius: 8, backgroundColor: '#E0F2FE', alignItems: 'center', justifyContent: 'center' }}>
                  <MaterialCommunityIcons name="account-check-outline" size={18} color="#0284C7" />
                </View>
                <Text style={[{ ...TYPE.monoXs }, { color: presentStaffCount > 0 ? colors.success : colors.textLight, fontWeight: '700' }]}>
                  {totalStaffCount > 0 ? `${Math.round((presentStaffCount / totalStaffCount) * 100)}%` : '0%'}
                </Text>
              </View>
              <Text style={[{ ...TYPE.title }, { fontSize: 16, marginTop: 8, color: colors.text }]}>
                {loading ? '—' : `${presentStaffCount} / ${totalStaffCount || 0}`}
              </Text>
              <Text style={[{ ...TYPE.labelXs }, { color: colors.textSecondary, marginTop: 2 }]}>
                Staf Hadir Hari Ini
              </Text>
            </TouchableOpacity>

            {/* Widget 2: Kasir Aktif / Shift */}
            <TouchableOpacity
              style={{
                flex: 1,
                minWidth: '47%',
                backgroundColor: colors.surface,
                borderColor: colors.borderSubtle,
                borderWidth: 1,
                borderRadius: 14,
                padding: 12,
              }}
              activeOpacity={0.7}
              onPress={() => setClosingOpen(true)}
            >
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <View style={{ width: 32, height: 32, borderRadius: 8, backgroundColor: '#FEF3C7', alignItems: 'center', justifyContent: 'center' }}>
                  <MaterialCommunityIcons name="cash-register" size={18} color="#D97706" />
                </View>
                <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: cashierShiftStatus.includes('Buka') ? '#22C55E' : '#9CA3AF' }} />
              </View>
              <Text style={[{ ...TYPE.title }, { fontSize: 14, marginTop: 8, color: colors.text }]} numberOfLines={1}>
                {loading ? '—' : cashierShiftStatus}
              </Text>
              <Text style={[{ ...TYPE.labelXs }, { color: colors.textSecondary, marginTop: 2 }]}>
                Status Shift Kasir
              </Text>
            </TouchableOpacity>

            {/* Widget 3: Proporsi Omzet Layanan vs Produk */}
            <View
              style={{
                flex: 1,
                minWidth: '47%',
                backgroundColor: colors.surface,
                borderColor: colors.borderSubtle,
                borderWidth: 1,
                borderRadius: 14,
                padding: 12,
              }}
            >
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <View style={{ width: 32, height: 32, borderRadius: 8, backgroundColor: '#F3E8FF', alignItems: 'center', justifyContent: 'center' }}>
                  <MaterialCommunityIcons name="chart-pie" size={18} color="#9333EA" />
                </View>
                <Text style={[{ ...TYPE.monoXs }, { color: colors.textLight }]}>
                  {dailyIncome > 0 ? `${Math.round((serviceRevenue / (serviceRevenue + productRevenue || 1)) * 100)}% Servis` : '0%'}
                </Text>
              </View>
              <Text style={[{ ...TYPE.monoTitle }, { fontSize: 13, marginTop: 8, color: colors.text }]} numberOfLines={1}>
                {formatRupiah(serviceRevenue)}
              </Text>
              <Text style={[{ ...TYPE.labelXs }, { color: colors.textSecondary, marginTop: 2 }]}>
                Layanan · Prod {formatRupiah(productRevenue)}
              </Text>
            </View>

            {/* Widget 4: Stok Kritis / Restok Bahan */}
            <TouchableOpacity
              style={{
                flex: 1,
                minWidth: '47%',
                backgroundColor: colors.surface,
                borderColor: lowSuppliesCount > 0 ? 'rgba(234, 88, 12, 0.4)' : colors.borderSubtle,
                borderWidth: 1,
                borderRadius: 14,
                padding: 12,
              }}
              activeOpacity={0.7}
              onPress={() => navigation.navigate('ManageInternalSupplies')}
            >
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <View style={{ width: 32, height: 32, borderRadius: 8, backgroundColor: lowSuppliesCount > 0 ? '#FFEDD5' : colors.fill, alignItems: 'center', justifyContent: 'center' }}>
                  <MaterialCommunityIcons name="package-variant-closed" size={18} color={lowSuppliesCount > 0 ? '#EA580C' : colors.textLight} />
                </View>
                {lowSuppliesCount > 0 && (
                  <View style={{ backgroundColor: '#EA580C', borderRadius: 8, paddingHorizontal: 6, paddingVertical: 1 }}>
                    <Text style={{ color: '#FFFFFF', fontSize: 10, fontFamily: FONTS.monoSemiBold }}>Restok</Text>
                  </View>
                )}
              </View>
              <Text style={[{ ...TYPE.title }, { fontSize: 15, marginTop: 8, color: lowSuppliesCount > 0 ? '#EA580C' : colors.text }]}>
                {loading ? '—' : `${lowSuppliesCount} Bahan Menipis`}
              </Text>
              <Text style={[{ ...TYPE.labelXs }, { color: colors.textSecondary, marginTop: 2 }]}>
                Bahan Habis Pakai & PO WA
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Action Buttons */}
        <TouchableOpacity
          style={[styles.openPosBtn, { backgroundColor: colors.accent }]}
          activeOpacity={0.8}
          onPress={() => navigation.navigate('POS')}
        >
          <MaterialCommunityIcons name="point-of-sale" size={26} color="#FFFFFF" />
          <View style={{ flex: 1, marginLeft: 14 }}>
            <Text style={[{ ...TYPE.title }, { color: '#FFFFFF' }]}>Buka Kasir</Text>
            <Text style={[{ ...TYPE.label }, { color: colors.accentOnAccent }]}>Mulai transaksi baru</Text>
          </View>
          <MaterialCommunityIcons name="arrow-right" size={22} color="#FFFFFF" />
        </TouchableOpacity>

        <View style={styles.actionRow}>
          <TouchableOpacity
            style={[styles.actionBtn, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}
            onPress={() => navigation.navigate('BookingQueue')}
          >
            <MaterialCommunityIcons name="calendar-month-outline" size={20} color="#8B5CF6" />
            <Text style={[{ ...TYPE.body }, { color: colors.text, marginLeft: 6, fontSize: 12 }]}>Booking</Text>
            {pendingBookingCount > 0 && (
              <View style={{ backgroundColor: '#8B5CF6', borderRadius: 10, paddingHorizontal: 6, paddingVertical: 1, marginLeft: 6 }}>
                <Text style={{ color: '#FFFFFF', fontSize: 10, fontFamily: FONTS.monoSemiBold }}>{pendingBookingCount}</Text>
              </View>
            )}
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.actionBtn, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}
            onPress={() => navigation.navigate('CustomerBooking', { outletId: outlet?.id })}
          >
            <MaterialCommunityIcons name="web" size={20} color="#2563EB" />
            <Text style={[{ ...TYPE.body }, { color: colors.text, marginLeft: 6, fontSize: 12 }]}>Link Kiosk</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.actionBtn, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}
            onPress={() => setClosingOpen(true)}
          >
            <MaterialCommunityIcons name="cash-register" size={20} color="#0D9488" />
            <Text style={[{ ...TYPE.body }, { color: colors.text, marginLeft: 6, fontSize: 12 }]}>Tutup Kasir</Text>
          </TouchableOpacity>
        </View>

        {/* Menu Groups with Vibrant Android IconTiles */}
        {MENU_GROUPS.map((group) => (
          <View key={group.title} style={styles.menuGroup}>
            <Text style={[{ ...TYPE.overline }, { color: colors.textLight, paddingHorizontal: 18 }]}>{group.title}</Text>
            <View style={styles.menuRow}>
              {group.items.map((item) => (
                <TouchableOpacity
                  key={item.title}
                  style={[styles.menuTile, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}
                  activeOpacity={0.7}
                  onPress={() => navigation.navigate(item.route)}
                >
                  <IconTile icon={item.icon} size={23} tileSize={46} radius={15} />
                  <Text style={[styles.menuTileLabel, { color: colors.text, fontFamily: FONTS.sansSemiBold }]} numberOfLines={2}>{item.title}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        ))}

        {/* Bar Chart */}
        <View style={[styles.chartCard, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
          <View style={styles.chartHeader}>
            <Text style={[{ ...TYPE.cardTitle }, { color: colors.text }]}>Pendapatan vs Pengeluaran</Text>
            <View style={[styles.segmented, { backgroundColor: colors.fillStrong }]}>
              {(['daily', 'monthly'] as const).map((mode) => (
                <TouchableOpacity
                  key={mode}
                  style={[styles.segBtn, chartMode === mode && { backgroundColor: colors.text }]}
                  onPress={() => setChartMode(mode)}
                >
                  <Text style={[{ ...TYPE.labelSemiBold }, { color: chartMode === mode ? colors.surface : colors.textSecondary }]}>
                    {mode === 'daily' ? 'Harian' : 'Bulanan'}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          {activeChart.labels.length > 0 ? (
            <>
              <View style={{ height: chartHeight, flexDirection: 'row', alignItems: 'flex-end', gap: 0, marginTop: 16 }}>
                {activeChart.labels.map((label, i) => {
                  const incH = maxVal > 0 ? (activeChart.income[i] / maxVal) * chartHeight : 0;
                  const expH = maxVal > 0 ? (activeChart.expense[i] / maxVal) * chartHeight : 0;
                  return (
                    <View key={label} style={{ flex: 1, alignItems: 'center' }}>
                      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 3, height: chartHeight }}>
                        <View style={{ width: 9, height: Math.max(incH, 2), borderRadius: 4, backgroundColor: colors.text }} />
                        <View style={{ width: 9, height: Math.max(expH, 2), borderRadius: 4, backgroundColor: colors.accent }} />
                      </View>
                    </View>
                  );
                })}
              </View>
              <View style={{ flexDirection: 'row', marginTop: 8 }}>
                {activeChart.labels.map((label) => (
                  <View key={label} style={{ flex: 1, alignItems: 'center' }}>
                    <Text style={[{ ...TYPE.monoXs }, { color: colors.textLight }]}>{label}</Text>
                  </View>
                ))}
              </View>
              <View style={[styles.legendRow, { borderTopColor: colors.divider }]}>
                <View style={styles.legendItem}>
                  <View style={[styles.legendDot, { backgroundColor: colors.text }]} />
                  <Text style={[{ ...TYPE.label }, { color: colors.textSecondary }]}>Pendapatan</Text>
                </View>
                <View style={styles.legendItem}>
                  <View style={[styles.legendDot, { backgroundColor: colors.accent }]} />
                  <Text style={[{ ...TYPE.label }, { color: colors.textSecondary }]}>Pengeluaran</Text>
                </View>
              </View>
            </>
          ) : (
            <View style={{ paddingVertical: 40, alignItems: 'center' }}>
              <MaterialCommunityIcons name="chart-bar" size={36} color={colors.divider} />
              <Text style={[{ ...TYPE.bodyMuted }, { color: colors.textLight, marginTop: 8 }]}>Belum ada data grafik</Text>
            </View>
          )}
        </View>

        {/* Top Products */}
        {topProducts.length > 0 && (
          <View style={[styles.chartCard, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
            <Text style={[{ ...TYPE.cardTitle }, { color: colors.text, marginBottom: 14 }]}>Layanan & Produk Terlaris</Text>
            {topProducts.map((item, idx) => {
              const maxCount = topProducts[0]?.count || 1;
              const pct = (item.count / maxCount) * 100;
              return (
                <View key={item.name} style={{ marginBottom: idx < topProducts.length - 1 ? 12 : 0 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
                    <Text style={[{ ...TYPE.body }, { color: colors.text }]} numberOfLines={1}>{idx + 1}. {item.name}</Text>
                    <Text style={[{ ...TYPE.monoXs }, { color: colors.textSecondary }]}>{item.count}x · {formatRupiah(item.revenue)}</Text>
                  </View>
                  <View style={[styles.barBg, { backgroundColor: colors.fill }]}>
                    <View style={[styles.barFill, { width: `${pct}%`, backgroundColor: colors.accent }]} />
                  </View>
                </View>
              );
            })}
          </View>
        )}

        {/* Top Barbers */}
        {topBarbers.length > 0 && (
          <View style={[styles.chartCard, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
            <Text style={[{ ...TYPE.cardTitle }, { color: colors.text, marginBottom: 14 }]}>Barber Terpopuler</Text>
            {topBarbers.map((barber, idx) => {
              const maxTx = topBarbers[0]?.txCount || 1;
              const pct = (barber.txCount / maxTx) * 100;
              return (
                <View key={barber.name} style={{ marginBottom: idx < topBarbers.length - 1 ? 12 : 0 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
                    <Text style={[{ ...TYPE.body }, { color: colors.text }]} numberOfLines={1}>{idx + 1}. {barber.name}</Text>
                    <Text style={[{ ...TYPE.monoXs }, { color: colors.textSecondary }]}>{barber.txCount} layanan · {formatRupiah(barber.commission)}</Text>
                  </View>
                  <View style={[styles.barBg, { backgroundColor: colors.fill }]}>
                    <View style={[styles.barFill, { width: `${pct}%`, backgroundColor: colors.text }]} />
                  </View>
                </View>
              );
            })}
          </View>
        )}
        </View>
      </ScrollView>

      {/* Switching overlay */}
      {switchingOutlet && (
        <View style={[styles.switchOverlay, { backgroundColor: colors.backdrop }]}>
          <ActivityIndicator size="large" color={colors.accent} />
          <Text style={[{ ...TYPE.body }, { color: '#FFF', marginTop: 12 }]}>Beralih cabang...</Text>
        </View>
      )}

      {/* Outlet Switcher Sheet */}
      <Sheet
        visible={switcherOpen}
        onClose={() => { setSwitcherOpen(false); setAddBranchMode(false); }}
        title={addBranchMode ? 'Tambah Cabang Baru' : 'Pilih Cabang'}
        footer={
          addBranchMode ? (
            <TouchableOpacity
              style={[styles.addBranchBtn, { backgroundColor: colors.accent, opacity: addingBranch ? 0.6 : 1 }]}
              onPress={handleAddBranch}
              disabled={addingBranch}
            >
              {addingBranch ? (
                <ActivityIndicator size="small" color="#FFF" />
              ) : (
                <Text style={[{ ...TYPE.body }, { color: '#FFF', fontFamily: FONTS.sansSemiBold }]}>Simpan Cabang</Text>
              )}
            </TouchableOpacity>
          ) : undefined
        }
      >
        {addBranchMode ? (
          <>
            <FormField label="Nama Cabang" value={branchName} onChangeText={setBranchName} placeholder="cth: Cabang Kemang" />
            <FormField label="Telepon" value={branchPhone} onChangeText={setBranchPhone} placeholder="cth: 08123456789" />
            <FormField label="Alamat" value={branchAddress} onChangeText={setBranchAddress} placeholder="cth: Jl. Kemang Raya No. 10" multiline />
          </>
        ) : (
          <>
            {outlets.map((o) => (
              <TouchableOpacity
                key={o.id}
                style={[
                  styles.outletRow,
                  { borderColor: colors.borderSubtle },
                  o.id === user?.outlet_id && { backgroundColor: colors.fillStrong, borderColor: colors.text },
                ]}
                onPress={() => handleSwitchOutlet(o.id)}
                activeOpacity={0.7}
              >
                <View style={{ flex: 1 }}>
                  <Text style={[{ ...TYPE.body }, { color: colors.text, fontFamily: FONTS.sansSemiBold }]}>{o.name}</Text>
                  {o.address ? (
                    <Text style={[{ ...TYPE.label }, { color: colors.textSecondary, marginTop: 2 }]} numberOfLines={1}>{o.address}</Text>
                  ) : null}
                </View>
                {o.id === user?.outlet_id && (
                  <MaterialCommunityIcons name="check-circle" size={22} color={colors.text} />
                )}
              </TouchableOpacity>
            ))}
            <TouchableOpacity
              style={[styles.addBranchRow, { borderColor: colors.borderSubtle }]}
              onPress={() => setAddBranchMode(true)}
            >
              <MaterialCommunityIcons name="plus-circle-outline" size={22} color={colors.accent} />
              <Text style={[{ ...TYPE.body }, { color: colors.accent, marginLeft: 10, fontFamily: FONTS.sansSemiBold }]}>Tambah Cabang Baru</Text>
            </TouchableOpacity>
          </>
        )}
      </Sheet>

      {/* Monthly Fixed Cost & BEP Sheet */}
      <Sheet
        visible={bepSheetOpen}
        onClose={() => setBepSheetOpen(false)}
        title="Beban Tetap Bulanan & Target BEP"
        footer={
          <TouchableOpacity
            style={[styles.addBranchBtn, { backgroundColor: colors.accent }]}
            onPress={saveFixedCosts}
          >
            <Text style={[{ ...TYPE.body }, { color: '#FFF', fontFamily: FONTS.sansSemiBold }]}>Simpan Target BEP</Text>
          </TouchableOpacity>
        }
      >
        <Text style={[TYPE.label, { color: colors.textSecondary, marginBottom: 14, lineHeight: 18 }]}>
          Masukkan estimasi biaya tetap bulanan outlet Anda. Sistem akan membagi secara proporsional (/30 hari) untuk menghitung Target Titik Impas (BEP) harian secara otomatis.
        </Text>
        <FormField
          label="SEWA TEMPAT / RUKO PER BULAN"
          type="money"
          value={rentCost}
          onChangeText={setRentCost}
          placeholder="0"
        />
        <FormField
          label="LISTRIK, AIR & INTERNET PER BULAN"
          type="money"
          value={utilityCost}
          onChangeText={setUtilityCost}
          placeholder="0"
        />
        <FormField
          label="GAJI POKOK TETAP & LAINNYA PER BULAN"
          type="money"
          value={baseSalaryCost}
          onChangeText={setBaseSalaryCost}
          placeholder="0"
        />
        <View style={{ padding: 12, borderRadius: 12, backgroundColor: colors.fill, marginTop: 4 }}>
          <Text style={[TYPE.label, { color: colors.textSecondary }]}>Total Beban Tetap Bulanan: {formatRupiah(totalMonthlyFixed)}</Text>
          <Text style={[TYPE.cardTitle, { color: colors.accent, marginTop: 4 }]}>
            Amortisasi Beban Harian: {formatRupiah(dailyFixedAmortized)} / hari
          </Text>
        </View>
      </Sheet>

      {/* Notifications Sheet */}
      <Sheet
        visible={notifSheetOpen}
        onClose={() => setNotifSheetOpen(false)}
        title="Notifikasi & Peringatan Toko"
      >
        {notifications.length === 0 ? (
          <View style={{ paddingVertical: 28, alignItems: 'center' }}>
            <MaterialCommunityIcons name="check-decagram-outline" size={44} color={colors.success} />
            <Text style={[TYPE.cardTitle, { color: colors.text, marginTop: 10 }]}>Semua Operasional Aman</Text>
            <Text style={[TYPE.bodyMuted, { color: colors.textSecondary, marginTop: 4, textAlign: 'center' }]}>
              Tidak ada antrean booking tertunda atau stok barang yang menipis saat ini.
            </Text>
          </View>
        ) : (
          notifications.map((n) => (
            <TouchableOpacity
              key={n.id}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                padding: 14,
                borderRadius: 14,
                borderWidth: 1,
                borderColor: colors.borderSubtle,
                backgroundColor: colors.surface,
                marginBottom: 10,
              }}
              activeOpacity={0.75}
              onPress={() => {
                setNotifSheetOpen(false);
                navigation.navigate(n.route);
              }}
            >
              <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: `${n.color}18`, alignItems: 'center', justifyContent: 'center' }}>
                <MaterialCommunityIcons name={n.icon as any} size={22} color={n.color} />
              </View>
              <View style={{ flex: 1, marginLeft: 12 }}>
                <Text style={[TYPE.body, { color: colors.text }]}>{n.title}</Text>
                <Text style={[TYPE.label, { color: colors.textSecondary, marginTop: 2 }]} numberOfLines={2}>{n.subtitle}</Text>
              </View>
              <MaterialCommunityIcons name="chevron-right" size={20} color={colors.textLight} />
            </TouchableOpacity>
          ))
        )}
      </Sheet>

      <ClosingShiftModal visible={closingOpen} onClose={() => setClosingOpen(false)} />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  centerWrapper: { maxWidth: 680, width: '100%', alignSelf: 'center' },
  header: {
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 14,
    flexDirection: 'row',
    alignItems: 'center',
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { fontSize: 15, fontWeight: '700' },
  notifBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  notifDot: {
    position: 'absolute',
    top: 9,
    right: 10,
    width: 7,
    height: 7,
    borderRadius: 4,
    borderWidth: 1.5,
  },
  heroCard: {
    marginHorizontal: 18,
    borderRadius: 22,
    padding: 20,
    marginBottom: 14,
  },
  heroAmount: {
    fontSize: 32,
    fontWeight: '600',
    marginTop: 8,
    letterSpacing: -0.64,
  },
  heroDivider: { height: 1, marginVertical: 18 },
  heroStat: { flex: 1, alignItems: 'center' },
  heroStatDivider: { width: 1, height: '80%', alignSelf: 'center' },
  openPosBtn: {
    marginHorizontal: 18,
    borderRadius: 18,
    padding: 18,
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
  },
  actionRow: {
    flexDirection: 'row',
    gap: 10,
    marginHorizontal: 18,
    marginBottom: 22,
  },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
  },
  menuGroup: { marginBottom: 18 },
  menuRow: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 18,
    marginTop: 10,
  },
  menuTile: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 16,
    paddingVertical: 14,
    paddingHorizontal: 10,
    alignItems: 'center',
  },
  menuTileLabel: {
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
    marginTop: 8,
    lineHeight: 16,
  },
  chartCard: {
    marginHorizontal: 18,
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    marginBottom: 10,
  },
  chartHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  segmented: {
    flexDirection: 'row',
    borderRadius: 10,
    padding: 3,
  },
  segBtn: {
    paddingVertical: 5,
    paddingHorizontal: 11,
    borderRadius: 8,
  },
  legendRow: {
    flexDirection: 'row',
    gap: 20,
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
  },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendDot: { width: 8, height: 8, borderRadius: 3 },
  barBg: { height: 8, borderRadius: 4, overflow: 'hidden' as const },
  barFill: { height: '100%' as any, borderRadius: 4 },
  branchBarContainer: {
    paddingHorizontal: 18,
    marginBottom: 14,
  },
  branchSelectorCard: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 16,
    borderWidth: 1,
  },
  branchIconWrapper: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  branchCountPill: {
    paddingHorizontal: 7,
    paddingVertical: 1,
    borderRadius: 8,
    marginLeft: 6,
  },
  branchCountText: {
    fontSize: 10,
    fontWeight: '700',
    fontFamily: FONTS.monoSemiBold,
  },
  switchChevronPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  branchBadge: {
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 6,
    paddingHorizontal: 4,
  },
  switchOverlay: {
    ...(StyleSheet.absoluteFill as any),
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
  outletRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 16,
    marginHorizontal: 4,
    marginBottom: 8,
    borderRadius: 14,
    borderWidth: 1,
  },
  addBranchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 16,
    marginHorizontal: 4,
    marginTop: 4,
    borderRadius: 14,
    borderWidth: 1,
    borderStyle: 'dashed',
  },
  addBranchBtn: {
    height: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
