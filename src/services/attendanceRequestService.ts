import { supabase } from '../config/supabase';

// Pengajuan izin, sakit, dan cuti dengan persetujuan (migrasi 20261218), serta kebijakan
// absensi outlet: toleransi telat dan maksimum jam shift.

export type AttendanceRequestType = 'izin' | 'sakit' | 'cuti';
export type AttendanceRequestStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

export interface AttendanceRequest {
  id: string;
  outlet_id: string;
  profile_id: string;
  type: AttendanceRequestType;
  start_date: string;
  end_date: string;
  reason: string;
  status: AttendanceRequestStatus;
  decision_note: string | null;
  created_at: string;
  profile?: { name: string } | null;
}

export const REQUEST_TYPE_OPTIONS = [
  { label: 'Izin', value: 'izin' },
  { label: 'Sakit', value: 'sakit' },
  { label: 'Cuti', value: 'cuti' },
];

export const REQUEST_TYPE_LABELS: Record<AttendanceRequestType, string> = { izin: 'Izin', sakit: 'Sakit', cuti: 'Cuti' };
export const REQUEST_STATUS_LABELS: Record<AttendanceRequestStatus, string> = {
  pending: 'Menunggu', approved: 'Disetujui', rejected: 'Ditolak', cancelled: 'Dibatalkan',
};

const isDate = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
};

const dayNumber = (ymd: string) => Math.round(Date.parse(`${ymd}T00:00:00Z`) / 86400000);

/** Pesan kesalahan isian pengajuan, atau null. Aturannya sama dengan submit_attendance_request. */
export function validateRequest(start: string, end: string, reason: string): string | null {
  if (!isDate(start) || !isDate(end)) return 'Tanggal harus berformat TTTT-BB-HH.';
  if (end < start) return 'Tanggal selesai tidak boleh sebelum tanggal mulai.';
  if (dayNumber(end) - dayNumber(start) > 30) return 'Pengajuan paling lama 31 hari.';
  if (!reason.trim()) return 'Alasan wajib diisi.';
  return null;
}

const toSeconds = (time: string) => {
  const [h, m, s] = time.split(':').map((part) => parseInt(part, 10) || 0);
  return h * 3600 + m * 60 + (s || 0);
};

/** Terlambat bila absen masuk melewati jam mulai shift ditambah toleransi (menit). */
export function isLateCheckIn(checkInTime: string, shiftStart: string, toleranceMinutes = 0): boolean {
  return toSeconds(checkInTime) > toSeconds(shiftStart) + Math.max(0, toleranceMinutes) * 60;
}

/** Jam kerja antara absen masuk dan pulang pada hari yang sama. */
export function workedHours(checkIn: string, checkOut: string): number {
  return Math.max(0, toSeconds(checkOut) - toSeconds(checkIn)) / 3600;
}

/** Benar bila jam kerja melewati batas outlet. Batas 0 berarti tidak dibatasi. */
export function exceedsShiftLimit(checkIn: string, checkOut: string, maxHours = 0): boolean {
  return maxHours > 0 && workedHours(checkIn, checkOut) > maxHours;
}

const COLUMNS = 'id, outlet_id, profile_id, type, start_date, end_date, reason, status, decision_note, created_at';

export const attendanceRequestService = {
  /** Benar bila tabel pengajuan sudah ada (migrasi sudah dijalankan). */
  async isAvailable(): Promise<boolean> {
    const { error } = await supabase.from('attendance_requests').select('id').limit(1);
    return !error;
  },

  async mine(profileId: string): Promise<AttendanceRequest[]> {
    const { data, error } = await supabase
      .from('attendance_requests')
      .select(COLUMNS)
      .eq('profile_id', profileId)
      .order('created_at', { ascending: false })
      .limit(20);
    if (error) throw error;
    return (data || []) as AttendanceRequest[];
  },

  /** Pengajuan yang menunggu keputusan di outlet (hanya terbaca oleh yang berhak memutuskan). */
  async pending(outletId: string): Promise<AttendanceRequest[]> {
    const { data, error } = await supabase
      .from('attendance_requests')
      .select(`${COLUMNS}, profile:profiles!attendance_requests_profile_id_fkey(name)`)
      .eq('outlet_id', outletId)
      .eq('status', 'pending')
      .order('created_at', { ascending: true });
    if (error) throw error;
    return (data || []) as unknown as AttendanceRequest[];
  },

  async submit(type: AttendanceRequestType, start: string, end: string, reason: string): Promise<void> {
    const { error } = await supabase.rpc('submit_attendance_request', {
      p_type: type, p_start_date: start, p_end_date: end, p_reason: reason.trim(),
    });
    if (error) throw error;
  },

  async cancel(id: string): Promise<void> {
    const { error } = await supabase.rpc('cancel_attendance_request', { p_request_id: id });
    if (error) throw error;
  },

  async decide(id: string, approve: boolean, note?: string): Promise<void> {
    const { error } = await supabase.rpc('decide_attendance_request', {
      p_request_id: id, p_approve: approve, p_note: note?.trim() || null,
    });
    if (error) throw error;
  },
};
