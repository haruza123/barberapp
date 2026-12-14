\set QUIET on
\pset tuples_only on
\pset format unaligned
\set O '00000000-0000-0000-0000-00000000000f'
\set OWNER '00000000-0000-0000-0000-0000000000a1'
\set KASIR '00000000-0000-0000-0000-0000000000a2'
\set BA '00000000-0000-0000-0000-0000000000b1'
\set BB '00000000-0000-0000-0000-0000000000b2'
\set PIN '00000000-0000-0000-0000-0000000000e1'
\set SVC '00000000-0000-0000-0000-0000000000c1'
\set PRD '00000000-0000-0000-0000-0000000000c2'
\set CUST '00000000-0000-0000-0000-0000000000d1'
CREATE SCHEMA IF NOT EXISTS t; GRANT ALL ON SCHEMA t TO authenticated;
CREATE OR REPLACE FUNCTION t.try(p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE r text; BEGIN EXECUTE p_sql INTO r; RETURN 'OK '||coalesce(r,''); EXCEPTION WHEN OTHERS THEN RETURN 'DITOLAK: '||SQLERRM; END $$;
CREATE OR REPLACE FUNCTION t.as_user(p uuid) RETURNS text LANGUAGE sql AS $$ SELECT set_config('request.jwt.claim.sub', p::text, false) $$;
SELECT set_config('request.jwt.claim.sub','',false) IS NOT NULL;
UPDATE public.payslips SET payment_status='pending';
DELETE FROM public.payslips;
DELETE FROM public.cash_advances;
DELETE FROM public.employee_events; DELETE FROM public.employee_profiles;
DELETE FROM public.attendance_requests; DELETE FROM public.attendance;
DELETE FROM public.staff_sessions;
UPDATE public.profiles SET basic_salary = 0 WHERE id = '00000000-0000-0000-0000-0000000000b1';
UPDATE public.products_services SET stock = 11 WHERE id = :'PRD';

-- ===== Pembatalan lewat fungsi =====
SELECT t.as_user(:'KASIR') IS NOT NULL; SET ROLE authenticated;
SELECT 'T40 kasir batal langsung: '||t.try(format('SELECT public.set_transaction_void(%L, %L, %L)', (SELECT id FROM public.transactions WHERE checkout_request_id='req-1'), 'void', 'salah input'));
SELECT 'T41 kasir ajukan tanpa alasan: '||t.try(format('SELECT public.set_transaction_void(%L, %L, NULL)', (SELECT id FROM public.transactions WHERE checkout_request_id='req-1'), 'request'));
SELECT 'T42 kasir ajukan: '||t.try(format('SELECT public.set_transaction_void(%L, %L, %L)', (SELECT id FROM public.transactions WHERE checkout_request_id='req-1'), 'request', 'salah input'));
SELECT 'T42b kasir menyetujui sendiri: '||t.try(format('SELECT public.set_transaction_void(%L, %L, NULL)', (SELECT id FROM public.transactions WHERE checkout_request_id='req-1'), 'void'));
SELECT t.as_user(:'OWNER') IS NOT NULL;
SELECT 'T43 pemilik setujui: '||t.try(format('SELECT public.set_transaction_void(%L, %L, NULL)', (SELECT id FROM public.transactions WHERE checkout_request_id='req-1'), 'void'));
SELECT 'T43b batal dua kali: '||t.try(format('SELECT public.set_transaction_void(%L, %L, %L)', (SELECT id FROM public.transactions WHERE checkout_request_id='req-1'), 'void', 'lagi'));
RESET ROLE; SELECT set_config('request.jwt.claim.sub','',false) IS NOT NULL;
SELECT 'T44 stok setelah batal (11 + 2) = '||stock FROM public.products_services WHERE id = :'PRD';
SELECT 'T45 '||status||' alasan='||void_reason||' voided_by pemilik='||(voided_by = :'OWNER')::text||' voided_at='||(voided_at IS NOT NULL)::text FROM public.transactions WHERE checkout_request_id='req-1';
SELECT 'T46 audit: '||string_agg(action||' oleh '||coalesce(user_name,'-'), ' | ' ORDER BY created_at) FROM public.audit_logs WHERE action LIKE '%void%';
SELECT 'T47 mutasi batal: '||type||' '||qty_change||' tx='||(transaction_id IS NOT NULL) FROM public.stock_movements WHERE type='void';
SELECT 'T48 poin setelah batal = '||loyalty_points FROM public.customers WHERE id = :'CUST';

-- ===== Kasir PIN di perangkat akun kasir =====
INSERT INTO public.profiles (id, outlet_id, name, role) VALUES (:'PIN', :'O', 'Kasir PIN', 'cashier') ON CONFLICT DO NOTHING;
INSERT INTO public.staff_sessions (device_user_id, staff_id, outlet_id) VALUES (:'KASIR', :'PIN', :'O');
UPDATE public.profiles SET permissions = array_append(permissions, 'voidTransaction') WHERE id = :'PIN';
SELECT t.as_user(:'KASIR') IS NOT NULL; SET ROLE authenticated;
SELECT 'T60 staf bertugas = Kasir PIN: '||(public.acting_staff_id() = :'PIN')::text||', izin batal: '||public.has_permission('voidTransaction');
SELECT 'T61 checkout atas nama kasir PIN: '||(public.process_checkout_v3('req-61b', :'O', :'CUST', :'PIN', 35000, 0, 'cash', 35000,
  jsonb_build_array(jsonb_build_object('product_service_id', :'SVC', 'quantity', 1, 'price', 35000, 'employee_id', :'BA', 'commission_amount', 5000)), null, now(), null) ->> 'invoice_number');
SELECT 'T62 kasir PIN berizin batal langsung: '||t.try(format('SELECT public.set_transaction_void(%L, %L, %L)', (SELECT id FROM public.transactions WHERE checkout_request_id='req-61b'), 'void', 'uji pin'));
RESET ROLE; SELECT set_config('request.jwt.claim.sub','',false) IS NOT NULL;
SELECT 'T63 dibatalkan oleh: '||(SELECT name FROM public.profiles WHERE id = voided_by) FROM public.transactions WHERE checkout_request_id='req-61b';
UPDATE public.staff_sessions SET ended_at = now() WHERE staff_id = :'PIN';

-- ===== Izin: operatePos dicabut =====
UPDATE public.profiles SET permissions = array_remove(permissions, 'operatePos') WHERE id = :'KASIR';
SELECT t.as_user(:'KASIR') IS NOT NULL; SET ROLE authenticated;
SELECT 'T65 checkout tanpa izin kasir: '||t.try(format($q$SELECT public.process_checkout_v3('req-65b', %L, %L, %L, 35000, 0, 'cash', 35000,
  '[{"product_service_id":"%s","quantity":1,"price":35000,"employee_id":"%s","commission_amount":0}]'::jsonb, null, now(), null)::text$q$, :'O', :'CUST', :'KASIR', :'SVC', :'BA'));
SELECT 'T66 kasir ubah izin sendiri: '||t.try(format($q$WITH u AS (UPDATE public.profiles SET permissions = public.all_permissions() WHERE id = %L RETURNING 1) SELECT count(*)::text FROM u$q$, :'KASIR'));
SELECT t.as_user(:'OWNER') IS NOT NULL;
SELECT 'T67 pemilik atur izin: '||array_length(public.set_staff_permissions(:'KASIR', public.default_permissions('cashier') || ARRAY['bukanIzin']), 1);

-- ===== Kepegawaian dan gaji =====
INSERT INTO public.employee_profiles (profile_id, outlet_id, position, start_date) VALUES (:'BA', :'O', 'Barber', '2026-01-05');
UPDATE public.employee_profiles SET position = 'Barber Senior' WHERE profile_id = :'BA';
UPDATE public.profiles SET basic_salary = 3000000 WHERE id = :'BA';
SELECT 'T70 riwayat: '||string_agg(title||coalesce(' '||old_value||'>'||new_value, coalesce(' '||new_value,'')), ' | ' ORDER BY created_at) FROM public.employee_events WHERE profile_id = :'BA';
INSERT INTO public.cash_advances (outlet_id, profile_id, amount, remaining, advance_date) VALUES (:'O', :'BA', 500000, 1, '2026-12-01'), (:'O', :'BA', 300000, 300000, '2026-12-05');
SELECT 'T71 sisa kasbon awal: '||string_agg(remaining::text, ',' ORDER BY advance_date) FROM public.cash_advances;
SELECT 'T72 slip (potong maks 600rb): '||public.create_payslip(:'BA', '2026-11-01', '2026-11-30', 3000000, 400000, 200000, 100000, 600000, '{"earnings":[]}'::jsonb)::text;
SELECT 'T73 sisa kasbon: '||string_agg(remaining::text, ',' ORDER BY advance_date) FROM public.cash_advances;
SELECT 'T74 slip bersinggungan: '||t.try(format('SELECT public.create_payslip(%L, %L, %L, 1, 0, 0, 0)::text', :'BA', '2026-11-30', '2026-12-31'));
SELECT 'T75 slip: pokok='||basic_salary||' potongan='||deductions||' kasbon='||advance_deduction||' bersih='||net_salary FROM public.payslips;
SELECT 'T76 hapus kasbon yang sudah dipotong: '||t.try(format($q$WITH d AS (DELETE FROM public.cash_advances WHERE profile_id = %L RETURNING 1) SELECT count(*)::text FROM d$q$, :'BA'));
SELECT 'T77 hapus slip pending: '||t.try($q$WITH d AS (DELETE FROM public.payslips RETURNING 1) SELECT count(*)::text FROM d$q$);
SELECT 'T78 kasbon kembali: '||string_agg(remaining::text, ',' ORDER BY advance_date) FROM public.cash_advances;
SELECT 'T79 slip potong semua kasbon: '||public.create_payslip(:'BA', '2026-11-01', '2026-11-30', 3000000, 0, 0, 0)::text;
SELECT t.as_user(:'KASIR') IS NOT NULL;
SELECT 'T80 kasir membaca data kepegawaian / kasbon orang lain: '||(SELECT count(*) FROM public.employee_profiles)||' / '||(SELECT count(*) FROM public.cash_advances);
SELECT 'T81 kasir membuat slip: '||t.try(format('SELECT public.create_payslip(%L, %L, %L, 1, 0, 0, 0)::text', :'BB', '2026-11-01', '2026-11-30'));

-- ===== Pengajuan absensi =====
SELECT 'T90 kasir ajukan sakit 3 hari: '||(public.submit_attendance_request('sakit', '2026-12-20', '2026-12-22', 'Demam') IS NOT NULL);
SELECT 'T91 tumpang tindih: '||t.try($q$SELECT public.submit_attendance_request('izin', '2026-12-22', '2026-12-23', 'x')::text$q$);
SELECT 'T92 kasir memutuskan sendiri: '||t.try(format('SELECT public.decide_attendance_request(%L, true)', (SELECT id FROM public.attendance_requests LIMIT 1)));
SELECT t.as_user(:'OWNER') IS NOT NULL;
SELECT 'T93 pemilik melihat pengajuan: '||count(*) FROM public.attendance_requests WHERE status='pending';
SELECT 'T94 pemilik setujui: '||public.decide_attendance_request((SELECT id FROM public.attendance_requests LIMIT 1), true, 'Lekas sembuh');
SELECT 'T95 putuskan dua kali: '||t.try(format('SELECT public.decide_attendance_request(%L, false)', (SELECT id FROM public.attendance_requests LIMIT 1)));
RESET ROLE; SELECT set_config('request.jwt.claim.sub','',false) IS NOT NULL;
SELECT 'T96 absensi tercatat: '||count(*)||' hari, '||min(status)||', "'||min(notes)||'"' FROM public.attendance WHERE user_id = :'KASIR';
SELECT 'T97 audit perubahan: '||string_agg(DISTINCT action, ', ') FROM public.audit_logs WHERE old_value IS NOT NULL OR new_value IS NOT NULL;
