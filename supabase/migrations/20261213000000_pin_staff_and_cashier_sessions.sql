-- Tahap 1 (setara BHC): staf tanpa email dan ganti kasir dengan PIN di satu perangkat.
--
-- Isi:
--  1. Profil staf boleh ada tanpa akun login (tanpa email). Perangkat outlet tetap masuk dengan
--     satu akun (owner atau kasir ber-email); staf lain cukup punya nama + PIN.
--  2. create_pin_staff: owner menambah staf tanpa email.
--  3. staff_sessions + start_staff_session / end_staff_session: kasir memilih namanya dan
--     memasukkan PIN; server mencatat siapa yang sedang memegang kasir di perangkat itu.
--  4. process_checkout_v2 menerima kasir yang bukan pemilik sesi login, asalkan kasir itu sudah
--     masuk dengan PIN di perangkat yang sama (langkah 3).
--
-- PENTING sebelum menjalankan: bagian 4 menulis ulang process_checkout_v2 berdasarkan
-- migration_checkout_booking_reliability.sql. Bila fungsi di database sudah berbeda dari berkas
-- itu, pindahkan hanya blok "Hak akses" ke versi yang hidup.
-- Aman dijalankan ulang.

BEGIN;

-- 1. Profil tanpa akun login -------------------------------------------------------------------
--    profiles.id tadinya wajib menunjuk auth.users. Kaitan itu dilepas supaya staf PIN bisa punya
--    profil sendiri; penghapusan akun login tetap menghapus profilnya lewat trigger di bawah.
DO $$
DECLARE
  c record;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.profiles'::regclass
      AND contype = 'f'
      AND confrelid = 'auth.users'::regclass
  LOOP
    EXECUTE format('ALTER TABLE public.profiles DROP CONSTRAINT %I', c.conname);
  END LOOP;
END;
$$;

ALTER TABLE public.profiles ALTER COLUMN email DROP NOT NULL;

CREATE OR REPLACE FUNCTION public.handle_user_deleted()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  DELETE FROM public.profiles WHERE id = OLD.id;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_deleted ON auth.users;
CREATE TRIGGER on_auth_user_deleted
  AFTER DELETE ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_user_deleted();

REVOKE ALL ON FUNCTION public.handle_user_deleted() FROM PUBLIC, anon, authenticated;

