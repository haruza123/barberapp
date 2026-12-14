import { NextRequest, NextResponse } from 'next/server';
import { verifySession } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase-admin';
import { loadOutletRows } from '@/lib/outlets';
import { isUuid } from '@/lib/params';
import { mapTxRow, TX_LIST_SELECT } from '@/lib/tx';
import type { OutletDetail } from '@/types';

export const dynamic = 'force-dynamic';

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await verifySession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { id } = await params;
  if (!isUuid(id)) return NextResponse.json({ error: 'Outlet tidak ditemukan' }, { status: 404 });

  const supabase = createAdminClient();
  const [rows, outlet, staff, recent, bookings, customers] = await Promise.all([
    loadOutletRows(supabase),
    supabase
      .from('outlets')
      .select('shift_start_time, shift_end_time, requires_dp, dp_type, dp_amount, latitude, longitude, qris_data')
      .eq('id', id)
      .single(),
    supabase.from('profiles').select('id, name, role, email').eq('outlet_id', id).order('role').order('name'),
    supabase.from('transactions').select(TX_LIST_SELECT).eq('outlet_id', id).order('created_at', { ascending: false }).limit(5),
    supabase.from('bookings').select('*', { count: 'exact', head: true }).eq('outlet_id', id).eq('status', 'pending'),
    supabase.from('customers').select('*', { count: 'exact', head: true }).eq('outlet_id', id),
  ]);

  const row = rows.find((o) => o.id === id);
  if (!row || outlet.error || !outlet.data) return NextResponse.json({ error: 'Outlet tidak ditemukan' }, { status: 404 });

  const o = outlet.data;
  const detail: OutletDetail = {
    ...row,
    shift_start_time: o.shift_start_time ? String(o.shift_start_time).slice(0, 5) : null,
    shift_end_time: o.shift_end_time ? String(o.shift_end_time).slice(0, 5) : null,
    requires_dp: !!o.requires_dp,
    dp_type: o.dp_type ? String(o.dp_type) : null,
    dp_amount: Number(o.dp_amount) || 0,
    has_location: o.latitude != null && o.longitude != null,
    has_qris: !!o.qris_data,
    staff: (staff.data || []).map((s) => ({
      id: String(s.id),
      name: String(s.name || 'Tanpa nama'),
      role: String(s.role || ''),
      email: String(s.email || ''),
    })),
    recent_transactions: (recent.data || []).map((tx) => mapTxRow(tx as Record<string, unknown>)),
    bookings_pending: bookings.count || 0,
    customers: customers.count || 0,
  };

  return NextResponse.json(detail);
}
