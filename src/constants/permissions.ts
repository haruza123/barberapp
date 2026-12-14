import type { Profile, UserRole } from '../types';

// Izin per akun (setara BHC). Daftar dan izin bawaan harus sama dengan fungsi
// all_permissions() dan default_permissions() di database; server yang menegakkannya.

export const PERMISSIONS = [
  { key: 'operatePos', label: 'Mengoperasikan kasir' },
  { key: 'viewTransactions', label: 'Melihat riwayat transaksi' },
  { key: 'requestVoid', label: 'Mengajukan pembatalan' },
  { key: 'voidTransaction', label: 'Membatalkan transaksi dan menyetujui pengajuan' },
  { key: 'manageCustomers', label: 'Mengelola pelanggan' },
  { key: 'manageBooking', label: 'Mengelola booking' },
  { key: 'viewQueue', label: 'Melihat antrean' },
  { key: 'manageExpenses', label: 'Mencatat pengeluaran' },
  { key: 'correctExpenses', label: 'Mengoreksi dan menghapus pengeluaran' },
  { key: 'manageCashDeposit', label: 'Mengelola setoran kas' },
  { key: 'manageProducts', label: 'Mengelola layanan dan produk' },
  { key: 'manageInventory', label: 'Mengelola stok' },
  { key: 'correctAttendance', label: 'Mengoreksi absensi' },
  { key: 'viewReports', label: 'Melihat laporan' },
] as const;

export type Permission = (typeof PERMISSIONS)[number]['key'];

const CASHIER_DEFAULT: Permission[] = [
  'operatePos', 'viewTransactions', 'requestVoid', 'manageCustomers', 'manageBooking',
  'viewQueue', 'manageExpenses', 'correctExpenses', 'manageCashDeposit', 'manageInventory',
];

export function defaultPermissions(role: UserRole | undefined): Permission[] {
  if (role === 'owner') return PERMISSIONS.map((p) => p.key);
  if (role === 'cashier') return CASHIER_DEFAULT;
  return ['viewQueue'];
}

/** Izin yang berlaku untuk sebuah akun. Pemilik selalu punya semuanya. */
export function effectivePermissions(profile: Pick<Profile, 'role' | 'permissions'> | null | undefined): string[] {
  if (!profile) return [];
  if (profile.role === 'owner') return PERMISSIONS.map((p) => p.key);
  return Array.isArray(profile.permissions) ? profile.permissions : defaultPermissions(profile.role);
}

export function hasPermission(
  profile: Pick<Profile, 'role' | 'permissions'> | null | undefined,
  permission: Permission,
): boolean {
  return effectivePermissions(profile).includes(permission);
}
