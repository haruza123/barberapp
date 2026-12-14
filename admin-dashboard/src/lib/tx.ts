import { one } from '@/lib/relation';
import type { TransactionRow } from '@/types';

export const TX_LIST_SELECT =
  'id, outlet_id, total_amount, discount, payment_method, status, created_at, outlets(name), customers(name), cashier:profiles!transactions_cashier_id_fkey(name)';

export function mapTxRow(tx: Record<string, unknown>): TransactionRow {
  return {
    id: String(tx.id),
    outlet_id: tx.outlet_id ? String(tx.outlet_id) : null,
    outlet_name: one<{ name: string }>(tx.outlets)?.name || '-',
    customer_name: one<{ name: string }>(tx.customers)?.name || null,
    cashier_name: one<{ name: string }>(tx.cashier)?.name || null,
    total_amount: Number(tx.total_amount) || 0,
    discount: Number(tx.discount) || 0,
    payment_method: String(tx.payment_method || 'cash'),
    status: String(tx.status || 'success'),
    created_at: tx.created_at ? String(tx.created_at) : null,
  };
}
