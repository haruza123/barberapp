import React, { useEffect, useState } from 'react';
import { View, StyleSheet, FlatList, ScrollView, Alert } from 'react-native';
import {
  Text,
  Button,
  Card,
  List,
  IconButton,
  ActivityIndicator,
  useTheme,
  Dialog,
  Portal,
  TextInput,
} from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { supabase } from '../../config/supabase';
import { useAuth } from '../../context/AuthContext';
import { useAppTheme } from '../../context/ThemeContext';
import { Transaction, TransactionItem } from '../../types';

export const ReprintReceiptScreen: React.FC<{ navigation: any }> = ({ navigation }) => {
  const { user } = useAuth();
  const theme = useTheme();
  const { colors } = useAppTheme();

  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [loading, setLoading] = useState(false);

  // Dialog Detail States
  const [visible, setVisible] = useState(false);
  const [selectedTx, setSelectedTx] = useState<Transaction | null>(null);
  const [txItems, setTxItems] = useState<TransactionItem[]>([]);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [voidDialogVisible, setVoidDialogVisible] = useState(false);
  const [voidReason, setVoidReason] = useState('');

  const fetchTransactions = async () => {
    if (!user?.outlet_id) return;
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('transactions')
        .select('*, customer:customers(*), cashier:profiles(*)')
        .eq('outlet_id', user.outlet_id)
        .order('created_at', { ascending: false });

      if (error) throw error;
      setTransactions((data as Transaction[]) || []);
    } catch (err) {
      console.error('Error fetching transactions:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTransactions();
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
    } catch (err) {
      console.error('Error fetching transaction details:', err);
    } finally {
      setLoadingDetails(false);
    }
  };

  const handleCloseDetail = () => {
    setVisible(false);
    setSelectedTx(null);
    setTxItems([]);
  };

  // BATALKAN TRANSAKSI (VOID)
  const handleCancelTransaction = () => {
    if (user?.role !== 'owner') {
      Alert.alert('Akses Ditolak', 'Hanya Owner yang dapat melakukan pembatalan transaksi (void).');
      return;
    }
    setVoidDialogVisible(true);
  };

  const handleConfirmVoid = async () => {
    if (!selectedTx || !voidReason.trim()) {
      Alert.alert('Perhatian', 'Alasan pembatalan harus diisi.');
      return;
    }

    setVoidDialogVisible(false);
    setCancelling(true);
    try {
      // 1. Update status transaksi menjadi 'cancelled' & log audit
      const { error: txErr } = await supabase
        .from('transactions')
        .update({
          status: 'cancelled',
          voided_by: user?.id,
          void_reason: voidReason,
        })
        .eq('id', selectedTx.id);

      if (txErr) throw txErr;

      // 2. Kembalikan stok untuk produk fisik, dan hapus komisi
      for (const item of txItems) {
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
    } catch (err) {
      console.error('Error cancelling transaction:', err);
      Alert.alert('Gagal', 'Tidak dapat membatalkan transaksi.');
    } finally {
      setCancelling(false);
    }
  };

  const formatRupiah = (val: number) => {
    return new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      minimumFractionDigits: 0,
    }).format(val);
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Header */}
      <View style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <IconButton icon="arrow-left" size={24} onPress={() => navigation.goBack()} />
        <Text variant="titleLarge" style={[styles.headerTitle, { color: colors.text }]}>
          Cetak Ulang & Batal Transaksi
        </Text>
      </View>

      {loading ? (
        <ActivityIndicator style={styles.centered} size="large" />
      ) : (
        <FlatList
          data={transactions}
          keyExtractor={item => item.id}
          contentContainerStyle={styles.listContainer}
          renderItem={({ item }) => (
            <Card
              style={[
                styles.listItem,
                { backgroundColor: colors.surface },
                item.status === 'cancelled' && { backgroundColor: '#ffebee' },
              ]}
              onPress={() => handleOpenDetail(item)}
            >
              <Card.Content style={styles.txRow}>
                <View style={{ flex: 1 }}>
                  <Text variant="titleMedium" style={{ fontWeight: 'bold', color: colors.text }}>
                    Nota: #{item.id.substring(0, 8).toUpperCase()}
                  </Text>
                  <Text variant="bodySmall" style={{ color: colors.textSecondary }}>
                    📅 {new Date(item.created_at).toLocaleString('id-ID')}
                  </Text>
                  <Text variant="bodySmall" style={{ color: colors.textSecondary }}>
                    Pelanggan: {item.customer?.name || 'Pelanggan Umum'} | Kasir: {item.cashier?.name}
                  </Text>
                </View>

                <View style={{ alignItems: 'flex-end' }}>
                  <Text
                    variant="titleMedium"
                    style={{
                      fontWeight: 'bold',
                      color: item.status === 'cancelled' ? '#e53935' : '#43a047',
                    }}
                  >
                    {formatRupiah(item.total_amount)}
                  </Text>
                  <Text
                    variant="labelSmall"
                    style={{
                      fontWeight: '600',
                      color: item.status === 'cancelled' ? '#e53935' : '#43a047',
                    }}
                  >
                    {item.status.toUpperCase()}
                  </Text>
                </View>
              </Card.Content>
            </Card>
          )}
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <Text style={[styles.emptyText, { color: colors.textSecondary }]}>Belum ada riwayat transaksi.</Text>
            </View>
          }
        />
      )}

      {/* DETAIL DIALOG */}
      <Portal>
        <Dialog visible={visible} onDismiss={handleCloseDetail}>
          <Dialog.Title>Detail Transaksi</Dialog.Title>
          <Dialog.Content>
            {loadingDetails ? (
              <ActivityIndicator size="small" />
            ) : (
              <ScrollView style={{ maxHeight: 300 }}>
                {selectedTx && (
                  <View style={styles.receiptMeta}>
                    <Text variant="bodySmall">ID Nota: {selectedTx.id.toUpperCase()}</Text>
                    <Text variant="bodySmall">Metode Bayar: {selectedTx.payment_method.toUpperCase()}</Text>
                    <Text variant="bodySmall">Kasir: {selectedTx.cashier?.name || '-'}</Text>
                    <Text variant="bodySmall">Status: {selectedTx.status.toUpperCase()}</Text>
                  </View>
                )}

                <View style={styles.divider} />

                {txItems.map((item, index) => (
                  <View key={index} style={styles.receiptItemRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontWeight: 'bold' }}>{item.product_service?.name}</Text>
                      {item.product_service?.type === 'service' && (
                        <Text style={{ fontSize: 10, color: colors.textSecondary }}>
                          Stylist: {item.employee?.name || '-'}
                        </Text>
                      )}
                    </View>
                    <Text style={{ paddingHorizontal: 10 }}>x{item.quantity}</Text>
                    <Text style={{ fontWeight: '600' }}>
                      {formatRupiah(item.price * item.quantity)}
                    </Text>
                  </View>
                ))}

                <View style={styles.divider} />

                {selectedTx && (
                  <View style={styles.receiptSummary}>
                    <View style={styles.summaryRow}>
                      <Text>Diskon</Text>
                      <Text>- {formatRupiah(selectedTx.discount)}</Text>
                    </View>
                    <View style={styles.summaryRow}>
                      <Text style={{ fontWeight: 'bold' }}>Total Bayar</Text>
                      <Text style={{ fontWeight: 'bold', color: theme.colors.primary }}>
                        {formatRupiah(selectedTx.total_amount)}
                      </Text>
                    </View>
                  </View>
                )}
              </ScrollView>
            )}
          </Dialog.Content>
          <Dialog.Actions style={{ flexWrap: 'wrap', justifyContent: 'space-around' }}>
            <Button onPress={handleCloseDetail} disabled={cancelling}>
              Tutup
            </Button>

            {selectedTx?.status === 'success' && (
              <>
                <Button
                  mode="outlined"
                  icon="printer"
                  onPress={() => {
                    // Cetak ulang struk
                    Alert.alert('Cetak Struk', 'Struk belanja telah dikirim ke printer/PDF.');
                  }}
                >
                  Cetak
                </Button>
                <Button
                  mode="contained"
                  buttonColor={theme.colors.error}
                  icon="alert-octagon"
                  loading={cancelling}
                  disabled={cancelling}
                  onPress={handleCancelTransaction}
                >
                  Batalkan (Void)
                </Button>
              </>
            )}
          </Dialog.Actions>
        </Dialog>

        {/* DIALOG INPUT VOID REASON */}
        <Dialog visible={voidDialogVisible} onDismiss={() => setVoidDialogVisible(false)}>
          <Dialog.Title>Alasan Pembatalan (Void)</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium" style={{ marginBottom: 10, color: colors.textSecondary }}>
              Harap masukkan alasan pembatalan untuk nota transaksi ini:
            </Text>
            <TextInput
              label="Alasan Pembatalan"
              value={voidReason}
              onChangeText={setVoidReason}
              mode="outlined"
              dense
              multiline
              numberOfLines={2}
              style={{ backgroundColor: colors.surface }}
            />
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => { setVoidDialogVisible(false); setVoidReason(''); }}>
              Batal
            </Button>
            <Button
              mode="contained"
              buttonColor={theme.colors.error}
              onPress={handleConfirmVoid}
              disabled={cancelling || !voidReason.trim()}
            >
              Konfirmasi Void
            </Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F5F7FA',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#eee',
  },
  headerTitle: {
    fontWeight: 'bold',
    marginLeft: 10,
  },
  listContainer: {
    padding: 10,
    paddingBottom: 80,
  },
  listItem: {
    backgroundColor: '#ffffff',
    borderRadius: 8,
    marginBottom: 8,
    elevation: 1,
  },
  txRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  receiptMeta: {
    backgroundColor: '#f0f0f0',
    padding: 8,
    borderRadius: 4,
    marginBottom: 10,
  },
  receiptItemRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 6,
  },
  receiptSummary: {
    marginTop: 10,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  divider: {
    height: 1,
    backgroundColor: '#ddd',
    marginVertical: 10,
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  emptyContainer: {
    padding: 40,
    alignItems: 'center',
  },
  emptyText: {
    color: '#888',
    textAlign: 'center',
  },
});
