-- BarberEase: migrasi tahap 2 sampai 6 dalam satu berkas (gabungan 20261214 s.d. 20261218).
-- Dibuat otomatis dari berkas di supabase/migrations; jangan disunting di sini.
--
-- Syarat: migrasi 20261213000000_pin_staff_and_cashier_sessions.sql sudah aktif.
-- Cara pakai: Supabase Dashboard > SQL Editor > New query > tempel seluruh isi berkas ini > Run.
-- Seluruhnya berjalan dalam SATU transaksi: bila ada satu galat, tidak ada yang berubah.
-- Jalankan di luar jam buka. Tidak ada data yang dihapus. Aman dijalankan ulang.

BEGIN;

-- ==================================================================================
-- 20261214000000_invoice_split_payment_snapshot.sql
-- ==================================================================================
-- Tahap 2 (setara BHC): nomor faktur, pembayaran ganda, dan salinan data struk.
--
-- Syarat: 20261213000000_pin_staff_and_cashier_sessions.sql sudah dijalankan.
--
-- Isi:
--  1. Kode outlet (awalan nomor faktur).
--  2. Kolom transaksi: invoice_number, paid_at, voided_at, snapshot; nama item di transaction_items.
--  3. transaction_payments: satu transaksi bisa dibayar dengan lebih dari satu metode.
--     Transaksi lama diberi satu baris pembayaran supaya laporan shift tetap benar.
--  4. process_checkout_v3: versi baru checkout (faktur + pembayaran + salinan data).
--     process_checkout_v2 tetap ada untuk aplikasi versi lama dan kini meneruskan ke v3.
--  5. compute_shift_summary menghitung per metode dari transaction_payments.
-- Tidak ada data yang dihapus. Aman dijalankan ulang.


-- 1. Kode outlet -------------------------------------------------------------------------------
ALTER TABLE public.outlets ADD COLUMN IF NOT EXISTS code text;

UPDATE public.outlets
SET code = 'BE' || upper(substr(md5(id::text), 1, 4))
WHERE code IS NULL OR trim(code) = '';

CREATE OR REPLACE FUNCTION public.set_outlet_code()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.code IS NULL OR trim(NEW.code) = '' THEN
    NEW.code := 'BE' || upper(substr(md5(NEW.id::text), 1, 4));
  ELSE
    NEW.code := upper(regexp_replace(NEW.code, '[^A-Za-z0-9]', '', 'g'));
    IF NEW.code = '' THEN
      NEW.code := 'BE' || upper(substr(md5(NEW.id::text), 1, 4));
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_outlets_code ON public.outlets;
CREATE TRIGGER trg_outlets_code
  BEFORE INSERT OR UPDATE OF code ON public.outlets
  FOR EACH ROW EXECUTE FUNCTION public.set_outlet_code();

-- 2. Kolom transaksi ---------------------------------------------------------------------------
ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS invoice_number text,
  ADD COLUMN IF NOT EXISTS paid_at timestamptz,
  ADD COLUMN IF NOT EXISTS voided_at timestamptz,
  ADD COLUMN IF NOT EXISTS snapshot jsonb;

CREATE UNIQUE INDEX IF NOT EXISTS transactions_invoice_number_idx
  ON public.transactions (outlet_id, invoice_number) WHERE invoice_number IS NOT NULL;

UPDATE public.transactions SET paid_at = created_at WHERE paid_at IS NULL;

ALTER TABLE public.transaction_items ADD COLUMN IF NOT EXISTS item_name text;

--    Nomor urut faktur per outlet per tahun. Hanya disentuh fungsi checkout.
CREATE TABLE IF NOT EXISTS public.invoice_counters (
  outlet_id uuid NOT NULL REFERENCES public.outlets(id) ON DELETE CASCADE,
  year integer NOT NULL,
  last_no integer NOT NULL DEFAULT 0,
  PRIMARY KEY (outlet_id, year)
);
ALTER TABLE public.invoice_counters ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.invoice_counters FROM PUBLIC, anon, authenticated;

--    Waktu batal dicatat server saat status berubah menjadi 'cancelled'.
CREATE OR REPLACE FUNCTION public.stamp_voided_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.status = 'cancelled' AND OLD.status IS DISTINCT FROM 'cancelled' THEN
    NEW.voided_at := now();
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_transactions_voided_at ON public.transactions;
CREATE TRIGGER trg_transactions_voided_at
  BEFORE UPDATE OF status ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.stamp_voided_at();

-- 3. Pembayaran per transaksi ------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.transaction_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id uuid NOT NULL REFERENCES public.transactions(id) ON DELETE CASCADE,
  outlet_id uuid NOT NULL REFERENCES public.outlets(id) ON DELETE CASCADE,
  method text NOT NULL CHECK (method IN ('cash', 'qris', 'transfer', 'card', 'other')),
  amount numeric NOT NULL CHECK (amount > 0),
  reference text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_transaction_payments_tx ON public.transaction_payments (transaction_id);
CREATE INDEX IF NOT EXISTS idx_transaction_payments_outlet ON public.transaction_payments (outlet_id, created_at);

ALTER TABLE public.transaction_payments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "transaction_payments_select" ON public.transaction_payments;
CREATE POLICY "transaction_payments_select" ON public.transaction_payments
  FOR SELECT TO authenticated
  USING (
    outlet_id = public.get_user_outlet_id()
    OR EXISTS (
      SELECT 1 FROM public.owner_outlets AS oo
      WHERE oo.owner_id = auth.uid() AND oo.outlet_id = transaction_payments.outlet_id
    )
  );

REVOKE ALL ON public.transaction_payments FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.transaction_payments TO authenticated;

--    Transaksi lama: satu baris pembayaran sebesar totalnya.
INSERT INTO public.transaction_payments (transaction_id, outlet_id, method, amount, created_at)
SELECT t.id, t.outlet_id,
       CASE WHEN t.payment_method IN ('cash', 'qris', 'transfer', 'card') THEN t.payment_method ELSE 'other' END,
       t.total_amount, t.created_at
FROM public.transactions AS t
WHERE t.total_amount > 0
  AND NOT EXISTS (SELECT 1 FROM public.transaction_payments AS p WHERE p.transaction_id = t.id);

--    Layar riwayat transaksi bisa mengoreksi metode bayar. Untuk transaksi satu metode, baris
--    pembayarannya ikut dikoreksi supaya laporan shift tidak menyimpang.
CREATE OR REPLACE FUNCTION public.sync_single_payment_method()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.payment_method IS DISTINCT FROM OLD.payment_method
     AND NEW.payment_method IN ('cash', 'qris', 'transfer', 'card')
     AND (SELECT count(*) FROM public.transaction_payments WHERE transaction_id = NEW.id) = 1 THEN
    UPDATE public.transaction_payments SET method = NEW.payment_method WHERE transaction_id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_transactions_sync_payment ON public.transactions;
CREATE TRIGGER trg_transactions_sync_payment
  AFTER UPDATE OF payment_method ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.sync_single_payment_method();

REVOKE ALL ON FUNCTION public.sync_single_payment_method() FROM PUBLIC, anon, authenticated;

