import { Platform } from 'react-native';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { supabase } from '../config/supabase';
import { printHtmlOnWeb } from '../utils/printHtml';
import type { Payslip } from '../types';

// Penggajian (migrasi 20261218): gaji bulanan atau harian, prorata, uang makan per hari hadir,
// BPJS dan PPh 21 sebagai persen pilihan, dan kasbon yang dipotong server saat slip dibuat.
// Hitungannya ada di computePayroll; server hanya menjumlahkan dan memotong kasbon.

export type PayType = 'monthly' | 'daily';

export interface PaySettings {
  pay_type: PayType;
  daily_rate: number;
  meal_allowance: number;
  bpjs_pct: number;
  pph21_pct: number;
  /** Tanggal mulai/berakhir kerja (TTTT-BB-HH) untuk prorata; kosong bila tidak diisi. */
  start_date: string;
  end_date: string;
}

export interface PayrollInput {
  periodStart: string;
  periodEnd: string;
  basicSalary: number;
  commission: number;
  daysPresent: number;
  extraAllowance: number;
  otherDeduction: number;
  settings: PaySettings;
}

export interface PayrollLine {
  label: string;
  amount: number;
}

export interface PayrollResult {
  periodDays: number;
  activeDays: number;
  basePay: number;
  mealAllowance: number;
  allowances: number;
  bpjs: number;
  pph21: number;
  deductions: number;
  /** Pendapatan sebelum potongan. */
  gross: number;
  /** Gaji sesudah potongan, sebelum kasbon. */
  net: number;
  earnings: PayrollLine[];
  cuts: PayrollLine[];
}

export interface CashAdvance {
  id: string;
  profile_id: string;
  amount: number;
  remaining: number;
  advance_date: string;
  notes: string | null;
}

export const DEFAULT_PAY_SETTINGS: PaySettings = {
  pay_type: 'monthly', daily_rate: 0, meal_allowance: 0, bpjs_pct: 0, pph21_pct: 0, start_date: '', end_date: '',
};

const DAY_MS = 86400000;
const dayNumber = (ymd: string) => Math.round(Date.parse(`${ymd}T00:00:00Z`) / DAY_MS);
const pad = (n: number) => String(n).padStart(2, '0');

/** Tanggal lokal sebagai TTTT-BB-HH (toISOString menggeser tanggal di zona WIB). */
export const toYMD = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Hari pertama dan terakhir bulan dari tanggal yang diberikan. */
export function monthRange(d: Date): { start: string; end: string } {
  return {
    start: toYMD(new Date(d.getFullYear(), d.getMonth(), 1)),
    end: toYMD(new Date(d.getFullYear(), d.getMonth() + 1, 0)),
  };
}

export const isValidPeriod = (start: string, end: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(start) && /^\d{4}-\d{2}-\d{2}$/.test(end)
  && !Number.isNaN(dayNumber(start)) && !Number.isNaN(dayNumber(end)) && end >= start;

/** Jumlah hari periode dan hari karyawan aktif bekerja di dalamnya. */
export function activeDaysInPeriod(periodStart: string, periodEnd: string, startDate: string, endDate: string) {
  const periodDays = dayNumber(periodEnd) - dayNumber(periodStart) + 1;
  const from = startDate && startDate > periodStart ? startDate : periodStart;
  const to = endDate && endDate < periodEnd ? endDate : periodEnd;
  const activeDays = Math.max(0, dayNumber(to) - dayNumber(from) + 1);
  return { periodDays, activeDays };
}

const money = (n: number) => Math.max(0, Math.round(Number.isFinite(n) ? n : 0));

export function computePayroll(input: PayrollInput): PayrollResult {
  const { settings } = input;
  const { periodDays, activeDays } = activeDaysInPeriod(
    input.periodStart, input.periodEnd, settings.start_date, settings.end_date,
  );
  const days = Math.max(0, Math.floor(input.daysPresent || 0));
  const prorated = settings.pay_type === 'monthly' && activeDays < periodDays;

  const basePay = settings.pay_type === 'daily'
    ? money(settings.daily_rate * days)
    : money(periodDays > 0 ? (input.basicSalary * activeDays) / periodDays : 0);
  const mealAllowance = money(settings.meal_allowance * days);
  const commission = money(input.commission);
  const extra = money(input.extraAllowance);
  const gross = basePay + commission + mealAllowance + extra;

  const bpjs = money((basePay * settings.bpjs_pct) / 100);
  const pph21 = money((gross * settings.pph21_pct) / 100);
  const other = money(input.otherDeduction);
  const deductions = bpjs + pph21 + other;

  const earnings: PayrollLine[] = [
    {
      label: settings.pay_type === 'daily'
        ? `Gaji harian (${days} hari)`
        : prorated ? `Gaji pokok (prorata ${activeDays}/${periodDays} hari)` : 'Gaji pokok',
      amount: basePay,
    },
    { label: 'Komisi', amount: commission },
    { label: `Uang makan (${days} hari)`, amount: mealAllowance },
    { label: 'Tunjangan lain', amount: extra },
  ].filter((line, index) => index === 0 || line.amount > 0);

  const cuts: PayrollLine[] = [
    { label: `BPJS (${settings.bpjs_pct}%)`, amount: bpjs },
    { label: `PPh 21 (${settings.pph21_pct}%)`, amount: pph21 },
    { label: 'Potongan lain', amount: other },
  ].filter((line) => line.amount > 0);

  return {
    periodDays, activeDays, basePay, mealAllowance, allowances: mealAllowance + extra,
    bpjs, pph21, deductions, gross, net: Math.max(0, gross - deductions), earnings, cuts,
  };
}

/** Kasbon yang dipotong: sebanyak sisa kasbon, tapi tidak melebihi gaji sesudah potongan. */
export const maxAdvanceDeduction = (net: number, outstanding: number) => Math.max(0, Math.min(net, outstanding));

const rupiah = (n: number) => `Rp${Math.round(n).toLocaleString('id-ID')}`;
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const longDate = (ymd: string) =>
  new Date(`${ymd}T00:00:00`).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });

