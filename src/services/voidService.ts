import { supabase } from '../config/supabase';

// Pembatalan transaksi. Aturan akses tabel hanya mengizinkan pemilik mengubah transaksi, jadi
// pengajuan oleh kasir harus lewat fungsi server set_transaction_void (migrasi 20261216), yang
// memeriksa izin staf yang sedang bertugas.

export type VoidAction = 'request' | 'void' | 'reject';

const STATUS: Record<VoidAction, 'pending_void' | 'cancelled' | 'success'> = {
  request: 'pending_void',
  void: 'cancelled',
  reject: 'success',
};

const isMissingFunction = (error: { code?: string; message?: string }) =>
  error.code === 'PGRST202' || error.code === '42883' || /could not find the function/i.test(error.message || '');

/**
 * Mengajukan batal, membatalkan (atau menyetujui pengajuan), atau menolak pengajuan.
 * Melempar galat bila server menolak atau tidak ada transaksi yang berubah.
 */
export async function setTransactionVoid(
  transactionId: string,
  action: VoidAction,
  reason: string | null,
  userId: string,
): Promise<'pending_void' | 'cancelled' | 'success'> {
  const { error } = await supabase.rpc('set_transaction_void', {
    p_transaction_id: transactionId,
    p_action: action,
    p_reason: reason?.trim() || null,
  });
  if (!error) return STATUS[action];
  if (!isMissingFunction(error)) throw error;

  // Server lama: ubah langsung. Tanpa galat tapi tanpa baris berubah berarti ditolak aturan akses.
  const { data, error: updateError } = await supabase
    .from('transactions')
    .update({
      status: STATUS[action],
      ...(action === 'reject' ? { void_reason: null, voided_by: null } : {}),
      ...(action !== 'reject' && reason?.trim() ? { void_reason: reason.trim() } : {}),
      ...(action === 'void' ? { voided_by: userId } : {}),
    })
    .eq('id', transactionId)
    .select('id');
  if (updateError) throw updateError;
  if (!data || data.length === 0) {
    throw new Error('Server tidak mengizinkan akun ini mengubah transaksi. Minta pemilik membatalkannya.');
  }
  return STATUS[action];
}
