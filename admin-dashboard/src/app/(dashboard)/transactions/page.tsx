import type { Metadata } from 'next';
import { pickFilters } from '@/lib/params';
import { TransactionsClient } from './transactions-client';

export const metadata: Metadata = { title: 'Transaksi' };

export default async function TransactionsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const initial = pickFilters(await searchParams, ['search', 'outlet', 'status', 'method', 'dateFrom', 'dateTo']);
  return <TransactionsClient initialFilters={initial} />;
}
