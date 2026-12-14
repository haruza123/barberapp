import type { SupabaseClient } from '@supabase/supabase-js';
import { one } from '@/lib/relation';
import { isDay, jakartaDayEnd, jakartaDayStart } from '@/lib/jakarta';
import { cleanSearch, isUuid } from '@/lib/params';
import type { MergedAuditEntry } from '@/types';

export interface AuditFilters {
  search?: string;
  source?: string;
  outlet?: string;
  dateFrom?: string;
  dateTo?: string;
}

/**
 * Gabungkan log aplikasi (audit_logs) dan log tindakan admin (admin_actions), terbaru dulu.
 * Filter dijalankan di database, lalu `limit` baris teratas dari tiap tabel digabung. Itu cukup
 * untuk mengisi halaman mana pun selama `limit` = halaman × ukuran halaman.
 */
export async function loadAudit(supabase: SupabaseClient, filters: AuditFilters, limit: number) {
  const search = cleanSearch(filters.search || '');
  const outlet = filters.outlet && isUuid(filters.outlet) ? filters.outlet : '';
  const from = filters.dateFrom && isDay(filters.dateFrom) ? jakartaDayStart(filters.dateFrom) : '';
  const to = filters.dateTo && isDay(filters.dateTo) ? jakartaDayEnd(filters.dateTo) : '';
  const pattern = `%${search}%`;

  // Tindakan admin tidak terikat outlet, jadi filter outlet hanya menampilkan log aplikasi.
  const wantApp = filters.source !== 'admin';
  const wantAdmin = filters.source !== 'app' && !outlet;

  const appQuery = async () => {
    if (!wantApp) return { rows: [] as MergedAuditEntry[], count: 0 };
    let q = supabase
      .from('audit_logs')
      .select('id, action, target_type, target_id, details, created_at, user_name, outlets(name)', { count: 'exact' })
      .order('created_at', { ascending: false })
      .limit(limit);
    if (outlet) q = q.eq('outlet_id', outlet);
    if (from) q = q.gte('created_at', from);
    if (to) q = q.lte('created_at', to);
    if (search) q = q.or(`action.ilike.${pattern},user_name.ilike.${pattern},details.ilike.${pattern},target_id.ilike.${pattern}`);
    const { data, count, error } = await q;
    if (error) throw new Error(`audit_logs: ${error.message}`);
    const rows: MergedAuditEntry[] = (data || []).map((e: Record<string, unknown>) => ({
      id: String(e.id),
      source: 'app' as const,
      outlet_name: one<{ name: string }>(e.outlets)?.name || null,
      user_name: e.user_name ? String(e.user_name) : null,
      action: String(e.action || ''),
      target_type: e.target_type ? String(e.target_type) : null,
      target_id: e.target_id ? String(e.target_id) : null,
      details: e.details ? String(e.details) : null,
      created_at: String(e.created_at),
    }));
    return { rows, count: count || 0 };
  };

  const adminQuery = async () => {
    if (!wantAdmin) return { rows: [] as MergedAuditEntry[], count: 0 };
    let q = supabase
      .from('admin_actions')
      .select('id, action, target_type, target_id, details, created_at, admin_email', { count: 'exact' })
      .order('created_at', { ascending: false })
      .limit(limit);
    if (from) q = q.gte('created_at', from);
    if (to) q = q.lte('created_at', to);
    if (search) q = q.or(`action.ilike.${pattern},admin_email.ilike.${pattern},details.ilike.${pattern},target_id.ilike.${pattern}`);
    const { data, count, error } = await q;
    if (error) throw new Error(`admin_actions: ${error.message}`);
    const rows: MergedAuditEntry[] = (data || []).map((e: Record<string, unknown>) => ({
      id: String(e.id),
      source: 'admin' as const,
      outlet_name: null,
      user_name: e.admin_email ? String(e.admin_email) : null,
      action: String(e.action || ''),
      target_type: e.target_type ? String(e.target_type) : null,
      target_id: e.target_id ? String(e.target_id) : null,
      details: e.details ? String(e.details) : null,
      created_at: String(e.created_at),
    }));
    return { rows, count: count || 0 };
  };

  const [app, admin] = await Promise.all([appQuery(), adminQuery()]);
  const rows = [...app.rows, ...admin.rows].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  return { rows, total: app.count + admin.count };
}
