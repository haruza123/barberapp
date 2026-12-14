import React, { useEffect, useState, useCallback } from 'react';
import { View, StyleSheet, TouchableOpacity, Linking } from 'react-native';
import { Text, ActivityIndicator } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAuth } from '../context/AuthContext';
import { useAppTheme } from '../context/ThemeContext';
import { formatRupiah, formatPhoneIntl } from '../constants/theme';
import { TYPE, FONTS } from '../constants/typography';
import { shiftService, diffLabel, ShiftReport, ShiftListRow } from '../services/shiftService';
import { Sheet } from './Sheet';
import { FormField } from './FormField';

interface ClosingShiftModalProps {
  visible: boolean;
  onClose: () => void;
  /** Dipanggil setelah shift ditutup atau setoran ditandai, supaya layar induk memuat ulang. */
  onChanged?: () => void;
}

type View_ = 'close' | 'slip' | 'history';

const toNumber = (s: string) => parseFloat(s.replace(/\D/g, '')) || 0;

const fmtShort = (iso: string | null) => {
  if (!iso) return '-';
  const d = new Date(iso);
  return `${d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' })} ${d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}`;
};

export const ClosingShiftModal: React.FC<ClosingShiftModalProps> = ({ visible, onClose, onChanged }) => {
  const { user, outlet } = useAuth();
  const { colors } = useAppTheme();
  const outletName = outlet?.name || 'BarberEase';

  const [view, setView] = useState<View_>('close');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<ShiftReport | null>(null);
  const [slip, setSlip] = useState<ShiftReport | null>(null);
  const [history, setHistory] = useState<ShiftListRow[]>([]);
  const [countedCash, setCountedCash] = useState('');
  const [deposit, setDeposit] = useState('');
  const [notes, setNotes] = useState('');

  const loadOpen = useCallback(async () => {
    setLoading(true);
    setError('');
    const res = await shiftService.current();
    if (res.ok) setOpen(res.data);
    else setError(res.message);
    setLoading(false);
  }, []);

  useEffect(() => {
    if (!visible) return;
    setView('close');
    setSlip(null);
    setCountedCash('');
    setDeposit('');
    setNotes('');
    loadOpen();
  }, [visible, loadOpen]);

  const openHistory = async () => {
    if (!user?.outlet_id) return;
    setView('history');
    setLoading(true);
    setError('');
    const res = await shiftService.history(user.outlet_id);
    if (res.ok) setHistory(res.data);
    else setError(res.message);
    setLoading(false);
  };

  const openSlip = async (shiftId: string) => {
    setLoading(true);
    setError('');
    const res = await shiftService.report(shiftId);
    if (res.ok && res.data) {
      setSlip(res.data);
      setView('slip');
    } else {
      setError(res.ok ? 'Laporan shift tidak ditemukan.' : res.message);
    }
    setLoading(false);
  };

  const counted = toNumber(countedCash);
  const depositAmt = toNumber(deposit);
  const expected = open?.expected_cash ?? 0;
  const diff = counted - expected;

  const handleClose = async () => {
    if (!open) return;
    if (countedCash.trim() === '') {
      setError('Isi dulu jumlah uang tunai yang dihitung di laci.');
      return;
    }
    if (depositAmt > counted) {
      setError('Setoran tidak boleh melebihi uang yang dihitung.');
      return;
    }
    setSaving(true);
    setError('');
    const res = await shiftService.close(counted, notes.trim(), depositAmt);
    setSaving(false);
    if (!res.ok) {
      setError(res.message);
      return;
    }
    setSlip(res.data);
    setOpen(null);
    setView('slip');
    onChanged?.();
  };

  const handlePrint = async () => {
    if (!slip) return;
    setSaving(true);
    const res = await shiftService.print(slip, outletName);
    setSaving(false);
    if (!res.ok) setError(res.message);
  };

  const handleWhatsApp = () => {
    if (!slip) return;
    const msg = shiftService.slipText(slip, outletName);
    const phone = formatPhoneIntl(outlet?.phone || '');
    Linking.openURL(phone ? `https://wa.me/${phone}?text=${encodeURIComponent(msg)}` : `https://wa.me/?text=${encodeURIComponent(msg)}`);
  };

  const handleReceive = async () => {
    const dep = slip?.deposits?.[0];
    if (!slip || !dep) return;
    setSaving(true);
    setError('');
    const res = await shiftService.receiveDeposit(dep.id);
    if (res.ok) {
      const again = await shiftService.report(slip.shift_id);
      if (again.ok && again.data) setSlip(again.data);
      onChanged?.();
    } else {
      setError(res.message);
    }
    setSaving(false);
  };

  const Row = ({ label, value, strong, tone }: { label: string; value: string; strong?: boolean; tone?: string }) => (
    <View style={st.row}>
      <Text style={[strong ? TYPE.body : TYPE.label, { color: strong ? colors.text : colors.textSecondary, fontFamily: strong ? FONTS.sansSemiBold : undefined, flex: 1 }]}>{label}</Text>
      <Text style={[strong ? TYPE.monoBody : TYPE.monoSm, { color: tone || (strong ? colors.text : colors.numberInk) }]}>{value}</Text>
    </View>
  );

  const Divider = () => <View style={[st.divider, { borderTopColor: colors.divider }]} />;

  const diffTone = (d: number) => (d === 0 ? colors.successInk : d > 0 ? colors.accent : colors.error);

  const SummaryCard = ({ r }: { r: ShiftReport }) => (
    <View style={[st.card, { backgroundColor: colors.fill, borderColor: colors.borderSubtle }]}>
      <Row label="Dibuka" value={`${fmtShort(r.opened_at)} · ${r.opened_by_name || '-'}`} />
      {r.closed_at ? <Row label="Ditutup" value={`${fmtShort(r.closed_at)} · ${r.closed_by_name || '-'}`} /> : null}
      <Row label="Transaksi" value={`${r.tx_count} sukses · ${r.void_count} void`} />
      <Divider />
      <Row label="Tunai" value={formatRupiah(r.sales.cash)} />
      <Row label="QRIS" value={formatRupiah(r.sales.qris)} />
      <Row label="Transfer" value={formatRupiah(r.sales.transfer)} />
      <Row label="Kartu" value={formatRupiah(r.sales.card)} />
      <Row label="Total penjualan" value={formatRupiah(r.sales.total)} strong tone={colors.accent} />
      <Divider />
      <Row label="Modal awal" value={formatRupiah(r.opening_cash)} />
      <Row label="Tunai masuk" value={`+ ${formatRupiah(r.cash_in)}`} />
      <Row label="Pengeluaran dari laci" value={`- ${formatRupiah(r.drawer_expenses)}`} tone={colors.error} />
      <Row label="Kas seharusnya" value={formatRupiah(r.expected_cash)} strong />
      {r.counted_cash !== undefined && r.difference !== undefined ? (
        <>
          <Row label="Kas dihitung" value={formatRupiah(r.counted_cash)} strong />
          <Row label="Selisih" value={diffLabel(r.difference)} strong tone={diffTone(r.difference)} />
        </>
      ) : null}
    </View>
  );

  const title = view === 'history' ? 'Riwayat Shift Kasir' : view === 'slip' ? 'Struk Tutup Kasir' : 'Tutup Kasir';
  const dep = slip?.deposits?.[0];

  const footer =
    view === 'close' && open ? (
      <TouchableOpacity
        style={[st.btnPrimary, { backgroundColor: colors.accent, opacity: saving || loading ? 0.6 : 1 }]}
        onPress={handleClose}
        disabled={saving || loading}
      >
        {saving ? <ActivityIndicator size="small" color="#FFFFFF" /> : (
          <Text style={[TYPE.body, { color: '#FFFFFF', fontFamily: FONTS.sansSemiBold }]}>Tutup Kasir</Text>
        )}
      </TouchableOpacity>
    ) : view === 'slip' && slip ? (
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <TouchableOpacity style={[st.btnOutline, { borderColor: colors.border }]} onPress={handlePrint} disabled={saving}>
          <MaterialCommunityIcons name="printer-outline" size={18} color={colors.text} style={{ marginRight: 6 }} />
          <Text style={[TYPE.body, { color: colors.text }]}>Cetak</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[st.btnPrimary, { backgroundColor: '#25D366', flex: 1.4 }]} onPress={handleWhatsApp} disabled={saving}>
          <MaterialCommunityIcons name="whatsapp" size={18} color="#FFFFFF" style={{ marginRight: 6 }} />
          <Text style={[TYPE.body, { color: '#FFFFFF', fontFamily: FONTS.sansSemiBold }]}>Kirim WA</Text>
        </TouchableOpacity>
      </View>
    ) : undefined;

  return (
    <Sheet visible={visible} onClose={onClose} title={title} footer={footer}>
      <View style={{ width: '100%' }}>
        {error ? (
          <View style={[st.notice, { backgroundColor: colors.errorLight }]}>
            <Text style={[TYPE.label, { color: colors.error }]}>{error}</Text>
          </View>
        ) : null}

        {loading ? (
          <View style={{ paddingVertical: 30, alignItems: 'center' }}>
            <ActivityIndicator size="small" color={colors.accent} />
          </View>
        ) : view === 'close' ? (
          open ? (
            <>
              <SummaryCard r={open} />
              <FormField
                label="UANG TUNAI DIHITUNG DI LACI"
                type="money"
                value={countedCash}
                onChangeText={setCountedCash}
                placeholder="Hitung uang di laci, lalu isi di sini"
              />
              {countedCash.trim() !== '' ? (
                <View style={[st.card, { backgroundColor: diff === 0 ? colors.successLight : diff > 0 ? colors.accentLight : colors.errorLight, borderColor: 'transparent' }]}>
                  <Row label="Selisih kas" value={diffLabel(diff)} strong tone={diffTone(diff)} />
                </View>
              ) : null}
              <FormField
                label="SETORAN KE OWNER (OPSIONAL)"
                type="money"
                value={deposit}
                onChangeText={setDeposit}
                placeholder="0"
              />
              <FormField
                label="CATATAN (OPSIONAL)"
                value={notes}
                onChangeText={setNotes}
                placeholder="Catatan serah terima shift"
              />
            </>
          ) : (
            <View style={[st.card, { backgroundColor: colors.fill, borderColor: colors.borderSubtle }]}>
              <Text style={[TYPE.body, { color: colors.text, fontFamily: FONTS.sansSemiBold }]}>Kasir belum dibuka</Text>
              <Text style={[TYPE.bodyMuted, { color: colors.textSecondary, marginTop: 4 }]}>
                Tidak ada shift yang sedang berjalan. Buka kasir dulu dari dasbor, atau lihat struk shift sebelumnya di riwayat.
              </Text>
            </View>
          )
        ) : view === 'slip' && slip ? (
          <>
            <SummaryCard r={slip} />
            {slip.per_barber.length > 0 ? (
              <View style={[st.card, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
                <Text style={[TYPE.labelSemiBold, { color: colors.text, marginBottom: 4 }]}>Per barber</Text>
                {slip.per_barber.map((b) => (
                  <Row key={b.employee_id || 'none'} label={`${b.name} · ${b.tx_count} trx`} value={formatRupiah(b.amount)} />
                ))}
              </View>
            ) : null}
            {dep ? (
              <View style={[st.card, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
                <Row label="Setoran ke owner" value={formatRupiah(dep.amount)} strong />
                <Row
                  label="Status"
                  value={dep.status === 'received' ? 'Sudah diterima' : 'Menunggu diterima'}
                  tone={dep.status === 'received' ? colors.successInk : colors.accent}
                />
                {dep.status === 'pending' && user?.role === 'owner' ? (
                  <TouchableOpacity
                    style={[st.btnOutline, { borderColor: colors.accent, marginTop: 10, flex: 0 }]}
                    onPress={handleReceive}
                    disabled={saving}
                  >
                    <Text style={[TYPE.body, { color: colors.accent, fontFamily: FONTS.sansSemiBold }]}>Tandai setoran diterima</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            ) : null}
            {slip.closing_note ? (
              <Text style={[TYPE.bodyMuted, { color: colors.textSecondary, marginBottom: 12 }]}>Catatan: {slip.closing_note}</Text>
            ) : null}
          </>
        ) : view === 'history' ? (
          history.length === 0 ? (
            <Text style={[TYPE.bodyMuted, { color: colors.textSecondary, paddingVertical: 20 }]}>Belum ada shift yang tercatat.</Text>
          ) : (
            history.map((h) => (
              <TouchableOpacity
                key={h.id}
                style={[st.historyRow, { borderColor: colors.borderSubtle, backgroundColor: colors.surface }]}
                onPress={() => openSlip(h.id)}
              >
                <View style={{ flex: 1 }}>
                  <Text style={[TYPE.body, { color: colors.text, fontFamily: FONTS.sansSemiBold }]}>
                    {fmtShort(h.opened_at)} – {h.status === 'open' ? 'masih buka' : fmtShort(h.closed_at)}
                  </Text>
                  <Text style={[TYPE.label, { color: colors.textSecondary, marginTop: 2 }]}>
                    Modal {formatRupiah(Number(h.opening_cash))}
                    {h.counted_cash !== null ? ` · Dihitung ${formatRupiah(Number(h.counted_cash))}` : ''}
                  </Text>
                </View>
                {h.difference !== null ? (
                  <Text style={[TYPE.monoSm, { color: diffTone(Number(h.difference)) }]}>{diffLabel(Number(h.difference))}</Text>
                ) : null}
                <MaterialCommunityIcons name="chevron-right" size={20} color={colors.textLight} />
              </TouchableOpacity>
            ))
          )
        ) : null}

        {!loading ? (
          <TouchableOpacity
            style={{ paddingVertical: 10, alignSelf: 'flex-start' }}
            onPress={() => (view === 'close' ? openHistory() : view === 'slip' ? openHistory() : (setView('close'), loadOpen()))}
          >
            <Text style={[TYPE.label, { color: colors.accent, fontFamily: FONTS.sansSemiBold }]}>
              {view === 'history' ? '‹ Kembali ke tutup kasir' : 'Lihat riwayat shift ›'}
            </Text>
          </TouchableOpacity>
        ) : null}
      </View>
    </Sheet>
  );
};

const st = StyleSheet.create({
  card: { borderRadius: 14, borderWidth: 1, padding: 14, marginBottom: 14, gap: 6 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  divider: { borderTopWidth: 1, marginVertical: 6 },
  notice: { borderRadius: 12, padding: 12, marginBottom: 12 },
  historyRow: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 14, padding: 12, marginBottom: 8 },
  btnOutline: { flex: 1, borderWidth: 1, borderRadius: 14, paddingVertical: 15, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  btnPrimary: { flex: 1, borderRadius: 14, paddingVertical: 15, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
});
