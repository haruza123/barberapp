'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ArrowDownRight, ArrowUpRight, ChevronRight } from 'lucide-react';
import { PageHeader } from '@/components/page-header';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { TxStatusBadge } from '@/components/status-badge';
import { cn, formatCompact, formatCurrency, formatDate, formatDayLabel, formatNumber, formatRelative, shortId } from '@/lib/utils';
import { actionLabel, paymentLabel } from '@/lib/labels';
import type { DashboardStats } from '@/types';

const RANGES = [7, 30, 90];

function Panel({ title, action, className, children }: { title: string; action?: React.ReactNode; className?: string; children: React.ReactNode }) {
  return (
    <section className={cn('rounded-lg border bg-card', className)}>
      <div className="flex items-center justify-between gap-4 px-5 pt-4">
        <h2 className="text-sm font-semibold">{title}</h2>
        {action}
      </div>
      <div className="px-5 pb-5 pt-3">{children}</div>
    </section>
  );
}

function MoreLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="inline-flex items-center gap-0.5 rounded text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
      {children} <ChevronRight className="size-4" aria-hidden />
    </Link>
  );
}

function ChartTooltip({ active, payload }: { active?: boolean; payload?: { payload: { date: string; amount: number; count: number } }[] }) {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  return (
    <div className="rounded-md border bg-popover px-3 py-2 text-sm shadow-md">
      <p className="text-xs text-muted-foreground">{formatDayLabel(d.date)}</p>
      <p className="font-mono font-semibold">{formatCurrency(d.amount)}</p>
      <p className="text-xs text-muted-foreground">{formatNumber(d.count)} transaksi</p>
    </div>
  );
}

function Figure({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 truncate font-mono text-lg font-semibold">{value}</dd>
      {note && <dd className="truncate text-xs text-muted-foreground">{note}</dd>}
    </div>
  );
}

