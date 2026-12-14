import type { SupabaseClient } from '@supabase/supabase-js';

/** Catat tindakan admin. Kegagalan mencatat tidak membatalkan tindakannya, tetapi dilaporkan ke log server. */
export async function logAdminAction(
  supabase: SupabaseClient,
  admin: string,
  entry: { action: string; target_type: string; target_id: string; details?: Record<string, unknown> }
) {
  const { error } = await supabase.from('admin_actions').insert({
    admin_email: admin,
    action: entry.action,
    target_type: entry.target_type,
    target_id: entry.target_id,
    details: entry.details ? JSON.stringify(entry.details) : null,
  });
  if (error) console.error('[admin_actions] gagal mencatat', entry.action, error.message);
}
