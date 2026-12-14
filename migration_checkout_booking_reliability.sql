BEGIN;

-- Persist the checkout request key across retries.
ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS checkout_request_id text;
CREATE UNIQUE INDEX IF NOT EXISTS transactions_checkout_request_idx
  ON public.transactions (outlet_id, cashier_id, checkout_request_id);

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
  IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM p_cashier_id OR NOT EXISTS (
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

-- Some installations ran both historical migrations for this trigger.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = to_regclass('public.internal_supply_logs') AND tgname = 'trg_supply_log_insert'
  ) THEN
    DROP TRIGGER IF EXISTS trg_internal_supply_log ON public.internal_supply_logs;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_public_booking_v2(
  p_outlet_id uuid, p_customer_name text, p_customer_phone text,
  p_employee_id uuid, p_booking_date date, p_start_time time, p_end_time time,
  p_booking_items jsonb, p_customer_notes text, p_total_price numeric,
  p_total_duration integer, p_promo_code text, p_discount_amount numeric
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  outlet public.outlets%ROWTYPE;
  customer_id_found uuid;
  booking_id_created uuid;
  deposit numeric := 0;
BEGIN
  SELECT * INTO outlet FROM public.outlets WHERE id = p_outlet_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Outlet tidak ditemukan'; END IF;

  IF COALESCE(trim(p_customer_name), '') = ''
     OR length(COALESCE(regexp_replace(p_customer_phone, '[^0-9]', '', 'g'), '')) < 9
     OR p_booking_date IS NULL OR p_start_time IS NULL OR p_end_time <= p_start_time OR p_end_time IS NULL
     OR p_total_price IS NULL OR p_total_price < 0 OR p_total_duration IS NULL OR p_total_duration <= 0
     OR jsonb_typeof(p_booking_items) IS DISTINCT FROM 'array' OR jsonb_array_length(p_booking_items) = 0 THEN
    RAISE EXCEPTION 'Data booking belum lengkap atau tidak valid';
  END IF;

  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_booking_items) AS item
    WHERE NOT EXISTS (
      SELECT 1 FROM public.products_services AS service
      WHERE service.id = (item->>'service_id')::uuid
        AND service.outlet_id = p_outlet_id AND service.type = 'service'
    )
  ) THEN
    RAISE EXCEPTION 'Layanan tidak tersedia di outlet ini';
  END IF;

  IF p_employee_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = p_employee_id AND outlet_id = p_outlet_id AND role = 'employee'
  ) THEN
    RAISE EXCEPTION 'Kapster tidak tersedia di outlet ini';
  END IF;

  -- Serialize public reservations for an outlet/date before checking overlapping times.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_outlet_id::text || ':' || p_booking_date::text, 0));
  IF EXISTS (
    SELECT 1 FROM public.bookings
    WHERE outlet_id = p_outlet_id AND booking_date = p_booking_date AND status IN ('pending', 'confirmed')
      AND (p_employee_id IS NULL OR employee_id IS NULL OR employee_id = p_employee_id)
      AND p_start_time < end_time AND p_end_time > start_time
  ) THEN
    RAISE EXCEPTION 'Jadwal sudah terisi. Silakan pilih waktu lain.';
  END IF;

  SELECT id INTO customer_id_found FROM public.customers
  WHERE outlet_id = p_outlet_id AND lower(name) = lower(trim(p_customer_name))
    AND regexp_replace(phone, '[^0-9]', '', 'g') = regexp_replace(p_customer_phone, '[^0-9]', '', 'g')
  ORDER BY created_at LIMIT 1;
  IF customer_id_found IS NULL THEN
    INSERT INTO public.customers (outlet_id, name, phone)
    VALUES (p_outlet_id, trim(p_customer_name), trim(p_customer_phone))
    RETURNING id INTO customer_id_found;
  END IF;

  IF outlet.requires_dp THEN
    deposit := CASE WHEN outlet.dp_type = 'percentage'
      THEN round(p_total_price * COALESCE(outlet.dp_amount, 0) / 100)
      ELSE COALESCE(outlet.dp_amount, 0) END;
  END IF;

  INSERT INTO public.bookings (
    outlet_id, customer_id, employee_id, booking_date, start_time, end_time, status,
    service_id, dp_amount, dp_paid, booking_items, customer_notes, total_price, total_duration,
    promo_code, discount_amount
  ) VALUES (
    p_outlet_id, customer_id_found, p_employee_id, p_booking_date, p_start_time, p_end_time, 'pending',
    (p_booking_items->0->>'service_id')::uuid, greatest(0, least(deposit, p_total_price)), false,
    p_booking_items, p_customer_notes, p_total_price, p_total_duration, p_promo_code, COALESCE(p_discount_amount, 0)
  ) RETURNING id INTO booking_id_created;
  RETURN booking_id_created;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_public_booking_v2(uuid, text, text, uuid, date, time, time, jsonb, text, numeric, integer, text, numeric)
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_public_booking_v2(uuid, text, text, uuid, date, time, time, jsonb, text, numeric, integer, text, numeric)
  TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.confirm_booking_deposit(p_booking_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.bookings AS booking SET dp_paid = true
  WHERE booking.id = p_booking_id AND booking.dp_amount > 0 AND booking.status IN ('pending', 'confirmed')
    AND EXISTS (
      SELECT 1 FROM public.profiles AS staff
      WHERE staff.id = auth.uid()
        AND (
          (staff.role IN ('owner', 'cashier') AND staff.outlet_id = booking.outlet_id)
          OR (staff.role = 'owner' AND EXISTS (
            SELECT 1 FROM public.owner_outlets AS membership
            WHERE membership.owner_id = staff.id AND membership.outlet_id = booking.outlet_id
          ))
        )
    );
  IF NOT FOUND THEN RAISE EXCEPTION 'DP booking tidak dapat dikonfirmasi'; END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.confirm_booking_deposit(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_booking_deposit(uuid) TO authenticated;

COMMIT;
