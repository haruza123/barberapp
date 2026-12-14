import React, { useEffect, useState, useCallback } from 'react';
import { View, StyleSheet, FlatList, Alert, TouchableOpacity, RefreshControl } from 'react-native';
import { Text, ActivityIndicator } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { supabase } from '../../config/supabase';
import { useAuth } from '../../context/AuthContext';
import { useAppTheme } from '../../context/ThemeContext';
import { formatRupiah } from '../../constants/theme';
import { TYPE, FONTS } from '../../constants/typography';
import { Expense, ExpenseCategory } from '../../types';
import { StatCard, EmptyState, IconTile, Sheet, FormField, SkeletonRows } from '../../components';

// Sumber dana: kolom paid_from; tanda teks lama tetap dikenali untuk data sebelum kolom itu ada.
const isPersonalExpense = (e: Expense) =>
  e.paid_from === 'personal' || (e.paid_from === undefined && !!e.description?.includes('[DANA PRIBADI]'));

export const RecordExpenseScreen: React.FC<{ navigation: any }> = ({ navigation }) => {
  const { user, can } = useAuth();
  const { colors } = useAppTheme();

  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [categories, setCategories] = useState<ExpenseCategory[]>([]);
  const [loading, setLoading] = useState(false);

  const [formOpen, setFormOpen] = useState(false);
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [selectedCatId, setSelectedCatId] = useState('');
  const [fundingSource, setFundingSource] = useState<'kas_laci' | 'owner_pribadi'>('kas_laci');
  const [reimburseStatus, setReimburseStatus] = useState<'lunas' | 'reimburse'>('lunas');
  const [saving, setSaving] = useState(false);

  const getLocalDate = () => { const n = new Date(); return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`; };

  const fetchData = useCallback(async () => {
    if (!user?.outlet_id) return;
    setLoading(true);
    try {
      const today = getLocalDate();
      const [catRes, expRes] = await Promise.all([
        supabase.from('expense_categories').select('*').eq('outlet_id', user.outlet_id),
        supabase.from('expenses').select('*, category:expense_categories(*)').eq('outlet_id', user.outlet_id).eq('expense_date', today).order('created_at', { ascending: false }),
      ]);
      setCategories((catRes.data as ExpenseCategory[]) || []);
      setExpenses((expRes.data as Expense[]) || []);
    } catch { Alert.alert('Gagal', 'Tidak dapat memuat data pengeluaran.'); } finally { setLoading(false); }
  }, [user?.outlet_id]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const todayTotal = expenses.reduce((s, e) => s + Number(e.amount), 0);
  const kasLaciTotal = expenses
    .filter((e) => !isPersonalExpense(e))
    .reduce((s, e) => s + Number(e.amount), 0);
  const ownerPribadiTotal = expenses
    .filter((e) => isPersonalExpense(e))
    .reduce((s, e) => s + Number(e.amount), 0);
  const reimburseCount = expenses.filter((e) => e.description?.includes('[REIMBURSE]')).length;

  const handleSave = async () => {
    if (!amount || !selectedCatId || !user?.outlet_id) {
      Alert.alert('Perhatian', 'Harap isi nominal dan pilih kategori.');
      return;
    }
    setSaving(true);
    try {
      const today = getLocalDate();
      const sourceTag = fundingSource === 'owner_pribadi' ? '[DANA PRIBADI]' : '[KAS LACI]';
      const rTag = reimburseStatus === 'reimburse' ? ' [REIMBURSE]' : '';
      const cleanDesc = description.trim();
      const finalDesc = `${sourceTag}${rTag}${cleanDesc ? ' ' + cleanDesc : ''}`;

      const { error } = await supabase.from('expenses').insert({
        outlet_id: user.outlet_id,
        category_id: selectedCatId,
        amount: parseFloat(amount) || 0,
        description: finalDesc,
        cashier_id: user.id,
        expense_date: today,
        paid_from: fundingSource === 'owner_pribadi' ? 'personal' : 'drawer',
      });
      if (error) throw error;
      Alert.alert('Sukses', 'Pengeluaran berhasil dicatat.');
      setAmount('');
      setDescription('');
      setSelectedCatId('');
      setFundingSource('kas_laci');
      setReimburseStatus('lunas');
      setFormOpen(false);
      fetchData();
    } catch {
      Alert.alert('Gagal', 'Tidak dapat mencatat pengeluaran.');
    } finally { setSaving(false); }
  };

  const handleDelete = (id: string) => {
    Alert.alert('Hapus', 'Yakin ingin menghapus pengeluaran ini?', [
      { text: 'Batal', style: 'cancel' },
      { text: 'Hapus', style: 'destructive', onPress: async () => {
        try {
          const { error } = await supabase.from('expenses').delete().eq('id', id);
          if (error) throw error;
          fetchData();
        } catch (err: any) {
          Alert.alert('Gagal', err?.message || 'Tidak dapat menghapus pengeluaran.');
        }
      }},
    ]);
  };

  const openForm = () => {
    setAmount(''); setDescription(''); setSelectedCatId('');
    setFormOpen(true);
  };

  return (
    <SafeAreaView style={[s.container, { backgroundColor: colors.background }]} edges={['top']}>
      {/* Header */}
      <View style={s.header}>
        <TouchableOpacity style={[s.backBtn, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]} onPress={() => navigation.goBack()}>
          <MaterialCommunityIcons name="chevron-left" size={22} color={colors.text} />
        </TouchableOpacity>
        <View style={{ flex: 1, marginLeft: 12 }}>
          <Text style={[TYPE.h3, { color: colors.text }]}>Pengeluaran</Text>
          <Text style={[TYPE.bodyMuted, { color: colors.textSecondary }]}>{expenses.length} hari ini</Text>
        </View>
        <TouchableOpacity style={[s.addBtn, { backgroundColor: colors.accent }]} onPress={openForm}>
          <MaterialCommunityIcons name="plus" size={20} color="#FFFFFF" />
        </TouchableOpacity>
      </View>

      {/* 3 Summary Stats (BHC style) */}
      <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 18, marginBottom: 12 }}>
        <View style={{ flex: 1, backgroundColor: colors.surface, borderColor: colors.borderSubtle, borderWidth: 1, borderRadius: 12, padding: 10 }}>
          <Text style={[{ ...TYPE.monoXs }, { color: colors.textSecondary }]}>Total Biaya</Text>
          <Text style={[{ ...TYPE.monoTitle }, { fontSize: 13, marginTop: 4, color: colors.text }]} numberOfLines={1}>
            {formatRupiah(todayTotal)}
          </Text>
        </View>
        <View style={{ flex: 1, backgroundColor: colors.surface, borderColor: colors.borderSubtle, borderWidth: 1, borderRadius: 12, padding: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: '#0D9488' }} />
            <Text style={[{ ...TYPE.monoXs }, { color: colors.textSecondary }]}>Kas Laci</Text>
          </View>
          <Text style={[{ ...TYPE.monoTitle }, { fontSize: 13, marginTop: 4, color: '#0D9488' }]} numberOfLines={1}>
            {formatRupiah(kasLaciTotal)}
          </Text>
        </View>
        <View style={{ flex: 1, backgroundColor: colors.surface, borderColor: colors.borderSubtle, borderWidth: 1, borderRadius: 12, padding: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: '#8B5CF6' }} />
            <Text style={[{ ...TYPE.monoXs }, { color: colors.textSecondary }]}>Dana Pribadi</Text>
          </View>
          <Text style={[{ ...TYPE.monoTitle }, { fontSize: 13, marginTop: 4, color: '#8B5CF6' }]} numberOfLines={1}>
            {formatRupiah(ownerPribadiTotal)}
          </Text>
        </View>
      </View>

      {/* List */}
      {loading ? (
        <SkeletonRows rows={4} />
      ) : (
        <FlatList
          data={expenses}
          keyExtractor={(item) => item.id}
          contentContainerStyle={expenses.length === 0 ? { flex: 1 } : { paddingHorizontal: 18, paddingBottom: 20 }}
          refreshControl={<RefreshControl refreshing={loading} onRefresh={fetchData} />}
          renderItem={({ item }) => {
            const isPersonal = isPersonalExpense(item);
            const isReimburse = item.description?.includes('[REIMBURSE]');
            const cleanDesc = (item.description || '')
              .replace(/\[(KAS LACI|DANA PRIBADI|REIMBURSE)\]/g, '')
              .trim();

            return (
              <View style={[s.expCard, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
                <IconTile icon="cash-minus" size={20} />
                <View style={s.expInfo}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <Text style={[TYPE.body, { color: colors.text }]} numberOfLines={1}>
                      {(item as any).category?.name || 'Tanpa Kategori'}
                    </Text>
                    <View style={{ backgroundColor: isPersonal ? '#EDE9FE' : '#CCFBF1', paddingHorizontal: 6, paddingVertical: 1, borderRadius: 6 }}>
                      <Text style={{ fontSize: 10, fontFamily: FONTS.sansSemiBold, color: isPersonal ? '#7C3AED' : '#0F766E' }}>
                        {isPersonal ? 'Dana Pribadi' : 'Kas Laci'}
                      </Text>
                    </View>
                    {isReimburse && (
                      <View style={{ backgroundColor: '#FEF3C7', paddingHorizontal: 6, paddingVertical: 1, borderRadius: 6 }}>
                        <Text style={{ fontSize: 10, fontFamily: FONTS.sansSemiBold, color: '#D97706' }}>
                          Reimburse
                        </Text>
                      </View>
                    )}
                  </View>
                  <Text style={[TYPE.monoXs, { color: colors.textLight, marginTop: 2 }]} numberOfLines={1}>
                    {cleanDesc || 'Pengeluaran operasional'}
                  </Text>
                </View>
                <Text style={[TYPE.monoBody, { color: colors.error }]}>
                  -{formatRupiah(item.amount)}
                </Text>
                <TouchableOpacity onPress={() => handleDelete(item.id)} style={{ marginLeft: 8, display: can('correctExpenses') ? 'flex' : 'none' }}>
                  <MaterialCommunityIcons name="trash-can-outline" size={18} color={colors.textLight} />
                </TouchableOpacity>
              </View>
            );
          }}
          ListEmptyComponent={<EmptyState icon="cash-minus" message="Belum ada pengeluaran hari ini" />}
        />
      )}

      {/* Form Sheet */}
      <Sheet
        visible={formOpen}
        onClose={() => setFormOpen(false)}
        title="Catat Pengeluaran"
        footer={
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <TouchableOpacity
              style={{ flex: 1, borderWidth: 1, borderColor: colors.border, borderRadius: 14, paddingVertical: 15, alignItems: 'center' }}
              onPress={() => setFormOpen(false)}
            >
              <Text style={[TYPE.body, { color: colors.text }]}>Batal</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={{ flex: 1.6, backgroundColor: colors.accent, borderRadius: 14, paddingVertical: 15, alignItems: 'center', opacity: saving ? 0.7 : 1 }}
              onPress={handleSave}
              disabled={saving || !amount || !selectedCatId}
            >
              {saving ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Text style={[TYPE.body, { color: '#FFFFFF' }]}>Simpan</Text>}
            </TouchableOpacity>
          </View>
        }
      >
        {categories.length > 0 ? (
          <FormField
            label="KATEGORI"
            type="chips"
            value={selectedCatId}
            options={categories.map((c) => ({ label: c.name, value: c.id }))}
            onSelect={setSelectedCatId}
          />
        ) : (
          <Text style={[TYPE.bodyMuted, { color: colors.textLight, marginBottom: 12 }]}>
            Belum ada kategori pengeluaran. Tambahkan di menu Owner.
          </Text>
        )}
        <FormField label="NOMINAL" type="money" value={amount} onChangeText={setAmount} placeholder="0" />

        {/* Sumber Dana Selector */}
        <View style={{ marginBottom: 14 }}>
          <Text style={[TYPE.labelXs, { color: colors.textSecondary, marginBottom: 6, letterSpacing: 0.5 }]}>
            SUMBER DANA PENGELUARAN
          </Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <TouchableOpacity
              style={{
                flex: 1,
                paddingVertical: 10,
                paddingHorizontal: 12,
                borderRadius: 10,
                borderWidth: 1,
                borderColor: fundingSource === 'kas_laci' ? colors.accent : colors.borderSubtle,
                backgroundColor: fundingSource === 'kas_laci' ? colors.accentLight : colors.surface,
                alignItems: 'center',
              }}
              onPress={() => setFundingSource('kas_laci')}
            >
              <Text style={{ fontSize: 12, fontFamily: FONTS.sansSemiBold, color: fundingSource === 'kas_laci' ? colors.accent : colors.text }}>
                💵 Kas Laci Kasir
              </Text>
              <Text style={{ fontSize: 10, color: colors.textLight, marginTop: 2 }}>Potong laci shift</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={{
                flex: 1,
                paddingVertical: 10,
                paddingHorizontal: 12,
                borderRadius: 10,
                borderWidth: 1,
                borderColor: fundingSource === 'owner_pribadi' ? '#8B5CF6' : colors.borderSubtle,
                backgroundColor: fundingSource === 'owner_pribadi' ? '#EDE9FE' : colors.surface,
                alignItems: 'center',
              }}
              onPress={() => setFundingSource('owner_pribadi')}
            >
              <Text style={{ fontSize: 12, fontFamily: FONTS.sansSemiBold, color: fundingSource === 'owner_pribadi' ? '#7C3AED' : colors.text }}>
                💳 Uang Pribadi Owner
              </Text>
              <Text style={{ fontSize: 10, color: colors.textLight, marginTop: 2 }}>Tidak potong laci</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Status Reimburse Selector */}
        <View style={{ marginBottom: 14 }}>
          <Text style={[TYPE.labelXs, { color: colors.textSecondary, marginBottom: 6, letterSpacing: 0.5 }]}>
            STATUS REIMBURSE (PENGGANTIAN)
          </Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <TouchableOpacity
              style={{
                flex: 1,
                paddingVertical: 8,
                paddingHorizontal: 10,
                borderRadius: 8,
                borderWidth: 1,
                borderColor: reimburseStatus === 'lunas' ? colors.accent : colors.borderSubtle,
                backgroundColor: reimburseStatus === 'lunas' ? colors.accentLight : colors.surface,
                alignItems: 'center',
              }}
              onPress={() => setReimburseStatus('lunas')}
            >
              <Text style={{ fontSize: 12, fontFamily: FONTS.sansSemiBold, color: reimburseStatus === 'lunas' ? colors.accent : colors.text }}>
                Lunas Langsung
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={{
                flex: 1,
                paddingVertical: 8,
                paddingHorizontal: 10,
                borderRadius: 8,
                borderWidth: 1,
                borderColor: reimburseStatus === 'reimburse' ? '#D97706' : colors.borderSubtle,
                backgroundColor: reimburseStatus === 'reimburse' ? '#FEF3C7' : colors.surface,
                alignItems: 'center',
              }}
              onPress={() => setReimburseStatus('reimburse')}
            >
              <Text style={{ fontSize: 12, fontFamily: FONTS.sansSemiBold, color: reimburseStatus === 'reimburse' ? '#D97706' : colors.text }}>
                Perlu Diganti (Talangan)
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        <FormField label="KETERANGAN" value={description} onChangeText={setDescription} placeholder="Contoh: Kopi tamu, sabun lantai..." />
      </Sheet>
    </SafeAreaView>
  );
};

const s = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingTop: 14, paddingBottom: 10 },
  backBtn: { width: 38, height: 38, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  addBtn: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  statsRow: { flexDirection: 'row', gap: 10, paddingHorizontal: 18, marginBottom: 14 },
  expCard: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 16, padding: 14, marginBottom: 10 },
  expInfo: { flex: 1, marginLeft: 12, marginRight: 8 },
});
