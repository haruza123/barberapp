'use client';

import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { usePaginatedData } from '@/lib/use-paginated-data';
import { useOutletOptions } from '@/lib/use-outlet-options';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DataTable } from '@/components/data-table';
import { FilterBar } from '@/components/filter-bar';
import { PageHeader } from '@/components/page-header';
import { ExportButton } from '@/components/export-button';
import { DetailDrawer, Field, FieldList, Section } from '@/components/detail-drawer';
import { TxStatusBadge } from '@/components/status-badge';
import { formatCurrency, formatDate, formatNumber, shortId } from '@/lib/utils';
import { paymentLabel } from '@/lib/labels';
import { createAppColumnHelper } from '@/lib/table';
import type { TransactionRow, TransactionDetail, FilterConfig } from '@/types';

const columnHelper = createAppColumnHelper<TransactionRow>();

const columns = columnHelper.columns([
  columnHelper.accessor('created_at', {
    header: 'Waktu',
    cell: (info) => (
      <div className="whitespace-nowrap">
        {formatDate(info.getValue())}
        <div className="font-mono text-xs text-muted-foreground">{shortId(info.row.original.id)}</div>
      </div>
    ),
  }),
  columnHelper.accessor('outlet_name', { header: 'Outlet' }),
  columnHelper.accessor('cashier_name', { header: 'Kasir', cell: (info) => info.getValue() || '-' }),
  columnHelper.accessor('customer_name', {
    header: 'Pelanggan',
    cell: (info) => info.getValue() || <span className="text-muted-foreground">Walk-in</span>,
  }),
  columnHelper.accessor('payment_method', { header: 'Metode', cell: (info) => paymentLabel(info.getValue()) }),
  columnHelper.accessor('status', { header: 'Status', cell: (info) => <TxStatusBadge status={info.getValue()} /> }),
  columnHelper.accessor('total_amount', {
    header: () => <div className="text-right">Total</div>,
    cell: (info) => (
      <div className={`text-right font-mono ${info.row.original.status === 'cancelled' ? 'text-muted-foreground line-through' : 'font-medium'}`}>
        {formatCurrency(info.getValue())}
      </div>
    ),
  }),
]);

interface Summary {
  summary?: { revenue: number; success: number; cancelled: number };
}

const PAGE_SIZE = 20;

