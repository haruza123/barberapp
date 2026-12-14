import { NextRequest, NextResponse } from 'next/server';
import { verifySession } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase-admin';
import { logAdminAction } from '@/lib/admin-log';

export const dynamic = 'force-dynamic';

// Hanya antar role staf. Owner terikat ke kepemilikan outlet (owner_outlets), jadi tidak diubah dari sini.
const STAFF_ROLES = ['cashier', 'employee'];

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await verifySession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { id } = await params;
  const body = (await req.json().catch(() => ({}))) as { role?: unknown };
  const role = typeof body.role === 'string' ? body.role : '';
  if (!STAFF_ROLES.includes(role)) {
    return NextResponse.json({ error: 'Role tujuan hanya boleh Kasir atau Karyawan' }, { status: 400 });
  }

  const supabase = createAdminClient();
  const { data: user, error: userErr } = await supabase.from('profiles').select('id, name, email, role').eq('id', id).single();
  if (userErr || !user) return NextResponse.json({ error: 'Akun tidak ditemukan' }, { status: 404 });
  if (!STAFF_ROLES.includes(String(user.role))) {
    return NextResponse.json({ error: 'Role owner tidak bisa diubah dari dashboard admin' }, { status: 400 });
  }
  if (user.role === role) return NextResponse.json({ success: true, role });

  const { error } = await supabase.from('profiles').update({ role }).eq('id', id);
  if (error) return NextResponse.json({ error: `Gagal mengganti role: ${error.message}` }, { status: 500 });

  await logAdminAction(supabase, session.username, {
    action: 'change_role',
    target_type: 'user',
    target_id: id,
    details: { user_name: user.name, user_email: user.email, from: user.role, to: role },
  });

  return NextResponse.json({ success: true, role });
}
