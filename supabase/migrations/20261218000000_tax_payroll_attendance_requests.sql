-- Tahap 6 (setara BHC): pajak (PPN), gaji dengan kasbon, pengajuan izin/sakit/cuti,
-- dan kebijakan absensi.
--
-- Syarat: 20261217000000_stock_movements_staffing.sql sudah dijalankan
-- (memakai employee_profiles, acting_staff_id, has_permission, caller_owns_outlet).
--
-- Isi:
--  1. Pajak: outlets.tax_rate (0 = mati, bawaan), tax_inclusive, tax_name. Pajak tiap transaksi
--     disimpan di transactions.tax_amount. process_checkout_v3 diganti (tanda tangan sama).
--  2. Gaji: pengaturan gaji per karyawan di employee_profiles, kasbon (cash_advances) yang
--     dipotong otomatis saat slip dibuat lewat create_payslip, rincian slip (payslips.breakdown).
--  3. Absensi: attendance_requests (izin, sakit, cuti) dengan persetujuan, dan kebijakan outlet
--     (toleransi telat, maksimum jam shift).
-- Tidak ada data yang dihapus. Aman dijalankan ulang.

BEGIN;

-- 1. Pajak --------------------------------------------------------------------------------------
ALTER TABLE public.outlets
  ADD COLUMN IF NOT EXISTS tax_rate numeric NOT NULL DEFAULT 0 CHECK (tax_rate >= 0 AND tax_rate <= 100),
  ADD COLUMN IF NOT EXISTS tax_inclusive boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS tax_name text NOT NULL DEFAULT 'PPN',
  ADD COLUMN IF NOT EXISTS late_tolerance_minutes integer NOT NULL DEFAULT 0 CHECK (late_tolerance_minutes BETWEEN 0 AND 240),
  ADD COLUMN IF NOT EXISTS max_shift_hours integer NOT NULL DEFAULT 0 CHECK (max_shift_hours BETWEEN 0 AND 24);

ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS tax_amount numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS tax_rate numeric NOT NULL DEFAULT 0;

