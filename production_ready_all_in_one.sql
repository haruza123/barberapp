-- ============================================================================
-- BARBEREASE POS - MASTER PRODUCTION READINESS SQL MIGRATION (ALL-IN-ONE)
-- ============================================================================
-- Jalankan SELURUH script ini di Supabase Dashboard -> SQL Editor -> New Query.
-- Script ini aman dijalankan berulang kali (Idempotent / IF NOT EXISTS).
-- ============================================================================

-- 1. KOLOM FITUR DP (DOWN PAYMENT) PADA TABEL OUTLETS & BOOKINGS
ALTER TABLE public.outlets
  ADD COLUMN IF NOT EXISTS requires_dp boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS dp_type text DEFAULT 'percentage' CHECK (dp_type IN ('percentage', 'fixed')),
  ADD COLUMN IF NOT EXISTS dp_amount numeric DEFAULT 50;

ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS dp_amount numeric DEFAULT 0,
  ADD COLUMN IF NOT EXISTS dp_paid boolean DEFAULT false;

-- 2. TABEL BAHAN HABIS PAKAI (INTERNAL SUPPLIES & LOGS)
CREATE TABLE IF NOT EXISTS public.internal_supplies (
  id uuid DEFAULT uuid_generate_v4() PRIMARY KEY,
  outlet_id uuid REFERENCES public.outlets(id) ON DELETE CASCADE NOT NULL,
  name text NOT NULL,
  unit text NOT NULL DEFAULT 'pcs',
  stock integer NOT NULL DEFAULT 0,
  min_stock integer NOT NULL DEFAULT 5,
  created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE TABLE IF NOT EXISTS public.internal_supply_logs (
  id uuid DEFAULT uuid_generate_v4() PRIMARY KEY,
  supply_id uuid REFERENCES public.internal_supplies(id) ON DELETE CASCADE NOT NULL,
  outlet_id uuid REFERENCES public.outlets(id) ON DELETE CASCADE NOT NULL,
  user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  type text NOT NULL CHECK (type IN ('in', 'out')),
  quantity integer NOT NULL CHECK (quantity > 0),
  notes text,
  created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_internal_supplies_outlet ON public.internal_supplies(outlet_id);
CREATE INDEX IF NOT EXISTS idx_internal_supply_logs_outlet ON public.internal_supply_logs(outlet_id, created_at DESC);

ALTER TABLE public.internal_supplies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.internal_supply_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "internal_supplies_select" ON public.internal_supplies;
CREATE POLICY "internal_supplies_select" ON public.internal_supplies
  FOR SELECT TO authenticated
  USING (outlet_id = public.get_user_outlet_id());

DROP POLICY IF EXISTS "internal_supplies_insert" ON public.internal_supplies;
CREATE POLICY "internal_supplies_insert" ON public.internal_supplies
  FOR INSERT TO authenticated
  WITH CHECK (outlet_id = public.get_user_outlet_id() AND public.get_user_role() IN ('owner', 'cashier'));

DROP POLICY IF EXISTS "internal_supplies_update" ON public.internal_supplies;
CREATE POLICY "internal_supplies_update" ON public.internal_supplies
  FOR UPDATE TO authenticated
  USING (outlet_id = public.get_user_outlet_id());

DROP POLICY IF EXISTS "internal_supplies_delete" ON public.internal_supplies;
CREATE POLICY "internal_supplies_delete" ON public.internal_supplies
  FOR DELETE TO authenticated
  USING (outlet_id = public.get_user_outlet_id() AND public.get_user_role() = 'owner');

DROP POLICY IF EXISTS "internal_supply_logs_select" ON public.internal_supply_logs;
CREATE POLICY "internal_supply_logs_select" ON public.internal_supply_logs
  FOR SELECT TO authenticated
  USING (outlet_id = public.get_user_outlet_id());

DROP POLICY IF EXISTS "internal_supply_logs_insert" ON public.internal_supply_logs;
CREATE POLICY "internal_supply_logs_insert" ON public.internal_supply_logs
  FOR INSERT TO authenticated
  WITH CHECK (outlet_id = public.get_user_outlet_id());

-- Trigger Atomic untuk Update Stok Bahan Habis Pakai saat Log Ditambahkan
CREATE OR REPLACE FUNCTION public.handle_supply_log_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.type = 'in' THEN
    UPDATE public.internal_supplies
    SET stock = stock + NEW.quantity
    WHERE id = NEW.supply_id;
  ELSIF NEW.type = 'out' THEN
    UPDATE public.internal_supplies
    SET stock = GREATEST(0, stock - NEW.quantity)
    WHERE id = NEW.supply_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_supply_log_insert ON public.internal_supply_logs;
CREATE TRIGGER trg_supply_log_insert
  AFTER INSERT ON public.internal_supply_logs
  FOR EACH ROW EXECUTE PROCEDURE public.handle_supply_log_insert();

-- 3. PERBAIKAN TRIGGER REGISTRASI & TAMBAH KARYAWAN/KASIR (handle_new_user)
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role text;
  v_outlet_id uuid;
  v_basic_salary numeric;
  v_commission numeric;
BEGIN
  v_role := coalesce(new.raw_user_meta_data->>'role', 'owner');
  IF v_role NOT IN ('owner', 'cashier', 'employee') THEN
    v_role := 'employee';
  END IF;

  BEGIN
    v_outlet_id := (new.raw_user_meta_data->>'outlet_id')::uuid;
  EXCEPTION WHEN OTHERS THEN
    v_outlet_id := NULL;
  END;

  BEGIN
    v_basic_salary := coalesce((new.raw_user_meta_data->>'basic_salary')::numeric, 0);
  EXCEPTION WHEN OTHERS THEN
    v_basic_salary := 0;
  END;

  BEGIN
    v_commission := coalesce((new.raw_user_meta_data->>'commission_percentage')::numeric, 0);
  EXCEPTION WHEN OTHERS THEN
    v_commission := 0;
  END;

  INSERT INTO public.profiles (
    id, email, name, role, outlet_id, phone, basic_salary, commission_percentage
  )
  VALUES (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'name', split_part(new.email, '@', 1)),
    v_role,
    v_outlet_id,
    new.raw_user_meta_data->>'phone',
    v_basic_salary,
    v_commission
  )
  ON CONFLICT (id) DO UPDATE SET
    name = EXCLUDED.name,
    role = EXCLUDED.role,
    outlet_id = COALESCE(EXCLUDED.outlet_id, public.profiles.outlet_id),
    phone = COALESCE(EXCLUDED.phone, public.profiles.phone),
    basic_salary = EXCLUDED.basic_salary,
    commission_percentage = EXCLUDED.commission_percentage;

  RETURN new;
END;
$$;

-- 4. PERBAIKAN RLS PROFILES AGAR OWNER BISA MENAMBAH & MENGEDIT KARYAWAN/KASIR TANPA ERROR
DROP POLICY IF EXISTS "profiles_insert" ON public.profiles;
CREATE POLICY "profiles_insert" ON public.profiles
  FOR INSERT TO authenticated
  WITH CHECK (
    id = auth.uid()
    OR public.get_user_role() = 'owner'
  );

DROP POLICY IF EXISTS "profiles_update" ON public.profiles;
CREATE POLICY "profiles_update" ON public.profiles
  FOR UPDATE TO authenticated
  USING (
    id = auth.uid()
    OR (
      public.get_user_role() = 'owner'
      AND (outlet_id = public.get_user_outlet_id() OR outlet_id IS NULL)
    )
  );

-- 5. PERBAIKAN FUNGSI ANTREAN ATOMIC (MENGHILANGKAN ERROR 'FOR UPDATE is not allowed with aggregate functions')
CREATE OR REPLACE FUNCTION public.next_queue_number(p_outlet_id uuid, p_date date)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  next_num integer;
BEGIN
  -- Gunakan transactional advisory lock per outlet + tanggal agar aman dari race condition
  PERFORM pg_advisory_xact_lock(hashtext(p_outlet_id::text || p_date::text));

  SELECT coalesce(max(queue_number), 0) + 1
  INTO next_num
  FROM public.queues
  WHERE outlet_id = p_outlet_id AND date = p_date;

  RETURN next_num;
END;
$$;

-- 6. TAMBAHAN POLICY VOID TRANSAKSI & MULTI-CABANG
DROP POLICY IF EXISTS "transaction_items_update" ON public.transaction_items;
CREATE POLICY "transaction_items_update" ON public.transaction_items
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.transactions
      WHERE public.transactions.id = transaction_id
      AND public.transactions.outlet_id = public.get_user_outlet_id()
    )
    AND public.get_user_role() = 'owner'
  );

