import React, { useState, useCallback, useRef, useEffect } from 'react';
import { View, StyleSheet, ScrollView, TouchableOpacity, useWindowDimensions, Alert, RefreshControl } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../config/supabase';
import { useAppTheme } from '../../context/ThemeContext';
import { formatRupiah } from '../../constants/theme';
import { FONTS, TYPE } from '../../constants/typography';
import { ClosingShiftModal, OpeningShiftModal, IconTile, BarberPoleStripe } from '../../components';
import { shiftService } from '../../services/shiftService';

export const CashierDashboard: React.FC = () => {
  const { user, outlet, activeCashier, switchCashier } = useAuth();
  const canSwitchCashier = !!activeCashier && !!user && user.role === 'cashier' && activeCashier.id !== user.id;
  const navigation = useNavigation<any>();
  const { colors } = useAppTheme();
  const { width: windowWidth } = useWindowDimensions();
  const isTablet = windowWidth >= 600;

  const [todayRevenue, setTodayRevenue] = useState(0);
  const [todayCount, setTodayCount] = useState(0);
  const [openingCashAmount, setOpeningCashAmount] = useState<number | null>(null);
  const [closingOpen, setClosingOpen] = useState(false);
  const [openingOpen, setOpeningOpen] = useState(false);
  const lastFetchRef = useRef(0);

  const fetchTodaySummary = useCallback(async (force = false) => {
    if (!user?.outlet_id) return;
    if (!force && Date.now() - lastFetchRef.current < 15000) return;
    try {
      const now = new Date();
      const todayLocal = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0).toISOString();
      const endOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999).toISOString();
      
      const [txRes, storedCash] = await Promise.all([
        supabase
          .from('transactions')
          .select('total_amount')
          .eq('outlet_id', user.outlet_id)
          .eq('status', 'success')
          .gte('created_at', startOfDay)
          .lte('created_at', endOfDay),
        shiftService.current(),
      ]);

      if (!txRes.error && txRes.data) {
        setTodayRevenue(txRes.data.reduce((sum, item) => sum + Number(item.total_amount), 0));
        setTodayCount(txRes.data.length);
        lastFetchRef.current = Date.now();
      }

      // Status kasir dibaca dari server (shift yang sedang terbuka), bukan dari perangkat.
      if (storedCash.ok) setOpeningCashAmount(storedCash.data ? Number(storedCash.data.opening_cash) : null);
    } catch {
      Alert.alert('Gagal', 'Tidak dapat memuat data hari ini.');
    }
  }, [user?.outlet_id]);

  useFocusEffect(useCallback(() => { fetchTodaySummary(false); }, [fetchTodaySummary]));

  const userName = activeCashier?.name?.split(' ')[0] || 'Kasir';
  const initials = (activeCashier?.name || 'K').split(' ').map((w: string) => w[0]).join('').substring(0, 2).toUpperCase();

  const menus = [
    { title: 'Pelanggan', icon: 'account-circle-outline', route: 'ManageCustomers' },
    { title: 'Antrean &\nBooking', icon: 'human-queue', route: 'BookingQueue' },
    { title: 'Catat\nPengeluaran', icon: 'wallet-outline', route: 'RecordExpense' },
    { title: 'Cetak Ulang\nStruk', icon: 'receipt-text-outline', route: 'ReprintReceipt' },
    { title: 'Kehadiran', icon: 'fingerprint', route: 'Attendance' },
    { title: 'Kelola\nStok', icon: 'package-variant-closed', route: 'ManageProducts' },
    { title: 'Bahan\nHabis Pakai', icon: 'flask-outline', route: 'ManageInternalSupplies' },
    { title: 'Modal Awal\nKasir', icon: 'cash-fast', action: () => setOpeningOpen(true) },
    { title: 'Tutup\nKasir', icon: 'cash-register', action: () => setClosingOpen(true) },
  ];

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]} edges={['top']}>
      <ScrollView
        contentContainerStyle={{ paddingBottom: 120 }}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={false} onRefresh={() => fetchTodaySummary(true)} />}
      >
        <View style={styles.centerWrapper}>
          {/* Header */}
        <View style={styles.header}>
          <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
            <View style={{ position: 'relative' }}>
              <View style={[styles.avatar, { backgroundColor: colors.text }]}>
                <Text style={{ fontSize: 15, fontWeight: '700', color: colors.surface, fontFamily: FONTS.sansBold }}>{initials}</Text>
              </View>
              <View style={[styles.avatarBadge, { backgroundColor: colors.accent, borderColor: colors.background }]}>
                <MaterialCommunityIcons name="cash-register" size={10} color="#FFFFFF" />
              </View>
            </View>
            <View style={{ marginLeft: 12, flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Text style={[{ ...TYPE.bodyMuted }, { color: colors.textSecondary }]}>Halo, {userName}</Text>
                <View style={{ backgroundColor: colors.fill, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 }}>
                  <Text style={[TYPE.monoXs, { color: colors.accent, fontSize: 10, fontWeight: '700' }]}>KASIR SIAGA</Text>
                </View>
              </View>
              <Text style={[{ ...TYPE.title }, { color: colors.text }]}>{outlet?.name || 'Outlet'}</Text>
            </View>
          </View>
          {canSwitchCashier && (
            <TouchableOpacity
              onPress={switchCashier}
              accessibilityRole="button"
              accessibilityLabel="Ganti kasir"
              style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface }}
            >
              <MaterialCommunityIcons name="account-switch-outline" size={16} color={colors.text} />
              <Text style={[TYPE.labelSemiBold, { color: colors.text }]}>Ganti kasir</Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Hero Card with Barber Pole & Gold Trim */}
        <View style={[styles.heroCard, { backgroundColor: '#18181B', borderColor: 'rgba(212,175,55,0.3)', borderWidth: 1 }]}>
          <BarberPoleStripe height={4} style={{ marginBottom: 14 }} />
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <MaterialCommunityIcons name="cash-multiple" size={16} color={colors.accent} />
              <Text style={[{ ...TYPE.labelXs }, { color: '#A1A1AA', letterSpacing: 0.5 }]}>PENDAPATAN KASIR HARI INI</Text>
            </View>
            <TouchableOpacity
              onPress={() => setOpeningOpen(true)}
              activeOpacity={0.8}
              style={{
                backgroundColor: openingCashAmount !== null ? 'rgba(22,163,74,0.18)' : 'rgba(234,88,12,0.22)',
                borderColor: openingCashAmount !== null ? 'rgba(22,163,74,0.5)' : 'rgba(234,88,12,0.6)',
                borderWidth: 1,
                paddingHorizontal: 8,
                paddingVertical: 3,
                borderRadius: 8,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 5,
              }}
            >
              <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: openingCashAmount !== null ? '#22C55E' : '#F97316' }} />
              <Text style={[TYPE.monoXs, { color: openingCashAmount !== null ? '#86EFAC' : '#FDBA74', fontWeight: '700', fontSize: 10 }]}>
                {openingCashAmount !== null ? `SHIFT BUKA · ${formatRupiah(openingCashAmount)}` : 'KASIR BELUM DIBUKA'}
              </Text>
            </TouchableOpacity>
          </View>

          <Text style={[styles.heroAmount, { fontFamily: FONTS.monoSemiBold, color: '#FFFFFF', marginTop: 6 }]}>
            {formatRupiah(todayRevenue)}
          </Text>

          <View style={[styles.heroDivider, { backgroundColor: 'rgba(255,255,255,0.1)' }]} />
          <View style={{ flexDirection: 'row' }}>
            <View style={styles.heroStat}>
              <Text style={[{ ...TYPE.label }, { color: '#A1A1AA' }]}>Total Transaksi</Text>
              <Text style={[{ ...TYPE.monoTitle }, { color: '#FFFFFF' }]}>{todayCount} transaksi</Text>
            </View>
            <View style={[styles.heroStat, { alignItems: 'flex-end' }]}>
              <Text style={[{ ...TYPE.label }, { color: '#A1A1AA' }]}>Meja Kasir</Text>
              <Text style={[{ ...TYPE.monoTitle }, { color: colors.accent }]}>Siap Transaksi</Text>
            </View>
          </View>
        </View>

        {/* Open POS */}
        <TouchableOpacity
          style={[styles.openPosBtn, { backgroundColor: colors.accent }]}
          activeOpacity={0.8}
          onPress={() => navigation.navigate('POS')}
        >
          <MaterialCommunityIcons name="point-of-sale" size={26} color="#FFFFFF" />
          <View style={{ flex: 1, marginLeft: 14 }}>
            <Text style={[{ ...TYPE.title }, { color: '#FFFFFF' }]}>Buka Kasir (POS)</Text>
            <Text style={[{ ...TYPE.label }, { color: 'rgba(255,255,255,0.85)' }]}>Mulai transaksi potong rambut & grooming</Text>
          </View>
          <MaterialCommunityIcons name="arrow-right" size={22} color="#FFFFFF" />
        </TouchableOpacity>

        {/* Menu */}
        <Text style={[{ ...TYPE.overline }, { color: colors.textLight, paddingHorizontal: 18, marginTop: 22, marginBottom: 10 }]}>MENU</Text>
        <View style={styles.menuRow}>
          {menus.map((item) => (
            <TouchableOpacity
              key={item.title}
              style={[styles.menuTile, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}
              activeOpacity={0.7}
              onPress={() => {
                if ('action' in item && item.action) item.action();
                else if ('route' in item && item.route) navigation.navigate(item.route);
              }}
            >
              <IconTile icon={item.icon} size={23} tileSize={46} radius={15} />
              <Text style={[styles.menuTileLabel, { color: colors.text, fontFamily: FONTS.sansSemiBold }]} numberOfLines={2}>{item.title}</Text>
            </TouchableOpacity>
          ))}
        </View>
        </View>
      </ScrollView>
      <ClosingShiftModal visible={closingOpen} onClose={() => setClosingOpen(false)} onChanged={() => fetchTodaySummary(true)} />
      <OpeningShiftModal
        visible={openingOpen}
        onClose={() => setOpeningOpen(false)}
        onSuccess={() => fetchTodaySummary(true)}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  centerWrapper: { maxWidth: 680, width: '100%', alignSelf: 'center' },
  header: { paddingHorizontal: 18, paddingTop: 16, paddingBottom: 14, flexDirection: 'row', alignItems: 'center' },
  avatar: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  avatarBadge: { position: 'absolute', right: -2, bottom: -2, width: 18, height: 18, borderRadius: 9, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  heroCard: { marginHorizontal: 18, borderRadius: 22, padding: 20, marginBottom: 14 },
  heroAmount: { fontSize: 32, fontWeight: '600', marginTop: 8, letterSpacing: -0.64 },
  heroDivider: { height: 1, marginVertical: 18 },
  heroStat: { flex: 1 },
  openPosBtn: { marginHorizontal: 18, borderRadius: 18, padding: 18, flexDirection: 'row', alignItems: 'center' },
  menuRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingHorizontal: 18 },
  menuTile: { flexBasis: '30%', flexGrow: 1, minWidth: 96, borderWidth: 1, borderRadius: 16, paddingVertical: 14, paddingHorizontal: 10, alignItems: 'center' },
  menuTileLabel: { fontSize: 12, fontWeight: '600', textAlign: 'center', marginTop: 8, lineHeight: 16 },
});