--    Checkout: sama dengan versi 20261215 ditambah pajak.
--    Harga belum termasuk pajak (tax_inclusive = false): tagihan = (belanja - diskon) + pajak - DP.
--    Harga sudah termasuk pajak: tagihan tidak berubah, pajak hanya dicatat.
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
  v_tax_rate numeric := 0;
  v_tax_exclusive boolean := false;
  v_base numeric;
  v_tax numeric := 0;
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

  -- Pajak mengikuti pengaturan outlet; mati bila tarifnya 0.
  v_tax_rate := COALESCE(v_outlet.tax_rate, 0);
  v_tax_exclusive := v_tax_rate > 0 AND NOT COALESCE(v_outlet.tax_inclusive, false);

  SELECT coalesce(sum(i.price * i.quantity), 0) INTO v_subtotal
  FROM jsonb_to_recordset(p_items) AS i(quantity integer, price numeric);
  v_base := GREATEST(0, v_subtotal - p_discount);

  -- Promo, tip, dan poin. Bila salah satunya dipakai, server menghitung ulang tagihannya.
  IF v_tip < 0 OR v_points < 0 THEN
    RAISE EXCEPTION 'Tip atau poin tidak valid';
  END IF;

  IF v_promo_code IS NOT NULL OR v_tip > 0 OR v_points > 0 THEN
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
       OR p_total_amount <> GREATEST(0, v_base
            + CASE WHEN v_tax_exclusive THEN round(v_base * v_tax_rate / 100) ELSE 0 END
            - COALESCE(p_applied_dp, 0)) THEN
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

  -- Pajak yang dicatat. Bila tagihan cocok dengan hitungan pajak di atas harga, pakai angka itu;
  -- selain itu (harga sudah termasuk pajak, atau aplikasi lama yang belum menambahkan pajak)
  -- pajak dihitung sebagai bagian dari jumlah yang dibayar.
  IF v_tax_rate > 0 THEN
    IF v_tax_exclusive AND p_total_amount = GREATEST(0, v_base + round(v_base * v_tax_rate / 100) - COALESCE(p_applied_dp, 0)) THEN
      v_tax := round(v_base * v_tax_rate / 100);
    ELSE
      v_tax := round((p_total_amount + COALESCE(p_applied_dp, 0)) * v_tax_rate / (100 + v_tax_rate));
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
    'tip_employee_name', (SELECT name FROM public.profiles WHERE id = p_tip_employee_id AND v_tip > 0),
    'tax_name', CASE WHEN v_tax_rate > 0 THEN v_outlet.tax_name END,
    'tax_inclusive', CASE WHEN v_tax_rate > 0 THEN NOT v_tax_exclusive END
  );

  INSERT INTO public.transactions (
    outlet_id, customer_id, cashier_id, total_amount, discount, payment_method,
    status, cash_received, created_at, checkout_request_id, paid_at, snapshot,
    promo_code, tip_amount, tip_employee_id, points_redeemed, tax_amount, tax_rate
  ) VALUES (
    p_outlet_id, p_customer_id, p_cashier_id, p_total_amount, p_discount,
    v_main_method, 'success', p_cash_received, v_now, p_request_id, v_now, v_snapshot,
    v_promo.code, v_tip, CASE WHEN v_tip > 0 THEN p_tip_employee_id END, v_points, v_tax, v_tax_rate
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

  RETURN jsonb_build_object('id', tx_id, 'invoice_number', v_invoice, 'points_earned', v_earned, 'tax_amount', v_tax);
END;
$$;

-- 2. Gaji ---------------------------------------------------------------------------------------
ALTER TABLE public.employee_profiles
  ADD COLUMN IF NOT EXISTS pay_type text NOT NULL DEFAULT 'monthly' CHECK (pay_type IN ('monthly', 'daily')),
  ADD COLUMN IF NOT EXISTS daily_rate numeric NOT NULL DEFAULT 0 CHECK (daily_rate >= 0),
  ADD COLUMN IF NOT EXISTS meal_allowance numeric NOT NULL DEFAULT 0 CHECK (meal_allowance >= 0),
  ADD COLUMN IF NOT EXISTS bpjs_pct numeric NOT NULL DEFAULT 0 CHECK (bpjs_pct >= 0 AND bpjs_pct <= 100),
  ADD COLUMN IF NOT EXISTS pph21_pct numeric NOT NULL DEFAULT 0 CHECK (pph21_pct >= 0 AND pph21_pct <= 100);

ALTER TABLE public.payslips
  ADD COLUMN IF NOT EXISTS advance_deduction numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS breakdown jsonb;

CREATE TABLE IF NOT EXISTS public.cash_advances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  outlet_id uuid NOT NULL REFERENCES public.outlets(id) ON DELETE CASCADE,
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  amount numeric NOT NULL CHECK (amount > 0),
  remaining numeric NOT NULL CHECK (remaining >= 0),
  advance_date date NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Jakarta')::date,
  notes text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (remaining <= amount)
);

CREATE TABLE IF NOT EXISTS public.cash_advance_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  advance_id uuid NOT NULL REFERENCES public.cash_advances(id) ON DELETE CASCADE,
  payslip_id uuid NOT NULL REFERENCES public.payslips(id) ON DELETE CASCADE,
  amount numeric NOT NULL CHECK (amount > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cash_advances_profile ON public.cash_advances (profile_id, advance_date);
CREATE INDEX IF NOT EXISTS idx_cash_advance_payments_payslip ON public.cash_advance_payments (payslip_id);

ALTER TABLE public.cash_advances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cash_advance_payments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "cash_advances_select" ON public.cash_advances;
CREATE POLICY "cash_advances_select" ON public.cash_advances
  FOR SELECT TO authenticated
  USING (profile_id = auth.uid() OR public.caller_owns_outlet(outlet_id));

DROP POLICY IF EXISTS "cash_advances_insert" ON public.cash_advances;
CREATE POLICY "cash_advances_insert" ON public.cash_advances
  FOR INSERT TO authenticated
  WITH CHECK (
    public.caller_owns_outlet(outlet_id)
    AND EXISTS (SELECT 1 FROM public.profiles AS p WHERE p.id = profile_id AND p.outlet_id = cash_advances.outlet_id)
  );

--    Kasbon hanya bisa dihapus selama belum pernah dipotong dari slip.
DROP POLICY IF EXISTS "cash_advances_delete" ON public.cash_advances;
CREATE POLICY "cash_advances_delete" ON public.cash_advances
  FOR DELETE TO authenticated
  USING (public.caller_owns_outlet(outlet_id) AND remaining = amount);

DROP POLICY IF EXISTS "cash_advance_payments_select" ON public.cash_advance_payments;
CREATE POLICY "cash_advance_payments_select" ON public.cash_advance_payments
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.cash_advances AS a
    WHERE a.id = advance_id AND (a.profile_id = auth.uid() OR public.caller_owns_outlet(a.outlet_id))
  ));

