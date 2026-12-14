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
CREATE OR REPLACE FUNCTION t.try(p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE r text; BEGIN EXECUTE p_sql INTO r; RETURN 'OK '||coalesce(r,''); EXCEPTION WHEN OTHERS THEN RETURN 'DITOLAK: '||SQLERRM; END $$;
CREATE OR REPLACE FUNCTION t.as_user(p uuid) RETURNS text LANGUAGE sql AS $$ SELECT set_config('request.jwt.claim.sub', p::text, false) $$;
GRANT ALL ON SCHEMA pg_temp TO authenticated;

-- ===== Pajak di atas harga 11% =====
UPDATE public.outlets SET tax_rate = 11, tax_inclusive = false, points_earn_per = 10000, point_value = 100 WHERE id = :'O';
INSERT INTO public.promos (outlet_id, code, title, discount_type, discount_value, min_order, is_active)
  VALUES (:'O', 'HEMAT10', 'Hemat 10%', 'percent', 10, 0, true) ON CONFLICT DO NOTHING;
SELECT t.as_user(:'KASIR') IS NOT NULL;
SET ROLE authenticated;
SELECT 'T10 pajak di atas harga: '||(public.process_checkout_v3('req-10', :'O', :'CUST', :'KASIR', 38850, 0, 'cash', 40000,
  jsonb_build_array(jsonb_build_object('product_service_id', :'SVC', 'quantity', 1, 'price', 35000, 'employee_id', :'BA', 'commission_amount', 5000)),
  null, now(), null))::text;
-- promo 10% + tip 5000 + pajak: dasar 31500, pajak 3465, total 34965, bayar 39965 (tunai 20000 + qris 19965)
SELECT 'T11 promo+tip+pajak+bayar ganda: '||t.try(format($q$SELECT public.process_checkout_v3('req-11', %L, %L, %L, 34965, 3500, 'cash', 20000,
  '[{"product_service_id":"%s","quantity":1,"price":35000,"employee_id":"%s","commission_amount":5000}]'::jsonb, null, now(), null,
  '[{"method":"cash","amount":20000},{"method":"qris","amount":19965}]'::jsonb, 'hemat10', 5000, %L, 0)::text$q$, :'O', :'CUST', :'KASIR', :'SVC', :'BA', :'BA'));
SELECT 'T12 total tanpa pajak saat promo dipakai: '||t.try(format($q$SELECT public.process_checkout_v3('req-12', %L, %L, %L, 31500, 3500, 'cash', 40000,
  '[{"product_service_id":"%s","quantity":1,"price":35000,"employee_id":"%s","commission_amount":5000}]'::jsonb, null, now(), null,
  null, 'HEMAT10', 0, null, 0)::text$q$, :'O', :'CUST', :'KASIR', :'SVC', :'BA'));
RESET ROLE;
UPDATE public.outlets SET tax_inclusive = true WHERE id = :'O';
SET ROLE authenticated;
SELECT 'T13 pajak termasuk harga: '||(public.process_checkout_v3('req-13', :'O', :'CUST', :'KASIR', 35000, 0, 'qris', 0,
  jsonb_build_array(jsonb_build_object('product_service_id', :'SVC', 'quantity', 1, 'price', 35000, 'employee_id', :'BA', 'commission_amount', 5000)),
  null, now(), null) ->> 'tax_amount');
RESET ROLE;
UPDATE public.outlets SET tax_rate = 0 WHERE id = :'O';
SELECT 'T14 poin pelanggan = '||loyalty_points FROM public.customers WHERE id = :'CUST';
SELECT 'T15 snapshot pajak: '||(snapshot->>'tax_name')||' termasuk='||(snapshot->>'tax_inclusive')||' tip='||tip_amount||' promo='||coalesce(promo_code,'-') FROM public.transactions WHERE tax_amount > 0 ORDER BY created_at;

-- ===== Barber per layanan =====
SELECT t.as_user(:'OWNER') IS NOT NULL;
SET ROLE authenticated;
SELECT 'T20 atur barber layanan: '||public.set_service_employees(:'SVC', ARRAY[:'BA']::uuid[]);
SELECT t.as_user(:'KASIR') IS NOT NULL;
SELECT 'T21 kasir mengatur barber layanan: '||t.try(format('SELECT public.set_service_employees(%L, ARRAY[%L]::uuid[])::text', :'SVC', :'BB'));
SELECT 'T22 barber tak ditugaskan: '||t.try(format($q$SELECT public.process_checkout_v3('req-22', %L, %L, %L, 35000, 0, 'cash', 35000,
  '[{"product_service_id":"%s","quantity":1,"price":35000,"employee_id":"%s","commission_amount":0}]'::jsonb, null, now(), null)::text$q$, :'O', :'CUST', :'KASIR', :'SVC', :'BB'));
SELECT 'T23 anon baca barber layanan: '||count(*) FROM public.get_public_service_employees(:'O');

-- ===== Stok =====
SELECT 'T30 stok masuk: '||public.adjust_stock(:'PRD', 'in', 5, 'Restok', 28000, 'CV Maju', 'INV-9');
SELECT 'T31 koreksi tanpa alasan: '||t.try(format('SELECT public.adjust_stock(%L, %L, -1)::text', :'PRD', 'adjust'));
SELECT 'T32 opname: '||public.adjust_stock(:'PRD', 'opname', 12, 'Hitung fisik');
SELECT 'T33 stok minus: '||t.try(format('SELECT public.adjust_stock(%L, %L, -99, %L)::text', :'PRD', 'adjust', 'x'));
UPDATE public.products_services SET stock = 11 WHERE id = :'PRD';
SELECT 'T34 mutasi terlihat kasir: '||string_agg(type||':'||qty_change||coalesce(' ('||reason||')',''), ' | ' ORDER BY created_at) FROM public.stock_movements;

-- ===== Pembatalan =====
SELECT 'T40 kasir batal langsung: '||t.try($q$WITH u AS (UPDATE public.transactions SET status='cancelled', void_reason='salah input' WHERE checkout_request_id='req-1' RETURNING 1) SELECT count(*)::text FROM u$q$);
SELECT 'T41 kasir ajukan tanpa alasan: '||t.try($q$WITH u AS (UPDATE public.transactions SET status='pending_void' WHERE checkout_request_id='req-1' RETURNING 1) SELECT count(*)::text FROM u$q$);
SELECT 'T42 kasir ajukan: '||t.try($q$WITH u AS (UPDATE public.transactions SET status='pending_void', void_reason='salah input' WHERE checkout_request_id='req-1' RETURNING 1) SELECT count(*)::text FROM u$q$);
SELECT t.as_user(:'OWNER') IS NOT NULL;
SELECT 'T43 pemilik setujui: '||t.try($q$WITH u AS (UPDATE public.transactions SET status='cancelled' WHERE checkout_request_id='req-1' RETURNING 1) SELECT count(*)::text FROM u$q$);
RESET ROLE;
SELECT 'T44 stok setelah batal (11 + 2) = '||stock FROM public.products_services WHERE id = :'PRD';
SELECT 'T45 status/voided_by/voided_at: '||status||' '||(voided_by = :'OWNER')::text||' '||(voided_at IS NOT NULL)::text FROM public.transactions WHERE checkout_request_id='req-1';
SELECT 'T46 audit: '||string_agg(action||' oleh '||coalesce(user_name,'-'), ' | ' ORDER BY created_at) FROM public.audit_logs WHERE action LIKE '%void%';
SELECT 'T47 mutasi batal: '||type||' '||qty_change||' tx='||(transaction_id IS NOT NULL) FROM public.stock_movements WHERE type='void';

-- ===== Kunci komisi =====
INSERT INTO public.payslips (user_id, period_start, period_end, basic_salary, net_salary, payment_status, paid_at)
  VALUES (:'BA', (now() AT TIME ZONE 'Asia/Jakarta')::date - 5, (now() AT TIME ZONE 'Asia/Jakarta')::date + 5, 0, 0, 'paid', now());
SELECT t.as_user(:'OWNER') IS NOT NULL;
SET ROLE authenticated;
SELECT 'T50 batal setelah slip dibayar: '||t.try($q$WITH u AS (UPDATE public.transactions SET status='cancelled', void_reason='uji' WHERE checkout_request_id='req-2' RETURNING 1) SELECT count(*)::text FROM u$q$);
RESET ROLE;
DELETE FROM public.payslips WHERE user_id = :'BA' AND payment_status = 'paid' AND false;
