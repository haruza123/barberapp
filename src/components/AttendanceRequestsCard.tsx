import React, { useCallback, useEffect, useState } from 'react';
import { View, Alert, TouchableOpacity } from 'react-native';
import { Text, ActivityIndicator } from 'react-native-paper';
import { useAuth } from '../context/AuthContext';
import { useAppTheme } from '../context/ThemeContext';
import { TYPE, FONTS } from '../constants/typography';
import { Sheet } from './Sheet';
import { FormField } from './FormField';
import {
  attendanceRequestService,
  validateRequest,
  AttendanceRequest,
  AttendanceRequestType,
  REQUEST_TYPE_OPTIONS,
  REQUEST_TYPE_LABELS,
  REQUEST_STATUS_LABELS,
} from '../services/attendanceRequestService';

interface Props {
  /** 'self' menampilkan pengajuan saya; 'team' menampilkan yang menunggu keputusan. */
  mode: 'self' | 'team';
  /** Dipanggil setelah pengajuan disetujui, supaya rekap absensi dimuat ulang. */
  onDecided?: () => void;
}

const pad = (n: number) => String(n).padStart(2, '0');
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const showDate = (ymd: string) =>
  new Date(`${ymd}T00:00:00`).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
const showRange = (r: AttendanceRequest) =>
  r.start_date === r.end_date ? showDate(r.start_date) : `${showDate(r.start_date)} - ${showDate(r.end_date)}`;