REVOKE ALL ON public.cash_advances, public.cash_advance_payments FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.cash_advances TO authenticated;
GRANT SELECT ON public.cash_advance_payments TO authenticated;

--    Sisa kasbon baru selalu sama dengan jumlahnya, apa pun yang dikirim aplikasi.
CREATE OR REPLACE FUNCTION public.init_cash_advance()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.remaining := NEW.amount;
  NEW.created_by := auth.uid();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_cash_advances_init ON public.cash_advances;
CREATE TRIGGER trg_cash_advances_init
  BEFORE INSERT ON public.cash_advances
  FOR EACH ROW EXECUTE FUNCTION public.init_cash_advance();

--    Membuat slip gaji dan memotong kasbon dalam satu langkah.
--    p_deductions       potongan selain kasbon (BPJS, PPh 21, lain-lain)
--    p_advance_deduction  NULL = potong kasbon sebanyak mungkin; angka = paling banyak sebesar itu
--    Mengembalikan { id, advance_deduction, net_salary }.
CREATE OR REPLACE FUNCTION public.create_payslip(
  p_user_id uuid, p_period_start date, p_period_end date,
  p_basic_salary numeric, p_total_commission numeric, p_allowances numeric, p_deductions numeric,
  p_advance_deduction numeric DEFAULT NULL, p_breakdown jsonb DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_outlet uuid;
  v_gross numeric;
  v_left numeric;
  v_take numeric;
  v_adv_total numeric := 0;
  v_id uuid;
  adv record;
BEGIN
  SELECT outlet_id INTO v_outlet FROM public.profiles WHERE id = p_user_id;
  IF v_outlet IS NULL OR NOT public.caller_owns_outlet(v_outlet) THEN
    RAISE EXCEPTION 'Karyawan tidak ditemukan di outlet Anda' USING ERRCODE = '42501';
  END IF;
  IF p_period_start IS NULL OR p_period_end IS NULL OR p_period_end < p_period_start THEN
    RAISE EXCEPTION 'Periode slip tidak valid';
  END IF;
  IF COALESCE(p_basic_salary, 0) < 0 OR COALESCE(p_total_commission, 0) < 0
     OR COALESCE(p_allowances, 0) < 0 OR COALESCE(p_deductions, 0) < 0
     OR COALESCE(p_advance_deduction, 0) < 0 THEN
    RAISE EXCEPTION 'Angka slip tidak boleh negatif';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.payslips
    WHERE user_id = p_user_id AND period_start <= p_period_end AND period_end >= p_period_start
  ) THEN
    RAISE EXCEPTION 'Karyawan ini sudah punya slip gaji pada periode yang bersinggungan';
  END IF;

  v_gross := GREATEST(0, COALESCE(p_basic_salary, 0) + COALESCE(p_total_commission, 0)
                         + COALESCE(p_allowances, 0) - COALESCE(p_deductions, 0));
  v_left := CASE WHEN p_advance_deduction IS NULL THEN v_gross ELSE LEAST(v_gross, p_advance_deduction) END;

  INSERT INTO public.payslips (
    user_id, period_start, period_end, basic_salary, total_commission, allowances, deductions,
    net_salary, payment_status, advance_deduction, breakdown
  ) VALUES (
    p_user_id, p_period_start, p_period_end, COALESCE(p_basic_salary, 0), COALESCE(p_total_commission, 0),
    COALESCE(p_allowances, 0), COALESCE(p_deductions, 0), v_gross, 'pending', 0, p_breakdown
  )
  RETURNING id INTO v_id;

  -- Kasbon tertua dipotong lebih dulu.
  FOR adv IN
    SELECT id, remaining FROM public.cash_advances
    WHERE profile_id = p_user_id AND remaining > 0
    ORDER BY advance_date, created_at
    FOR UPDATE
  LOOP
    EXIT WHEN v_left <= 0;
    v_take := LEAST(adv.remaining, v_left);
    UPDATE public.cash_advances SET remaining = remaining - v_take WHERE id = adv.id;
    INSERT INTO public.cash_advance_payments (advance_id, payslip_id, amount) VALUES (adv.id, v_id, v_take);
    v_left := v_left - v_take;
    v_adv_total := v_adv_total + v_take;
  END LOOP;

  IF v_adv_total > 0 THEN
    UPDATE public.payslips
    SET advance_deduction = v_adv_total,
        deductions = deductions + v_adv_total,
        net_salary = v_gross - v_adv_total
    WHERE id = v_id;
  END IF;

  RETURN jsonb_build_object('id', v_id, 'advance_deduction', v_adv_total, 'net_salary', v_gross - v_adv_total);
