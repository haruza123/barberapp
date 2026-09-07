import React, { useEffect, useState } from 'react';
import { View, StyleSheet, ScrollView, Dimensions, Alert } from 'react-native';
import {
  Text,
  Card,
  IconButton,
  ActivityIndicator,
  useTheme,
  Button,
  List,
  TextInput,
} from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { supabase } from '../../config/supabase';
import { useAuth } from '../../context/AuthContext';
import { useAppTheme } from '../../context/ThemeContext';
import { COLORS } from '../../constants/theme';

interface BestSeller {
  name: string;
  quantity: number;
  revenue: number;
}

interface BusyHour {
  hour: number;
  count: number;
}

export const ReportsScreen: React.FC<{ navigation: any }> = ({ navigation }) => {
  const { user } = useAuth();
  const theme = useTheme();
  const { colors } = useAppTheme();

  const [loading, setLoading] = useState(false);
  const [startDate, setStartDate] = useState(new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().split('T')[0]);
  const [endDate, setEndDate] = useState(new Date().toISOString().split('T')[0]);

  // Financial Stats
  const [revenue, setRevenue] = useState(0);
  const [discount, setDiscount] = useState(0);
  const [cogs, setCogs] = useState(0); // Cost of Goods Sold (Modal produk)
  const [totalCommission, setTotalCommission] = useState(0);
  const [totalExpenses, setTotalExpenses] = useState(0);
  const [totalSalaries, setTotalSalaries] = useState(0);

  // Detailed Metrics
  const [bestSellers, setBestSellers] = useState<BestSeller[]>([]);
  const [busyHours, setBusyHours] = useState<BusyHour[]>([]);
  const [voidCount, setVoidCount] = useState(0);
  const [voidRevenue, setVoidRevenue] = useState(0);
  const [paymentMethods, setPaymentMethods] = useState<{ method: string; count: number; total: number }[]>([]);

  const fetchReports = async () => {
    if (!user?.outlet_id) return;
    setLoading(true);
    try {
      const startISO = `${startDate}T00:00:00Z`;
      const endISO = `${endDate}T23:59:59Z`;

      // Reset detailed metrics first
      setBestSellers([]);
      setBusyHours([]);
      setCogs(0);
      setTotalCommission(0);

      // 1. Ambil seluruh transaksi dalam range tanggal
      const { data: txData, error: txErr } = await supabase
        .from('transactions')
        .select('*, customer:customers(*)')
        .eq('outlet_id', user.outlet_id)
        .gte('created_at', startISO)
        .lte('created_at', endISO);

      if (txErr) throw txErr;

      let tempRevenue = 0;
      let tempDiscount = 0;
      let tempVoidCount = 0;
      let tempVoidRevenue = 0;
      const methodsMap: { [key: string]: { count: number; total: number } } = {};

      const txIds: string[] = [];
      const voidTxIds: string[] = [];

      txData.forEach(tx => {
        if (tx.status === 'success') {
          tempRevenue += tx.total_amount;
          tempDiscount += tx.discount;
          txIds.push(tx.id);

          const method = tx.payment_method || 'cash';
          if (!methodsMap[method]) {
            methodsMap[method] = { count: 0, total: 0 };
          }
          methodsMap[method].count += 1;
          methodsMap[method].total += tx.total_amount;
        } else if (tx.status === 'cancelled') {
          tempVoidCount += 1;
          tempVoidRevenue += tx.total_amount;
          voidTxIds.push(tx.id);
        }
      });

      setRevenue(tempRevenue);
      setDiscount(tempDiscount);
      setVoidCount(tempVoidCount);
      setVoidRevenue(tempVoidRevenue);
      
      const methodsList = Object.keys(methodsMap).map(k => ({
        method: k,
        count: methodsMap[k].count,
        total: methodsMap[k].total,
      }));
      setPaymentMethods(methodsList);

      // 2. Ambil detail item transaksi untuk hitung COGS, Komisi, Best Sellers, dan Jam Sibuk
      if (txIds.length > 0) {
        const { data: itemsData, error: itemsErr } = await supabase
          .from('transaction_items')
          .select('*, product_service:products_services(*), transaction:transactions!inner(*)')
          .in('transaction_id', txIds);

        if (itemsErr) throw itemsErr;

        let tempCogs = 0;
        let tempComm = 0;
        const sellersMap: { [key: string]: { qty: number; rev: number } } = {};
        const hoursMap: { [key: string]: number } = {};

        itemsData.forEach(item => {
          // Jumlahkan komisi
          tempComm += Number(item.commission_amount || 0);

          // Jumlahkan COGS (Modal produk)
          if (item.product_service?.type === 'product') {
            const cost = Number(item.product_service.cost_price || 0);
            tempCogs += cost * item.quantity;
          }

          // Best seller grouping
          const name = item.product_service?.name || 'Unknown';
          if (!sellersMap[name]) {
            sellersMap[name] = { qty: 0, rev: 0 };
          }
          sellersMap[name].qty += item.quantity;
          sellersMap[name].rev += item.price * item.quantity;

          // Jam sibuk grouping (ambil jam dari transaction created_at)
          const hour = new Date(item.transaction.created_at).getHours();
          const hourStr = hour.toString();
          hoursMap[hourStr] = (hoursMap[hourStr] || 0) + 1;
        });

        setCogs(tempCogs);
        setTotalCommission(tempComm);

        // Sort best sellers
        const sellersList = Object.keys(sellersMap).map(k => ({
          name: k,
          quantity: sellersMap[k].qty,
          revenue: sellersMap[k].rev,
        })).sort((a, b) => b.quantity - a.quantity).slice(0, 5);
        setBestSellers(sellersList);

        // Sort busy hours
        const hoursList = Object.keys(hoursMap).map(k => ({
          hour: Number(k),
          count: hoursMap[k],
        })).sort((a, b) => b.count - a.count).slice(0, 5);
        setBusyHours(hoursList);
      }

      // 3. Ambil pengeluaran toko dalam range tanggal
      const { data: expData, error: expErr } = await supabase
        .from('expenses')
        .select('amount')
        .eq('outlet_id', user.outlet_id)
        .gte('expense_date', startDate)
        .lte('expense_date', endDate);

      if (!expErr && expData) {
        const sumExp = expData.reduce((acc, curr) => acc + Number(curr.amount), 0);
        setTotalExpenses(sumExp);
      } else {
        setTotalExpenses(0);
      }

      // 4. Ambil gaji terbayar dalam range tanggal
      const { data: salData, error: salErr } = await supabase
        .from('payslips')
        .select('net_salary')
        .eq('payment_status', 'paid')
        .gte('period_start', startDate)
        .lte('period_end', endDate);

      if (!salErr && salData) {
        const sumSal = salData.reduce((acc, curr) => acc + Number(curr.net_salary), 0);
        setTotalSalaries(sumSal);
      } else {
        setTotalSalaries(0);
      }

    } catch (err) {
      console.error('Error generating reports:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchReports();
  }, [user, startDate, endDate]);

  // LABA RUGI KALKULASI
  const getNetRevenue = () => revenue; // total transaksi bersih
  const getGrossProfit = () => getNetRevenue() - cogs;
  const getNetProfit = () => getGrossProfit() - totalCommission - totalExpenses - totalSalaries;

  const formatRupiah = (val: number) => {
    return new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      minimumFractionDigits: 0,
    }).format(val);
  };

  const generatePdfReport = async () => {
    const methodsHtml = paymentMethods.map(pm =>
      `<tr><td style="text-transform:uppercase">${pm.method}</td><td>${pm.count} transaksi</td><td style="text-align:right">${formatRupiah(pm.total)}</td></tr>`
    ).join('');

    const bestSellersHtml = bestSellers.map((item, idx) =>
      `<tr><td>${idx + 1}</td><td>${item.name}</td><td>${item.quantity} terjual</td><td style="text-align:right">${formatRupiah(item.revenue)}</td></tr>`
    ).join('');

    const busyHoursHtml = busyHours.map(item =>
      `<tr><td>Pukul ${item.hour.toString().padStart(2, '0')}:00</td><td>${item.count} kunjungan</td></tr>`
    ).join('');

    const html = `
      <html><head><meta charset="utf-8"/><style>
        body { font-family: sans-serif; padding: 20px; color: #1A1A1A; }
        h1 { font-size: 22px; color: #1A1A1A; border-bottom: 3px solid #FD541D; padding-bottom: 8px; }
        h2 { font-size: 16px; color: #FD541D; margin-top: 24px; border-bottom: 1px solid #eee; padding-bottom: 4px; }
        .period { color: #666; font-size: 13px; margin-bottom: 16px; }
        table { width: 100%; border-collapse: collapse; margin-top: 8px; }
        th, td { padding: 8px 6px; text-align: left; font-size: 13px; }
        th { background: #f5f5f5; font-weight: bold; }
        tr:nth-child(even) { background: #fafafa; }
        .pl-table td { border-bottom: 1px solid #eee; }
        .pl-table .total-row { border-top: 2px solid #1A1A1A; font-weight: bold; font-size: 14px; }
        .void-box { background: #fdecea; border-radius: 8px; padding: 16px; text-align: center; margin-top: 8px; }
        .void-num { font-size: 28px; font-weight: bold; color: #c62828; }
        .footer { margin-top: 30px; padding-top: 12px; border-top: 1px solid #eee; font-size: 11px; color: #999; text-align: center; }
      </style></head><body>
        <h1>Laporan Keuangan Outlet</h1>
        <p class="period">Periode: ${startDate} s/d ${endDate}</p>

        <h2>Laporan Laba / Rugi</h2>
        <table class="pl-table">
          <tr><td>Pendapatan Kotor</td><td style="text-align:right">${formatRupiah(revenue)}</td></tr>
          <tr><td>Harga Pokok Penjualan</td><td style="text-align:right">- ${formatRupiah(cogs)}</td></tr>
          <tr><td><strong>Laba Kotor</strong></td><td style="text-align:right"><strong>${formatRupiah(getGrossProfit())}</strong></td></tr>
          <tr><td>Komisi Stylist</td><td style="text-align:right">- ${formatRupiah(totalCommission)}</td></tr>
          <tr><td>Pengeluaran Toko</td><td style="text-align:right">- ${formatRupiah(totalExpenses)}</td></tr>
          <tr><td>Gaji Terbayar</td><td style="text-align:right">- ${formatRupiah(totalSalaries)}</td></tr>
          <tr class="total-row"><td>Laba Bersih</td><td style="text-align:right;color:${getNetProfit() >= 0 ? '#2D9F5C' : '#D32F2F'}">${formatRupiah(getNetProfit())}</td></tr>
        </table>

        <h2>Metode Pembayaran</h2>
        <table>
          <tr><th>Metode</th><th>Jumlah</th><th style="text-align:right">Total</th></tr>
          ${methodsHtml || '<tr><td colspan="3" style="text-align:center;color:#999">Belum ada data</td></tr>'}
        </table>

        <h2>Produk & Layanan Terlaris</h2>
        <table>
          <tr><th>#</th><th>Nama</th><th>Qty</th><th style="text-align:right">Pendapatan</th></tr>
          ${bestSellersHtml || '<tr><td colspan="4" style="text-align:center;color:#999">Belum ada data</td></tr>'}
        </table>

        <h2>Jam Sibuk Operasional</h2>
        <table>
          <tr><th>Waktu</th><th>Kunjungan</th></tr>
          ${busyHoursHtml || '<tr><td colspan="2" style="text-align:center;color:#999">Belum ada data</td></tr>'}
        </table>

        <h2>Pembatalan Transaksi</h2>
        <div class="void-box">
          <div class="void-num">${voidCount}</div>
          <div style="color:#c62828;font-size:12px">transaksi dibatalkan</div>
          <div style="color:#c62828;font-weight:bold;margin-top:6px">${formatRupiah(voidRevenue)}</div>
        </div>

        <div class="footer">Dicetak dari BarberEase POS &mdash; ${new Date().toLocaleString('id-ID')}</div>
      </body></html>
    `;

    try {
      const { uri } = await Print.printToFileAsync({ html });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: 'Bagikan Laporan PDF' });
      } else {
        Alert.alert('Berhasil', `Laporan PDF disimpan di:\n${uri}`);
      }
    } catch (err) {
      console.error('Error generating PDF:', err);
      Alert.alert('Gagal', 'Tidak dapat membuat laporan PDF.');
    }
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Header */}
      <View style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <IconButton icon="arrow-left" size={24} onPress={() => navigation.goBack()} />
        <Text variant="titleLarge" style={[styles.headerTitle, { color: colors.text }]}>
          Laporan & Analisis
        </Text>
        <View style={{ flexDirection: 'row' }}>
          <IconButton icon="file-pdf-box" size={22} iconColor={colors.accent} onPress={generatePdfReport} />
          <IconButton icon="refresh" size={22} onPress={fetchReports} />
        </View>
      </View>

      {/* Date Filter Bar */}
      <View style={{ flexDirection: 'row', paddingHorizontal: 15, paddingVertical: 10, backgroundColor: colors.background, justifyContent: 'space-between', alignItems: 'center' }}>
        <TextInput
          label="Mulai Tanggal"
          value={startDate}
          placeholder="YYYY-MM-DD"
          onChangeText={setStartDate}
          dense
          mode="outlined"
          style={{ flex: 1, marginRight: 8, height: 45, backgroundColor: colors.surface }}
        />
        <TextInput
          label="Sampai Tanggal"
          value={endDate}
          placeholder="YYYY-MM-DD"
          onChangeText={setEndDate}
          dense
          mode="outlined"
          style={{ flex: 1, marginLeft: 8, height: 45, backgroundColor: colors.surface }}
        />
      </View>

      {loading ? (
        <ActivityIndicator style={styles.centered} size="large" />
      ) : (
        <ScrollView contentContainerStyle={styles.scrollContainer}>
          {/* LABA RUGI STATEMENT */}
          <Card style={styles.statementCard}>
            <Card.Content>
              <Text variant="titleMedium" style={{ fontWeight: 'bold', marginBottom: 15, color: '#fff' }}>
                Laporan Laba/Rugi Bulanan
              </Text>
              
              <View style={styles.plRow}>
                <Text style={styles.plLabel}>Pendapatan Kotor</Text>
                <Text style={styles.plValue}>{formatRupiah(revenue)}</Text>
              </View>

              <View style={styles.plRow}>
                <Text style={styles.plLabel}>Harga Pokok Penjualan Produk</Text>
                <Text style={styles.plValue}>- {formatRupiah(cogs)}</Text>
              </View>

              <View style={[styles.plRow, { borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.3)', paddingBottom: 8 }]}>
                <Text style={[styles.plLabel, { fontWeight: 'bold' }]}>Laba Kotor</Text>
                <Text style={[styles.plValue, { fontWeight: 'bold' }]}>{formatRupiah(getGrossProfit())}</Text>
              </View>

              <View style={[styles.plRow, { marginTop: 8 }]}>
                <Text style={styles.plLabel}>Komisi Stylist</Text>
                <Text style={styles.plValue}>- {formatRupiah(totalCommission)}</Text>
              </View>

              <View style={styles.plRow}>
                <Text style={styles.plLabel}>Biaya Pengeluaran Toko</Text>
                <Text style={styles.plValue}>- {formatRupiah(totalExpenses)}</Text>
              </View>

              <View style={styles.plRow}>
                <Text style={styles.plLabel}>Biaya Gaji Terbayar</Text>
                <Text style={styles.plValue}>- {formatRupiah(totalSalaries)}</Text>
              </View>

              <View style={[styles.plRow, styles.netProfitRow]}>
                <Text style={{ fontWeight: 'bold', fontSize: 16, color: '#fff' }}>Laba Bersih</Text>
                <Text style={{ fontWeight: 'bold', fontSize: 16, color: getNetProfit() >= 0 ? '#81c784' : '#e57373' }}>
                  {formatRupiah(getNetProfit())}
                </Text>
              </View>
            </Card.Content>
          </Card>

          {/* METODE PEMBAYARAN */}
          <Text variant="titleMedium" style={[styles.sectionTitle, { color: colors.text }]}>
            Metode Pembayaran Bulanan
          </Text>
          <Card style={[styles.card, { backgroundColor: colors.surface }]}>
            <Card.Content>
              {paymentMethods.map((pm, idx) => (
                <View key={idx} style={[styles.paymentMethodRow, { borderBottomColor: colors.border }]}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontWeight: 'bold', textTransform: 'uppercase', color: colors.text }}>{pm.method}</Text>
                    <Text style={{ fontSize: 11, color: colors.textSecondary }}>{pm.count} Transaksi</Text>
                  </View>
                  <Text style={{ fontWeight: '600', color: theme.colors.primary }}>
                    {formatRupiah(pm.total)}
                  </Text>
                </View>
              ))}
              {paymentMethods.length === 0 && (
                <Text style={[styles.noDataText, { color: colors.textLight }]}>Belum ada riwayat pembayaran bulan ini.</Text>
              )}
            </Card.Content>
          </Card>

          {/* BEST SELLERS */}
          <Text variant="titleMedium" style={[styles.sectionTitle, { color: colors.text }]}>
            Layanan & Produk Terlaris
          </Text>
          <Card style={[styles.card, { backgroundColor: colors.surface }]}>
            <Card.Content>
              {bestSellers.map((item, idx) => {
                // Kalkulasi progress width berdasarkan quantity relatif terhadap yang terlaris (index 0)
                const maxQty = bestSellers[0]?.quantity || 1;
                const percent = (item.quantity / maxQty) * 100;
                
                return (
                  <View key={idx} style={styles.sellerRow}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
                      <Text style={{ fontWeight: 'bold', color: colors.text }}>{item.name}</Text>
                      <Text style={{ fontSize: 12, color: colors.textSecondary }}>
                        {item.quantity} terjual | {formatRupiah(item.revenue)}
                      </Text>
                    </View>
                    {/* Visual Bar */}
                    <View style={[styles.barBackground, { backgroundColor: colors.border }]}>
                      <View style={[styles.barFill, { width: `${percent}%`, backgroundColor: colors.accent }]} />
                    </View>
                  </View>
                );
              })}
              {bestSellers.length === 0 && (
                <Text style={[styles.noDataText, { color: colors.textLight }]}>Belum ada data produk/jasa terjual.</Text>
              )}
            </Card.Content>
          </Card>

          {/* JAM SIBUK */}
          <Text variant="titleMedium" style={[styles.sectionTitle, { color: colors.text }]}>
            Jam Sibuk Operasional
          </Text>
          <Card style={[styles.card, { backgroundColor: colors.surface }]}>
            <Card.Content>
              {busyHours.map((item, idx) => {
                const maxCount = busyHours[0]?.count || 1;
                const percent = (item.count / maxCount) * 100;

                return (
                  <View key={idx} style={styles.sellerRow}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
                      <Text style={{ fontWeight: 'bold', color: colors.text }}>Pukul {item.hour.toString().padStart(2, '0')}:00</Text>
                      <Text style={{ fontSize: 12, color: colors.textSecondary }}>
                        {item.count} kunjungan
                      </Text>
                    </View>
                    {/* Visual Bar */}
                    <View style={[styles.barBackground, { backgroundColor: colors.border }]}>
                      <View style={[styles.barFill, { width: `${percent}%`, backgroundColor: '#ffb300' }]} />
                    </View>
                  </View>
                );
              })}
              {busyHours.length === 0 && (
                <Text style={[styles.noDataText, { color: colors.textLight }]}>Belum ada data jam sibuk.</Text>
              )}
            </Card.Content>
          </Card>

          {/* DETAIL VOID / BATAL TRANSAKSI */}
          <Text variant="titleMedium" style={[styles.sectionTitle, { color: colors.text }]}>
            Pembatalan Transaksi (Void)
          </Text>
          <Card style={[styles.card, { backgroundColor: colors.surface }]}>
            <Card.Content style={styles.voidContent}>
              <View style={styles.voidMeta}>
                <Text style={{ color: '#c62828', fontWeight: 'bold', fontSize: 13 }}>TOTAL TRANSAKSI BATAL</Text>
                <Text style={{ fontSize: 24, fontWeight: 'bold', color: '#c62828', marginTop: 4 }}>
                  {voidCount}
                </Text>
              </View>

              <View style={styles.voidMeta}>
                <Text style={{ color: '#c62828', fontWeight: 'bold', fontSize: 13 }}>NOMINAL VOID</Text>
                <Text style={{ fontSize: 20, fontWeight: 'bold', color: '#c62828', marginTop: 4 }}>
                  {formatRupiah(voidRevenue)}
                </Text>
              </View>
            </Card.Content>
          </Card>
        </ScrollView>
      )}
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#eee',
    justifyContent: 'space-between',
  },
  headerTitle: {
    fontWeight: 'bold',
  },
  scrollContainer: {
    padding: 15,
    maxWidth: 960,
    width: '100%',
    alignSelf: 'center',
  },
  statementCard: {
    backgroundColor: COLORS.primaryDark,
    borderRadius: 12,
    elevation: 4,
    marginBottom: 20,
  },
  plRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginVertical: 4,
  },
  plLabel: {
    color: '#e0e0e0',
    fontSize: 13,
  },
  plValue: {
    color: '#ffffff',
    fontWeight: '600',
    fontSize: 13,
  },
  netProfitRow: {
    marginTop: 15,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.4)',
    paddingTop: 12,
  },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 8,
    elevation: 2,
    marginBottom: 20,
  },
  sectionTitle: {
    fontWeight: 'bold',
    marginBottom: 10,
    color: '#333',
  },
  paymentMethodRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#f0f0f0',
  },
  sellerRow: {
    marginBottom: 15,
  },
  barBackground: {
    height: 8,
    backgroundColor: '#eee',
    borderRadius: 4,
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    borderRadius: 4,
  },
  voidContent: {
    flexDirection: 'row',
    justifyContent: 'space-around',
  },
  voidMeta: {
    alignItems: 'center',
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  noDataText: {
    textAlign: 'center',
    color: '#999',
    padding: 15,
  },
});
