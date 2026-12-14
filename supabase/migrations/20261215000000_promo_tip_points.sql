-- Tahap 3 (setara BHC): promo divalidasi server, tip per karyawan, poin pelanggan.
--
-- Syarat: 20261214000000_invoice_split_payment_snapshot.sql sudah dijalankan.
--
-- Isi:
--  1. Aturan poin per outlet (bawaan: mati sampai pemilik mengisinya).
--  2. Kolom transaksi: tip_employee_id, points_earned.
--  3. Promo: kode disimpan huruf besar; daftar promo aktif untuk halaman booking publik;
--     booking publik tidak bisa mengklaim diskon melebihi aturan promonya.
--  4. process_checkout_v3 mendapat 4 argumen baru (promo, tip, penerima tip, poin ditukar)
--     dan menyimpan varian/add-on/catatan per item. Pemanggil lama tetap jalan.
--     Tip dibayar di atas total: total_amount tidak memuat tip, pembayaran = total + tip.
--  5. Poin dikembalikan bila transaksi dibatalkan.
-- Tidak ada data yang dihapus. Aman dijalankan ulang.

BEGIN;

-- 1. Aturan poin -------------------------------------------------------------------------------
--    points_earn_per: belanja (Rp) per 1 poin, 0 = tidak ada poin.
--    point_value: nilai 1 poin (Rp) saat ditukar, 0 = penukaran mati.
ALTER TABLE public.outlets
  ADD COLUMN IF NOT EXISTS points_earn_per numeric NOT NULL DEFAULT 0 CHECK (points_earn_per >= 0),
  ADD COLUMN IF NOT EXISTS point_value numeric NOT NULL DEFAULT 0 CHECK (point_value >= 0),
  ADD COLUMN IF NOT EXISTS points_min_redeem integer NOT NULL DEFAULT 0 CHECK (points_min_redeem >= 0),
  ADD COLUMN IF NOT EXISTS points_max_pct numeric NOT NULL DEFAULT 100 CHECK (points_max_pct BETWEEN 0 AND 100);

-- 2. Kolom transaksi ---------------------------------------------------------------------------
ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS tip_employee_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS points_earned integer NOT NULL DEFAULT 0;

-- 3. Promo -------------------------------------------------------------------------------------
--    Kode disamakan ke huruf besar, kecuali bila itu membuat dua kode satu outlet bertabrakan.
UPDATE public.promos AS p SET code = upper(trim(p.code))
WHERE p.code <> upper(trim(p.code))
  AND NOT EXISTS (
    SELECT 1 FROM public.promos AS o
    WHERE o.outlet_id = p.outlet_id AND o.id <> p.id AND upper(trim(o.code)) = upper(trim(p.code))
  );

--    Halaman booking publik (tanpa login) hanya boleh melihat promo aktif outlet yang dibukanya.
CREATE OR REPLACE FUNCTION public.get_public_promos(p_outlet_id uuid)
RETURNS SETOF public.promos
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT * FROM public.promos
  WHERE outlet_id = p_outlet_id AND is_active
  ORDER BY created_at DESC
  LIMIT 50;
$$;

