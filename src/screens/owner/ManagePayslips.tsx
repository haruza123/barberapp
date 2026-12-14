import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { View, Alert, TouchableOpacity } from 'react-native';
import { Text, ActivityIndicator } from 'react-native-paper';
import { supabase } from '../../config/supabase';
import { useAuth } from '../../context/AuthContext';
import { useAppTheme } from '../../context/ThemeContext';
import { TYPE, FONTS } from '../../constants/typography';
import { formatRupiah } from '../../constants/theme';
import { Profile, Payslip } from '../../types';
import { ListScreenShell, ListRow, EmptyState, Sheet, FormField, SkeletonRows } from '../../components';
import {
  payrollService,
  computePayroll,
  maxAdvanceDeduction,
  payslipLines,
  monthRange,
  toYMD,
  isValidPeriod,
  DEFAULT_PAY_SETTINGS,
  CashAdvance,
  PaySettings,
  PayType,
} from '../../services/payrollService';

const PAY_TYPE_OPTIONS = [
  { label: 'Bulanan', value: 'monthly' },
  { label: 'Harian', value: 'daily' },
];

const toNumber = (text: string) => Math.max(0, parseFloat(text) || 0);

const formatPeriod = (start: string, end: string) => {
  const show = (ymd: string) => new Date(`${ymd}T00:00:00`).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
  return `${show(start)} - ${show(end)}`;
};

const getInitials = (name?: string) => {
  if (!name) return '?';
  const parts = name.trim().split(/\s+/);
  return parts.length >= 2 ? (parts[0][0] + parts[1][0]).toUpperCase() : name.substring(0, 2).toUpperCase();
};