END;
$$;

REVOKE ALL ON FUNCTION public.create_payslip(uuid, date, date, numeric, numeric, numeric, numeric, numeric, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_payslip(uuid, date, date, numeric, numeric, numeric, numeric, numeric, jsonb) TO authenticated;

--    Slip yang dihapus mengembalikan kasbon yang dipotongnya. Slip yang sudah dibayar tidak bisa dihapus.
CREATE OR REPLACE FUNCTION public.restore_advances_on_payslip_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF OLD.payment_status = 'paid' THEN
    RAISE EXCEPTION 'Slip gaji yang sudah dibayar tidak bisa dihapus';
  END IF;
  UPDATE public.cash_advances AS a
  SET remaining = LEAST(a.amount, a.remaining + paid.total)
  FROM (
    SELECT advance_id, sum(amount) AS total FROM public.cash_advance_payments
    WHERE payslip_id = OLD.id GROUP BY advance_id
  ) AS paid
  WHERE a.id = paid.advance_id;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_payslips_restore_advances ON public.payslips;
CREATE TRIGGER trg_payslips_restore_advances
  BEFORE DELETE ON public.payslips
  FOR EACH ROW EXECUTE FUNCTION public.restore_advances_on_payslip_delete();

REVOKE ALL ON FUNCTION public.init_cash_advance() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.restore_advances_on_payslip_delete() FROM PUBLIC, anon, authenticated;

-- 3. Pengajuan izin, sakit, cuti ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.attendance_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  outlet_id uuid NOT NULL REFERENCES public.outlets(id) ON DELETE CASCADE,
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('izin', 'sakit', 'cuti')),
  start_date date NOT NULL,
  end_date date NOT NULL,
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  decided_by uuid,
  decided_at timestamptz,
  decision_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date >= start_date)
);

