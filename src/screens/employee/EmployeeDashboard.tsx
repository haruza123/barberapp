import React, { useState, useCallback } from 'react';
import { View, StyleSheet, ScrollView, TouchableOpacity, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../config/supabase';
import { useAppTheme } from '../../context/ThemeContext';
import { COLORS, formatRupiah } from '../../constants/theme';

export const EmployeeDashboard: React.FC = () => {
  const { user, outlet } = useAuth();
  const navigation = useNavigation<any>();
  const { colors } = useAppTheme();

  const [todayCommission, setTodayCommission] = useState(0);
  const [monthlyCommission, setMonthlyCommission] = useState(0);

  const fetchCommissions = async () => {
    if (!user?.id) return;
    try {
      const today = new Date().toISOString().split('T')[0];
      const startOfMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().split('T')[0];

      const { data: dailyData } = await supabase
        .from('transaction_items')
        .select('commission_amount, transaction:transactions!inner(*)')
        .eq('employee_id', user.id)
        .eq('transaction.status', 'success')
        .gte('transaction.created_at', `${today}T00:00:00Z`)
        .lte('transaction.created_at', `${today}T23:59:59Z`);

      if (dailyData) {
        setTodayCommission(dailyData.reduce((sum, item) => sum + Number(item.commission_amount || 0), 0));
      }

      const { data: monthData } = await supabase
        .from('transaction_items')
        .select('commission_amount, transaction:transactions!inner(*)')
        .eq('employee_id', user.id)
        .eq('transaction.status', 'success')
        .gte('transaction.created_at', `${startOfMonth}T00:00:00Z`);

      if (monthData) {
        setMonthlyCommission(monthData.reduce((sum, item) => sum + Number(item.commission_amount || 0), 0));
      }
    } catch (err) {
      console.error(err);
    }
  };

  useFocusEffect(
    useCallback(() => {
      fetchCommissions();
    }, [user])
  );

  const showPayslipAlert = async () => {
    try {
      const { data, error } = await supabase
        .from('payslips')
        .select('*')
        .eq('user_id', user?.id)
        .order('created_at', { ascending: false })
        .limit(1);

      if (error) throw error;

      if (!data || data.length === 0) {
        Alert.alert('Slip Gaji', 'Belum ada slip gaji yang diterbitkan oleh Owner.');
        return;
      }

      const p = data[0];
      Alert.alert(
        'Slip Gaji Terakhir',
        `Periode: ${p.period_start} s.d ${p.period_end}\n\n` +
        `Gaji Pokok: ${formatRupiah(p.basic_salary)}\n` +
        `Komisi: ${formatRupiah(p.total_commission)}\n` +
        `Tunjangan: +${formatRupiah(p.allowances)}\n` +
        `Potongan: -${formatRupiah(p.deductions)}\n\n` +
        `Gaji Bersih: ${formatRupiah(p.net_salary)}\n` +
        `Status: ${p.payment_status.toUpperCase()}`
      );
    } catch (err) {
      console.error(err);
    }
  };

  const menus = [
    { title: 'Absensi\nStylist', icon: 'clock-check-outline', color: '#E0F2F1', iconColor: '#00897B', route: 'Attendance' },
    { title: 'Jadwal\nBooking', icon: 'calendar-check-outline', color: '#FFF8E1', iconColor: '#FFB300', route: 'BookingQueue' },
    { title: 'Komisi\nSaya', icon: 'wallet-outline', color: '#E8F5E9', iconColor: '#43A047', action: () => Alert.alert('Komisi Bulan Ini', `Estimasi komisi: ${formatRupiah(monthlyCommission)}`) },
    { title: 'Slip Gaji\nSaya', icon: 'file-document-outline', color: '#F3E5F5', iconColor: '#8E24AA', action: showPayslipAlert },
  ];

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <Text style={[styles.headerTitle, { color: colors.text }]}>Beranda</Text>
        </View>

        {/* Summary Card */}
        <View style={[styles.summaryCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <Text style={[styles.outletName, { color: colors.text }]}>{outlet?.name || 'Outlet'}</Text>
          <View style={styles.statsRow}>
            <View style={styles.statItem}>
              <Text style={[styles.statLabel, { color: colors.textSecondary }]}>Komisi Hari Ini</Text>
              <Text style={[styles.statValue, { color: colors.success }]}>{formatRupiah(todayCommission)}</Text>
            </View>
            <View style={styles.statItem}>
              <Text style={[styles.statLabel, { color: colors.textSecondary }]}>Komisi Bulan Ini</Text>
              <Text style={[styles.statValue, { color: colors.primary }]}>{formatRupiah(monthlyCommission)}</Text>
            </View>
          </View>
          <Text style={[styles.motivationText, { color: colors.textSecondary }]}>Terus berikan pelayanan terbaik!</Text>
        </View>

        {/* Menu */}
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Menu</Text>
        <View style={styles.menuGrid}>
          {menus.map((item, index) => (
            <TouchableOpacity
              key={index}
              style={styles.menuItem}
              activeOpacity={0.7}
              onPress={() => {
                if ('action' in item && item.action) item.action();
                else if (item.route) navigation.navigate(item.route);
              }}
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
  statsRow: { flexDirection: 'row' },
  statItem: { flex: 1, paddingVertical: 4 },
  statLabel: { fontSize: 11, color: COLORS.textSecondary },
  statValue: { fontSize: 16, fontWeight: '700', marginTop: 2 },
  motivationText: { fontSize: 12, color: COLORS.textSecondary, marginTop: 10, fontStyle: 'italic' },
  sectionTitle: { fontSize: 18, fontWeight: 'bold', color: COLORS.text, paddingHorizontal: 20, marginBottom: 12 },
  menuGrid: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 12 },
  menuItem: { width: '25%', alignItems: 'center', paddingVertical: 10, paddingHorizontal: 4 },
  menuIcon: { width: 52, height: 52, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
  menuLabel: { fontSize: 11, color: COLORS.textSecondary, textAlign: 'center', lineHeight: 14 },
});
