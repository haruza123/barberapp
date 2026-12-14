import { NextRequest, NextResponse } from 'next/server';
import { verifySession } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase-admin';
import { isDay, jakartaDay, jakartaDayEnd, jakartaDayStart } from '@/lib/jakarta';
import { isUuid, pageParams, uuidPrefixRange } from '@/lib/params';
import { csvResponse, CSV_MAX_ROWS, toCsv } from '@/lib/csv';
import { mapTxRow, TX_LIST_SELECT } from '@/lib/tx';
import { formatDate } from '@/lib/utils';
import { paymentLabel, TX_STATUS_LABEL } from '@/lib/labels';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const session = await verifySession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const url = req.nextUrl;
  const { page, pageSize } = pageParams(url);
  const search = (url.searchParams.get('search') || '').trim();
  const status = url.searchParams.get('status') || '';
  const outlet = url.searchParams.get('outlet') || '';
  const method = url.searchParams.get('method') || '';
  const dateFrom = url.searchParams.get('dateFrom') || '';
  const dateTo = url.searchParams.get('dateTo') || '';
  const asCsv = url.searchParams.get('format') === 'csv';

  // Pencarian memakai potongan awal ID transaksi. Teks yang bukan ID tidak cocok dengan apa pun.
  const idRange = search ? uuidPrefixRange(search) : null;
  if (search && !idRange) {
    if (asCsv) return csvResponse('', `transaksi-${jakartaDay(Date.now())}.csv`);
    return NextResponse.json({ data: [], total: 0, summary: { revenue: 0, success: 0, cancelled: 0 } });
  }

  const supabase = createAdminClient();

  // Filter yang sama dipakai untuk daftar, ringkasan, dan unduhan.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const applyFilters = <Q extends { eq: any; gte: any; lte: any }>(query: Q): Q => {
    let q = query;
    if (status) q = q.eq('status', status);
    if (outlet && isUuid(outlet)) q = q.eq('outlet_id', outlet);
    if (method) q = q.eq('payment_method', method);
    if (isDay(dateFrom)) q = q.gte('created_at', jakartaDayStart(dateFrom));
    if (isDay(dateTo)) q = q.lte('created_at', jakartaDayEnd(dateTo));
    if (idRange) q = q.gte('id', idRange.from).lte('id', idRange.to);
    return q;
  };

  if (asCsv) {
    const { data, error } = await applyFilters(
      supabase.from('transactions').select(TX_LIST_SELECT).order('created_at', { ascending: false }).limit(CSV_MAX_ROWS)
    );
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    const rows = (data || []).map((tx) => mapTxRow(tx as Record<string, unknown>));
    const csv = toCsv(rows, [
      { header: 'ID', value: (r) => r.id },
      { header: 'Waktu (WIB)', value: (r) => formatDate(r.created_at) },
      { header: 'Outlet', value: (r) => r.outlet_name },
      { header: 'Kasir', value: (r) => r.cashier_name },
      { header: 'Pelanggan', value: (r) => r.customer_name || 'Walk-in' },
      { header: 'Metode', value: (r) => paymentLabel(r.payment_method) },
      { header: 'Diskon', value: (r) => r.discount },
      { header: 'Total', value: (r) => r.total_amount },
      { header: 'Status', value: (r) => TX_STATUS_LABEL[r.status] ?? r.status },
    ]);
    return csvResponse(csv, `transaksi-${jakartaDay(Date.now())}.csv`);
  }

  const [list, totals] = await Promise.all([
    applyFilters(
      supabase
        .from('transactions')
        .select(TX_LIST_SELECT, { count: 'exact' })
        .order('created_at', { ascending: false })
        .range((page - 1) * pageSize, page * pageSize - 1)
    ),
    applyFilters(supabase.from('transactions').select('total_amount, status').limit(20000)),
  ]);

  if (list.error) return NextResponse.json({ error: list.error.message }, { status: 500 });

  const summary = { revenue: 0, success: 0, cancelled: 0 };
  for (const tx of totals.data || []) {
    if (tx.status === 'cancelled') summary.cancelled++;
    else {
      summary.success++;
      summary.revenue += Number(tx.total_amount) || 0;
    }
  }

  return NextResponse.json({
    data: (list.data || []).map((tx) => mapTxRow(tx as Record<string, unknown>)),
    total: list.count || 0,
    summary,
  });
}