export default function DashboardPage() {
  const [range, setRange] = useState(30);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{ key: string; stats: DashboardStats | null; error: string | null }>();
  const key = `${range}:${attempt}`;

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/dashboard?range=${range}`, { signal: controller.signal })
      .then(async (r) => {
        if (!r.ok) throw new Error((await r.json().catch(() => null))?.error || `HTTP ${r.status}`);
        return r.json();
      })
      .then((stats) => setState({ key, stats, error: null }))
      .catch((e) => {
        if (!controller.signal.aborted) setState({ key, stats: null, error: e.message });
      });
    return () => controller.abort();
  }, [key, range]);

  const loading = state?.key !== key;
  const stats = loading ? null : state.stats;
  const error = loading ? null : state.error;

  const header = (
    <PageHeader
      title="Ringkasan"
      description={stats ? `Semua outlet, ${formatDayLabel(stats.from)} sampai ${formatDayLabel(stats.to)} (WIB).` : 'Omzet dan aktivitas semua outlet.'}
    >
      <div role="group" aria-label="Rentang waktu" className="flex rounded-lg border bg-card p-0.5">
        {RANGES.map((days) => (
          <button
            key={days}
            type="button"
            aria-pressed={range === days}
            onClick={() => setRange(days)}
            className={cn(
              'h-8 rounded-md px-3 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
              range === days ? 'bg-primary font-medium text-primary-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground'
            )}
          >
            {days} hari
          </button>
        ))}
      </div>
    </PageHeader>
  );

  if (loading) {
    return (
      <div aria-busy>
        {header}
        <span className="sr-only">Memuat ringkasan…</span>
        <div className="grid gap-4 lg:grid-cols-3">
          <Skeleton className="h-96 rounded-lg lg:col-span-2" />
          <Skeleton className="h-96 rounded-lg" />
          <Skeleton className="h-56 rounded-lg lg:col-span-3" />
        </div>
      </div>
    );
  }

  if (!stats) {
    return (
      <div>
        {header}
        <div className="rounded-lg border bg-card px-6 py-14 text-center">
          <p className="font-medium">Ringkasan gagal dimuat</p>
          <p className="mt-1 text-sm text-muted-foreground">{error || 'Server tidak merespons.'}</p>
          <Button variant="outline" className="mt-4" onClick={() => setAttempt((n) => n + 1)}>
            Coba lagi
          </Button>
        </div>
      </div>
    );
  }

  const days = stats.range_days;
  const hasSales = stats.transactions > 0;
  const change = stats.revenue_prev > 0 ? ((stats.revenue - stats.revenue_prev) / stats.revenue_prev) * 100 : null;
  const average = hasSales ? stats.revenue / stats.transactions : 0;
  const topOutletRevenue = stats.by_outlet[0]?.revenue || 0;
  const lastTx = stats.recent_transactions[0];

  const attention: { text: string; href?: string }[] = [];
  if (stats.cancelled_count > 0) {
    attention.push({
      text: `${formatNumber(stats.cancelled_count)} transaksi dibatalkan dalam ${days} hari terakhir, senilai ${formatCurrency(stats.cancelled_amount)}`,
      href: `/transactions?status=cancelled&dateFrom=${stats.from}`,
    });
  }
  if (stats.outlets_idle > 0) {
    attention.push({
      text: `${formatNumber(stats.outlets_idle)} dari ${formatNumber(stats.outlets_total)} outlet tanpa transaksi dalam 30 hari terakhir`,
      href: '/outlets?activity=idle',
    });
  }
  if (stats.accounts_disabled > 0) {
    attention.push({ text: `${formatNumber(stats.accounts_disabled)} akun sedang nonaktif`, href: '/users?status=disabled' });
  }
  if (stats.bookings_pending > 0) {
    attention.push({ text: `${formatNumber(stats.bookings_pending)} booking menunggu konfirmasi outlet` });
  }

  return (
    <div>
      {header}

      <div className="grid gap-4 lg:grid-cols-3">
        <section className="rounded-lg border bg-card p-5 lg:col-span-2">
          <h2 className="text-sm text-muted-foreground">Omzet {days} hari terakhir</h2>
          <p className="mt-1 font-mono text-3xl font-semibold tracking-tight sm:text-4xl">{formatCurrency(stats.revenue)}</p>
          <p className="mt-1.5 flex flex-wrap items-center gap-x-1.5 text-sm text-muted-foreground">
            {change === null ? (
              `Tidak ada omzet di ${days} hari sebelumnya untuk dibandingkan.`
            ) : (
              <>
                <span className={cn('inline-flex items-center gap-0.5 font-medium', change >= 0 ? 'text-success-ink' : 'text-danger-ink')}>
                  {change >= 0 ? <ArrowUpRight className="size-4" aria-hidden /> : <ArrowDownRight className="size-4" aria-hidden />}
                  {change >= 0 ? 'Naik' : 'Turun'} {Math.abs(change).toLocaleString('id-ID', { maximumFractionDigits: 1 })}%
                </span>
                dari {days} hari sebelumnya ({formatCurrency(stats.revenue_prev)})
              </>
            )}
          </p>

          {hasSales ? (
            <div className="mt-5 h-56" role="img" aria-label={`Grafik omzet per hari selama ${days} hari terakhir`}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={stats.daily} margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
                  <CartesianGrid vertical={false} stroke="var(--border)" />
                  <XAxis
                    dataKey="date"
                    tickFormatter={formatDayLabel}
                    tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }}
                    tickLine={false}
                    axisLine={{ stroke: 'var(--border)' }}
                    minTickGap={24}
                  />
                  <YAxis
                    tickFormatter={formatCompact}
                    tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }}
                    tickLine={false}
                    axisLine={false}
                    width={52}
                  />
                  <Tooltip content={<ChartTooltip />} cursor={{ fill: 'var(--muted)' }} />
                  <Bar dataKey="amount" fill="var(--chart-1)" radius={[3, 3, 0, 0]} maxBarSize={36} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="mt-5 flex h-56 flex-col items-center justify-center rounded-md bg-muted/60 px-6 text-center">
              <p className="font-medium">Tidak ada transaksi dalam {days} hari terakhir</p>
              <p className="mt-1 text-sm text-muted-foreground">
                {lastTx?.created_at ? `Transaksi terakhir tercatat ${formatDate(lastTx.created_at)} di ${lastTx.outlet_name}.` : 'Belum ada outlet yang mencatat transaksi.'}
              </p>
              {days < 90 && lastTx && (
                <Button variant="outline" className="mt-4 bg-card" onClick={() => setRange(90)}>
                  Lihat 90 hari
                </Button>
              )}
            </div>
          )}

          <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-4 border-t pt-4 sm:grid-cols-4">
            <Figure label="Transaksi" value={formatNumber(stats.transactions)} note={stats.transactions_prev > 0 ? `${formatNumber(stats.transactions_prev)} di periode sebelumnya` : undefined} />
            <Figure label="Rata-rata per transaksi" value={hasSales ? formatCurrency(average) : '-'} />
            <Figure label="Hari ini" value={formatCurrency(stats.today.revenue)} note={`${formatNumber(stats.today.transactions)} transaksi`} />
            <Figure
              label="Metode terbanyak"
              value={stats.by_payment[0] ? paymentLabel(stats.by_payment[0].method) : '-'}
              note={stats.by_payment[0] ? `${Math.round((stats.by_payment[0].amount / stats.revenue) * 100)}% dari omzet` : undefined}
            />
          </dl>
        </section>

        <Panel title="Perlu perhatian">
          {attention.length === 0 ? (
            <p className="text-sm text-muted-foreground">Tidak ada yang perlu ditindak: tidak ada pembatalan, outlet diam, atau akun nonaktif.</p>
          ) : (
            <ul className="-mx-2 divide-y">
              {attention.map((item) => (
                <li key={item.text}>
                  {item.href ? (
                    <Link
                      href={item.href}
                      className="flex min-h-11 items-center justify-between gap-3 rounded-md px-2 py-2.5 text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span>{item.text}</span>
                      <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                    </Link>
                  ) : (
                    <p className="px-2 py-2.5 text-sm">{item.text}</p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title={`Omzet per outlet, ${days} hari`} action={<MoreLink href="/outlets">Semua outlet</MoreLink>} className="lg:col-span-2">
          {stats.by_outlet.length === 0 ? (
            <p className="text-sm text-muted-foreground">Belum ada outlet yang bertransaksi di rentang ini.</p>
          ) : (
            <ol className="space-y-3">
              {stats.by_outlet.slice(0, 6).map((outlet) => (
                <li key={outlet.id}>
                  <div className="flex items-baseline justify-between gap-4 text-sm">
                    <span className="min-w-0 truncate font-medium">{outlet.name}</span>
                    <span className="shrink-0 font-mono">
                      {formatCurrency(outlet.revenue)}
                      <span className="ml-2 font-sans text-xs text-muted-foreground">{formatNumber(outlet.count)} transaksi</span>
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 rounded-full bg-muted" aria-hidden>
                    <div className="h-full rounded-full bg-foreground/70" style={{ width: `${topOutletRevenue ? Math.max(2, (outlet.revenue / topOutletRevenue) * 100) : 0}%` }} />
                  </div>
                </li>
              ))}
            </ol>
          )}
        </Panel>

        <Panel title="Aktivitas terakhir" action={<MoreLink href="/audit-log">Audit log</MoreLink>}>
          {stats.recent_activity.length === 0 ? (
            <p className="text-sm text-muted-foreground">Belum ada aktivitas tercatat. Buka/tutup kasir dan tindakan admin akan muncul di sini.</p>
          ) : (
            <ul className="space-y-3">
              {stats.recent_activity.map((entry) => (
                <li key={`${entry.source}-${entry.id}`} className="text-sm">
                  <p className="font-medium">{actionLabel(entry.action)}</p>
                  <p className="text-xs text-muted-foreground">
                    {entry.user_name || 'Tidak diketahui'}
                    {entry.outlet_name ? ` · ${entry.outlet_name}` : entry.source === 'admin' ? ' · admin' : ''} · {formatRelative(entry.created_at)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Transaksi terakhir" action={<MoreLink href="/transactions">Semua transaksi</MoreLink>} className="lg:col-span-3">
          {stats.recent_transactions.length === 0 ? (
            <p className="text-sm text-muted-foreground">Belum ada transaksi. Transaksi dari kasir outlet akan muncul di sini.</p>
          ) : (
            <div className="-mx-5 overflow-x-auto">
              <table className="w-full min-w-[40rem] text-sm">
                <thead>
                  <tr className="border-b text-left text-xs text-muted-foreground">
                    <th className="px-5 py-2 font-medium">Waktu</th>
                    <th className="px-3 py-2 font-medium">Outlet</th>
                    <th className="px-3 py-2 font-medium">Kasir</th>
                    <th className="px-3 py-2 font-medium">Status</th>
                    <th className="px-5 py-2 text-right font-medium">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {stats.recent_transactions.map((tx) => (
                    <tr key={tx.id} className="border-b last:border-0">
                      <td className="whitespace-nowrap px-5 py-2.5">
                        {formatDate(tx.created_at)}
                        <span className="ml-2 font-mono text-xs text-muted-foreground">{shortId(tx.id)}</span>
                      </td>
                      <td className="px-3 py-2.5">{tx.outlet_name}</td>
                      <td className="px-3 py-2.5">{tx.cashier_name || '-'}</td>
                      <td className="px-3 py-2.5">
                        <TxStatusBadge status={tx.status} />
                      </td>
                      <td className="px-5 py-2.5 text-right font-mono">{formatCurrency(tx.total_amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}
