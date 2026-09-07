import React, { useEffect, useState } from 'react';
import { View, StyleSheet, FlatList, ScrollView, Alert } from 'react-native';
import {
  Text,
  Button,
  Card,
  List,
  IconButton,
  TextInput,
  ActivityIndicator,
  useTheme,
  Portal,
  Dialog,
  Chip,
} from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { supabase } from '../../config/supabase';
import { useAuth } from '../../context/AuthContext';
import { useAppTheme } from '../../context/ThemeContext';
import { COLORS } from '../../constants/theme';
import { Profile, Payslip } from '../../types';

export const ManagePayslips: React.FC<{ navigation: any }> = ({ navigation }) => {
  const { user } = useAuth();
  const theme = useTheme();
  const { colors } = useAppTheme();

  // Data States
  const [employees, setEmployees] = useState<Profile[]>([]);
  const [payslips, setPayslips] = useState<Payslip[]>([]);
  const [loading, setLoading] = useState(false);

  // Dialog States
  const [visible, setVisible] = useState(false);
  const [selectedEmp, setSelectedEmp] = useState<Profile | null>(null);
  
  // Salary Calculations States
  const [basicSalary, setBasicSalary] = useState('0');
  const [totalCommission, setTotalCommission] = useState(0);
  const [allowances, setAllowances] = useState('0');
  const [deductions, setDeductions] = useState('0');
  const [calculating, setCalculating] = useState(false);
  const [saving, setSaving] = useState(false);

  // Picker Dialogs
  const [empPickerVisible, setEmpPickerVisible] = useState(false);
  const [periodStart, setPeriodStart] = useState(new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().split('T')[0]);
  const [periodEnd, setPeriodEnd] = useState(new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0).toISOString().split('T')[0]);

  const fetchData = async () => {
    if (!user?.outlet_id) return;
    setLoading(true);
    try {
      // 1. Ambil Gaji / Payslips
      const { data: payData, error: payErr } = await supabase
        .from('payslips')
        .select('*, user:profiles!inner(*)')
        .eq('user.outlet_id', user.outlet_id)
        .order('created_at', { ascending: false });

      if (payErr) throw payErr;
      setPayslips((payData as Payslip[]) || []);

      // 2. Ambil Karyawan (Stylist & Kasir)
      const { data: empData, error: empErr } = await supabase
        .from('profiles')
        .select('*')
        .eq('outlet_id', user.outlet_id)
        .neq('id', user.id); // kecualikan owner

      if (empErr) throw empErr;
      setEmployees((empData as Profile[]) || []);
    } catch (err) {
      console.error('Error fetching payslips data:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [user]);

  // HITUNG KOMISI & GAJI POKOK SECARA OTOMATIS
  const handleSelectEmployee = async (emp: Profile, customStart?: string, customEnd?: string) => {
    setSelectedEmp(emp);
    setBasicSalary(emp.basic_salary.toString());
    setEmpPickerVisible(false);
    setCalculating(true);

    const activeStart = customStart || periodStart;
    const activeEnd = customEnd || periodEnd;

    try {
      // Ambil seluruh detail item transaksi sukses untuk karyawan ini di periode kustom
      const { data, error } = await supabase
        .from('transaction_items')
        .select('commission_amount, transaction:transactions!inner(*)')
        .eq('employee_id', emp.id)
        .eq('transaction.status', 'success')
        .gte('transaction.created_at', `${activeStart}T00:00:00Z`)
        .lte('transaction.created_at', `${activeEnd}T23:59:59Z`);

      if (error) throw error;

      // Sum seluruh komisi
      const commissionSum = data.reduce((acc, item) => acc + Number(item.commission_amount), 0);
      setTotalCommission(commissionSum);
    } catch (err) {
      console.error('Error calculating commissions:', err);
      setTotalCommission(0);
    } finally {
      setCalculating(false);
    }
  };

  useEffect(() => {
    if (selectedEmp) {
      handleSelectEmployee(selectedEmp, periodStart, periodEnd);
    }
  }, [periodStart, periodEnd]);

  const getNetSalary = () => {
    const basic = parseFloat(basicSalary) || 0;
    const comm = totalCommission;
    const allow = parseFloat(allowances) || 0;
    const deduct = parseFloat(deductions) || 0;
    return Math.max(0, basic + comm + allow - deduct);
  };

  // BUAT SLIP GAJI BARU (SAVE)
  const handleSavePayslip = async () => {
    if (!selectedEmp || !user?.outlet_id) return;

    setSaving(true);
    try {
      // 1. Cek duplikat slip gaji pada range periode yang sama
      const { data: duplicateCheck, error: dupErr } = await supabase
        .from('payslips')
        .select('id')
        .eq('user_id', selectedEmp.id)
        .lt('period_start', periodEnd)
        .gt('period_end', periodStart);

      if (dupErr) throw dupErr;

      if (duplicateCheck && duplicateCheck.length > 0) {
        Alert.alert(
          'Gagal Membuat',
          'Karyawan terpilih sudah memiliki slip gaji pada rentang periode yang bersinggungan.'
        );
        setSaving(false);
        return;
      }

      // 2. Simpan slip gaji baru
      const { error } = await supabase.from('payslips').insert({
        user_id: selectedEmp.id,
        period_start: periodStart,
        period_end: periodEnd,
        basic_salary: parseFloat(basicSalary) || 0,
        total_commission: totalCommission,
        allowances: parseFloat(allowances) || 0,
        deductions: parseFloat(deductions) || 0,
        net_salary: getNetSalary(),
        payment_status: 'pending',
      });

      if (error) throw error;

      Alert.alert('Sukses', 'Slip gaji berhasil dibuat.');
      setVisible(false);
      setSelectedEmp(null);
      setAllowances('0');
      setDeductions('0');
      fetchData();
    } catch (err) {
      console.error('Error saving payslip:', err);
      Alert.alert('Gagal', 'Tidak dapat membuat slip gaji.');
    } finally {
      setSaving(false);
    }
  };

  // BAYAR SLIP GAJI (PAID)
  const handleMarkAsPaid = async (id: string) => {
    Alert.alert('Konfirmasi Pembayaran', 'Tandai slip gaji ini sebagai TELAH DIBAYAR?', [
      { text: 'Tidak' },
      {
        text: 'Ya, Tandai Dibayar',
        onPress: async () => {
          try {
            const { error } = await supabase
              .from('payslips')
              .update({
                payment_status: 'paid',
                paid_at: new Date().toISOString(),
              })
              .eq('id', id);

            if (error) throw error;
            fetchData();
          } catch (err) {
            console.error('Error paying payslip:', err);
          }
        },
      },
    ]);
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
          Kelola Slip Gaji
        </Text>
      </View>

      {loading ? (
        <ActivityIndicator style={styles.centered} size="large" />
      ) : (
        <FlatList
          data={payslips}
          keyExtractor={item => item.id}
          contentContainerStyle={styles.listContainer}
          renderItem={({ item }) => (
            <Card style={[styles.listItem, { backgroundColor: colors.surface }]}>
              <Card.Content>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text variant="titleMedium" style={{ fontWeight: 'bold' }}>
                    {item.user?.name}
                  </Text>
                  <Chip
                    compact
                    style={{
                      backgroundColor: item.payment_status === 'paid' ? '#E8F5E9' : '#FFEBEE',
                    }}
                  >
                    {item.payment_status.toUpperCase()}
                  </Chip>
                </View>

                <Text variant="bodySmall" style={{ color: colors.textSecondary, marginTop: 4 }}>
                  Periode: {item.period_start} s.d. {item.period_end}
                </Text>

                <View style={[styles.detailRow, { borderBottomColor: colors.border }]}>
                  <Text style={[styles.detailText, { color: colors.textSecondary }]}>Gaji Pokok: {formatRupiah(item.basic_salary)}</Text>
                  <Text style={[styles.detailText, { color: colors.textSecondary }]}>Komisi: {formatRupiah(item.total_commission)}</Text>
                </View>

                <View style={[styles.detailRow, { borderBottomWidth: 0 }]}>
                  <Text style={[styles.detailText, { color: colors.textSecondary }]}>Tunjangan: +{formatRupiah(item.allowances)}</Text>
                  <Text style={[styles.detailText, { color: colors.textSecondary }]}>Potongan: -{formatRupiah(item.deductions)}</Text>
                </View>

                <View style={styles.totalRow}>
                  <Text style={{ fontWeight: 'bold', color: colors.text }}>Gaji Bersih:</Text>
                  <Text style={{ fontWeight: 'bold', color: theme.colors.primary }}>
                    {formatRupiah(item.net_salary)}
                  </Text>
                </View>

                {item.payment_status === 'pending' && (
                  <Button
                    mode="contained"
                    icon="currency-usd"
                    compact
                    onPress={() => handleMarkAsPaid(item.id)}
                    style={styles.payBtn}
                    buttonColor="#43a047"
                  >
                    Tandai Dibayar
                  </Button>
                )}
              </Card.Content>
            </Card>
          )}
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <Text style={[styles.emptyText, { color: colors.textSecondary }]}>Belum ada slip gaji yang dibuat. Klik + untuk membuat baru.</Text>
            </View>
          }
        />
      )}

      {/* PORTAL DIALOGS */}
      <Portal>
        {/* Dialog Gaji Baru */}
        <Dialog visible={visible} onDismiss={() => setVisible(false)}>
          <Dialog.Title>Buat Slip Gaji Baru</Dialog.Title>
          <Dialog.Content>
            <ScrollView style={{ maxHeight: 350 }} keyboardShouldPersistTaps="handled">
              {/* Pilih Karyawan */}
              <Button
                mode="outlined"
                onPress={() => setEmpPickerVisible(true)}
                style={styles.pickerButton}
              >
                Karyawan: {selectedEmp ? selectedEmp.name : 'Pilih Karyawan *'}
              </Button>

              <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 10, marginTop: 5 }}>
                <TextInput
                  label="Mulai Periode"
                  value={periodStart}
                  placeholder="YYYY-MM-DD"
                  onChangeText={setPeriodStart}
                  mode="outlined"
                  dense
                  style={{ flex: 1, marginRight: 5, backgroundColor: '#fff' }}
                />
                <TextInput
                  label="Akhir Periode"
                  value={periodEnd}
                  placeholder="YYYY-MM-DD"
                  onChangeText={setPeriodEnd}
                  mode="outlined"
                  dense
                  style={{ flex: 1, marginLeft: 5, backgroundColor: '#fff' }}
                />
              </View>

              {calculating ? (
                <ActivityIndicator size="small" style={{ margin: 15 }} />
              ) : selectedEmp ? (
                <View style={{ marginTop: 10 }}>
                  <TextInput
                    label="Gaji Pokok (Rp)"
                    value={basicSalary}
                    onChangeText={setBasicSalary}
                    mode="outlined"
                    keyboardType="numeric"
                    style={styles.input}
                  />

                  {/* Info Komisi Terkalkulasi */}
                  <View style={styles.infoBox}>
                    <Text variant="bodySmall" style={{ color: colors.textSecondary }}>
                      Total Komisi Periode Ini (Terkalkulasi Riil):
                    </Text>
                    <Text variant="titleMedium" style={{ fontWeight: 'bold', color: '#43a047', marginTop: 2 }}>
                      {formatRupiah(totalCommission)}
                    </Text>
                  </View>

                  <TextInput
                    label="Tunjangan Tambahan (Rp)"
                    value={allowances}
                    onChangeText={setAllowances}
                    mode="outlined"
                    keyboardType="numeric"
                    style={styles.input}
                  />

                  <TextInput
                    label="Potongan / Denda (Rp)"
                    value={deductions}
                    onChangeText={setDeductions}
                    mode="outlined"
                    keyboardType="numeric"
                    style={styles.input}
                  />

                  <View style={styles.netBox}>
                    <Text style={{ fontWeight: 'bold' }}>Estimasi Gaji Bersih:</Text>
                    <Text style={{ fontWeight: 'bold', color: theme.colors.primary, fontSize: 16 }}>
                      {formatRupiah(getNetSalary())}
                    </Text>
                  </View>
                </View>
              ) : null}
            </ScrollView>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setVisible(false)} disabled={saving}>
              Batal
            </Button>
            <Button
              onPress={handleSavePayslip}
              loading={saving}
              disabled={saving || !selectedEmp || calculating}
              mode="contained"
            >
              Simpan Slip Gaji
            </Button>
          </Dialog.Actions>
        </Dialog>

        {/* Picker Karyawan Dialog */}
        <Dialog visible={empPickerVisible} onDismiss={() => setEmpPickerVisible(false)}>
          <Dialog.Title>Pilih Karyawan</Dialog.Title>
          <Dialog.Content>
            <ScrollView style={{ maxHeight: 200 }}>
              {employees.map(emp => (
                <List.Item
                  key={emp.id}
                  title={emp.name}
                  description={emp.role === 'cashier' ? 'Kasir' : 'Stylist'}
                  onPress={() => handleSelectEmployee(emp)}
                />
              ))}
            </ScrollView>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setEmpPickerVisible(false)}>Tutup</Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>

      <Button
        mode="contained"
        icon="plus"
        onPress={() => setVisible(true)}
        style={styles.fab}
      >
        Buat Slip Gaji
      </Button>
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
    elevation: 2,
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#f0f0f0',
    paddingBottom: 6,
  },
  detailText: {
    fontSize: 12,
    color: '#555',
  },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 8,
    alignItems: 'center',
  },
  payBtn: {
    marginTop: 12,
    borderRadius: 6,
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
  fab: {
    position: 'absolute',
    margin: 16,
    right: 16,
    bottom: 28,
    backgroundColor: COLORS.accent,
    borderRadius: 30,
    elevation: 4,
  },
  pickerButton: {
    marginVertical: 10,
    borderRadius: 4,
  },
  input: {
    marginBottom: 10,
  },
  infoBox: {
    backgroundColor: '#e8f5e9',
    padding: 10,
    borderRadius: 4,
    marginBottom: 10,
  },
  netBox: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 15,
    borderTopWidth: 1,
    borderTopColor: '#eee',
    paddingTop: 10,
  },
});