/** Kartu pengajuan izin/sakit/cuti. Tidak tampil sebelum migrasinya dijalankan. */
export const AttendanceRequestsCard: React.FC<Props> = ({ mode, onDecided }) => {
  const { user, activeCashier, can } = useAuth();
  const { colors } = useAppTheme();
  const staff = activeCashier ?? user;
  const canDecide = can('correctAttendance');

  const [available, setAvailable] = useState(false);
  const [requests, setRequests] = useState<AttendanceRequest[]>([]);
  const [busy, setBusy] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [type, setType] = useState<AttendanceRequestType>('izin');
  const [startDate, setStartDate] = useState(today());
  const [endDate, setEndDate] = useState(today());
  const [reason, setReason] = useState('');

  const staffId = staff?.id;
  const outletId = staff?.outlet_id;

  const load = useCallback(async () => {
    if (!staffId || !outletId) return;
    try {
      if (!(await attendanceRequestService.isAvailable())) {
        setAvailable(false);
        return;
      }
      setAvailable(true);
      setRequests(mode === 'team'
        ? (canDecide ? await attendanceRequestService.pending(outletId) : [])
        : await attendanceRequestService.mine(staffId));
    } catch {
      setRequests([]);
    }
  }, [staffId, outletId, mode, canDecide]);

  useEffect(() => { load(); }, [load]);

  if (!available || (mode === 'team' && (!canDecide || requests.length === 0))) return null;

  const handleSubmit = async () => {
    const problem = validateRequest(startDate, endDate, reason);
    if (problem) {
      Alert.alert('Periksa isian', problem);
      return;
    }
    setBusy(true);
    try {
      await attendanceRequestService.submit(type, startDate, endDate, reason);
      setFormOpen(false);
      setReason('');
      await load();
      Alert.alert('Terkirim', 'Pengajuan menunggu persetujuan.');
    } catch (err: any) {
      Alert.alert('Pengajuan tidak terkirim', err?.message || 'Coba lagi.');
    } finally {
      setBusy(false);
    }
  };

  const run = async (action: () => Promise<void>, decided?: boolean) => {
    setBusy(true);
    try {
      await action();
      await load();
      if (decided) onDecided?.();
    } catch (err: any) {
      Alert.alert('Gagal', err?.message || 'Coba lagi.');
    } finally {
      setBusy(false);
    }
  };

  const statusColor = (r: AttendanceRequest) =>
    r.status === 'approved' ? colors.successInk : r.status === 'pending' ? colors.warningInk : colors.textLight;

  return (
    <View style={{ borderWidth: 1, borderColor: colors.borderSubtle, backgroundColor: colors.surface, borderRadius: 16, padding: 14, marginBottom: 14 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={[TYPE.body, { color: colors.text, fontFamily: FONTS.sansSemiBold }]}>
          {mode === 'team' ? `Pengajuan menunggu (${requests.length})` : 'Izin, sakit, cuti'}
        </Text>
        {mode === 'self' && (
          <TouchableOpacity onPress={() => { setType('izin'); setStartDate(today()); setEndDate(today()); setReason(''); setFormOpen(true); }}>
            <Text style={[TYPE.labelSemiBold, { color: colors.accent }]}>Ajukan</Text>
          </TouchableOpacity>
        )}
        {busy && <ActivityIndicator size="small" color={colors.accent} />}
      </View>

      {requests.length === 0 ? (
        <Text style={[TYPE.label, { color: colors.textSecondary, marginTop: 6 }]}>Belum ada pengajuan.</Text>
      ) : (
        requests.map((r) => (
          <View key={r.id} style={{ paddingTop: 10, marginTop: 10, borderTopWidth: 1, borderTopColor: colors.divider }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={[TYPE.body, { color: colors.text, flex: 1 }]}>
                {mode === 'team' ? `${r.profile?.name || 'Karyawan'} · ` : ''}{REQUEST_TYPE_LABELS[r.type]} · {showRange(r)}
              </Text>
              {mode === 'self' && (
                <Text style={[TYPE.monoXs, { color: statusColor(r) }]}>{REQUEST_STATUS_LABELS[r.status]}</Text>
              )}
            </View>
            <Text style={[TYPE.label, { color: colors.textSecondary, marginTop: 2 }]}>{r.reason}</Text>
            {!!r.decision_note && (
              <Text style={[TYPE.label, { color: colors.textSecondary, marginTop: 2 }]}>Catatan: {r.decision_note}</Text>
            )}
            {mode === 'team' && (
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                <TouchableOpacity
                  style={{ flex: 1, paddingVertical: 9, borderRadius: 10, borderWidth: 1, borderColor: colors.border, alignItems: 'center' }}
                  onPress={() => run(() => attendanceRequestService.decide(r.id, false), true)}
                  disabled={busy}
                >
                  <Text style={[TYPE.label, { color: colors.text }]}>Tolak</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={{ flex: 1, paddingVertical: 9, borderRadius: 10, backgroundColor: colors.accent, alignItems: 'center' }}
                  onPress={() => run(() => attendanceRequestService.decide(r.id, true), true)}
                  disabled={busy}
                >
                  <Text style={[TYPE.label, { color: '#FFFFFF' }]}>Setujui</Text>
                </TouchableOpacity>
              </View>
            )}
            {mode === 'self' && r.status === 'pending' && (
              <TouchableOpacity onPress={() => run(() => attendanceRequestService.cancel(r.id))} disabled={busy} style={{ marginTop: 6 }}>
                <Text style={[TYPE.label, { color: colors.error }]}>Batalkan pengajuan</Text>
              </TouchableOpacity>
            )}
          </View>
        ))
      )}

      <Sheet
        visible={formOpen}
        onClose={() => setFormOpen(false)}
        title="Ajukan Izin / Sakit / Cuti"
        footer={
          <TouchableOpacity
            style={{ backgroundColor: colors.accent, borderRadius: 14, paddingVertical: 15, alignItems: 'center', opacity: busy ? 0.7 : 1 }}
            onPress={handleSubmit}
            disabled={busy}
          >
            {busy ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Text style={[TYPE.body, { color: '#FFFFFF' }]}>Kirim pengajuan</Text>}
          </TouchableOpacity>
        }
      >
        <Text style={[TYPE.label, { color: colors.textSecondary, marginBottom: 12 }]}>
          Diajukan atas nama {staff?.name || 'akun ini'}.
        </Text>
        <FormField label="JENIS" type="seg" value={type} options={REQUEST_TYPE_OPTIONS} onSelect={(v) => setType(v as AttendanceRequestType)} />
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1 }}>
            <FormField label="MULAI" type="date" value={startDate} onChangeText={(v) => { setStartDate(v); if (endDate < v) setEndDate(v); }} placeholder="TTTT-BB-HH" />
          </View>
          <View style={{ flex: 1 }}>
            <FormField label="SELESAI" type="date" value={endDate} onChangeText={setEndDate} placeholder="TTTT-BB-HH" />
          </View>
        </View>
        <FormField label="ALASAN" value={reason} onChangeText={setReason} placeholder="Contoh: demam, surat dokter menyusul" multiline />
      </Sheet>
    </View>
  );
};
