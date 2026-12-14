'use client';

import { flexRender } from '@tanstack/react-table';
import { useAppTable } from '@/lib/table';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import { formatNumber } from '@/lib/utils';

interface DataTableProps<TData extends object> {
  columns: Parameters<typeof useAppTable<TData>>[0]['columns'];
  data: TData[];
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
  loading?: boolean;
  /** Pemuatan gagal: tampilkan pesan dan tombol coba lagi, bukan "kosong". */
  error?: boolean;
  onRetry?: () => void;
  onRowClick?: (row: TData) => void;
  /** Kata benda untuk jumlah baris, mis. "transaksi". */
  noun?: string;
  /** Pesan saat kosong. `filtered` membedakan "belum ada data" dari "filter tidak cocok". */
  empty?: { title: string; hint?: string };
  filtered?: boolean;
  rowLabel?: (row: TData) => string;
}

export function DataTable<TData extends object>({
  columns,
  data,
  page,
  pageSize,
  total,
  onPageChange,
  loading,
  error,
  onRetry,
  onRowClick,
  noun = 'baris',
  empty,
  filtered,
  rowLabel,
}: DataTableProps<TData>) {
  const table = useAppTable({
    data,
    columns,
    manualPagination: true,
    pageCount: Math.ceil(total / pageSize),
  });

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const rows = table.getRowModel().rows;

  return (
    <div>
      <div className="overflow-hidden rounded-lg border bg-card">
        <Table>
          <TableHeader>
            {table.getHeaderGroups().map((headerGroup) => (
              <TableRow key={headerGroup.id} className="hover:bg-transparent">
                {headerGroup.headers.map((header) => (
                  <TableHead key={header.id} className="h-10 bg-muted/60 px-4 text-xs font-medium text-muted-foreground">
                    {header.isPlaceholder ? null : flexRender(header.column.columnDef.header, header.getContext())}
                  </TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody aria-busy={loading}>
            {loading ? (
              Array.from({ length: 6 }).map((_, i) => (
                <TableRow key={i} className="hover:bg-transparent">
                  {columns.map((_, j) => (
                    <TableCell key={j} className="px-4 py-3.5">
                      <Skeleton className="h-4 w-full max-w-32" />
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : error ? (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={columns.length} className="px-4 py-14 text-center">
                  <p className="font-medium">Data {noun} gagal dimuat</p>
                  <p className="mt-1 text-sm text-muted-foreground">Periksa koneksi ke server, lalu coba lagi.</p>
                  {onRetry && (
                    <Button variant="outline" className="mt-4" onClick={onRetry}>
                      Coba lagi
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ) : rows.length ? (
              rows.map((row) => (
                <TableRow
                  key={row.id}
                  tabIndex={onRowClick ? 0 : undefined}
                  aria-label={onRowClick && rowLabel ? rowLabel(row.original) : undefined}
                  className={onRowClick ? 'cursor-pointer outline-none focus-visible:bg-muted' : ''}
                  onClick={() => onRowClick?.(row.original)}
                  onKeyDown={(e) => {
                    if (onRowClick && (e.key === 'Enter' || e.key === ' ')) {
                      e.preventDefault();
                      onRowClick(row.original);
                    }
                  }}
                >
                  {row.getAllCells().map((cell) => (
                    <TableCell key={cell.id} className="px-4 py-3">
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={columns.length} className="px-4 py-14 text-center">
                  <p className="font-medium">{filtered ? `Tidak ada ${noun} yang cocok dengan filter` : empty?.title ?? `Belum ada ${noun}`}</p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {filtered ? 'Longgarkan atau hapus filter untuk melihat lebih banyak.' : empty?.hint}
                  </p>
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      <div className="flex items-center justify-between gap-4 py-3 text-sm text-muted-foreground">
        <span>
          {loading
            ? `Memuat ${noun}…`
            : total > 0
              ? `${formatNumber((page - 1) * pageSize + 1)}–${formatNumber(Math.min(page * pageSize, total))} dari ${formatNumber(total)} ${noun}`
              : `0 ${noun}`}
        </span>
        {totalPages > 1 && (
          <div className="flex items-center gap-2">
            <Button variant="outline" size="icon" onClick={() => onPageChange(page - 1)} disabled={page <= 1} aria-label="Halaman sebelumnya">
              <ChevronLeft className="size-4" aria-hidden />
            </Button>
            <span className="tabular-nums">
              {page} / {totalPages}
            </span>
            <Button variant="outline" size="icon" onClick={() => onPageChange(page + 1)} disabled={page >= totalPages} aria-label="Halaman berikutnya">
              <ChevronRight className="size-4" aria-hidden />
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
