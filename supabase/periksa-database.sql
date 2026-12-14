-- BarberEase: pemeriksaan database (BACA SAJA, tidak mengubah apa pun).
-- Hasilnya satu sel JSON berisi struktur dan hitungan; tidak memuat nama, email, atau isi transaksi.
-- Cara pakai: Supabase Dashboard > SQL Editor > New query > tempel > Run > salin isi selnya.
select jsonb_pretty(jsonb_build_object(
  'versi_postgres', current_setting('server_version'),

  -- Tahap mana yang sudah aktif (true = objeknya ada)
  'tahap', jsonb_build_object(
    't1_pin_staf_20261213', to_regclass('public.staff_sessions') is not null,
    't2_faktur_20261214', to_regclass('public.transaction_payments') is not null,
    't3_promo_tip_poin_20261215', exists (select 1 from information_schema.columns where table_schema='public' and table_name='outlets' and column_name='points_earn_per'),
    't4_izin_audit_20261216', exists (select 1 from information_schema.columns where table_schema='public' and table_name='profiles' and column_name='permissions'),
    't4_fungsi_batal', exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='set_transaction_void'),
    't5_stok_20261217', to_regclass('public.stock_movements') is not null,
    't6_pajak_gaji_20261218', to_regclass('public.attendance_requests') is not null,
    'pin_hash_20261205', to_regclass('public.staff_pins') is not null,
    'shift_20261206', to_regclass('public.cash_shifts') is not null
  ),

  'tabel_public', (select jsonb_agg(c.relname order by c.relname) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r'),

  -- Fungsi checkout yang hidup: jumlah argumen dan sidik isinya
  'fungsi_checkout', (select jsonb_agg(jsonb_build_object('nama', p.proname, 'argumen', p.pronargs, 'panjang', length(p.prosrc), 'md5', md5(p.prosrc)) order by p.proname, p.pronargs)
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname like 'process_checkout%'),

  -- Aturan tabel transaksi (apakah 'pending_void' diizinkan)
  'aturan_transaksi', (select jsonb_agg(jsonb_build_object('nama', conname, 'isi', pg_get_constraintdef(oid)) order by conname) from pg_constraint where conrelid = to_regclass('public.transactions') and contype='c'),
  'kebijakan_transaksi', (select jsonb_agg(jsonb_build_object('nama', polname, 'cmd', polcmd, 'using', pg_get_expr(polqual, polrelid), 'check', pg_get_expr(polwithcheck, polrelid)) order by polname) from pg_policy where polrelid = to_regclass('public.transactions')),
  'trigger_transaksi', (select jsonb_agg(tgname order by tgname) from pg_trigger where tgrelid = to_regclass('public.transactions') and not tgisinternal),
  'trigger_profil', (select jsonb_agg(tgname order by tgname) from pg_trigger where tgrelid = to_regclass('public.profiles') and not tgisinternal),
  'trigger_produk', (select jsonb_agg(tgname order by tgname) from pg_trigger where tgrelid = to_regclass('public.products_services') and not tgisinternal),

  -- Keamanan
  'tabel_tanpa_rls', (select coalesce(jsonb_agg(c.relname order by c.relname), '[]') from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and not c.relrowsecurity),
  'tabel_rls_tanpa_kebijakan', (select coalesce(jsonb_agg(c.relname order by c.relname), '[]') from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and c.relrowsecurity and not exists (select 1 from pg_policy p where p.polrelid=c.oid)),
  'kebijakan_untuk_anon', (select coalesce(jsonb_agg(jsonb_build_object('tabel', c.relname, 'nama', p.polname, 'cmd', p.polcmd, 'using', pg_get_expr(p.polqual, p.polrelid)) order by c.relname, p.polname), '[]')
    from pg_policy p join pg_class c on c.oid=p.polrelid join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and (p.polroles = '{0}' or (select oid from pg_roles where rolname='anon') = any (p.polroles))
      and (pg_get_expr(p.polqual, p.polrelid) is null or pg_get_expr(p.polqual, p.polrelid) not like '%auth.uid()%' and pg_get_expr(p.polqual, p.polrelid) not like '%get_user_%' and pg_get_expr(p.polqual, p.polrelid) not like '%caller_owns_outlet%')),
  'fungsi_definer_bisa_dipanggil_anon', (select coalesce(jsonb_agg(p.proname order by p.proname), '[]') from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.prosecdef and p.prorettype <> 'trigger'::regtype and has_function_privilege('anon', p.oid, 'EXECUTE')),
  'fungsi_definer_tanpa_search_path', (select coalesce(jsonb_agg(p.proname order by p.proname), '[]') from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.prosecdef and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')),

  -- Data (hitungan saja)
  'data', jsonb_build_object(
    'outlet', (select count(*) from public.outlets),
    'profil_per_peran', (select jsonb_object_agg(role, n) from (select role, count(*) n from public.profiles group by role) s),
    'profil_tanpa_outlet', (select count(*) from public.profiles where outlet_id is null),
    'profil_tanpa_email', (select count(*) from public.profiles where email is null),
    'transaksi_per_status', (select jsonb_object_agg(status, n) from (select status, count(*) n from public.transactions group by status) s),
    'transaksi_tanpa_item', (select count(*) from public.transactions t where not exists (select 1 from public.transaction_items i where i.transaction_id = t.id)),
    'transaksi_total_beda_dari_item_wajar_bila_ada_dp', (select count(*) from public.transactions t where t.status = 'success'
        and abs(t.total_amount + coalesce(t.discount, 0) - (select coalesce(sum(i.price * i.quantity), 0) from public.transaction_items i where i.transaction_id = t.id)) > 1),
    'checkout_ganda', (select count(*) from (select 1 from public.transactions where checkout_request_id is not null group by outlet_id, cashier_id, checkout_request_id having count(*) > 1) s),
    'item_tanpa_barber_pada_layanan', (select count(*) from public.transaction_items i join public.products_services p on p.id = i.product_service_id where p.type = 'service' and i.employee_id is null),
    'produk', (select count(*) from public.products_services where type = 'product'),
    'layanan', (select count(*) from public.products_services where type = 'service'),
    'produk_stok_minus', (select count(*) from public.products_services where type = 'product' and stock < 0),
    'harga_nol_atau_minus', (select count(*) from public.products_services where price <= 0),
    'pelanggan', (select count(*) from public.customers),
    'slip_gaji_per_status', (select jsonb_object_agg(payment_status, n) from (select payment_status, count(*) n from public.payslips group by payment_status) s),
    'transaksi_pertama', (select min(created_at)::date from public.transactions),
    'transaksi_terakhir', (select max(created_at)::date from public.transactions)
  ),

  -- Riwayat migrasi yang dicatat CLI (kosong bila semua dijalankan manual)
  'riwayat_migrasi_cli', (select case when to_regclass('supabase_migrations.schema_migrations') is null then '"tabel tidak ada"'::jsonb
    else (select coalesce(jsonb_agg(x), '[]') from (select (xpath('/row/version/text()', r))[1]::text x
          from unnest(xpath('/table/row', query_to_xml('select version from supabase_migrations.schema_migrations order by version', false, false, ''))) r) s) end)
)) as hasil;
