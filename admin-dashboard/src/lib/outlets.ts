import type { SupabaseClient } from '@supabase/supabase-js';
import { one } from '@/lib/relation';
import { jakartaDaysAgo, jakartaDayStart } from '@/lib/jakarta';
import type { OutletRow } from '@/types';

/** Semua outlet beserta pemilik, jumlah staf, dan aktivitas 30 hari terakhir. */
export async function loadOutletRows(supabase: SupabaseClient): Promise<OutletRow[]> {
  const since = jakartaDayStart(jakartaDaysAgo(29));

  const [outlets, profiles, ownerLinks, recentTx, latestTx] = await Promise.all([
    supabase.from('outlets').select('id, name, address, phone, created_at').order('created_at', { ascending: true }),
    supabase.from('profiles').select('id, name, role, outlet_id').not('outlet_id', 'is', null),
    supabase.from('owner_outlets').select('outlet_id, profiles(name)'),
    supabase.from('transactions').select('outlet_id, total_amount, status').gte('created_at', since).limit(20000),
    // Untuk "transaksi terakhir" per outlet: cukup baris terbaru, outlet yang lebih lama dari ini dianggap belum ada.
    supabase.from('transactions').select('outlet_id, created_at').order('created_at', { ascending: false }).limit(5000),
  ]);
  if (outlets.error) throw new Error(outlets.error.message);

  const owners = new Map<string, Set<string>>();
  const staff = new Map<string, number>();
  const addOwner = (outletId: string, name: string) => {
    if (!owners.has(outletId)) owners.set(outletId, new Set());
    owners.get(outletId)!.add(name);
  };
  for (const p of profiles.data || []) {
    const outletId = String(p.outlet_id);
    if (p.role === 'owner') addOwner(outletId, String(p.name || 'Tanpa nama'));
    else staff.set(outletId, (staff.get(outletId) || 0) + 1);
  }
  for (const link of ownerLinks.data || []) {
    const name = one<{ name: string }>(link.profiles)?.name;
    if (name) addOwner(String(link.outlet_id), name);
  }

  const stats = new Map<string, { revenue: number; count: number }>();
  for (const tx of recentTx.data || []) {
    if (tx.status === 'cancelled' || !tx.outlet_id) continue;
    const s = stats.get(String(tx.outlet_id)) || { revenue: 0, count: 0 };
    s.revenue += Number(tx.total_amount) || 0;
    s.count++;
    stats.set(String(tx.outlet_id), s);
  }

  const last = new Map<string, string>();
  for (const tx of latestTx.data || []) {
    if (tx.outlet_id && !last.has(String(tx.outlet_id))) last.set(String(tx.outlet_id), String(tx.created_at));
  }

  return (outlets.data || []).map((o) => {
    const id = String(o.id);
    return {
      id,
      name: String(o.name || 'Tanpa nama'),
      address: o.address ? String(o.address) : null,
      phone: o.phone ? String(o.phone) : null,
      created_at: o.created_at ? String(o.created_at) : null,
      owners: [...(owners.get(id) || [])],
      staff_count: staff.get(id) || 0,
      revenue_30d: stats.get(id)?.revenue || 0,
      transactions_30d: stats.get(id)?.count || 0,
      last_transaction_at: last.get(id) || null,
    };
  });
}
