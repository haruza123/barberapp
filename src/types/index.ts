export type UserRole = 'owner' | 'cashier' | 'employee';

export interface Outlet {
  id: string;
  name: string;
  phone: string | null;
  address: string | null;
  shift_start_time?: string;
  latitude?: number | null;
  longitude?: number | null;
  geofence_radius_m?: number;
  wifi_ssid?: string | null;
  qris_data?: string | null;
  created_at: string;
}

export interface Profile {
  id: string;
  outlet_id: string | null;
  name: string;
  phone: string | null;
  email: string;
  role: UserRole;
  basic_salary: number;
  commission_percentage: number;
  created_at: string;
}

export interface Category {
  id: string;
  outlet_id: string;
  name: string;
  type: 'product' | 'service';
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
  commission_type: 'percentage' | 'fixed';
  commission_value: number;
  duration?: number;
  created_at: string;
}

export interface Customer {
  id: string;
  outlet_id: string;
  name: string;
  phone: string | null;
  email: string | null;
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
  status: 'success' | 'cancelled';
  cash_received?: number | null;
  voided_by?: string | null;
  void_reason?: string | null;
  created_at: string;
  customer?: Customer;
  cashier?: Profile;
}

export interface TransactionItem {
  id: string;
  transaction_id: string;
  product_service_id: string;
  quantity: number;
  price: number;
  employee_id: string | null;
  commission_amount: number;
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
  created_at: string;
  user?: Profile;
}
