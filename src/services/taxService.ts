import type { Outlet } from '../types';

// Pajak outlet (migrasi 20261218). tax_rate 0 = mati. Hitungannya harus sama dengan
// process_checkout_v3: pajak di atas harga = round(dasar * tarif / 100).

export interface TaxSettings {
  rate: number;
  inclusive: boolean;
  name: string;
}

export interface TaxResult {
  /** Pajak yang terkandung dalam tagihan. */
  tax: number;
  /** Bagian yang ditambahkan ke tagihan (0 bila harga sudah termasuk pajak). */
  added: number;
  /** Teks baris struk, mis. "PPN 11%" atau "Termasuk PPN 11%"; kosong bila pajak mati. */
  label: string;
}

export function taxSettingsOf(outlet: Pick<Outlet, 'tax_rate' | 'tax_inclusive' | 'tax_name'> | null | undefined): TaxSettings {
  const rate = Number(outlet?.tax_rate) || 0;
  return {
    rate: rate > 0 && rate <= 100 ? rate : 0,
    inclusive: !!outlet?.tax_inclusive,
    name: (outlet?.tax_name || 'PPN').trim() || 'PPN',
  };
}

const showRate = (rate: number) => String(rate).replace('.', ',');

/** @param base belanja sesudah diskon, sebelum DP */
export function computeTax(base: number, settings: TaxSettings): TaxResult {
  const amount = Math.max(0, base);
  if (settings.rate <= 0) return { tax: 0, added: 0, label: '' };
  if (settings.inclusive) {
    return {
      tax: Math.round((amount * settings.rate) / (100 + settings.rate)),
      added: 0,
      label: `Termasuk ${settings.name} ${showRate(settings.rate)}%`,
    };
  }
  const tax = Math.round((amount * settings.rate) / 100);
  return { tax, added: tax, label: `${settings.name} ${showRate(settings.rate)}%` };
}

interface TaxedTransaction {
  status?: string;
  total_amount?: number | string | null;
  tax_amount?: number | string | null;
  snapshot?: { tax_inclusive?: boolean | null } | null;
}

export interface TaxSummary {
  /** Jumlah transaksi sukses yang kena pajak. */
  count: number;
  /** Pajak terkumpul. */
  total: number;
  /** Bagian pajak yang sudah termasuk di harga jual. */
  inclusive: number;
  /** Dasar pengenaan pajak: tagihan dikurangi pajaknya. */
  base: number;
}

/** Ringkasan pajak untuk laporan. Transaksi batal dan transaksi tanpa pajak tidak dihitung. */
export function summarizeTax(transactions: TaxedTransaction[]): TaxSummary {
  const summary: TaxSummary = { count: 0, total: 0, inclusive: 0, base: 0 };
  for (const tx of transactions) {
    const tax = Number(tx.tax_amount) || 0;
    if (tx.status !== 'success' || tax <= 0) continue;
    summary.count += 1;
    summary.total += tax;
    summary.base += Math.max(0, (Number(tx.total_amount) || 0) - tax);
    if (tx.snapshot?.tax_inclusive) summary.inclusive += tax;
  }
  return summary;
}
