\set QUIET on
\pset tuples_only on
\pset format unaligned
\set O '00000000-0000-0000-0000-00000000000f'
\set OWNER '00000000-0000-0000-0000-0000000000a1'
\set KASIR '00000000-0000-0000-0000-0000000000a2'
\set BA '00000000-0000-0000-0000-0000000000b1'
\set BB '00000000-0000-0000-0000-0000000000b2'
\set SVC '00000000-0000-0000-0000-0000000000c1'
\set PRD '00000000-0000-0000-0000-0000000000c2'
\set CUST '00000000-0000-0000-0000-0000000000d1'
-- peran berganti -> izin bawaan peran baru
UPDATE public.profiles SET role='employee' WHERE id=:'KASIR';
UPDATE public.profiles SET role='cashier' WHERE id=:'KASIR';
SELECT 'T01 izin kasir setelah ganti peran = '||array_length(permissions,1) FROM public.profiles WHERE id=:'KASIR';

-- masuk sebagai kasir
SELECT set_config('request.jwt.claim.sub', :'KASIR', false) IS NOT NULL;
SET ROLE authenticated;

-- T02 checkout biasa (v3, tanpa pajak): 1 layanan + 2 produk
SELECT 'T02 checkout: '||(public.process_checkout_v3('req-1', :'O', :'CUST', :'KASIR', 135000, 0, 'cash', 150000,
  jsonb_build_array(
    jsonb_build_object('product_service_id', :'SVC', 'quantity', 1, 'price', 35000, 'employee_id', :'BA', 'commission_amount', 5000),
    jsonb_build_object('product_service_id', :'PRD', 'quantity', 2, 'price', 50000, 'employee_id', null, 'commission_amount', 0)),
  null, now(), null))::text;
SELECT 'T03 kirim ulang sama: '||(public.process_checkout_v3('req-1', :'O', :'CUST', :'KASIR', 135000, 0, 'cash', 150000, '[]'::jsonb, null, now(), null) ->> 'invoice_number');
SELECT 'T04 v2 lama: '||public.process_checkout_v2('req-2', :'O', :'CUST', :'KASIR', 35000, 0, 'qris', 0,
  jsonb_build_array(jsonb_build_object('product_service_id', :'SVC', 'quantity', 1, 'price', 35000, 'employee_id', :'BA', 'commission_amount', 5000)),
  null, now(), null)::text IS NOT NULL;
RESET ROLE;
SELECT 'T05 stok produk = '||stock FROM public.products_services WHERE id=:'PRD';
SELECT 'T06 mutasi: '||string_agg(type||':'||qty_before||'>'||qty_after||coalesce(' tx='||(transaction_id IS NOT NULL)::text,'')||' oleh '||coalesce(actor_name,'-'), ' | ' ORDER BY created_at) FROM public.stock_movements;
SELECT 'T07 transaksi: '||invoice_number||' total='||total_amount||' pajak='||tax_amount||' metode='||payment_method FROM public.transactions ORDER BY created_at;
SELECT 'T08 pembayaran: '||count(*)||' baris, jumlah '||sum(amount) FROM public.transaction_payments;
SELECT 'T09 aturan komisi tersalin: '||count(*) FILTER (WHERE commission_rule IS NOT NULL)||'/'||count(*) FROM public.transaction_items;
