import React, { useState, useCallback, useRef } from 'react';
import { View, StyleSheet, FlatList, TouchableOpacity, ScrollView, Modal, Alert, RefreshControl, useWindowDimensions, TextInput as RNTextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Text, ActivityIndicator } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { setTransactionVoid } from '../../services/voidService';
import { useAuth } from '../../context/AuthContext';
import { useAppTheme } from '../../context/ThemeContext';
import { supabase } from '../../config/supabase';
import { formatRupiah } from '../../constants/theme';
import { TYPE, FONTS } from '../../constants/typography';
import { Chip, EmptyState, IconTile, SkeletonRows } from '../../components';

const METHOD_ICONS: Record<string, string> = {
  cash: 'cash', qris: 'qrcode', transfer: 'bank-outline', card: 'credit-card-outline',
};

const chips = [
  { label: 'Semua', value: 'all' },
  { label: 'Tunai', value: 'cash' },
  { label: 'QRIS', value: 'qris' },
  { label: 'Transfer', value: 'transfer' },
  { label: 'Kartu', value: 'card' },
  { label: 'Pengajuan Batal', value: 'pending_void' },
  { label: 'Void', value: 'void' },
];

export const TransactionListScreen: React.FC = () => {
  const { user, can } = useAuth();
  const canVoid = can('voidTransaction');
  const canRequestVoid = canVoid || can('requestVoid');
  const { colors } = useAppTheme();
  const { width: windowWidth } = useWindowDimensions();
  const isTablet = windowWidth >= 600;
  const [transactions, setTransactions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [barbers, setBarbers] = useState<any[]>([]);
  const [selectedBarberId, setSelectedBarberId] = useState<string>('all');
  const [selectedTx, setSelectedTx] = useState<any>(null);
  const [detailItems, setDetailItems] = useState<any[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [editingMethod, setEditingMethod] = useState(false);
  const [savingMethod, setSavingMethod] = useState(false);

  // Void & Anti-Fraud Approval States
  const [voidModalOpen, setVoidModalOpen] = useState(false);
  const [voidReasonInput, setVoidReasonInput] = useState('');
  const [processingVoid, setProcessingVoid] = useState(false);

  const lastFetchKeyRef = useRef<string>('');
  const lastFetchTimeRef = useRef<number>(0);

  const fetchTransactions = useCallback(async (force = false) => {
    if (!user?.outlet_id) return;
    const key = `${user.outlet_id}:${filter}`;
    const isSameKey = lastFetchKeyRef.current === key;
    if (!force && isSameKey && Date.now() - lastFetchTimeRef.current < 15000) {
      return;
    }
    if (!isSameKey && transactions.length === 0) {
      setLoading(true);
    }
    try {
      let q = supabase
        .from('transactions')
        .select('*, customer:customers(name), cashier:profiles!transactions_cashier_id_fkey(name), transaction_items(employee_id, employee:profiles(name))')
        .eq('outlet_id', user.outlet_id)
        .order('created_at', { ascending: false })
        .limit(100);
      if (filter === 'void') {
        q = q.eq('status', 'cancelled');
      } else if (filter === 'pending_void') {
        q = q.eq('status', 'pending_void');
      } else if (filter !== 'all') {
        q = q.eq('payment_method', filter);
      }
      const { data } = await q;
      setTransactions(data || []);
      lastFetchKeyRef.current = key;
      lastFetchTimeRef.current = Date.now();

      // Fetch daftar barber/staf outlet untuk filter chip
      supabase
        .from('profiles')
        .select('id, name')
        .eq('outlet_id', user.outlet_id)
        .in('role', ['employee', 'cashier'])
        .then(({ data: empData }) => {
          if (empData) setBarbers(empData);
        });
    } catch { Alert.alert('Gagal', 'Tidak dapat memuat transaksi.'); } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user?.outlet_id, filter, transactions.length]);

  useFocusEffect(useCallback(() => { fetchTransactions(false); }, [fetchTransactions]));

  const fetchDetail = async (tx: any) => {
    setSelectedTx(tx);
    setDetailLoading(true);
    try {
      const { data } = await supabase
        .from('transaction_items')
        .select('*, product_service:products_services(name, type), employee:profiles(name)')
        .eq('transaction_id', tx.id);
      setDetailItems(data || []);
    } catch { /* detail is non-critical */ } finally { setDetailLoading(false); }
  };

  const now = new Date();
  const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const endOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();
  const todayTx = transactions.filter((t) => {
    const ts = new Date(t.created_at).getTime();
    return ts >= startOfDay && ts < endOfDay;
  });
  const todaySuccessTx = todayTx.filter((t) => t.status === 'success');
  const todayTotal = todaySuccessTx.reduce((s, t) => s + Number(t.total_amount), 0);
  const todayCount = todaySuccessTx.length;
  const todayAvg = todayCount > 0 ? Math.round(todayTotal / todayCount) : 0;
  const pendingVoidCount = transactions.filter((t) => t.status === 'pending_void').length;
  const todayVoidCount = todayTx.filter((t) => t.status === 'cancelled').length;

  const handleRequestVoid = async () => {
    if (!selectedTx || !user?.id) return;
    if (!voidReasonInput.trim()) {
      Alert.alert('Perhatian', 'Harap isi alasan pembatalan transaksi.');
      return;
    }
    setProcessingVoid(true);
    try {
      const isOwner = canVoid;
      const newStatus = isOwner ? 'cancelled' : 'pending_void';
      await setTransactionVoid(selectedTx.id, isOwner ? 'void' : 'request', voidReasonInput, user.id);

      Alert.alert(
        'Sukses',
        isOwner
          ? 'Transaksi berhasil dibatalkan (Void).'
          : 'Pengajuan pembatalan telah dikirimkan ke Owner untuk ditinjau.'
      );
      setSelectedTx({
        ...selectedTx,
        status: newStatus,
        void_reason: voidReasonInput.trim(),
        voided_by: isOwner ? user.id : null,
      });
      setVoidModalOpen(false);
      setVoidReasonInput('');
      fetchTransactions(true);
    } catch (err: any) {
      Alert.alert('Gagal', err?.message || 'Tidak dapat memproses pembatalan.');
    } finally {
      setProcessingVoid(false);
    }
  };

  const handleOwnerApproveVoid = async (approve: boolean) => {
    if (!selectedTx || !user?.id) return;
    setProcessingVoid(true);
    try {
      await setTransactionVoid(selectedTx.id, approve ? 'void' : 'reject', approve ? selectedTx.void_reason || null : null, user.id);

      Alert.alert(
        'Sukses',
        approve
          ? 'Pengajuan void disetujui. Transaksi telah dibatalkan.'
          : 'Pengajuan void ditolak. Status transaksi dikembalikan menjadi sukses.'
      );
      setSelectedTx({
        ...selectedTx,
        status: approve ? 'cancelled' : 'success',
        voided_by: approve ? user.id : null,
      });
      fetchTransactions(true);
    } catch (err: any) {
      Alert.alert('Gagal', err?.message || 'Tidak dapat memproses approval void.');
    } finally {
      setProcessingVoid(false);
    }
  };

  const formatTime = (d: string) => new Date(d).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });

  const PAYMENT_METHODS = [
    { value: 'cash', label: 'Tunai' },
    { value: 'qris', label: 'QRIS' },
    { value: 'transfer', label: 'Transfer' },
    { value: 'card', label: 'Kartu' },
  ];

  const handleChangePaymentMethod = async (newMethod: string) => {
    if (!selectedTx || newMethod === selectedTx.payment_method) {
      setEditingMethod(false);
      return;
    }
    setSavingMethod(true);
    try {
      const { error } = await supabase
        .from('transactions')
        .update({ payment_method: newMethod })
        .eq('id', selectedTx.id);
      if (error) throw error;
      setSelectedTx({ ...selectedTx, payment_method: newMethod });
      setEditingMethod(false);
      fetchTransactions(true);
    } catch {
      Alert.alert('Gagal', 'Tidak dapat mengubah metode pembayaran.');
    } finally {
      setSavingMethod(false);
    }
  };

  let displayedTransactions = transactions;
  if (selectedBarberId !== 'all') {
    displayedTransactions = displayedTransactions.filter((t) =>
      (t.transaction_items || []).some((ti: any) => ti.employee_id === selectedBarberId)
    );
  }
  if (searchQuery.trim()) {
    const q = searchQuery.toLowerCase();
    displayedTransactions = displayedTransactions.filter((t) => {
      const cust = (t.customer?.name || 'Pelanggan Umum').toLowerCase();
      const idStr = `${(t.id || '').substring(0, 8)} ${t.invoice_number || ''}`.toLowerCase();
      const cashier = (t.cashier?.name || '').toLowerCase();
      const barberNames = (t.transaction_items || []).map((ti: any) => ti.employee?.name?.toLowerCase() || '').join(' ');
      return cust.includes(q) || idStr.includes(q) || cashier.includes(q) || barberNames.includes(q);
    });
  }

  const listHeader = (
    <View>
      <View style={s.header}>
        <Text style={[TYPE.h1, { color: colors.text }]}>Transaksi</Text>
        <Text style={[TYPE.bodyMuted, { color: colors.textSecondary, marginTop: 4 }]}>
          Riwayat transaksi, filter metode bayar, dan audit pembatalan
        </Text>
      </View>

      {/* 4 Summary Cards across top (BHC style) */}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
        {/* Card 1: Omzet Hari Ini */}
        <View style={{ flex: 1, minWidth: isTablet ? '23%' : '47%', backgroundColor: colors.surface, borderColor: colors.borderSubtle, borderWidth: 1, borderRadius: 12, padding: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <MaterialCommunityIcons name="cash-multiple" size={14} color="#16A34A" />
            <Text style={[{ ...TYPE.monoXs }, { color: colors.textSecondary }]}>Omzet Hari Ini</Text>
          </View>
          <Text style={[{ ...TYPE.monoTitle }, { fontSize: 14, marginTop: 4, color: colors.text }]} numberOfLines={1}>
            {formatRupiah(todayTotal)}
          </Text>
        </View>

        {/* Card 2: Sukses */}
        <View style={{ flex: 1, minWidth: isTablet ? '23%' : '47%', backgroundColor: colors.surface, borderColor: colors.borderSubtle, borderWidth: 1, borderRadius: 12, padding: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <MaterialCommunityIcons name="receipt-text-check-outline" size={14} color="#0284C7" />
            <Text style={[{ ...TYPE.monoXs }, { color: colors.textSecondary }]}>Transaksi Sukses</Text>
          </View>
          <Text style={[{ ...TYPE.monoTitle }, { fontSize: 14, marginTop: 4, color: colors.text }]}>
            {todayCount} Nota
          </Text>
        </View>

        {/* Card 3: Rata-rata Tiket */}
        <View style={{ flex: 1, minWidth: isTablet ? '23%' : '47%', backgroundColor: colors.surface, borderColor: colors.borderSubtle, borderWidth: 1, borderRadius: 12, padding: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <MaterialCommunityIcons name="ticket-percent-outline" size={14} color="#9333EA" />
            <Text style={[{ ...TYPE.monoXs }, { color: colors.textSecondary }]}>Rata-rata Tiket</Text>
          </View>
          <Text style={[{ ...TYPE.monoTitle }, { fontSize: 14, marginTop: 4, color: colors.text }]} numberOfLines={1}>
            {formatRupiah(todayAvg)}
          </Text>
        </View>

        {/* Card 4: Pengajuan Batal / Void */}
        <TouchableOpacity
          style={{
            flex: 1,
            minWidth: isTablet ? '23%' : '47%',
            backgroundColor: pendingVoidCount > 0 ? 'rgba(239, 68, 68, 0.1)' : colors.surface,
            borderColor: pendingVoidCount > 0 ? 'rgba(239, 68, 68, 0.4)' : colors.borderSubtle,
            borderWidth: 1,
            borderRadius: 12,
            padding: 10,
          }}
          activeOpacity={0.7}
          onPress={() => setFilter(pendingVoidCount > 0 ? 'pending_void' : 'void')}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <MaterialCommunityIcons name="shield-alert-outline" size={14} color={pendingVoidCount > 0 ? '#EF4444' : colors.textSecondary} />
              <Text style={[{ ...TYPE.monoXs }, { color: pendingVoidCount > 0 ? '#EF4444' : colors.textSecondary }]}>
                {pendingVoidCount > 0 ? 'Butuh Review' : 'Void / Batal'}
              </Text>
            </View>
            {pendingVoidCount > 0 && (
              <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: '#EF4444' }} />
            )}
          </View>
          <Text style={[{ ...TYPE.monoTitle }, { fontSize: 14, marginTop: 4, color: pendingVoidCount > 0 ? '#EF4444' : colors.text }]}>
            {pendingVoidCount > 0 ? `${pendingVoidCount} Pengajuan` : `${todayVoidCount} Void`}
          </Text>
        </TouchableOpacity>
      </View>
      <View style={{
        flexDirection: 'row', alignItems: 'center', borderWidth: 1,
        borderColor: colors.borderSubtle, backgroundColor: colors.surface,
        borderRadius: 13, paddingHorizontal: 12, paddingVertical: 8, marginBottom: 10,
      }}>
        <MaterialCommunityIcons name="magnify" size={19} color={colors.textLight} />
        <RNTextInput
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder="Cari nama pelanggan, kasir, atau #nota..."
          placeholderTextColor={colors.textLight}
          style={{ flex: 1, marginLeft: 8, fontSize: 13, color: colors.text, fontFamily: FONTS.sansMedium, paddingVertical: 2 }}
        />
        {searchQuery.length > 0 && (
          <TouchableOpacity onPress={() => setSearchQuery('')}>
            <MaterialCommunityIcons name="close-circle" size={18} color={colors.textLight} />
          </TouchableOpacity>
        )}
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.chipScroll} contentContainerStyle={s.chipContent}>
        {chips.map((c) => (
          <Chip key={c.value} label={c.label} active={filter === c.value} onPress={() => setFilter(c.value)} />
        ))}
      </ScrollView>
      {barbers.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={[s.chipScroll, { marginTop: 6 }]} contentContainerStyle={s.chipContent}>
          <Chip label="Semua Barber" active={selectedBarberId === 'all'} onPress={() => setSelectedBarberId('all')} />
          {barbers.map((b) => (
            <Chip key={b.id} label={b.name} active={selectedBarberId === b.id} onPress={() => setSelectedBarberId(b.id)} />
          ))}
        </ScrollView>
      )}
    </View>
  );

  const renderPhoneItem = ({ item }: { item: any }) => {
    const isVoid = item.status === 'cancelled';
    const isPendingVoid = item.status === 'pending_void';
    const badgeBg = isPendingVoid ? '#FEF3C7' : isVoid ? colors.errorLight : colors.successLight;
    const badgeColor = isPendingVoid ? '#D97706' : isVoid ? colors.error : colors.successInk;
    const badgeLabel = isPendingVoid ? 'Menunggu Void' : isVoid ? 'Void' : 'Sukses';

    return (
      <TouchableOpacity
        style={[s.txCard, { backgroundColor: colors.surface, borderColor: isPendingVoid ? '#F59E0B' : colors.borderSubtle }]}
        onPress={() => fetchDetail(item)}
        activeOpacity={0.7}
      >
        <IconTile icon={METHOD_ICONS[item.payment_method] || 'receipt-text-outline'} size={20} />
        <View style={s.txInfo}>
          <Text style={[TYPE.body, { color: isVoid ? colors.textLight : colors.text }]} numberOfLines={1}>
            {item.customer?.name || 'Pelanggan Umum'}
          </Text>
          <Text style={[TYPE.monoXs, { color: colors.textLight }]} numberOfLines={1}>
            {item.invoice_number || `#${item.id?.substring(0, 8).toUpperCase()}`} · {formatTime(item.created_at)} · {item.cashier?.name || '-'}
            {(item.transaction_items || []).some((ti: any) => ti.employee?.name)
              ? ` · Barber: ${(item.transaction_items || []).map((ti: any) => ti.employee?.name).filter(Boolean).join(', ')}`
              : ''}
          </Text>
        </View>
        <View style={s.txRight}>
          <Text style={[TYPE.monoBody, { color: isVoid ? colors.textLight : colors.numberInk }]}>
            {formatRupiah(item.total_amount)}
          </Text>
          <View style={[s.badge, { backgroundColor: badgeBg }]}>
            <Text style={[s.badgeText, { color: badgeColor, fontFamily: FONTS.sansSemiBold }]}>
              {badgeLabel}
            </Text>
          </View>
        </View>
      </TouchableOpacity>
    );
  };

  const renderTabletTable = () => (
    <View style={[s.tableCard, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
      {/* Table header */}
      <View style={[s.tableHeaderRow, { backgroundColor: colors.background, borderBottomColor: colors.divider }]}>
        <Text style={[TYPE.overline, s.colNo, { color: colors.textLight }]}>NO.</Text>
        <Text style={[TYPE.overline, s.colCustomer, { color: colors.textLight }]}>PELANGGAN</Text>
        <Text style={[TYPE.overline, s.colBarber, { color: colors.textLight }]}>KASIR</Text>
        <Text style={[TYPE.overline, s.colMethod, { color: colors.textLight }]}>METODE</Text>
        <Text style={[TYPE.overline, s.colTotal, { color: colors.textLight, textAlign: 'right' }]}>TOTAL</Text>
        <Text style={[TYPE.overline, s.colStatus, { color: colors.textLight, textAlign: 'right' }]}>STATUS</Text>
      </View>
      {/* Table rows */}
      {displayedTransactions.length === 0 ? (
        <View style={{ paddingVertical: 40 }}>
          <EmptyState icon="receipt-text-outline" message="Belum ada transaksi" />
        </View>
      ) : (
        displayedTransactions.map((item, idx) => {
          const isVoid = item.status === 'cancelled';
          const isPendingVoid = item.status === 'pending_void';
          const badgeBg = isPendingVoid ? '#FEF3C7' : isVoid ? colors.errorLight : colors.successLight;
          const badgeColor = isPendingVoid ? '#D97706' : isVoid ? colors.error : colors.successInk;
          const badgeLabel = isPendingVoid ? 'Menunggu Void' : isVoid ? 'Void' : 'Sukses';
          const methodName = item.payment_method === 'cash' ? 'Tunai' : item.payment_method === 'qris' ? 'QRIS' : item.payment_method === 'transfer' ? 'Transfer' : item.payment_method;
          return (
            <TouchableOpacity
              key={item.id}
              style={[s.tableRow, { borderBottomColor: colors.divider }]}
              onPress={() => fetchDetail(item)}
              activeOpacity={0.7}
            >
              <Text style={[TYPE.monoSm, s.colNo, { color: colors.numberInk }]}>
                {item.invoice_number || `#${item.id?.substring(0, 8).toUpperCase()}`}
              </Text>
              <View style={s.colCustomer}>
                <Text style={[TYPE.body, { color: isVoid ? colors.textLight : colors.text }]} numberOfLines={1}>
                  {item.customer?.name || 'Pelanggan Umum'}
                </Text>
                <Text style={[TYPE.monoXs, { color: colors.textLight }]}>{formatTime(item.created_at)}</Text>
              </View>
              <Text style={[TYPE.bodyMuted, s.colBarber, { color: colors.textSecondary }]} numberOfLines={1}>
                {item.cashier?.name || '-'}
              </Text>
              <View style={[s.colMethod, { flexDirection: 'row', alignItems: 'center' }]}>
                <MaterialCommunityIcons name={(METHOD_ICONS[item.payment_method] || 'receipt-text-outline') as any} size={19} color={colors.textSecondary} />
                <Text style={[TYPE.bodyMuted, { color: colors.textSecondary, marginLeft: 6 }]}>{methodName}</Text>
              </View>
              <Text style={[TYPE.monoBody, s.colTotal, { color: isVoid ? colors.textLight : colors.numberInk, textAlign: 'right' }]}>
                {formatRupiah(item.total_amount)}
              </Text>
              <View style={[s.colStatus, { alignItems: 'flex-end' }]}>
                <View style={[s.badge, { backgroundColor: badgeBg }]}>
                  <Text style={[s.badgeText, { color: badgeColor, fontFamily: FONTS.sansSemiBold }]}>
                    {badgeLabel}
                  </Text>
                </View>
              </View>
            </TouchableOpacity>
          );
        })
      )}
    </View>
  );

  return (
    <SafeAreaView style={[s.container, { backgroundColor: colors.background }]} edges={['top']}>
      {loading && transactions.length === 0 ? (
        <View style={isTablet ? { paddingHorizontal: 22 } : { paddingHorizontal: 18 }}>
          {listHeader}
          <SkeletonRows rows={5} />
        </View>
      ) : isTablet ? (
        <ScrollView
          contentContainerStyle={{ paddingHorizontal: 22, paddingBottom: 30 }}
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); fetchTransactions(true); }} />}
        >
          {listHeader}
          {renderTabletTable()}
        </ScrollView>
      ) : (
        <FlatList
          data={displayedTransactions}
          keyExtractor={(item) => item.id}
          contentContainerStyle={displayedTransactions.length === 0 ? { flexGrow: 1, paddingHorizontal: 18, paddingBottom: 110 } : { paddingHorizontal: 18, paddingBottom: 110 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); fetchTransactions(true); }} />}
          ListHeaderComponent={listHeader}
          renderItem={renderPhoneItem}
          ListEmptyComponent={<EmptyState icon="receipt-text-outline" message="Belum ada transaksi" />}
        />
      )}

      {/* Detail Modal */}
      <Modal visible={!!selectedTx} transparent animationType="fade" onRequestClose={() => { setSelectedTx(null); setEditingMethod(false); }}>
        <View style={[s.modalOverlay, { backgroundColor: colors.backdrop }]}>
          <View style={[s.modalCard, { backgroundColor: colors.surface }]}>
            <View style={s.modalHeader}>
              <Text style={[TYPE.h3, { color: colors.text }]}>Detail Transaksi</Text>
              <TouchableOpacity onPress={() => { setSelectedTx(null); setEditingMethod(false); }}>
                <MaterialCommunityIcons name="close" size={22} color={colors.textLight} />
              </TouchableOpacity>
            </View>
            {selectedTx && (
              <ScrollView style={{ paddingHorizontal: 20, paddingBottom: 20 }}>
                <View style={s.infoRow}>
                  <Text style={[TYPE.bodyMuted, { color: colors.textSecondary }]}>No. Nota</Text>
                  <Text style={[TYPE.monoSm, { color: colors.numberInk }]}>{selectedTx.invoice_number || `#${selectedTx.id?.substring(0, 8).toUpperCase()}`}</Text>
                </View>
                <View style={s.infoRow}>
                  <Text style={[TYPE.bodyMuted, { color: colors.textSecondary }]}>Pelanggan</Text>
                  <Text style={[TYPE.body, { color: colors.text }]}>{selectedTx.customer?.name || 'Umum'}</Text>
                </View>
                <View style={s.infoRow}>
                  <Text style={[TYPE.bodyMuted, { color: colors.textSecondary }]}>Kasir</Text>
                  <Text style={[TYPE.body, { color: colors.text }]}>{selectedTx.cashier?.name || '-'}</Text>
                </View>
                <View style={s.infoRow}>
                  <Text style={[TYPE.bodyMuted, { color: colors.textSecondary }]}>Metode</Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Text style={[TYPE.body, { color: colors.text, textTransform: 'uppercase' }]}>{selectedTx.payment_method}</Text>
                    {user?.role === 'owner' && selectedTx.status !== 'cancelled' && !editingMethod && (
                      <TouchableOpacity onPress={() => setEditingMethod(true)} style={[s.editMethodBtn, { backgroundColor: colors.accentLight }]}>
                        <MaterialCommunityIcons name="pencil-outline" size={14} color={colors.accent} />
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
                {editingMethod && (
                  <View style={[s.methodPicker, { borderColor: colors.borderSubtle }]}>
                    {PAYMENT_METHODS.map((m) => (
                      <TouchableOpacity
                        key={m.value}
                        style={[
                          s.methodOption,
                          { backgroundColor: selectedTx.payment_method === m.value ? colors.accentLight : colors.background, borderColor: selectedTx.payment_method === m.value ? colors.accent : colors.borderSubtle },
                        ]}
                        onPress={() => handleChangePaymentMethod(m.value)}
                        disabled={savingMethod}
                      >
                        <MaterialCommunityIcons name={(METHOD_ICONS[m.value] || 'receipt-text-outline') as any} size={18} color={selectedTx.payment_method === m.value ? colors.accent : colors.textSecondary} />
                        <Text style={[TYPE.bodyMuted, { color: selectedTx.payment_method === m.value ? colors.accent : colors.text, marginLeft: 6 }]}>{m.label}</Text>
                      </TouchableOpacity>
                    ))}
                    {savingMethod && <ActivityIndicator size="small" style={{ marginLeft: 8 }} />}
                  </View>
                )}

                <View style={[s.divider, { borderTopColor: colors.divider }]} />
                <Text style={[TYPE.cardTitle, { color: colors.text, marginBottom: 8 }]}>Rincian</Text>

                {detailLoading ? (
                  <ActivityIndicator size="small" style={{ marginVertical: 10 }} />
                ) : (
                  detailItems.map((item) => (
                    <View key={item.id} style={[s.itemRow, { borderBottomColor: colors.divider }]}>
                      <View style={{ flex: 1 }}>
                        <Text style={[TYPE.body, { color: colors.text }]}>{item.product_service?.name || '-'}</Text>
                        {item.employee?.name && <Text style={[TYPE.monoXs, { color: colors.textLight }]}>Stylist: {item.employee.name}</Text>}
                      </View>
                      <Text style={[TYPE.bodyMuted, { color: colors.textSecondary, marginHorizontal: 12 }]}>{item.quantity}x</Text>
                      <Text style={[TYPE.monoBody, { color: colors.numberInk }]}>{formatRupiah(item.price * item.quantity)}</Text>
                    </View>
                  ))
                )}

                <View style={[s.divider, { borderTopColor: colors.divider }]} />
                {selectedTx.discount > 0 && (
                  <View style={s.infoRow}>
                    <Text style={[TYPE.bodyMuted, { color: colors.textSecondary }]}>Diskon</Text>
                    <Text style={[TYPE.monoBody, { color: colors.error }]}>-{formatRupiah(selectedTx.discount)}</Text>
                  </View>
                )}
                <View style={s.infoRow}>
                  <Text style={[TYPE.cardTitle, { color: colors.text }]}>Total</Text>
                  <Text style={[{ fontSize: 17, fontWeight: '600', fontFamily: FONTS.monoSemiBold }, { color: colors.numberInk }]}>
                    {formatRupiah(selectedTx.total_amount)}
                  </Text>
                </View>

                {/* Anti-Fraud Void Workflow */}
                <View style={[s.divider, { borderTopColor: colors.divider }]} />

                {selectedTx.status === 'pending_void' && (
                  <View style={{ backgroundColor: '#FEF3C7', borderColor: '#F59E0B', borderWidth: 1, borderRadius: 12, padding: 12, marginBottom: 12 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <MaterialCommunityIcons name="alert-circle-outline" size={18} color="#D97706" />
                      <Text style={[TYPE.labelSemiBold, { color: '#B45309', fontSize: 13 }]}>Pengajuan Pembatalan Nota</Text>
                    </View>
                    <Text style={[TYPE.body, { color: '#78350F', marginTop: 4, fontSize: 12 }]}>
                      Alasan: "{selectedTx.void_reason || 'Tidak ada alasan'}"
                    </Text>

                    {canVoid ? (
                      <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
                        <TouchableOpacity
                          style={{ flex: 1, paddingVertical: 9, borderRadius: 9, backgroundColor: '#EF4444', alignItems: 'center' }}
                          onPress={() => handleOwnerApproveVoid(true)}
                          disabled={processingVoid}
                        >
                          <Text style={{ color: '#FFFFFF', fontFamily: FONTS.sansSemiBold, fontSize: 12 }}>Setujui Void</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={{ flex: 1, paddingVertical: 9, borderRadius: 9, backgroundColor: colors.surface, borderColor: colors.borderSubtle, borderWidth: 1, alignItems: 'center' }}
                          onPress={() => handleOwnerApproveVoid(false)}
                          disabled={processingVoid}
                        >
                          <Text style={{ color: colors.text, fontFamily: FONTS.sansSemiBold, fontSize: 12 }}>Tolak</Text>
                        </TouchableOpacity>
                      </View>
                    ) : (
                      <Text style={[TYPE.monoXs, { color: '#B45309', marginTop: 8 }]}>
                        ⏳ Menunggu verifikasi & persetujuan dari Owner.
                      </Text>
                    )}
                  </View>
                )}

                {selectedTx.status === 'cancelled' && (
                  <View style={{ backgroundColor: colors.errorLight, borderRadius: 12, padding: 12, marginBottom: 12 }}>
                    <Text style={[TYPE.labelSemiBold, { color: colors.error, fontSize: 13 }]}>Nota Telah Dibatalkan (Void)</Text>
                    {selectedTx.void_reason && (
                      <Text style={[TYPE.label, { color: colors.error, marginTop: 2, fontSize: 11 }]}>
                        Alasan: {selectedTx.void_reason}
                      </Text>
                    )}
                  </View>
                )}

                {selectedTx.status === 'success' && canRequestVoid && (
                  <TouchableOpacity
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'center',
                      paddingVertical: 11,
                      borderRadius: 12,
                      borderWidth: 1,
                      borderColor: 'rgba(239, 68, 68, 0.4)',
                      backgroundColor: 'rgba(239, 68, 68, 0.08)',
                      marginTop: 4,
                      gap: 6,
                    }}
                    onPress={() => {
                      setVoidReasonInput('');
                      setVoidModalOpen(true);
                    }}
                  >
                    <MaterialCommunityIcons name="cancel" size={17} color="#EF4444" />
                    <Text style={{ color: '#EF4444', fontFamily: FONTS.sansSemiBold, fontSize: 13 }}>
                      {canVoid ? 'Batalkan Nota (Void Langsung)' : 'Ajukan Pembatalan Nota (Void)'}
                    </Text>
                  </TouchableOpacity>
                )}
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>

      {/* Void Reason Input Modal */}
      <Modal visible={voidModalOpen} transparent animationType="fade" onRequestClose={() => setVoidModalOpen(false)}>
        <View style={[s.modalOverlay, { backgroundColor: colors.backdrop }]}>
          <View style={[s.modalCard, { backgroundColor: colors.surface, padding: 20 }]}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <Text style={[TYPE.h3, { color: colors.text }]}>
                {canVoid ? 'Batalkan Transaksi (Void)' : 'Ajukan Pembatalan Nota'}
              </Text>
              <TouchableOpacity onPress={() => setVoidModalOpen(false)}>
                <MaterialCommunityIcons name="close" size={22} color={colors.textLight} />
              </TouchableOpacity>
            </View>
            <Text style={[TYPE.label, { color: colors.textSecondary, marginBottom: 10 }]}>
              {canVoid
                ? 'Cantumkan alasan pembatalan untuk dicatat pada log audit anti-fraud.'
                : 'Pengajuan akan dikirimkan kepada Owner untuk verifikasi persetujuan pembatalan.'}
            </Text>
            <RNTextInput
              value={voidReasonInput}
              onChangeText={setVoidReasonInput}
              placeholder="Contoh: Salah pilih item / Pelanggan membatalkan..."
              placeholderTextColor={colors.textLight}
              multiline
              numberOfLines={3}
              style={{
                borderWidth: 1,
                borderColor: colors.borderSubtle,
                borderRadius: 10,
                padding: 10,
                fontSize: 13,
                fontFamily: FONTS.sans,
                color: colors.text,
                backgroundColor: colors.background,
                minHeight: 70,
                textAlignVertical: 'top',
                marginBottom: 16,
              }}
            />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <TouchableOpacity
                style={{ flex: 1, paddingVertical: 12, borderRadius: 10, backgroundColor: colors.fill, alignItems: 'center' }}
                onPress={() => setVoidModalOpen(false)}
                disabled={processingVoid}
              >
                <Text style={{ color: colors.text, fontFamily: FONTS.sansSemiBold, fontSize: 13 }}>Batal</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={{ flex: 1, paddingVertical: 12, borderRadius: 10, backgroundColor: '#EF4444', alignItems: 'center' }}
                onPress={handleRequestVoid}
                disabled={processingVoid}
              >
                {processingVoid ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={{ color: '#FFFFFF', fontFamily: FONTS.sansSemiBold, fontSize: 13 }}>
                    {canVoid ? 'Batalkan Nota' : 'Kirim Pengajuan'}
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
};

const s = StyleSheet.create({
  container: { flex: 1 },
  header: { paddingTop: 16, paddingBottom: 10 },
  chipScroll: { marginBottom: 12, marginHorizontal: -18 },
  chipContent: { paddingHorizontal: 18, gap: 8, alignItems: 'center' as const },
  txCard: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 16, padding: 14, marginBottom: 10 },
  txInfo: { flex: 1, marginLeft: 12, marginRight: 8 },
  txRight: { alignItems: 'flex-end' },
  badge: { paddingVertical: 2, paddingHorizontal: 7, borderRadius: 6, marginTop: 4 },
  badgeText: { fontSize: 12, fontWeight: '600' },
  modalOverlay: { flex: 1, justifyContent: 'center', padding: 20 },
  modalCard: { borderRadius: 20, maxHeight: '80%' },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingTop: 20, paddingBottom: 14 },
  infoRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  divider: { borderTopWidth: 1, marginVertical: 14 },
  itemRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, borderBottomWidth: 1 },
  editMethodBtn: { width: 26, height: 26, borderRadius: 8, alignItems: 'center' as const, justifyContent: 'center' as const },
  methodPicker: { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: 8, marginBottom: 10 },
  methodOption: { flexDirection: 'row' as const, alignItems: 'center' as const, paddingVertical: 8, paddingHorizontal: 14, borderRadius: 10, borderWidth: 1 },
  // Tablet table
  tableCard: { borderWidth: 1, borderRadius: 20, overflow: 'hidden' },
  tableHeaderRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 14, paddingHorizontal: 20, borderBottomWidth: 1 },
  tableRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 16, paddingHorizontal: 20, borderBottomWidth: 1 },
  colNo: { width: 120 },
  colCustomer: { flex: 1.4 },
  colBarber: { flex: 1 },
  colMethod: { flex: 1 },
  colTotal: { width: 130 },
  colStatus: { width: 90 },
});
