'use client';

import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Copy } from 'lucide-react';
import { usePaginatedData } from '@/lib/use-paginated-data';
import { useOutletOptions } from '@/lib/use-outlet-options';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DataTable } from '@/components/data-table';
import { FilterBar } from '@/components/filter-bar';
import { PageHeader } from '@/components/page-header';
import { ExportButton } from '@/components/export-button';
import { DetailDrawer, Field, FieldList, Section } from '@/components/detail-drawer';
import { AccountStatusBadge, RoleBadge } from '@/components/status-badge';
import { formatCurrency, formatDate, formatDateShort, formatNumber, formatRelative } from '@/lib/utils';
import { roleLabel } from '@/lib/labels';
import { createAppColumnHelper } from '@/lib/table';
import type { UserRow, UserDetail, FilterConfig } from '@/types';

const columnHelper = createAppColumnHelper<UserRow>();

const columns = columnHelper.columns([
  columnHelper.accessor('name', {
    header: 'Nama',
    cell: (info) => (
      <div className="min-w-0">
        <div className="font-medium">{info.getValue() || 'Tanpa nama'}</div>
        <div className="truncate text-xs text-muted-foreground">{info.row.original.email || '-'}</div>
      </div>
    ),
  }),
  columnHelper.accessor('role', { header: 'Role', cell: (info) => <RoleBadge role={info.getValue()} /> }),
  columnHelper.accessor('outlet_name', {
    header: 'Outlet',
    cell: (info) => info.getValue() || <span className="text-muted-foreground">Belum terhubung</span>,
  }),
  columnHelper.accessor('disabled', { header: 'Status', cell: (info) => <AccountStatusBadge disabled={info.getValue()} /> }),
  columnHelper.accessor('last_sign_in_at', {
    header: 'Login terakhir',
    cell: (info) => (info.getValue() ? formatRelative(info.getValue()) : <span className="text-muted-foreground">Belum pernah</span>),
  }),
  columnHelper.accessor('created_at', { header: 'Bergabung', cell: (info) => formatDateShort(info.getValue()) }),
]);

const PAGE_SIZE = 20;
type Pending = 'reset' | 'disable' | 'enable' | 'role' | null;

