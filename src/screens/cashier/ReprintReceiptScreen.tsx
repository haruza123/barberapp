import React, { useEffect, useState } from 'react';
import { View, FlatList, ScrollView, Alert, TouchableOpacity, ActivityIndicator, Linking, Platform } from 'react-native';
import { Text } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as Print from 'expo-print';
import { printHtmlOnWeb } from '../../utils/printHtml';
import * as Sharing from 'expo-sharing';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../../config/supabase';
import { setTransactionVoid } from '../../services/voidService';
import { useAuth } from '../../context/AuthContext';
import { useAppTheme } from '../../context/ThemeContext';
import { Transaction, TransactionItem, TransactionPayment, Outlet } from '../../types';
import { PrinterError, printerService } from '../../services/printerService';
import { TYPE, FONTS } from '../../constants/typography';
import { formatRupiah } from '../../constants/theme';
import { Sheet, IconTile, EmptyState, FormField, SkeletonRows } from '../../components';

export const ReprintReceiptScreen: React.FC<{ navigation: any }> = ({ navigation }) => {
  const { user, can } = useAuth();
  const { colors } = useAppTheme();

  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [loading, setLoading] = useState(false);

  // Sheet Detail States
  const [visible, setVisible] = useState(false);
  const [selectedTx, setSelectedTx] = useState<Transaction | null>(null);
  const [txItems, setTxItems] = useState<TransactionItem[]>([]);
  const [txPayments, setTxPayments] = useState<TransactionPayment[]>([]);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [voidSheetVisible, setVoidSheetVisible] = useState(false);
  const [voidReason, setVoidReason] = useState('');
  const [outletData, setOutletData] = useState<Outlet | null>(null);
  const [printing, setPrinting] = useState(false);

  const fetchTransactions = async () => {
    if (!user?.outlet_id) return;
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('transactions')
        .select('*, customer:customers(*), cashier:profiles!transactions_cashier_id_fkey(*)')
        .eq('outlet_id', user.outlet_id)
        .order('created_at', { ascending: false });

      if (error) throw error;
      setTransactions((data as Transaction[]) || []);
    } catch {
      Alert.alert('Gagal', 'Tidak dapat memuat daftar transaksi.');
    } finally {
      setLoading(false);
    }
  };

  const fetchOutlet = async () => {
    if (!user?.outlet_id) return;
    try {
      const { data } = await supabase.from('outlets').select('*').eq('id', user.outlet_id).single();
      if (data) setOutletData(data as Outlet);
    } catch { /* outlet data is non-critical for receipt display */ }
  };

  useEffect(() => {
    fetchTransactions();
    fetchOutlet();
  }, [user]);

  const handleOpenDetail = async (tx: Transaction) => {
    setSelectedTx(tx);
    setVisible(true);
    setLoadingDetails(true);
    try {
      const { data, error } = await supabase
        .from('transaction_items')
        .select('*, product_service:products_services(*), employee:profiles(*)')
        .eq('transaction_id', tx.id);

      if (error) throw error;
      setTxItems((data as TransactionItem[]) || []);

      // Rincian bayar. Bila tabelnya belum ada di server, struk memakai metode utama saja.
      const payments = await supabase
        .from('transaction_payments')
        .select('id, transaction_id, method, amount, reference')
        .eq('transaction_id', tx.id)
        .order('amount', { ascending: false });
      setTxPayments(payments.error ? [] : ((payments.data as TransactionPayment[]) || []));
    } catch {
      Alert.alert('Gagal', 'Tidak dapat memuat detail transaksi.');
    } finally {
      setLoadingDetails(false);
    }
  };

  const handleCloseDetail = () => {
    setVisible(false);
    setSelectedTx(null);
    setTxItems([]);
    setTxPayments([]);
  };

  const methodLabel = (m: string) => m === 'cash' ? 'Tunai' : m === 'qris' ? 'QRIS' : m === 'transfer' ? 'Transfer' : m === 'card' ? 'Kartu/Debit' : m.toUpperCase();

  // Struk lama dicetak dari salinan data transaksi, bukan dari nama yang berlaku sekarang.
  const snap = selectedTx?.snapshot || null;
  const outletName = snap?.outlet_name || outletData?.name || 'BarberEase POS';
  const outletAddress = snap?.outlet_address ?? outletData?.address ?? '';
  const cashierName = snap?.cashier_name || selectedTx?.cashier?.name || '-';
  const customerName = snap?.customer_name || selectedTx?.customer?.name || 'Umum';
  const noteNo = (t: Transaction) => t.invoice_number || `#${t.id.substring(0, 8).toUpperCase()}`;
  const itemName = (i: TransactionItem) => i.item_name || i.product_service?.name || '-';
  const payText = !selectedTx ? '' : txPayments.length > 1
    ? txPayments.map(p => `${methodLabel(p.method)} ${formatRupiah(p.amount)}`).join(' + ')
    : methodLabel(selectedTx.payment_method);
  const cashPaid = !selectedTx ? 0 : txPayments.length > 0
    ? txPayments.filter(p => p.method === 'cash').reduce((sum, p) => sum + Number(p.amount), 0)
    : (selectedTx.payment_method === 'cash' ? selectedTx.total_amount : 0);

  const tipAmount = Number(selectedTx?.tip_amount || 0);
  const tipLabel = snap?.tip_employee_name ? `Tip (${snap.tip_employee_name})` : 'Tip';
  // Pajak yang tercatat di transaksi (0 untuk transaksi sebelum pajak diaktifkan).
  const taxAmount = Number(selectedTx?.tax_amount || 0);
  const taxLabel = `${snap?.tax_inclusive ? 'Termasuk ' : ''}${snap?.tax_name || 'Pajak'} ${String(Number(selectedTx?.tax_rate || 0)).replace('.', ',')}%`;
  const discountLabel = selectedTx?.promo_code ? `Diskon (promo ${selectedTx.promo_code})` : 'Diskon';

  const handleSendWhatsApp = () => {
    if (!selectedTx || txItems.length === 0) return;
    const phone = selectedTx.customer?.phone || '';
    if (!phone.trim()) {
      Alert.alert('Perhatian', 'Pelanggan tidak memiliki nomor telepon / WhatsApp tersimpan.');
      return;
    }
    const clean = phone.replace(/[^0-9]/g, '');
    let formatted = clean;
    if (formatted.startsWith('0')) formatted = '62' + formatted.slice(1);
    else if (!formatted.startsWith('62')) formatted = '62' + formatted;

    const now = new Date(selectedTx.created_at);
    const dateStr = now.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
    const timeStr = now.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });

    const itemRows = txItems.map(i =>
      `• *${itemName(i)}* (x${i.quantity}) : ${formatRupiah(i.price * i.quantity)}${i.employee ? `\n   _Stylist: ${i.employee.name}_` : ''}`
    ).join('\n');

    const msg =
