import type { Metadata } from 'next';
import { pickFilters } from '@/lib/params';
import { OutletsClient } from './outlets-client';

export const metadata: Metadata = { title: 'Outlet' };

export default async function OutletsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const initial = pickFilters(await searchParams, ['search', 'activity']);
  return <OutletsClient initialFilters={initial} />;
}