export const ManagePayslips: React.FC<{ navigation: any }> = ({ navigation }) => {
  const { user, outlet } = useAuth();
  const { colors } = useAppTheme();

  useEffect(() => {
    if (user && user.role !== 'owner') {
      Alert.alert('Akses Ditolak', 'Halaman Penggajian & Kasbon hanya dapat diakses oleh Owner.');
      navigation.goBack();
    }
  }, [user, navigation]);

  const [employees, setEmployees] = useState<Profile[]>([]);
  const [payslips, setPayslips] = useState<Payslip[]>([]);
  const [advances, setAdvances] = useState<CashAdvance[]>([]);
  /** Penggajian baru (kasbon, prorata, rincian) aktif bila migrasinya sudah dijalankan. */
  const [payrollReady, setPayrollReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState('all');

  // Formulir slip
  const [formOpen, setFormOpen] = useState(false);
  const [selectedEmp, setSelectedEmp] = useState<Profile | null>(null);
  const [periodStart, setPeriodStart] = useState(monthRange(new Date()).start);
  const [periodEnd, setPeriodEnd] = useState(monthRange(new Date()).end);
  const [basicSalary, setBasicSalary] = useState('0');
  const [totalCommission, setTotalCommission] = useState(0);
  const [allowances, setAllowances] = useState('0');
  const [deductions, setDeductions] = useState('0');
  const [settings, setSettings] = useState<PaySettings>({ ...DEFAULT_PAY_SETTINGS });
  const [dailyRate, setDailyRate] = useState('0');
  const [mealAllowance, setMealAllowance] = useState('0');
  const [bpjsPct, setBpjsPct] = useState('0');
  const [pph21Pct, setPph21Pct] = useState('0');
  const [daysPresent, setDaysPresent] = useState('0');
  /** Kosong = potong kasbon sebanyak mungkin. */
  const [advanceInput, setAdvanceInput] = useState('');
  const [calculating, setCalculating] = useState(false);
  const [saving, setSaving] = useState(false);

  // Rincian slip dan kasbon
  const [detailSlip, setDetailSlip] = useState<Payslip | null>(null);
  const [advanceOpen, setAdvanceOpen] = useState(false);
  const [advEmpId, setAdvEmpId] = useState('');
  const [advAmount, setAdvAmount] = useState('');
  const [advDate, setAdvDate] = useState(toYMD(new Date()));
  const [advNotes, setAdvNotes] = useState('');

  const fetchData = useCallback(async () => {
    if (!user?.outlet_id) return;
    setLoading(true);
    try {
      const { data: payData, error: payErr } = await supabase
        .from('payslips')
        .select('*, user:profiles!inner(*)')
        .eq('user.outlet_id', user.outlet_id)
        .order('created_at', { ascending: false });
      if (payErr) throw payErr;
      setPayslips((payData as Payslip[]) || []);

      const { data: empData, error: empErr } = await supabase
        .from('profiles')
        .select('*')
        .eq('outlet_id', user.outlet_id)
        .neq('id', user.id);
      if (empErr) throw empErr;
      setEmployees((empData as Profile[]) || []);

      const ready = await payrollService.isAvailable();
      setPayrollReady(ready);
      setAdvances(ready ? await payrollService.advances(user.outlet_id) : []);
    } catch {
      Alert.alert('Gagal', 'Tidak dapat memuat data slip gaji.');
    } finally {
      setLoading(false);
    }
  }, [user?.outlet_id, user?.id]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const filtered = useMemo(() => {
    if (filter === 'paid') return payslips.filter((p) => p.payment_status === 'paid');
    if (filter === 'pending') return payslips.filter((p) => p.payment_status === 'pending');
    return payslips;
  }, [payslips, filter]);

  const paidCount = useMemo(() => payslips.filter((p) => p.payment_status === 'paid').length, [payslips]);
  const pendingCount = useMemo(() => payslips.filter((p) => p.payment_status === 'pending').length, [payslips]);
  const outstandingTotal = useMemo(() => advances.reduce((sum, a) => sum + a.remaining, 0), [advances]);
  const outstandingOf = useCallback(
    (profileId: string) => advances.filter((a) => a.profile_id === profileId).reduce((sum, a) => sum + a.remaining, 0),
    [advances],
  );

  // ---------- Data karyawan untuk periode terpilih ----------
  const selectedId = selectedEmp?.id;
  useEffect(() => {
    if (!selectedId || !isValidPeriod(periodStart, periodEnd)) return;
    let active = true;
    setCalculating(true);
    Promise.all([
      payrollService.commission(selectedId, periodStart, periodEnd).catch(() => 0),
      payrollReady ? payrollService.daysPresent(selectedId, periodStart, periodEnd).catch(() => 0) : Promise.resolve(0),
    ])
      .then(([commission, days]) => {
        if (!active) return;
        setTotalCommission(commission);
        setDaysPresent(String(days));
      })
      .finally(() => { if (active) setCalculating(false); });
    return () => { active = false; };
  }, [selectedId, periodStart, periodEnd, payrollReady]);

  const handleSelectEmployee = async (emp: Profile) => {
    setSelectedEmp(emp);
    setBasicSalary(String(emp.basic_salary || 0));
    setAdvanceInput('');
    if (!payrollReady) return;
    try {
      const saved = await payrollService.getSettings(emp.id);
      setSettings(saved);
      setDailyRate(String(saved.daily_rate));
      setMealAllowance(String(saved.meal_allowance));
      setBpjsPct(String(saved.bpjs_pct));
      setPph21Pct(String(saved.pph21_pct));
    } catch {
      setSettings({ ...DEFAULT_PAY_SETTINGS });
    }
  };

  const activeSettings: PaySettings = {
    ...settings,
    daily_rate: toNumber(dailyRate),
    meal_allowance: toNumber(mealAllowance),
    bpjs_pct: Math.min(100, toNumber(bpjsPct)),
    pph21_pct: Math.min(100, toNumber(pph21Pct)),
  };

  const result = computePayroll({
    periodStart,
    periodEnd,
    basicSalary: toNumber(basicSalary),
    commission: totalCommission,
    daysPresent: payrollReady ? toNumber(daysPresent) : 0,
    extraAllowance: toNumber(allowances),
    otherDeduction: toNumber(deductions),
    settings: payrollReady ? activeSettings : { ...DEFAULT_PAY_SETTINGS },
  });

  const outstanding = selectedEmp ? outstandingOf(selectedEmp.id) : 0;
  const advanceCap = maxAdvanceDeduction(result.net, outstanding);
  const advanceDeduction = advanceInput.trim() === '' ? advanceCap : Math.min(advanceCap, toNumber(advanceInput));
  const netSalary = result.net - (payrollReady ? advanceDeduction : 0);

  // ---------- Simpan slip ----------
  const handleSavePayslip = async () => {
    if (!selectedEmp || !user?.outlet_id) return;
    if (!isValidPeriod(periodStart, periodEnd)) {
      Alert.alert('Periksa isian', 'Periode slip tidak valid.');
      return;
    }
    setSaving(true);
    try {
      if (payrollReady) {
        await payrollService.saveSettings(user.outlet_id, selectedEmp.id, activeSettings);
        const saved = await payrollService.createPayslip({
          profileId: selectedEmp.id,
          periodStart,
          periodEnd,
          result,
          commission: totalCommission,
          advanceDeduction,
          daysPresent: toNumber(daysPresent),
          settings: activeSettings,
        });
        Alert.alert(
          'Slip dibuat',
          saved.advance_deduction > 0
            ? `Gaji bersih ${formatRupiah(saved.net_salary)} setelah potongan kasbon ${formatRupiah(saved.advance_deduction)}.`
            : `Gaji bersih ${formatRupiah(saved.net_salary)}.`,
        );
      } else {
        // Server lama: tanpa kasbon otomatis dan rincian.
        const { data: overlap, error: dupErr } = await supabase
          .from('payslips')
          .select('id')
          .eq('user_id', selectedEmp.id)
          .lte('period_start', periodEnd)
          .gte('period_end', periodStart);
        if (dupErr) throw dupErr;
        if (overlap && overlap.length > 0) {
          throw new Error('Karyawan ini sudah punya slip gaji pada periode yang bersinggungan.');
        }
        const { error } = await supabase.from('payslips').insert({
          user_id: selectedEmp.id,
          period_start: periodStart,
          period_end: periodEnd,
          basic_salary: result.basePay,
          total_commission: totalCommission,
          allowances: result.allowances,
          deductions: result.deductions,
          net_salary: result.net,
          payment_status: 'pending',
        });
        if (error) throw error;
        Alert.alert('Sukses', 'Slip gaji berhasil dibuat.');
      }
      setFormOpen(false);
      resetForm();
      fetchData();
    } catch (err: any) {
      Alert.alert('Slip tidak tersimpan', err?.message || 'Coba lagi.');
    } finally {
      setSaving(false);
    }
  };

  const handleMarkAsPaid = (id: string) => {
    Alert.alert('Konfirmasi Pembayaran', 'Tandai slip gaji ini sebagai TELAH DIBAYAR?', [
      { text: 'Tidak' },
      {
        text: 'Ya, Tandai Dibayar',
        onPress: async () => {
          try {
            const { error } = await supabase
              .from('payslips')
              .update({ payment_status: 'paid', paid_at: new Date().toISOString() })
              .eq('id', id);
            if (error) throw error;
            setDetailSlip(null);
            fetchData();
          } catch (err: any) {
            Alert.alert('Gagal', err?.message || 'Tidak dapat memperbarui status pembayaran.');
          }
        },
      },
    ]);
  };

  const handleDeleteSlip = (slip: Payslip) => {
    Alert.alert('Hapus slip', 'Slip yang belum dibayar ini akan dihapus dan kasbon yang dipotongnya dikembalikan.', [
      { text: 'Batal', style: 'cancel' },
      {
        text: 'Hapus',
        style: 'destructive',
        onPress: async () => {
          try {
            const { error } = await supabase.from('payslips').delete().eq('id', slip.id);
            if (error) throw error;
            setDetailSlip(null);
            fetchData();
          } catch (err: any) {
            Alert.alert('Gagal', err?.message || 'Slip tidak dapat dihapus.');
          }
        },
      },
    ]);
  };

  const handlePrint = async (slip: Payslip) => {
    try {
      await payrollService.printPayslip(slip, outlet?.name || 'BarberEase');
    } catch (err: any) {
      Alert.alert('Gagal mencetak', err?.message || 'Coba lagi.');
    }
  };

  // ---------- Kasbon ----------
  const handleAddAdvance = async () => {
    const amount = toNumber(advAmount);
    if (!user?.outlet_id || !advEmpId || amount <= 0 || !isValidPeriod(advDate, advDate)) {
      Alert.alert('Periksa isian', 'Pilih karyawan, isi jumlah, dan tanggal kasbon.');
      return;
    }
    setSaving(true);
    try {
      await payrollService.addAdvance(user.outlet_id, advEmpId, amount, advDate, advNotes);
      setAdvAmount('');
      setAdvNotes('');
      setAdvances(await payrollService.advances(user.outlet_id));
    } catch (err: any) {
      Alert.alert('Kasbon tidak tersimpan', err?.message || 'Coba lagi.');
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveAdvance = (advance: CashAdvance) => {
    Alert.alert('Hapus kasbon', `Hapus kasbon ${formatRupiah(advance.amount)}?`, [
      { text: 'Batal', style: 'cancel' },
      {
        text: 'Hapus',
        style: 'destructive',
        onPress: async () => {
          try {
            await payrollService.removeAdvance(advance.id);
            if (user?.outlet_id) setAdvances(await payrollService.advances(user.outlet_id));
          } catch (err: any) {
            Alert.alert('Gagal', err?.message || 'Kasbon tidak dapat dihapus.');
          }
        },
      },
    ]);
  };

  const resetForm = () => {
    const range = monthRange(new Date());
    setSelectedEmp(null);
    setBasicSalary('0');
    setTotalCommission(0);
    setAllowances('0');
    setDeductions('0');
    setSettings({ ...DEFAULT_PAY_SETTINGS });
    setDailyRate('0');
    setMealAllowance('0');
    setBpjsPct('0');
    setPph21Pct('0');
    setDaysPresent('0');
    setAdvanceInput('');
    setPeriodStart(range.start);
    setPeriodEnd(range.end);
  };

  const openForm = () => {
    resetForm();
    setFormOpen(true);
  };

  const nameOf = (profileId: string) => employees.find((e) => e.id === profileId)?.name || 'Karyawan';

  const summaryRow = (label: string, value: string, strong?: boolean) => (
    <View key={label} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 5 }}>
      <Text style={[TYPE.body, { color: strong ? colors.text : colors.textSecondary, flex: 1 }]}>{label}</Text>
      <Text style={[strong ? TYPE.monoTitle : TYPE.monoBody, { color: strong ? colors.accent : colors.text }]}>{value}</Text>
    </View>
  );

  const detailLines = detailSlip ? payslipLines(detailSlip) : null;

  return (
    <ListScreenShell
      title="Slip Gaji"
      subtitle={`${payslips.length} slip`}
      stats={[
        { label: 'Total dibayar', value: String(paidCount) },
        { label: 'Menunggu', value: String(pendingCount) },
      ]}
      chips={[
        { label: 'Semua', value: 'all' },
        { label: 'Dibayar', value: 'paid' },
        { label: 'Pending', value: 'pending' },
      ]}
      activeChip={filter}
      onChipPress={setFilter}
      onAdd={openForm}
      onRefresh={fetchData}
      refreshing={loading}
    >
      {payrollReady && (
        <TouchableOpacity
          style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderWidth: 1, borderColor: colors.borderSubtle, backgroundColor: colors.surface, borderRadius: 14, paddingVertical: 14, paddingHorizontal: 16, marginBottom: 12 }}
          onPress={() => { setAdvEmpId(''); setAdvAmount(''); setAdvNotes(''); setAdvDate(toYMD(new Date())); setAdvanceOpen(true); }}
          activeOpacity={0.75}
        >
          <View>
            <Text style={[TYPE.body, { color: colors.text, fontFamily: FONTS.sansSemiBold }]}>Kasbon karyawan</Text>
            <Text style={[TYPE.label, { color: colors.textSecondary, marginTop: 2 }]}>
              {outstandingTotal > 0 ? 'Dipotong otomatis saat slip dibuat' : 'Belum ada kasbon yang berjalan'}
            </Text>
          </View>
          <Text style={[TYPE.monoBody, { color: outstandingTotal > 0 ? colors.warningInk : colors.textLight }]}>
            {formatRupiah(outstandingTotal)}
          </Text>
        </TouchableOpacity>
      )}

      {loading ? (
        <SkeletonRows rows={4} />
      ) : filtered.length === 0 ? (
        <EmptyState icon="file-document-outline" message="Belum ada slip gaji. Klik + untuk membuat baru." />
      ) : (
        filtered.map((item) => (
          <ListRow
            key={item.id}
            initials={getInitials(item.user?.name)}
            title={item.user?.name || 'Karyawan'}
            meta={`${formatPeriod(item.period_start, item.period_end)}${Number(item.deductions) > 0 ? `  ·  Potongan ${formatRupiah(Number(item.deductions))}` : ''}`}
            rightValue={formatRupiah(item.net_salary)}
            onPress={() => setDetailSlip(item)}
            badge={
              item.payment_status === 'paid'
                ? { label: 'Dibayar', color: colors.successInk, bg: colors.successLight }
                : { label: 'Pending', color: colors.warningInk, bg: colors.warningLight }
            }
            actionButton={
              item.payment_status === 'pending'
                ? { label: 'Tandai Dibayar', onPress: () => handleMarkAsPaid(item.id) }
                : undefined
            }
          />
        ))
      )}

      {/* ---- Buat slip ---- */}
      <Sheet
        visible={formOpen}
        onClose={() => setFormOpen(false)}
        title="Buat Slip Gaji Baru"
        footer={
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <TouchableOpacity
              style={{ flex: 1, borderWidth: 1, borderColor: colors.border, borderRadius: 14, paddingVertical: 15, alignItems: 'center' }}
              onPress={() => setFormOpen(false)}
            >
              <Text style={[TYPE.body, { color: colors.text }]}>Batal</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={{ flex: 1.6, backgroundColor: colors.accent, borderRadius: 14, paddingVertical: 15, alignItems: 'center', opacity: saving || !selectedEmp || calculating ? 0.6 : 1 }}
              onPress={handleSavePayslip}
              disabled={saving || !selectedEmp || calculating}
            >
              {saving ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Text style={[TYPE.body, { color: '#FFFFFF' }]}>Simpan</Text>}
            </TouchableOpacity>
          </View>
        }
      >
        <Text style={[TYPE.overline, { color: colors.textSecondary, marginBottom: 8, fontSize: 12 }]}>PILIH KARYAWAN</Text>
        {!selectedEmp ? (
          <View style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 13, marginBottom: 16, overflow: 'hidden' }}>
            {employees.length === 0 ? (
              <Text style={[TYPE.bodyMuted, { color: colors.textLight, padding: 16, textAlign: 'center' }]}>Tidak ada karyawan</Text>
            ) : (
              employees.map((emp) => (
                <TouchableOpacity
                  key={emp.id}
                  style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 12, paddingHorizontal: 14, borderBottomWidth: 1, borderBottomColor: colors.divider }}
                  onPress={() => handleSelectEmployee(emp)}
                  activeOpacity={0.7}
                >
                  <View style={{ width: 36, height: 36, borderRadius: 11, backgroundColor: colors.text, alignItems: 'center', justifyContent: 'center', marginRight: 12 }}>
                    <Text style={{ color: colors.surface, fontFamily: FONTS.sansBold, fontSize: 13 }}>{getInitials(emp.name)}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[TYPE.body, { color: colors.text }]}>{emp.name}</Text>
                    <Text style={[TYPE.label, { color: colors.textLight }]}>{emp.role === 'cashier' ? 'Kasir' : 'Stylist'}</Text>
                  </View>
                  {outstandingOf(emp.id) > 0 && (
                    <Text style={[TYPE.monoXs, { color: colors.warningInk }]}>Kasbon {formatRupiah(outstandingOf(emp.id))}</Text>
                  )}
                </TouchableOpacity>
              ))
            )}
          </View>
        ) : (
          <TouchableOpacity
            style={{ flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: colors.accent, borderRadius: 13, padding: 12, marginBottom: 16 }}
            onPress={() => setSelectedEmp(null)}
            activeOpacity={0.7}
          >
            <View style={{ width: 36, height: 36, borderRadius: 11, backgroundColor: colors.text, alignItems: 'center', justifyContent: 'center', marginRight: 12 }}>
              <Text style={{ color: colors.surface, fontFamily: FONTS.sansBold, fontSize: 13 }}>{getInitials(selectedEmp.name)}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[TYPE.body, { color: colors.text }]}>{selectedEmp.name}</Text>
              <Text style={[TYPE.label, { color: colors.textLight }]}>Tap untuk ganti karyawan</Text>
            </View>
          </TouchableOpacity>
        )}

        <View style={{ flexDirection: 'row', gap: 10, marginBottom: 4 }}>
          <View style={{ flex: 1 }}>
            <FormField label="MULAI PERIODE" type="date" value={periodStart} onChangeText={setPeriodStart} placeholder="TTTT-BB-HH" />
          </View>
          <View style={{ flex: 1 }}>
            <FormField label="AKHIR PERIODE" type="date" value={periodEnd} onChangeText={setPeriodEnd} placeholder="TTTT-BB-HH" />
          </View>
        </View>

        {calculating ? (
          <ActivityIndicator size="small" style={{ marginVertical: 20 }} color={colors.accent} />
        ) : selectedEmp ? (
          <>
            {payrollReady && (
              <FormField
                label="TIPE GAJI"
                type="seg"
                value={settings.pay_type}
                options={PAY_TYPE_OPTIONS}
                onSelect={(v) => setSettings((prev) => ({ ...prev, pay_type: v as PayType }))}
              />
            )}

            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1 }}>
                {payrollReady && settings.pay_type === 'daily' ? (
                  <FormField label="TARIF PER HARI (RP)" type="num" value={dailyRate} onChangeText={setDailyRate} placeholder="0" />
                ) : (
                  <FormField label="GAJI POKOK (RP)" type="num" value={basicSalary} onChangeText={setBasicSalary} placeholder="0" />
                )}
              </View>
              {payrollReady && (
                <View style={{ flex: 1 }}>
                  <FormField label="HARI HADIR" type="num" value={daysPresent} onChangeText={setDaysPresent} placeholder="0" />
                </View>
              )}
            </View>

            <View style={{ flexDirection: 'row', gap: 10 }}>
              {payrollReady && (
                <View style={{ flex: 1 }}>
                  <FormField label="UANG MAKAN / HARI (RP)" type="num" value={mealAllowance} onChangeText={setMealAllowance} placeholder="0" />
                </View>
              )}
              <View style={{ flex: 1 }}>
                <FormField label="TUNJANGAN LAIN (RP)" type="num" value={allowances} onChangeText={setAllowances} placeholder="0" />
              </View>
            </View>

            {payrollReady && (
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <FormField label="BPJS (% GAJI)" type="num" value={bpjsPct} onChangeText={setBpjsPct} placeholder="0" />
                </View>
                <View style={{ flex: 1 }}>
                  <FormField label="PPH 21 (% BRUTO)" type="num" value={pph21Pct} onChangeText={setPph21Pct} placeholder="0" />
                </View>
              </View>
            )}

            <FormField label="POTONGAN LAIN (RP)" type="num" value={deductions} onChangeText={setDeductions} placeholder="0" />

            {payrollReady && outstanding > 0 && (
              <>
                <FormField
                  label="KASBON DIPOTONG (RP)"
                  type="num"
                  value={advanceInput}
                  onChangeText={setAdvanceInput}
                  placeholder={String(advanceCap)}
                />
                <Text style={[TYPE.label, { color: colors.textSecondary, marginTop: -8, marginBottom: 14 }]}>
                  Sisa kasbon {formatRupiah(outstanding)}. Kosongkan untuk memotong sebanyak mungkin, isi 0 bila tidak dipotong.
                </Text>
              </>
            )}

            <View style={{ borderTopWidth: 1, borderTopColor: colors.divider, paddingTop: 10 }}>
              {result.earnings.map((line) => summaryRow(line.label, formatRupiah(line.amount)))}
              {result.cuts.map((line) => summaryRow(line.label, `-${formatRupiah(line.amount)}`))}
              {payrollReady && advanceDeduction > 0 && summaryRow('Potongan kasbon', `-${formatRupiah(advanceDeduction)}`)}
              {summaryRow('Gaji bersih', formatRupiah(netSalary), true)}
            </View>
          </>
        ) : null}
      </Sheet>

      {/* ---- Rincian slip ---- */}
      <Sheet
        visible={!!detailSlip}
        onClose={() => setDetailSlip(null)}
        title={detailSlip ? `Slip: ${detailSlip.user?.name || 'Karyawan'}` : 'Slip'}
        footer={detailSlip ? (
          <View style={{ flexDirection: 'row', gap: 10 }}>
            {detailSlip.payment_status === 'pending' && (
              <TouchableOpacity
                style={{ flex: 1, borderWidth: 1, borderColor: colors.error, borderRadius: 14, paddingVertical: 15, alignItems: 'center' }}
                onPress={() => handleDeleteSlip(detailSlip)}
              >
                <Text style={[TYPE.body, { color: colors.error }]}>Hapus</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              style={{ flex: 1.6, backgroundColor: colors.accent, borderRadius: 14, paddingVertical: 15, alignItems: 'center' }}
              onPress={() => handlePrint(detailSlip)}
            >
              <Text style={[TYPE.body, { color: '#FFFFFF' }]}>Cetak / PDF</Text>
            </TouchableOpacity>
          </View>
        ) : undefined}
      >
        {detailSlip && detailLines && (
          <>
            <Text style={[TYPE.label, { color: colors.textSecondary, marginBottom: 12 }]}>
              {formatPeriod(detailSlip.period_start, detailSlip.period_end)} · {detailSlip.payment_status === 'paid' ? 'Dibayar' : 'Belum dibayar'}
            </Text>
            <Text style={[TYPE.overline, { color: colors.textSecondary, marginBottom: 4 }]}>PENDAPATAN</Text>
            {detailLines.earnings.map((line) => summaryRow(line.label, formatRupiah(line.amount)))}
            {detailLines.cuts.length > 0 && (
              <>
                <Text style={[TYPE.overline, { color: colors.textSecondary, marginTop: 12, marginBottom: 4 }]}>POTONGAN</Text>
                {detailLines.cuts.map((line) => summaryRow(line.label, `-${formatRupiah(line.amount)}`))}
              </>
            )}
            <View style={{ borderTopWidth: 1, borderTopColor: colors.divider, marginTop: 10, paddingTop: 8 }}>
              {summaryRow('Gaji bersih', formatRupiah(Number(detailSlip.net_salary)), true)}
            </View>
          </>
        )}
      </Sheet>

      {/* ---- Kasbon ---- */}
      <Sheet visible={advanceOpen} onClose={() => setAdvanceOpen(false)} title="Kasbon Karyawan">
        <FormField
          label="KARYAWAN"
          type="chips"
          value={advEmpId}
          options={employees.map((emp) => ({ label: emp.name, value: emp.id }))}
          onSelect={setAdvEmpId}
        />
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1 }}>
            <FormField label="JUMLAH (RP)" type="num" value={advAmount} onChangeText={setAdvAmount} placeholder="0" />
          </View>
          <View style={{ flex: 1 }}>
            <FormField label="TANGGAL" type="date" value={advDate} onChangeText={setAdvDate} placeholder="TTTT-BB-HH" />
          </View>
        </View>
        <FormField label="CATATAN" value={advNotes} onChangeText={setAdvNotes} placeholder="Opsional" />
        <TouchableOpacity
          style={{ backgroundColor: colors.accent, borderRadius: 14, paddingVertical: 14, alignItems: 'center', marginBottom: 20, opacity: saving || !advEmpId || toNumber(advAmount) <= 0 ? 0.6 : 1 }}
          onPress={handleAddAdvance}
          disabled={saving || !advEmpId || toNumber(advAmount) <= 0}
        >
          {saving ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Text style={[TYPE.body, { color: '#FFFFFF' }]}>Catat kasbon</Text>}
        </TouchableOpacity>

        <Text style={[TYPE.overline, { color: colors.textSecondary, marginBottom: 6 }]}>RIWAYAT KASBON</Text>
        {advances.length === 0 ? (
          <Text style={[TYPE.label, { color: colors.textSecondary }]}>Belum ada kasbon.</Text>
        ) : (
          advances.map((advance) => (
            <View key={advance.id} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.divider }}>
              <View style={{ flex: 1 }}>
                <Text style={[TYPE.body, { color: colors.text, fontFamily: FONTS.sansSemiBold }]}>{nameOf(advance.profile_id)}</Text>
                <Text style={[TYPE.label, { color: colors.textSecondary, marginTop: 2 }]}>
                  {formatPeriod(advance.advance_date, advance.advance_date).split(' - ')[0]}{advance.notes ? ` · ${advance.notes}` : ''}
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={[TYPE.monoBody, { color: colors.text }]}>{formatRupiah(advance.amount)}</Text>
                <Text style={[TYPE.monoXs, { color: advance.remaining > 0 ? colors.warningInk : colors.successInk, marginTop: 2 }]}>
                  {advance.remaining > 0 ? `Sisa ${formatRupiah(advance.remaining)}` : 'Lunas'}
                </Text>
              </View>
              {advance.remaining === advance.amount && (
                <TouchableOpacity onPress={() => handleRemoveAdvance(advance)} style={{ marginLeft: 12 }} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                  <Text style={[TYPE.label, { color: colors.error }]}>Hapus</Text>
                </TouchableOpacity>
              )}
            </View>
          ))
        )}
      </Sheet>
    </ListScreenShell>
  );
};
