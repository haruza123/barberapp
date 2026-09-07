-- ==========================================
-- DATA DUMMY UNTUK TESTING APLIKASI BARBER
-- Jalankan di SQL Editor Supabase
-- ==========================================
-- PENTING: Ganti YOUR_OUTLET_ID dan YOUR_OWNER_ID dengan ID yang benar!
-- Cara cari: SELECT id FROM outlets; dan SELECT id FROM profiles WHERE role = 'owner';

-- ==========================================
-- LANGKAH 0: Set variabel (GANTI NILAI INI!)
-- ==========================================
DO $$
DECLARE
  v_outlet_id uuid;
  v_owner_id uuid;
  v_emp1_id uuid;  -- Boss (karyawan baru)
  v_emp2_id uuid;  -- Stylist Andi
  v_emp3_id uuid;  -- Stylist Riko
  v_cashier_id uuid;
  v_cat_potong uuid;
  v_cat_treatment uuid;
  v_cat_produk uuid;
  v_svc_potong uuid;
  v_svc_creambath uuid;
  v_svc_coloring uuid;
  v_svc_shaving uuid;
  v_svc_hairmask uuid;
  v_prd_pomade uuid;
  v_prd_shampoo uuid;
  v_prd_wax uuid;
  v_cust1 uuid;
  v_cust2 uuid;
  v_cust3 uuid;
  v_cust4 uuid;
  v_cust5 uuid;
  v_expcat1 uuid;
  v_expcat2 uuid;
  v_expcat3 uuid;
  v_tx_id uuid;