interface StoredBreakdown {
  earnings?: PayrollLine[];
  cuts?: PayrollLine[];
}

/** Baris pendapatan dan potongan sebuah slip; slip lama tanpa rincian memakai kolom dasarnya. */
export function payslipLines(slip: Payslip): { earnings: PayrollLine[]; cuts: PayrollLine[] } {
  const stored = (slip.breakdown || null) as StoredBreakdown | null;
  const advance = Number(slip.advance_deduction || 0);
  if (stored?.earnings?.length) {
    return {
      earnings: stored.earnings,
      cuts: [...(stored.cuts || []), ...(advance > 0 ? [{ label: 'Potongan kasbon', amount: advance }] : [])],
    };
  }
  return {
    earnings: [
      { label: 'Gaji pokok', amount: Number(slip.basic_salary) },
      { label: 'Komisi', amount: Number(slip.total_commission) },
      { label: 'Tunjangan', amount: Number(slip.allowances) },
    ].filter((line, index) => index === 0 || line.amount > 0),
    cuts: Number(slip.deductions) > 0 ? [{ label: 'Potongan', amount: Number(slip.deductions) }] : [],
  };
}

export function payslipHtml(slip: Payslip, outletName: string): string {
  const { earnings, cuts } = payslipLines(slip);
  const rows = (lines: PayrollLine[], sign: string) => lines
    .map((l) => `<tr><td>${esc(l.label)}</td><td class="n">${sign}${rupiah(l.amount)}</td></tr>`).join('');
  return `<html><head><meta charset="utf-8"/><style>
body{font-family:Helvetica,Arial,sans-serif;font-size:13px;color:#111;padding:28px;max-width:560px;margin:0 auto}
h1{font-size:18px;margin:0}h2{font-size:12px;letter-spacing:.08em;color:#555;margin:22px 0 6px}
table{width:100%;border-collapse:collapse}td{padding:6px 0;border-bottom:1px solid #e5e5e5}
.n{text-align:right;font-variant-numeric:tabular-nums}.muted{color:#555}
.total td{border-top:2px solid #111;border-bottom:0;font-weight:700;font-size:15px;padding-top:10px}
.sign{margin-top:44px;display:flex;justify-content:space-between}.sign div{width:42%;text-align:center;border-top:1px solid #111;padding-top:6px}
</style></head><body>
<h1>${esc(outletName)}</h1><div class="muted">Slip Gaji</div>
<table style="margin-top:16px">
<tr><td class="muted">Nama</td><td class="n">${esc(slip.user?.name || 'Karyawan')}</td></tr>
<tr><td class="muted">Periode</td><td class="n">${longDate(slip.period_start)} - ${longDate(slip.period_end)}</td></tr>
<tr><td class="muted">Status</td><td class="n">${slip.payment_status === 'paid' ? `Dibayar${slip.paid_at ? ` ${longDate(toYMD(new Date(slip.paid_at)))}` : ''}` : 'Belum dibayar'}</td></tr>
</table>
<h2>PENDAPATAN</h2><table>${rows(earnings, '')}</table>
${cuts.length ? `<h2>POTONGAN</h2><table>${rows(cuts, '-')}</table>` : ''}
<table style="margin-top:14px"><tr class="total"><td>Gaji bersih</td><td class="n">${rupiah(Number(slip.net_salary))}</td></tr></table>
<div class="sign"><div>Karyawan</div><div>Pemilik</div></div>
</body></html>`;
}

const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);

