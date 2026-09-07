import React, { useState, useEffect, useCallback } from 'react';
import { View, StyleSheet, FlatList, TouchableOpacity } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Text, Searchbar, Chip, ActivityIndicator, Portal, Modal, IconButton, Divider } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import { useAuth } from '../../context/AuthContext';
import { useAppTheme } from '../../context/ThemeContext';
import { supabase } from '../../config/supabase';
import { COLORS, formatRupiah } from '../../constants/theme';
import { Transaction } from '../../types';

export const TransactionListScreen: React.FC = () => {
  const { user } = useAuth();
  const { colors } = useAppTheme();
  const navigation = useNavigation<any>();
  const [transactions, setTransactions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'success' | 'cancelled'>('all');
  const [selectedTx, setSelectedTx] = useState<any | null>(null);
  const [detailItems, setDetailItems] = useState<any[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);

  const fetchTransactions = async () => {
    if (!user?.outlet_id) return;
    setLoading(true);
    try {
      let query = supabase
        .from('transactions')
        .select('*, customer:customers(name), cashier:profiles!transactions_cashier_id_fkey(name)')
        .eq('outlet_id', user.outlet_id)
        .order('created_at', { ascending: false })
        .limit(100);

      if (statusFilter !== 'all') {
        query = query.eq('status', statusFilter);
      }

      const { data, error } = await query;
      if (!error && data) {
        setTransactions(data);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useFocusEffect(
    useCallback(() => {
      fetchTransactions();
    }, [user, statusFilter])
  );

  const fetchDetail = async (tx: any) => {
    setSelectedTx(tx);
    setDetailLoading(true);
    try {
      const { data, error } = await supabase
        .from('transaction_items')
        .select('*, product_service:products_services(name, type), employee:profiles(name)')
        .eq('transaction_id', tx.id);
      if (!error && data) setDetailItems(data);
    } catch (err) {
      console.error(err);
    } finally {
      setDetailLoading(false);
    }
  };

  const filtered = transactions.filter((tx) => {
    if (!searchQuery) return true;
    const q = searchQuery.toLowerCase();
    const notaId = tx.id?.substring(0, 8).toLowerCase() || '';
    const customerName = tx.customer?.name?.toLowerCase() || '';
    return notaId.includes(q) || customerName.includes(q);
  });

  const getStatusColor = (status: string) => {
    return status === 'success' ? colors.success : colors.error;
  };

  const getStatusLabel = (status: string) => {
    return status === 'success' ? 'Sukses' : 'Batal';
  };

  const formatDate = (dateStr: string) => {
    const d = new Date(dateStr);
    return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
  };

  const formatTime = (dateStr: string) => {
    const d = new Date(dateStr);
    return d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  };

  const renderTransaction = ({ item }: { item: any }) => (
    <TouchableOpacity style={[styles.txCard, { backgroundColor: colors.surface, borderColor: colors.border }]} onPress={() => fetchDetail(item)} activeOpacity={0.7}>
      <View style={styles.txRow}>
        <View style={styles.txLeft}>
          <View style={[styles.txIcon, { backgroundColor: item.status === 'success' ? colors.successLight : colors.errorLight }]}>
            <MaterialCommunityIcons
              name={item.status === 'success' ? 'check-circle' : 'close-circle'}
              size={20}
              color={getStatusColor(item.status)}
            />
          </View>
          <View style={styles.txInfo}>
            <Text style={[styles.txNota, { color: colors.text }]}>#{item.id?.substring(0, 8).toUpperCase()}</Text>
            <Text style={[styles.txCustomer, { color: colors.textSecondary }]}>{item.customer?.name || 'Pelanggan Langsung'}</Text>
            <Text style={[styles.txDate, { color: colors.textLight }]}>{formatDate(item.created_at)} {formatTime(item.created_at)}</Text>
          </View>
        </View>
        <View style={styles.txRight}>
          <Text style={[styles.txAmount, { color: getStatusColor(item.status) }]}>
            {formatRupiah(item.total_amount)}
          </Text>
          <Text style={[styles.txStatus, { color: getStatusColor(item.status) }]}>
            {getStatusLabel(item.status)}
          </Text>
        </View>
      </View>
    </TouchableOpacity>
  );

  const renderEmpty = () => (
    <View style={styles.emptyContainer}>
      <MaterialCommunityIcons name="receipt" size={64} color={colors.textLight} />
      <Text style={[styles.emptyText, { color: colors.textSecondary }]}>Transaksi Kosong</Text>
      <Text style={[styles.emptySubtext, { color: colors.textLight }]}>Belum ada transaksi yang tercatat</Text>
    </View>
  );

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]} edges={['top']}>
      <View style={styles.header}>
        <Text style={[styles.headerTitle, { color: colors.text }]}>Transaksi</Text>
      </View>

      <View style={styles.searchContainer}>
        <Searchbar
          placeholder="Cari nomor transaksi atau pelanggan"
          onChangeText={setSearchQuery}
          value={searchQuery}
          style={[styles.searchBar, { backgroundColor: colors.surface, borderColor: colors.border }]}
          inputStyle={styles.searchInput}
          iconColor={colors.textSecondary}
          elevation={0}
        />
      </View>

      <View style={styles.filterRow}>
        <Chip
          selected={statusFilter === 'all'}
          onPress={() => setStatusFilter('all')}
          style={[styles.filterChip, statusFilter === 'all' && styles.filterChipActive]}
          textStyle={[styles.filterChipText, statusFilter === 'all' && styles.filterChipTextActive]}
          showSelectedOverlay={false}
        >
          Semua
        </Chip>
        <Chip
          selected={statusFilter === 'success'}
          onPress={() => setStatusFilter('success')}
          style={[styles.filterChip, statusFilter === 'success' && styles.filterChipActive]}
          textStyle={[styles.filterChipText, statusFilter === 'success' && styles.filterChipTextActive]}
          showSelectedOverlay={false}
        >
          Sukses
        </Chip>
        <Chip
          selected={statusFilter === 'cancelled'}
          onPress={() => setStatusFilter('cancelled')}
          style={[styles.filterChip, statusFilter === 'cancelled' && styles.filterChipActiveError]}
          textStyle={[styles.filterChipText, statusFilter === 'cancelled' && styles.filterChipTextActive]}
          showSelectedOverlay={false}
        >
          Batal
        </Chip>
      </View>

      {loading ? (
        <ActivityIndicator style={styles.centered} size="large" color={colors.accent} />
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(item) => item.id}
          renderItem={renderTransaction}
          contentContainerStyle={filtered.length === 0 ? styles.emptyList : styles.listContent}
          ListEmptyComponent={renderEmpty}
          showsVerticalScrollIndicator={false}
        />
      )}

      <Portal>
        <Modal
          visible={!!selectedTx}
          onDismiss={() => setSelectedTx(null)}
          contentContainerStyle={[styles.modal, { backgroundColor: colors.surface }]}
        >
          {selectedTx && (
            <View>
              <View style={styles.modalHeader}>
                <Text style={[styles.modalTitle, { color: colors.text }]}>Detail Transaksi</Text>
                <IconButton icon="close" size={20} onPress={() => setSelectedTx(null)} />
              </View>
              <Divider />
              <View style={styles.modalBody}>
                <View style={styles.modalInfoRow}>
                  <Text style={[styles.modalLabel, { color: colors.textSecondary }]}>No. Nota</Text>
                  <Text style={[styles.modalValue, { color: colors.text }]}>#{selectedTx.id?.substring(0, 8).toUpperCase()}</Text>
                </View>
                <View style={styles.modalInfoRow}>
                  <Text style={[styles.modalLabel, { color: colors.textSecondary }]}>Pelanggan</Text>
                  <Text style={[styles.modalValue, { color: colors.text }]}>{selectedTx.customer?.name || 'Pelanggan Langsung'}</Text>
                </View>
                <View style={styles.modalInfoRow}>
                  <Text style={[styles.modalLabel, { color: colors.textSecondary }]}>Kasir</Text>
                  <Text style={[styles.modalValue, { color: colors.text }]}>{selectedTx.cashier?.name || '-'}</Text>
                </View>
                <View style={styles.modalInfoRow}>
                  <Text style={[styles.modalLabel, { color: colors.textSecondary }]}>Pembayaran</Text>
                  <Text style={[styles.modalValue, { color: colors.text, textTransform: 'uppercase' }]}>{selectedTx.payment_method}</Text>
                </View>
                <View style={styles.modalInfoRow}>
                  <Text style={[styles.modalLabel, { color: colors.textSecondary }]}>Status</Text>
                  <View style={[styles.statusBadge, { backgroundColor: selectedTx.status === 'success' ? colors.successLight : colors.errorLight }]}>
                    <Text style={{ color: getStatusColor(selectedTx.status), fontSize: 12, fontWeight: '600' }}>
                      {getStatusLabel(selectedTx.status)}
                    </Text>
                  </View>
                </View>

                <Divider style={{ marginVertical: 12 }} />
                <Text style={[styles.modalSectionTitle, { color: colors.text }]}>Rincian</Text>

                {detailLoading ? (
                  <ActivityIndicator size="small" style={{ marginVertical: 10 }} />
                ) : (
                  detailItems.map((item, idx) => (
                    <View key={idx} style={styles.itemRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.itemName, { color: colors.text }]}>{item.product_service?.name || '-'}</Text>
                        {item.employee?.name && (
                          <Text style={[styles.itemStylist, { color: colors.textSecondary }]}>Stylist: {item.employee.name}</Text>
                        )}
                      </View>
                      <Text style={[styles.itemQty, { color: colors.textSecondary }]}>{item.quantity}x</Text>
                      <Text style={[styles.itemPrice, { color: colors.text }]}>{formatRupiah(item.price * item.quantity)}</Text>
                    </View>
                  ))
                )}

                <Divider style={{ marginVertical: 12 }} />
                {selectedTx.discount > 0 && (
                  <View style={styles.modalInfoRow}>
                    <Text style={[styles.modalLabel, { color: colors.textSecondary }]}>Diskon</Text>
                    <Text style={[styles.modalValue, { color: colors.error }]}>-{formatRupiah(selectedTx.discount)}</Text>
                  </View>
                )}
                <View style={styles.modalInfoRow}>
                  <Text style={[styles.modalLabel, { fontWeight: 'bold', fontSize: 15, color: colors.text }]}>Total</Text>
                  <Text style={[styles.modalValue, { fontWeight: 'bold', fontSize: 15, color: colors.accent }]}>
                    {formatRupiah(selectedTx.total_amount)}
                  </Text>
                </View>
              </View>
            </View>
          )}
        </Modal>
      </Portal>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  header: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 8 },
  headerTitle: { fontSize: 24, fontWeight: 'bold', color: COLORS.text },
  searchContainer: { paddingHorizontal: 16, paddingBottom: 8 },
  searchBar: { backgroundColor: COLORS.surface, borderRadius: 12, height: 46, borderWidth: 1, borderColor: COLORS.border },
  searchInput: { fontSize: 14 },
  filterRow: { flexDirection: 'row', paddingHorizontal: 16, paddingBottom: 12, gap: 8 },
  filterChip: { backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border },
  filterChipActive: { backgroundColor: COLORS.accent, borderColor: COLORS.accent },
  filterChipActiveError: { backgroundColor: COLORS.error, borderColor: COLORS.error },
  filterChipText: { color: COLORS.textSecondary, fontSize: 13 },
  filterChipTextActive: { color: '#FFFFFF' },
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  listContent: { paddingHorizontal: 16, paddingBottom: 20 },
  emptyList: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  txCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 12,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  txRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  txLeft: { flexDirection: 'row', alignItems: 'center', flex: 1 },
  txIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  txInfo: { flex: 1 },
  txNota: { fontSize: 14, fontWeight: '700', color: COLORS.text },
  txCustomer: { fontSize: 13, color: COLORS.textSecondary, marginTop: 2 },
  txDate: { fontSize: 11, color: COLORS.textLight, marginTop: 2 },
  txRight: { alignItems: 'flex-end', marginLeft: 8 },
  txAmount: { fontSize: 14, fontWeight: '700' },
  txStatus: { fontSize: 11, marginTop: 2, fontWeight: '500' },
  emptyContainer: { alignItems: 'center', justifyContent: 'center', paddingTop: 80 },
  emptyText: { fontSize: 18, fontWeight: '600', color: COLORS.textSecondary, marginTop: 16 },
  emptySubtext: { fontSize: 13, color: COLORS.textLight, marginTop: 4 },
  modal: { backgroundColor: COLORS.surface, margin: 20, borderRadius: 16, maxHeight: '80%' },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingLeft: 20, paddingRight: 8, paddingVertical: 4 },
  modalTitle: { fontSize: 18, fontWeight: 'bold', color: COLORS.text },
  modalBody: { padding: 20 },
  modalInfoRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  modalLabel: { fontSize: 13, color: COLORS.textSecondary },
  modalValue: { fontSize: 13, fontWeight: '600', color: COLORS.text },
  modalSectionTitle: { fontSize: 14, fontWeight: 'bold', color: COLORS.text, marginBottom: 8 },
  statusBadge: { paddingHorizontal: 10, paddingVertical: 3, borderRadius: 12 },
  itemRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6 },
  itemName: { fontSize: 13, fontWeight: '600', color: COLORS.text },
  itemStylist: { fontSize: 11, color: COLORS.textSecondary },
  itemQty: { fontSize: 13, color: COLORS.textSecondary, marginHorizontal: 12 },
  itemPrice: { fontSize: 13, fontWeight: '600', color: COLORS.text, minWidth: 80, textAlign: 'right' },
});
