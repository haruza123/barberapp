import { NextRequest, NextResponse } from 'next/server';
import { verifySession } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase-admin';
import { one } from '@/lib/relation';

export const dynamic = 'force-dynamic';

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await verifySession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { id } = await params;
  const supabase = createAdminClient();

  const { data: tx, error } = await supabase
    .from('transactions')
    .select(`
      id, outlet_id, total_amount, discount, payment_method, status, created_at,
      void_reason, voided_by, cash_received,
      outlets(name),
      customers(id, name, phone),
      cashier:profiles!transactions_cashier_id_fkey(id, name, email),
      transaction_items(
        quantity, price, commission_amount, product_service_id, employee_id,
        products_services(name, type),
        profiles(name)
      )
    `)
    .eq('id', id)
    .single();

  if (error || !tx) {
    return NextResponse.json({ error: 'Transaction not found' }, { status: 404 });
  }

  const raw = tx as Record<string, unknown>;
  const outlet = one<{ name: string }>(raw.outlets);
  const customer = one(raw.customers);
  const cashier = one(raw.cashier);
  const items = (raw.transaction_items as Record<string, unknown>[] | null) || [];

  // voided_by is a uuid referencing profiles, resolve the name
  let voidedByName: string | null = null;
  if (raw.voided_by) {
    const { data: voider } = await supabase
      .from('profiles')
      .select('name')
      .eq('id', String(raw.voided_by))
      .single();
    voidedByName = voider?.name ? String(voider.name) : String(raw.voided_by);
  }

  const detail = {
    id: String(raw.id),
    outlet_id: String(raw.outlet_id || ''),
    outlet_name: outlet?.name || '-',
    customer_name: customer ? String(customer.name) : null,
    cashier_name: cashier ? String(cashier.name) : null,
    total_amount: Number(raw.total_amount) || 0,
    discount: Number(raw.discount) || 0,
    payment_method: String(raw.payment_method || 'cash'),
    status: String(raw.status),
    created_at: raw.created_at ? String(raw.created_at) : null,
    void_reason: raw.void_reason ? String(raw.void_reason) : null,
    voided_by: voidedByName,
    cash_received: raw.cash_received != null ? Number(raw.cash_received) : null,
    customer: customer
      ? {
          id: String(customer.id),
          name: String(customer.name),
          phone: customer.phone ? String(customer.phone) : null,
        }
      : null,
    cashier: cashier
      ? {
          id: String(cashier.id),
          name: String(cashier.name),
          email: String(cashier.email || ''),
        }
      : null,
    items: items.map((item) => {
      const product = one(item.products_services);
      const employee = one(item.profiles);
      return {
        product_name: product ? String(product.name) : '-',
        type: product ? String(product.type) : 'service',
        quantity: Number(item.quantity) || 1,
        price: Number(item.price) || 0,
        employee_name: employee ? String(employee.name) : null,
        commission_amount: Number(item.commission_amount) || 0,
        product_service_id: String(item.product_service_id || ''),
      };
    }),
  };

  return NextResponse.json(detail);
}