BEGIN
  -- Ambil outlet pertama yang ada
  SELECT id INTO v_outlet_id FROM public.outlets LIMIT 1;
  IF v_outlet_id IS NULL THEN
    RAISE EXCEPTION 'Tidak ada outlet! Daftar dulu via app.';
  END IF;

  -- Ambil owner (cari by role, bisa outlet_id NULL atau match)
  SELECT id INTO v_owner_id FROM public.profiles WHERE role = 'owner' LIMIT 1;
  IF v_owner_id IS NULL THEN
    -- Kalau belum ada owner, ambil profil pertama yang ada dan jadikan owner
    SELECT id INTO v_owner_id FROM public.profiles LIMIT 1;
    IF v_owner_id IS NULL THEN
      RAISE EXCEPTION 'Tidak ada profil! Daftar dulu via app.';
    END IF;
    UPDATE public.profiles SET role = 'owner' WHERE id = v_owner_id;
  END IF;

  -- Pastikan owner terhubung ke outlet
  UPDATE public.profiles SET outlet_id = v_outlet_id WHERE id = v_owner_id AND outlet_id IS NULL;

  -- ==========================================
  -- LANGKAH 1: Buat Karyawan Dummy
  -- Insert ke auth.users dulu (trigger handle_new_user akan auto-create profiles)
  -- Lalu update profiles dengan data lengkap
  -- Password dummy: 'password123' (hashed)
  -- ==========================================

  -- Boss
  v_emp1_id := uuid_generate_v4();
  INSERT INTO auth.users (id, instance_id, email, encrypted_password, email_confirmed_at, raw_user_meta_data, raw_app_meta_data, role, aud, created_at, updated_at, confirmation_token, recovery_token)
  VALUES (v_emp1_id, '00000000-0000-0000-0000-000000000000', 'boss@barber.test', crypt('password123', gen_salt('bf')), NOW(), '{"name":"Boss","role":"employee"}'::jsonb, '{"provider":"email","providers":["email"]}'::jsonb, 'authenticated', 'authenticated', NOW(), NOW(), '', '');
  INSERT INTO auth.identities (id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at)
  VALUES (v_emp1_id, v_emp1_id, jsonb_build_object('sub', v_emp1_id, 'email', 'boss@barber.test'), 'email', v_emp1_id::text, NOW(), NOW(), NOW());
  UPDATE public.profiles SET outlet_id = v_outlet_id, phone = '081200000001', basic_salary = 3500000, commission_percentage = 15 WHERE id = v_emp1_id;

  -- Stylist Andi
  v_emp2_id := uuid_generate_v4();
  INSERT INTO auth.users (id, instance_id, email, encrypted_password, email_confirmed_at, raw_user_meta_data, raw_app_meta_data, role, aud, created_at, updated_at, confirmation_token, recovery_token)
  VALUES (v_emp2_id, '00000000-0000-0000-0000-000000000000', 'andi@barber.test', crypt('password123', gen_salt('bf')), NOW(), '{"name":"Andi Stylist","role":"employee"}'::jsonb, '{"provider":"email","providers":["email"]}'::jsonb, 'authenticated', 'authenticated', NOW(), NOW(), '', '');
  INSERT INTO auth.identities (id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at)
  VALUES (v_emp2_id, v_emp2_id, jsonb_build_object('sub', v_emp2_id, 'email', 'andi@barber.test'), 'email', v_emp2_id::text, NOW(), NOW(), NOW());
  UPDATE public.profiles SET outlet_id = v_outlet_id, phone = '081200000002', basic_salary = 2500000, commission_percentage = 20 WHERE id = v_emp2_id;

  -- Stylist Riko
  v_emp3_id := uuid_generate_v4();
  INSERT INTO auth.users (id, instance_id, email, encrypted_password, email_confirmed_at, raw_user_meta_data, raw_app_meta_data, role, aud, created_at, updated_at, confirmation_token, recovery_token)
  VALUES (v_emp3_id, '00000000-0000-0000-0000-000000000000', 'riko@barber.test', crypt('password123', gen_salt('bf')), NOW(), '{"name":"Riko Stylist","role":"employee"}'::jsonb, '{"provider":"email","providers":["email"]}'::jsonb, 'authenticated', 'authenticated', NOW(), NOW(), '', '');
  INSERT INTO auth.identities (id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at)
  VALUES (v_emp3_id, v_emp3_id, jsonb_build_object('sub', v_emp3_id, 'email', 'riko@barber.test'), 'email', v_emp3_id::text, NOW(), NOW(), NOW());
  UPDATE public.profiles SET outlet_id = v_outlet_id, phone = '081200000003', basic_salary = 2500000, commission_percentage = 20 WHERE id = v_emp3_id;

  -- Kasir Sari
  v_cashier_id := uuid_generate_v4();
  INSERT INTO auth.users (id, instance_id, email, encrypted_password, email_confirmed_at, raw_user_meta_data, raw_app_meta_data, role, aud, created_at, updated_at, confirmation_token, recovery_token)
  VALUES (v_cashier_id, '00000000-0000-0000-0000-000000000000', 'sari@barber.test', crypt('password123', gen_salt('bf')), NOW(), '{"name":"Sari Kasir","role":"cashier"}'::jsonb, '{"provider":"email","providers":["email"]}'::jsonb, 'authenticated', 'authenticated', NOW(), NOW(), '', '');
  INSERT INTO auth.identities (id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at)
  VALUES (v_cashier_id, v_cashier_id, jsonb_build_object('sub', v_cashier_id, 'email', 'sari@barber.test'), 'email', v_cashier_id::text, NOW(), NOW(), NOW());
  UPDATE public.profiles SET outlet_id = v_outlet_id, phone = '081200000004', basic_salary = 2000000, commission_percentage = 0 WHERE id = v_cashier_id;

  -- ==========================================
  -- LANGKAH 2: Kategori
  -- ==========================================
  v_cat_potong := uuid_generate_v4();
  INSERT INTO public.categories (id, outlet_id, name, type) VALUES (v_cat_potong, v_outlet_id, 'Potong Rambut', 'service');

  v_cat_treatment := uuid_generate_v4();
  INSERT INTO public.categories (id, outlet_id, name, type) VALUES (v_cat_treatment, v_outlet_id, 'Treatment', 'service');

  v_cat_produk := uuid_generate_v4();
  INSERT INTO public.categories (id, outlet_id, name, type) VALUES (v_cat_produk, v_outlet_id, 'Produk Styling', 'product');

  -- ==========================================
  -- LANGKAH 3: Produk & Layanan
  -- ==========================================
  -- Layanan
  v_svc_potong := uuid_generate_v4();
  INSERT INTO public.products_services (id, outlet_id, category_id, name, price, cost_price, type, commission_type, commission_value, duration)
  VALUES (v_svc_potong, v_outlet_id, v_cat_potong, 'Potong Rambut Pria', 35000, 0, 'service', 'fixed', 5000, 30);

  v_svc_shaving := uuid_generate_v4();
  INSERT INTO public.products_services (id, outlet_id, category_id, name, price, cost_price, type, commission_type, commission_value, duration)
  VALUES (v_svc_shaving, v_outlet_id, v_cat_potong, 'Cukur Jenggot / Shaving', 20000, 0, 'service', 'fixed', 3000, 15);

  v_svc_creambath := uuid_generate_v4();
  INSERT INTO public.products_services (id, outlet_id, category_id, name, price, cost_price, type, commission_type, commission_value, duration)
  VALUES (v_svc_creambath, v_outlet_id, v_cat_treatment, 'Creambath', 50000, 5000, 'service', 'fixed', 7000, 45);

  v_svc_coloring := uuid_generate_v4();
  INSERT INTO public.products_services (id, outlet_id, category_id, name, price, cost_price, type, commission_type, commission_value, duration)
  VALUES (v_svc_coloring, v_outlet_id, v_cat_treatment, 'Coloring / Pewarnaan', 150000, 30000, 'service', 'percentage', 10, 60);

  v_svc_hairmask := uuid_generate_v4();
  INSERT INTO public.products_services (id, outlet_id, category_id, name, price, cost_price, type, commission_type, commission_value, duration)
  VALUES (v_svc_hairmask, v_outlet_id, v_cat_treatment, 'Hair Mask', 75000, 10000, 'service', 'fixed', 10000, 30);

  -- Produk
  v_prd_pomade := uuid_generate_v4();
  INSERT INTO public.products_services (id, outlet_id, category_id, name, price, cost_price, type, stock, commission_type, commission_value, duration)
  VALUES (v_prd_pomade, v_outlet_id, v_cat_produk, 'Pomade Premium', 85000, 45000, 'product', 25, 'fixed', 5000, 0);

  v_prd_shampoo := uuid_generate_v4();
  INSERT INTO public.products_services (id, outlet_id, category_id, name, price, cost_price, type, stock, commission_type, commission_value, duration)
  VALUES (v_prd_shampoo, v_outlet_id, v_cat_produk, 'Shampoo Anti Ketombe', 45000, 20000, 'product', 30, 'fixed', 3000, 0);

  v_prd_wax := uuid_generate_v4();
  INSERT INTO public.products_services (id, outlet_id, category_id, name, price, cost_price, type, stock, commission_type, commission_value, duration)
  VALUES (v_prd_wax, v_outlet_id, v_cat_produk, 'Hair Wax', 55000, 25000, 'product', 20, 'fixed', 4000, 0);

  -- ==========================================
  -- LANGKAH 4: Pelanggan
  -- ==========================================
  v_cust1 := uuid_generate_v4();
  INSERT INTO public.customers (id, outlet_id, name, phone, email) VALUES (v_cust1, v_outlet_id, 'Budi Santoso', '081311111111', 'budi@email.com');

  v_cust2 := uuid_generate_v4();
  INSERT INTO public.customers (id, outlet_id, name, phone, email) VALUES (v_cust2, v_outlet_id, 'Agus Pratama', '081322222222', 'agus@email.com');

  v_cust3 := uuid_generate_v4();
  INSERT INTO public.customers (id, outlet_id, name, phone, email) VALUES (v_cust3, v_outlet_id, 'Deni Wahyudi', '081333333333', null);

  v_cust4 := uuid_generate_v4();
  INSERT INTO public.customers (id, outlet_id, name, phone, email) VALUES (v_cust4, v_outlet_id, 'Fajar Maulana', '081344444444', 'fajar@email.com');

  v_cust5 := uuid_generate_v4();
  INSERT INTO public.customers (id, outlet_id, name, phone, email) VALUES (v_cust5, v_outlet_id, 'Gilang Ramadhan', '081355555555', null);

  -- ==========================================
  -- LANGKAH 5: Kategori Pengeluaran
  -- ==========================================
  v_expcat1 := uuid_generate_v4();
  INSERT INTO public.expense_categories (id, outlet_id, name) VALUES (v_expcat1, v_outlet_id, 'Sewa Tempat');

  v_expcat2 := uuid_generate_v4();
  INSERT INTO public.expense_categories (id, outlet_id, name) VALUES (v_expcat2, v_outlet_id, 'Listrik & Air');

  v_expcat3 := uuid_generate_v4();
  INSERT INTO public.expense_categories (id, outlet_id, name) VALUES (v_expcat3, v_outlet_id, 'Perlengkapan Barber');

  -- ==========================================
  -- LANGKAH 6: Transaksi Dummy (7 hari terakhir)
  -- ==========================================

  -- Hari ini - Transaksi 1: Potong + Pomade (Budi, by Boss)
  v_tx_id := uuid_generate_v4();
  INSERT INTO public.transactions (id, outlet_id, customer_id, cashier_id, total_amount, discount, payment_method, status, created_at)
  VALUES (v_tx_id, v_outlet_id, v_cust1, v_owner_id, 115000, 5000, 'cash', 'success', NOW() - interval '1 hour');
  INSERT INTO public.transaction_items (transaction_id, product_service_id, quantity, price, employee_id, commission_amount)
  VALUES (v_tx_id, v_svc_potong, 1, 35000, v_emp1_id, 5000);
  INSERT INTO public.transaction_items (transaction_id, product_service_id, quantity, price, employee_id, commission_amount)
  VALUES (v_tx_id, v_prd_pomade, 1, 85000, v_emp1_id, 5000);

  -- Hari ini - Transaksi 2: Potong + Shaving (Agus, by Andi)
  v_tx_id := uuid_generate_v4();
  INSERT INTO public.transactions (id, outlet_id, customer_id, cashier_id, total_amount, discount, payment_method, status, created_at)
  VALUES (v_tx_id, v_outlet_id, v_cust2, v_owner_id, 55000, 0, 'qris', 'success', NOW() - interval '2 hours');
  INSERT INTO public.transaction_items (transaction_id, product_service_id, quantity, price, employee_id, commission_amount)
  VALUES (v_tx_id, v_svc_potong, 1, 35000, v_emp2_id, 5000);
  INSERT INTO public.transaction_items (transaction_id, product_service_id, quantity, price, employee_id, commission_amount)
  VALUES (v_tx_id, v_svc_shaving, 1, 20000, v_emp2_id, 3000);

  -- Hari ini - Transaksi 3: Creambath (Deni, by Riko)
  v_tx_id := uuid_generate_v4();
  INSERT INTO public.transactions (id, outlet_id, customer_id, cashier_id, total_amount, discount, payment_method, status, created_at)
  VALUES (v_tx_id, v_outlet_id, v_cust3, v_owner_id, 50000, 0, 'cash', 'success', NOW() - interval '3 hours');
  INSERT INTO public.transaction_items (transaction_id, product_service_id, quantity, price, employee_id, commission_amount)
  VALUES (v_tx_id, v_svc_creambath, 1, 50000, v_emp3_id, 7000);

  -- Kemarin - Transaksi 4: Coloring (Fajar, by Boss)
  v_tx_id := uuid_generate_v4();
  INSERT INTO public.transactions (id, outlet_id, customer_id, cashier_id, total_amount, discount, payment_method, status, created_at)
  VALUES (v_tx_id, v_outlet_id, v_cust4, v_owner_id, 150000, 0, 'transfer', 'success', NOW() - interval '1 day');
  INSERT INTO public.transaction_items (transaction_id, product_service_id, quantity, price, employee_id, commission_amount)
  VALUES (v_tx_id, v_svc_coloring, 1, 150000, v_emp1_id, 15000);

  -- Kemarin - Transaksi 5: Potong + Shampoo (Gilang, by Andi)
  v_tx_id := uuid_generate_v4();
  INSERT INTO public.transactions (id, outlet_id, customer_id, cashier_id, total_amount, discount, payment_method, status, created_at)
  VALUES (v_tx_id, v_outlet_id, v_cust5, v_owner_id, 80000, 0, 'cash', 'success', NOW() - interval '1 day 2 hours');
  INSERT INTO public.transaction_items (transaction_id, product_service_id, quantity, price, employee_id, commission_amount)
  VALUES (v_tx_id, v_svc_potong, 1, 35000, v_emp2_id, 5000);
  INSERT INTO public.transaction_items (transaction_id, product_service_id, quantity, price, employee_id, commission_amount)
  VALUES (v_tx_id, v_prd_shampoo, 1, 45000, v_emp2_id, 3000);

  -- 2 hari lalu - Transaksi 6: Hair Mask + Wax (Budi, by Riko)
  v_tx_id := uuid_generate_v4();
  INSERT INTO public.transactions (id, outlet_id, customer_id, cashier_id, total_amount, discount, payment_method, status, created_at)
  VALUES (v_tx_id, v_outlet_id, v_cust1, v_owner_id, 130000, 0, 'qris', 'success', NOW() - interval '2 days');
  INSERT INTO public.transaction_items (transaction_id, product_service_id, quantity, price, employee_id, commission_amount)
  VALUES (v_tx_id, v_svc_hairmask, 1, 75000, v_emp3_id, 10000);
  INSERT INTO public.transaction_items (transaction_id, product_service_id, quantity, price, employee_id, commission_amount)
  VALUES (v_tx_id, v_prd_wax, 1, 55000, v_emp3_id, 4000);

  -- 3 hari lalu - Transaksi 7: Potong x2 (Agus+Deni, walk-in, by Boss)
  v_tx_id := uuid_generate_v4();
  INSERT INTO public.transactions (id, outlet_id, customer_id, cashier_id, total_amount, discount, payment_method, status, created_at)
  VALUES (v_tx_id, v_outlet_id, v_cust2, v_owner_id, 70000, 0, 'cash', 'success', NOW() - interval '3 days');
  INSERT INTO public.transaction_items (transaction_id, product_service_id, quantity, price, employee_id, commission_amount)
  VALUES (v_tx_id, v_svc_potong, 2, 35000, v_emp1_id, 10000);

  -- 4 hari lalu - Transaksi 8: Creambath + Potong (Fajar, by Andi) - CANCELLED/VOID
  v_tx_id := uuid_generate_v4();
  INSERT INTO public.transactions (id, outlet_id, customer_id, cashier_id, total_amount, discount, payment_method, status, voided_by, void_reason, created_at)
  VALUES (v_tx_id, v_outlet_id, v_cust4, v_owner_id, 85000, 0, 'cash', 'cancelled', v_owner_id, 'Pelanggan berubah pikiran', NOW() - interval '4 days');
  INSERT INTO public.transaction_items (transaction_id, product_service_id, quantity, price, employee_id, commission_amount)
  VALUES (v_tx_id, v_svc_creambath, 1, 50000, v_emp2_id, 0);
  INSERT INTO public.transaction_items (transaction_id, product_service_id, quantity, price, employee_id, commission_amount)
  VALUES (v_tx_id, v_svc_potong, 1, 35000, v_emp2_id, 0);

  -- 5 hari lalu - Transaksi 9: Potong + Pomade x2 (Gilang, by Riko)
  v_tx_id := uuid_generate_v4();
  INSERT INTO public.transactions (id, outlet_id, customer_id, cashier_id, total_amount, discount, payment_method, status, created_at)
  VALUES (v_tx_id, v_outlet_id, v_cust5, v_owner_id, 205000, 0, 'card', 'success', NOW() - interval '5 days');
  INSERT INTO public.transaction_items (transaction_id, product_service_id, quantity, price, employee_id, commission_amount)
  VALUES (v_tx_id, v_svc_potong, 1, 35000, v_emp3_id, 5000);
  INSERT INTO public.transaction_items (transaction_id, product_service_id, quantity, price, employee_id, commission_amount)
  VALUES (v_tx_id, v_prd_pomade, 2, 85000, v_emp3_id, 10000);

  -- 6 hari lalu - Transaksi 10: Coloring + Hair Mask (Budi, by Boss)
  v_tx_id := uuid_generate_v4();
  INSERT INTO public.transactions (id, outlet_id, customer_id, cashier_id, total_amount, discount, payment_method, status, created_at)
  VALUES (v_tx_id, v_outlet_id, v_cust1, v_owner_id, 215000, 10000, 'transfer', 'success', NOW() - interval '6 days');
  INSERT INTO public.transaction_items (transaction_id, product_service_id, quantity, price, employee_id, commission_amount)
  VALUES (v_tx_id, v_svc_coloring, 1, 150000, v_emp1_id, 15000);
  INSERT INTO public.transaction_items (transaction_id, product_service_id, quantity, price, employee_id, commission_amount)
  VALUES (v_tx_id, v_svc_hairmask, 1, 75000, v_emp1_id, 10000);

  -- ==========================================
  -- LANGKAH 7: Pengeluaran Dummy
  -- ==========================================
  INSERT INTO public.expenses (outlet_id, category_id, amount, description, cashier_id, expense_date)
  VALUES (v_outlet_id, v_expcat1, 3000000, 'Sewa bulan Agustus 2026', v_owner_id, CURRENT_DATE - interval '5 days');

  INSERT INTO public.expenses (outlet_id, category_id, amount, description, cashier_id, expense_date)
  VALUES (v_outlet_id, v_expcat2, 450000, 'Tagihan listrik Agustus', v_owner_id, CURRENT_DATE - interval '3 days');

  INSERT INTO public.expenses (outlet_id, category_id, amount, description, cashier_id, expense_date)
  VALUES (v_outlet_id, v_expcat3, 250000, 'Beli pisau cukur baru', v_owner_id, CURRENT_DATE - interval '1 day');

  INSERT INTO public.expenses (outlet_id, category_id, amount, description, cashier_id, expense_date)
  VALUES (v_outlet_id, v_expcat3, 180000, 'Beli handuk 1 lusin', v_owner_id, CURRENT_DATE);

  INSERT INTO public.expenses (outlet_id, category_id, amount, description, cashier_id, expense_date)
  VALUES (v_outlet_id, v_expcat2, 150000, 'Tagihan air PDAM', v_owner_id, CURRENT_DATE - interval '2 days');

  -- ==========================================
  -- LANGKAH 8: Absensi Dummy (minggu ini)
  -- ==========================================
  -- Boss - hadir semua
  INSERT INTO public.attendance (user_id, date, check_in, check_out, status) VALUES (v_emp1_id, CURRENT_DATE, '08:55', '17:00', 'present') ON CONFLICT (user_id, date) DO NOTHING;
  INSERT INTO public.attendance (user_id, date, check_in, check_out, status) VALUES (v_emp1_id, CURRENT_DATE - 1, '08:50', '17:05', 'present') ON CONFLICT (user_id, date) DO NOTHING;
  INSERT INTO public.attendance (user_id, date, check_in, check_out, status) VALUES (v_emp1_id, CURRENT_DATE - 2, '08:45', '17:00', 'present') ON CONFLICT (user_id, date) DO NOTHING;

  -- Andi - pernah telat
  INSERT INTO public.attendance (user_id, date, check_in, check_out, status) VALUES (v_emp2_id, CURRENT_DATE, '09:15', '17:00', 'late') ON CONFLICT (user_id, date) DO NOTHING;
  INSERT INTO public.attendance (user_id, date, check_in, check_out, status) VALUES (v_emp2_id, CURRENT_DATE - 1, '08:58', '17:00', 'present') ON CONFLICT (user_id, date) DO NOTHING;
  INSERT INTO public.attendance (user_id, date, check_in, check_out, status) VALUES (v_emp2_id, CURRENT_DATE - 2, '09:30', '17:00', 'late') ON CONFLICT (user_id, date) DO NOTHING;

  -- Riko - hadir
  INSERT INTO public.attendance (user_id, date, check_in, check_out, status) VALUES (v_emp3_id, CURRENT_DATE, '08:50', NULL, 'present') ON CONFLICT (user_id, date) DO NOTHING;
  INSERT INTO public.attendance (user_id, date, check_in, check_out, status) VALUES (v_emp3_id, CURRENT_DATE - 1, '08:55', '17:10', 'present') ON CONFLICT (user_id, date) DO NOTHING;

  RAISE NOTICE '✅ Data dummy berhasil di-insert!';
  RAISE NOTICE '👤 Karyawan: Boss, Andi Stylist, Riko Stylist';
  RAISE NOTICE '💰 Kasir: Sari Kasir';
  RAISE NOTICE '📦 3 kategori, 8 produk/layanan, 5 pelanggan';
  RAISE NOTICE '🧾 10 transaksi (1 batal), 5 pengeluaran';
  RAISE NOTICE '📅 Absensi 3 hari terakhir';
END;
$$;