export const payrollService = {
  /** Benar bila tabel kasbon sudah ada (migrasi sudah dijalankan). */
  async isAvailable(): Promise<boolean> {
    const { error } = await supabase.from('cash_advances').select('id').limit(1);
    return !error;
  },

  async getSettings(profileId: string): Promise<PaySettings> {
    const { data, error } = await supabase
      .from('employee_profiles')
      .select('pay_type, daily_rate, meal_allowance, bpjs_pct, pph21_pct, start_date, end_date')
      .eq('profile_id', profileId)
      .maybeSingle();
    if (error) throw error;
    if (!data) return { ...DEFAULT_PAY_SETTINGS };
    return {
      pay_type: data.pay_type === 'daily' ? 'daily' : 'monthly',
      daily_rate: num(data.daily_rate),
      meal_allowance: num(data.meal_allowance),
      bpjs_pct: num(data.bpjs_pct),
      pph21_pct: num(data.pph21_pct),
      start_date: data.start_date || '',
      end_date: data.end_date || '',
    };
  },

  /** Menyimpan pengaturan gaji supaya slip berikutnya terisi sama. Data kepegawaian lain tidak berubah. */
  async saveSettings(outletId: string, profileId: string, s: PaySettings): Promise<void> {
    const { error } = await supabase.from('employee_profiles').upsert({
      profile_id: profileId,
      outlet_id: outletId,
      pay_type: s.pay_type,
      daily_rate: s.daily_rate,
      meal_allowance: s.meal_allowance,
      bpjs_pct: s.bpjs_pct,
      pph21_pct: s.pph21_pct,
    }, { onConflict: 'profile_id' });
    if (error) throw error;
  },

  /** Hari hadir (termasuk terlambat) dalam periode. */
  async daysPresent(profileId: string, start: string, end: string): Promise<number> {
    const { count, error } = await supabase
      .from('attendance')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', profileId)
      .in('status', ['present', 'late'])
      .gte('date', start)
      .lte('date', end);
    if (error) throw error;
    return count || 0;
  },

  /** Komisi dari transaksi sukses dalam periode, dengan batas hari menurut WIB. */
  async commission(profileId: string, start: string, end: string): Promise<number> {
    const { data, error } = await supabase
      .from('transaction_items')
      .select('commission_amount, transaction:transactions!inner(status, created_at)')
      .eq('employee_id', profileId)
      .eq('transaction.status', 'success')
      .gte('transaction.created_at', `${start}T00:00:00+07:00`)
      .lte('transaction.created_at', `${end}T23:59:59.999+07:00`);
    if (error) throw error;
    return (data || []).reduce((sum, row) => sum + num(row.commission_amount), 0);
  },

  async advances(outletId: string): Promise<CashAdvance[]> {
    const { data, error } = await supabase
      .from('cash_advances')
      .select('id, profile_id, amount, remaining, advance_date, notes')
      .eq('outlet_id', outletId)
      .order('advance_date', { ascending: false })
      .limit(200);
    if (error) throw error;
    return ((data || []) as CashAdvance[]).map((a) => ({ ...a, amount: num(a.amount), remaining: num(a.remaining) }));
  },

  async addAdvance(outletId: string, profileId: string, amount: number, date: string, notes: string): Promise<void> {
    const { error } = await supabase.from('cash_advances').insert({
      outlet_id: outletId, profile_id: profileId, amount, remaining: amount, advance_date: date, notes: notes.trim() || null,
    });
    if (error) throw error;
  },

  async removeAdvance(id: string): Promise<void> {
    const { data, error } = await supabase.from('cash_advances').delete().eq('id', id).select('id');
    if (error) throw error;
    if (!data || data.length === 0) throw new Error('Kasbon yang sudah dipotong dari slip tidak bisa dihapus.');
  },

  async createPayslip(args: {
    profileId: string; periodStart: string; periodEnd: string; result: PayrollResult;
    commission: number; advanceDeduction: number; daysPresent: number; settings: PaySettings;
  }): Promise<{ advance_deduction: number; net_salary: number }> {
    const { result } = args;
    const { data, error } = await supabase.rpc('create_payslip', {
      p_user_id: args.profileId,
      p_period_start: args.periodStart,
      p_period_end: args.periodEnd,
      p_basic_salary: result.basePay,
      p_total_commission: Math.round(args.commission),
      p_allowances: result.allowances,
      p_deductions: result.deductions,
      p_advance_deduction: args.advanceDeduction,
      p_breakdown: {
        pay_type: args.settings.pay_type,
        days_present: args.daysPresent,
        period_days: result.periodDays,
        active_days: result.activeDays,
        earnings: result.earnings,
        cuts: result.cuts,
      },
    });
    if (error) throw error;
    return { advance_deduction: num(data?.advance_deduction), net_salary: num(data?.net_salary) };
  },

  /** PDF untuk dibagikan (HP/tablet) atau dialog cetak (web/desktop). */
  async printPayslip(slip: Payslip, outletName: string): Promise<void> {
    const html = payslipHtml(slip, outletName);
    if (Platform.OS === 'web') {
      await printHtmlOnWeb(html);
      return;
    }
    const { uri } = await Print.printToFileAsync({ html });
    await Sharing.shareAsync(uri, { UTI: '.pdf', mimeType: 'application/pdf' });
  },
};
