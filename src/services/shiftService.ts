import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { supabase } from '../config/supabase';
import { formatRupiah } from '../constants/theme';
import { printHtmlOnWeb } from '../utils/printHtml';
import { printerService } from './printerService';
import type { SlipLine } from './escpos';

// Buka/tutup kasir. Semua angka dihitung server (RPC open_shift / get_shift_report / close_shift).

export interface ShiftBarberRow {
  employee_id: string | null;
  name: string;
  tx_count: number;
  amount: number;
}

export interface ShiftDeposit {
  id: string;
  amount: number;
  status: 'pending' | 'received';
  received_at: string | null;
}

export interface ShiftReport {
  shift_id: string;
  outlet_id: string;
  status: 'open' | 'closed';
  opened_at: string;
  opened_by_name: string | null;
  opening_cash: number;
  opening_note: string | null;
  tx_count: number;
  void_count: number;
  sales: { cash: number; qris: number; transfer: number; card: number; other: number; total: number };
  discount: number;
  tip: number;
  cash_in: number;
  drawer_expenses: number;
  personal_expenses: number;
  expected_cash: number;
  per_barber: ShiftBarberRow[];
  // hanya ada setelah ditutup
  closed_at?: string;
  closed_by_name?: string | null;
  counted_cash?: number;
  difference?: number;
  deposit?: number;
  closing_note?: string | null;
  deposits?: ShiftDeposit[];
}

export interface ShiftListRow {
  id: string;
  status: 'open' | 'closed';
  opened_at: string;
  closed_at: string | null;
  opening_cash: number;
  expected_cash: number | null;
  counted_cash: number | null;
  difference: number | null;
}

type Result<T> = { ok: true; data: T } | { ok: false; message: string };

const fail = (err: any, fallback: string): { ok: false; message: string } => ({
  ok: false,
  message: err?.message && !/fetch|network/i.test(err.message) ? err.message : fallback,
});

