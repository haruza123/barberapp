import { supabase } from '../config/supabase';

// Halaman booking publik (tanpa login). Pengunjung hanya boleh membaca kolom di bawah ini;
// jadwal terisi, antrean, dan status booking dibaca lewat fungsi server (migrasi 20261220).

/** Kolom outlet yang boleh dibaca pengunjung. Harus sama dengan GRANT di migrasi 20261220. */
export const PUBLIC_OUTLET_COLUMNS =
  'id, name, phone, address, created_at, shift_start_time, shift_end_time, requires_dp, dp_type, dp_amount, qris_data, code, tax_rate, tax_inclusive, tax_name';

/** Kolom layanan yang boleh dibaca pengunjung (tanpa harga modal, komisi, dan stok). */
export const PUBLIC_SERVICE_COLUMNS =
  'id, outlet_id, category_id, name, price, type, created_at, duration, image_url, target_gender, description, service_includes, original_price, variants, addons, badge_text';

export interface BusySlot {
  start_time: string;
  end_time: string;
  employee_id: string | null;
}

export interface PublicBooking {
  id: string;
  booking_date: string;
  start_time: string;
  end_time: string;
  status: 'pending' | 'confirmed' | 'cancelled' | 'done';
  total_price: number | null;
  total_duration: number | null;
  dp_amount: number | null;
  dp_paid: boolean | null;
  booking_items: { name?: string; service_id?: string }[] | null;
  employee_id: string | null;
  employee_name: string | null;
  customer_name: string | null;
  can_change: boolean;
}

export interface PublicQueue {
  serving: number[];
  waiting: number[];
  done_count: number;
  outlet_name: string | null;
}

const isMissingFunction = (error: { code?: string; message?: string }) =>
  error.code === 'PGRST202' || error.code === '42883' || /could not find the function/i.test(error.message || '');

/** Angka saja, awalan 62 disamakan dengan 0 (sama dengan phone_digits di server). */
export function normalizePhone(input: string): string {
  return (input || '').replace(/[^0-9]/g, '').replace(/^62/, '0');
}

export function isValidPhone(input: string): boolean {
  return normalizePhone(input).length >= 9;
}

export const BOOKING_STATUS_LABEL: Record<PublicBooking['status'], string> = {
  pending: 'Menunggu konfirmasi',
  confirmed: 'Terkonfirmasi',
  cancelled: 'Dibatalkan',
  done: 'Selesai',
};

/** Nama layanan pada booking, digabung; kosong bila tidak tercatat. */
export function bookingTitle(booking: Pick<PublicBooking, 'booking_items'>): string {
  const names = (booking.booking_items || []).map((item) => item?.name).filter(Boolean) as string[];
  return names.length ? names.join(', ') : 'Layanan';
}

/** Slot HH:MM bentrok dengan booking lain? Booking tanpa barber menutup semua barber. */
export function slotIsBusy(
  slot: string,
  durationMinutes: number,
  busy: BusySlot[],
  employeeId: string | null,
): boolean {
  const [h, m] = slot.split(':').map(Number);
  const start = h * 60 + m;
  const end = start + Math.max(1, durationMinutes);
  const toMinutes = (time: string) => {
    const [hh, mm] = time.split(':').map(Number);
    return hh * 60 + mm;
  };
  return busy.some((b) => {
    if (employeeId && b.employee_id && b.employee_id !== employeeId) return false;
    return start < toMinutes(b.end_time) && end > toMinutes(b.start_time);
  });
}

export const publicBookingService = {
  async busySlots(outletId: string, date: string): Promise<BusySlot[]> {
    const { data, error } = await supabase.rpc('get_public_busy_slots', { p_outlet_id: outletId, p_date: date });
    if (!error) return (data || []) as BusySlot[];
    if (!isMissingFunction(error)) return [];
    // Server lama: baca langsung (masih diizinkan sebelum migrasi 20261220).
    const legacy = await supabase.from('bookings').select('start_time, end_time, employee_id')
      .eq('outlet_id', outletId).eq('booking_date', date).in('status', ['pending', 'confirmed']);
    return (legacy.data || []) as BusySlot[];
  },

  async queue(outletId: string): Promise<PublicQueue | null> {
    const { data, error } = await supabase.rpc('get_public_queue', { p_outlet_id: outletId });
    if (error || !data) return null;
    const raw = data as Partial<PublicQueue>;
    return {
      serving: Array.isArray(raw.serving) ? raw.serving : [],
      waiting: Array.isArray(raw.waiting) ? raw.waiting : [],
      done_count: Number(raw.done_count) || 0,
      outlet_name: raw.outlet_name ?? null,
    };
  },

  /** Booking milik nomor HP ini. Melempar galat bila server menolak (mis. nomor terlalu pendek). */
  async find(outletId: string, phone: string): Promise<PublicBooking[]> {
    const { data, error } = await supabase.rpc('get_public_bookings', { p_outlet_id: outletId, p_phone: phone });
    if (error) {
      if (isMissingFunction(error)) throw new Error('Cek status belum tersedia. Hubungi outlet.');
      throw new Error(error.message);
    }
    return (Array.isArray(data) ? data : []) as PublicBooking[];
  },

  async cancel(bookingId: string, phone: string): Promise<void> {
    const { error } = await supabase.rpc('cancel_public_booking', { p_booking_id: bookingId, p_phone: phone });
    if (error) throw new Error(error.message);
  },

  async reschedule(bookingId: string, phone: string, date: string, startTime: string): Promise<void> {
    const { error } = await supabase.rpc('reschedule_public_booking', {
      p_booking_id: bookingId,
      p_phone: phone,
      p_date: date,
      p_start_time: startTime.length === 5 ? `${startTime}:00` : startTime,
    });
    if (error) throw new Error(error.message);
  },
};