-- 4. Checkout versi 3 --------------------------------------------------------------------------
--    p_payments: [{"method": "cash", "amount": 30000, "reference": null}, ...]. Bila kosong,
--    satu pembayaran sebesar total dengan p_payment_method. Jumlahnya harus sama dengan total.
--    Mengembalikan {"id": uuid, "invoice_number": text}.
CREATE OR REPLACE FUNCTION public.process_checkout_v3(
  p_request_id text, p_outlet_id uuid, p_customer_id uuid, p_cashier_id uuid,
  p_total_amount numeric, p_discount numeric, p_payment_method text,
  p_cash_received numeric, p_items jsonb, p_booking_id uuid, p_created_at timestamptz, p_applied_dp numeric,
  p_payments jsonb DEFAULT NULL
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

  -- Pembayaran.
  IF p_payments IS NULL OR jsonb_typeof(p_payments) <> 'array' OR jsonb_array_length(p_payments) = 0 THEN
    v_payments := CASE WHEN p_total_amount > 0
      THEN jsonb_build_array(jsonb_build_object('method', p_payment_method, 'amount', p_total_amount))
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

  IF v_no > 0 OR v_pay_count > 4 OR v_pay_total <> p_total_amount THEN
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
  SELECT * INTO v_outlet FROM public.outlets WHERE id = p_outlet_id;
  v_snapshot := jsonb_build_object(
    'outlet_name', v_outlet.name,
    'outlet_code', v_outlet.code,
    'outlet_address', v_outlet.address,
    'outlet_phone', v_outlet.phone,
    'cashier_name', (SELECT name FROM public.profiles WHERE id = p_cashier_id),
    'customer_name', (SELECT name FROM public.customers WHERE id = p_customer_id),
    'customer_phone', (SELECT phone FROM public.customers WHERE id = p_customer_id)
  );

  INSERT INTO public.transactions (
    outlet_id, customer_id, cashier_id, total_amount, discount, payment_method,
    status, cash_received, created_at, checkout_request_id, paid_at, snapshot
  ) VALUES (
    p_outlet_id, p_customer_id, p_cashier_id, p_total_amount, p_discount,
    v_main_method, 'success', p_cash_received, v_now, p_request_id, v_now, v_snapshot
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

  FOR item IN
    SELECT i.*, product.type AS product_type, product.name AS product_name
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
      transaction_id, product_service_id, quantity, price, employee_id, commission_amount, created_at, item_name
    ) VALUES (
      tx_id, item.product_service_id, item.quantity, item.price, item.employee_id,
      COALESCE(item.commission_amount, 0), v_now, item.product_name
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

  RETURN jsonb_build_object('id', tx_id, 'invoice_number', v_invoice);
END;
$$;

REVOKE ALL ON FUNCTION public.process_checkout_v3(text, uuid, uuid, uuid, numeric, numeric, text, numeric, jsonb, uuid, timestamptz, numeric, jsonb)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.process_checkout_v3(text, uuid, uuid, uuid, numeric, numeric, text, numeric, jsonb, uuid, timestamptz, numeric, jsonb)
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
    p_payment_method, p_cash_received, p_items, p_booking_id, p_created_at, p_applied_dp, NULL
  ) ->> 'id')::uuid;
END;
$$;

REVOKE ALL ON FUNCTION public.process_checkout_v2(text, uuid, uuid, uuid, numeric, numeric, text, numeric, jsonb, uuid, timestamptz, numeric)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.process_checkout_v2(text, uuid, uuid, uuid, numeric, numeric, text, numeric, jsonb, uuid, timestamptz, numeric)
  TO authenticated;

