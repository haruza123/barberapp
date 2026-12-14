import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../config/supabase';

export const OFFLINE_QUEUE_KEY = '@barberease_offline_transactions_v1';

export interface OfflineQueueItem {
  id: string;
  outlet_id: string;
  cashier_id: string;
  customer_id: string | null;
  customer_name?: string | null;
  customer_phone?: string | null;
  total_amount: number;
  discount: number;
  payment_method: 'cash' | 'qris' | 'transfer' | 'card';
  cash_received: number | null;
  /** Rincian bayar bila lebih dari satu metode. Kosong = satu metode sebesar total. */
  payments?: CheckoutPayment[];
  /** Promo, tip, dan poin. Divalidasi server; kosong bila tidak dipakai. */
  promo_code?: string | null;
  tip_amount?: number;
  tip_employee_id?: string | null;
  points_redeemed?: number;
  items: Array<{
    product_service_id: string;
    quantity: number;
    price: number;
    employee_id: string | null;
    commission_amount: number;
    type?: 'product' | 'service';
    name?: string;
    variant_name?: string | null;
    addons_selected?: unknown[];
    item_notes?: string | null;
  }>;
  active_booking_id?: string | null;
  applied_dp?: number;
  created_at: string; // original ISO time
}

export interface CheckoutPayment {
  method: 'cash' | 'qris' | 'transfer' | 'card';
  amount: number;
  reference?: string | null;
}

export interface CheckoutResult {
  id: string;
  /** Nomor faktur dari server. null bila server masih versi lama. */
  invoiceNumber: string | null;
  /** Poin yang didapat pelanggan dari transaksi ini. */
  pointsEarned: number;
}

type QueueListener = () => void;
const listeners = new Set<QueueListener>();
let pendingStorageWrite = Promise.resolve();
let synchronizing = false;

function updateQueue(update: (queue: OfflineQueueItem[]) => OfflineQueueItem[]): Promise<void> {
  const persist = async () => {
    const updated = update(await offlineQueueService.getQueue());
    await AsyncStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(updated));
  };
  const write = pendingStorageWrite.then(async () => {
    const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
    if (locks) await locks.request(OFFLINE_QUEUE_KEY, persist);
    else await persist();
    listeners.forEach(listener => listener());
  });
  pendingStorageWrite = write.catch(() => {});
  return write;
}

export class CheckoutError extends Error {
  constructor(message: string, readonly canRetryOffline: boolean) {
    super(message);
  }
}

export function createCheckout(
  details: Omit<OfflineQueueItem, 'id' | 'created_at'>,
): OfflineQueueItem {
  const randomPart = () => Math.random().toString(36).slice(2);
  return {
    ...details,
    id: `checkout_${Date.now()}_${randomPart()}${randomPart()}`,
    created_at: new Date().toISOString(),
  };
}

const isMissingFunction = (error: { code?: string; message?: string }) =>
  error.code === 'PGRST202' || error.code === '42883' || /could not find the function/i.test(error.message || '');

const usesExtras = (item: OfflineQueueItem) =>
  !!item.promo_code || (item.tip_amount || 0) > 0 || (item.points_redeemed || 0) > 0;

async function callCheckout(fn: 'process_checkout_v3' | 'process_checkout_v2', item: OfflineQueueItem) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  const args: Record<string, unknown> = {
    p_request_id: item.id,
    p_outlet_id: item.outlet_id,
    p_customer_id: item.customer_id,
    p_cashier_id: item.cashier_id,
    p_total_amount: item.total_amount,
    p_discount: item.discount,
    p_payment_method: item.payment_method,
    p_cash_received: item.cash_received,
    p_items: item.items,
    p_booking_id: item.active_booking_id || null,
    p_created_at: item.created_at,
    p_applied_dp: item.applied_dp ?? null,
  };
  if (fn === 'process_checkout_v3') {
    args.p_payments = item.payments?.length ? item.payments : null;
    // Hanya dikirim bila dipakai, supaya server yang belum punya argumen ini tetap menerima.
    if (usesExtras(item)) {
      args.p_promo_code = item.promo_code || null;
      args.p_tip_amount = item.tip_amount || 0;
      args.p_tip_employee_id = item.tip_employee_id || null;
      args.p_points_redeemed = item.points_redeemed || 0;
    }
  }
  return Promise.resolve(supabase.rpc(fn, args).abortSignal(controller.signal)).finally(() => clearTimeout(timeout));
}

export async function submitCheckout(item: OfflineQueueItem): Promise<CheckoutResult> {
  let response = await callCheckout('process_checkout_v3', item);

  // Server belum punya v3 (migrasi faktur belum dijalankan): transaksi satu metode tetap bisa
  // lewat v2. Pembayaran gabungan tidak, karena v2 tidak bisa mencatat rinciannya.
  if (response.error && isMissingFunction(response.error)) {
    if (usesExtras(item)) {
      throw new CheckoutError('Server belum mendukung promo, tip, dan poin. Hapus ketiganya dari transaksi ini.', false);
    }
    if ((item.payments?.length || 0) > 1) {
      throw new CheckoutError('Server belum mendukung pembayaran gabungan. Pilih satu metode bayar.', false);
    }
    response = await callCheckout('process_checkout_v2', item);
  }

  const { data, error, status } = response;
  if (error) {
    throw new CheckoutError(error.message, status === 0 || status === 502 || status === 503 || status === 504);
  }
  if (typeof data === 'string' && data) return { id: data, invoiceNumber: null, pointsEarned: 0 };
  if (data && typeof data === 'object' && typeof (data as any).id === 'string') {
    return {
      id: (data as any).id,
      invoiceNumber: (data as any).invoice_number ?? null,
      pointsEarned: Number((data as any).points_earned) || 0,
    };
  }
  throw new CheckoutError('Server tidak mengembalikan ID transaksi.', true);
}

export const offlineQueueService = {
  subscribe(listener: QueueListener) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },

  async getQueue(): Promise<OfflineQueueItem[]> {
    const raw = await AsyncStorage.getItem(OFFLINE_QUEUE_KEY);
    if (!raw) return [];
    const queue = JSON.parse(raw);
    if (!Array.isArray(queue)) throw new Error('Format antrean transaksi tidak valid.');
    return queue as OfflineQueueItem[];
  },

  // Antrean milik perangkat, bukan milik satu kasir: transaksi kasir sebelumnya ikut dihitung
  // dan disinkronkan walau kasir sudah berganti.
  async getQueueCount(outletId: string): Promise<number> {
    const queue = await this.getQueue();
    return queue.filter(item => item.outlet_id === outletId).length;
  },

  async enqueue(item: OfflineQueueItem): Promise<void> {
    await updateQueue(queue => queue.some(entry => entry.id === item.id) ? queue : [...queue, item]);
  },

  async remove(id: string): Promise<void> {
    await updateQueue(queue => queue.filter(item => item.id !== id));
  },

  async syncQueue(outletId: string): Promise<{ success: number; failed: number }> {
    const result = { success: 0, failed: 0 };
    if (synchronizing) return result;

    synchronizing = true;
    try {
      const queue = await this.getQueue();
      for (const item of queue) {
        if (item.outlet_id !== outletId) continue;
        try {
          await submitCheckout(item);
          await this.remove(item.id);
          result.success++;
        } catch (error) {
          console.warn('Gagal menyinkronkan transaksi:', error);
          result.failed++;
        }
      }
      return result;
    } finally {
      synchronizing = false;
    }
  },
};
