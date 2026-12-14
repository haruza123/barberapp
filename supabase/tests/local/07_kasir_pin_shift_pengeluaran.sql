\set QUIET on
\pset tuples_only on
\pset format unaligned
\set O '00000000-0000-0000-0000-00000000000f'
\set KASIR '00000000-0000-0000-0000-0000000000a2'
\set PIN '00000000-0000-0000-0000-0000000000e1'
SELECT set_config('request.jwt.claim.sub','',false) IS NOT NULL;
DELETE FROM public.cash_deposits; UPDATE public.transactions SET shift_id = NULL; DELETE FROM public.cash_shifts; DELETE FROM public.expenses;
UPDATE public.staff_sessions SET ended_at = now() WHERE ended_at IS NULL;
SELECT set_config('request.jwt.claim.sub', :'KASIR', false) IS NOT NULL; SET ROLE authenticated;
SELECT 'S01 buka shift tanpa PIN: '||(public.open_shift(100000, null) IS NOT NULL);
RESET ROLE; SELECT set_config('request.jwt.claim.sub','',false) IS NOT NULL;
SELECT 'S02 dibuka oleh: '||(SELECT name FROM public.profiles WHERE id = opened_by) FROM public.cash_shifts;
INSERT INTO public.staff_sessions (device_user_id, staff_id, outlet_id) VALUES (:'KASIR', :'PIN', :'O');
SELECT set_config('request.jwt.claim.sub', :'KASIR', false) IS NOT NULL; SET ROLE authenticated;
SELECT 'S03 pengeluaran oleh kasir PIN: '||t.try(format('WITH i AS (INSERT INTO public.expenses (outlet_id, amount, description, cashier_id) VALUES (%L, 15000, %L, %L) RETURNING cashier_id) SELECT (SELECT name FROM public.profiles WHERE id = i.cashier_id) FROM i', :'O', 'Beli air', :'KASIR'));
SELECT 'S04 tutup shift: '||t.try('SELECT (public.close_shift(85000, null, 0) IS NOT NULL)::text');
RESET ROLE; SELECT set_config('request.jwt.claim.sub','',false) IS NOT NULL;
SELECT 'S05 ditutup oleh: '||coalesce((SELECT name FROM public.profiles WHERE id = closed_by),'(belum)') FROM public.cash_shifts;
UPDATE public.staff_sessions SET ended_at = now() WHERE ended_at IS NULL;
