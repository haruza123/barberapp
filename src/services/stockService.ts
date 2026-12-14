import { supabase } from '../config/supabase';
import type { ProductService } from '../types';

// Buku mutasi stok (migrasi 20261217). Setiap perubahan stok produk dicatat server;
// aplikasi hanya membaca riwayatnya dan mengirim stok masuk, koreksi, atau hasil opname.

export type StockMovementType = 'initial' | 'in' | 'sale' | 'void' | 'adjust' | 'opname';
export type StockEntryType = 'in' | 'adjust' | 'opname';

export interface StockMovement {
  id: string;
  product_id: string;
  type: StockMovementType;
  qty_before: number;
  qty_change: number;
  qty_after: number;
  actor_name: string | null;
  reason: string | null;
  unit_cost: number | null;
  supplier: string | null;
  invoice_no: string | null;
  transaction_id: string | null;
  created_at: string;
}

export interface StockEntry {
  type: StockEntryType;
  qty: number;
  reason?: string;
  unitCost?: number | null;
  supplier?: string;
  invoiceNo?: string;
}

export const STOCK_TYPE_LABELS: Record<StockMovementType, string> = {
  initial: 'Stok awal',
  in: 'Stok masuk',
  sale: 'Terjual',
  void: 'Batal transaksi',
  adjust: 'Koreksi',
  opname: 'Opname',
};

export const DEFAULT_MIN_STOCK = 5;

/** Ambang stok rendah produk; 5 bila migrasi buku stok belum dijalankan. */
export const minStockOf = (item: Pick<ProductService, 'min_stock'>): number =>
  typeof item.min_stock === 'number' ? item.min_stock : DEFAULT_MIN_STOCK;

export const isLowStock = (item: Pick<ProductService, 'type' | 'stock' | 'min_stock'>): boolean =>
  item.type === 'product' && item.stock <= minStockOf(item);

/** Stok sesudah sebuah mutasi, atau pesan kesalahan. Aturannya sama dengan fungsi adjust_stock. */
export function previewStock(current: number, entry: StockEntry): { after: number } | { error: string } {
  if (!Number.isInteger(entry.qty)) return { error: 'Jumlah harus berupa bilangan bulat.' };
  if (entry.type === 'in' && entry.qty <= 0) return { error: 'Jumlah stok masuk harus lebih dari 0.' };
  if (entry.type === 'adjust' && entry.qty === 0) return { error: 'Jumlah koreksi tidak boleh 0.' };
  if (entry.type === 'adjust' && !entry.reason?.trim()) return { error: 'Alasan koreksi wajib diisi.' };
  const after = entry.type === 'opname' ? entry.qty : current + entry.qty;
  if (after < 0) return { error: 'Stok tidak boleh kurang dari 0.' };
  return { after };
}

export const stockService = {
  /** Buku stok aktif bila kolom min_stock sudah ada di data produk. */
  isAvailable(item: object | null | undefined): boolean {
    return !!item && 'min_stock' in item;
  },

  async history(productId: string, limit = 30): Promise<StockMovement[]> {
    const { data, error } = await supabase
      .from('stock_movements')
      .select('*')
      .eq('product_id', productId)
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error) throw error;
    return (data || []) as StockMovement[];
  },

  /** Mengembalikan stok sesudah mutasi. */
  async adjust(productId: string, entry: StockEntry): Promise<number> {
    const { data, error } = await supabase.rpc('adjust_stock', {
      p_product_id: productId,
      p_type: entry.type,
      p_qty: entry.qty,
      p_reason: entry.reason?.trim() || null,
      p_unit_cost: entry.unitCost ?? null,
      p_supplier: entry.supplier?.trim() || null,
      p_invoice_no: entry.invoiceNo?.trim() || null,
    });
    if (error) throw error;
    return Number(data);
  },
};
