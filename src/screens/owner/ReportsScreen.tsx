import React, { useEffect, useState, useMemo } from 'react';
import { View, StyleSheet, ScrollView, Alert, TouchableOpacity, useWindowDimensions, TextInput as RNTextInput, Platform } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Print from 'expo-print';
import { printHtmlOnWeb } from '../../utils/printHtml';
import * as Sharing from 'expo-sharing';
import * as FileSystem from 'expo-file-system/legacy';
import * as XLSX from 'xlsx';
import { supabase } from '../../config/supabase';
import { useAuth } from '../../context/AuthContext';
import { useAppTheme } from '../../context/ThemeContext';
import { formatRupiah } from '../../constants/theme';
import { TYPE, FONTS } from '../../constants/typography';
import { StatCard, Skeleton, DateBox, Chip, Sheet } from '../../components';
import { ProductService, Profile } from '../../types';
import { summarizeTax } from '../../services/taxService';

interface ItemReportRow {
  id: string;
  name: string;
  type: 'service' | 'product';
  quantity: number;
  revenue: number;
  cogs: number;
  commission: number;
  grossProfit: number;
}

interface BusyHour { hour: number; count: number; }
interface VoidTxRow { id: string; created_at: string; total_amount: number; void_reason: string | null; customerName: string; }

