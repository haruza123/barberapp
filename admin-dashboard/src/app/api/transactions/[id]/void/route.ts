import { NextRequest, NextResponse } from 'next/server';
import { verifySession } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase-admin';
import { one } from '@/lib/relation';
import { logAdminAction } from '@/lib/admin-log';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await verifySession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { id } = await params;
  const { reason } = (await req.json()) as { reason?: string };
  if (!reason?.trim()) {
    return NextResponse.json({ error: 'Alasan void wajib diisi' }, { status: 400 });
  }

  const supabase = createAdminClient();

  const { data: tx, error: txErr } = await supabase
    .from('transactions')
    .select(`
      id, status, outlet_id, customer_id, total_amount,
      transaction_items(
        quantity, price, commission_amount, product_service_id,
        products_services(type)
      )
    `)
    .eq('id', id)
    .single();

  if (txErr || !tx) {
    return NextResponse.json({ error: 'Transaksi tidak ditemukan' }, { status: 404 });
  }

  if (tx.status === 'cancelled') {
    return NextResponse.json({ error: 'Transaksi sudah di-void' }, { status: 400 });
  }

  // 1. Flip transaction status — voided_by is a text field for admin username
  const { error: updateErr } = await supabase
    .from('transactions')
    .update({ status: 'cancelled', void_reason: reason })
    .eq('id', id);

  if (updateErr) {
    return NextResponse.json({ error: `Gagal update status: ${updateErr.message}` }, { status: 500 });
  }

  // 2. Reverse product stock (only for product-type items)
  const items = (tx.transaction_items as Record<string, unknown>[]) || [];
  for (const item of items) {
    const product = one(item.products_services);
    const productType = product?.type ? String(product.type) : 'service';

    if (productType === 'product') {
      const psId = String(item.product_service_id);
      const qty = Number(item.quantity) || 1;
      const { data: ps } = await supabase
        .from('products_services')
        .select('stock')
        .eq('id', psId)
        .single();
      if (ps) {
        await supabase
          .from('products_services')
          .update({ stock: (ps.stock || 0) + qty })
          .eq('id', psId);
      }
    }
  }

  // 3. Reduce customer loyalty points if column exists
  if (tx.customer_id) {
    try {
      const loyaltyReduction = Math.floor(Number(tx.total_amount) / 10000);
      if (loyaltyReduction > 0) {
        const { data: cust } = await supabase
          .from('customers')
          .select('loyalty_points')
          .eq('id', tx.customer_id)
          .single();
        if (cust && cust.loyalty_points != null) {
          const newPoints = Math.max(0, (cust.loyalty_points || 0) - loyaltyReduction);
          await supabase
            .from('customers')
            .update({ loyalty_points: newPoints })
            .eq('id', tx.customer_id);
        }
      }
    } catch {
      // loyalty_points column may not exist if migration not applied
    }
  }

  // 4. Log admin action
  await logAdminAction(supabase, session.username, {
    action: 'force_void',
    target_type: 'transaction',
    target_id: id,
    details: { reason, original_status: tx.status, amount: tx.total_amount, items_reversed: items.length },
  });

  return NextResponse.json({ success: true });
}
