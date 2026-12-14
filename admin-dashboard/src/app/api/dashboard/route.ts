import { NextRequest, NextResponse } from 'next/server';
import { verifySession } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase-admin';
import { dayRange, jakartaDay, jakartaDaysAgo, jakartaDayStart } from '@/lib/jakarta';
import { loadAudit } from '@/lib/audit';
import { loadAuthStates, type AuthState } from '@/lib/auth-users';
import { mapTxRow, TX_LIST_SELECT } from '@/lib/tx';
import type { DashboardStats, MergedAuditEntry } from '@/types';

export const dynamic = 'force-dynamic';

const RANGES = [7, 30, 90];

export async function GET(req: NextRequest) {
  const session = await verifySession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const requested = Number(req.nextUrl.searchParams.get('range'));
  const days = RANGES.includes(requested) ? requested : 30;

  const supabase = createAdminClient();
  const today = jakartaDay(Date.now());
  const from = jakartaDaysAgo(days - 1);
  const prevFrom = jakartaDaysAgo(days * 2 - 1);
  const idleSince = jakartaDayStart(jakartaDaysAgo(29));

  const [txs, outlets, bookings, recentTx, idleTx, audit, authStates] = await Promise.all([
    // Periode ini + periode sebelumnya yang sama panjang, untuk perbandingan.
    supabase
      .from('transactions')
      .select('outlet_id, total_amount, status, payment_method, created_at')
      .gte('created_at', jakartaDayStart(prevFrom))
      .limit(50000),
    supabase.from('outlets').select('id, name'),
    supabase.from('bookings').select('*', { count: 'exact', head: true }).eq('status', 'pending'),
    supabase.from('transactions').select(TX_LIST_SELECT).order('created_at', { ascending: false }).limit(6),
    supabase.from('transactions').select('outlet_id').gte('created_at', idleSince).neq('status', 'cancelled').limit(50000),
    loadAudit(supabase, {}, 6).catch(() => ({ rows: [] as MergedAuditEntry[], total: 0 })),
    loadAuthStates(supabase).catch(() => new Map<string, AuthState>()),
  ]);

  if (txs.error || outlets.error) {
    return NextResponse.json({ error: (txs.error || outlets.error)!.message }, { status: 500 });
  }

  const outletNames = new Map((outlets.data || []).map((o) => [String(o.id), String(o.name || 'Tanpa nama')]));
  const daily = new Map(dayRange(from, today).map((d) => [d, { amount: 0, count: 0 }]));
  const byOutlet = new Map<string, { revenue: number; count: number }>();
  const byPayment = new Map<string, { amount: number; count: number }>();
  const stats = { revenue: 0, revenue_prev: 0, transactions: 0, transactions_prev: 0, cancelled_count: 0, cancelled_amount: 0 };
  const todayStats = { revenue: 0, transactions: 0 };

  for (const tx of txs.data || []) {
    const day = jakartaDay(String(tx.created_at));
    const amount = Number(tx.total_amount) || 0;
    const inPeriod = day >= from;
    if (tx.status === 'cancelled') {
      if (inPeriod) {
        stats.cancelled_count++;
        stats.cancelled_amount += amount;
      }
      continue;
    }
    if (!inPeriod) {
      stats.revenue_prev += amount;
      stats.transactions_prev++;
      continue;
    }
    stats.revenue += amount;
    stats.transactions++;
    const bucket = daily.get(day);
    if (bucket) {
      bucket.amount += amount;
      bucket.count++;
    }
    if (day === today) {
      todayStats.revenue += amount;
      todayStats.transactions++;
    }
    const outletId = String(tx.outlet_id || '');
    const o = byOutlet.get(outletId) || { revenue: 0, count: 0 };
    o.revenue += amount;
    o.count++;
    byOutlet.set(outletId, o);
    const method = String(tx.payment_method || 'cash');
    const p = byPayment.get(method) || { amount: 0, count: 0 };
    p.amount += amount;
    p.count++;
    byPayment.set(method, p);
  }

  const activeOutlets = new Set((idleTx.data || []).map((t) => String(t.outlet_id)));

  const result: DashboardStats = {
    range_days: days,
    from,
    to: today,
    ...stats,
    today: todayStats,
    by_payment: [...byPayment.entries()].map(([method, v]) => ({ method, ...v })).sort((a, b) => b.amount - a.amount),
    daily: [...daily.entries()].map(([date, v]) => ({ date, ...v })),
    by_outlet: [...byOutlet.entries()]
      .map(([id, v]) => ({ id, name: outletNames.get(id) || 'Outlet terhapus', ...v }))
      .sort((a, b) => b.revenue - a.revenue),
    outlets_total: outletNames.size,
    outlets_idle: [...outletNames.keys()].filter((id) => !activeOutlets.has(id)).length,
    bookings_pending: bookings.count || 0,
    accounts_disabled: [...authStates.values()].filter((s) => s.disabled).length,
    recent_transactions: (recentTx.data || []).map((tx) => mapTxRow(tx as Record<string, unknown>)),
    recent_activity: audit.rows.slice(0, 6),
  };

  return NextResponse.json(result);
}
