'use client';

import { useMemo, useState } from 'react';
import { usePaginatedData } from '@/lib/use-paginated-data';
import { useOutletOptions } from '@/lib/use-outlet-options';
import { DataTable } from '@/components/data-table';
import { FilterBar } from '@/components/filter-bar';
import { PageHeader } from '@/components/page-header';
import { ExportButton } from '@/components/export-button';
import { DetailDrawer, Field, FieldList, Section } from '@/components/detail-drawer';
import { StatusBadge } from '@/components/status-badge';
import { formatCurrency, formatDate } from '@/lib/utils';
import { actionLabel, roleLabel, targetLabel, TX_STATUS_LABEL } from '@/lib/labels';
import { createAppColumnHelper } from '@/lib/table';
import type { MergedAuditEntry, FilterConfig } from '@/types';

function SourceBadge({ source }: { source: MergedAuditEntry['source'] }) {
  return <StatusBadge tone={source === 'admin' ? 'gold' : 'neutral'}>{source === 'admin' ? 'Admin' : 'Aplikasi'}</StatusBadge>;
}

const columnHelper = createAppColumnHelper<MergedAuditEntry>();

const columns = columnHelper.columns([
  columnHelper.accessor('created_at', { header: 'Waktu', cell: (info) => <span className="whitespace-nowrap">{formatDate(info.getValue())}</span> }),
  columnHelper.accessor('action', {
    header: 'Tindakan',
    cell: (info) => (
      <div className="min-w-0">
        <div className="font-medium">{actionLabel(info.getValue())}</div>
        <div className="max-w-80 truncate text-xs text-muted-foreground">{summarize(info.row.original)}</div>
      </div>
    ),
  }),
  columnHelper.accessor('user_name', { header: 'Pelaku', cell: (info) => info.getValue() || <span className="text-muted-foreground">Tidak diketahui</span> }),
  columnHelper.accessor('outlet_name', { header: 'Outlet', cell: (info) => info.getValue() || <span className="text-muted-foreground">-</span> }),
  columnHelper.accessor('source', { header: 'Sumber', cell: (info) => <SourceBadge source={info.getValue()} /> }),
]);

const DETAIL_LABEL: Record<string, string> = {
  reason: 'Alasan',
  user_name: 'Nama akun',
  user_email: 'Email akun',
  role: 'Role',
  from: 'Dari',
  to: 'Ke',
  amount: 'Nominal',
  original_status: 'Status sebelumnya',
  items_reversed: 'Item dibalik',
};