-- 5. Hitungan shift per metode dari transaction_payments ---------------------------------------
--    Sama dengan versi sebelumnya, kecuali CTE "pay" (per metode) dan "tot" (total transaksi).
CREATE OR REPLACE FUNCTION public.compute_shift_summary(p_shift_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH s AS (
    SELECT * FROM public.cash_shifts WHERE id = p_shift_id
  ),
  tx AS (
    SELECT t.* FROM public.transactions AS t WHERE t.shift_id = p_shift_id
  ),
  ok AS (
    SELECT * FROM tx WHERE status = 'success'
  ),
  pay AS (
    SELECT
      coalesce(sum(p.amount) FILTER (WHERE p.method = 'cash'), 0)     AS cash,
      coalesce(sum(p.amount) FILTER (WHERE p.method = 'qris'), 0)     AS qris,
      coalesce(sum(p.amount) FILTER (WHERE p.method = 'transfer'), 0) AS transfer,
      coalesce(sum(p.amount) FILTER (WHERE p.method = 'card'), 0)     AS card,
      coalesce(sum(p.amount) FILTER (WHERE p.method NOT IN ('cash', 'qris', 'transfer', 'card')), 0) AS other
    FROM public.transaction_payments AS p
    JOIN ok ON ok.id = p.transaction_id
  ),
  tot AS (
    SELECT coalesce(sum(total_amount), 0) AS total,
           coalesce(sum(discount), 0)     AS discount,
           coalesce(sum(tip_amount), 0)   AS tip,
           count(*)                       AS tx_count
    FROM ok
  ),
  ex AS (
    SELECT coalesce(sum(amount) FILTER (WHERE paid_from = 'drawer'), 0)   AS drawer,
           coalesce(sum(amount) FILTER (WHERE paid_from = 'personal'), 0) AS personal
    FROM public.expenses WHERE shift_id = p_shift_id
  ),
  barber AS (
    SELECT i.employee_id,
           coalesce(p.name, 'Tanpa barber') AS name,
           count(DISTINCT i.transaction_id) AS tx_count,
           coalesce(sum(i.price * i.quantity), 0) AS amount
    FROM public.transaction_items AS i
    JOIN ok ON ok.id = i.transaction_id
    LEFT JOIN public.profiles AS p ON p.id = i.employee_id
    GROUP BY i.employee_id, p.name
  )
  SELECT jsonb_build_object(
    'shift_id', s.id,
    'outlet_id', s.outlet_id,
    'status', s.status,
    'opened_at', s.opened_at,
    'opened_by_name', (SELECT name FROM public.profiles WHERE id = s.opened_by),
    'opening_cash', s.opening_cash,
    'opening_note', s.opening_note,
    'tx_count', tot.tx_count,
    'void_count', (SELECT count(*) FROM tx WHERE status IN ('cancelled', 'pending_void')),
    'sales', jsonb_build_object(
      'cash', pay.cash, 'qris', pay.qris, 'transfer', pay.transfer, 'card', pay.card,
      'other', pay.other, 'total', tot.total),
    'discount', tot.discount,
    'tip', tot.tip,
    'cash_in', pay.cash,
    'drawer_expenses', ex.drawer,
    'personal_expenses', ex.personal,
    'expected_cash', s.opening_cash + pay.cash - ex.drawer,
    'per_barber', coalesce((
      SELECT jsonb_agg(jsonb_build_object('employee_id', b.employee_id, 'name', b.name,
                                          'tx_count', b.tx_count, 'amount', b.amount)
                       ORDER BY b.amount DESC, b.name)
      FROM barber AS b), '[]'::jsonb)
  )
  FROM s, pay, tot, ex;
$$;

-- ==================================================================================
-- 20261215000000_promo_tip_points.sql
-- ==================================================================================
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

-- ==================================================================================
-- 20261216000000_permissions_audit_commission_lock.sql
-- ==================================================================================
-- Tahap 4 (setara BHC): izin per akun, audit nilai lama/baru, kunci komisi.
--
-- Syarat: 20261213000000_pin_staff_and_cashier_sessions.sql sudah dijalankan (tabel staff_sessions).
-- Tidak bergantung pada migrasi 20261214 dan 20261215.
--
-- Isi:
--  1. profiles.permissions: daftar izin per akun. Akun yang ada diberi izin setara dengan yang
--     bisa dilakukannya hari ini, jadi tidak ada yang berubah sampai pemilik mengubahnya.
--  2. Pembatalan transaksi diperiksa server: izin, alasan wajib, kunci slip gaji; stok produk
--     dikembalikan server (bukan lagi oleh aplikasi).
--  3. Izin operatePos (membuat transaksi) dan manageExpenses / correctExpenses.
--  4. Aturan komisi yang berlaku disalin ke baris item saat transaksi dibuat.
--  5. audit_logs menyimpan nilai lama dan baru; trigger pada layanan/produk, kategori, karyawan,
--     promo, outlet, dan pengeluaran.
-- Tidak ada data yang dihapus. Aman dijalankan ulang.


-- 1. Izin per akun -----------------------------------------------------------------------------
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS permissions text[];

CREATE OR REPLACE FUNCTION public.all_permissions()
RETURNS text[]
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT ARRAY[
    'operatePos', 'viewTransactions', 'requestVoid', 'voidTransaction', 'manageCustomers',
    'manageBooking', 'viewQueue', 'manageExpenses', 'correctExpenses', 'manageCashDeposit',
    'manageProducts', 'manageInventory', 'correctAttendance', 'viewReports'
  ]::text[];
$$;

--    Izin bawaan = yang bisa dilakukan peran itu sebelum izin per akun ada.
CREATE OR REPLACE FUNCTION public.default_permissions(p_role text)
RETURNS text[]
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE p_role
    WHEN 'owner' THEN public.all_permissions()
    WHEN 'cashier' THEN ARRAY[
      'operatePos', 'viewTransactions', 'requestVoid', 'manageCustomers', 'manageBooking',
      'viewQueue', 'manageExpenses', 'correctExpenses', 'manageCashDeposit', 'manageInventory'
    ]::text[]
    ELSE ARRAY['viewQueue']::text[]
  END;
$$;

CREATE OR REPLACE FUNCTION public.set_default_permissions()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  -- Peran berganti (mis. karyawan diangkat jadi kasir): izin mengikuti bawaan peran barunya,
  -- kecuali izinnya ikut diatur dalam perubahan yang sama.
  IF TG_OP = 'UPDATE' AND NEW.role IS DISTINCT FROM OLD.role
     AND NEW.permissions IS NOT DISTINCT FROM OLD.permissions THEN
    NEW.permissions := public.default_permissions(NEW.role);
  END IF;
  IF NEW.permissions IS NULL THEN
    NEW.permissions := public.default_permissions(NEW.role);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_default_permissions ON public.profiles;
CREATE TRIGGER trg_profiles_default_permissions
  BEFORE INSERT OR UPDATE OF role ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_default_permissions();

UPDATE public.profiles SET permissions = public.default_permissions(role) WHERE permissions IS NULL;

--    Staf yang sedang bertugas di perangkat ini: kasir yang masuk dengan PIN, atau akunnya sendiri.
CREATE OR REPLACE FUNCTION public.acting_staff_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(
    (SELECT s.staff_id FROM public.staff_sessions AS s
     WHERE s.device_user_id = auth.uid() AND s.ended_at IS NULL
     ORDER BY s.started_at DESC LIMIT 1),
    auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.staff_has_permission(p_staff_id uuid, p_permission text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE((
    SELECT p.role = 'owner'
        OR p_permission = ANY (COALESCE(p.permissions, public.default_permissions(p.role)))
    FROM public.profiles AS p WHERE p.id = p_staff_id
  ), false);
$$;

CREATE OR REPLACE FUNCTION public.has_permission(p_permission text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT public.staff_has_permission(public.acting_staff_id(), p_permission);
$$;

REVOKE ALL ON FUNCTION public.acting_staff_id() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.staff_has_permission(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.has_permission(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.acting_staff_id() TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_permission(text) TO authenticated;

--    Hanya pemilik outlet yang boleh mengubah izin staf.
CREATE OR REPLACE FUNCTION public.guard_permissions_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NOT NULL
     AND NEW.permissions IS DISTINCT FROM OLD.permissions
     AND NOT public.caller_owns_outlet(OLD.outlet_id) THEN
    RAISE EXCEPTION 'Hanya pemilik yang dapat mengubah izin staf' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_guard_permissions ON public.profiles;
CREATE TRIGGER trg_profiles_guard_permissions
  BEFORE UPDATE OF permissions ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_permissions_change();

CREATE OR REPLACE FUNCTION public.set_staff_permissions(p_staff_id uuid, p_permissions text[])
RETURNS text[]
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_staff public.profiles%ROWTYPE;
  v_clean text[];
BEGIN
  SELECT * INTO v_staff FROM public.profiles WHERE id = p_staff_id;
  IF NOT FOUND OR v_staff.outlet_id IS NULL OR NOT public.caller_owns_outlet(v_staff.outlet_id) THEN
    RAISE EXCEPTION 'Staf tidak ditemukan di outlet Anda' USING ERRCODE = '42501';
  END IF;
  IF v_staff.role = 'owner' THEN
    RAISE EXCEPTION 'Izin pemilik tidak dapat dibatasi';
  END IF;

  SELECT COALESCE(array_agg(DISTINCT perm ORDER BY perm), '{}'::text[]) INTO v_clean
  FROM unnest(COALESCE(p_permissions, '{}'::text[])) AS perm
  WHERE perm = ANY (public.all_permissions());

  UPDATE public.profiles SET permissions = v_clean WHERE id = p_staff_id;
  RETURN v_clean;
END;
$$;

REVOKE ALL ON FUNCTION public.set_staff_permissions(uuid, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_staff_permissions(uuid, text[]) TO authenticated;

-- 2. Audit: nilai lama dan baru ----------------------------------------------------------------
ALTER TABLE public.audit_logs
  ADD COLUMN IF NOT EXISTS entity_type text,
  ADD COLUMN IF NOT EXISTS entity_id text,
  ADD COLUMN IF NOT EXISTS old_value jsonb,
  ADD COLUMN IF NOT EXISTS new_value jsonb;

CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON public.audit_logs (entity_type, entity_id);

--    Satu pintu untuk menulis audit dari trigger.
CREATE OR REPLACE FUNCTION public.write_audit(
  p_outlet_id uuid, p_action text, p_entity_type text, p_entity_id text,
  p_details text, p_old jsonb, p_new jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor uuid := public.acting_staff_id();
BEGIN
  IF p_outlet_id IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO public.audit_logs (
    outlet_id, user_id, user_name, action, target_type, target_id, details,
    entity_type, entity_id, old_value, new_value
  ) VALUES (
    p_outlet_id, v_actor,
    COALESCE((SELECT name FROM public.profiles WHERE id = v_actor), 'Sistem'),
    p_action, p_entity_type, p_entity_id, p_details,
    p_entity_type, p_entity_id, p_old, p_new
  );
END;
$$;

REVOKE ALL ON FUNCTION public.write_audit(uuid, text, text, text, text, jsonb, jsonb) FROM PUBLIC, anon, authenticated;

--    Trigger umum. Argumen 1: nama entitas. Argumen 2: kolom yang diabaikan (dipisah koma),
--    misalnya stok yang berubah di setiap transaksi. Pada UPDATE hanya kolom yang berubah
--    yang dicatat; PIN tidak pernah ikut tercatat.
CREATE OR REPLACE FUNCTION public.audit_row_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_entity text := TG_ARGV[0];
  v_ignore text[] := string_to_array(COALESCE(TG_ARGV[1], ''), ',')
                     || ARRAY['pin_code', 'pin_hash', 'created_at', 'updated_at'];
  v_old jsonb;
  v_new jsonb;
  v_row jsonb;
  v_outlet uuid;
  v_keys text;
BEGIN
  IF TG_OP <> 'INSERT' THEN v_old := to_jsonb(OLD) - v_ignore; END IF;
  IF TG_OP <> 'DELETE' THEN v_new := to_jsonb(NEW) - v_ignore; END IF;
  v_row := COALESCE(v_new, v_old);
  v_outlet := CASE WHEN TG_TABLE_NAME = 'outlets' THEN (v_row ->> 'id')::uuid
                   ELSE NULLIF(v_row ->> 'outlet_id', '')::uuid END;

  IF TG_OP = 'UPDATE' THEN
    -- Sisakan hanya kolom yang nilainya berubah.
    SELECT jsonb_object_agg(o.key, o.value), jsonb_object_agg(o.key, v_new -> o.key),
           string_agg(o.key, ', ' ORDER BY o.key)
    INTO v_old, v_new, v_keys
    FROM jsonb_each(v_old) AS o
    WHERE o.value IS DISTINCT FROM (v_new -> o.key);
    IF v_old IS NULL THEN
      RETURN NULL;
    END IF;
  END IF;

  PERFORM public.write_audit(
    v_outlet,
    v_entity || '.' || lower(TG_OP),
    v_entity,
    v_row ->> 'id',
    CASE TG_OP
      WHEN 'INSERT' THEN 'Menambah ' || COALESCE(v_row ->> 'name', v_row ->> 'title', v_row ->> 'code', v_row ->> 'description', v_entity)
      WHEN 'DELETE' THEN 'Menghapus ' || COALESCE(v_row ->> 'name', v_row ->> 'title', v_row ->> 'code', v_row ->> 'description', v_entity)
      ELSE 'Mengubah ' || COALESCE(v_row ->> 'name', v_row ->> 'title', v_row ->> 'code', v_row ->> 'description', v_entity) || ': ' || v_keys
    END,
    v_old, v_new
  );
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.audit_row_change() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_audit_products_services ON public.products_services;
CREATE TRIGGER trg_audit_products_services
  AFTER INSERT OR UPDATE OR DELETE ON public.products_services
  FOR EACH ROW EXECUTE FUNCTION public.audit_row_change('product', 'stock');

DROP TRIGGER IF EXISTS trg_audit_categories ON public.categories;
CREATE TRIGGER trg_audit_categories
  AFTER INSERT OR UPDATE OR DELETE ON public.categories
  FOR EACH ROW EXECUTE FUNCTION public.audit_row_change('category', '');

DROP TRIGGER IF EXISTS trg_audit_profiles ON public.profiles;
CREATE TRIGGER trg_audit_profiles
  AFTER INSERT OR UPDATE OR DELETE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.audit_row_change('staff', 'rating,rating_count,has_pin');

DROP TRIGGER IF EXISTS trg_audit_promos ON public.promos;
CREATE TRIGGER trg_audit_promos
  AFTER INSERT OR UPDATE OR DELETE ON public.promos
  FOR EACH ROW EXECUTE FUNCTION public.audit_row_change('promo', '');

DROP TRIGGER IF EXISTS trg_audit_outlets ON public.outlets;
CREATE TRIGGER trg_audit_outlets
  AFTER UPDATE ON public.outlets
  FOR EACH ROW EXECUTE FUNCTION public.audit_row_change('outlet', '');

DROP TRIGGER IF EXISTS trg_audit_expenses ON public.expenses;
CREATE TRIGGER trg_audit_expenses
  AFTER UPDATE OR DELETE ON public.expenses
  FOR EACH ROW EXECUTE FUNCTION public.audit_row_change('expense', 'shift_id');

-- 3. Pembatalan transaksi ----------------------------------------------------------------------
--    Aturan diperiksa di sini, apa pun layar yang memicunya:
--      success -> pending_void : izin requestVoid (atau voidTransaction), alasan wajib
--      * -> cancelled          : izin voidTransaction, alasan wajib, tidak terkunci slip gaji
--      pending_void -> success : izin voidTransaction (menolak pengajuan)
--    Kunci slip gaji berlaku untuk semua pemanggil, termasuk dasbor pengawas.
CREATE OR REPLACE FUNCTION public.guard_transaction_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;

  IF OLD.status = 'cancelled' THEN
    RAISE EXCEPTION 'Transaksi yang sudah dibatalkan tidak dapat diubah lagi';
  END IF;

  IF NEW.status = 'cancelled' AND EXISTS (
    SELECT 1
    FROM public.transaction_items AS i
    JOIN public.payslips AS slip ON slip.user_id = i.employee_id
    WHERE i.transaction_id = OLD.id
      AND slip.payment_status = 'paid'
      AND (OLD.created_at AT TIME ZONE 'Asia/Jakarta')::date BETWEEN slip.period_start AND slip.period_end
  ) THEN
    RAISE EXCEPTION 'Transaksi ini sudah masuk slip gaji yang dibayar, jadi tidak dapat dibatalkan';
  END IF;

  -- Tanpa pengguna (service role / dasbor pengawas): izin tidak diperiksa.
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.status = 'pending_void' THEN
    IF OLD.status <> 'success' THEN
      RAISE EXCEPTION 'Hanya transaksi berhasil yang dapat diajukan batal';
    END IF;
    IF NOT (public.has_permission('requestVoid') OR public.has_permission('voidTransaction')) THEN
      RAISE EXCEPTION 'Anda tidak punya izin mengajukan pembatalan' USING ERRCODE = '42501';
    END IF;
    IF NULLIF(trim(COALESCE(NEW.void_reason, '')), '') IS NULL THEN
      RAISE EXCEPTION 'Alasan pembatalan wajib diisi';
    END IF;
  ELSIF NEW.status = 'cancelled' THEN
    IF NOT public.has_permission('voidTransaction') THEN
      RAISE EXCEPTION 'Anda tidak punya izin membatalkan transaksi' USING ERRCODE = '42501';
    END IF;
    IF NULLIF(trim(COALESCE(NEW.void_reason, OLD.void_reason, '')), '') IS NULL THEN
      RAISE EXCEPTION 'Alasan pembatalan wajib diisi';
    END IF;
    NEW.void_reason := COALESCE(NULLIF(trim(COALESCE(NEW.void_reason, '')), ''), OLD.void_reason);
    NEW.voided_by := public.acting_staff_id();
  ELSIF NEW.status = 'success' THEN
    IF OLD.status <> 'pending_void' OR NOT public.has_permission('voidTransaction') THEN
      RAISE EXCEPTION 'Anda tidak punya izin menolak pengajuan pembatalan' USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_transactions_guard_status ON public.transactions;
CREATE TRIGGER trg_transactions_guard_status
  BEFORE UPDATE OF status ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.guard_transaction_status();

REVOKE ALL ON FUNCTION public.guard_transaction_status() FROM PUBLIC, anon, authenticated;

--    Sesudah status berubah: kembalikan stok produk (sekali, saat menjadi 'cancelled') dan catat audit.
CREATE OR REPLACE FUNCTION public.after_transaction_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NULL;
  END IF;

  IF NEW.status = 'cancelled' THEN
    -- Tanda untuk buku mutasi stok (migrasi 20261217): penambahan stok berikut adalah pembatalan.
    PERFORM set_config('barberease.stock_ctx', 'void:' || NEW.id::text, true);
    UPDATE public.products_services AS product
    SET stock = product.stock + sold.qty
    FROM (
      SELECT i.product_service_id, sum(i.quantity) AS qty
      FROM public.transaction_items AS i
      WHERE i.transaction_id = NEW.id
      GROUP BY i.product_service_id
    ) AS sold
    WHERE product.id = sold.product_service_id
      AND product.outlet_id = NEW.outlet_id
      AND product.type = 'product';
  END IF;

  PERFORM public.write_audit(
    NEW.outlet_id,
    CASE NEW.status
      WHEN 'cancelled' THEN 'void_transaction'
      WHEN 'pending_void' THEN 'transaction.void_request'
      ELSE 'transaction.void_reject'
    END,
    'transaction',
    NEW.id::text,
    CASE NEW.status
      WHEN 'cancelled' THEN 'Membatalkan transaksi: ' || COALESCE(NEW.void_reason, '-')
      WHEN 'pending_void' THEN 'Mengajukan pembatalan: ' || COALESCE(NEW.void_reason, '-')
      ELSE 'Menolak pengajuan pembatalan'
    END,
    jsonb_build_object('status', OLD.status),
    jsonb_build_object('status', NEW.status, 'void_reason', NEW.void_reason, 'total_amount', NEW.total_amount)
  );
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_transactions_after_status ON public.transactions;
CREATE TRIGGER trg_transactions_after_status
  AFTER UPDATE OF status ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.after_transaction_status();

REVOKE ALL ON FUNCTION public.after_transaction_status() FROM PUBLIC, anon, authenticated;

--    Aplikasi versi lama memanggil restore_stock sesudah membatalkan. Stok kini dikembalikan
--    trigger di atas, jadi panggilan itu dijadikan tanpa efek supaya stok tidak bertambah dua kali.
CREATE OR REPLACE FUNCTION public.restore_stock(product_id uuid, qty integer)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  RETURN;
END;
$$;

-- 4. Izin membuat transaksi dan mencatat pengeluaran --------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_transaction_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NEW.cashier_id IS NOT NULL
     AND NOT public.staff_has_permission(NEW.cashier_id, 'operatePos') THEN
    RAISE EXCEPTION 'Akun ini tidak punya izin mengoperasikan kasir' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_transactions_guard_insert ON public.transactions;
CREATE TRIGGER trg_transactions_guard_insert
  BEFORE INSERT ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.guard_transaction_insert();

REVOKE ALL ON FUNCTION public.guard_transaction_insert() FROM PUBLIC, anon, authenticated;

--    Mencatat pengeluaran: manageExpenses. Mengubah nominal/keterangan atau menghapus:
--    correctExpenses. Perubahan yang hanya menyentuh shift_id (dipasang sistem) tidak diperiksa.
CREATE OR REPLACE FUNCTION public.guard_expense_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NOT public.has_permission('manageExpenses') THEN
      RAISE EXCEPTION 'Anda tidak punya izin mencatat pengeluaran' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND (to_jsonb(NEW) - 'shift_id') = (to_jsonb(OLD) - 'shift_id') THEN
    RETURN NEW;
  END IF;

  IF NOT public.has_permission('correctExpenses') THEN
    RAISE EXCEPTION 'Anda tidak punya izin mengoreksi pengeluaran' USING ERRCODE = '42501';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_expenses_guard_write ON public.expenses;
CREATE TRIGGER trg_expenses_guard_write
  BEFORE INSERT OR UPDATE OR DELETE ON public.expenses
  FOR EACH ROW EXECUTE FUNCTION public.guard_expense_write();

REVOKE ALL ON FUNCTION public.guard_expense_write() FROM PUBLIC, anon, authenticated;

-- 5. Kunci komisi: aturan yang berlaku disalin ke baris item -----------------------------------
ALTER TABLE public.transaction_items ADD COLUMN IF NOT EXISTS commission_rule jsonb;

CREATE OR REPLACE FUNCTION public.snapshot_commission_rule()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.commission_rule IS NULL AND NEW.employee_id IS NOT NULL THEN
    SELECT jsonb_build_object(
      'commission_type', product.commission_type,
      'commission_value', product.commission_value,
      'employee_pct', staff.commission_percentage,
      'material_deduction_pct', outlet.material_deduction_pct,
      'employee_name', staff.name
    )
    INTO NEW.commission_rule
    FROM public.products_services AS product
    LEFT JOIN public.profiles AS staff ON staff.id = NEW.employee_id
    LEFT JOIN public.outlets AS outlet ON outlet.id = product.outlet_id
    WHERE product.id = NEW.product_service_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_transaction_items_commission_rule ON public.transaction_items;
CREATE TRIGGER trg_transaction_items_commission_rule
  BEFORE INSERT ON public.transaction_items
  FOR EACH ROW EXECUTE FUNCTION public.snapshot_commission_rule();

REVOKE ALL ON FUNCTION public.snapshot_commission_rule() FROM PUBLIC, anon, authenticated;

--    Status 'pending_void' (pengajuan batal) harus diizinkan aturan tabel. Skema awal hanya
--    mengenal 'success' dan 'cancelled', sehingga pengajuan batal ditolak database.
--    NOT VALID: baris lama tidak diperiksa ulang, hanya perubahan sesudah ini.
DO $$
DECLARE
  c record;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.transactions'::regclass AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%status%'
      AND pg_get_constraintdef(oid) NOT ILIKE '%payment%'
  LOOP
    EXECUTE format('ALTER TABLE public.transactions DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

ALTER TABLE public.transactions
  ADD CONSTRAINT transactions_status_check
  CHECK (status IN ('success', 'cancelled', 'pending_void')) NOT VALID;

--    Pembatalan lewat satu fungsi. Aturan akses tabel hanya mengizinkan pemilik mengubah transaksi,
--    jadi pengajuan oleh kasir (dan pembatalan oleh kasir berizin atau kasir PIN) harus lewat sini.
--    Izin, alasan, dan kunci slip gaji diperiksa trigger guard_transaction_status.
--    p_action: 'request' (ajukan), 'void' (batalkan / setujui pengajuan), 'reject' (tolak pengajuan).
CREATE OR REPLACE FUNCTION public.set_transaction_void(
  p_transaction_id uuid, p_action text, p_reason text DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_tx public.transactions%ROWTYPE;
  v_reason text := NULLIF(trim(COALESCE(p_reason, '')), '');
BEGIN
  SELECT * INTO v_tx FROM public.transactions WHERE id = p_transaction_id FOR UPDATE;
  IF NOT FOUND OR auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.profiles AS p
    WHERE p.id = auth.uid() AND (p.outlet_id = v_tx.outlet_id OR public.caller_owns_outlet(v_tx.outlet_id))
  ) THEN
    RAISE EXCEPTION 'Transaksi tidak ditemukan di outlet Anda' USING ERRCODE = '42501';
  END IF;

  IF v_tx.status = 'cancelled' THEN
    RAISE EXCEPTION 'Transaksi ini sudah dibatalkan';
  END IF;
  IF p_action = 'reject' AND v_tx.status <> 'pending_void' THEN
    RAISE EXCEPTION 'Tidak ada pengajuan pembatalan untuk transaksi ini';
  END IF;

  IF p_action = 'request' THEN
    UPDATE public.transactions SET status = 'pending_void', void_reason = v_reason WHERE id = p_transaction_id;
    RETURN 'pending_void';
  ELSIF p_action = 'void' THEN
    UPDATE public.transactions SET status = 'cancelled', void_reason = COALESCE(v_reason, void_reason)
    WHERE id = p_transaction_id;
    RETURN 'cancelled';
  ELSIF p_action = 'reject' THEN
    UPDATE public.transactions SET status = 'success', void_reason = NULL, voided_by = NULL
    WHERE id = p_transaction_id;
    RETURN 'success';
  END IF;
  RAISE EXCEPTION 'Tindakan pembatalan tidak dikenal';
END;
$$;

REVOKE ALL ON FUNCTION public.set_transaction_void(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_transaction_void(uuid, text, text) TO authenticated;

-- ==================================================================================
-- 20261217000000_stock_movements_staffing.sql
-- ==================================================================================
-- Tahap 5 (setara BHC): buku mutasi stok, barber per layanan, profil dan riwayat karyawan.
--
-- Syarat: 20261216000000_permissions_audit_commission_lock.sql sudah dijalankan
-- (memakai acting_staff_id, has_permission, caller_owns_outlet).
--
-- Isi:
--  1. stock_movements: setiap perubahan stok produk tercatat (awal, masuk, jual, batal, koreksi,
--     opname) dengan stok sebelum/sesudah, pelaku, harga modal, supplier, nomor nota.
--     products_services.min_stock: ambang stok rendah per produk (bawaan 5, sama dengan sekarang).
--  2. service_employees: barber yang boleh mengerjakan suatu layanan. Layanan tanpa daftar
--     tetap boleh dikerjakan semua barber, jadi tidak ada yang berubah sampai pemilik mengisinya.
--  3. employee_profiles dan employee_events: data HR dan riwayat kejadian karyawan.
-- Tidak ada data yang dihapus. Aman dijalankan ulang.


-- 1. Buku mutasi stok --------------------------------------------------------------------------
ALTER TABLE public.products_services
  ADD COLUMN IF NOT EXISTS min_stock integer NOT NULL DEFAULT 5 CHECK (min_stock >= 0);

CREATE TABLE IF NOT EXISTS public.stock_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  outlet_id uuid NOT NULL REFERENCES public.outlets(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES public.products_services(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('initial', 'in', 'sale', 'void', 'adjust', 'opname')),
  qty_before integer NOT NULL,
  qty_change integer NOT NULL,
  qty_after integer NOT NULL,
  actor_id uuid,
  actor_name text,
  reason text,
  unit_cost numeric,
  supplier text,
  invoice_no text,
  transaction_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_stock_movements_product ON public.stock_movements (product_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_stock_movements_outlet ON public.stock_movements (outlet_id, created_at DESC);

ALTER TABLE public.stock_movements ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "stock_movements_select" ON public.stock_movements;
CREATE POLICY "stock_movements_select" ON public.stock_movements
  FOR SELECT TO authenticated
  USING (
    outlet_id = public.get_user_outlet_id()
    OR EXISTS (
      SELECT 1 FROM public.owner_outlets AS oo
      WHERE oo.owner_id = auth.uid() AND oo.outlet_id = stock_movements.outlet_id
    )
  );

REVOKE ALL ON public.stock_movements FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.stock_movements TO authenticated;

--    Stok awal untuk produk yang sudah ada.
INSERT INTO public.stock_movements (outlet_id, product_id, type, qty_before, qty_change, qty_after, actor_name, reason)
SELECT p.outlet_id, p.id, 'initial', 0, COALESCE(p.stock, 0), COALESCE(p.stock, 0), 'Sistem', 'Stok saat buku mutasi mulai dipakai'
FROM public.products_services AS p
WHERE p.type = 'product'
  AND NOT EXISTS (SELECT 1 FROM public.stock_movements AS m WHERE m.product_id = p.id);

--    Setiap perubahan kolom stock dicatat di sini, dari mana pun asalnya. Jenisnya diambil dari
--    tanda barberease.stock_ctx ("jenis:id_transaksi") yang dipasang checkout, pembatalan, dan
--    adjust_stock. Perubahan tanpa tanda (stok diketik langsung) dicatat sebagai koreksi.
CREATE OR REPLACE FUNCTION public.log_stock_movement()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ctx text := COALESCE(current_setting('barberease.stock_ctx', true), '');
  v_meta jsonb := COALESCE(NULLIF(current_setting('barberease.stock_meta', true), ''), '{}')::jsonb;
  v_type text := NULLIF(split_part(v_ctx, ':', 1), '');
  v_ref text := NULLIF(split_part(v_ctx, ':', 2), '');
  v_before integer := CASE WHEN TG_OP = 'INSERT' THEN 0 ELSE COALESCE(OLD.stock, 0) END;
  v_after integer := COALESCE(NEW.stock, 0);
  v_actor uuid := public.acting_staff_id();
BEGIN
  IF NEW.type <> 'product' OR v_after = v_before THEN
    RETURN NULL;
  END IF;

  IF TG_OP = 'INSERT' THEN
    v_type := 'initial';
  ELSIF v_type IS NULL OR v_type NOT IN ('in', 'sale', 'void', 'adjust', 'opname') THEN
    v_type := 'adjust';
    v_meta := jsonb_build_object('reason', 'Stok diubah langsung');
  END IF;

  INSERT INTO public.stock_movements (
    outlet_id, product_id, type, qty_before, qty_change, qty_after, actor_id, actor_name,
    reason, unit_cost, supplier, invoice_no, transaction_id
  ) VALUES (
    NEW.outlet_id, NEW.id, v_type, v_before, v_after - v_before, v_after, v_actor,
    COALESCE((SELECT name FROM public.profiles WHERE id = v_actor), 'Sistem'),
    v_meta ->> 'reason',
    NULLIF(v_meta ->> 'unit_cost', '')::numeric,
    v_meta ->> 'supplier',
    v_meta ->> 'invoice_no',
    CASE WHEN v_type IN ('sale', 'void') AND v_ref ~ '^[0-9a-f-]{36}$' THEN v_ref::uuid END
  );
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_products_log_stock ON public.products_services;
CREATE TRIGGER trg_products_log_stock
  AFTER INSERT OR UPDATE OF stock ON public.products_services
  FOR EACH ROW EXECUTE FUNCTION public.log_stock_movement();

REVOKE ALL ON FUNCTION public.log_stock_movement() FROM PUBLIC, anon, authenticated;

--    Mengubah stok dengan keterangan. p_type:
--      'in'     stok masuk: stok bertambah p_qty (harus > 0)
--      'adjust' koreksi: stok berubah p_qty (boleh negatif), alasan wajib
--      'opname' hitung fisik: stok menjadi p_qty
--    Mengembalikan stok sesudahnya.
CREATE OR REPLACE FUNCTION public.adjust_stock(
  p_product_id uuid, p_type text, p_qty integer, p_reason text DEFAULT NULL,
  p_unit_cost numeric DEFAULT NULL, p_supplier text DEFAULT NULL, p_invoice_no text DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_product public.products_services%ROWTYPE;
  v_new integer;
BEGIN
  SELECT * INTO v_product FROM public.products_services WHERE id = p_product_id FOR UPDATE;
  IF NOT FOUND OR v_product.type <> 'product' THEN
    RAISE EXCEPTION 'Produk tidak ditemukan';
  END IF;
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.profiles AS p
    WHERE p.id = auth.uid()
      AND (p.outlet_id = v_product.outlet_id OR public.caller_owns_outlet(v_product.outlet_id))
  ) OR NOT public.has_permission('manageInventory') THEN
    RAISE EXCEPTION 'Anda tidak punya izin mengelola stok' USING ERRCODE = '42501';
  END IF;
  IF p_qty IS NULL OR p_type NOT IN ('in', 'adjust', 'opname') THEN
    RAISE EXCEPTION 'Jenis atau jumlah mutasi tidak valid';
  END IF;

  IF p_type = 'in' THEN
    IF p_qty <= 0 THEN RAISE EXCEPTION 'Jumlah stok masuk harus lebih dari 0'; END IF;
    v_new := COALESCE(v_product.stock, 0) + p_qty;
  ELSIF p_type = 'adjust' THEN
    IF NULLIF(trim(COALESCE(p_reason, '')), '') IS NULL THEN
      RAISE EXCEPTION 'Alasan koreksi wajib diisi';
    END IF;
    v_new := COALESCE(v_product.stock, 0) + p_qty;
  ELSE
    v_new := p_qty;
  END IF;
  IF v_new < 0 THEN
    RAISE EXCEPTION 'Stok tidak boleh kurang dari 0';
  END IF;

  PERFORM set_config('barberease.stock_ctx', p_type || ':', true);
  PERFORM set_config('barberease.stock_meta', jsonb_build_object(
    'reason', NULLIF(trim(COALESCE(p_reason, '')), ''),
    'unit_cost', p_unit_cost,
    'supplier', NULLIF(trim(COALESCE(p_supplier, '')), ''),
    'invoice_no', NULLIF(trim(COALESCE(p_invoice_no, '')), '')
  )::text, true);

  UPDATE public.products_services SET stock = v_new WHERE id = p_product_id;

  PERFORM set_config('barberease.stock_ctx', '', true);
  PERFORM set_config('barberease.stock_meta', '', true);
  RETURN v_new;
END;
$$;

REVOKE ALL ON FUNCTION public.adjust_stock(uuid, text, integer, text, numeric, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.adjust_stock(uuid, text, integer, text, numeric, text, text) TO authenticated;

-- 2. Barber per layanan ------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.service_employees (
  service_id uuid NOT NULL REFERENCES public.products_services(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  outlet_id uuid NOT NULL REFERENCES public.outlets(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (service_id, employee_id)
);

CREATE INDEX IF NOT EXISTS idx_service_employees_outlet ON public.service_employees (outlet_id);

ALTER TABLE public.service_employees ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "service_employees_select" ON public.service_employees;
CREATE POLICY "service_employees_select" ON public.service_employees
  FOR SELECT TO authenticated
  USING (
    outlet_id = public.get_user_outlet_id()
    OR EXISTS (
      SELECT 1 FROM public.owner_outlets AS oo
      WHERE oo.owner_id = auth.uid() AND oo.outlet_id = service_employees.outlet_id
    )
  );

REVOKE ALL ON public.service_employees FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.service_employees TO authenticated;

--    Halaman booking publik (tanpa login).
CREATE OR REPLACE FUNCTION public.get_public_service_employees(p_outlet_id uuid)
RETURNS TABLE (service_id uuid, employee_id uuid)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT se.service_id, se.employee_id FROM public.service_employees AS se WHERE se.outlet_id = p_outlet_id;
$$;

REVOKE ALL ON FUNCTION public.get_public_service_employees(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_service_employees(uuid) TO anon, authenticated;

--    Mengganti daftar barber suatu layanan. Daftar kosong = semua barber boleh.
CREATE OR REPLACE FUNCTION public.set_service_employees(p_service_id uuid, p_employee_ids uuid[])
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_outlet uuid;
  v_count integer;
BEGIN
  SELECT outlet_id INTO v_outlet FROM public.products_services WHERE id = p_service_id AND type = 'service';
  IF v_outlet IS NULL OR NOT public.caller_owns_outlet(v_outlet) THEN
    RAISE EXCEPTION 'Layanan tidak ditemukan di outlet Anda' USING ERRCODE = '42501';
  END IF;

  DELETE FROM public.service_employees
  WHERE service_id = p_service_id AND NOT (employee_id = ANY (COALESCE(p_employee_ids, '{}'::uuid[])));

  INSERT INTO public.service_employees (service_id, employee_id, outlet_id)
  SELECT p_service_id, staff.id, v_outlet
  FROM public.profiles AS staff
  WHERE staff.id = ANY (COALESCE(p_employee_ids, '{}'::uuid[])) AND staff.outlet_id = v_outlet
  ON CONFLICT DO NOTHING;

  SELECT count(*) INTO v_count FROM public.service_employees WHERE service_id = p_service_id;
  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.set_service_employees(uuid, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_service_employees(uuid, uuid[]) TO authenticated;

--    Transaksi menolak barber yang tidak ditugaskan untuk layanan itu.
CREATE OR REPLACE FUNCTION public.guard_item_employee()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.employee_id IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.service_employees WHERE service_id = NEW.product_service_id)
     AND NOT EXISTS (
       SELECT 1 FROM public.service_employees
       WHERE service_id = NEW.product_service_id AND employee_id = NEW.employee_id
     ) THEN
    RAISE EXCEPTION '% tidak ditugaskan untuk layanan %',
      COALESCE((SELECT name FROM public.profiles WHERE id = NEW.employee_id), 'Barber ini'),
      COALESCE((SELECT name FROM public.products_services WHERE id = NEW.product_service_id), 'ini');
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_transaction_items_guard_employee ON public.transaction_items;
CREATE TRIGGER trg_transaction_items_guard_employee
  BEFORE INSERT ON public.transaction_items
  FOR EACH ROW EXECUTE FUNCTION public.guard_item_employee();

REVOKE ALL ON FUNCTION public.guard_item_employee() FROM PUBLIC, anon, authenticated;

-- 3. Profil dan riwayat karyawan ---------------------------------------------------------------
--    Data HR dipisah dari profiles supaya tidak ikut terbaca staf lain: hanya pemilik outlet dan
--    karyawan itu sendiri yang bisa membacanya, dan hanya pemilik yang bisa mengubahnya.
CREATE TABLE IF NOT EXISTS public.employee_profiles (
  profile_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  outlet_id uuid NOT NULL REFERENCES public.outlets(id) ON DELETE CASCADE,
  nickname text,
  employee_code text,
  national_id text,
  address text,
  emergency_name text,
  emergency_phone text,
  position text,
  employment_type text CHECK (employment_type IN ('tetap', 'kontrak', 'harian', 'paruh_waktu')),
  start_date date,
  end_date date,
  bank_name text,
  bank_account text,
  bank_holder text,
  work_schedule jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.employee_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  outlet_id uuid NOT NULL REFERENCES public.outlets(id) ON DELETE CASCADE,
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('start', 'position', 'salary', 'end', 'note')),
  event_date date NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Jakarta')::date,
  title text NOT NULL,
  old_value text,
  new_value text,
  notes text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_employee_events_profile ON public.employee_events (profile_id, event_date DESC, created_at DESC);

ALTER TABLE public.employee_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employee_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "employee_profiles_select" ON public.employee_profiles;
CREATE POLICY "employee_profiles_select" ON public.employee_profiles
  FOR SELECT TO authenticated
  USING (profile_id = auth.uid() OR public.caller_owns_outlet(outlet_id));

DROP POLICY IF EXISTS "employee_profiles_write" ON public.employee_profiles;
CREATE POLICY "employee_profiles_write" ON public.employee_profiles
  FOR ALL TO authenticated
  USING (public.caller_owns_outlet(outlet_id))
  WITH CHECK (
    public.caller_owns_outlet(outlet_id)
    AND EXISTS (SELECT 1 FROM public.profiles AS p WHERE p.id = profile_id AND p.outlet_id = employee_profiles.outlet_id)
  );

DROP POLICY IF EXISTS "employee_events_select" ON public.employee_events;
CREATE POLICY "employee_events_select" ON public.employee_events
  FOR SELECT TO authenticated
  USING (profile_id = auth.uid() OR public.caller_owns_outlet(outlet_id));

DROP POLICY IF EXISTS "employee_events_write" ON public.employee_events;
CREATE POLICY "employee_events_write" ON public.employee_events
  FOR ALL TO authenticated
  USING (public.caller_owns_outlet(outlet_id))
  WITH CHECK (
    public.caller_owns_outlet(outlet_id)
    AND EXISTS (SELECT 1 FROM public.profiles AS p WHERE p.id = profile_id AND p.outlet_id = employee_events.outlet_id)
  );

REVOKE ALL ON public.employee_profiles, public.employee_events FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.employee_profiles, public.employee_events TO authenticated;

--    Riwayat otomatis: mulai kerja, pindah jabatan, berhenti (dari employee_profiles) dan
--    perubahan gaji pokok / persen komisi (dari profiles).
CREATE OR REPLACE FUNCTION public.log_employee_profile_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := now();
  IF NEW.start_date IS NOT NULL AND (TG_OP = 'INSERT' OR OLD.start_date IS DISTINCT FROM NEW.start_date) THEN
    INSERT INTO public.employee_events (outlet_id, profile_id, type, event_date, title, new_value, created_by)
    VALUES (NEW.outlet_id, NEW.profile_id, 'start', NEW.start_date, 'Mulai bekerja', NEW.position, auth.uid());
  END IF;
  IF NEW.position IS NOT NULL AND TG_OP = 'UPDATE' AND OLD.position IS DISTINCT FROM NEW.position THEN
    INSERT INTO public.employee_events (outlet_id, profile_id, type, title, old_value, new_value, created_by)
    VALUES (NEW.outlet_id, NEW.profile_id, 'position', 'Pindah jabatan', OLD.position, NEW.position, auth.uid());
  END IF;
  IF NEW.end_date IS NOT NULL AND (TG_OP = 'INSERT' OR OLD.end_date IS DISTINCT FROM NEW.end_date) THEN
    INSERT INTO public.employee_events (outlet_id, profile_id, type, event_date, title, created_by)
    VALUES (NEW.outlet_id, NEW.profile_id, 'end', NEW.end_date, 'Berhenti bekerja', auth.uid());
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_employee_profiles_events ON public.employee_profiles;
CREATE TRIGGER trg_employee_profiles_events
  BEFORE INSERT OR UPDATE ON public.employee_profiles
  FOR EACH ROW EXECUTE FUNCTION public.log_employee_profile_event();

CREATE OR REPLACE FUNCTION public.log_salary_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.outlet_id IS NULL THEN
    RETURN NULL;
  END IF;
  IF NEW.basic_salary IS DISTINCT FROM OLD.basic_salary THEN
    INSERT INTO public.employee_events (outlet_id, profile_id, type, title, old_value, new_value, created_by)
    VALUES (NEW.outlet_id, NEW.id, 'salary', 'Ubah gaji pokok', OLD.basic_salary::text, NEW.basic_salary::text, auth.uid());
  END IF;
  IF NEW.commission_percentage IS DISTINCT FROM OLD.commission_percentage THEN
    INSERT INTO public.employee_events (outlet_id, profile_id, type, title, old_value, new_value, created_by)
    VALUES (NEW.outlet_id, NEW.id, 'salary', 'Ubah persen komisi',
            OLD.commission_percentage::text || '%', NEW.commission_percentage::text || '%', auth.uid());
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_salary_event ON public.profiles;
CREATE TRIGGER trg_profiles_salary_event
  AFTER UPDATE OF basic_salary, commission_percentage ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.log_salary_event();

REVOKE ALL ON FUNCTION public.log_employee_profile_event() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.log_salary_event() FROM PUBLIC, anon, authenticated;

-- ==================================================================================
-- 20261218000000_tax_payroll_attendance_requests.sql
-- ==================================================================================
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
