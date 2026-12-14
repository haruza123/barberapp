export interface AdminAction {
  id: string;
  admin_email: string;
  action: string;
  target_type: string;
  target_id: string | null;
  details: string | null;
  created_at: string;
}

export interface DashboardStats {
  range_days: number;
  from: string;
  to: string;
  revenue: number;
  revenue_prev: number;
  transactions: number;
  transactions_prev: number;
  cancelled_count: number;
  cancelled_amount: number;
  today: { revenue: number; transactions: number };
  by_payment: { method: string; amount: number; count: number }[];
  daily: { date: string; amount: number; count: number }[];
  by_outlet: { id: string; name: string; revenue: number; count: number }[];
  outlets_total: number;
  outlets_idle: number;
  bookings_pending: number;
  accounts_disabled: number;
  recent_transactions: TransactionRow[];
  recent_activity: MergedAuditEntry[];
}

export interface TransactionRow {
  id: string;
  outlet_name: string;
  outlet_id?: string | null;
  customer_name: string | null;
  cashier_name: string | null;
  total_amount: number;
  discount: number;
  payment_method: string;
  status: string;
  created_at: string | null;
}

export interface TransactionDetail extends TransactionRow {
  outlet_id: string;
  items: {
    product_name: string;
    type: string;
    quantity: number;
    price: number;
    employee_name: string | null;
    commission_amount: number;
    product_service_id: string;
  }[];
  customer: {
    id: string;
    name: string;
    phone: string | null;
  } | null;
  cashier: { id: string; name: string; email: string } | null;
  void_reason: string | null;
  voided_by: string | null;
  cash_received: number | null;
}

export interface UserRow {
  id: string;
  name: string;
  email: string;
  role: string;
  outlet_name: string | null;
  phone: string | null;
  created_at: string | null;
  disabled: boolean;
  last_sign_in_at: string | null;
}

export interface UserDetail extends UserRow {
  outlet_id: string | null;
  basic_salary: number;
  commission_percentage: number;
  attendance_summary: { present: number; late: number; absent: number; leave: number };
  commission_total_30d: number;
  transaction_count_30d: number;
}

export interface MergedAuditEntry {
  id: string;
  source: 'app' | 'admin';
  outlet_name: string | null;
  user_name: string | null;
  action: string;
  target_type: string | null;
  target_id: string | null;
  details: string | null;
  created_at: string;
}

export interface FilterConfig {
  key: string;
  label: string;
  type: 'text' | 'select' | 'date';
  options?: { label: string; value: string }[];
  placeholder?: string;
}

export interface OutletRow {
  id: string;
  name: string;
  address: string | null;
  phone: string | null;
  created_at: string | null;
  owners: string[];
  staff_count: number;
  revenue_30d: number;
  transactions_30d: number;
  last_transaction_at: string | null;
}

export interface OutletDetail extends OutletRow {
  shift_start_time: string | null;
  shift_end_time: string | null;
  requires_dp: boolean;
  dp_type: string | null;
  dp_amount: number;
  has_location: boolean;
  has_qris: boolean;
  staff: { id: string; name: string; role: string; email: string }[];
  recent_transactions: TransactionRow[];
  bookings_pending: number;
  customers: number;
}
