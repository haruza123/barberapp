import type { Metadata } from 'next';
import { pickFilters } from '@/lib/params';
import { AuditLogClient } from './audit-log-client';

export const metadata: Metadata = { title: 'Audit log' };

export default async function AuditLogPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const initial = pickFilters(await searchParams, ['search', 'source', 'outlet', 'dateFrom', 'dateTo']);
  return <AuditLogClient initialFilters={initial} />;
}
