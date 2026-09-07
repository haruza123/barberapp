import React, { useState, useCallback } from 'react';
import { View, StyleSheet, ScrollView, TouchableOpacity, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../config/supabase';
import { useAppTheme } from '../../context/ThemeContext';
import { COLORS, formatRupiah } from '../../constants/theme';

export const CashierDashboard: React.FC = () => {
  const { user, outlet } = useAuth();
  const navigation = useNavigation<any>();
  const { colors } = useAppTheme();
  const { width: windowWidth } = useWindowDimensions();

  const isTablet = windowWidth >= 600;

  const [todayRevenue, setTodayRevenue] = useState(0);
  const [todayCount, setTodayCount] = useState(0);

  const fetchTodaySummary = async () => {
    if (!user?.outlet_id) return;
    try {
      const today = new Date().toISOString().split('T')[0];
      const { data, error } = await supabase
        .from('transactions')
        .select('total_amount')
        .eq('outlet_id', user.outlet_id)
        .eq('status', 'success')
        .gte('created_at', `${today}T00:00:00Z`)
        .lte('created_at', `${today}T23:59:59Z`);

      if (!error && data) {
        setTodayRevenue(data.reduce((sum, item) => sum + Number(item.total_amount), 0));
        setTodayCount(data.length);
      }
    } catch (err) {
      console.error(err);
    }
  };

  useFocusEffect(
    useCallback(() => {
      fetchTodaySummary();
    }, [user])
  );

  const menus = [
    { title: 'Kasir POS', icon: 'calculator-variant-outline', color: '#E8F5E9', iconColor: '#43A047', route: 'POS' },
    { title: 'Pelanggan', icon: 'account-heart-outline', color: '#F1F8E9', iconColor: '#2E7D32', route: 'ManageCustomers' },
    { title: 'Antrean &\nBooking', icon: 'human-queue', color: '#FFF8E1', iconColor: '#FFB300', route: 'BookingQueue' },
    { title: 'Catat\nPengeluaran', icon: 'wallet-outline', color: '#FFEBEE', iconColor: '#E53935', route: 'RecordExpense' },
    { title: 'Cetak Ulang\nTransaksi', icon: 'receipt-text-outline', color: '#E3F2FD', iconColor: '#1E88E5', route: 'ReprintReceipt' },
    { title: 'Kehadiran', icon: 'badge-account-outline', color: '#E0F2F1', iconColor: '#00897B', route: 'Attendance' },
  ];

  const menuItemWidth = isTablet ? '16.66%' : '33.33%';

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <Text style={[styles.headerTitle, { color: colors.text }]}>Beranda Kasir</Text>
        </View>

        {/* Summary Card */}
        <View style={[styles.summaryCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.outletName, { color: colors.text }]}>{outlet?.name || 'Outlet'}</Text>
            <View style={styles.statsRow}>
              <View style={styles.statItem}>
                <Text style={[styles.statLabel, { color: colors.textSecondary }]}>Pendapatan Hari Ini</Text>
                <Text style={[styles.statValue, { color: colors.text }]}>{formatRupiah(todayRevenue)}</Text>
              </View>
              <View style={styles.statItem}>
                <Text style={[styles.statLabel, { color: colors.textSecondary }]}>Transaksi Hari Ini</Text>
                <Text style={[styles.statValueSmall, { color: colors.text }]}>{todayCount}</Text>
              </View>
            </View>
          </View>
        </View>

        {/* Menu Grid */}
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Menu</Text>
        <View style={styles.menuGrid}>
          {menus.map((item, index) => (
            <TouchableOpacity
              key={index}
              style={[styles.menuItem, { width: menuItemWidth }]}
              activeOpacity={0.7}
              onPress={() => navigation.navigate(item.route)}
            >
              <View style={[styles.menuIcon, { backgroundColor: item.color }]}>
                <MaterialCommunityIcons name={item.icon as any} size={26} color={item.iconColor} />
              </View>
              <Text style={[styles.menuLabel, { color: colors.textSecondary }]} numberOfLines={2}>{item.title}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  scrollContent: { paddingBottom: 30 },
  header: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 8 },
  headerTitle: { fontSize: 24, fontWeight: 'bold', color: COLORS.text },
  summaryCard: {
    backgroundColor: COLORS.surface,
    marginHorizontal: 16,
    borderRadius: 14,
    padding: 16,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  outletName: { fontSize: 20, fontWeight: 'bold', color: COLORS.text, marginBottom: 12 },
  statsRow: { flexDirection: 'row', gap: 0 },
  statItem: { flex: 1, paddingVertical: 4 },
  statLabel: { fontSize: 11, color: COLORS.textSecondary },
  statValue: { fontSize: 16, fontWeight: '700', color: COLORS.text, marginTop: 2 },
  statValueSmall: { fontSize: 16, fontWeight: '700', color: COLORS.text, marginTop: 2 },
  sectionTitle: { fontSize: 18, fontWeight: 'bold', color: COLORS.text, paddingHorizontal: 20, marginBottom: 12 },
  menuGrid: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 12 },
  menuItem: { alignItems: 'center', paddingVertical: 12, paddingHorizontal: 4 },
  menuIcon: { width: 52, height: 52, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
  menuLabel: { fontSize: 11, color: COLORS.textSecondary, textAlign: 'center', lineHeight: 14 },
});
