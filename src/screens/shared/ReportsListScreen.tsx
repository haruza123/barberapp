import React, { useState } from 'react';
import { View, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { useAuth } from '../../context/AuthContext';
import { useAppTheme } from '../../context/ThemeContext';
import { TYPE } from '../../constants/typography';
import { IconTile, ClosingShiftModal } from '../../components';

interface ReportItem {
  title: string;
  icon: string;
  description: string;
  route?: string;
  params?: Record<string, any>;
  action?: 'closing';
  roles: string[];
}

const REPORTS: ReportItem[] = [
  { title: 'Laporan Custom & Laba Rugi', icon: 'chart-line', description: 'Filter tanggal, produk, barber, dan analisis profit', route: 'Reports', params: { section: 'all' }, roles: ['owner'] },
  { title: 'Laporan Penjualan per Produk & Layanan', icon: 'trophy-outline', description: 'Rincian kuantitas & omzet tiap produk/jasa', route: 'Reports', params: { section: 'products' }, roles: ['owner'] },
  { title: 'Laporan Metode Pembayaran', icon: 'credit-card-outline', description: 'Breakdown Tunai, QRIS, Transfer, & Kartu', route: 'Reports', params: { section: 'payments' }, roles: ['owner'] },
  { title: 'Laporan Bagi Hasil & Komisi', icon: 'account-cash-outline', description: 'Komisi barber & pemilik dengan potongan bahan', route: 'CommissionReport', roles: ['owner'] },
  { title: 'Rekap Tutup Kasir (Closing Shift)', icon: 'cash-register', description: 'Hitung uang laci fisik vs sistem & kirim WA', action: 'closing', roles: ['owner', 'cashier'] },
  { title: 'Laporan Kehadiran & Scan QR', icon: 'calendar-account-outline', description: 'Rekap absensi seluruh karyawan & QR absen', route: 'Attendance', roles: ['owner', 'cashier', 'employee'] },
  { title: 'Antrean & Jadwal Booking Kursi', icon: 'human-queue', description: 'Daftar reservasi kursi cukur & antrean pelanggan', route: 'BookingQueue', roles: ['owner', 'cashier', 'employee'] },
  { title: 'Laporan Jam Sibuk', icon: 'chart-timeline-variant', description: 'Analisis waktu ramai kunjungan', route: 'Reports', params: { section: 'busy' }, roles: ['owner'] },
  { title: 'Laporan Transaksi Batal (Void)', icon: 'close-circle-outline', description: 'Riwayat, alasan, dan nominal void', route: 'Reports', params: { section: 'void' }, roles: ['owner'] },
  { title: 'Laporan Pengeluaran', icon: 'wallet-outline', description: 'Rincian pengeluaran operasional toko', route: 'RecordExpense', roles: ['owner', 'cashier'] },
  { title: 'Cetak Ulang & Void Transaksi', icon: 'printer-outline', description: 'Lihat, cetak ulang struk, atau void nota', route: 'ReprintReceipt', roles: ['owner', 'cashier'] },
];

export const ReportsListScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const { user } = useAuth();
  const { colors } = useAppTheme();
  const [closingOpen, setClosingOpen] = useState(false);
  const role = user?.role || 'employee';
  const visibleReports = REPORTS.filter((r) => r.roles.includes(role));

  return (
    <SafeAreaView style={[s.container, { backgroundColor: colors.background }]} edges={['top']}>
      <View style={s.header}>
        <Text style={[TYPE.h1, { color: colors.text }]}>Laporan</Text>
      </View>

      <ScrollView contentContainerStyle={s.list} showsVerticalScrollIndicator={false}>
        {visibleReports.map((item, index) => (
          <TouchableOpacity
            key={index}
            style={[s.row, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}
            activeOpacity={0.7}
            onPress={() => {
              if (item.action === 'closing') setClosingOpen(true);
              else if (item.route) navigation.navigate(item.route, item.params);
            }}
          >
            <IconTile icon={item.icon} size={20} />
            <View style={s.info}>
              <Text style={[TYPE.cardTitle, { color: colors.text }]}>{item.title}</Text>
              <Text style={[TYPE.bodyMuted, { color: colors.textSecondary, marginTop: 2 }]}>{item.description}</Text>
            </View>
            <MaterialCommunityIcons name="chevron-right" size={20} color={colors.textLight} />
          </TouchableOpacity>
        ))}
      </ScrollView>
      <ClosingShiftModal visible={closingOpen} onClose={() => setClosingOpen(false)} />
    </SafeAreaView>
  );
};

const s = StyleSheet.create({
  container: { flex: 1 },
  header: { paddingHorizontal: 18, paddingTop: 16, paddingBottom: 14 },
  list: { paddingHorizontal: 18, paddingBottom: 110 },
  row: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 16, padding: 14, marginBottom: 10 },
  info: { flex: 1, marginLeft: 12, marginRight: 8 },
});
