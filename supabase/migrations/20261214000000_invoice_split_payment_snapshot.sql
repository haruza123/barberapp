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

BEGIN;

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

COMMIT;
