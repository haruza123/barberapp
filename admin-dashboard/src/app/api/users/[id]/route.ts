import { NextRequest, NextResponse } from 'next/server';
import { verifySession } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase-admin';
import { one } from '@/lib/relation';
import { isBanned } from '@/lib/auth-users';

export const dynamic = 'force-dynamic';

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await verifySession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { id } = await params;
  const supabase = createAdminClient();

  const { data: user, error } = await supabase
    .from('profiles')
    .select('id, name, email, role, phone, created_at, outlet_id, basic_salary, commission_percentage, outlets(name)')
    .eq('id', id)
    .single();

  if (error || !user) {
    return NextResponse.json({ error: 'User not found' }, { status: 404 });
  }

  const raw = user as Record<string, unknown>;
  const outlet = one<{ name: string }>(raw.outlets);

  // Attendance summary (last 30 days) — column is `user_id` not `employee_id`
  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

  const summary = { present: 0, late: 0, absent: 0, leave: 0 };
  try {
    const { data: attendance } = await supabase
      .from('attendance')
      .select('status')
      .eq('user_id', id)
      .gte('date', thirtyDaysAgo.toISOString().slice(0, 10));

    for (const a of attendance || []) {
      const s = String(a.status);
      if (s === 'present') summary.present++;
      else if (s === 'late') summary.late++;
      else if (s === 'absent') summary.absent++;
      else if (s === 'leave') summary.leave++;
    }
  } catch {
    // table might not exist for some setups
  }

  // Commission total (last 30 days) — from transaction_items, not employee_commissions
  let commission_total_30d = 0;
  try {
    const { data: items } = await supabase
      .from('transaction_items')
      .select('commission_amount')
      .eq('employee_id', id)
      .gte('created_at', thirtyDaysAgo.toISOString());

    commission_total_30d = (items || []).reduce((s, c) => s + (Number(c.commission_amount) || 0), 0);
  } catch {
    // ignore
  }

  // Transaction count (last 30 days)
  let txCount = 0;
  try {
    const { count } = await supabase
      .from('transaction_items')
      .select('*', { count: 'exact', head: true })
      .eq('employee_id', id)
      .gte('created_at', thirtyDaysAgo.toISOString());
    txCount = count || 0;
  } catch {
    // ignore
  }

  // Status login dari Supabase Auth: nonaktif atau tidak, dan kapan terakhir masuk.
  let disabled = false;
  let last_sign_in_at: string | null = null;
  const { data: authData } = await supabase.auth.admin.getUserById(id);
  if (authData?.user) {
    disabled = isBanned((authData.user as { banned_until?: string | null }).banned_until);
    last_sign_in_at = authData.user.last_sign_in_at ?? null;
  }

  const detail = {
    id: String(raw.id),
    name: String(raw.name || ''),
    email: String(raw.email || ''),
    role: String(raw.role || ''),
    disabled,
    last_sign_in_at,
    outlet_name: outlet?.name || null,
    outlet_id: raw.outlet_id ? String(raw.outlet_id) : null,
    phone: raw.phone ? String(raw.phone) : null,
    created_at: raw.created_at ? String(raw.created_at) : null,
    basic_salary: Number(raw.basic_salary) || 0,
    commission_percentage: Number(raw.commission_percentage) || 0,
    attendance_summary: summary,
    commission_total_30d,
    transaction_count_30d: txCount,
  };

  return NextResponse.json(detail);
}
