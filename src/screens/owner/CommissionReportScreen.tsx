import React, { useState, useCallback } from 'react';
import { View, StyleSheet, ScrollView, TouchableOpacity, Alert, RefreshControl, Platform, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Text, ActivityIndicator } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { useAuth } from '../../context/AuthContext';
import { useAppTheme } from '../../context/ThemeContext';
import { supabase } from '../../config/supabase';
import { formatRupiah } from '../../constants/theme';
import { TYPE, FONTS } from '../../constants/typography';
import { Sheet, Skeleton, DateBox } from '../../components';

interface CommissionRow {
  date: string;
  serviceName: string;
  employeeName: string;
  price: number;
  materialDeduction: number;
  afterDeduction: number;
  barberShare: number;
  ownerShare: number;
}

interface EmployeeSummary {
  name: string;
  totalRevenue: number;
  totalBarberShare: number;
  totalOwnerShare: number;
  count: number;
}

export const CommissionReportScreen: React.FC<{ navigation: any }> = ({ navigation }) => {
  const { user, outlet, refreshProfile } = useAuth();
  const { colors } = useAppTheme();

  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<CommissionRow[]>([]);
  const [summaries, setSummaries] = useState<EmployeeSummary[]>([]);
  const [startDate, setStartDate] = useState(new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().split('T')[0]);
  const [endDate, setEndDate] = useState(new Date().toISOString().split('T')[0]);

  const [settingVisible, setSettingVisible] = useState(false);
  const [pctInput, setPctInput] = useState('');
  const [savingSetting, setSavingSetting] = useState(false);

  React.useEffect(() => {
    if (user && user.role !== 'owner') {
      Alert.alert('Akses Ditolak', 'Laporan Bagi Hasil hanya dapat diakses oleh Owner.');
      navigation.goBack();
    }
  }, [user, navigation]);

  const materialPct = outlet?.material_deduction_pct ?? 30;

  const fetchData = useCallback(async () => {
    if (!user?.outlet_id) return;
    setLoading(true);
    try {
      const startISO = `${startDate}T00:00:00Z`;
      const endISO = `${endDate}T23:59:59Z`;

      const { data: txData } = await supabase
        .from('transactions')
        .select('id, created_at')
        .eq('outlet_id', user.outlet_id)
        .eq('status', 'success')
        .gte('created_at', startISO)
        .lte('created_at', endISO);

      if (!txData || txData.length === 0) {
        setRows([]);
        setSummaries([]);
        setLoading(false);
        return;
      }

      const txIds = txData.map((t) => t.id);
      const txDateMap: Record<string, string> = {};
      txData.forEach((t) => { txDateMap[t.id] = t.created_at; });

      const { data: items } = await supabase
        .from('transaction_items')
        .select('*, product_service:products_services(name, type), employee:profiles(name, commission_percentage)')
        .in('transaction_id', txIds);

      const serviceItems = (items || []).filter((it: any) => it.product_service?.type === 'service' && it.employee);

      const commRows: CommissionRow[] = serviceItems.map((item: any) => {
        const price = item.price * item.quantity;
        const deduction = Math.round(price * materialPct / 100);
        const afterDeduction = price - deduction;
        const barberPct = item.employee.commission_percentage ?? 50;
        const barberShare = Math.round(afterDeduction * barberPct / 100);
        const ownerShare = afterDeduction - barberShare;
        return {
          date: txDateMap[item.transaction_id],
          serviceName: item.product_service.name,
          employeeName: item.employee.name,
          price,
          materialDeduction: deduction,
          afterDeduction,
          barberShare,
          ownerShare,
        };
      });

      commRows.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
      setRows(commRows);

      const empMap: Record<string, EmployeeSummary> = {};
      commRows.forEach((r) => {
        if (!empMap[r.employeeName]) empMap[r.employeeName] = { name: r.employeeName, totalRevenue: 0, totalBarberShare: 0, totalOwnerShare: 0, count: 0 };
        empMap[r.employeeName].totalRevenue += r.price;
        empMap[r.employeeName].totalBarberShare += r.barberShare;
        empMap[r.employeeName].totalOwnerShare += r.ownerShare;
        empMap[r.employeeName].count += 1;
      });
      setSummaries(Object.values(empMap).sort((a, b) => b.totalBarberShare - a.totalBarberShare));
    } catch {
      Alert.alert('Gagal', 'Tidak dapat memuat laporan komisi.');
    } finally {
      setLoading(false);
    }
  }, [user?.outlet_id, startDate, endDate, materialPct]);

  useFocusEffect(useCallback(() => { fetchData(); }, [fetchData]));

  const saveMaterialPct = async () => {
    const val = parseFloat(pctInput);
    if (isNaN(val) || val < 0 || val > 100) {
      Alert.alert('Gagal', 'Masukkan angka 0-100');
      return;
    }
    setSavingSetting(true);
    try {
      const { error } = await supabase
        .from('outlets')
        .update({ material_deduction_pct: val })
        .eq('id', user?.outlet_id);
      if (error) throw error;
      await refreshProfile();
      setSettingVisible(false);
      Alert.alert('Berhasil', `Potongan bahan diubah ke ${val}%`);
    } catch {
      Alert.alert('Gagal', 'Tidak dapat menyimpan pengaturan.');
    } finally {
      setSavingSetting(false);
    }
  };

  const totalBarber = summaries.reduce((s, e) => s + e.totalBarberShare, 0);
  const totalOwner = summaries.reduce((s, e) => s + e.totalOwnerShare, 0);

  const formatDate = (d: string) => new Date(d).toLocaleDateString('id-ID', { day: '2-digit', month: 'short' });

  return (
    <SafeAreaView style={[st.container, { backgroundColor: colors.background }]} edges={['top']}>
      <View style={st.header}>
        <TouchableOpacity style={[st.backBtn, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]} onPress={() => navigation.goBack()}>
          <MaterialCommunityIcons name="chevron-left" size={22} color={colors.text} />
        </TouchableOpacity>
        <View style={{ flex: 1, marginLeft: 12 }}>
          <Text style={[TYPE.h3, { color: colors.text }]}>Bagi Hasil Komisi</Text>
        </View>
        <TouchableOpacity onPress={() => { setPctInput(String(materialPct)); setSettingVisible(true); }} style={{ padding: 6 }}>
          <MaterialCommunityIcons name="cog-outline" size={22} color={colors.accent} />
        </TouchableOpacity>
      </View>

      <View style={st.dateRow}>
        <DateBox label="Mulai" value={startDate} onChange={setStartDate} />
        <DateBox label="Sampai" value={endDate} onChange={setEndDate} />
      </View>

      <View style={[st.pctBanner, { backgroundColor: colors.accentLight }]}>
        <MaterialCommunityIcons name="information-outline" size={16} color={colors.accent} />
        <Text style={[TYPE.label, { color: colors.accent, marginLeft: 8 }]}>
          Potongan bahan: {materialPct}% · Sisa dibagi barber & pemilik
        </Text>
      </View>

      {loading ? (
        <View style={{ paddingHorizontal: 18, paddingTop: 14, gap: 12 }}>
          <Skeleton width="100%" height={120} radius={20} />
          <Skeleton width="100%" height={200} radius={20} />
        </View>
      ) : (
        <ScrollView contentContainerStyle={st.scroll} refreshControl={<RefreshControl refreshing={loading} onRefresh={fetchData} />}>
          {/* Summary per employee */}
          <Text style={[TYPE.cardTitle, { color: colors.text, marginBottom: 8 }]}>Ringkasan per Barber</Text>
          {summaries.length === 0 ? (
            <View style={[st.card, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
              <Text style={[TYPE.bodyMuted, { color: colors.textLight, textAlign: 'center', padding: 20 }]}>Belum ada data layanan</Text>
            </View>
          ) : (
            <>
              {summaries.map((emp) => (
                <View key={emp.name} style={[st.card, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
                  <View style={st.empHeader}>
                    <Text style={[TYPE.title, { color: colors.text }]}>{emp.name}</Text>
                    <Text style={[TYPE.monoXs, { color: colors.textLight }]}>{emp.count} layanan</Text>
                  </View>
                  <View style={st.empRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={[TYPE.label, { color: colors.textLight }]}>Pendapatan Jasa</Text>
                      <Text style={[TYPE.monoBody, { color: colors.numberInk }]}>{formatRupiah(emp.totalRevenue)}</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[TYPE.label, { color: colors.textLight }]}>Bagian Barber</Text>
                      <Text style={[TYPE.monoBody, { color: colors.success }]}>{formatRupiah(emp.totalBarberShare)}</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[TYPE.label, { color: colors.textLight }]}>Bagian Pemilik</Text>
                      <Text style={[TYPE.monoBody, { color: colors.accent }]}>{formatRupiah(emp.totalOwnerShare)}</Text>
                    </View>
                  </View>
                </View>
              ))}

              {/* Grand total */}
              <View style={[st.totalCard, { backgroundColor: colors.text }]}>
                <View style={{ flex: 1 }}>
                  <Text style={[TYPE.label, { color: colors.textLight }]}>Total Barber</Text>
                  <Text style={[{ fontFamily: FONTS.monoSemiBold, fontSize: 18 }, { color: colors.surface }]}>{formatRupiah(totalBarber)}</Text>
                </View>
                <View style={{ flex: 1, alignItems: 'flex-end' }}>
                  <Text style={[TYPE.label, { color: colors.textLight }]}>Total Pemilik</Text>
                  <Text style={[{ fontFamily: FONTS.monoSemiBold, fontSize: 18 }, { color: colors.surface }]}>{formatRupiah(totalOwner)}</Text>
                </View>
              </View>
            </>
          )}

          {/* Detail rows */}
          {rows.length > 0 && (
            <>
              <Text style={[TYPE.cardTitle, { color: colors.text, marginTop: 10, marginBottom: 8 }]}>Detail Transaksi</Text>
              <View style={[st.card, { backgroundColor: colors.surface, borderColor: colors.borderSubtle, padding: 0 }]}>
                <View style={[st.tableHeader, { backgroundColor: colors.background, borderBottomColor: colors.divider }]}>
                  <Text style={[TYPE.overline, { flex: 0.7, color: colors.textLight }]}>TGL</Text>
                  <Text style={[TYPE.overline, { flex: 1.2, color: colors.textLight }]}>LAYANAN</Text>
                  <Text style={[TYPE.overline, { flex: 1, color: colors.textLight }]}>BARBER</Text>
                  <Text style={[TYPE.overline, { flex: 0.8, color: colors.textLight, textAlign: 'right' }]}>HARGA</Text>
                  <Text style={[TYPE.overline, { flex: 0.8, color: colors.textLight, textAlign: 'right' }]}>BARBER</Text>
                  <Text style={[TYPE.overline, { flex: 0.8, color: colors.textLight, textAlign: 'right' }]}>OWNER</Text>
                </View>
                {rows.map((r, idx) => (
                  <View key={idx} style={[st.tableRow, idx < rows.length - 1 && { borderBottomWidth: 1, borderBottomColor: colors.divider }]}>
                    <Text style={[TYPE.monoXs, { flex: 0.7, color: colors.textSecondary }]}>{formatDate(r.date)}</Text>
                    <Text style={[TYPE.bodyMuted, { flex: 1.2, color: colors.text }]} numberOfLines={1}>{r.serviceName}</Text>
                    <Text style={[TYPE.bodyMuted, { flex: 1, color: colors.textSecondary }]} numberOfLines={1}>{r.employeeName}</Text>
                    <Text style={[TYPE.monoXs, { flex: 0.8, color: colors.numberInk, textAlign: 'right' }]}>{formatRupiah(r.price)}</Text>
                    <Text style={[TYPE.monoXs, { flex: 0.8, color: colors.success, textAlign: 'right' }]}>{formatRupiah(r.barberShare)}</Text>
                    <Text style={[TYPE.monoXs, { flex: 0.8, color: colors.accent, textAlign: 'right' }]}>{formatRupiah(r.ownerShare)}</Text>
                  </View>
                ))}
              </View>
            </>
          )}

          <View style={{ height: 30 }} />
        </ScrollView>
      )}

      {/* Material Deduction Setting Sheet */}
      <Sheet
        visible={settingVisible}
        onClose={() => setSettingVisible(false)}
        title="Pengaturan Potongan Bahan"
        footer={
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <TouchableOpacity style={{ flex: 1, borderWidth: 1, borderColor: colors.border, borderRadius: 14, paddingVertical: 15, alignItems: 'center' }} onPress={() => setSettingVisible(false)}>
              <Text style={[TYPE.body, { color: colors.text }]}>Batal</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={{ flex: 1.6, backgroundColor: colors.accent, borderRadius: 14, paddingVertical: 15, alignItems: 'center', opacity: savingSetting ? 0.7 : 1 }}
              onPress={saveMaterialPct} disabled={savingSetting}
            >
              {savingSetting ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Text style={[TYPE.body, { color: '#FFFFFF' }]}>Simpan</Text>}
            </TouchableOpacity>
          </View>
        }
      >
        <Text style={[TYPE.bodyMuted, { color: colors.textSecondary, marginBottom: 16 }]}>
          Persentase potongan untuk bahan/material dari harga jasa. Sisa setelah potongan akan dibagi antara barber dan pemilik sesuai komisi masing-masing karyawan.
        </Text>
        <Text style={[TYPE.overline, { color: colors.textLight, marginBottom: 6 }]}>POTONGAN BAHAN (%)</Text>
        <View style={[st.pctInputWrap, { borderColor: colors.border, backgroundColor: colors.background }]}>
          <TextInput
            value={pctInput}
            onChangeText={setPctInput}
            keyboardType="numeric"
            style={[st.pctInputField, { color: colors.text, fontFamily: FONTS.mono }]}
            placeholder="30"
            placeholderTextColor={colors.textLight}
          />
          <Text style={[TYPE.body, { color: colors.textSecondary }]}>%</Text>
        </View>
      </Sheet>
    </SafeAreaView>
  );
};

const st = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingTop: 14, paddingBottom: 10 },
  backBtn: { width: 38, height: 38, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  dateRow: { flexDirection: 'row', gap: 10, paddingHorizontal: 18, marginBottom: 10 },
  dateField: { flex: 1, borderWidth: 1, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 8 },
  dateInput: { fontSize: 13, padding: 0, marginTop: 2 },
  pctBanner: { flexDirection: 'row', alignItems: 'center', marginHorizontal: 18, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 14, marginBottom: 14 },
  scroll: { paddingHorizontal: 18, paddingBottom: 20 },
  card: { borderWidth: 1, borderRadius: 16, padding: 16, marginBottom: 10 },
  empHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  empRow: { flexDirection: 'row', gap: 8 },
  totalCard: { borderRadius: 18, padding: 20, flexDirection: 'row', marginBottom: 14 },
  tableHeader: { flexDirection: 'row', paddingVertical: 10, paddingHorizontal: 14, borderBottomWidth: 1 },
  tableRow: { flexDirection: 'row', paddingVertical: 10, paddingHorizontal: 14, alignItems: 'center' },
  pctInputWrap: { flexDirection: 'row', alignItems: 'center', borderWidth: 1.5, borderRadius: 14, paddingHorizontal: 16, paddingVertical: 14 },
  pctInputField: { flex: 1, fontSize: 18, padding: 0 },
});
