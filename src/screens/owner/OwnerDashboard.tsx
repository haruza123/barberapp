import React, { useEffect, useState, useCallback } from 'react';
import { View, StyleSheet, ScrollView, TouchableOpacity, useWindowDimensions, Platform } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Text, ActivityIndicator } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useNavigation, useFocusEffect } from '@react-navigation/native';

let LineChart: any = null;
if (Platform.OS !== 'web') {
  LineChart = require('react-native-chart-kit').LineChart;
}
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../config/supabase';
import { useAppTheme } from '../../context/ThemeContext';
import { COLORS, formatRupiah } from '../../constants/theme';

interface ChartSeries {
  labels: string[];
  income: number[];
  expense: number[];
}

export const OwnerDashboard: React.FC = () => {
  const { user, outlet } = useAuth();
  const navigation = useNavigation<any>();
  const { colors } = useAppTheme();
  const { width: windowWidth } = useWindowDimensions();

  const isTablet = windowWidth >= 600;

  const [loading, setLoading] = useState(false);
  const [dailyIncome, setDailyIncome] = useState(0);
  const [monthlyIncome, setMonthlyIncome] = useState(0);
  const [dailyTxCount, setDailyTxCount] = useState(0);
  const [monthlyTxCount, setMonthlyTxCount] = useState(0);
  const [chartMode, setChartMode] = useState<'daily' | 'monthly'>('daily');
  const [dailyChart, setDailyChart] = useState<ChartSeries>({ labels: [], income: [], expense: [] });
  const [monthlyChart, setMonthlyChart] = useState<ChartSeries>({ labels: [], income: [], expense: [] });
  const [chartLoading, setChartLoading] = useState(false);

  const fetchStats = async () => {
    if (!user?.outlet_id) return;
    setLoading(true);
    try {
      const today = new Date().toISOString().split('T')[0];
      const startOfMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().split('T')[0];

      const { data: dailyData } = await supabase
        .from('transactions')
        .select('total_amount')
        .eq('outlet_id', user.outlet_id)
        .eq('status', 'success')
        .gte('created_at', `${today}T00:00:00Z`);

      if (dailyData) {
        setDailyIncome(dailyData.reduce((acc, t) => acc + Number(t.total_amount), 0));
        setDailyTxCount(dailyData.length);
      }

      const { data: monthlyData } = await supabase
        .from('transactions')
        .select('total_amount')
        .eq('outlet_id', user.outlet_id)
        .eq('status', 'success')
        .gte('created_at', `${startOfMonth}T00:00:00Z`);

      if (monthlyData) {
        setMonthlyIncome(monthlyData.reduce((acc, t) => acc + Number(t.total_amount), 0));
        setMonthlyTxCount(monthlyData.length);
      }

      await fetchAllChartData();
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  // Pre-cache BOTH daily and monthly charts for instantaneous switching with 0ms delay
  const fetchAllChartData = async () => {
    if (!user?.outlet_id) return;
    setChartLoading(true);
    try {
      const now = new Date();

      // 1. Ambil Data Harian (7 hari terakhir)
      const startDateDaily = new Date(now);
      startDateDaily.setDate(startDateDaily.getDate() - 6);
      const startStrDaily = startDateDaily.toISOString().split('T')[0];
      const endStrDaily = now.toISOString().split('T')[0];

      // 2. Ambil Data Bulanan (6 bulan terakhir)
      const startMonth = new Date(now.getFullYear(), now.getMonth() - 5, 1);
      const endMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0);
      const startStrMonthly = startMonth.toISOString().split('T')[0];
      const endStrMonthly = endMonth.toISOString().split('T')[0];

      // Query seluruh data yang dibutuhkan sekaligus
      const [txResDaily, expResDaily, txResMonthly, expResMonthly] = await Promise.all([
        supabase.from('transactions').select('total_amount, created_at')
          .eq('outlet_id', user.outlet_id).eq('status', 'success')
          .gte('created_at', `${startStrDaily}T00:00:00Z`).lte('created_at', `${endStrDaily}T23:59:59Z`),
        supabase.from('expenses').select('amount, expense_date')
          .eq('outlet_id', user.outlet_id)
          .gte('expense_date', startStrDaily).lte('expense_date', endStrDaily),
        supabase.from('transactions').select('total_amount, created_at')
          .eq('outlet_id', user.outlet_id).eq('status', 'success')
          .gte('created_at', `${startStrMonthly}T00:00:00Z`).lte('created_at', `${endStrMonthly}T23:59:59Z`),
        supabase.from('expenses').select('amount, expense_date')
          .eq('outlet_id', user.outlet_id)
          .gte('expense_date', startStrMonthly).lte('expense_date', endStrMonthly),
      ]);

      // Proses Harian
      const txByDate: Record<string, number> = {};
      const expByDate: Record<string, number> = {};
      txResDaily.data?.forEach(t => {
        const d = t.created_at.split('T')[0];
        txByDate[d] = (txByDate[d] || 0) + Number(t.total_amount);
      });
      expResDaily.data?.forEach(e => {
        expByDate[e.expense_date] = (expByDate[e.expense_date] || 0) + Number(e.amount);
      });

      const dailyLabels: string[] = [];
      const dailyIncomes: number[] = [];
      const dailyExpenses: number[] = [];
      for (let i = 6; i >= 0; i--) {
        const d = new Date(now);
        d.setDate(d.getDate() - i);
        const dateStr = d.toISOString().split('T')[0];
        dailyLabels.push(d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' }).replace(' ', '\n'));
        dailyIncomes.push(txByDate[dateStr] || 0);
        dailyExpenses.push(expByDate[dateStr] || 0);
      }
      setDailyChart({ labels: dailyLabels, income: dailyIncomes, expense: dailyExpenses });

      // Proses Bulanan
      const txByMonth: Record<string, number> = {};
      const expByMonth: Record<string, number> = {};
      txResMonthly.data?.forEach(t => {
        const key = t.created_at.substring(0, 7);
        txByMonth[key] = (txByMonth[key] || 0) + Number(t.total_amount);
      });
      expResMonthly.data?.forEach(e => {
        const key = e.expense_date.substring(0, 7);
        expByMonth[key] = (expByMonth[key] || 0) + Number(e.amount);
      });

      const monthlyLabels: string[] = [];
      const monthlyIncomes: number[] = [];
      const monthlyExpenses: number[] = [];
      for (let i = 5; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        monthlyLabels.push(d.toLocaleDateString('id-ID', { month: 'short' }));
        monthlyIncomes.push(txByMonth[key] || 0);
        monthlyExpenses.push(expByMonth[key] || 0);
      }
      setMonthlyChart({ labels: monthlyLabels, income: monthlyIncomes, expense: monthlyExpenses });
    } catch (err) {
      console.error(err);
    } finally {
      setChartLoading(false);
    }
  };

  useFocusEffect(
    useCallback(() => {
      fetchStats();
    }, [user])
  );

  const menus = [
    { title: 'Kategori', icon: 'view-grid-plus-outline', color: '#E3F2FD', iconColor: '#1E88E5', route: 'ManageCategories' },
    { title: 'Produk', icon: 'spray-bottle', color: '#EDE7F6', iconColor: '#5E35B1', route: 'ManageProducts' },
    { title: 'Pelanggan', icon: 'account-heart-outline', color: '#E8F5E9', iconColor: '#43A047', route: 'ManageCustomers' },
    { title: 'Karyawan', icon: 'account-tie-outline', color: '#FFF3E0', iconColor: '#FB8C00', route: 'ManageEmployees' },
    { title: 'Kasir', icon: 'calculator-variant-outline', color: '#FCE4EC', iconColor: '#D81B60', route: 'POS' },
    { title: 'Pengeluaran', icon: 'wallet-outline', color: '#FFEBEE', iconColor: '#E53935', route: 'RecordExpense' },
    { title: 'Kategori\nPengeluaran', icon: 'label-multiple-outline', color: '#E0F7FA', iconColor: '#00ACC1', route: 'ManageExpenseCategories' },
    { title: 'Booking', icon: 'clipboard-text-clock-outline', color: '#FFF8E1', iconColor: '#FFB300', route: 'BookingQueue' },
    { title: 'Nomor\nAntrian', icon: 'human-queue', color: '#F1F8E9', iconColor: '#7CB342', route: 'BookingQueue' },
    { title: 'Kehadiran', icon: 'badge-account-outline', color: '#E0F2F1', iconColor: '#00897B', route: 'Attendance' },
    { title: 'Slip Gaji', icon: 'receipt-text-check-outline', color: '#F3E5F5', iconColor: '#8E24AA', route: 'ManagePayslips' },
  ];

  const activeChart = chartMode === 'daily' ? dailyChart : monthlyChart;
  const chartWidth = Math.min(windowWidth - (isTablet ? 48 : 36), 1200);
  const menuItemWidth = isTablet ? (windowWidth >= 900 ? '12.5%' : '16.66%') : '25%';

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* Header */}
        <View style={styles.header}>
          <View>
            <Text style={[styles.headerGreeting, { color: colors.text }]}>Beranda</Text>
          </View>
        </View>

        {/* Outlet Info Card */}
        <View style={[styles.outletCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.outletName, { color: colors.text }]}>{outlet?.name || 'Outlet'}</Text>
            <View style={styles.statsGrid}>
              <View style={[styles.statItem, { width: isTablet ? '25%' : '50%' }]}>
                <Text style={[styles.statLabel, { color: colors.textSecondary }]}>Pendapatan Hari Ini</Text>
                <Text style={[styles.statValue, { color: colors.text }]}>{loading ? '...' : formatRupiah(dailyIncome)}</Text>
              </View>
              <View style={[styles.statItem, { width: isTablet ? '25%' : '50%' }]}>
                <Text style={[styles.statLabel, { color: colors.textSecondary }]}>Pendapatan Bulan Ini</Text>
                <Text style={[styles.statValue, { color: colors.text }]}>{loading ? '...' : formatRupiah(monthlyIncome)}</Text>
              </View>
              <View style={[styles.statItem, { width: isTablet ? '25%' : '50%' }]}>
                <Text style={[styles.statLabel, { color: colors.textSecondary }]}>Transaksi Hari Ini</Text>
                <Text style={[styles.statValueSmall, { color: colors.text }]}>{loading ? '...' : dailyTxCount}</Text>
              </View>
              <View style={[styles.statItem, { width: isTablet ? '25%' : '50%' }]}>
                <Text style={[styles.statLabel, { color: colors.textSecondary }]}>Transaksi Bulan Ini</Text>
                <Text style={[styles.statValueSmall, { color: colors.text }]}>{loading ? '...' : monthlyTxCount}</Text>
              </View>
            </View>
          </View>
          <MaterialCommunityIcons name="chevron-down" size={22} color={colors.textSecondary} style={{ position: 'absolute', top: 16, right: 16 }} />
        </View>

        {/* Menu Grid (Adaptive for Tablet & Mobile) */}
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

        {/* Chart Header & Instant Toggle */}
        <View style={styles.chartHeader}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>Grafik Transaksi</Text>
          <View style={[styles.chartToggle, { backgroundColor: colors.divider }]}>
            <TouchableOpacity
              style={[styles.toggleBtn, chartMode === 'daily' && styles.toggleBtnActive]}
              onPress={() => setChartMode('daily')}
              activeOpacity={0.8}
            >
              <Text style={[styles.toggleText, { color: colors.textSecondary }, chartMode === 'daily' && styles.toggleTextActive]}>Harian</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.toggleBtn, chartMode === 'monthly' && styles.toggleBtnActive]}
              onPress={() => setChartMode('monthly')}
              activeOpacity={0.8}
            >
              <Text style={[styles.toggleText, { color: colors.textSecondary }, chartMode === 'monthly' && styles.toggleTextActive]}>Bulanan</Text>
            </TouchableOpacity>
          </View>
        </View>

        {activeChart.labels.length > 0 && LineChart ? (
          <View style={[styles.chartContainer, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <LineChart
              key={`${chartMode}-${chartWidth}`}
              data={{
                labels: activeChart.labels,
                datasets: [
                  { data: activeChart.income.length > 0 && activeChart.income.some(v => v > 0) ? activeChart.income : [0], color: () => colors.success, strokeWidth: 2 },
                  { data: activeChart.expense.length > 0 && activeChart.expense.some(v => v > 0) ? activeChart.expense : [0], color: () => colors.accent, strokeWidth: 2 },
                ],
                legend: ['Pendapatan', 'Pengeluaran'],
              }}
              width={chartWidth}
              height={isTablet ? 260 : 220}
              yAxisLabel=""
              yAxisSuffix=""
              formatYLabel={(val: string) => {
                const n = Number(val);
                if (n >= 1000000) return `${(n / 1000000).toFixed(1)}jt`;
                if (n >= 1000) return `${(n / 1000).toFixed(0)}rb`;
                return val;
              }}
              chartConfig={{
                backgroundColor: colors.surface,
                backgroundGradientFrom: colors.surface,
                backgroundGradientTo: colors.surface,
                decimalPlaces: 0,
                color: (opacity = 1) => `rgba(43, 108, 176, ${opacity})`,
                labelColor: () => colors.textSecondary,
                propsForDots: { r: '4', strokeWidth: '2', stroke: colors.primary },
                propsForBackgroundLines: { strokeDasharray: '', stroke: colors.divider },
              }}
              bezier
              style={styles.chart}
            />
          </View>
        ) : (
          <View style={[styles.chartPlaceholder, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            {chartLoading ? (
              <ActivityIndicator size="small" color={colors.primary} />
            ) : (
              <Text style={{ color: colors.textLight, fontSize: 13 }}>Belum ada data grafik transaksi</Text>
            )}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  scrollContent: { paddingBottom: 30 },
  header: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 8, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  headerGreeting: { fontSize: 24, fontWeight: 'bold', color: COLORS.text },
  outletCard: {
    backgroundColor: COLORS.surface,
    marginHorizontal: 16,
    borderRadius: 14,
    padding: 16,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: COLORS.border,
    position: 'relative',
  },
  outletName: { fontSize: 20, fontWeight: 'bold', color: COLORS.text, marginBottom: 12 },
  statsGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  statItem: { paddingVertical: 6, paddingHorizontal: 4 },
  statLabel: { fontSize: 11, color: COLORS.textSecondary },
  statValue: { fontSize: 16, fontWeight: '700', color: COLORS.text, marginTop: 2 },
  statValueSmall: { fontSize: 16, fontWeight: '700', color: COLORS.text, marginTop: 2 },
  sectionTitle: { fontSize: 18, fontWeight: 'bold', color: COLORS.text, paddingHorizontal: 20, marginBottom: 12 },
  menuGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 12,
    marginBottom: 20,
  },
  menuItem: {
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 4,
  },
  menuIcon: {
    width: 52,
    height: 52,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  menuLabel: { fontSize: 11, color: COLORS.textSecondary, textAlign: 'center', lineHeight: 14 },
  chartHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingRight: 16,
    marginBottom: 4,
  },
  chartToggle: { flexDirection: 'row', backgroundColor: COLORS.divider, borderRadius: 20, padding: 2 },
  toggleBtn: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 18 },
  toggleBtnActive: { backgroundColor: COLORS.accent },
  toggleText: { fontSize: 12, color: COLORS.textSecondary, fontWeight: '500' },
  toggleTextActive: { color: '#FFFFFF' },
  chartContainer: {
    backgroundColor: COLORS.surface,
    marginHorizontal: 16,
    borderRadius: 14,
    padding: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
  },
  chart: { borderRadius: 12 },
  chartPlaceholder: {
    backgroundColor: COLORS.surface,
    marginHorizontal: 16,
    borderRadius: 14,
    padding: 40,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
});
