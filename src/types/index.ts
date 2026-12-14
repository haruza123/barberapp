export type UserRole = 'owner' | 'cashier' | 'employee';

export type TargetGender = 'male' | 'female' | 'kids' | 'unisex';
export type BarberGenderScope = 'male' | 'female' | 'all';

export interface ServiceVariant {
  id: string;
  name: string; // e.g., 'Short', 'Medium', 'Long' or 'Regular', 'Master Stylist'
  price: number;
  duration: number;
}

export interface ServiceAddon {
  id: string;
  name: string; // e.g., '+ Cuci & Pijat', '+ Black Mask', '+ Vitamin Rambut'
  price: number;
  duration?: number;
}

export interface BookingCartItem {
  service_id: string;
  service_name: string;
  category_name?: string;
  target_gender?: TargetGender;
  variant_id?: string | null;
  variant_name?: string | null;
  addons?: ServiceAddon[];
  unit_price: number;
  duration: number;
  notes?: string;
}

export interface PromoVoucher {
  id: string;
  outlet_id: string;
  code: string;
  title: string;
  description?: string | null;
  discount_type: 'percent' | 'nominal';
  discount_value: number;
  min_order: number;
  max_discount?: number | null;
  target_gender?: TargetGender;
  is_active: boolean;
  created_at?: string;
}

export interface Outlet {
  id: string;
  name: string;
  phone: string | null;
  address: string | null;
  shift_start_time?: string;
  shift_end_time?: string;
  latitude?: number | null;
  longitude?: number | null;
  geofence_radius_m?: number;
  wifi_ssid?: string | null;
  qris_data?: string | null;
  material_deduction_pct?: number;
  requires_dp?: boolean;
  dp_type?: 'fixed' | 'percentage';
  dp_amount?: number;
  /** Kode awalan nomor faktur. */
  code?: string | null;
  /** Aturan poin: belanja (Rp) per 1 poin; 0 = tidak ada poin. */
  points_earn_per?: number;
  /** Nilai 1 poin (Rp) saat ditukar; 0 = penukaran mati. */
  point_value?: number;
  points_min_redeem?: number;
  points_max_pct?: number;
  /** Pajak outlet (ada setelah migrasi pajak). tax_rate 0 = mati. */
  tax_rate?: number;
  tax_inclusive?: boolean;
  tax_name?: string;
  /** Kebijakan absensi. 0 = tanpa toleransi / tanpa batas. */
  late_tolerance_minutes?: number;
  max_shift_hours?: number;
  created_at: string;
}

export interface Profile {
  id: string;
  outlet_id: string | null;
  name: string;
  phone: string | null;
  /** null = staf tanpa akun login (masuk kasir dengan PIN saja). */
  email: string | null;
  role: UserRole;
  basic_salary: number;
  commission_percentage: number;
  has_pin?: boolean;
  /** Izin per akun. Tidak ada sebelum migrasi izin dijalankan; null = izin bawaan peran. */
  permissions?: string[] | null;
  avatar_url?: string | null;
  tier?: string | null;
  serves_gender?: BarberGenderScope;
  specialties?: string[];
  off_days?: string[];
  bio?: string | null;
  rating_avg?: number;
  rating_count?: number;
  created_at: string;
}

export interface Category {
  id: string;
  outlet_id: string;
  name: string;
  type: 'product' | 'service';
  target_gender?: TargetGender;
  icon_name?: string;
  sort_order?: number;
  is_active?: boolean;
  created_at: string;
}

export interface ProductService {
  id: string;
  outlet_id: string;
  category_id: string | null;
  name: string;
  price: number;
  cost_price: number;
  type: 'product' | 'service';
  stock: number;
  /** Ambang stok rendah. Tidak ada sebelum migrasi buku stok dijalankan. */
  min_stock?: number;
  commission_type: 'percentage' | 'fixed';
  commission_value: number;
  duration?: number;
  image_url?: string | null;
  target_gender?: TargetGender;
  description?: string | null;
  service_includes?: string[];
  original_price?: number | null;
  variants?: ServiceVariant[];
  addons?: ServiceAddon[];
  badge_text?: string | null;
  sku?: string | null;
  brand?: string | null;
  created_at: string;
}

export interface Customer {
  id: string;
  outlet_id: string;
  name: string;
  phone: string | null;
  email: string | null;
  haircut_notes?: string | null;
  member_code?: string | null;
  member_card_id?: string | null;
  gender?: TargetGender;
  birth_date?: string | null;
  loyalty_points?: number;
  tier?: 'Bronze' | 'Silver' | 'Gold' | 'VIP' | string;
  haircut_photos?: string[];
  created_at: string;
}

export interface Booking {
  id: string;
  outlet_id: string;
  customer_id: string;
  employee_id: string | null;
  booking_date: string; // YYYY-MM-DD
  start_time: string; // HH:MM:SS
  end_time: string; // HH:MM:SS
  status: 'pending' | 'confirmed' | 'cancelled' | 'done';
  service_id?: string | null;
  dp_amount?: number;
  dp_paid?: boolean;
  booking_items?: BookingCartItem[];
  customer_notes?: string | null;
  total_price?: number;
  total_duration?: number;
  promo_code?: string | null;
  discount_amount?: number;
  rating?: number | null;
  review_text?: string | null;
  created_at: string;
  // Join properties (optional)
  customer?: Customer;
  employee?: Profile;
  product_service?: ProductService;
}

