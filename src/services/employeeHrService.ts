import { supabase } from '../config/supabase';

// Data kepegawaian dan riwayat kejadian karyawan (migrasi 20261217). Disimpan terpisah dari
// profiles: hanya pemilik outlet dan karyawan itu sendiri yang bisa membacanya.

export type EmploymentType = 'tetap' | 'kontrak' | 'harian' | 'paruh_waktu';
export type EmployeeEventType = 'start' | 'position' | 'salary' | 'end' | 'note';

export const WORK_DAYS = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'] as const;

/** Jam kerja per hari, mis. { Senin: '09:00-17:00' }. Hari tanpa isi mengikuti jam outlet. */
export type WorkSchedule = Record<string, string>;

export interface EmployeeHr {
  nickname: string;
  employee_code: string;
  national_id: string;
  address: string;
  emergency_name: string;
  emergency_phone: string;
  position: string;
  employment_type: EmploymentType | '';
  start_date: string;
  end_date: string;
  bank_name: string;
  bank_account: string;
  bank_holder: string;
  work_schedule: WorkSchedule;
}

export interface EmployeeEvent {
  id: string;
  type: EmployeeEventType;
  event_date: string;
  title: string;
  old_value: string | null;
  new_value: string | null;
  notes: string | null;
  created_at: string;
}

export const EMPLOYMENT_TYPE_OPTIONS = [
  { label: 'Tetap', value: 'tetap' },
  { label: 'Kontrak', value: 'kontrak' },
  { label: 'Harian', value: 'harian' },
  { label: 'Paruh waktu', value: 'paruh_waktu' },
];

export const emptyHr = (): EmployeeHr => ({
  nickname: '', employee_code: '', national_id: '', address: '', emergency_name: '', emergency_phone: '',
  position: '', employment_type: '', start_date: '', end_date: '', bank_name: '', bank_account: '',
  bank_holder: '', work_schedule: {},
});

const isDate = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
};

const HOURS = /^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/;

/** Pesan kesalahan isian, atau null bila boleh disimpan. */
export function validateHr(hr: EmployeeHr): string | null {
  if (hr.start_date && !isDate(hr.start_date)) return 'Tanggal mulai harus berformat TTTT-BB-HH.';
  if (hr.end_date && !isDate(hr.end_date)) return 'Tanggal berakhir harus berformat TTTT-BB-HH.';
  if (hr.start_date && hr.end_date && hr.end_date < hr.start_date) return 'Tanggal berakhir tidak boleh sebelum tanggal mulai.';
  if (hr.national_id && !/^\d{16}$/.test(hr.national_id.trim())) return 'NIK harus 16 angka.';
  for (const day of WORK_DAYS) {
    const hours = (hr.work_schedule[day] || '').trim();
    if (!hours) continue;
    if (!HOURS.test(hours)) return `Jam kerja ${day} harus berformat 09:00-17:00.`;
    const [from, to] = hours.split('-');
    if (to <= from) return `Jam selesai ${day} harus sesudah jam mulai.`;
  }
  return null;
}

const text = (value: unknown) => (typeof value === 'string' ? value : '');
const orNull = (value: string) => value.trim() || null;

export const employeeHrService = {
  /** Benar bila tabel kepegawaian sudah ada (migrasi sudah dijalankan). */
  async isAvailable(): Promise<boolean> {
    const { error } = await supabase.from('employee_profiles').select('profile_id').limit(1);
    return !error;
  },

  async get(profileId: string): Promise<EmployeeHr> {
    const { data, error } = await supabase.from('employee_profiles').select('*').eq('profile_id', profileId).maybeSingle();
    if (error) throw error;
    if (!data) return emptyHr();
    const schedule: WorkSchedule = {};
    if (data.work_schedule && typeof data.work_schedule === 'object') {
      for (const day of WORK_DAYS) {
        if (typeof data.work_schedule[day] === 'string') schedule[day] = data.work_schedule[day];
      }
    }
    return {
      nickname: text(data.nickname), employee_code: text(data.employee_code), national_id: text(data.national_id),
      address: text(data.address), emergency_name: text(data.emergency_name), emergency_phone: text(data.emergency_phone),
      position: text(data.position), employment_type: (text(data.employment_type) as EmploymentType | ''),
      start_date: text(data.start_date), end_date: text(data.end_date), bank_name: text(data.bank_name),
      bank_account: text(data.bank_account), bank_holder: text(data.bank_holder), work_schedule: schedule,
    };
  },

  async save(outletId: string, profileId: string, hr: EmployeeHr): Promise<void> {
    const schedule: WorkSchedule = {};
    for (const day of WORK_DAYS) {
      const hours = (hr.work_schedule[day] || '').trim();
      if (hours) schedule[day] = hours;
    }
    const { error } = await supabase.from('employee_profiles').upsert({
      profile_id: profileId,
      outlet_id: outletId,
      nickname: orNull(hr.nickname),
      employee_code: orNull(hr.employee_code),
      national_id: orNull(hr.national_id),
      address: orNull(hr.address),
      emergency_name: orNull(hr.emergency_name),
      emergency_phone: orNull(hr.emergency_phone),
      position: orNull(hr.position),
      employment_type: hr.employment_type || null,
      start_date: hr.start_date || null,
      end_date: hr.end_date || null,
      bank_name: orNull(hr.bank_name),
      bank_account: orNull(hr.bank_account),
      bank_holder: orNull(hr.bank_holder),
      work_schedule: Object.keys(schedule).length > 0 ? schedule : null,
    }, { onConflict: 'profile_id' });
    if (error) throw error;
  },

  async events(profileId: string): Promise<EmployeeEvent[]> {
    const { data, error } = await supabase
      .from('employee_events')
      .select('id, type, event_date, title, old_value, new_value, notes, created_at')
      .eq('profile_id', profileId)
      .order('event_date', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(50);
    if (error) throw error;
    return (data || []) as EmployeeEvent[];
  },

  async addNote(outletId: string, profileId: string, note: string): Promise<void> {
    const { data: auth } = await supabase.auth.getUser();
    const { error } = await supabase.from('employee_events').insert({
      outlet_id: outletId,
      profile_id: profileId,
      type: 'note',
      title: 'Catatan',
      notes: note.trim(),
      created_by: auth.user?.id ?? null,
    });
    if (error) throw error;
  },
};