CREATE INDEX IF NOT EXISTS idx_attendance_requests_outlet ON public.attendance_requests (outlet_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_attendance_requests_profile ON public.attendance_requests (profile_id, start_date DESC);

ALTER TABLE public.attendance_requests ENABLE ROW LEVEL SECURITY;

--    Terbaca oleh pengajunya, pemilik outlet, dan staf outlet yang berizin mengoreksi absensi.
--    Semua perubahan lewat fungsi di bawah.
DROP POLICY IF EXISTS "attendance_requests_select" ON public.attendance_requests;
CREATE POLICY "attendance_requests_select" ON public.attendance_requests
  FOR SELECT TO authenticated
  USING (
    profile_id = auth.uid()
    OR profile_id = public.acting_staff_id()
    OR public.caller_owns_outlet(outlet_id)
    OR (outlet_id = public.get_user_outlet_id() AND public.has_permission('correctAttendance'))
  );

REVOKE ALL ON public.attendance_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.attendance_requests TO authenticated;

--    Mengajukan atas nama staf yang sedang bertugas (kasir PIN, atau akun yang login).
CREATE OR REPLACE FUNCTION public.submit_attendance_request(
  p_type text, p_start_date date, p_end_date date, p_reason text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_staff uuid := public.acting_staff_id();
  v_outlet uuid;
  v_id uuid;
BEGIN
  SELECT outlet_id INTO v_outlet FROM public.profiles WHERE id = v_staff;
  IF v_staff IS NULL OR v_outlet IS NULL THEN
    RAISE EXCEPTION 'Akun tidak terdaftar di outlet mana pun' USING ERRCODE = '42501';
  END IF;
  IF p_type NOT IN ('izin', 'sakit', 'cuti') THEN
    RAISE EXCEPTION 'Jenis pengajuan tidak valid';
  END IF;
  IF p_start_date IS NULL OR p_end_date IS NULL OR p_end_date < p_start_date
     OR p_end_date - p_start_date > 30 THEN
    RAISE EXCEPTION 'Rentang tanggal tidak valid (paling lama 31 hari)';
  END IF;
  IF NULLIF(trim(COALESCE(p_reason, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Alasan wajib diisi';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.attendance_requests
    WHERE profile_id = v_staff AND status IN ('pending', 'approved')
      AND start_date <= p_end_date AND end_date >= p_start_date
  ) THEN
    RAISE EXCEPTION 'Sudah ada pengajuan pada tanggal tersebut';
  END IF;

  INSERT INTO public.attendance_requests (outlet_id, profile_id, type, start_date, end_date, reason)
  VALUES (v_outlet, v_staff, p_type, p_start_date, p_end_date, trim(p_reason))
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

--    Pengaju membatalkan pengajuannya sendiri selama belum diputuskan.
CREATE OR REPLACE FUNCTION public.cancel_attendance_request(p_request_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.attendance_requests
  SET status = 'cancelled'
  WHERE id = p_request_id AND status = 'pending'
    AND profile_id IN (auth.uid(), public.acting_staff_id());
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pengajuan tidak ditemukan atau sudah diputuskan';
  END IF;
END;
$$;

--    Menyetujui atau menolak. Yang disetujui langsung dicatat di absensi sebagai izin untuk
--    setiap tanggalnya (tanggal yang sudah punya catatan absensi tidak ditimpa).
CREATE OR REPLACE FUNCTION public.decide_attendance_request(
  p_request_id uuid, p_approve boolean, p_note text DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_req public.attendance_requests%ROWTYPE;
  v_actor uuid := public.acting_staff_id();
  v_label text;
BEGIN
  SELECT * INTO v_req FROM public.attendance_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pengajuan tidak ditemukan';
  END IF;
  IF NOT (
    public.caller_owns_outlet(v_req.outlet_id)
    OR (v_req.outlet_id = public.get_user_outlet_id() AND public.has_permission('correctAttendance'))
  ) THEN
    RAISE EXCEPTION 'Anda tidak punya izin memutuskan pengajuan absensi' USING ERRCODE = '42501';
  END IF;
  IF v_req.profile_id = v_actor AND NOT public.caller_owns_outlet(v_req.outlet_id) THEN
    RAISE EXCEPTION 'Pengajuan sendiri harus diputuskan orang lain';
  END IF;
  IF v_req.status <> 'pending' THEN
    RAISE EXCEPTION 'Pengajuan ini sudah diputuskan';
  END IF;

  UPDATE public.attendance_requests
  SET status = CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,
      decided_by = v_actor,
      decided_at = now(),
      decision_note = NULLIF(trim(COALESCE(p_note, '')), '')
  WHERE id = p_request_id;

  IF p_approve THEN
    v_label := CASE v_req.type WHEN 'sakit' THEN 'Sakit' WHEN 'cuti' THEN 'Cuti' ELSE 'Izin' END;
    INSERT INTO public.attendance (user_id, date, status, notes)
    SELECT v_req.profile_id, day::date, 'leave', v_label || ': ' || v_req.reason
    FROM generate_series(v_req.start_date::timestamp, v_req.end_date::timestamp, interval '1 day') AS day
    WHERE NOT EXISTS (
      SELECT 1 FROM public.attendance AS a WHERE a.user_id = v_req.profile_id AND a.date = day::date
    );
  END IF;

  RETURN CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_attendance_request(text, date, date, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.cancel_attendance_request(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.decide_attendance_request(uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_attendance_request(text, date, date, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_attendance_request(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.decide_attendance_request(uuid, boolean, text) TO authenticated;

COMMIT;