export interface Queue {
  id: string;
  outlet_id: string;
  booking_id: string | null;
  queue_number: number;
  date: string;
  status: 'waiting' | 'serving' | 'done' | 'skipped';
  created_at: string;
  booking?: Booking;
}

export interface ExpenseCategory {
  id: string;
  outlet_id: string;
  name: string;
  created_at: string;
}

export interface Expense {
  id: string;
  outlet_id: string;
  category_id: string | null;
  amount: number;
  description: string | null;
  cashier_id: string | null;
  expense_date: string;
  paid_from?: 'drawer' | 'personal';
  shift_id?: string | null;
  created_at: string;
  category?: ExpenseCategory;
  cashier?: Profile;
}

export interface Transaction {
  id: string;
  outlet_id: string;
  customer_id: string | null;
  cashier_id: string | null;
  total_amount: number;
  discount: number;
  payment_method: 'cash' | 'qris' | 'transfer' | 'card';
  status: 'success' | 'cancelled' | 'pending_void';
  cash_received?: number | null;
  voided_by?: string | null;
  void_reason?: string | null;
  tip_amount?: number;
  promo_code?: string | null;
  points_redeemed?: number;
  points_earned?: number;
  tax_amount?: number;
  tax_rate?: number;
  tip_employee_id?: string | null;
  /** Nomor faktur KODE-TAHUN-URUT. Kosong pada transaksi sebelum migrasi faktur. */
  invoice_number?: string | null;
  paid_at?: string | null;
  voided_at?: string | null;
  /** Salinan nama outlet, kasir, dan pelanggan saat transaksi dibuat. */
  snapshot?: {
    outlet_name?: string | null;
    outlet_code?: string | null;
    outlet_address?: string | null;
    outlet_phone?: string | null;
    cashier_name?: string | null;
    customer_name?: string | null;
    customer_phone?: string | null;
    promo_title?: string | null;
    tax_name?: string | null;
    tax_inclusive?: boolean | null;
    promo_discount?: number | null;
    points_discount?: number | null;
    tip_employee_name?: string | null;
  } | null;
  created_at: string;
  customer?: Customer;
  cashier?: Profile;
}

export interface TransactionPayment {
  id: string;
  transaction_id: string;
  method: 'cash' | 'qris' | 'transfer' | 'card' | 'other';
  amount: number;
  reference?: string | null;
}

export interface TransactionItem {
  id: string;
  transaction_id: string;
  product_service_id: string;
  quantity: number;
  price: number;
  employee_id: string | null;
  commission_amount: number;
  variant_name?: string | null;
  addons_selected?: ServiceAddon[];
  item_notes?: string | null;
  /** Nama item saat transaksi dibuat. */
  item_name?: string | null;
  created_at: string;
  product_service?: ProductService;
  employee?: Profile;
}

export interface Attendance {
  id: string;
  user_id: string;
  date: string;
  check_in: string | null;
  check_out: string | null;
  status: 'present' | 'late' | 'absent' | 'leave';
  notes: string | null;
  check_in_photo: string | null;
  check_in_latitude: number | null;
  check_in_longitude: number | null;
  check_in_wifi: string | null;
  check_out_photo: string | null;
  check_out_latitude: number | null;
  check_out_longitude: number | null;
  check_out_wifi: string | null;
  created_at: string;
}

export interface Payslip {
  id: string;
  user_id: string;
  period_start: string;
  period_end: string;
  basic_salary: number;
  total_commission: number;
  allowances: number;
  deductions: number;
  net_salary: number;
  payment_status: 'pending' | 'paid';
  paid_at: string | null;
  /** Kasbon yang dipotong (sudah termasuk di deductions). Ada setelah migrasi penggajian. */
  advance_deduction?: number;
  /** Rincian pendapatan dan potongan saat slip dibuat. */
  breakdown?: Record<string, unknown> | null;
  created_at: string;
  user?: Profile;
}

export interface OwnerOutlet {
  id: string;
  owner_id: string;
  outlet_id: string;
  created_at: string;
}

export interface InternalSupply {
  id: string;
  outlet_id: string;
  name: string;
  unit: string;
  stock: number;
  min_stock: number;
  created_at: string;
}

export interface InternalSupplyLog {
  id: string;
  supply_id: string;
  outlet_id: string;
  user_id: string;
  type: 'in' | 'out';
  quantity: number;
  notes: string | null;
  created_at: string;
  supply?: InternalSupply;
  user?: Profile;
}

export interface Supplier {
  id: string;
  outlet_id: string;
  name: string;
  contact_person: string | null;
  phone: string | null;
  address: string | null;
  notes: string | null;
  created_at: string;
}

export type Vendor = Supplier;

export interface ServiceMaterial {
  id: string;
  outlet_id: string;
  service_id: string;
  supply_id: string;
  quantity: number;
  created_at: string;
  supply?: InternalSupply;
}
