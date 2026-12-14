import { NextRequest, NextResponse } from 'next/server';
import { verifySession } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase-admin';
import { logAdminAction } from '@/lib/admin-log';

export const dynamic = 'force-dynamic';

/** Nonaktifkan atau aktifkan lagi sebuah akun. Akun nonaktif tidak bisa login; datanya tidak dihapus. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await verifySession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { id } = await params;
  const body = (await req.json().catch(() => ({}))) as { disabled?: unknown; reason?: unknown };
  if (typeof body.disabled !== 'boolean') {
    return NextResponse.json({ error: 'Nilai "disabled" wajib true atau false' }, { status: 400 });
  }
  const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 300) : '';
  if (body.disabled && !reason) {
    return NextResponse.json({ error: 'Alasan menonaktifkan wajib diisi' }, { status: 400 });
  }

  const supabase = createAdminClient();
  const { data: user, error: userErr } = await supabase.from('profiles').select('id, name, email, role').eq('id', id).single();
  if (userErr || !user) return NextResponse.json({ error: 'Akun tidak ditemukan' }, { status: 404 });

  // Supabase Auth memblokir login lewat masa "ban". ~100 tahun berarti sampai diaktifkan lagi.
  const { error } = await supabase.auth.admin.updateUserById(id, { ban_duration: body.disabled ? '876000h' : 'none' });
  if (error) return NextResponse.json({ error: `Gagal mengubah status: ${error.message}` }, { status: 500 });

  await logAdminAction(supabase, session.username, {
    action: body.disabled ? 'disable_account' : 'enable_account',
    target_type: 'user',
    target_id: id,
    details: { user_name: user.name, user_email: user.email, role: user.role, ...(reason ? { reason } : {}) },
  });

  return NextResponse.json({ success: true, disabled: body.disabled });
}
