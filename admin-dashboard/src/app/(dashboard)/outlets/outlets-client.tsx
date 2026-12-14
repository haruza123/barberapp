'use client';

import { useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { usePaginatedData } from '@/lib/use-paginated-data';
import { buttonVariants } from '@/components/ui/button';
import { DataTable } from '@/components/data-table';
import { FilterBar } from '@/components/filter-bar';
import { PageHeader } from '@/components/page-header';
import { ExportButton } from '@/components/export-button';
import { DetailDrawer, Field, FieldList, Section } from '@/components/detail-drawer';
import { RoleBadge, StatusBadge, TxStatusBadge } from '@/components/status-badge';
import { cn, formatCurrency, formatDate, formatDateShort, formatNumber, formatRelative } from '@/lib/utils';
import { createAppColumnHelper } from '@/lib/table';
import type { OutletRow, OutletDetail, FilterConfig } from '@/types';

const columnHelper = createAppColumnHelper<OutletRow>();

const columns = columnHelper.columns([
  columnHelper.accessor('name', {
    header: 'Outlet',
    cell: (info) => (
      <div className="min-w-0">
        <div className="font-medium">{info.getValue()}</div>
        <div className="max-w-64 truncate text-xs text-muted-foreground">{info.row.original.address || 'Alamat belum diisi'}</div>
      </div>
    ),
  }),
  columnHelper.accessor('owners', {
    header: 'Owner',
    cell: (info) => (info.getValue().length ? info.getValue().join(', ') : <span className="text-muted-foreground">Tidak ada</span>),
  }),
  columnHelper.accessor('staff_count', { header: () => <div className="text-right">Staf</div>, cell: (info) => <div className="text-right tabular-nums">{info.getValue()}</div> }),
  columnHelper.accessor('last_transaction_at', {
    header: 'Transaksi terakhir',
    cell: (info) => (info.getValue() ? formatRelative(info.getValue()) : <span className="text-muted-foreground">Belum pernah</span>),
  }),
  columnHelper.accessor('transactions_30d', {
    header: () => <div className="text-right">Transaksi 30 hari</div>,
    cell: (info) => <div className="text-right tabular-nums">{formatNumber(info.getValue())}</div>,
  }),
  columnHelper.accessor('revenue_30d', {
    header: () => <div className="text-right">Omzet 30 hari</div>,
    cell: (info) => <div className="text-right font-mono font-medium">{formatCurrency(info.getValue())}</div>,
  }),
]);

const filters: FilterConfig[] = [
  { key: 'search', label: 'Cari', type: 'text', placeholder: 'Nama outlet, alamat, atau owner' },
  {
    key: 'activity',
    label: 'Aktivitas 30 hari',
    type: 'select',
    placeholder: 'Semua outlet',
    options: [
      { label: 'Ada transaksi', value: 'active' },
      { label: 'Tanpa transaksi', value: 'idle' },
    ],
  },
];

export function OutletsClient({ initialFilters }: { initialFilters: Record<string, string> }) {
  const [filterValues, setFilterValues] = useState(initialFilters);
  const [selected, setSelected] = useState<OutletDetail | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);

  // Jumlah outlet kecil, jadi seluruhnya dimuat dalam satu halaman.
  const { data, total, loading, error, refresh } = usePaginatedData<OutletRow>('/api/outlets', 1, filterValues, 100);
  const filtered = Object.values(filterValues).some(Boolean);

  function handleRowClick(row: OutletRow) {
    setDrawerOpen(true);
    setDetailLoading(true);
    setSelected(null);
    fetch(`/api/outlets/${row.id}`)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then(setSelected)
      .catch(() => {
        toast.error('Detail outlet gagal dimuat. Coba buka lagi.');
        setDrawerOpen(false);
      })
      .finally(() => setDetailLoading(false));
  }

  const linkButton = cn(buttonVariants({ variant: 'outline' }), 'h-9 px-3');

  return (
    <div>
      <PageHeader title="Outlet" description="Semua outlet yang terdaftar, diurutkan dari omzet 30 hari terbesar. Klik baris untuk melihat staf dan pengaturannya.">
        <ExportButton endpoint="/api/outlets" filters={filterValues} />
      </PageHeader>

      <FilterBar filters={filters} values={filterValues} onChange={setFilterValues} />

      <DataTable
        columns={columns}
        data={data}
        page={1}
        pageSize={Math.max(total, 1)}
        total={total}
        onPageChange={() => {}}
        loading={loading}
        error={error}
        onRetry={refresh}
        onRowClick={handleRowClick}
        rowLabel={(row) => `Outlet ${row.name}`}
        noun="outlet"
        filtered={filtered}
        empty={{ title: 'Belum ada outlet', hint: 'Outlet dibuat owner saat mendaftar di aplikasi.' }}
      />

      <DetailDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={selected?.name || 'Outlet'}
        description={selected ? selected.address || 'Alamat belum diisi' : undefined}
        loading={detailLoading}
      >
        {selected && (
          <div className="space-y-5">
            <Section title="30 hari terakhir">
              <FieldList>
                <Field label="Omzet">
                  <span className="font-mono font-semibold">{formatCurrency(selected.revenue_30d)}</span>
                </Field>
                <Field label="Transaksi">{formatNumber(selected.transactions_30d)}</Field>
                <Field label="Transaksi terakhir">{selected.last_transaction_at ? formatDate(selected.last_transaction_at) : 'Belum pernah'}</Field>
                <Field label="Booking menunggu">{formatNumber(selected.bookings_pending)}</Field>
                <Field label="Pelanggan tercatat">{formatNumber(selected.customers)}</Field>
              </FieldList>
            </Section>

            <Section title="Pengaturan outlet">
              <FieldList>
                <Field label="Owner">{selected.owners.length ? selected.owners.join(', ') : 'Tidak ada'}</Field>
                <Field label="Telepon">{selected.phone || '-'}</Field>
                <Field label="Jam shift">
                  {selected.shift_start_time && selected.shift_end_time ? `${selected.shift_start_time} sampai ${selected.shift_end_time}` : 'Belum diatur'}
                </Field>
                <Field label="DP booking">
                  {selected.requires_dp
                    ? selected.dp_type === 'percentage'
                      ? `Wajib, ${selected.dp_amount}% dari harga`
                      : `Wajib, ${formatCurrency(selected.dp_amount)}`
                    : 'Tidak wajib'}
                </Field>
                <Field label="Lokasi absensi">
                  <StatusBadge tone={selected.has_location ? 'success' : 'warning'}>{selected.has_location ? 'Sudah diatur' : 'Belum diatur'}</StatusBadge>
                </Field>
                <Field label="QRIS">
                  <StatusBadge tone={selected.has_qris ? 'success' : 'neutral'}>{selected.has_qris ? 'Sudah diatur' : 'Belum diatur'}</StatusBadge>
                </Field>
                <Field label="Terdaftar">{formatDateShort(selected.created_at)}</Field>
              </FieldList>
            </Section>

            <Section title={`Akun di outlet ini (${selected.staff.length})`}>
              {selected.staff.length === 0 ? (
                <p className="text-sm text-muted-foreground">Belum ada akun yang terhubung ke outlet ini.</p>
              ) : (
                <ul className="divide-y rounded-md border text-sm">
                  {selected.staff.map((person) => (
                    <li key={person.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
                      <div className="min-w-0">
                        <p className="truncate font-medium">{person.name}</p>
                        <p className="truncate text-xs text-muted-foreground">{person.email || '-'}</p>
                      </div>
                      <RoleBadge role={person.role} />
                    </li>
                  ))}
                </ul>
              )}
              <Link href={`/users?outlet=${selected.id}`} className={cn(linkButton, 'mt-3')}>
                Kelola akun outlet ini
              </Link>
            </Section>

            <Section title="Transaksi terakhir">
              {selected.recent_transactions.length === 0 ? (
                <p className="text-sm text-muted-foreground">Outlet ini belum pernah mencatat transaksi.</p>
              ) : (
                <>
                  <ul className="divide-y rounded-md border text-sm">
                    {selected.recent_transactions.map((tx) => (
                      <li key={tx.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
                        <div className="min-w-0">
                          <p>{formatDate(tx.created_at)}</p>
                          <p className="truncate text-xs text-muted-foreground">{tx.cashier_name || 'Kasir tidak tercatat'}</p>
                        </div>
                        <div className="flex shrink-0 items-center gap-3">
                          <TxStatusBadge status={tx.status} />
                          <span className="font-mono">{formatCurrency(tx.total_amount)}</span>
                        </div>
                      </li>
                    ))}
                  </ul>
                  <Link href={`/transactions?outlet=${selected.id}`} className={cn(linkButton, 'mt-3')}>
                    Semua transaksi outlet ini
                  </Link>
                </>
              )}
            </Section>
          </div>
        )}
      </DetailDrawer>
    </div>
  );
}
