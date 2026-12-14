import React, { useEffect, useState } from 'react';
import { View, Alert, TouchableOpacity } from 'react-native';
import { Text, ActivityIndicator } from 'react-native-paper';
import { useAppTheme } from '../context/ThemeContext';
import { formatRupiah } from '../constants/theme';
import { TYPE, FONTS } from '../constants/typography';
import { Sheet } from './Sheet';
import { FormField } from './FormField';
import {
  employeeHrService,
  emptyHr,
  validateHr,
  EmployeeHr,
  EmployeeEvent,
  EmploymentType,
  EMPLOYMENT_TYPE_OPTIONS,
  WORK_DAYS,
} from '../services/employeeHrService';

interface EmployeeHrSheetProps {
  visible: boolean;
  onClose: () => void;
  outletId: string;
  employee: { id: string; name: string } | null;
}

const formatDate = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });

/** Nilai gaji di riwayat disimpan sebagai angka polos; tampilkan sebagai rupiah. */
const showEventValue = (value: string | null) => {
  if (!value) return '-';
  return /^\d+(\.\d+)?$/.test(value) ? formatRupiah(parseFloat(value)) : value;
};

export const EmployeeHrSheet: React.FC<EmployeeHrSheetProps> = ({ visible, onClose, outletId, employee }) => {
  const { colors } = useAppTheme();
  const [hr, setHr] = useState<EmployeeHr>(emptyHr());
  const [events, setEvents] = useState<EmployeeEvent[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState('');

  const employeeId = employee?.id;

  useEffect(() => {
    if (!visible || !employeeId) return;
    let active = true;
    setHr(emptyHr());
    setEvents([]);
    setNote('');
    setLoadError('');
    setLoading(true);
    Promise.all([employeeHrService.get(employeeId), employeeHrService.events(employeeId)])
      .then(([profile, history]) => {
        if (!active) return;
        setHr(profile);
        setEvents(history);
      })
      .catch((err: any) => { if (active) setLoadError(err?.message || 'Data kepegawaian tidak dapat dimuat.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [visible, employeeId]);

  if (!employee) return null;

  const set = (key: keyof EmployeeHr) => (value: string) => setHr((prev) => ({ ...prev, [key]: value }));

  const handleSave = async () => {
    const problem = validateHr(hr);
    if (problem) {
      Alert.alert('Periksa isian', problem);
      return;
    }
    setSaving(true);
    try {
      await employeeHrService.save(outletId, employee.id, hr);
      setEvents(await employeeHrService.events(employee.id));
      Alert.alert('Tersimpan', `Data kepegawaian ${employee.name} diperbarui.`);
    } catch (err: any) {
      Alert.alert('Tidak tersimpan', err?.message || 'Coba lagi.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddNote = async () => {
    if (!note.trim()) return;
    setSaving(true);
    try {
      await employeeHrService.addNote(outletId, employee.id, note);
      setNote('');
      setEvents(await employeeHrService.events(employee.id));
    } catch (err: any) {
      Alert.alert('Catatan tidak tersimpan', err?.message || 'Coba lagi.');
    } finally {
      setSaving(false);
    }
  };

  const heading = (label: string) => (
    <Text style={[TYPE.overline, { color: colors.textSecondary, marginTop: 8, marginBottom: 10 }]}>{label}</Text>
  );

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={`Kepegawaian: ${employee.name}`}
      footer={loading || loadError ? undefined : (
        <TouchableOpacity
          style={{ backgroundColor: colors.accent, borderRadius: 14, paddingVertical: 15, alignItems: 'center', opacity: saving ? 0.7 : 1 }}
          onPress={handleSave}
          disabled={saving}
        >
          {saving ? <ActivityIndicator size="small" color="#FFFFFF" /> : (
            <Text style={[TYPE.body, { color: '#FFFFFF' }]}>Simpan data kepegawaian</Text>
          )}
        </TouchableOpacity>
      )}
    >
      {loading ? (
        <ActivityIndicator size="small" color={colors.accent} style={{ marginVertical: 24 }} />
      ) : loadError ? (
        <Text style={[TYPE.label, { color: colors.error }]}>{loadError}</Text>
      ) : (
        <>
          {heading('IDENTITAS')}
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <FormField label="NAMA PANGGILAN" value={hr.nickname} onChangeText={set('nickname')} placeholder="Opsional" />
            </View>
            <View style={{ flex: 1 }}>
              <FormField label="KODE KARYAWAN" value={hr.employee_code} onChangeText={set('employee_code')} placeholder="BRB-001" />
            </View>
          </View>
          <FormField label="NIK" type="num" value={hr.national_id} onChangeText={set('national_id')} placeholder="16 angka" />
          <FormField label="ALAMAT" value={hr.address} onChangeText={set('address')} placeholder="Opsional" multiline />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <FormField label="KONTAK DARURAT" value={hr.emergency_name} onChangeText={set('emergency_name')} placeholder="Nama" />
            </View>
            <View style={{ flex: 1 }}>
              <FormField label="TELEPON DARURAT" value={hr.emergency_phone} onChangeText={set('emergency_phone')} placeholder="08..." />
            </View>
          </View>

          {heading('PEKERJAAN')}
          <FormField label="JABATAN" value={hr.position} onChangeText={set('position')} placeholder="Barber, Kasir, Kepala toko" />
          <FormField
            label="TIPE"
            type="chips"
            value={hr.employment_type}
            options={EMPLOYMENT_TYPE_OPTIONS}
            onSelect={(v) => setHr((prev) => ({ ...prev, employment_type: prev.employment_type === v ? '' : (v as EmploymentType) }))}
          />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <FormField label="MULAI BEKERJA" type="date" value={hr.start_date} onChangeText={set('start_date')} placeholder="TTTT-BB-HH" />
            </View>
            <View style={{ flex: 1 }}>
              <FormField label="BERAKHIR" type="date" value={hr.end_date} onChangeText={set('end_date')} placeholder="TTTT-BB-HH" />
            </View>
          </View>

          {heading('JAM KERJA PER HARI')}
          <Text style={[TYPE.label, { color: colors.textSecondary, marginBottom: 10 }]}>
            Format 09:00-17:00. Kosongkan bila mengikuti jam buka outlet.
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 10 }}>
            {WORK_DAYS.map((day) => (
              <View key={day} style={{ width: '47%' }}>
                <FormField
                  label={day.toUpperCase()}
                  value={hr.work_schedule[day] || ''}
                  onChangeText={(v) => setHr((prev) => ({ ...prev, work_schedule: { ...prev.work_schedule, [day]: v } }))}
                  placeholder="09:00-17:00"
                />
              </View>
            ))}
          </View>

          {heading('REKENING GAJI')}
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <FormField label="BANK" value={hr.bank_name} onChangeText={set('bank_name')} placeholder="BCA" />
            </View>
            <View style={{ flex: 1.4 }}>
              <FormField label="NOMOR REKENING" type="num" value={hr.bank_account} onChangeText={set('bank_account')} placeholder="Opsional" />
            </View>
          </View>
          <FormField label="ATAS NAMA" value={hr.bank_holder} onChangeText={set('bank_holder')} placeholder="Opsional" />

          {heading('RIWAYAT')}
          <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-end' }}>
            <View style={{ flex: 1 }}>
              <FormField label="TAMBAH CATATAN" value={note} onChangeText={setNote} placeholder="Teguran, pelatihan, penghargaan" />
            </View>
            <TouchableOpacity
              style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 12, paddingVertical: 13, paddingHorizontal: 16, marginBottom: 16, opacity: note.trim() ? 1 : 0.5 }}
              onPress={handleAddNote}
              disabled={saving || !note.trim()}
            >
              <Text style={[TYPE.body, { color: colors.text }]}>Catat</Text>
            </TouchableOpacity>
          </View>
          {events.length === 0 ? (
            <Text style={[TYPE.label, { color: colors.textSecondary }]}>Belum ada riwayat.</Text>
          ) : (
            events.map((event) => (
              <View key={event.id} style={{ paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.divider }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text style={[TYPE.body, { color: colors.text, fontFamily: FONTS.sansSemiBold }]}>{event.title}</Text>
                  <Text style={[TYPE.monoXs, { color: colors.textLight }]}>{formatDate(event.event_date)}</Text>
                </View>
                {event.type === 'salary' || event.type === 'position' ? (
                  <Text style={[TYPE.label, { color: colors.textSecondary, marginTop: 2 }]}>
                    {showEventValue(event.old_value)} {'->'} {showEventValue(event.new_value)}
                  </Text>
                ) : event.new_value ? (
                  <Text style={[TYPE.label, { color: colors.textSecondary, marginTop: 2 }]}>{event.new_value}</Text>
                ) : null}
                {!!event.notes && (
                  <Text style={[TYPE.label, { color: colors.textSecondary, marginTop: 2 }]}>{event.notes}</Text>
                )}
              </View>
            ))
          )}
        </>
      )}
    </Sheet>
  );
};