function toYMD(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export const ReportsScreen: React.FC<{ navigation: any; route?: any }> = ({ navigation, route }) => {
  const { user } = useAuth();
  const { colors } = useAppTheme();
  const { width: windowWidth } = useWindowDimensions();
  const isTablet = windowWidth >= 768;

  const now = new Date();
  const [loading, setLoading] = useState(false);
  const [startDate, setStartDate] = useState(toYMD(new Date(now.getFullYear(), now.getMonth(), 1)));
  const [endDate, setEndDate] = useState(toYMD(now));
  const [datePreset, setDatePreset] = useState<'today' | '7d' | 'month' | 'lastMonth' | 'custom'>('month');

  // Custom Filter States
  const [activeSection, setActiveSection] = useState<'all' | 'products' | 'payments' | 'busy' | 'void'>(
    route?.params?.section || 'all'
  );
  const [typeFilter, setTypeFilter] = useState<'all' | 'service' | 'product'>('all');
  const [selectedProductId, setSelectedProductId] = useState<string>('all');
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string>('all');
  const [selectedMethod, setSelectedMethod] = useState<string>('all');
  const [itemSearch, setItemSearch] = useState('');
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);

  useEffect(() => {
    if (user && user.role !== 'owner') {
      Alert.alert('Akses Ditolak', 'Halaman Laporan Finansial hanya dapat diakses oleh Owner.');
      navigation.goBack();
    }
  }, [user, navigation]);

  useEffect(() => {
    if (route?.params?.section) {
      setActiveSection(route.params.section);
    }
  }, [route?.params?.section]);

  // Master data for custom filters
  const [catalogItems, setCatalogItems] = useState<ProductService[]>([]);
  const [employees, setEmployees] = useState<Profile[]>([]);

  // Raw fetched data for fast local filtering
  const [rawTransactions, setRawTransactions] = useState<any[]>([]);
  const [rawTxItems, setRawTxItems] = useState<any[]>([]);
  const [totalExpenses, setTotalExpenses] = useState(0);
  const [totalSalaries, setTotalSalaries] = useState(0);

  const applyPreset = (preset: 'today' | '7d' | 'month' | 'lastMonth') => {
    const today = new Date();
    setDatePreset(preset);
    if (preset === 'today') {
      const ymd = toYMD(today);
      setStartDate(ymd);
      setEndDate(ymd);
    } else if (preset === '7d') {
      const d7 = new Date(today);
      d7.setDate(d7.getDate() - 6);
      setStartDate(toYMD(d7));
      setEndDate(toYMD(today));
    } else if (preset === 'month') {
      setStartDate(toYMD(new Date(today.getFullYear(), today.getMonth(), 1)));
      setEndDate(toYMD(today));
    } else if (preset === 'lastMonth') {
      const firstLast = new Date(today.getFullYear(), today.getMonth() - 1, 1);
      const endLast = new Date(today.getFullYear(), today.getMonth(), 0);
      setStartDate(toYMD(firstLast));
      setEndDate(toYMD(endLast));
    }
  };

  // Load master items & employees once per outlet
  useEffect(() => {
    if (!user?.outlet_id) return;
    Promise.all([
      supabase.from('products_services').select('*').eq('outlet_id', user.outlet_id).order('name'),
      supabase.from('profiles').select('*').eq('outlet_id', user.outlet_id).in('role', ['employee', 'cashier']).order('name'),
    ]).then(([prodRes, empRes]) => {
      setCatalogItems((prodRes.data as ProductService[]) || []);
      setEmployees((empRes.data as Profile[]) || []);
    });
  }, [user?.outlet_id]);

  const fetchReports = async () => {
    if (!user?.outlet_id) return;
    setLoading(true);
    try {
      const [sYear, sMonth, sDay] = startDate.split('-').map(Number);
      const [eYear, eMonth, eDay] = endDate.split('-').map(Number);
      const startISO = new Date(sYear, sMonth - 1, sDay, 0, 0, 0, 0).toISOString();
      const endISO = new Date(eYear, eMonth - 1, eDay, 23, 59, 59, 999).toISOString();

      const [txRes, expRes, salRes] = await Promise.all([
        supabase
          .from('transactions')
          .select('*, customer:customers(name)')
          .eq('outlet_id', user.outlet_id)
          .gte('created_at', startISO)
          .lte('created_at', endISO)
          .order('created_at', { ascending: false }),
        supabase
          .from('expenses')
          .select('amount')
          .eq('outlet_id', user.outlet_id)
          .gte('expense_date', startDate)
          .lte('expense_date', endDate),
        supabase
          .from('payslips')
          .select('net_salary, user:profiles!inner(outlet_id)')
          .eq('payment_status', 'paid')
          .eq('user.outlet_id', user.outlet_id)
          .gte('period_start', startDate)
          .lte('period_end', endDate),
      ]);

      if (txRes.error) throw txRes.error;
      const txList = txRes.data || [];
      setRawTransactions(txList);

      const successTxIds = txList.filter((t: any) => t.status === 'success').map((t: any) => t.id);
      if (successTxIds.length > 0) {
        const { data: itemsData, error: itemsErr } = await supabase
          .from('transaction_items')
          .select('*, product_service:products_services(*), employee:profiles(id, name), transaction:transactions!inner(id, created_at, payment_method, discount, total_amount)')
          .in('transaction_id', successTxIds);
        if (itemsErr) throw itemsErr;
        setRawTxItems(itemsData || []);
      } else {
        setRawTxItems([]);
      }

      setTotalExpenses(expRes.data ? expRes.data.reduce((a, c) => a + Number(c.amount), 0) : 0);
      setTotalSalaries(salRes.data ? salRes.data.reduce((a, c) => a + Number(c.net_salary), 0) : 0);
    } catch {
      Alert.alert('Gagal', 'Tidak dapat memuat laporan.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchReports(); }, [user?.outlet_id, startDate, endDate]);

  // Compute filtered metrics dynamically
  const hasCustomItemFilter = typeFilter !== 'all' || selectedProductId !== 'all' || selectedEmployeeId !== 'all';

  const computed = useMemo(() => {
    const filteredTxs = rawTransactions.filter((tx: any) => {
      if (selectedMethod !== 'all' && tx.payment_method !== selectedMethod) return false;
      return true;
    });

    let voidCount = 0;
    let voidRevenue = 0;
    const voidRows: VoidTxRow[] = [];
    const methodsMap: Record<string, { count: number; total: number }> = {};
    let txDiscount = 0;
    let txRevenue = 0;
    let successCount = 0;

    filteredTxs.forEach((tx: any) => {
      if (tx.status === 'cancelled') {
        voidCount += 1;
        voidRevenue += Number(tx.total_amount || 0);
        voidRows.push({
          id: tx.id,
          created_at: tx.created_at,
          total_amount: Number(tx.total_amount || 0),
          void_reason: tx.void_reason || null,
          customerName: tx.customer?.name || 'Pelanggan Umum',
        });
      } else if (tx.status === 'success') {
        txRevenue += Number(tx.total_amount || 0);
        txDiscount += Number(tx.discount || 0);
        successCount += 1;
        const m = tx.payment_method || 'cash';
        if (!methodsMap[m]) methodsMap[m] = { count: 0, total: 0 };
        methodsMap[m].count += 1;
        methodsMap[m].total += Number(tx.total_amount || 0);
      }
    });

    // Filter transaction items by custom filters
    const filteredItems = rawTxItems.filter((item: any) => {
      if (selectedMethod !== 'all' && item.transaction?.payment_method !== selectedMethod) return false;
      if (typeFilter !== 'all' && item.product_service?.type !== typeFilter) return false;
      if (selectedProductId !== 'all' && item.product_service_id !== selectedProductId) return false;
      if (selectedEmployeeId !== 'all' && item.employee_id !== selectedEmployeeId) return false;
      return true;
    });

    let cogs = 0;
    let totalCommission = 0;
    let itemsGrossRevenue = 0;
    const itemMap: Record<string, ItemReportRow> = {};
    const hoursMap: Record<string, number> = {};

    filteredItems.forEach((item: any) => {
      const qty = Number(item.quantity || 0);
      const rev = Number(item.price || 0) * qty;
      const comm = Number(item.commission_amount || 0);
      const itemType: 'service' | 'product' = item.product_service?.type === 'product' ? 'product' : 'service';
      const itemCogs = itemType === 'product' ? Number(item.product_service?.cost_price || 0) * qty : 0;

      cogs += itemCogs;
      totalCommission += comm;
      itemsGrossRevenue += rev;

      const pId = item.product_service_id || item.product_service?.name || 'unknown';
      const pName = item.product_service?.name || 'Item Terhapus';
      if (!itemMap[pId]) {
        itemMap[pId] = {
          id: pId,
          name: pName,
          type: itemType,
          quantity: 0,
          revenue: 0,
          cogs: 0,
          commission: 0,
          grossProfit: 0,
        };
      }
      itemMap[pId].quantity += qty;
      itemMap[pId].revenue += rev;
      itemMap[pId].cogs += itemCogs;
      itemMap[pId].commission += comm;
      itemMap[pId].grossProfit += rev - itemCogs - comm;

      if (item.transaction?.created_at) {
        const hour = new Date(item.transaction.created_at).getHours().toString();
        hoursMap[hour] = (hoursMap[hour] || 0) + 1;
      }
    });

    const effectiveRevenue = hasCustomItemFilter ? itemsGrossRevenue : txRevenue;
    const allProductRows = Object.values(itemMap).sort((a, b) => b.quantity - a.quantity);
    const busyHours: BusyHour[] = Object.keys(hoursMap)
      .map((k) => ({ hour: Number(k), count: hoursMap[k] }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);
    const paymentMethods = Object.keys(methodsMap).map((k) => ({
      method: k,
      count: methodsMap[k].count,
      total: methodsMap[k].total,
    }));

    return {
      revenue: effectiveRevenue,
      discount: hasCustomItemFilter ? 0 : txDiscount,
      txCount: hasCustomItemFilter ? filteredItems.length : successCount,
      cogs,
      totalCommission,
      allProductRows,
      busyHours,
      paymentMethods,
      voidCount,
      voidRevenue,
      voidRows,
    };
  }, [rawTransactions, rawTxItems, typeFilter, selectedProductId, selectedEmployeeId, selectedMethod, hasCustomItemFilter]);

  const displayedProductRows = useMemo(() => {
    if (!itemSearch.trim()) return computed.allProductRows;
    const q = itemSearch.toLowerCase();
    return computed.allProductRows.filter((r) => r.name.toLowerCase().includes(q));
  }, [computed.allProductRows, itemSearch]);

  const grossProfit = computed.revenue - computed.cogs;
  const effectiveExpenses = hasCustomItemFilter ? 0 : totalExpenses;
  const effectiveSalaries = hasCustomItemFilter ? 0 : totalSalaries;
  // Pajak yang dipungut pada periode ini (transaksi sukses). Pajak adalah titipan, bukan
  // pendapatan: bagian yang sudah termasuk di harga dikeluarkan dari laba bersih.
  const taxSummary = useMemo(() => summarizeTax(rawTransactions), [rawTransactions]);
  const taxInRevenue = hasCustomItemFilter ? 0 : taxSummary.inclusive;
  const netProfit = grossProfit - computed.totalCommission - effectiveExpenses - effectiveSalaries - taxInRevenue;

  const selectedProductLabel = selectedProductId === 'all'
    ? 'Semua Produk/Jasa'
    : catalogItems.find((c) => c.id === selectedProductId)?.name || 'Item Terpilih';
  const selectedEmployeeLabel = selectedEmployeeId === 'all'
    ? 'Semua Barber/Kasir'
    : employees.find((e) => e.id === selectedEmployeeId)?.name || 'Karyawan Terpilih';

  const activeFilterCount =
    (typeFilter !== 'all' ? 1 : 0) +
    (selectedProductId !== 'all' ? 1 : 0) +
    (selectedEmployeeId !== 'all' ? 1 : 0) +
    (selectedMethod !== 'all' ? 1 : 0);

  const resetCustomFilters = () => {
    setTypeFilter('all');
    setSelectedProductId('all');
    setSelectedEmployeeId('all');
    setSelectedMethod('all');
    setItemSearch('');
  };

  const generatePdfReport = async () => {
    const filterSummary = `Filter: Tipe=${typeFilter.toUpperCase()} | Item=${selectedProductLabel} | Karyawan=${selectedEmployeeLabel} | Metode=${selectedMethod.toUpperCase()}`;
    const methodsHtml = computed.paymentMethods.map((pm) => `<tr><td style="text-transform:uppercase">${pm.method}</td><td>${pm.count} transaksi</td><td style="text-align:right">${formatRupiah(pm.total)}</td></tr>`).join('');
    const prodHtml = displayedProductRows.map((item, idx) => `<tr><td>${idx + 1}</td><td>${item.name}</td><td>${item.type === 'service' ? 'Layanan' : 'Produk'}</td><td>${item.quantity}</td><td style="text-align:right">${formatRupiah(item.revenue)}</td><td style="text-align:right">${formatRupiah(item.commission)}</td><td style="text-align:right">${formatRupiah(item.grossProfit)}</td></tr>`).join('');
    const busyHoursHtml = computed.busyHours.map((item) => `<tr><td>Pukul ${item.hour.toString().padStart(2, '0')}:00</td><td>${item.count} kunjungan</td></tr>`).join('');
    const html = `<html><head><meta charset="utf-8"/><style>body{font-family:sans-serif;padding:20px;color:#1A1A1A}h1{font-size:22px;border-bottom:3px solid #C59B27;padding-bottom:8px}h2{font-size:16px;color:#C59B27;margin-top:24px;border-bottom:1px solid #eee;padding-bottom:4px}.period{color:#666;font-size:12px;margin-bottom:6px}table{width:100%;border-collapse:collapse;margin-top:8px}th,td{padding:8px 6px;text-align:left;font-size:12px}th{background:#f5f5f5;font-weight:bold}tr:nth-child(even){background:#fafafa}.pl-table td{border-bottom:1px solid #eee}.pl-table .total-row{border-top:2px solid #1A1A1A;font-weight:bold;font-size:14px}.void-box{background:#fdecea;border-radius:8px;padding:16px;text-align:center;margin-top:8px}.void-num{font-size:28px;font-weight:bold;color:#c62828}.footer{margin-top:30px;padding-top:12px;border-top:1px solid #eee;font-size:11px;color:#999;text-align:center}</style></head><body><h1>Laporan Keuangan & Penjualan Custom</h1><p class="period">Periode: ${startDate} s/d ${endDate}</p><p class="period">${filterSummary}</p><h2>Laporan Laba / Rugi</h2><table class="pl-table"><tr><td>Pendapatan Kotor</td><td style="text-align:right">${formatRupiah(computed.revenue)}</td></tr><tr><td>HPP Produk</td><td style="text-align:right">- ${formatRupiah(computed.cogs)}</td></tr><tr><td><strong>Laba Kotor</strong></td><td style="text-align:right"><strong>${formatRupiah(grossProfit)}</strong></td></tr><tr><td>Komisi Karyawan</td><td style="text-align:right">- ${formatRupiah(computed.totalCommission)}</td></tr><tr><td>Pengeluaran Toko</td><td style="text-align:right">- ${formatRupiah(effectiveExpenses)}</td></tr><tr><td>Gaji Terbayar</td><td style="text-align:right">- ${formatRupiah(effectiveSalaries)}</td></tr><tr class="total-row"><td>Laba Bersih</td><td style="text-align:right;color:${netProfit >= 0 ? '#2D9F5C' : '#D32F2F'}">${formatRupiah(netProfit)}</td></tr></table><h2>Rincian Penjualan Produk & Layanan (${displayedProductRows.length} Item)</h2><table><tr><th>#</th><th>Nama Item</th><th>Tipe</th><th>Qty</th><th style="text-align:right">Omzet</th><th style="text-align:right">Komisi</th><th style="text-align:right">Profit Item</th></tr>${prodHtml || '<tr><td colspan="7" style="text-align:center;color:#999">Belum ada data</td></tr>'}</table><h2>Metode Pembayaran</h2><table><tr><th>Metode</th><th>Jumlah</th><th style="text-align:right">Total</th></tr>${methodsHtml || '<tr><td colspan="3" style="text-align:center;color:#999">Belum ada data</td></tr>'}</table><h2>Jam Sibuk</h2><table><tr><th>Waktu</th><th>Kunjungan</th></tr>${busyHoursHtml || '<tr><td colspan="2" style="text-align:center;color:#999">Belum ada data</td></tr>'}</table><h2>Pembatalan (Void)</h2><div class="void-box"><div class="void-num">${computed.voidCount}</div><div style="color:#c62828;font-size:12px">transaksi dibatalkan</div><div style="color:#c62828;font-weight:bold;margin-top:6px">${formatRupiah(computed.voidRevenue)}</div></div><div class="footer">Dicetak dari BarberEase POS &mdash; ${new Date().toLocaleString('id-ID')}</div></body></html>`;
    try {
      if (Platform.OS === 'web') {
        await printHtmlOnWeb(html);
        return;
      }
      const { uri } = await Print.printToFileAsync({ html });
      if (await Sharing.isAvailableAsync()) { await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: 'Bagikan Laporan PDF' }); }
      else { Alert.alert('Berhasil', `PDF disimpan di:\n${uri}`); }
    } catch { Alert.alert('Gagal', 'Tidak dapat membuat PDF.'); }
  };

  const generateExcelReport = async () => {
    try {
      const plData = [
        { Item: 'Periode', Jumlah: `${startDate} s/d ${endDate}` },
        { Item: 'Filter Item', Jumlah: selectedProductLabel },
        { Item: 'Filter Karyawan', Jumlah: selectedEmployeeLabel },
        { Item: 'Pendapatan Kotor', Jumlah: computed.revenue },
        { Item: 'HPP Produk', Jumlah: -computed.cogs },
        { Item: 'Laba Kotor', Jumlah: grossProfit },
        { Item: 'Komisi Stylist', Jumlah: -computed.totalCommission },
        { Item: 'Pengeluaran Toko', Jumlah: -effectiveExpenses },
        { Item: 'Gaji Terbayar', Jumlah: -effectiveSalaries },
        ...(taxSummary.total > 0 ? [
          { Item: 'Pajak terkumpul (dasar pengenaan ' + taxSummary.base + ')', Jumlah: taxSummary.total },
          { Item: 'Pajak yang termasuk di harga', Jumlah: -taxInRevenue },
        ] : []),
        { Item: 'Laba Bersih', Jumlah: netProfit },
      ];
      const bsData = displayedProductRows.map((b, i) => ({
        No: i + 1,
        Nama: b.name,
        Tipe: b.type === 'service' ? 'Layanan' : 'Produk',
        Terjual: b.quantity,
        Omzet: b.revenue,
        HPP: b.cogs,
        Komisi: b.commission,
        Laba_Kotor: b.grossProfit,
      }));
      const pmData = computed.paymentMethods.map((pm) => ({ Metode: pm.method.toUpperCase(), Transaksi: pm.count, Total: pm.total }));
      const bhData = computed.busyHours.map((h) => ({ Waktu: `${h.hour.toString().padStart(2, '0')}:00`, Kunjungan: h.count }));

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(plData), 'Laba Rugi');
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(bsData), 'Penjualan Produk Jasa');
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(pmData), 'Metode Bayar');
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(bhData), 'Jam Sibuk');

      if (Platform.OS === 'web') {
        XLSX.writeFile(wb, `laporan_${startDate}_${endDate}.xlsx`);
        return;
      }

      const wbout = XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });
      const uri = `${FileSystem.cacheDirectory}laporan_${startDate}_${endDate}.xlsx`;
      await FileSystem.writeAsStringAsync(uri, wbout, { encoding: FileSystem.EncodingType.Base64 });

      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, { mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', dialogTitle: 'Bagikan Laporan Excel' });
      } else {
        Alert.alert('Berhasil', `Excel disimpan di:\n${uri}`);
      }
    } catch {
      Alert.alert('Gagal', 'Tidak dapat membuat file Excel.');
    }
  };

  return (
    <SafeAreaView style={[st.container, { backgroundColor: colors.background }]} edges={['top']}>
      {/* Header */}
      <View style={st.header}>
        <TouchableOpacity style={[st.backBtn, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]} onPress={() => navigation.goBack()}>
          <MaterialCommunityIcons name="chevron-left" size={22} color={colors.text} />
        </TouchableOpacity>
        <View style={{ flex: 1, marginLeft: 12 }}>
          <Text style={[TYPE.h3, { color: colors.text }]}>Laporan Custom</Text>
          <Text style={[TYPE.monoXs, { color: colors.textLight }]}>
            {selectedProductLabel} · {selectedEmployeeLabel}
          </Text>
        </View>
        <TouchableOpacity
          onPress={() => setFilterSheetOpen(true)}
          style={[st.filterBtn, { backgroundColor: activeFilterCount > 0 ? colors.accent : colors.surface, borderColor: colors.borderSubtle }]}
        >
          <MaterialCommunityIcons name="tune-variant" size={18} color={activeFilterCount > 0 ? '#FFFFFF' : colors.text} />
          {activeFilterCount > 0 && (
            <Text style={[TYPE.monoXs, { color: '#FFFFFF', marginLeft: 4, fontWeight: '700' }]}>{activeFilterCount}</Text>
          )}
        </TouchableOpacity>
        <TouchableOpacity onPress={generateExcelReport} style={{ padding: 6, marginRight: 2 }}>
          <MaterialCommunityIcons name="file-excel-box" size={22} color="#217346" />
        </TouchableOpacity>
        <TouchableOpacity onPress={generatePdfReport} style={{ padding: 6, marginRight: 2 }}>
          <MaterialCommunityIcons name="file-pdf-box" size={22} color={colors.accent} />
        </TouchableOpacity>
        <TouchableOpacity onPress={fetchReports} style={{ padding: 6 }}>
          <MaterialCommunityIcons name="refresh" size={22} color={colors.textSecondary} />
        </TouchableOpacity>
      </View>

      {/* Quick Date Presets */}
      <View style={{ paddingHorizontal: 18, marginBottom: 8 }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          <Chip label="Hari Ini" active={datePreset === 'today'} onPress={() => applyPreset('today')} />
          <Chip label="7 Hari Terakhir" active={datePreset === '7d'} onPress={() => applyPreset('7d')} />
          <Chip label="Bulan Ini" active={datePreset === 'month'} onPress={() => applyPreset('month')} />
          <Chip label="Bulan Lalu" active={datePreset === 'lastMonth'} onPress={() => applyPreset('lastMonth')} />
        </ScrollView>
      </View>

      {/* Interactive Date Range Picker (Works on Mobile & Web) */}
      <View style={st.dateRow}>
        <DateBox label="Mulai" value={startDate} onChange={(v) => { setDatePreset('custom'); setStartDate(v); }} />
        <DateBox label="Sampai" value={endDate} onChange={(v) => { setDatePreset('custom'); setEndDate(v); }} />
      </View>

      {/* Active Custom Filters Banner */}
      {activeFilterCount > 0 && (
        <View style={[st.activeFilterBar, { backgroundColor: colors.accentLight, borderColor: colors.accent }]}>
          <MaterialCommunityIcons name="filter-check-outline" size={16} color={colors.accent} />
          <Text style={[TYPE.label, { color: colors.accentDark, flex: 1, marginLeft: 6 }]} numberOfLines={1}>
            Filter aktif: {typeFilter !== 'all' ? `${typeFilter === 'service' ? 'Layanan' : 'Produk'} · ` : ''}
            {selectedProductId !== 'all' ? `${selectedProductLabel} · ` : ''}
            {selectedEmployeeId !== 'all' ? `${selectedEmployeeLabel} · ` : ''}
            {selectedMethod !== 'all' ? selectedMethod.toUpperCase() : ''}
          </Text>
          <TouchableOpacity onPress={resetCustomFilters}>
            <Text style={[TYPE.labelSemiBold, { color: colors.error }]}>Reset</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Section Tabs (supports navigation from ReportsListScreen) */}
      <View style={{ paddingHorizontal: 18, marginBottom: 10 }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          <Chip label="Semua Bagian" active={activeSection === 'all'} onPress={() => setActiveSection('all')} />
          <Chip label="Produk & Jasa" active={activeSection === 'products'} onPress={() => setActiveSection('products')} />
          <Chip label="Metode Bayar" active={activeSection === 'payments'} onPress={() => setActiveSection('payments')} />
          <Chip label="Jam Sibuk" active={activeSection === 'busy'} onPress={() => setActiveSection('busy')} />
          <Chip label="Void / Batal" active={activeSection === 'void'} onPress={() => setActiveSection('void')} />
        </ScrollView>
      </View>

      {loading ? (
        <View style={{ paddingHorizontal: 18, paddingTop: 20, gap: 12 }}>
          <Skeleton width="100%" height={180} radius={22} />
          <View style={{ flexDirection: 'row', gap: 10 }}><Skeleton width="50%" height={80} radius={14} /><Skeleton width="50%" height={80} radius={14} /></View>
          <Skeleton width="100%" height={140} radius={20} />
        </View>
      ) : (
        <ScrollView contentContainerStyle={st.scroll}>
          {/* P&L Hero Card */}
          <View style={[st.plCard, { backgroundColor: '#18181B', borderWidth: 1, borderColor: 'rgba(212,175,55,0.28)' }]}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <Text style={[TYPE.cardTitle, { color: '#A1A1AA' }]}>
                {hasCustomItemFilter ? 'Ringkasan Filter Custom' : 'Laba / Rugi Periode'}
              </Text>
              <Text style={[TYPE.monoXs, { color: '#A1A1AA' }]}>{startDate} s/d {endDate}</Text>
            </View>
            <View style={st.plRow}>
              <Text style={[TYPE.body, { color: '#A1A1AA' }]}>Pendapatan Kotor</Text>
              <Text style={{ fontFamily: FONTS.monoSemiBold, fontSize: 14, color: '#FFFFFF' }}>{formatRupiah(computed.revenue)}</Text>
            </View>
            <View style={st.plRow}>
              <Text style={[TYPE.body, { color: '#A1A1AA' }]}>HPP Produk Fisik</Text>
              <Text style={{ fontFamily: FONTS.monoSemiBold, fontSize: 14, color: '#FFFFFF' }}>- {formatRupiah(computed.cogs)}</Text>
            </View>
            <View style={st.plDivider} />
            <View style={st.plRow}>
              <Text style={[TYPE.body, { color: '#FFFFFF', fontWeight: '700' }]}>Laba Kotor</Text>
              <Text style={{ fontFamily: FONTS.monoSemiBold, fontSize: 16, color: '#FFFFFF' }}>{formatRupiah(grossProfit)}</Text>
            </View>
            <View style={st.plRow}>
              <Text style={[TYPE.body, { color: '#A1A1AA' }]}>Komisi Karyawan</Text>
              <Text style={{ fontFamily: FONTS.monoSemiBold, fontSize: 14, color: '#FFFFFF' }}>- {formatRupiah(computed.totalCommission)}</Text>
            </View>
            {!hasCustomItemFilter && (
              <>
                <View style={st.plRow}>
                  <Text style={[TYPE.body, { color: '#A1A1AA' }]}>Pengeluaran Toko</Text>
                  <Text style={{ fontFamily: FONTS.monoSemiBold, fontSize: 14, color: '#FFFFFF' }}>- {formatRupiah(effectiveExpenses)}</Text>
                </View>
                <View style={st.plRow}>
                  <Text style={[TYPE.body, { color: '#A1A1AA' }]}>Gaji Terbayar</Text>
                  <Text style={{ fontFamily: FONTS.monoSemiBold, fontSize: 14, color: '#FFFFFF' }}>- {formatRupiah(effectiveSalaries)}</Text>
                </View>
                {taxSummary.total > 0 && (
                  <View style={st.plRow}>
                    <Text style={[TYPE.body, { color: '#A1A1AA' }]}>Pajak terkumpul ({taxSummary.count} transaksi)</Text>
                    <Text style={{ fontFamily: FONTS.monoSemiBold, fontSize: 14, color: '#FFFFFF' }}>
                      {taxInRevenue > 0 ? '- ' : ''}{formatRupiah(taxSummary.total)}
                    </Text>
                  </View>
                )}
              </>
            )}
            <View style={st.plNetRow}>
              <Text style={[TYPE.h4, { color: '#FFFFFF' }]}>{hasCustomItemFilter ? 'Profit Bersih Item' : 'Laba Bersih'}</Text>
              <Text style={{ fontFamily: FONTS.monoSemiBold, fontSize: 18, color: netProfit >= 0 ? '#4ADE80' : '#F87171' }}>
                {formatRupiah(netProfit)}
              </Text>
            </View>
          </View>

          {/* KPI Stats */}
          <View style={[st.kpiRow, isTablet && { flexWrap: 'wrap' }]}>
            <StatCard label="Omzet" value={formatRupiah(computed.revenue)} />
            <StatCard label={hasCustomItemFilter ? 'Item Terjual' : 'Transaksi'} value={String(computed.txCount)} />
            <StatCard label="Komisi" value={formatRupiah(computed.totalCommission)} />
            <StatCard label="Profit" value={formatRupiah(netProfit)} />
          </View>

          {/* Custom Product & Service Breakdown Section */}
          {(activeSection === 'all' || activeSection === 'products') && (
          <>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, marginTop: 4 }}>
            <Text style={[TYPE.cardTitle, { color: colors.text }]}>
              Rincian Produk & Layanan ({displayedProductRows.length})
            </Text>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              {(['all', 'service', 'product'] as const).map((tf) => (
                <TouchableOpacity
                  key={tf}
                  style={[
                    st.miniChip,
                    { backgroundColor: typeFilter === tf ? colors.text : colors.surface, borderColor: colors.borderSubtle },
                  ]}
                  onPress={() => setTypeFilter(tf)}
                >
                  <Text style={[TYPE.monoXs, { color: typeFilter === tf ? colors.surface : colors.textSecondary }]}>
                    {tf === 'all' ? 'Semua' : tf === 'service' ? 'Jasa' : 'Produk'}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          {/* Search bar for specific item inside report */}
          <View style={[st.itemSearchBox, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
            <MaterialCommunityIcons name="magnify" size={18} color={colors.textLight} />
            <RNTextInput
              value={itemSearch}
              onChangeText={setItemSearch}
              placeholder="Cari nama produk atau layanan yang terjual..."
              placeholderTextColor={colors.textLight}
              style={{ flex: 1, marginLeft: 8, fontSize: 13, color: colors.text, fontFamily: FONTS.sansMedium, paddingVertical: 2 }}
            />
            {itemSearch.length > 0 && (
              <TouchableOpacity onPress={() => setItemSearch('')}>
                <MaterialCommunityIcons name="close-circle" size={17} color={colors.textLight} />
              </TouchableOpacity>
            )}
          </View>

          <View style={[st.sectionCard, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
            {displayedProductRows.length === 0 ? (
              <Text style={[TYPE.bodyMuted, { color: colors.textLight, textAlign: 'center', padding: 14 }]}>
                Tidak ada penjualan item pada filter/tanggal ini
              </Text>
            ) : (
              displayedProductRows.map((item, idx) => {
                const maxQty = displayedProductRows[0]?.quantity || 1;
                return (
                  <View
                    key={item.id}
                    style={[
                      { paddingVertical: 10 },
                      idx < displayedProductRows.length - 1 && { borderBottomWidth: 1, borderBottomColor: colors.divider },
                    ]}
                  >
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1, marginRight: 8 }}>
                        <View style={[st.typeBadge, { backgroundColor: item.type === 'service' ? colors.accentLight : colors.fill }]}>
                          <Text style={[TYPE.monoXs, { color: item.type === 'service' ? colors.accent : colors.textSecondary, fontSize: 10 }]}>
                            {item.type === 'service' ? 'JASA' : 'PRODUK'}
                          </Text>
                        </View>
                        <Text style={[TYPE.body, { color: colors.text, flex: 1 }]} numberOfLines={1}>{item.name}</Text>
                      </View>
                      <Text style={[{ fontFamily: FONTS.monoSemiBold, fontSize: 13 }, { color: colors.numberInk }]}>
                        {formatRupiah(item.revenue)}
                      </Text>
                    </View>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 }}>
                      <Text style={[TYPE.monoXs, { color: colors.textSecondary }]}>
                        {item.quantity}x terjual · Komisi {formatRupiah(item.commission)}
                        {item.type === 'product' ? ` · HPP ${formatRupiah(item.cogs)}` : ''}
                      </Text>
                      <Text style={[TYPE.monoXs, { color: colors.successInk, fontWeight: '600' }]}>
                        Net: {formatRupiah(item.grossProfit)}
                      </Text>
                    </View>
                    <View style={[st.barBg, { backgroundColor: colors.fill }]}>
                      <View style={[st.barFill, { width: `${(item.quantity / maxQty) * 100}%`, backgroundColor: item.type === 'service' ? colors.accent : colors.text }]} />
                    </View>
                  </View>
                );
              })
            )}
          </View>
          </>
          )}

          {/* Section cards — 2-column grid on tablet */}
          {(activeSection === 'all' || activeSection === 'payments' || activeSection === 'busy') && (
          <View style={isTablet && activeSection === 'all' ? st.tabletGrid : undefined}>
            {(activeSection === 'all' || activeSection === 'payments') && (
            <View style={isTablet && activeSection === 'all' ? st.tabletCol : undefined}>
              {/* Payment Methods */}
              <Text style={[TYPE.cardTitle, { color: colors.text, marginBottom: 8, marginTop: 6 }]}>Metode Pembayaran</Text>
              <View style={[st.sectionCard, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
                {computed.paymentMethods.length === 0 ? (
                  <Text style={[TYPE.bodyMuted, { color: colors.textLight, textAlign: 'center', padding: 14 }]}>Belum ada data</Text>
                ) : computed.paymentMethods.map((pm, idx) => (
                  <View key={pm.method} style={[st.pmRow, idx < computed.paymentMethods.length - 1 && { borderBottomWidth: 1, borderBottomColor: colors.divider }]}>
                    <View style={{ flex: 1 }}>
                      <Text style={[TYPE.body, { color: colors.text, textTransform: 'uppercase' }]}>{pm.method}</Text>
                      <Text style={[TYPE.monoXs, { color: colors.textLight }]}>{pm.count} transaksi</Text>
                    </View>
                    <Text style={[{ fontFamily: FONTS.monoSemiBold, fontSize: 14 }, { color: colors.numberInk }]}>{formatRupiah(pm.total)}</Text>
                  </View>
                ))}
              </View>
            </View>
            )}

            {(activeSection === 'all' || activeSection === 'busy') && (
            <View style={isTablet && activeSection === 'all' ? st.tabletCol : undefined}>
              {/* Busy Hours */}
              <Text style={[TYPE.cardTitle, { color: colors.text, marginBottom: 8, marginTop: 6 }]}>Jam Sibuk</Text>
              <View style={[st.sectionCard, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
                {computed.busyHours.length === 0 ? (
                  <Text style={[TYPE.bodyMuted, { color: colors.textLight, textAlign: 'center', padding: 14 }]}>Belum ada data</Text>
                ) : computed.busyHours.map((item) => {
                  const maxCount = computed.busyHours[0]?.count || 1;
                  return (
                    <View key={item.hour} style={{ marginBottom: 14 }}>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
                        <Text style={[TYPE.body, { color: colors.text }]}>Pukul {item.hour.toString().padStart(2, '0')}:00</Text>
                        <Text style={[TYPE.monoXs, { color: colors.textSecondary }]}>{item.count} kunjungan</Text>
                      </View>
                      <View style={[st.barBg, { backgroundColor: colors.fill }]}>
                        <View style={[st.barFill, { width: `${(item.count / maxCount) * 100}%`, backgroundColor: colors.warningInk }]} />
                      </View>
                    </View>
                  );
                })}
              </View>
            </View>
            )}
          </View>
          )}

          {/* Void Summary & List */}
          {(activeSection === 'all' || activeSection === 'void') && (
          <>
          <Text style={[TYPE.cardTitle, { color: colors.text, marginBottom: 8, marginTop: 6 }]}>Pembatalan (Void)</Text>
          <View style={[st.voidCard, { backgroundColor: colors.errorLight, borderColor: colors.borderSubtle }]}>
            <View style={{ alignItems: 'center', flex: 1 }}>
              <Text style={[TYPE.overline, { color: colors.error }]}>TOTAL BATAL</Text>
              <Text style={[{ fontSize: 24, fontFamily: FONTS.monoSemiBold }, { color: colors.error }]}>{computed.voidCount}</Text>
            </View>
            <View style={{ alignItems: 'center', flex: 1 }}>
              <Text style={[TYPE.overline, { color: colors.error }]}>NOMINAL</Text>
              <Text style={[{ fontSize: 18, fontFamily: FONTS.monoSemiBold }, { color: colors.error }]}>{formatRupiah(computed.voidRevenue)}</Text>
            </View>
          </View>

          {computed.voidRows.length > 0 && (
            <View style={[st.sectionCard, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
              {computed.voidRows.map((vr, i) => (
                <View key={vr.id} style={[{ paddingVertical: 8 }, i < computed.voidRows.length - 1 && { borderBottomWidth: 1, borderBottomColor: colors.divider }]}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Text style={[TYPE.monoSm, { color: colors.error }]}>#{vr.id.substring(0, 8).toUpperCase()} · {vr.customerName}</Text>
                    <Text style={[TYPE.monoSm, { color: colors.error }]}>{formatRupiah(vr.total_amount)}</Text>
                  </View>
                  <Text style={[TYPE.label, { color: colors.textSecondary, marginTop: 2 }]}>
                    Alasan: {vr.void_reason || 'Tidak ada catatan'} ({new Date(vr.created_at).toLocaleString('id-ID')})
                  </Text>
                </View>
              ))}
            </View>
          )}
          </>
          )}

          <View style={{ height: 30 }} />
        </ScrollView>
      )}

      {/* Custom Filter Sheet */}
      <Sheet
        visible={filterSheetOpen}
        onClose={() => setFilterSheetOpen(false)}
        title="Filter Laporan Custom"
        footer={
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <TouchableOpacity
              style={{ flex: 1, borderWidth: 1, borderColor: colors.border, borderRadius: 14, paddingVertical: 14, alignItems: 'center' }}
              onPress={resetCustomFilters}
            >
              <Text style={[TYPE.body, { color: colors.text }]}>Reset Filter</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={{ flex: 1.5, backgroundColor: colors.accent, borderRadius: 14, paddingVertical: 14, alignItems: 'center' }}
              onPress={() => setFilterSheetOpen(false)}
            >
              <Text style={[TYPE.body, { color: '#FFFFFF', fontFamily: FONTS.sansSemiBold }]}>Terapkan</Text>
            </TouchableOpacity>
          </View>
        }
      >
        <Text style={[TYPE.overline, { color: colors.textSecondary, marginBottom: 8 }]}>TIPE ITEM</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 }}>
          {[
            { label: 'Semua', value: 'all' },
            { label: 'Layanan Saja', value: 'service' },
            { label: 'Produk Fisik Saja', value: 'product' },
          ].map((opt) => (
            <Chip key={opt.value} label={opt.label} active={typeFilter === opt.value} onPress={() => { setTypeFilter(opt.value as any); setSelectedProductId('all'); }} />
          ))}
        </View>

        <Text style={[TYPE.overline, { color: colors.textSecondary, marginBottom: 8 }]}>PILIH PRODUK / LAYANAN SPESIFIK</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 }}>
          <Chip label="Semua Item" active={selectedProductId === 'all'} onPress={() => setSelectedProductId('all')} />
          {catalogItems
            .filter((c) => typeFilter === 'all' || c.type === typeFilter)
            .map((c) => (
              <Chip key={c.id} label={c.name} active={selectedProductId === c.id} onPress={() => setSelectedProductId(c.id)} />
            ))}
        </View>

        <Text style={[TYPE.overline, { color: colors.textSecondary, marginBottom: 8 }]}>FILTER BARBER / KARYAWAN</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 }}>
          <Chip label="Semua Karyawan" active={selectedEmployeeId === 'all'} onPress={() => setSelectedEmployeeId('all')} />
          {employees.map((e) => (
            <Chip key={e.id} label={e.name} active={selectedEmployeeId === e.id} onPress={() => setSelectedEmployeeId(e.id)} />
          ))}
        </View>

        <Text style={[TYPE.overline, { color: colors.textSecondary, marginBottom: 8 }]}>METODE PEMBAYARAN</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
          {[
            { label: 'Semua Metode', value: 'all' },
            { label: 'Tunai', value: 'cash' },
            { label: 'QRIS', value: 'qris' },
            { label: 'Transfer', value: 'transfer' },
            { label: 'Kartu', value: 'card' },
          ].map((m) => (
            <Chip key={m.value} label={m.label} active={selectedMethod === m.value} onPress={() => setSelectedMethod(m.value)} />
          ))}
        </View>
      </Sheet>
    </SafeAreaView>
  );
};

const st = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingTop: 14, paddingBottom: 10 },
  backBtn: { width: 38, height: 38, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  filterBtn: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 11, paddingHorizontal: 10, paddingVertical: 7, marginRight: 4 },
  dateRow: { flexDirection: 'row', gap: 10, paddingHorizontal: 18, marginBottom: 12 },
  activeFilterBar: { flexDirection: 'row', alignItems: 'center', marginHorizontal: 18, marginBottom: 12, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12, borderWidth: 1 },
  scroll: { paddingHorizontal: 18, maxWidth: 960, width: '100%', alignSelf: 'center' },
  plCard: { borderRadius: 20, padding: 20, marginBottom: 14 },
  plRow: { flexDirection: 'row', justifyContent: 'space-between', marginVertical: 3 },
  plDivider: { borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.15)', marginVertical: 8 },
  plNetRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 12, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.2)', paddingTop: 12 },
  kpiRow: { flexDirection: 'row', gap: 10, marginBottom: 14, flexWrap: 'wrap' as const },
  tabletGrid: { flexDirection: 'row' as const, gap: 16 },
  tabletCol: { flex: 1 },
  sectionCard: { borderWidth: 1, borderRadius: 16, padding: 16, marginBottom: 14 },
  pmRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10 },
  barBg: { height: 8, borderRadius: 4, overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: 4 },
  voidCard: { flexDirection: 'row', borderWidth: 1, borderRadius: 16, padding: 20, marginBottom: 14 },
  miniChip: { paddingVertical: 5, paddingHorizontal: 10, borderRadius: 8, borderWidth: 1 },
  itemSearchBox: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 6, marginBottom: 10 },
  typeBadge: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 5, marginRight: 8 },
});
