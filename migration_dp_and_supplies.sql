-- ==============================================================================
-- MIGRATION: FITUR DP BOOKING, MULTI-CABANG, & BAHAN HABIS PAKAI (SUPPLIES)
-- Jalankan di SQL Editor Supabase Anda
-- ==============================================================================

-- 1. Tambah Kolom DP (Down Payment / Uang Muka) pada Outlets
ALTER TABLE public.outlets
  ADD COLUMN IF NOT EXISTS requires_dp boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS dp_type text DEFAULT 'fixed',
  ADD COLUMN IF NOT EXISTS dp_amount numeric DEFAULT 0;

-- 2. Tambah Kolom DP pada Bookings
ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS dp_amount numeric DEFAULT 0,
  ADD COLUMN IF NOT EXISTS dp_paid boolean DEFAULT false;

-- 3. Update / Perbarui RPC submit_public_booking untuk mendukung DP
CREATE OR REPLACE FUNCTION public.submit_public_booking(
  p_outlet_id uuid,
  p_customer_name text,
  p_customer_phone text DEFAULT NULL,
  p_service_id uuid DEFAULT NULL,
  p_employee_id uuid DEFAULT NULL,
  p_booking_date date DEFAULT NULL,
  p_start_time time DEFAULT NULL,
  p_end_time time DEFAULT NULL,
  p_dp_amount numeric DEFAULT 0,
  p_dp_paid boolean DEFAULT false
)
RETURNS uuid AS $$
DECLARE
  v_customer_id uuid;
  v_booking_id uuid;
BEGIN
  -- Pastikan outlet valid
  IF NOT EXISTS (SELECT 1 FROM public.outlets WHERE id = p_outlet_id) THEN
    RAISE EXCEPTION 'Outlet tidak ditemukan';
  END IF;

  -- Cari atau daftarkan pelanggan baru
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

  -- Simpan data booking beserta informasi DP
  INSERT INTO public.bookings (
    outlet_id, customer_id, employee_id, booking_date,
    start_time, end_time, status, service_id, dp_amount, dp_paid
  ) VALUES (
    p_outlet_id, v_customer_id, p_employee_id, p_booking_date,
    p_start_time, p_end_time, 'pending', p_service_id, COALESCE(p_dp_amount, 0), COALESCE(p_dp_paid, false)
  ) RETURNING id INTO v_booking_id;

  RETURN v_booking_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

GRANT EXECUTE ON FUNCTION public.submit_public_booking TO anon;
GRANT EXECUTE ON FUNCTION public.submit_public_booking TO authenticated;


-- 4. Tabel Bahan Habis Pakai (Internal Supplies / Consumables)
CREATE TABLE IF NOT EXISTS public.internal_supplies (
  id uuid NOT NULL DEFAULT uuid_generate_v4() PRIMARY KEY,
  outlet_id uuid NOT NULL REFERENCES public.outlets(id) ON DELETE CASCADE,
  name text NOT NULL,
  unit text NOT NULL DEFAULT 'pcs',
  stock integer NOT NULL DEFAULT 0,
  min_stock integer NOT NULL DEFAULT 5,
  created_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now())
);

-- 5. Tabel Log Pemakaian / Masuk Bahan Habis Pakai
CREATE TABLE IF NOT EXISTS public.internal_supply_logs (
  id uuid NOT NULL DEFAULT uuid_generate_v4() PRIMARY KEY,
  supply_id uuid NOT NULL REFERENCES public.internal_supplies(id) ON DELETE CASCADE,
  outlet_id uuid NOT NULL REFERENCES public.outlets(id) ON DELETE CASCADE,
  user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  type text NOT NULL CHECK (type IN ('in', 'out')),
  quantity integer NOT NULL,
  notes text,
  created_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now())
);

-- 6. Trigger Otomatis Update Stok saat Ada Log Masuk/Keluar
CREATE OR REPLACE FUNCTION public.handle_internal_supply_log()
RETURNS TRIGGER AS $$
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
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS trg_internal_supply_log ON public.internal_supply_logs;
CREATE TRIGGER trg_internal_supply_log
AFTER INSERT ON public.internal_supply_logs
FOR EACH ROW EXECUTE FUNCTION public.handle_internal_supply_log();

-- 7. Aktifkan Row Level Security (RLS)
ALTER TABLE public.internal_supplies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.internal_supply_logs ENABLE ROW LEVEL SECURITY;

-- 8. Policy RLS untuk internal_supplies
DROP POLICY IF EXISTS "supplies_select" ON public.internal_supplies;
CREATE POLICY "supplies_select" ON public.internal_supplies
  FOR SELECT USING (
    outlet_id = public.get_user_outlet_id()
    OR EXISTS (
      SELECT 1 FROM public.owner_outlets
      WHERE owner_outlets.owner_id = auth.uid()
        AND owner_outlets.outlet_id = internal_supplies.outlet_id
    )
  );

DROP POLICY IF EXISTS "supplies_all_owner" ON public.internal_supplies;
CREATE POLICY "supplies_all_owner" ON public.internal_supplies
  FOR ALL USING (
    (outlet_id = public.get_user_outlet_id() AND public.get_user_role() = 'owner')
    OR EXISTS (
      SELECT 1 FROM public.owner_outlets
      WHERE owner_outlets.owner_id = auth.uid()
        AND owner_outlets.outlet_id = internal_supplies.outlet_id
    )
  );

-- Karyawan & kasir dapat update pemakaian
DROP POLICY IF EXISTS "supplies_update_staff" ON public.internal_supplies;
CREATE POLICY "supplies_update_staff" ON public.internal_supplies
  FOR UPDATE USING (outlet_id = public.get_user_outlet_id());

-- 9. Policy RLS untuk internal_supply_logs
DROP POLICY IF EXISTS "supply_logs_select" ON public.internal_supply_logs;
CREATE POLICY "supply_logs_select" ON public.internal_supply_logs
  FOR SELECT USING (
    outlet_id = public.get_user_outlet_id()
    OR EXISTS (
      SELECT 1 FROM public.owner_outlets
      WHERE owner_outlets.owner_id = auth.uid()
        AND owner_outlets.outlet_id = internal_supply_logs.outlet_id
    )
  );

DROP POLICY IF EXISTS "supply_logs_insert" ON public.internal_supply_logs;
CREATE POLICY "supply_logs_insert" ON public.internal_supply_logs
  FOR INSERT WITH CHECK (
    outlet_id = public.get_user_outlet_id()
    OR EXISTS (
      SELECT 1 FROM public.owner_outlets
      WHERE owner_outlets.owner_id = auth.uid()
        AND owner_outlets.outlet_id = internal_supply_logs.outlet_id
    )
  );