export function TransactionsClient({ initialFilters }: { initialFilters: Record<string, string> }) {
  const [page, setPage] = useState(1);
  const [filterValues, setFilterValues] = useState(initialFilters);
  const [selectedTx, setSelectedTx] = useState<TransactionDetail | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [voidReason, setVoidReason] = useState('');
  const [voiding, setVoiding] = useState(false);
  const [showVoidConfirm, setShowVoidConfirm] = useState(false);

  const outletOptions = useOutletOptions();
  const filters = useMemo<FilterConfig[]>(
    () => [
      { key: 'search', label: 'ID transaksi', type: 'text', placeholder: 'Awalan ID, mis. d0b92760' },
      { key: 'outlet', label: 'Outlet', type: 'select', placeholder: 'Semua outlet', options: outletOptions },
      {
        key: 'status',
        label: 'Status',
        type: 'select',
        placeholder: 'Semua status',
        options: [
          { label: 'Berhasil', value: 'success' },
          { label: 'Dibatalkan', value: 'cancelled' },
        ],
      },
      {
        key: 'method',
        label: 'Metode',
        type: 'select',
        placeholder: 'Semua metode',
        options: [
          { label: 'Tunai', value: 'cash' },
          { label: 'QRIS', value: 'qris' },
          { label: 'Transfer', value: 'transfer' },
          { label: 'Kartu', value: 'card' },
        ],
      },
      { key: 'dateFrom', label: 'Dari tanggal', type: 'date' },
      { key: 'dateTo', label: 'Sampai tanggal', type: 'date' },
    ],
    [outletOptions]
  );

  const { data, total, extra, loading, error, refresh } = usePaginatedData<TransactionRow, Summary>('/api/transactions', page, filterValues, PAGE_SIZE);
  const summary = extra?.summary;
  const filtered = Object.values(filterValues).some(Boolean);

  function handleRowClick(row: TransactionRow) {
    setDrawerOpen(true);
    setDetailLoading(true);
    setSelectedTx(null);
    setShowVoidConfirm(false);
    setVoidReason('');
    fetch(`/api/transactions/${row.id}`)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then(setSelectedTx)
      .catch(() => {
        toast.error('Detail transaksi gagal dimuat. Coba buka lagi.');
        setDrawerOpen(false);
      })
      .finally(() => setDetailLoading(false));
  }

  async function handleForceVoid() {
    if (!selectedTx || !voidReason.trim()) return;
    setVoiding(true);
    try {
      const res = await fetch(`/api/transactions/${selectedTx.id}/void`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: voidReason.trim() }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json.error || 'Transaksi gagal dibatalkan');
        return;
      }
      toast.success('Transaksi dibatalkan');
      setSelectedTx({ ...selectedTx, status: 'cancelled', void_reason: voidReason.trim() });
      setShowVoidConfirm(false);
      refresh();
    } catch {
      toast.error('Tidak bisa menghubungi server. Transaksi belum dibatalkan.');
    } finally {
      setVoiding(false);
    }
  }

  const itemsTotal = selectedTx?.items.reduce((sum, item) => sum + item.price * item.quantity, 0) ?? 0;

  return (
    <div>
      <PageHeader title="Transaksi" description="Semua transaksi kasir dari seluruh outlet. Klik baris untuk melihat item dan membatalkan bila perlu.">
        <ExportButton endpoint="/api/transactions" filters={filterValues} />
      </PageHeader>

      <FilterBar
        filters={filters}
        values={filterValues}
        onChange={(values) => {
          setFilterValues(values);
          setPage(1);
        }}
      />

      {summary && !error && (
        <p className="mb-3 text-sm text-muted-foreground" aria-live="polite">
          {filtered ? 'Sesuai filter: ' : 'Seluruh data: '}
          <span className="font-mono font-medium text-foreground">{formatCurrency(summary.revenue)}</span> dari{' '}
          {formatNumber(summary.success)} transaksi berhasil
          {summary.cancelled > 0 && `, ${formatNumber(summary.cancelled)} dibatalkan`}.
        </p>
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
        onRowClick={handleRowClick}
        rowLabel={(row) => `Transaksi ${shortId(row.id)} di ${row.outlet_name}`}
        noun="transaksi"
        filtered={filtered}
        empty={{ title: 'Belum ada transaksi', hint: 'Transaksi yang dibuat kasir di aplikasi akan muncul di sini.' }}
      />

      <DetailDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={selectedTx ? `Transaksi ${shortId(selectedTx.id)}` : 'Transaksi'}
        description={selectedTx ? `${selectedTx.outlet_name} · ${formatDate(selectedTx.created_at)}` : undefined}
        loading={detailLoading}
      >
        {selectedTx && (
          <div className="space-y-5">
            <Section title="Ringkasan">
              <FieldList>
                <Field label="Status">
                  <TxStatusBadge status={selectedTx.status} />
                </Field>
                <Field label="Total">
                  <span className="font-mono font-semibold">{formatCurrency(selectedTx.total_amount)}</span>
                </Field>
                {selectedTx.discount > 0 && (
                  <Field label="Diskon">
                    <span className="font-mono">{formatCurrency(selectedTx.discount)}</span>
                  </Field>
                )}
                <Field label="Metode">{paymentLabel(selectedTx.payment_method)}</Field>
                {selectedTx.cash_received != null && selectedTx.payment_method === 'cash' && (
                  <Field label="Uang diterima">
                    <span className="font-mono">{formatCurrency(selectedTx.cash_received)}</span>
                  </Field>
                )}
                <Field label="Outlet">{selectedTx.outlet_name}</Field>
                <Field label="Kasir">{selectedTx.cashier?.name || '-'}</Field>
                <Field label="Pelanggan">
                  {selectedTx.customer ? `${selectedTx.customer.name}${selectedTx.customer.phone ? ` (${selectedTx.customer.phone})` : ''}` : 'Walk-in'}
                </Field>
                <Field label="ID lengkap" mono>
                  {selectedTx.id}
                </Field>
                {selectedTx.void_reason && <Field label="Alasan batal">{selectedTx.void_reason}</Field>}
                {selectedTx.voided_by && <Field label="Dibatalkan oleh">{selectedTx.voided_by}</Field>}
              </FieldList>
            </Section>

            <Section title={`Item (${selectedTx.items.length})`}>
              {selectedTx.items.length === 0 ? (
                <p className="text-sm text-muted-foreground">Transaksi ini tidak punya rincian item.</p>
              ) : (
                <ul className="divide-y rounded-md border text-sm">
                  {selectedTx.items.map((item, i) => (
                    <li key={i} className="flex justify-between gap-4 px-3 py-2.5">
                      <div className="min-w-0">
                        <p className="font-medium">{item.product_name}</p>
                        <p className="text-xs text-muted-foreground">
                          {item.type === 'product' ? 'Produk' : 'Layanan'}
                          {item.employee_name ? ` · ${item.employee_name}` : ''}
                          {item.commission_amount > 0 ? ` · komisi ${formatCurrency(item.commission_amount)}` : ''}
                        </p>
                      </div>
                      <p className="shrink-0 text-right font-mono">
                        {item.quantity > 1 && <span className="text-muted-foreground">{item.quantity} × </span>}
                        {formatCurrency(item.price)}
                      </p>
                    </li>
                  ))}
                  <li className="flex justify-between gap-4 bg-muted/60 px-3 py-2.5 font-medium">
                    <span>Jumlah item</span>
                    <span className="font-mono">{formatCurrency(itemsTotal)}</span>
                  </li>
                </ul>
              )}
            </Section>

            {selectedTx.status !== 'cancelled' && (
              <Section title="Batalkan transaksi">
                {!showVoidConfirm ? (
                  <>
                    <p className="mb-3 text-sm text-muted-foreground">
                      Dipakai bila outlet tidak bisa membatalkannya sendiri. Tindakan ini tercatat di audit log.
                    </p>
                    <Button variant="destructive" className="h-9" onClick={() => setShowVoidConfirm(true)}>
                      Batalkan transaksi ini
                    </Button>
                  </>
                ) : (
                  <div className="space-y-3 rounded-md border border-destructive/40 bg-danger-soft/40 p-4">
                    <p className="text-sm">
                      Transaksi akan ditandai dibatalkan, stok produk dikembalikan, dan poin loyalti pelanggan dikurangi. Ini tidak bisa diurungkan dari dashboard.
                    </p>
                    <div className="space-y-1.5">
                      <label htmlFor="void-reason" className="text-xs font-medium">
                        Alasan pembatalan
                      </label>
                      <Input
                        id="void-reason"
                        className="h-9 bg-card"
                        placeholder="Mis. salah input nominal, diminta owner"
                        value={voidReason}
                        onChange={(e) => setVoidReason(e.target.value)}
                        autoFocus
                      />
                    </div>
                    <div className="flex gap-2">
                      <Button variant="destructive" className="h-9" onClick={handleForceVoid} disabled={voiding || !voidReason.trim()}>
                        {voiding ? 'Membatalkan…' : 'Ya, batalkan'}
                      </Button>
                      <Button variant="outline" className="h-9 bg-card" onClick={() => setShowVoidConfirm(false)} disabled={voiding}>
                        Tidak jadi
                      </Button>
                    </div>
                  </div>
                )}
              </Section>
            )}
          </div>
        )}
      </DetailDrawer>
    </div>
  );
}