-- 2. Owner menambah staf tanpa email -----------------------------------------------------------
--    Staf ditempatkan di outlet aktif owner. PIN wajib untuk kasir (dipakai masuk kasir),
--    boleh kosong untuk barber.
CREATE OR REPLACE FUNCTION public.create_pin_staff(
  p_name text,
  p_role text,
  p_pin text DEFAULT NULL,
  p_phone text DEFAULT NULL,
  p_basic_salary numeric DEFAULT 0,
  p_commission numeric DEFAULT 0
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_outlet uuid;
  v_id uuid := gen_random_uuid();
  v_name text := nullif(trim(p_name), '');
BEGIN
  SELECT outlet_id INTO v_outlet FROM public.profiles WHERE id = auth.uid() AND role = 'owner';
  IF v_outlet IS NULL THEN
    RAISE EXCEPTION 'Hanya owner yang dapat menambah karyawan' USING ERRCODE = '42501';
  END IF;
  IF v_name IS NULL THEN
    RAISE EXCEPTION 'Nama karyawan wajib diisi';
  END IF;
  IF p_role IS NULL OR p_role NOT IN ('cashier', 'employee') THEN
    RAISE EXCEPTION 'Peran tidak valid';
  END IF;
  IF p_pin IS NOT NULL AND p_pin !~ '^[0-9]{6}$' THEN
    RAISE EXCEPTION 'PIN harus 6 angka';
  END IF;
  IF p_role = 'cashier' AND p_pin IS NULL THEN
    RAISE EXCEPTION 'Kasir tanpa email wajib punya PIN';
  END IF;
  IF coalesce(p_basic_salary, 0) < 0 OR coalesce(p_commission, 0) < 0 OR coalesce(p_commission, 0) > 100 THEN
    RAISE EXCEPTION 'Gaji atau komisi tidak valid';
  END IF;

  INSERT INTO public.profiles (id, email, name, role, outlet_id, phone, basic_salary, commission_percentage)
  VALUES (v_id, NULL, v_name, p_role, v_outlet, nullif(trim(p_phone), ''),
          coalesce(p_basic_salary, 0), coalesce(p_commission, 0));

  IF p_pin IS NOT NULL THEN
    PERFORM public.set_staff_pin(v_id, p_pin);
  END IF;

  PERFORM public.insert_audit_log('create_employee', 'profile', v_id::text,
    'Tambah ' || CASE WHEN p_role = 'cashier' THEN 'kasir' ELSE 'barber' END || ' tanpa email: ' || v_name);
  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_pin_staff(text, text, text, text, numeric, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_pin_staff(text, text, text, text, numeric, numeric) TO authenticated;

-- 3. Sesi kasir di perangkat -------------------------------------------------------------------
--    Satu baris = satu kali kasir masuk dengan PIN di perangkat (akun login) tertentu.
--    RLS aktif tanpa policy: hanya bisa disentuh lewat fungsi di bawah.
CREATE TABLE IF NOT EXISTS public.staff_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  outlet_id uuid NOT NULL REFERENCES public.outlets(id) ON DELETE CASCADE,
  staff_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  device_user_id uuid NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_staff_sessions_device_staff
  ON public.staff_sessions (device_user_id, staff_id, started_at DESC);

ALTER TABLE public.staff_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.staff_sessions FROM PUBLIC, anon, authenticated;

--    Mengembalikan 'ok' | 'wrong' | 'locked' | 'no_pin' | 'forbidden' (sama dengan
--    verify_staff_pin, yang juga membatasi percobaan). Tidak memakai RAISE untuk PIN salah
--    supaya hitungan percobaan tidak ikut dibatalkan.
CREATE OR REPLACE FUNCTION public.start_staff_session(p_staff_id uuid, p_pin text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_outlet uuid := public.caller_cashier_outlet();
  v_result text;
BEGIN
  IF v_uid IS NULL OR v_outlet IS NULL THEN
    RETURN 'forbidden';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles AS staff
    WHERE staff.id = p_staff_id AND staff.outlet_id = v_outlet AND staff.role IN ('owner', 'cashier')
  ) THEN
    RETURN 'forbidden';
  END IF;

  v_result := public.verify_staff_pin(p_staff_id, p_pin);
  IF v_result <> 'ok' THEN
    RETURN v_result;
  END IF;

  UPDATE public.staff_sessions SET ended_at = now()
  WHERE device_user_id = v_uid AND ended_at IS NULL;

  INSERT INTO public.staff_sessions (outlet_id, staff_id, device_user_id)
  VALUES (v_outlet, p_staff_id, v_uid);

  PERFORM public.insert_audit_log('staff_session_start', 'profile', p_staff_id::text,
    'Kasir masuk dengan PIN: ' || (SELECT name FROM public.profiles WHERE id = p_staff_id));
  RETURN 'ok';
END;
$$;

CREATE OR REPLACE FUNCTION public.end_staff_session()
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  UPDATE public.staff_sessions SET ended_at = now()
  WHERE device_user_id = auth.uid() AND ended_at IS NULL;
$$;

REVOKE ALL ON FUNCTION public.start_staff_session(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.end_staff_session() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_staff_session(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.end_staff_session() TO authenticated;

-- 4. Checkout atas nama kasir yang sedang memegang perangkat ------------------------------------
--    Perubahan hanya di blok "Hak akses": sisanya sama dengan versi sebelumnya.
CREATE OR REPLACE FUNCTION public.process_checkout_v2(
  p_request_id text, p_outlet_id uuid, p_customer_id uuid, p_cashier_id uuid,
  p_total_amount numeric, p_discount numeric, p_payment_method text,
  p_cash_received numeric, p_items jsonb, p_booking_id uuid, p_created_at timestamptz, p_applied_dp numeric
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  tx_id uuid;
  item record;
  booking_status text;
  booking_paid_deposit numeric;
BEGIN
  -- Hak akses.
  -- a. Akun yang login harus owner/kasir outlet ini.
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.profiles AS profile
    WHERE profile.id = auth.uid()
      AND (
        (profile.role IN ('owner', 'cashier') AND profile.outlet_id = p_outlet_id)
        OR (profile.role = 'owner' AND EXISTS (
          SELECT 1 FROM public.owner_outlets AS membership
          WHERE membership.owner_id = profile.id AND membership.outlet_id = p_outlet_id
        ))
      )
  ) THEN
    RAISE EXCEPTION 'Kasir tidak memiliki akses ke outlet ini' USING ERRCODE = '42501';
  END IF;

  -- b. Kasir yang dicatat: akun itu sendiri, atau staf outlet ini yang sudah masuk dengan PIN
  --    di perangkat ini. Sesi 7 hari terakhir masih diterima supaya transaksi yang tertahan
  --    offline tetap bisa disinkronkan setelah kasir berganti.
  IF p_cashier_id IS DISTINCT FROM auth.uid() AND NOT EXISTS (
    SELECT 1
    FROM public.staff_sessions AS s
    JOIN public.profiles AS staff ON staff.id = s.staff_id
    WHERE s.device_user_id = auth.uid()
      AND s.staff_id = p_cashier_id
      AND s.outlet_id = p_outlet_id
      AND staff.outlet_id = p_outlet_id
      AND s.started_at > now() - interval '7 days'
  ) THEN
    RAISE EXCEPTION 'Kasir belum masuk dengan PIN di perangkat ini' USING ERRCODE = '42501';
  END IF;

  IF p_request_id IS NULL OR length(p_request_id) NOT BETWEEN 1 AND 128 THEN
    RAISE EXCEPTION 'ID transaksi tidak valid';
  END IF;

  INSERT INTO public.transactions (
    outlet_id, customer_id, cashier_id, total_amount, discount, payment_method,
    status, cash_received, created_at, checkout_request_id
  ) VALUES (
    p_outlet_id, p_customer_id, p_cashier_id, p_total_amount, p_discount,
    p_payment_method, 'success', p_cash_received, COALESCE(p_created_at, now()), p_request_id
  )
  ON CONFLICT (outlet_id, cashier_id, checkout_request_id) DO NOTHING
  RETURNING id INTO tx_id;

  IF tx_id IS NULL THEN
    SELECT id INTO STRICT tx_id FROM public.transactions
    WHERE outlet_id = p_outlet_id AND cashier_id = p_cashier_id AND checkout_request_id = p_request_id;
    RETURN tx_id;
  END IF;

  IF p_total_amount < 0 OR p_discount IS NULL OR p_discount < 0
     OR (p_payment_method = 'cash' AND (p_cash_received IS NULL OR p_cash_received < p_total_amount))
     OR jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Rincian pembayaran tidak valid';
  END IF;

  IF p_customer_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.customers WHERE id = p_customer_id AND outlet_id = p_outlet_id
  ) THEN
    RAISE EXCEPTION 'Pelanggan tidak terdaftar di outlet ini';
  END IF;

  IF p_booking_id IS NOT NULL THEN
    SELECT status, CASE WHEN dp_paid THEN COALESCE(dp_amount, 0) ELSE 0 END
    INTO booking_status, booking_paid_deposit FROM public.bookings
    WHERE id = p_booking_id AND outlet_id = p_outlet_id AND customer_id = p_customer_id
    FOR UPDATE;
    IF booking_status IS NULL OR booking_status NOT IN ('pending', 'confirmed') THEN
      RAISE EXCEPTION 'Booking tidak dapat dibayar atau sudah selesai';
    END IF;
    IF p_applied_dp IS NOT NULL AND p_applied_dp <> booking_paid_deposit THEN
      RAISE EXCEPTION 'Status DP berubah. Buka ulang booking sebelum menerima pembayaran.';
    END IF;
  END IF;

  FOR item IN
    SELECT i.*, product.type AS product_type
    FROM jsonb_to_recordset(p_items) AS i(
      product_service_id uuid, quantity integer, price numeric, employee_id uuid, commission_amount numeric
    )
    LEFT JOIN public.products_services AS product
      ON product.id = i.product_service_id AND product.outlet_id = p_outlet_id
    ORDER BY i.product_service_id
  LOOP
    IF item.product_type IS NULL OR item.quantity IS NULL OR item.quantity <= 0
       OR item.price IS NULL OR item.price < 0 OR COALESCE(item.commission_amount, 0) < 0 THEN
      RAISE EXCEPTION 'Item transaksi tidak valid di outlet ini';
    END IF;
    IF item.employee_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.profiles AS employee
      WHERE employee.id = item.employee_id AND employee.outlet_id = p_outlet_id
    ) THEN
      RAISE EXCEPTION 'Staf transaksi tidak terdaftar di outlet ini';
    END IF;

    INSERT INTO public.transaction_items (
      transaction_id, product_service_id, quantity, price, employee_id, commission_amount, created_at
    ) VALUES (
      tx_id, item.product_service_id, item.quantity, item.price, item.employee_id,
      COALESCE(item.commission_amount, 0), COALESCE(p_created_at, now())
    );

    IF item.product_type = 'product' THEN
      UPDATE public.products_services SET stock = stock - item.quantity
      WHERE id = item.product_service_id AND outlet_id = p_outlet_id AND stock >= item.quantity;
      IF NOT FOUND THEN RAISE EXCEPTION 'Stok produk tidak cukup'; END IF;
    END IF;
  END LOOP;

  -- The supply log trigger deducts stock. Write each usage once.
  IF to_regclass('public.service_materials') IS NOT NULL THEN
    INSERT INTO public.internal_supply_logs (supply_id, outlet_id, user_id, type, quantity, notes, created_at)
    SELECT recipe.supply_id, p_outlet_id, p_cashier_id, 'out',
           sum(recipe.quantity * line.quantity)::integer, 'Pemakaian bahan transaksi ' || tx_id,
           COALESCE(p_created_at, now())
    FROM public.transaction_items AS line
    JOIN public.service_materials AS recipe
      ON recipe.service_id = line.product_service_id AND recipe.outlet_id = p_outlet_id
    JOIN public.internal_supplies AS supply
      ON supply.id = recipe.supply_id AND supply.outlet_id = p_outlet_id
    WHERE line.transaction_id = tx_id
    GROUP BY recipe.supply_id
    ORDER BY recipe.supply_id;
  END IF;

  IF p_booking_id IS NOT NULL THEN
    UPDATE public.bookings SET status = 'done' WHERE id = p_booking_id;
  END IF;

  RETURN tx_id;
END;
$$;

REVOKE ALL ON FUNCTION public.process_checkout_v2(text, uuid, uuid, uuid, numeric, numeric, text, numeric, jsonb, uuid, timestamptz, numeric)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.process_checkout_v2(text, uuid, uuid, uuid, numeric, numeric, text, numeric, jsonb, uuid, timestamptz, numeric)
  TO authenticated;

COMMIT;