export function UsersClient({ initialFilters }: { initialFilters: Record<string, string> }) {
  const [page, setPage] = useState(1);
  const [filterValues, setFilterValues] = useState(initialFilters);
  const [selectedUser, setSelectedUser] = useState<UserDetail | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [confirming, setConfirming] = useState<Pending>(null);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState('');
  const [tempPassword, setTempPassword] = useState<string | null>(null);

  const outletOptions = useOutletOptions();
  const filters = useMemo<FilterConfig[]>(
    () => [
      { key: 'search', label: 'Cari', type: 'text', placeholder: 'Nama, email, atau telepon' },
      {
        key: 'role',
        label: 'Role',
        type: 'select',
        placeholder: 'Semua role',
        options: [
          { label: 'Owner', value: 'owner' },
          { label: 'Kasir', value: 'cashier' },
          { label: 'Karyawan', value: 'employee' },
        ],
      },
      {
        key: 'outlet',
        label: 'Outlet',
        type: 'select',
        placeholder: 'Semua outlet',
        options: [...outletOptions, { label: 'Belum terhubung', value: 'none' }],
      },
      {
        key: 'status',
        label: 'Status',
        type: 'select',
        placeholder: 'Semua status',
        options: [
          { label: 'Aktif', value: 'active' },
          { label: 'Nonaktif', value: 'disabled' },
        ],
      },
    ],
    [outletOptions]
  );

  const { data, total, loading, error, refresh } = usePaginatedData<UserRow>('/api/users', page, filterValues, PAGE_SIZE);
  const filtered = Object.values(filterValues).some(Boolean);

  function resetActionState() {
    setConfirming(null);
    setReason('');
    setTempPassword(null);
  }

  function handleRowClick(row: UserRow) {
    setDrawerOpen(true);
    setDetailLoading(true);
    setSelectedUser(null);
    resetActionState();
    fetch(`/api/users/${row.id}`)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then(setSelectedUser)
      .catch(() => {
        toast.error('Detail akun gagal dimuat. Coba buka lagi.');
        setDrawerOpen(false);
      })
      .finally(() => setDetailLoading(false));
  }

  /** Kirim satu tindakan admin; mengembalikan respons bila berhasil. */
  async function post(path: string, body?: Record<string, unknown>) {
    if (!selectedUser) return null;
    setBusy(true);
    try {
      const res = await fetch(`/api/users/${selectedUser.id}/${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body ?? {}),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json.error || 'Tindakan gagal. Tidak ada yang berubah.');
        return null;
      }
      return json;
    } catch {
      toast.error('Tidak bisa menghubungi server. Tidak ada yang berubah.');
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function handleResetPassword() {
    const json = await post('reset-password');
    if (!json) return;
    setTempPassword(json.temp_password);
    setConfirming(null);
    toast.success('Password diganti');
  }

  async function handleSetDisabled(disabled: boolean) {
    const json = await post('status', { disabled, reason: reason.trim() });
    if (!json || !selectedUser) return;
    setSelectedUser({ ...selectedUser, disabled });
    resetActionState();
    toast.success(disabled ? 'Akun dinonaktifkan' : 'Akun diaktifkan lagi');
    refresh();
  }

  async function handleChangeRole(role: string) {
    const json = await post('role', { role });
    if (!json || !selectedUser) return;
    setSelectedUser({ ...selectedUser, role });
    resetActionState();
    toast.success(`Role diganti ke ${roleLabel(role)}`);
    refresh();
  }

  const user = selectedUser;
  const attendance = user?.attendance_summary ?? { present: 0, late: 0, absent: 0, leave: 0 };
  const otherRole = user?.role === 'cashier' ? 'employee' : 'cashier';

  return (
    <div>
      <PageHeader title="Akun" description="Semua akun owner, kasir, dan karyawan. Klik baris untuk reset password, menonaktifkan, atau mengganti role.">
        <ExportButton endpoint="/api/users" filters={filterValues} />
      </PageHeader>

      <FilterBar
        filters={filters}
        values={filterValues}
        onChange={(values) => {
          setFilterValues(values);
          setPage(1);
        }}
      />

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
        rowLabel={(row) => `Akun ${row.name || row.email}`}
        noun="akun"
        filtered={filtered}
        empty={{ title: 'Belum ada akun', hint: 'Akun muncul di sini setelah owner mendaftar di aplikasi.' }}
      />

      <DetailDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={user ? user.name || 'Tanpa nama' : 'Akun'}
        description={user ? `${roleLabel(user.role)}${user.outlet_name ? ` di ${user.outlet_name}` : ''}` : undefined}
        loading={detailLoading}
      >
        {user && (
          <div className="space-y-5">
            <Section title="Profil">
              <FieldList>
                <Field label="Status">
                  <AccountStatusBadge disabled={user.disabled} />
                </Field>
                <Field label="Role">
                  <RoleBadge role={user.role} />
                </Field>
                <Field label="Email">{user.email || '-'}</Field>
                <Field label="Telepon">{user.phone || '-'}</Field>
                <Field label="Outlet">{user.outlet_name || 'Belum terhubung'}</Field>
                <Field label="Login terakhir">{user.last_sign_in_at ? formatDate(user.last_sign_in_at) : 'Belum pernah'}</Field>
                <Field label="Bergabung">{formatDate(user.created_at)}</Field>
                {user.role !== 'owner' && (
                  <>
                    <Field label="Gaji pokok">
                      <span className="font-mono">{formatCurrency(user.basic_salary)}</span>
                    </Field>
                    <Field label="Komisi">{user.commission_percentage}%</Field>
                  </>
                )}
              </FieldList>
            </Section>

            {user.role !== 'owner' && (
              <Section title="30 hari terakhir">
                <FieldList>
                  <Field label="Item dikerjakan">{formatNumber(user.transaction_count_30d ?? 0)}</Field>
                  <Field label="Total komisi">
                    <span className="font-mono">{formatCurrency(user.commission_total_30d ?? 0)}</span>
                  </Field>
                  <Field label="Kehadiran">
                    {attendance.present} hadir, {attendance.late} telat, {attendance.absent} absen, {attendance.leave} cuti
                  </Field>
                </FieldList>
              </Section>
            )}

            <Section title="Password">
              {tempPassword ? (
                <div className="space-y-2 rounded-md border bg-muted/60 p-4">
                  <p className="text-sm">Password sementara. Hanya tampil sekali, salin sekarang dan kirim ke pemilik akun.</p>
                  <div className="flex items-center gap-2">
                    <code className="rounded-md border bg-card px-3 py-1.5 font-mono text-sm">{tempPassword}</code>
                    <Button
                      variant="outline"
                      className="h-9 bg-card"
                      onClick={() => {
                        navigator.clipboard.writeText(tempPassword).then(
                          () => toast.success('Password disalin'),
                          () => toast.error('Gagal menyalin. Salin manual dari kotak di sebelah.')
                        );
                      }}
                    >
                      <Copy className="size-4" aria-hidden /> Salin
                    </Button>
                  </div>
                </div>
              ) : confirming === 'reset' ? (
                <div className="space-y-3 rounded-md border p-4">
                  <p className="text-sm">Password lama langsung tidak berlaku dan diganti password sementara acak. Lanjutkan?</p>
                  <div className="flex gap-2">
                    <Button className="h-9" onClick={handleResetPassword} disabled={busy}>
                      {busy ? 'Mengganti…' : 'Ya, reset password'}
                    </Button>
                    <Button variant="outline" className="h-9" onClick={() => setConfirming(null)} disabled={busy}>
                      Tidak jadi
                    </Button>
                  </div>
                </div>
              ) : (
                <Button variant="outline" className="h-9" onClick={() => setConfirming('reset')}>
                  Reset password
                </Button>
              )}
            </Section>

            <Section title="Role">
              {user.role === 'owner' ? (
                <p className="text-sm text-muted-foreground">Role owner terikat ke kepemilikan outlet, jadi tidak bisa diganti dari sini.</p>
              ) : confirming === 'role' ? (
                <div className="space-y-3 rounded-md border p-4">
                  <p className="text-sm">
                    Ganti dari {roleLabel(user.role)} ke {roleLabel(otherRole)}? Menu yang tampil di aplikasi berubah saat akun ini login berikutnya.
                  </p>
                  <div className="flex gap-2">
                    <Button className="h-9" onClick={() => handleChangeRole(otherRole)} disabled={busy}>
                      {busy ? 'Mengganti…' : `Ya, jadikan ${roleLabel(otherRole)}`}
                    </Button>
                    <Button variant="outline" className="h-9" onClick={() => setConfirming(null)} disabled={busy}>
                      Tidak jadi
                    </Button>
                  </div>
                </div>
              ) : (
                <Button variant="outline" className="h-9" onClick={() => setConfirming('role')}>
                  Jadikan {roleLabel(otherRole)}
                </Button>
              )}
            </Section>

            <Section title={user.disabled ? 'Aktifkan akun' : 'Nonaktifkan akun'}>
              {user.disabled ? (
                confirming === 'enable' ? (
                  <div className="space-y-3 rounded-md border p-4">
                    <p className="text-sm">Akun ini akan bisa login lagi dengan password yang sama.</p>
                    <div className="flex gap-2">
                      <Button className="h-9" onClick={() => handleSetDisabled(false)} disabled={busy}>
                        {busy ? 'Mengaktifkan…' : 'Ya, aktifkan'}
                      </Button>
                      <Button variant="outline" className="h-9" onClick={() => setConfirming(null)} disabled={busy}>
                        Tidak jadi
                      </Button>
                    </div>
                  </div>
                ) : (
                  <>
                    <p className="mb-3 text-sm text-muted-foreground">Akun ini sedang nonaktif dan tidak bisa login.</p>
                    <Button variant="outline" className="h-9" onClick={() => setConfirming('enable')}>
                      Aktifkan lagi
                    </Button>
                  </>
                )
              ) : confirming === 'disable' ? (
                <div className="space-y-3 rounded-md border border-destructive/40 bg-danger-soft/40 p-4">
                  <p className="text-sm">
                    Akun tidak bisa login sampai diaktifkan lagi. Datanya tidak dihapus. Sesi yang sedang terbuka berakhir saat tokennya habis, biasanya dalam satu jam.
                  </p>
                  <div className="space-y-1.5">
                    <label htmlFor="disable-reason" className="text-xs font-medium">
                      Alasan
                    </label>
                    <Input
                      id="disable-reason"
                      className="h-9 bg-card"
                      placeholder="Mis. karyawan sudah keluar"
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      autoFocus
                    />
                  </div>
                  <div className="flex gap-2">
                    <Button variant="destructive" className="h-9" onClick={() => handleSetDisabled(true)} disabled={busy || !reason.trim()}>
                      {busy ? 'Menonaktifkan…' : 'Ya, nonaktifkan'}
                    </Button>
                    <Button variant="outline" className="h-9 bg-card" onClick={() => setConfirming(null)} disabled={busy}>
                      Tidak jadi
                    </Button>
                  </div>
                </div>
              ) : (
                <>
                  <p className="mb-3 text-sm text-muted-foreground">Memblokir login tanpa menghapus data. Bisa diaktifkan lagi kapan saja.</p>
                  <Button variant="destructive" className="h-9" onClick={() => setConfirming('disable')}>
                    Nonaktifkan akun
                  </Button>
                </>
              )}
            </Section>
          </div>
        )}
      </DetailDrawer>
    </div>
  );
}
