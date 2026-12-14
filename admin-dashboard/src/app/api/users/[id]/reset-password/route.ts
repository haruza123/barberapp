import { NextRequest, NextResponse } from 'next/server';
import { verifySession } from '@/lib/auth';
import crypto from 'crypto';
import { createAdminClient } from '@/lib/supabase-admin';
import { logAdminAction } from '@/lib/admin-log';

export const dynamic = 'force-dynamic';

function generateTempPassword() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  let pw = '';
  for (let i = 0; i < 12; i++) {
    pw += chars.charAt(crypto.randomInt(chars.length));
  }
  return pw;
}

export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await verifySession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { id } = await params;
  const supabase = createAdminClient();

  const { data: user, error: userErr } = await supabase
    .from('profiles')
    .select('id, name, email')
    .eq('id', id)
    .single();

  if (userErr || !user) {
    return NextResponse.json({ error: 'User tidak ditemukan' }, { status: 404 });
  }

  const tempPassword = generateTempPassword();

  const { error: authErr } = await supabase.auth.admin.updateUserById(id, {
    password: tempPassword,
  });

  if (authErr) {
    return NextResponse.json({ error: `Gagal reset: ${authErr.message}` }, { status: 500 });
  }

  await logAdminAction(supabase, session.username, {
    action: 'reset_password',
    target_type: 'user',
    target_id: id,
    details: { user_name: user.name, user_email: user.email },
  });

  return NextResponse.json({ success: true, temp_password: tempPassword });
}