const fmtDateTime = (iso?: string | null) => {
  if (!iso) return '-';
  const d = new Date(iso);
  const date = d.toLocaleDateString('id-ID', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const time = d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  return `${date} ${time}`;
};

export const diffLabel = (diff: number) =>
  diff === 0 ? 'PAS' : diff > 0 ? `+${formatRupiah(diff)} (Lebih)` : `-${formatRupiah(Math.abs(diff))} (Kurang)`;

const depositStatusLabel = (r: ShiftReport) => {
  const d = r.deposits?.[0];
  if (!d) return null;
  return d.status === 'received' ? 'SUDAH DITERIMA' : 'MENUNGGU DITERIMA';
};

/** Baris struk: label, nilai, dan apakah ditebalkan. null = garis pemisah. */

function slipLines(r: ShiftReport): SlipLine[] {
  const lines: SlipLine[] = [
    { label: 'Kasir', value: r.closed_by_name || r.opened_by_name || '-' },
    { label: 'Buka', value: fmtDateTime(r.opened_at) },
    { label: 'Tutup', value: r.closed_at ? fmtDateTime(r.closed_at) : '(masih buka)' },
    null,
    { label: 'Transaksi', value: String(r.tx_count) },
    { label: 'Void', value: String(r.void_count) },
    null,
    { heading: 'PENJUALAN' },
    { label: 'Tunai', value: formatRupiah(r.sales.cash) },
    { label: 'QRIS', value: formatRupiah(r.sales.qris) },
    { label: 'Transfer', value: formatRupiah(r.sales.transfer) },
    { label: 'Kartu', value: formatRupiah(r.sales.card) },
  ];
  if (r.sales.other > 0) lines.push({ label: 'Lainnya', value: formatRupiah(r.sales.other) });
  lines.push({ label: 'Total', value: formatRupiah(r.sales.total), bold: true });
  if (r.discount > 0) lines.push({ label: 'Diskon', value: formatRupiah(r.discount) });
  if (r.tip > 0) lines.push({ label: 'Tip', value: formatRupiah(r.tip) });
  lines.push(
    null,
    { heading: 'KAS LACI' },
    { label: 'Modal awal', value: formatRupiah(r.opening_cash) },
    { label: 'Tunai masuk', value: formatRupiah(r.cash_in) },
    { label: 'Pengeluaran laci', value: formatRupiah(r.drawer_expenses) },
    { label: 'Seharusnya', value: formatRupiah(r.expected_cash), bold: true },
  );
  if (r.counted_cash !== undefined && r.difference !== undefined) {
    lines.push(
      { label: 'Dihitung', value: formatRupiah(r.counted_cash), bold: true },
      { label: 'SELISIH', value: diffLabel(r.difference), bold: true },
    );
  }
  if (r.per_barber.length > 0) {
    lines.push(null, { heading: 'PER BARBER' });
    r.per_barber.forEach((b) => lines.push({ label: `${b.name} (${b.tx_count} trx)`, value: formatRupiah(b.amount) }));
  }
  const dep = r.deposits?.[0];
  if (dep) {
    lines.push(null, { label: 'Setoran', value: formatRupiah(dep.amount), bold: true }, {
      label: 'Status',
      value: depositStatusLabel(r) || '-',
    });
  }
  if (r.closing_note) lines.push(null, { label: 'Catatan', value: r.closing_note });
  return lines;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export const shiftService = {
  /** Laporan shift yang sedang terbuka di outlet pengguna; null bila kasir belum dibuka. */
  async current(): Promise<Result<ShiftReport | null>> {
    try {
      const { data, error } = await supabase.rpc('get_shift_report');
      if (error) return fail(error, 'Tidak dapat memuat status kasir.');
      return { ok: true, data: (data as ShiftReport) || null };
    } catch (err) {
      return fail(err, 'Tidak dapat memuat status kasir. Periksa koneksi internet.');
    }
  },

  async report(shiftId: string): Promise<Result<ShiftReport | null>> {
    try {
      const { data, error } = await supabase.rpc('get_shift_report', { p_shift_id: shiftId });
      if (error) return fail(error, 'Tidak dapat memuat laporan shift.');
      return { ok: true, data: (data as ShiftReport) || null };
    } catch (err) {
      return fail(err, 'Tidak dapat memuat laporan shift. Periksa koneksi internet.');
    }
  },

  async open(openingCash: number, note?: string): Promise<Result<string>> {
    try {
      const { data, error } = await supabase.rpc('open_shift', { p_opening_cash: openingCash, p_note: note || null });
      if (error) return fail(error, 'Tidak dapat membuka kasir.');
      return { ok: true, data: data as string };
    } catch (err) {
      return fail(err, 'Tidak dapat membuka kasir. Periksa koneksi internet.');
    }
  },

  async close(countedCash: number, note: string, deposit: number): Promise<Result<ShiftReport>> {
    try {
      const { data, error } = await supabase.rpc('close_shift', {
        p_counted_cash: countedCash,
        p_note: note || null,
        p_deposit: deposit,
      });
      if (error) return fail(error, 'Tidak dapat menutup kasir.');
      return { ok: true, data: data as ShiftReport };
    } catch (err) {
      return fail(err, 'Tidak dapat menutup kasir. Periksa koneksi internet.');
    }
  },

  async receiveDeposit(depositId: string): Promise<Result<true>> {
    try {
      const { error } = await supabase.rpc('receive_deposit', { p_deposit_id: depositId });
      if (error) return fail(error, 'Tidak dapat menandai setoran.');
      return { ok: true, data: true };
    } catch (err) {
      return fail(err, 'Tidak dapat menandai setoran. Periksa koneksi internet.');
    }
  },

  async history(outletId: string, limit = 30): Promise<Result<ShiftListRow[]>> {
    try {
      const { data, error } = await supabase
        .from('cash_shifts')
        .select('id, status, opened_at, closed_at, opening_cash, expected_cash, counted_cash, difference')
        .eq('outlet_id', outletId)
        .order('opened_at', { ascending: false })
        .limit(limit);
      if (error) return fail(error, 'Tidak dapat memuat riwayat shift.');
      return { ok: true, data: (data as ShiftListRow[]) || [] };
    } catch (err) {
      return fail(err, 'Tidak dapat memuat riwayat shift. Periksa koneksi internet.');
    }
  },

  /** Teks struk untuk WhatsApp. */
  slipText(r: ShiftReport, outletName: string): string {
    const body = slipLines(r)
      .map((l) => {
        if (l === null) return '--------------------------------';
        if ('heading' in l) return `*${l.heading}*`;
        return l.bold ? `*${l.label} : ${l.value}*` : `${l.label} : ${l.value}`;
      })
      .join('\n');
    return `💈 *LAPORAN TUTUP KASIR*\n*${outletName}*\n--------------------------------\n${body}\n--------------------------------\nBarberEase POS`;
  },

  /** HTML struk untuk printer thermal 58/80 mm. */
  slipHtml(r: ShiftReport, outletName: string, paperSize: string | null): string {
    const maxWidth = paperSize === '80mm' ? '300px' : '220px';
    const fontSize = paperSize === '80mm' ? '12px' : '10px';
    const rows = slipLines(r)
      .map((l) => {
        if (l === null) return '<tr><td colspan="2"><div class="line"></div></td></tr>';
        if ('heading' in l) return `<tr><td colspan="2" class="b">${esc(l.heading)}</td></tr>`;
        return `<tr${l.bold ? ' class="b"' : ''}><td>${esc(l.label)}</td><td class="r">${esc(l.value)}</td></tr>`;
      })
      .join('');
    return `<html><head><meta charset="utf-8"/><style>body{font-family:monospace;font-size:${fontSize};padding:8px;max-width:${maxWidth};margin:0 auto}h2,h3{text-align:center;margin:4px 0}.line{border-top:1px dashed #000;margin:5px 0}table{width:100%;border-collapse:collapse}td{padding:1px 0;vertical-align:top}.r{text-align:right;white-space:nowrap}.b td,.b{font-weight:bold}.sign{display:flex;justify-content:space-between;margin-top:34px}</style></head><body><h2>${esc(outletName)}</h2><h3>LAPORAN TUTUP KASIR</h3><div class="line"></div><table>${rows}</table><div class="line"></div><div class="sign"><span>( Kasir )</span><span>( Owner )</span></div></body></html>`;
  },

  async print(r: ShiftReport, outletName: string): Promise<Result<true>> {
    try {
      if (await printerService.isReady()) {
        await printerService.printSlip(outletName, 'LAPORAN TUTUP KASIR', slipLines(r), ['( Kasir )      ( Owner )']);
        return { ok: true, data: true };
      }
      const paperSize = await AsyncStorage.getItem('@barberease_printer_paper_size');
      const html = this.slipHtml(r, outletName, paperSize);
      if (Platform.OS === 'web') {
        await printHtmlOnWeb(html);
      } else {
        const { uri } = await Print.printToFileAsync({ html });
        await Sharing.shareAsync(uri, { UTI: '.pdf', mimeType: 'application/pdf' });
      }
      return { ok: true, data: true };
    } catch (err) {
      return fail(err, 'Gagal mencetak struk tutup kasir.');
    }
  },
};
