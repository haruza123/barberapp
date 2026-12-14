import { NextRequest, NextResponse } from 'next/server';
import { verifySession } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase-admin';
import { loadOutletRows } from '@/lib/outlets';
import { csvResponse, toCsv } from '@/lib/csv';
import { jakartaDay } from '@/lib/jakarta';
import { formatDate } from '@/lib/utils';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const session = await verifySession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const url = req.nextUrl;
  const search = (url.searchParams.get('search') || '').trim().toLowerCase();
  const activity = url.searchParams.get('activity') || '';

  let rows;
  try {
    rows = await loadOutletRows(createAdminClient());
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }

  // Opsi ringkas untuk dropdown filter di halaman lain.
  if (url.searchParams.get('view') === 'options') {
    return NextResponse.json({ data: rows.map((o) => ({ value: o.id, label: o.name })) });
  }

  if (search) {
    rows = rows.filter(
      (o) =>
        o.name.toLowerCase().includes(search) ||
        (o.address || '').toLowerCase().includes(search) ||
        o.owners.some((name) => name.toLowerCase().includes(search))
    );
  }
  if (activity === 'active') rows = rows.filter((o) => o.transactions_30d > 0);
  if (activity === 'idle') rows = rows.filter((o) => o.transactions_30d === 0);
  rows.sort((a, b) => b.revenue_30d - a.revenue_30d || a.name.localeCompare(b.name));

  if (url.searchParams.get('format') === 'csv') {
    const csv = toCsv(rows, [
      { header: 'Outlet', value: (r) => r.name },
      { header: 'Alamat', value: (r) => r.address },
      { header: 'Telepon', value: (r) => r.phone },
      { header: 'Owner', value: (r) => r.owners.join('; ') },
      { header: 'Jumlah staf', value: (r) => r.staff_count },
      { header: 'Transaksi 30 hari', value: (r) => r.transactions_30d },
      { header: 'Omzet 30 hari', value: (r) => r.revenue_30d },
      { header: 'Transaksi terakhir (WIB)', value: (r) => (r.last_transaction_at ? formatDate(r.last_transaction_at) : '') },
      { header: 'Terdaftar (WIB)', value: (r) => formatDate(r.created_at) },
    ]);
    return csvResponse(csv, `outlet-${jakartaDay(Date.now())}.csv`);
  }

  return NextResponse.json({ data: rows, total: rows.length });
}
