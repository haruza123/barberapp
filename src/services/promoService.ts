import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../config/supabase';
import { PromoVoucher } from '../types';
import { catalogMetaService } from './catalogMetaService';

// Promo buatan pemilik disimpan di tabel `promos`. Salinan di perangkat hanya dipakai saat
// kasir offline; yang menentukan sah tidaknya promo tetap server (saat checkout).

const cacheKey = (outletId: string) => `@barberease_promos_${outletId}`;

type PromoInput = Omit<PromoVoucher, 'id' | 'created_at'>;

async function readCache(outletId: string): Promise<PromoVoucher[]> {
  try {
    const raw = await AsyncStorage.getItem(cacheKey(outletId));
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Diskon promo untuk subtotal tertentu. Rumusnya sama dengan yang dipakai server. */
export function promoDiscount(promo: PromoVoucher | null, subtotal: number): number {
  if (!promo || !promo.is_active || subtotal <= 0 || subtotal < Number(promo.min_order || 0)) return 0;
  const value = Number(promo.discount_value || 0);
  const raw = promo.discount_type === 'percent'
    ? Math.min(Math.round((subtotal * value) / 100), Number(promo.max_discount) > 0 ? Number(promo.max_discount) : subtotal)
    : value;
  return Math.max(0, Math.min(raw, subtotal));
}

export const promoService = {
  /** Semua promo outlet (untuk staf yang sudah login). */
  async list(outletId: string): Promise<PromoVoucher[]> {
    const { data, error } = await supabase
      .from('promos')
      .select('*')
      .eq('outlet_id', outletId)
      .order('created_at', { ascending: false });
    if (error) return readCache(outletId);
    const promos = (data as PromoVoucher[]) || [];
    AsyncStorage.setItem(cacheKey(outletId), JSON.stringify(promos)).catch(() => {});
    return promos;
  },

  /** Promo aktif untuk halaman booking publik (tanpa login). */
  async listPublic(outletId: string): Promise<PromoVoucher[]> {
    const { data, error } = await supabase.rpc('get_public_promos', { p_outlet_id: outletId });
    return error ? [] : ((data as PromoVoucher[]) || []);
  },

  /** Simpan promo; kode yang sama di outlet yang sama ditimpa. Mengembalikan pesan galat bila gagal. */
  async save(promo: PromoInput): Promise<string | null> {
    const { error } = await supabase
      .from('promos')
      .upsert({ ...promo, code: promo.code.trim().toUpperCase() }, { onConflict: 'outlet_id,code' });
    return error ? error.message : null;
  },

  async remove(id: string): Promise<string | null> {
    const { error } = await supabase.from('promos').delete().eq('id', id);
    return error ? error.message : null;
  },

  /**
   * Versi lama menyimpan promo hanya di perangkat pemilik. Unggah yang belum ada di server,
   * lalu kosongkan salinan lama. Dipanggil dari layar pemilik.
   */
  async uploadLegacyLocal(outletId: string, existing: PromoVoucher[]): Promise<boolean> {
    const local = await catalogMetaService.getPromos(outletId);
    if (local.length === 0) return false;
    const known = new Set(existing.map((p) => p.code.toUpperCase()));
    let uploaded = false;
    for (const promo of local) {
      if (known.has(promo.code.toUpperCase())) {
        await catalogMetaService.deletePromo(outletId, promo.id);
        continue;
      }
      const { id: _id, created_at: _createdAt, ...rest } = promo;
      const error = await this.save({ ...rest, outlet_id: outletId });
      if (!error) {
        uploaded = true;
        await catalogMetaService.deletePromo(outletId, promo.id);
      }
    }
    return uploaded;
  },
};
