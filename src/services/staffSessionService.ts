import { supabase } from '../config/supabase';
import { Profile } from '../types';

// Ganti kasir di satu perangkat: perangkat tetap masuk dengan satu akun, kasir memilih namanya
// dan memasukkan PIN. PIN diperiksa server (RPC start_staff_session), yang juga mencatat siapa
// yang sedang memegang kasir supaya transaksi tercatat atas nama orang yang benar.

export type StaffSessionResult =
  | 'ok'
  | 'wrong'
  | 'locked'
  | 'no_pin'
  | 'forbidden'
  /** Server tidak terjangkau. */
  | 'offline'
  /** Database belum punya fungsi ini (migrasi belum dijalankan). */
  | 'unavailable';

const isMissingFunction = (error: { code?: string; message?: string }) =>
  error.code === 'PGRST202' || error.code === '42883' || /could not find the function/i.test(error.message || '');

export const staffSessionService = {
  /** Kasir di outlet ini yang sudah punya PIN, urut nama. Kosong bila tidak ada atau gagal dimuat. */
  async listCashiers(outletId: string): Promise<Profile[]> {
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('outlet_id', outletId)
        .eq('role', 'cashier')
        .eq('has_pin', true)
        .order('name');
      if (error || !data) return [];
      return data as Profile[];
    } catch {
      return [];
    }
  },

  async start(staffId: string, pin: string): Promise<StaffSessionResult> {
    if (!/^\d{6}$/.test(pin)) return 'wrong';
    try {
      const { data, error, status } = await supabase.rpc('start_staff_session', {
        p_staff_id: staffId,
        p_pin: pin,
      });
      if (error) {
        if (isMissingFunction(error)) return 'unavailable';
        return status === 0 || status >= 500 ? 'offline' : 'forbidden';
      }
      if (data === 'ok' || data === 'wrong' || data === 'locked' || data === 'no_pin' || data === 'forbidden') {
        return data;
      }
      return 'forbidden';
    } catch {
      return 'offline';
    }
  },

  async end(): Promise<void> {
    try {
      await supabase.rpc('end_staff_session');
    } catch {
      // Sesi lama tetap diakhiri server saat kasir berikutnya masuk.
    }
  },
};
