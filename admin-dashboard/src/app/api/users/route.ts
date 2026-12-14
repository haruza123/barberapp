import { NextRequest, NextResponse } from 'next/server';
import { verifySession } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase-admin';
import { loadAuthStates } from '@/lib/auth-users';
import { one } from '@/lib/relation';
import { cleanSearch, isUuid, pageParams } from '@/lib/params';
import { csvResponse, CSV_MAX_ROWS, toCsv } from '@/lib/csv';
import { jakartaDay } from '@/lib/jakarta';
import { formatDate } from '@/lib/utils';
import { roleLabel } from '@/lib/labels';
import type { UserRow } from '@/types';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const session = await verifySession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const url = req.nextUrl;
  const { page, pageSize } = pageParams(url);
  const search = cleanSearch(url.searchParams.get('search') || '');
  const role = url.searchParams.get('role') || '';
  const outlet = url.searchParams.get('outlet') || '';
  const status = url.searchParams.get('status') || '';
  const asCsv = url.searchParams.get('format') === 'csv';

  const supabase = createAdminClient();

  let authStates;
  try {
    authStates = await loadAuthStates(supabase);
  } catch (e) {
    return NextResponse.json({ error: `Gagal membaca status akun: ${(e as Error).message}` }, { status: 500 });
  }
  const disabledIds = [...authStates.entries()].filter(([, s]) => s.disabled).map(([id]) => id);

  let query = supabase
    .from('profiles')
    .select('id, name, email, role, phone, created_at, outlets(name)', { count: 'exact' })
    .order('created_at', { ascending: false });

  if (role) query = query.eq('role', role);
  if (outlet === 'none') query = query.is('outlet_id', null);
  else if (outlet && isUuid(outlet)) query = query.eq('outlet_id', outlet);
  if (search) query = query.or(`name.ilike.%${search}%,email.ilike.%${search}%,phone.ilike.%${search}%`);
  if (status === 'disabled') {
    if (disabledIds.length === 0) {
      if (asCsv) return csvResponse('', `akun-${jakartaDay(Date.now())}.csv`);
      return NextResponse.json({ data: [], total: 0 });
    }
    query = query.in('id', disabledIds);
  } else if (status === 'active' && disabledIds.length > 0) {
    query = query.not('id', 'in', `(${disabledIds.join(',')})`);
  }

  query = asCsv ? query.limit(CSV_MAX_ROWS) : query.range((page - 1) * pageSize, page * pageSize - 1);

  const { data, count, error } = await query;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const rows: UserRow[] = (data || []).map((u: Record<string, unknown>) => {
    const auth = authStates.get(String(u.id));
    return {
      id: String(u.id),
      name: String(u.name || ''),
      email: String(u.email || ''),
      role: String(u.role || ''),
      outlet_name: one<{ name: string }>(u.outlets)?.name || null,
      phone: u.phone ? String(u.phone) : null,
      created_at: u.created_at ? String(u.created_at) : null,
      disabled: auth?.disabled ?? false,
      last_sign_in_at: auth?.last_sign_in_at ?? null,
    };
  });

  if (asCsv) {
    const csv = toCsv(rows, [
      { header: 'Nama', value: (r) => r.name },
      { header: 'Email', value: (r) => r.email },
      { header: 'Telepon', value: (r) => r.phone },
      { header: 'Role', value: (r) => roleLabel(r.role) },
      { header: 'Outlet', value: (r) => r.outlet_name },
      { header: 'Status', value: (r) => (r.disabled ? 'Nonaktif' : 'Aktif') },
      { header: 'Login terakhir (WIB)', value: (r) => (r.last_sign_in_at ? formatDate(r.last_sign_in_at) : '') },
      { header: 'Bergabung (WIB)', value: (r) => formatDate(r.created_at) },
    ]);
    return csvResponse(csv, `akun-${jakartaDay(Date.now())}.csv`);
  }

  return NextResponse.json({ data: rows, total: count || 0 });
}