`💈 *${outletName.toUpperCase()}*
${outletAddress ? `📍 ${outletAddress}\n` : ''}--------------------------------
*SALINAN NOTA PEMBAYARAN*
No. Nota : ${noteNo(selectedTx)}
Tanggal  : ${dateStr} ${timeStr}
Kasir    : ${cashierName}
Pelanggan: ${customerName}
--------------------------------
${itemRows}
--------------------------------
Subtotal : ${formatRupiah(txItems.reduce((s, i) => s + i.price * i.quantity, 0))}
${selectedTx.discount > 0 ? `Diskon   : -${formatRupiah(selectedTx.discount)}\n` : ''}${taxAmount > 0 ? `${taxLabel} : ${formatRupiah(taxAmount)}\n` : ''}*TOTAL    : ${formatRupiah(selectedTx.total_amount)}*
${tipAmount > 0 ? `${tipLabel} : ${formatRupiah(tipAmount)}\n*TOTAL BAYAR : ${formatRupiah(selectedTx.total_amount + tipAmount)}*\n` : ''}Metode   : ${payText}
--------------------------------
Terima kasih! 🙏💈`;

    const waUri = `whatsapp://send?phone=${formatted}&text=${encodeURIComponent(msg)}`;
    Linking.canOpenURL(waUri).then((can) => {
      if (can) Linking.openURL(waUri);
      else Linking.openURL(`https://wa.me/${formatted}?text=${encodeURIComponent(msg)}`);
    }).catch(() => {
      Linking.openURL(`https://wa.me/${formatted}?text=${encodeURIComponent(msg)}`);
    });
  };

  const handlePrintReceipt = async () => {
    if (!selectedTx || txItems.length === 0) return;
    setPrinting(true);
    try {
      const paperSize = await AsyncStorage.getItem('@barberease_printer_paper_size');
      const maxWidth = paperSize === '80mm' ? '300px' : '220px';
      const fontSize = paperSize === '80mm' ? '12px' : '10px';
      const now = new Date(selectedTx.created_at);
      const dateStr = now.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
      const timeStr = now.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
      const rows = txItems.map(i =>
        `<tr><td>${itemName(i)}${i.employee ? `<br><small>${i.employee.name}</small>` : ''}</td><td style="text-align:center">${i.quantity}</td><td style="text-align:right">${formatRupiah(i.price * i.quantity)}</td></tr>`
      ).join('');
      const subtotal = txItems.reduce((s, i) => s + i.price * i.quantity, 0);
      // Printer thermal Bluetooth (Android) bila sudah dipilih di Pengaturan.
      if (await printerService.isReady()) {
        const cashIn = cashPaid > 0 && selectedTx.cash_received ? selectedTx.cash_received : 0;
        await printerService.printReceipt({
          outletName,
          outletAddress,
          title: 'SALINAN NOTA',
          meta: [
            ['Tanggal', `${dateStr} ${timeStr}`],
            ['No', noteNo(selectedTx)],
            ['Kasir', cashierName],
            ['Pelanggan', customerName],
          ],
          items: txItems.map(i => ({
            name: itemName(i), qty: i.quantity, total: formatRupiah(i.price * i.quantity), note: i.employee?.name,
          })),
          totals: [
            { label: 'Subtotal', value: formatRupiah(subtotal) },
            ...(selectedTx.discount > 0 ? [{ label: discountLabel, value: `-${formatRupiah(selectedTx.discount)}` }] : []),
            ...(taxAmount > 0 ? [{ label: taxLabel, value: formatRupiah(taxAmount) }] : []),
            { label: 'TOTAL', value: formatRupiah(selectedTx.total_amount), bold: true },
            ...(tipAmount > 0 ? [
              { label: tipLabel, value: formatRupiah(tipAmount) },
              { label: 'TOTAL BAYAR', value: formatRupiah(selectedTx.total_amount + tipAmount), bold: true },
            ] : []),
          ],
          payments: [
            ...(txPayments.length > 1
              ? txPayments.map(p => ({ label: methodLabel(p.method), value: formatRupiah(p.amount) }))
              : [{ label: 'Bayar', value: methodLabel(selectedTx.payment_method) }]),
            ...(cashIn > 0 ? [
              { label: 'Tunai diterima', value: formatRupiah(cashIn) },
              { label: 'Kembalian', value: formatRupiah(Math.max(0, cashIn - cashPaid)), bold: true },
            ] : []),
          ],
          footer: 'Terima kasih!',
        });
        return;
      }
      const cashSection = cashPaid > 0 && selectedTx.cash_received
        ? `<tr><td>Tunai</td><td></td><td style="text-align:right">${formatRupiah(selectedTx.cash_received)}</td></tr><tr class="total"><td>Kembalian</td><td></td><td style="text-align:right">${formatRupiah(Math.max(0, selectedTx.cash_received - cashPaid))}</td></tr>`
        : '';
      const html = `<html><head><meta charset="utf-8"/><style>body{font-family:monospace;font-size:${fontSize};padding:8px;max-width:${maxWidth};margin:0 auto}h2{text-align:center;margin:5px 0}.center{text-align:center}.line{border-top:1px dashed #000;margin:6px 0}table{width:100%;border-collapse:collapse}td{padding:2px 0}.total{font-weight:bold;font-size:13px}small{color:#666}</style></head><body><h2>${outletName}</h2><p class="center">${outletAddress}</p><div class="line"></div><p>${dateStr} ${timeStr}</p><p>Kasir: ${cashierName}</p><p>Pelanggan: ${customerName}</p><p>No: ${noteNo(selectedTx)}</p><div class="line"></div><table>${rows}</table><div class="line"></div><table><tr><td>Subtotal</td><td></td><td style="text-align:right">${formatRupiah(subtotal)}</td></tr>${selectedTx.discount > 0 ? `<tr><td>Diskon</td><td></td><td style="text-align:right">-${formatRupiah(selectedTx.discount)}</td></tr>` : ''}<tr class="total"><td>TOTAL</td><td></td><td style="text-align:right">${formatRupiah(selectedTx.total_amount)}</td></tr>${tipAmount > 0 ? `<tr><td>${tipLabel}</td><td></td><td style="text-align:right">${formatRupiah(tipAmount)}</td></tr><tr class="total"><td>TOTAL BAYAR</td><td></td><td style="text-align:right">${formatRupiah(selectedTx.total_amount + tipAmount)}</td></tr>` : ''}</table><div class="line"></div><table><tr><td>Bayar</td><td></td><td style="text-align:right">${payText}</td></tr>${cashSection}</table><div class="line"></div><p class="center">Terima Kasih!</p><p class="center" style="font-size:10px;color:#999">Cetak ulang</p></body></html>`;
      if (Platform.OS === 'web') {
        await printHtmlOnWeb(html);
      } else {
        const { uri } = await Print.printToFileAsync({ html });
        await Sharing.shareAsync(uri, { UTI: '.pdf', mimeType: 'application/pdf' });
      }
    } catch (error) {
      Alert.alert('Gagal', error instanceof PrinterError ? error.message : 'Gagal mencetak struk.');
    } finally {
      setPrinting(false);
    }
  };

  // BATALKAN TRANSAKSI (VOID)
  const handleCancelTransaction = () => {
    if (!can('voidTransaction')) {
      Alert.alert('Akses Ditolak', 'Akun ini tidak punya izin membatalkan transaksi (void).');
      return;
    }
    setVoidSheetVisible(true);
  };

  const handleConfirmVoid = async () => {
    if (!selectedTx || !voidReason.trim()) {
      Alert.alert('Perhatian', 'Alasan pembatalan harus diisi.');
      return;
    }

    setVoidSheetVisible(false);
    setCancelling(true);
    try {
      // 1. Update status transaksi menjadi 'cancelled' & log audit
      await setTransactionVoid(selectedTx.id, 'void', voidReason, user?.id || '');

      // 2. Server lama (sebelum migrasi izin) tidak mengembalikan stok sendiri, jadi aplikasi yang
      //    melakukannya. Server baru mengembalikan stok lewat trigger dan menandainya dengan
      //    kolom permissions di profil.
      const serverRestoresStock = !!user && 'permissions' in user;
      for (const item of serverRestoresStock ? [] : txItems) {
        // Hapus komisi stylist (update commission_amount menjadi 0)
        await supabase
          .from('transaction_items')
          .update({ commission_amount: 0 })
          .eq('id', item.id);

        // Kembalikan stok secara atomic jika produk fisik
        if (item.product_service?.type === 'product') {
          const { error: restoreStockErr } = await supabase.rpc('restore_stock', {
            product_id: item.product_service.id,
            qty: item.quantity,
          });
          if (restoreStockErr) throw restoreStockErr;
        }
      }

      Alert.alert('Sukses', 'Transaksi berhasil dibatalkan (void).');
      setVoidReason('');
      handleCloseDetail();
      fetchTransactions();
    } catch (err: any) {
      Alert.alert('Gagal', err?.message || 'Tidak dapat membatalkan transaksi.');
    } finally {
      setCancelling(false);
    }
  };

  const isCancelled = (status: string) => status === 'cancelled';

  const renderTransactionRow = ({ item }: { item: Transaction }) => {
    const cancelled = isCancelled(item.status);
    return (
      <TouchableOpacity
        activeOpacity={0.7}
        onPress={() => handleOpenDetail(item)}
        style={{
          borderWidth: 1,
          borderColor: colors.borderSubtle,
          borderRadius: 16,
          padding: 14,
          marginBottom: 10,
          backgroundColor: cancelled ? colors.errorLight : colors.surface,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
        }}
      >
        <IconTile
          icon="receipt"
          color={cancelled ? colors.error : colors.text}
          bg={cancelled ? colors.errorLight : colors.fill}
        />
        <View style={{ flex: 1 }}>
          <Text style={[TYPE.cardTitle, { color: colors.text }]}>
            Nota: {noteNo(item)}
          </Text>
          <Text style={[TYPE.label, { color: colors.textSecondary, marginTop: 2 }]}>
            {new Date(item.created_at).toLocaleString('id-ID')}
          </Text>
          <Text style={[TYPE.label, { color: colors.textSecondary, marginTop: 1 }]}>
            {item.customer?.name || 'Pelanggan Umum'} | {item.cashier?.name}
          </Text>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Text
            style={{
              fontFamily: FONTS.monoSemiBold,
              fontSize: 14,
              fontWeight: '600',
              color: cancelled ? colors.error : colors.numberInk,
            }}
          >
            {formatRupiah(item.total_amount)}
          </Text>
          <View
            style={{
              marginTop: 4,
              paddingVertical: 2,
              paddingHorizontal: 8,
              borderRadius: 6,
              backgroundColor: cancelled ? colors.errorLight : colors.successLight,
            }}
          >
            <Text
              style={[
                TYPE.label,
                { color: cancelled ? colors.error : colors.successInk },
              ]}
            >
              {item.status.toUpperCase()}
            </Text>
          </View>
        </View>
      </TouchableOpacity>
    );
  };

  const renderDetailFooter = () => {
    if (!selectedTx) return null;
    return (
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <TouchableOpacity
          onPress={handleCloseDetail}
          disabled={cancelling}
          style={{
            flex: 1,
            borderWidth: 1,
            borderColor: colors.border,
            borderRadius: 14,
            paddingVertical: 14,
            alignItems: 'center',
          }}
        >
          <Text style={[TYPE.body, { color: colors.text }]}>Tutup</Text>
        </TouchableOpacity>
        {selectedTx.status === 'success' && (
          <>
            <TouchableOpacity
              onPress={handlePrintReceipt}
              disabled={printing}
              style={{
                flex: 1,
                borderWidth: 1,
                borderColor: colors.border,
                borderRadius: 14,
                paddingVertical: 14,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                opacity: printing ? 0.6 : 1,
              }}
            >
              {printing ? (
                <ActivityIndicator size="small" color={colors.text} />
              ) : (
                <>
                  <MaterialCommunityIcons name="printer" size={18} color={colors.text} />
                  <Text style={[TYPE.body, { color: colors.text }]}>Cetak</Text>
                </>
              )}
            </TouchableOpacity>
            {selectedTx?.customer?.phone ? (
              <TouchableOpacity
                onPress={handleSendWhatsApp}
                style={{
                  flex: 1,
                  backgroundColor: 'rgba(37,211,102,0.1)',
                  borderColor: '#25D366',
                  borderWidth: 1,
                  borderRadius: 14,
                  paddingVertical: 14,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                }}
              >
                <MaterialCommunityIcons name="whatsapp" size={18} color="#25D366" />
                <Text style={[TYPE.body, { color: '#128C7E', fontWeight: '600' }]}>WhatsApp</Text>
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity
              onPress={handleCancelTransaction}
              disabled={cancelling}
              style={{
                flex: 1,
                backgroundColor: colors.error,
                borderRadius: 14,
                paddingVertical: 14,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                opacity: cancelling ? 0.6 : 1,
              }}
            >
              {cancelling ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <>
                  <MaterialCommunityIcons name="alert-octagon" size={18} color="#FFFFFF" />
                  <Text style={[TYPE.body, { color: '#FFFFFF' }]}>Void</Text>
                </>
              )}
            </TouchableOpacity>
          </>
        )}
      </View>
    );
  };

  const renderVoidFooter = () => (
    <View style={{ flexDirection: 'row', gap: 10 }}>
      <TouchableOpacity
        onPress={() => { setVoidSheetVisible(false); setVoidReason(''); }}
        style={{
          flex: 1,
          borderWidth: 1,
          borderColor: colors.border,
          borderRadius: 14,
          paddingVertical: 14,
          alignItems: 'center',
        }}
      >
        <Text style={[TYPE.body, { color: colors.text }]}>Batal</Text>
      </TouchableOpacity>
      <TouchableOpacity
        onPress={handleConfirmVoid}
        disabled={cancelling || !voidReason.trim()}
        style={{
          flex: 1,
          backgroundColor: colors.error,
          borderRadius: 14,
          paddingVertical: 14,
          alignItems: 'center',
          opacity: cancelling || !voidReason.trim() ? 0.5 : 1,
        }}
      >
        <Text style={[TYPE.body, { color: '#FFFFFF' }]}>Konfirmasi Void</Text>
      </TouchableOpacity>
    </View>
  );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }} edges={['top']}>
      {/* Header */}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          paddingVertical: 10,
          paddingHorizontal: 12,
          backgroundColor: colors.surface,
          borderBottomWidth: 1,
          borderBottomColor: colors.divider,
          gap: 12,
        }}
      >
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={{
            width: 38,
            height: 38,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: colors.borderSubtle,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <MaterialCommunityIcons name="chevron-left" size={22} color={colors.text} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={[TYPE.h3, { color: colors.text }]}>Cetak Ulang & Void</Text>
          <Text style={[TYPE.bodyMuted, { color: colors.textSecondary }]}>Riwayat transaksi</Text>
        </View>
      </View>

      {loading ? (
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
          <SkeletonRows rows={5} />
        </View>
      ) : (
        <FlatList
          data={transactions}
          keyExtractor={item => item.id}
          contentContainerStyle={{ padding: 14, paddingBottom: 80 }}
          renderItem={renderTransactionRow}
          ListEmptyComponent={
            <EmptyState icon="receipt-text-outline" message="Belum ada riwayat transaksi." />
          }
        />
      )}

      {/* DETAIL SHEET */}
      <Sheet
        visible={visible}
        onClose={handleCloseDetail}
        title="Detail Transaksi"
        footer={renderDetailFooter()}
      >
        {loadingDetails ? (
          <View style={{ paddingVertical: 30, alignItems: 'center' }}>
            <ActivityIndicator size="small" color={colors.accent} />
          </View>
        ) : (
          <>
            {selectedTx && (
              <View
                style={{
                  backgroundColor: colors.fill,
                  padding: 12,
                  borderRadius: 12,
                  marginBottom: 14,
                  gap: 4,
                }}
              >
                <Text style={[TYPE.label, { color: colors.textSecondary }]}>
                  No. Nota: {noteNo(selectedTx)}
                </Text>
                <Text style={[TYPE.label, { color: colors.textSecondary }]}>
                  Metode Bayar: {payText}
                </Text>
                <Text style={[TYPE.label, { color: colors.textSecondary }]}>
                  Kasir: {selectedTx.cashier?.name || '-'}
                </Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Text style={[TYPE.label, { color: colors.textSecondary }]}>Status:</Text>
                  <View
                    style={{
                      paddingVertical: 2,
                      paddingHorizontal: 8,
                      borderRadius: 6,
                      backgroundColor: isCancelled(selectedTx.status) ? colors.errorLight : colors.successLight,
                    }}
                  >
                    <Text
                      style={[
                        TYPE.label,
                        { color: isCancelled(selectedTx.status) ? colors.error : colors.successInk },
                      ]}
                    >
                      {selectedTx.status.toUpperCase()}
                    </Text>
                  </View>
                </View>
              </View>
            )}

            <View style={{ height: 1, backgroundColor: colors.divider, marginBottom: 12 }} />

            {txItems.map((item) => (
              <View
                key={item.id}
                style={{
                  flexDirection: 'row',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  paddingVertical: 8,
                }}
              >
                <View style={{ flex: 1 }}>
                  <Text style={[TYPE.body, { color: colors.text }]}>
                    {itemName(item)}
                  </Text>
                  {item.product_service?.type === 'service' && (
                    <Text style={[TYPE.label, { color: colors.textSecondary }]}>
                      Stylist: {item.employee?.name || '-'}
                    </Text>
                  )}
                </View>
                <Text style={[TYPE.label, { color: colors.textSecondary, marginHorizontal: 10 }]}>
                  x{item.quantity}
                </Text>
                <Text
                  style={{
                    fontFamily: FONTS.monoSemiBold,
                    fontSize: 13,
                    fontWeight: '600',
                    color: colors.numberInk,
                  }}
                >
                  {formatRupiah(item.price * item.quantity)}
                </Text>
              </View>
            ))}

            <View style={{ height: 1, backgroundColor: colors.divider, marginVertical: 12 }} />

            {selectedTx && (
              <View style={{ gap: 6 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <Text style={[TYPE.bodyMuted, { color: colors.textSecondary }]}>Diskon</Text>
                  <Text
                    style={{
                      fontFamily: FONTS.monoSemiBold,
                      fontSize: 13,
                      fontWeight: '600',
                      color: colors.textSecondary,
                    }}
                  >
                    - {formatRupiah(selectedTx.discount)}
                  </Text>
                </View>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <Text style={[TYPE.title, { color: colors.text }]}>Total Bayar</Text>
                  <Text
                    style={{
                      fontFamily: FONTS.monoSemiBold,
                      fontSize: 16,
                      fontWeight: '600',
                      color: colors.accent,
                    }}
                  >
                    {formatRupiah(selectedTx.total_amount)}
                  </Text>
                </View>
                {cashPaid > 0 && selectedTx.cash_received != null && selectedTx.cash_received > 0 && (
                  <>
                    <View style={{ height: 1, backgroundColor: colors.divider, marginVertical: 8 }} />
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                      <Text style={[TYPE.bodyMuted, { color: colors.textSecondary }]}>Tunai diterima</Text>
                      <Text style={{ fontFamily: FONTS.monoSemiBold, fontSize: 13, fontWeight: '600', color: colors.numberInk }}>
                        {formatRupiah(selectedTx.cash_received)}
                      </Text>
                    </View>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 }}>
                      <Text style={[TYPE.bodyMuted, { color: colors.successInk }]}>Kembalian</Text>
                      <Text style={{ fontFamily: FONTS.monoSemiBold, fontSize: 14, fontWeight: '600', color: colors.successInk }}>
                        {formatRupiah(Math.max(0, selectedTx.cash_received - cashPaid))}
                      </Text>
                    </View>
                  </>
                )}
              </View>
            )}
          </>
        )}
      </Sheet>

      {/* VOID REASON SHEET */}
      <Sheet
        visible={voidSheetVisible}
        onClose={() => { setVoidSheetVisible(false); setVoidReason(''); }}
        title="Alasan Pembatalan (Void)"
        footer={renderVoidFooter()}
      >
        <Text style={[TYPE.bodyMuted, { color: colors.textSecondary, marginBottom: 14 }]}>
          Harap masukkan alasan pembatalan untuk nota transaksi ini:
        </Text>
        <FormField
          label="ALASAN PEMBATALAN"
          type="text"
          value={voidReason}
          onChangeText={setVoidReason}
          placeholder="Masukkan alasan..."
          multiline
        />
      </Sheet>
    </SafeAreaView>
  );
};
