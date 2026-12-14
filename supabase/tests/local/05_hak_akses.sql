\set QUIET on
\pset tuples_only on
\pset format unaligned
SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000a1',false) IS NOT NULL; SET ROLE authenticated;
SELECT 'T100 batal dua kali: '||t.try(format('SELECT public.set_transaction_void(%L, %L, %L)', (SELECT id FROM public.transactions WHERE checkout_request_id='req-1'), 'void', 'lagi lagi'));
SELECT 'T101 tolak tanpa pengajuan: '||t.try(format('SELECT public.set_transaction_void(%L, %L, NULL)', (SELECT id FROM public.transactions WHERE checkout_request_id='req-2'), 'reject'));
SELECT 'T102 pemilik outlet lain? transaksi acak: '||t.try(format('SELECT public.set_transaction_void(%L, %L, %L)', gen_random_uuid(), 'void', 'x'));
RESET ROLE;
SELECT 'T103 alasan tetap: '||void_reason FROM public.transactions WHERE checkout_request_id='req-1';
-- Hak akses untuk anon atas objek baru (harus semuanya false kecuali yang memang publik)
SELECT 'anon fungsi: '||p.proname||' = '||has_function_privilege('anon', p.oid, 'EXECUTE')
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname='public' AND p.proname IN ('process_checkout_v3','process_checkout_v2','set_transaction_void','set_staff_permissions','adjust_stock','set_service_employees','get_public_service_employees','get_public_promos','create_payslip','submit_attendance_request','cancel_attendance_request','decide_attendance_request','has_permission','acting_staff_id','write_audit','restore_stock','start_staff_session','create_pin_staff')
ORDER BY 1;
SELECT 'anon tabel: '||c.relname||' select='||has_table_privilege('anon', c.oid, 'SELECT')||' rls='||c.relrowsecurity
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relname IN ('stock_movements','service_employees','employee_profiles','employee_events','cash_advances','cash_advance_payments','attendance_requests','transaction_payments','invoice_counters','staff_sessions')
ORDER BY 1;
SELECT 'authenticated tulis langsung: '||c.relname||' ins='||has_table_privilege('authenticated', c.oid, 'INSERT')||' upd='||has_table_privilege('authenticated', c.oid, 'UPDATE')
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relname IN ('stock_movements','service_employees','cash_advance_payments','attendance_requests','transaction_payments','invoice_counters','cash_advances')
ORDER BY 1;