DROP POLICY IF EXISTS "outlets_insert" ON public.outlets;
CREATE POLICY "outlets_insert" ON public.outlets
  FOR INSERT TO authenticated
  WITH CHECK (true);

-- 7. KOLOM TAMBAHAN (PIN KASIR & JAM TUTUP OUTLET)
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS pin_code text;
ALTER TABLE public.outlets ADD COLUMN IF NOT EXISTS shift_end_time time without time zone DEFAULT '21:00:00'::time without time zone;

-- 8. TABEL CUSTOMER REVIEWS (RATING LAYAR PELANGGAN / CFD) & MULTI-OUTLET OWNER
CREATE TABLE IF NOT EXISTS public.customer_reviews (
  id uuid DEFAULT uuid_generate_v4() PRIMARY KEY,
  outlet_id uuid REFERENCES public.outlets(id) ON DELETE CASCADE NOT NULL,
  transaction_id uuid REFERENCES public.transactions(id) ON DELETE SET NULL,
  rating integer NOT NULL CHECK (rating >= 1 AND rating <= 5),
  notes text,
  created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE TABLE IF NOT EXISTS public.owner_outlets (
  id uuid DEFAULT uuid_generate_v4() PRIMARY KEY,
  owner_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
  outlet_id uuid REFERENCES public.outlets(id) ON DELETE CASCADE NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  UNIQUE(owner_id, outlet_id)
);

ALTER TABLE public.customer_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.owner_outlets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "customer_reviews_insert" ON public.customer_reviews;
CREATE POLICY "customer_reviews_insert" ON public.customer_reviews
  FOR INSERT TO anon, authenticated
  WITH CHECK (true);

DROP POLICY IF EXISTS "customer_reviews_select" ON public.customer_reviews;
CREATE POLICY "customer_reviews_select" ON public.customer_reviews
  FOR SELECT TO authenticated
  USING (outlet_id = public.get_user_outlet_id());

-- 9. FUNGSI RPC PUBLIC BOOKING (10 PARAMETER DENGAN DUKUNGAN DP)
CREATE OR REPLACE FUNCTION public.submit_public_booking(
  p_outlet_id uuid,
  p_customer_name text,
  p_customer_phone text DEFAULT NULL,
  p_service_id uuid DEFAULT NULL,
  p_employee_id uuid DEFAULT NULL,
  p_booking_date date DEFAULT NULL,
  p_start_time time without time zone DEFAULT NULL,
  p_end_time time without time zone DEFAULT NULL,
  p_dp_amount numeric DEFAULT 0,
  p_dp_paid boolean DEFAULT false
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_customer_id uuid;
  v_booking_id uuid;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.outlets WHERE id = p_outlet_id) THEN
    RAISE EXCEPTION 'Outlet tidak ditemukan';
  END IF;

  SELECT id INTO v_customer_id
  FROM public.customers
  WHERE outlet_id = p_outlet_id AND lower(name) = lower(p_customer_name)
  LIMIT 1;

  IF v_customer_id IS NULL THEN
    INSERT INTO public.customers (outlet_id, name, phone)
    VALUES (p_outlet_id, p_customer_name, p_customer_phone)
    RETURNING id INTO v_customer_id;
  ELSE
    IF p_customer_phone IS NOT NULL THEN
      UPDATE public.customers SET phone = p_customer_phone WHERE id = v_customer_id;
    END IF;
  END IF;

  INSERT INTO public.bookings (
    outlet_id, customer_id, employee_id, booking_date,
    start_time, end_time, status, service_id, dp_amount, dp_paid
  ) VALUES (
    p_outlet_id, v_customer_id, p_employee_id, p_booking_date,
    p_start_time, p_end_time, 'pending', p_service_id, COALESCE(p_dp_amount, 0), COALESCE(p_dp_paid, false)
  ) RETURNING id INTO v_booking_id;

  RETURN v_booking_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.submit_public_booking(uuid, text, text, uuid, uuid, date, time without time zone, time without time zone, numeric, boolean) TO anon, authenticated;