/** Rincian tindakan admin disimpan sebagai JSON; log aplikasi sebagai kalimat biasa. */
function parseDetails(details: string | null): Record<string, unknown> | null {
  if (!details || !details.trim().startsWith('{')) return null;
  try {
    const parsed = JSON.parse(details);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function detailValue(key: string, value: unknown): string {
  if (value == null || value === '') return '-';
  if (key === 'amount' && !isNaN(Number(value))) return formatCurrency(Number(value));
  if (key === 'role' || key === 'from' || key === 'to') return roleLabel(String(value));
  if (key === 'original_status') return TX_STATUS_LABEL[String(value)] ?? String(value);
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

function summarize(entry: MergedAuditEntry): string {
  const parsed = parseDetails(entry.details);
  if (!parsed) return entry.details || targetLabel(entry.target_type);
  const who = parsed.user_name || parsed.user_email;
  if (parsed.from && parsed.to) return `${who ? `${who}: ` : ''}${roleLabel(String(parsed.from))} ke ${roleLabel(String(parsed.to))}`;
  if (parsed.reason) return `${who ? `${who}: ` : ''}${parsed.reason}`;
  return who ? String(who) : targetLabel(entry.target_type);
}

const PAGE_SIZE = 30;

export function AuditLogClient({ initialFilters }: { initialFilters: Record<string, string> }) {
  const [page, setPage] = useState(1);
  const [filterValues, setFilterValues] = useState(initialFilters);
  const [selected, setSelected] = useState<MergedAuditEntry | null>(null);

  const outletOptions = useOutletOptions();
  const filters = useMemo<FilterConfig[]>(
    () => [
      { key: 'search', label: 'Cari', type: 'text', placeholder: 'Tindakan, pelaku, rincian, atau ID' },
      {
        key: 'source',
        label: 'Sumber',
        type: 'select',
        placeholder: 'Semua sumber',
        options: [
          { label: 'Aplikasi (owner & staf)', value: 'app' },
          { label: 'Admin (dashboard ini)', value: 'admin' },
        ],
      },
      { key: 'outlet', label: 'Outlet', type: 'select', placeholder: 'Semua outlet', options: outletOptions },
      { key: 'dateFrom', label: 'Dari tanggal', type: 'date' },
      { key: 'dateTo', label: 'Sampai tanggal', type: 'date' },
    ],
    [outletOptions]
  );

  const { data, total, loading, error, refresh } = usePaginatedData<MergedAuditEntry>('/api/audit-log', page, filterValues, PAGE_SIZE);
  const filtered = Object.values(filterValues).some(Boolean);
  const parsed = selected ? parseDetails(selected.details) : null;

  return (
    <div>
      <PageHeader
        title="Audit log"
        description="Jejak tindakan penting: buka/tutup kasir, setoran, dan perubahan staf dari aplikasi, ditambah semua tindakan admin di dashboard ini."
      >
        <ExportButton endpoint="/api/audit-log" filters={filterValues} />
      </PageHeader>

      <FilterBar
        filters={filters}
        values={filterValues}
        onChange={(values) => {
          setFilterValues(values);
          setPage(1);
        }}
      />

      {filterValues.outlet && filterValues.source !== 'app' && (
        <p className="mb-3 text-sm text-muted-foreground">Filter outlet hanya menampilkan log aplikasi, karena tindakan admin tidak terikat ke satu outlet.</p>
      )}

      <DataTable
        columns={columns}
        data={data}
        page={page}
        pageSize={PAGE_SIZE}
        total={total}
        onPageChange={setPage}
        loading={loading}
        error={error}
        onRetry={refresh}
        onRowClick={setSelected}
        rowLabel={(row) => `${actionLabel(row.action)} oleh ${row.user_name || 'tidak diketahui'}`}
        noun="entri"
        filtered={filtered}
        empty={{ title: 'Belum ada aktivitas tercatat', hint: 'Buka/tutup kasir di aplikasi dan tindakan admin di dashboard ini akan muncul di sini.' }}
      />

      <DetailDrawer
        open={!!selected}
        onClose={() => setSelected(null)}
        title={selected ? actionLabel(selected.action) : 'Entri log'}
        description={selected ? formatDate(selected.created_at) : undefined}
      >
        {selected && (
          <div className="space-y-5">
            <Section title="Entri">
              <FieldList>
                <Field label="Sumber">
                  <SourceBadge source={selected.source} />
                </Field>
                <Field label="Pelaku">{selected.user_name || 'Tidak diketahui'}</Field>
                <Field label="Outlet">{selected.outlet_name || '-'}</Field>
                <Field label="Sasaran">{targetLabel(selected.target_type)}</Field>
                <Field label="ID sasaran" mono>
                  {selected.target_id || '-'}
                </Field>
                <Field label="Kode tindakan" mono>
                  {selected.action}
                </Field>
                <Field label="ID entri" mono>
                  {selected.id}
                </Field>
              </FieldList>
            </Section>

            <Section title="Rincian">
              {parsed ? (
                <FieldList>
                  {Object.entries(parsed).map(([key, value]) => (
                    <Field key={key} label={DETAIL_LABEL[key] ?? key}>
                      {detailValue(key, value)}
                    </Field>
                  ))}
                </FieldList>
              ) : selected.details ? (
                <p className="whitespace-pre-wrap text-sm">{selected.details}</p>
              ) : (
                <p className="text-sm text-muted-foreground">Entri ini tidak menyertakan rincian.</p>
              )}
            </Section>
          </div>
        )}
      </DetailDrawer>
    </div>
  );
}