REVOKE ALL ON FUNCTION public.get_public_promos(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_promos(uuid) TO anon, authenticated;

--    Booking menyimpan total_price sesudah diskon. Diskon yang diklaim dicocokkan dengan promo;
--    kelebihannya dikembalikan ke total, dan kode yang tidak berlaku dibuang.
CREATE OR REPLACE FUNCTION public.validate_booking_promo()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_promo public.promos%ROWTYPE;
  v_before numeric := COALESCE(NEW.total_price, 0) + COALESCE(NEW.discount_amount, 0);
  v_allowed numeric := 0;
BEGIN
  IF NEW.promo_code IS NULL AND COALESCE(NEW.discount_amount, 0) = 0 THEN
    RETURN NEW;
  END IF;

  IF NEW.promo_code IS NOT NULL THEN
    SELECT * INTO v_promo FROM public.promos
    WHERE outlet_id = NEW.outlet_id AND upper(code) = upper(trim(NEW.promo_code)) AND is_active
    LIMIT 1;
    IF FOUND AND v_before >= v_promo.min_order THEN
      v_allowed := CASE
        WHEN v_promo.discount_type = 'percent' THEN
          LEAST(round(v_before * v_promo.discount_value / 100),
                COALESCE(NULLIF(v_promo.max_discount, 0), v_before))
        ELSE v_promo.discount_value
      END;
      v_allowed := GREATEST(0, LEAST(v_allowed, v_before));
    END IF;
  END IF;

  IF v_allowed = 0 THEN
    NEW.promo_code := NULL;
  END IF;
  IF COALESCE(NEW.discount_amount, 0) > v_allowed THEN
    NEW.discount_amount := v_allowed;
    NEW.total_price := v_before - v_allowed;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_bookings_validate_promo ON public.bookings;
CREATE TRIGGER trg_bookings_validate_promo
  BEFORE INSERT ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.validate_booking_promo();

REVOKE ALL ON FUNCTION public.validate_booking_promo() FROM PUBLIC, anon, authenticated;

-- 4. Checkout: promo, tip, poin, varian per item -----------------------------------------------
--    Versi 13 argumen diganti versi 17 argumen (4 argumen baru punya nilai bawaan).
--    Mengembalikan {"id": uuid, "invoice_number": text, "points_earned": integer}.
DROP FUNCTION IF EXISTS public.process_checkout_v3(text, uuid, uuid, uuid, numeric, numeric, text, numeric, jsonb, uuid, timestamptz, numeric, jsonb);

CREATE OR REPLACE FUNCTION public.process_checkout_v3(
  p_request_id text, p_outlet_id uuid, p_customer_id uuid, p_cashier_id uuid,
  p_total_amount numeric, p_discount numeric, p_payment_method text,
  p_cash_received numeric, p_items jsonb, p_booking_id uuid, p_created_at timestamptz, p_applied_dp numeric,
  p_payments jsonb DEFAULT NULL,
  p_promo_code text DEFAULT NULL,
  p_tip_amount numeric DEFAULT 0,
  p_tip_employee_id uuid DEFAULT NULL,
  p_points_redeemed integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  tx_id uuid;
  item record;
  booking_status text;
  booking_paid_deposit numeric;
  v_now timestamptz := COALESCE(p_created_at, now());
  v_payments jsonb;
  v_pay_count integer;
  v_pay_total numeric;
  v_cash_due numeric;
  v_main_method text;
  v_invoice text;
  v_year integer;
  v_no integer;
  v_outlet public.outlets%ROWTYPE;
  v_snapshot jsonb;
  v_tip numeric := COALESCE(p_tip_amount, 0);
  v_points integer := COALESCE(p_points_redeemed, 0);
  v_promo public.promos%ROWTYPE;
  v_promo_code text := NULLIF(upper(trim(COALESCE(p_promo_code, ''))), '');
  v_promo_disc numeric := 0;
  v_points_disc numeric := 0;
  v_subtotal numeric;
  v_balance integer;
  v_earned integer := 0;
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
  --    di perangkat ini (sesi 7 hari terakhir, supaya transaksi offline tetap bisa disinkronkan).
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

  -- Permintaan yang sama dikirim ulang: kembalikan transaksi yang sudah ada.
  SELECT id, invoice_number INTO tx_id, v_invoice FROM public.transactions
  WHERE outlet_id = p_outlet_id AND cashier_id = p_cashier_id AND checkout_request_id = p_request_id;
  IF tx_id IS NOT NULL THEN
    RETURN jsonb_build_object('id', tx_id, 'invoice_number', v_invoice);
  END IF;

  IF p_total_amount IS NULL OR p_total_amount < 0 OR p_discount IS NULL OR p_discount < 0
     OR jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Rincian pembayaran tidak valid';
  END IF;

  SELECT * INTO v_outlet FROM public.outlets WHERE id = p_outlet_id;

  -- Promo, tip, dan poin. Bila salah satunya dipakai, server menghitung ulang tagihannya.
  IF v_tip < 0 OR v_points < 0 THEN
    RAISE EXCEPTION 'Tip atau poin tidak valid';
  END IF;

  IF v_promo_code IS NOT NULL OR v_tip > 0 OR v_points > 0 THEN
    SELECT coalesce(sum(i.price * i.quantity), 0) INTO v_subtotal
    FROM jsonb_to_recordset(p_items) AS i(quantity integer, price numeric);

    IF v_promo_code IS NOT NULL THEN
      SELECT * INTO v_promo FROM public.promos
      WHERE outlet_id = p_outlet_id AND upper(code) = v_promo_code AND is_active;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Kode promo % tidak berlaku di outlet ini', v_promo_code;
      END IF;
      IF v_subtotal < v_promo.min_order THEN
        RAISE EXCEPTION 'Belanja belum mencapai minimum promo %', v_promo_code;
      END IF;
      v_promo_disc := CASE
        WHEN v_promo.discount_type = 'percent' THEN
          LEAST(round(v_subtotal * v_promo.discount_value / 100),
                COALESCE(NULLIF(v_promo.max_discount, 0), v_subtotal))
        ELSE v_promo.discount_value
      END;
      v_promo_disc := GREATEST(0, LEAST(v_promo_disc, v_subtotal));
    END IF;

    IF v_points > 0 THEN
      IF p_customer_id IS NULL THEN
        RAISE EXCEPTION 'Penukaran poin memerlukan pelanggan terdaftar';
      END IF;
      IF COALESCE(v_outlet.point_value, 0) <= 0 THEN
        RAISE EXCEPTION 'Penukaran poin belum diaktifkan di outlet ini';
      END IF;
      SELECT loyalty_points INTO v_balance FROM public.customers
      WHERE id = p_customer_id AND outlet_id = p_outlet_id
      FOR UPDATE;
      IF v_balance IS NULL OR v_balance < v_points THEN
        RAISE EXCEPTION 'Poin pelanggan tidak cukup';
      END IF;
      IF v_points < COALESCE(v_outlet.points_min_redeem, 0) THEN
        RAISE EXCEPTION 'Penukaran minimal % poin', v_outlet.points_min_redeem;
      END IF;
      v_points_disc := v_points * v_outlet.point_value;
      IF v_points_disc > round(v_subtotal * COALESCE(v_outlet.points_max_pct, 100) / 100) THEN
        RAISE EXCEPTION 'Penukaran poin melebihi batas % persen dari belanja', v_outlet.points_max_pct;
      END IF;
    END IF;

    -- Diskon total = diskon kasir + promo + nilai poin, dan tagihan harus cocok dengannya.
    IF p_discount < LEAST(v_subtotal, v_promo_disc + v_points_disc)
       OR p_total_amount <> GREATEST(0, v_subtotal - p_discount - COALESCE(p_applied_dp, 0)) THEN
      RAISE EXCEPTION 'Hitungan promo atau poin tidak cocok. Muat ulang kasir lalu coba lagi.';
    END IF;

    IF v_tip > 0 AND p_tip_employee_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.profiles WHERE id = p_tip_employee_id AND outlet_id = p_outlet_id
    ) THEN
      RAISE EXCEPTION 'Penerima tip tidak terdaftar di outlet ini';
    END IF;
  END IF;

  -- Pembayaran. Tip dibayar pelanggan di atas total, jadi pembayaran = total + tip.
  IF p_payments IS NULL OR jsonb_typeof(p_payments) <> 'array' OR jsonb_array_length(p_payments) = 0 THEN
    v_payments := CASE WHEN p_total_amount + v_tip > 0
      THEN jsonb_build_array(jsonb_build_object('method', p_payment_method, 'amount', p_total_amount + v_tip))
      ELSE '[]'::jsonb END;
  ELSE
    v_payments := p_payments;
  END IF;

  SELECT count(*),
         coalesce(sum(pay.amount), 0),
         coalesce(sum(pay.amount) FILTER (WHERE pay.method = 'cash'), 0),
         count(*) FILTER (WHERE pay.method IS NULL OR pay.method NOT IN ('cash', 'qris', 'transfer', 'card')
                                OR pay.amount IS NULL OR pay.amount <= 0)
  INTO v_pay_count, v_pay_total, v_cash_due, v_no
  FROM jsonb_to_recordset(v_payments) AS pay(method text, amount numeric, reference text);

  IF v_no > 0 OR v_pay_count > 4 OR v_pay_total <> p_total_amount + v_tip THEN
    RAISE EXCEPTION 'Rincian pembayaran tidak sama dengan total tagihan';
  END IF;
  IF v_cash_due > 0 AND (p_cash_received IS NULL OR p_cash_received < v_cash_due) THEN
    RAISE EXCEPTION 'Uang tunai yang diterima kurang dari bagian tunai';
  END IF;

  SELECT pay.method INTO v_main_method
  FROM ROWS FROM (jsonb_to_recordset(v_payments) AS (method text, amount numeric, reference text))
       WITH ORDINALITY AS pay(method, amount, reference, ord)
  ORDER BY pay.amount DESC, pay.ord
  LIMIT 1;
  v_main_method := COALESCE(v_main_method, p_payment_method);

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

  -- Salinan data saat transaksi, supaya struk lama tidak berubah bila nama diganti.
  v_snapshot := jsonb_build_object(
    'outlet_name', v_outlet.name,
    'outlet_code', v_outlet.code,
    'outlet_address', v_outlet.address,
    'outlet_phone', v_outlet.phone,
    'cashier_name', (SELECT name FROM public.profiles WHERE id = p_cashier_id),
    'customer_name', (SELECT name FROM public.customers WHERE id = p_customer_id),
    'customer_phone', (SELECT phone FROM public.customers WHERE id = p_customer_id),
    'promo_title', v_promo.title,
    'promo_discount', v_promo_disc,
    'points_discount', v_points_disc,
    'tip_employee_name', (SELECT name FROM public.profiles WHERE id = p_tip_employee_id AND v_tip > 0)
  );

  INSERT INTO public.transactions (
    outlet_id, customer_id, cashier_id, total_amount, discount, payment_method,
    status, cash_received, created_at, checkout_request_id, paid_at, snapshot,
    promo_code, tip_amount, tip_employee_id, points_redeemed
  ) VALUES (
    p_outlet_id, p_customer_id, p_cashier_id, p_total_amount, p_discount,
    v_main_method, 'success', p_cash_received, v_now, p_request_id, v_now, v_snapshot,
    v_promo.code, v_tip, CASE WHEN v_tip > 0 THEN p_tip_employee_id END, v_points
  )
  ON CONFLICT (outlet_id, cashier_id, checkout_request_id) DO NOTHING
  RETURNING id INTO tx_id;

  IF tx_id IS NULL THEN
    -- Permintaan kembar yang berjalan bersamaan: pakai transaksi yang menang.
    SELECT id, invoice_number INTO STRICT tx_id, v_invoice FROM public.transactions
    WHERE outlet_id = p_outlet_id AND cashier_id = p_cashier_id AND checkout_request_id = p_request_id;
    RETURN jsonb_build_object('id', tx_id, 'invoice_number', v_invoice);
  END IF;

  -- Nomor faktur: KODEOUTLET-TAHUN-NOMORURUT. Nomor baru hanya terpakai bila transaksi jadi
  -- tersimpan (kegagalan di bawah membatalkan semuanya, termasuk nomor ini).
  v_year := extract(year FROM v_now AT TIME ZONE 'Asia/Jakarta')::integer;
  INSERT INTO public.invoice_counters AS c (outlet_id, year, last_no)
  VALUES (p_outlet_id, v_year, 1)
  ON CONFLICT (outlet_id, year) DO UPDATE SET last_no = c.last_no + 1
  RETURNING c.last_no INTO v_no;

  v_invoice := format('%s-%s-%s',
    COALESCE(NULLIF(trim(v_outlet.code), ''), 'BE'),
    v_year,
    lpad(v_no::text, GREATEST(6, length(v_no::text)), '0'));
  UPDATE public.transactions SET invoice_number = v_invoice WHERE id = tx_id;

  -- Tanda untuk buku mutasi stok (migrasi 20261217): pengurangan stok berikut adalah penjualan.
  PERFORM set_config('barberease.stock_ctx', 'sale:' || tx_id::text, true);

  FOR item IN
    SELECT i.*, product.type AS product_type, product.name AS product_name
    FROM jsonb_to_recordset(p_items) AS i(
      product_service_id uuid, quantity integer, price numeric, employee_id uuid, commission_amount numeric,
      variant_name text, addons_selected jsonb, item_notes text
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
      transaction_id, product_service_id, quantity, price, employee_id, commission_amount, created_at, item_name,
      variant_name, addons_selected, item_notes
    ) VALUES (
      tx_id, item.product_service_id, item.quantity, item.price, item.employee_id,
      COALESCE(item.commission_amount, 0), v_now, item.product_name,
      NULLIF(trim(item.variant_name), ''), COALESCE(item.addons_selected, '[]'::jsonb), NULLIF(trim(item.item_notes), '')
    );

    IF item.product_type = 'product' THEN
      UPDATE public.products_services SET stock = stock - item.quantity
      WHERE id = item.product_service_id AND outlet_id = p_outlet_id AND stock >= item.quantity;
      IF NOT FOUND THEN RAISE EXCEPTION 'Stok produk tidak cukup'; END IF;
    END IF;
  END LOOP;

  INSERT INTO public.transaction_payments (transaction_id, outlet_id, method, amount, reference, created_at)
  SELECT tx_id, p_outlet_id, pay.method, pay.amount, NULLIF(trim(pay.reference), ''), v_now
  FROM jsonb_to_recordset(v_payments) AS pay(method text, amount numeric, reference text);

  -- The supply log trigger deducts stock. Write each usage once.
  IF to_regclass('public.service_materials') IS NOT NULL THEN
    INSERT INTO public.internal_supply_logs (supply_id, outlet_id, user_id, type, quantity, notes, created_at)
    SELECT recipe.supply_id, p_outlet_id, p_cashier_id, 'out',
           sum(recipe.quantity * line.quantity)::integer, 'Pemakaian bahan transaksi ' || tx_id,
           v_now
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

  -- Poin: kurangi yang ditukar, tambah yang didapat dari transaksi ini.
  IF p_customer_id IS NOT NULL THEN
    IF COALESCE(v_outlet.points_earn_per, 0) > 0 THEN
      v_earned := floor(p_total_amount / v_outlet.points_earn_per)::integer;
    END IF;
    IF v_earned > 0 OR v_points > 0 THEN
      UPDATE public.customers
      SET loyalty_points = GREATEST(0, loyalty_points - v_points + v_earned)
      WHERE id = p_customer_id AND outlet_id = p_outlet_id;
      UPDATE public.transactions SET points_earned = v_earned WHERE id = tx_id;
    END IF;
  END IF;

  RETURN jsonb_build_object('id', tx_id, 'invoice_number', v_invoice, 'points_earned', v_earned);
END;
$$;

REVOKE ALL ON FUNCTION public.process_checkout_v3(text, uuid, uuid, uuid, numeric, numeric, text, numeric, jsonb, uuid, timestamptz, numeric, jsonb, text, numeric, uuid, integer)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.process_checkout_v3(text, uuid, uuid, uuid, numeric, numeric, text, numeric, jsonb, uuid, timestamptz, numeric, jsonb, text, numeric, uuid, integer)
  TO authenticated;

--    Aplikasi versi lama masih memanggil v2: diteruskan ke v3 sebagai satu pembayaran.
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
BEGIN
  RETURN (public.process_checkout_v3(
    p_request_id, p_outlet_id, p_customer_id, p_cashier_id, p_total_amount, p_discount,
    p_payment_method, p_cash_received, p_items, p_booking_id, p_created_at, p_applied_dp, NULL,
    NULL, 0, NULL, 0
  ) ->> 'id')::uuid;
END;
$$;

REVOKE ALL ON FUNCTION public.process_checkout_v2(text, uuid, uuid, uuid, numeric, numeric, text, numeric, jsonb, uuid, timestamptz, numeric)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.process_checkout_v2(text, uuid, uuid, uuid, numeric, numeric, text, numeric, jsonb, uuid, timestamptz, numeric)
  TO authenticated;

-- 5. Poin dikembalikan saat transaksi dibatalkan ------------------------------------------------
CREATE OR REPLACE FUNCTION public.restore_points_on_void()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.status = 'cancelled' AND OLD.status IS DISTINCT FROM 'cancelled'
     AND NEW.customer_id IS NOT NULL
     AND (COALESCE(NEW.points_redeemed, 0) > 0 OR COALESCE(NEW.points_earned, 0) > 0) THEN
    UPDATE public.customers
    SET loyalty_points = GREATEST(0, loyalty_points + COALESCE(NEW.points_redeemed, 0) - COALESCE(NEW.points_earned, 0))
    WHERE id = NEW.customer_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_transactions_restore_points ON public.transactions;
CREATE TRIGGER trg_transactions_restore_points
  AFTER UPDATE OF status ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.restore_points_on_void();

REVOKE ALL ON FUNCTION public.restore_points_on_void() FROM PUBLIC, anon, authenticated;

COMMIT;
