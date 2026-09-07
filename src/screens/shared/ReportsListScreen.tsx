import React from 'react';
import { View, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { useAuth } from '../../context/AuthContext';
import { useAppTheme } from '../../context/ThemeContext';
import { COLORS } from '../../constants/theme';

interface ReportItem {
  title: string;
  icon: string;
  description: string;
  route?: string;
  roles: string[];
}

const REPORTS: ReportItem[] = [
  { title: 'Laporan Transaksi', icon: 'receipt', description: 'Riwayat semua transaksi', route: 'Reports', roles: ['owner'] },
  { title: 'Laporan Pembayaran', icon: 'credit-card-outline', description: 'Breakdown metode pembayaran', route: 'Reports', roles: ['owner'] },
  { title: 'Laporan Transaksi Batal', icon: 'close-circle-outline', description: 'Riwayat dan jumlah void', route: 'Reports', roles: ['owner'] },
  { title: 'Laporan Komisi Karyawan', icon: 'account-cash-outline', description: 'Detail komisi per stylist', route: 'Reports', roles: ['owner'] },
  { title: 'Laporan Produk Terlaris', icon: 'trophy-outline', description: 'Top produk & layanan', route: 'Reports', roles: ['owner'] },
  { title: 'Laporan Jam Sibuk', icon: 'chart-timeline-variant', description: 'Analisis waktu ramai', route: 'Reports', roles: ['owner'] },
  { title: 'Laporan Kehadiran', icon: 'calendar-account-outline', description: 'Rekap absensi karyawan', route: 'Attendance', roles: ['owner', 'cashier', 'employee'] },
  { title: 'Laporan Pengeluaran', icon: 'wallet-outline', description: 'Rincian pengeluaran toko', route: 'RecordExpense', roles: ['owner', 'cashier'] },
  { title: 'Cetak Ulang Transaksi', icon: 'printer-outline', description: 'Lihat & cetak ulang struk', route: 'ReprintReceipt', roles: ['owner', 'cashier'] },
  { title: 'Laporan Laba Rugi', icon: 'chart-line', description: 'Ringkasan pendapatan, pengeluaran, dan profit', route: 'Reports', roles: ['owner'] },
];

export const ReportsListScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const { user } = useAuth();
  const { colors } = useAppTheme();
  const role = user?.role || 'employee';

  const visibleReports = REPORTS.filter((r) => r.roles.includes(role));

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]} edges={['top']}>
      <View style={styles.header}>
        <Text style={[styles.headerTitle, { color: colors.text }]}>Laporan</Text>
      </View>

      <ScrollView contentContainerStyle={styles.listContent} showsVerticalScrollIndicator={false}>
        {visibleReports.map((item, index) => (
          <TouchableOpacity
            key={index}
            style={[styles.reportItem, { backgroundColor: colors.surface, borderColor: colors.border }]}
            activeOpacity={0.6}
            onPress={() => item.route && navigation.navigate(item.route)}
          >
            <View style={[styles.reportIcon, { backgroundColor: colors.accentLight }]}>
              <MaterialCommunityIcons name={item.icon as any} size={22} color={colors.accent} />
            </View>
            <View style={styles.reportInfo}>
              <Text style={[styles.reportTitle, { color: colors.text }]}>{item.title}</Text>
              <Text style={[styles.reportDesc, { color: colors.textSecondary }]}>{item.description}</Text>
            </View>
            <MaterialCommunityIcons name="chevron-right" size={22} color={colors.textLight} />
          </TouchableOpacity>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  header: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 16 },
  headerTitle: { fontSize: 24, fontWeight: 'bold', color: COLORS.text },
  listContent: { paddingHorizontal: 16, paddingBottom: 30 },
  reportItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderRadius: 12,
    padding: 16,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  reportIcon: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: COLORS.accentLight,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
  },
  reportInfo: { flex: 1 },
  reportTitle: { fontSize: 15, fontWeight: '600', color: COLORS.text },
  reportDesc: { fontSize: 12, color: COLORS.textSecondary, marginTop: 2 },
});
