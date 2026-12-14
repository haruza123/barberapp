import type { Metadata } from 'next';
import { pickFilters } from '@/lib/params';
import { UsersClient } from './users-client';

export const metadata: Metadata = { title: 'Akun' };

export default async function UsersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const initial = pickFilters(await searchParams, ['search', 'role', 'outlet', 'status']);
  return <UsersClient initialFilters={initial} />;
}
