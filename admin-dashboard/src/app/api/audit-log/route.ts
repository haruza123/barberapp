import { NextRequest, NextResponse } from 'next/server';
import { verifySession } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase-admin';
import { loadAudit } from '@/lib/audit';
import { pageParams } from '@/lib/params';
import { csvResponse, CSV_MAX_ROWS, toCsv } from '@/lib/csv';
import { jakartaDay } from '@/lib/jakarta';
import { formatDate } from '@/lib/utils';
import { actionLabel, targetLabel } from '@/lib/labels';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const session = await verifySession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const url = req.nextUrl;
  const { page, pageSize } = pageParams(url, 30);
  const asCsv = url.searchParams.get('format') === 'csv';
  const filters = {
    search: url.searchParams.get('search') || '',
    source: url.searchParams.get('source') || '',
    outlet: url.searchParams.get('outlet') || '',
    dateFrom: url.searchParams.get('dateFrom') || '',
    dateTo: url.searchParams.get('dateTo') || '',
  };

  try {
    const { rows, total } = await loadAudit(createAdminClient(), filters, asCsv ? CSV_MAX_ROWS : page * pageSize);

    if (asCsv) {
      const csv = toCsv(rows.slice(0, CSV_MAX_ROWS), [
        { header: 'Waktu (WIB)', value: (r) => formatDate(r.created_at) },
        { header: 'Sumber', value: (r) => (r.source === 'admin' ? 'Admin' : 'Aplikasi') },
        { header: 'Pelaku', value: (r) => r.user_name },
        { header: 'Tindakan', value: (r) => actionLabel(r.action) },
        { header: 'Kode tindakan', value: (r) => r.action },
        { header: 'Sasaran', value: (r) => targetLabel(r.target_type) },
        { header: 'ID sasaran', value: (r) => r.target_id },
        { header: 'Outlet', value: (r) => r.outlet_name },
        { header: 'Rincian', value: (r) => r.details },
      ]);
      return csvResponse(csv, `audit-log-${jakartaDay(Date.now())}.csv`);
    }

    return NextResponse.json({ data: rows.slice((page - 1) * pageSize, page * pageSize), total });
  } catch (e) {
    // Jangan menyamarkan kegagalan sebagai "log kosong".
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
