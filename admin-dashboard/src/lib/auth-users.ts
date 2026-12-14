import type { SupabaseClient } from '@supabase/supabase-js';

export interface AuthState {
  disabled: boolean;
  last_sign_in_at: string | null;
}

export function isBanned(bannedUntil: string | null | undefined): boolean {
  return !!bannedUntil && new Date(bannedUntil).getTime() > Date.now();
}

/** Status login tiap akun (nonaktif atau tidak, login terakhir) dari Supabase Auth. */
export async function loadAuthStates(supabase: SupabaseClient): Promise<Map<string, AuthState>> {
  const states = new Map<string, AuthState>();
  const perPage = 1000;
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage });
    if (error) throw new Error(error.message);
    for (const user of data.users) {
      const banned = (user as { banned_until?: string | null }).banned_until;
      states.set(user.id, { disabled: isBanned(banned), last_sign_in_at: user.last_sign_in_at ?? null });
    }
    if (data.users.length < perPage) break;
  }
  return states;
}
