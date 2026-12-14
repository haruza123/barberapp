-- =====================================================
-- PRODUCTION: RPC Functions & Improved Anon Policies
-- Jalankan di Supabase SQL Editor SETELAH security_fix.sql
-- =====================================================

-- 1. DROP old overly-broad anon policies
DROP POLICY IF EXISTS "outlets_select_anon" ON public.outlets;
DROP POLICY IF EXISTS "products_services_select_anon" ON public.products_services;
DROP POLICY IF EXISTS "profiles_select_anon" ON public.profiles;
DROP POLICY IF EXISTS "bookings_select_anon" ON public.bookings;
DROP POLICY IF EXISTS "bookings_insert_anon" ON public.bookings;
DROP POLICY IF EXISTS "customers_select_anon" ON public.customers;
DROP POLICY IF EXISTS "customers_insert_anon" ON public.customers;
DROP POLICY IF EXISTS "customers_update_anon" ON public.customers;

-- 2. CREATE safe view for public barber listing (no salary exposed)
CREATE OR REPLACE VIEW public.barbers_public AS
SELECT id, name, outlet_id
FROM public.profiles
WHERE role = 'employee';

-- 3. IMPROVED anon policies (read-only, scoped)

-- Anon can read outlet info (for booking page)
CREATE POLICY "outlets_select_anon" ON public.outlets
  FOR SELECT TO anon USING (true);

-- Anon can read services (for booking page)
CREATE POLICY "products_services_select_anon" ON public.products_services
  FOR SELECT TO anon USING (type = 'service');

-- Anon can read FUTURE bookings only (for availability check)
CREATE POLICY "bookings_select_anon" ON public.bookings
  FOR SELECT TO anon USING (booking_date >= CURRENT_DATE);

-- NO direct anon INSERT on bookings/customers — use RPC instead

-- 4. submit_public_booking RPC (SECURITY DEFINER = runs as DB owner)
CREATE OR REPLACE FUNCTION public.submit_public_booking(
  p_outlet_id uuid,
  p_customer_name text,
  p_customer_phone text DEFAULT NULL,
  p_service_id uuid DEFAULT NULL,
  p_employee_id uuid DEFAULT NULL,
  p_booking_date date DEFAULT NULL,
  p_start_time time DEFAULT NULL,
  p_end_time time DEFAULT NULL
)
RETURNS uuid AS $$
DECLARE
  v_customer_id uuid;
  v_booking_id uuid;
BEGIN
  -- Validate outlet exists
  IF NOT EXISTS (SELECT 1 FROM public.outlets WHERE id = p_outlet_id) THEN
    RAISE EXCEPTION 'Outlet tidak ditemukan';
  END IF;

  -- Find or create customer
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

  -- Insert booking
  INSERT INTO public.bookings (
    outlet_id, customer_id, employee_id, booking_date,
    start_time, end_time, status, service_id
  ) VALUES (
    p_outlet_id, v_customer_id, p_employee_id, p_booking_date,
    p_start_time, p_end_time, 'pending', p_service_id
  ) RETURNING id INTO v_booking_id;

  RETURN v_booking_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Grant execute to anon so public booking page works without login
GRANT EXECUTE ON FUNCTION public.submit_public_booking TO anon;
GRANT EXECUTE ON FUNCTION public.submit_public_booking TO authenticated;

-- 5. UNIQUE constraint on owner_outlets to prevent duplicate links
ALTER TABLE public.owner_outlets
  ADD CONSTRAINT owner_outlets_owner_outlet_unique UNIQUE (owner_id, outlet_id);

-- 6. Add image_url column to products_services
ALTER TABLE public.products_services
  ADD COLUMN IF NOT EXISTS image_url text;

-- 7. Create storage bucket for product images (run in Supabase Dashboard > Storage if this fails)
-- INSERT INTO storage.buckets (id, name, public) VALUES ('product-images', 'product-images', true)
-- ON CONFLICT DO NOTHING;

-- 8. AUDIT LOG table
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid NOT NULL DEFAULT uuid_generate_v4(),
  outlet_id uuid NOT NULL,
  user_id uuid,
  user_name text,
  action text NOT NULL,
  target_type text NOT NULL,
  target_id text,
  details text,
  created_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now()),
  CONSTRAINT audit_logs_pkey PRIMARY KEY (id),
  CONSTRAINT audit_logs_outlet_id_fkey FOREIGN KEY (outlet_id) REFERENCES public.outlets(id)
);

ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "audit_logs_select" ON public.audit_logs
  FOR SELECT USING (outlet_id = public.get_user_outlet_id() AND public.get_user_role() = 'owner');

CREATE POLICY "audit_logs_insert" ON public.audit_logs
  FOR INSERT WITH CHECK (outlet_id = public.get_user_outlet_id());

-- 7. Auto-log transaction voids via trigger
CREATE OR REPLACE FUNCTION public.log_transaction_void()
RETURNS trigger AS $$
BEGIN
  IF OLD.status = 'success' AND NEW.status = 'cancelled' THEN
    INSERT INTO public.audit_logs (outlet_id, user_id, user_name, action, target_type, target_id, details)
    VALUES (
      NEW.outlet_id,
      NEW.voided_by,
      (SELECT name FROM public.profiles WHERE id = NEW.voided_by),
      'void_transaction',
      'transaction',
      NEW.id::text,
      'Void transaksi ' || to_char(NEW.total_amount, 'FM999,999,999') || '. Alasan: ' || coalesce(NEW.void_reason, '-')
    );
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS trg_log_void ON public.transactions;
CREATE TRIGGER trg_log_void
  AFTER UPDATE ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.log_transaction_void();

-- 8. Helper function to insert audit log from client
CREATE OR REPLACE FUNCTION public.insert_audit_log(
  p_action text,
  p_target_type text,
  p_target_id text DEFAULT NULL,
  p_details text DEFAULT NULL
)
RETURNS void AS $$
BEGIN
  INSERT INTO public.audit_logs (outlet_id, user_id, user_name, action, target_type, target_id, details)
  VALUES (
    public.get_user_outlet_id(),
    auth.uid(),
    (SELECT name FROM public.profiles WHERE id = auth.uid()),
    p_action,
    p_target_type,
    p_target_id,
    p_details
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;
