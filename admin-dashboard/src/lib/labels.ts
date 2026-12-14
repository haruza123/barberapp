export const ROLE_LABEL: Record<string, string> = {
  owner: 'Owner',
  cashier: 'Kasir',
  employee: 'Karyawan',
};

export const PAYMENT_LABEL: Record<string, string> = {
  cash: 'Tunai',
  qris: 'QRIS',
  transfer: 'Transfer',
  debit: 'Debit',
  card: 'Kartu',
};

export const TX_STATUS_LABEL: Record<string, string> = {
  success: 'Berhasil',
  cancelled: 'Dibatalkan',
  pending: 'Menunggu',
};

const ACTION_LABEL: Record<string, string> = {
  // dari aplikasi
  open_shift: 'Buka kasir',
  close_shift: 'Tutup kasir',
  receive_deposit: 'Terima setoran kas',
  set_staff_pin: 'Atur PIN staf',
  clear_staff_pin: 'Hapus PIN staf',
  create_employee: 'Tambah karyawan',
  delete_employee: 'Hapus karyawan',
  void_transaction: 'Batalkan transaksi',
  // dari dashboard admin
  reset_password: 'Reset password',
  force_void: 'Batalkan transaksi (admin)',
  disable_account: 'Nonaktifkan akun',
  enable_account: 'Aktifkan akun',
  change_role: 'Ganti role',
};

export function roleLabel(role: string): string {
  return ROLE_LABEL[role] ?? role;
}

export function paymentLabel(method: string): string {
  return PAYMENT_LABEL[method] ?? method;
}

export function actionLabel(action: string): string {
  if (ACTION_LABEL[action]) return ACTION_LABEL[action];
  const text = action.replace(/_/g, ' ').trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : '-';
}

const TARGET_LABEL: Record<string, string> = {
  user: 'Akun',
  profile: 'Akun',
  transaction: 'Transaksi',
  cash_shift: 'Shift kasir',
  cash_deposit: 'Setoran kas',
  employee: 'Karyawan',
  outlet: 'Outlet',
};

export function targetLabel(type: string | null): string {
  if (!type) return '-';
  return TARGET_LABEL[type] ?? type.replace(/_/g, ' ');
}
