-- ==============================================================================
-- MIGRATION V2: HIERARKI KATALOG (GENDER -> KATEGORI -> LAYANAN -> VARIAN/ADDON),
-- PROFIL KAPSTER LENGKAP, MULTI-SERVICE BOOKING, DAN VOUCHER PROMO
-- ==============================================================================
-- Jalankan script ini di Supabase Dashboard -> SQL Editor -> New Query.
-- Aman dijalankan berulang kali (Idempotent / IF NOT EXISTS).
-- ==============================================================================

-- 1. ENHANCE TABEL CATEGORIES (Segmen Gender: Pria / Wanita / Anak / Unisex)
ALTER TABLE public.categories
  ADD COLUMN IF NOT EXISTS target_gender text NOT NULL DEFAULT 'unisex'
    CHECK (target_gender IN ('male', 'female', 'kids', 'unisex')),
  ADD COLUMN IF NOT EXISTS icon_name text DEFAULT 'content-cut',
  ADD COLUMN IF NOT EXISTS sort_order integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;

CREATE INDEX IF NOT EXISTS idx_categories_outlet_gender
  ON public.categories(outlet_id, type, target_gender, sort_order);

-- Buka akses baca kategori untuk halaman Customer Booking publik (anon)
DROP POLICY IF EXISTS "categories_select_anon" ON public.categories;
CREATE POLICY "categories_select_anon" ON public.categories
  FOR SELECT TO anon USING (is_active = true);


-- 2. ENHANCE TABEL PRODUCTS_SERVICES (Gender, Deskripsi, Fasilitas, Varian, Add-ons, Harga Coret)
ALTER TABLE public.products_services
  ADD COLUMN IF NOT EXISTS target_gender text NOT NULL DEFAULT 'unisex'
    CHECK (target_gender IN ('male', 'female', 'kids', 'unisex')),
  ADD COLUMN IF NOT EXISTS description text,
  ADD COLUMN IF NOT EXISTS service_includes jsonb DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS original_price numeric DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS variants jsonb DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS addons jsonb DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS badge_text text DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS sku text DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS brand text DEFAULT NULL;

CREATE INDEX IF NOT EXISTS idx_products_services_hierarchy
  ON public.products_services(outlet_id, type, target_gender, category_id);


-- 3. ENHANCE TABEL PROFILES (Detail Kapster/Stylist: Gender Spesialis, Level, Keahlian, Hari Libur)
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS avatar_url text DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS tier text DEFAULT 'Senior Barber',
  ADD COLUMN IF NOT EXISTS serves_gender text NOT NULL DEFAULT 'all'
    CHECK (serves_gender IN ('male', 'female', 'all')),
  ADD COLUMN IF NOT EXISTS specialties jsonb DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS off_days jsonb DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS bio text DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS rating_avg numeric DEFAULT 5.0,
  ADD COLUMN IF NOT EXISTS rating_count integer DEFAULT 0;

-- Perbarui View barbers_public agar halaman Booking Pelanggan dapat melihat keahlian & jadwal kapster
DROP VIEW IF EXISTS public.barbers_public;
CREATE VIEW public.barbers_public AS
SELECT
  id,
  name,
  outlet_id,
  avatar_url,
  tier,
  serves_gender,
  specialties,
  off_days,
  bio,
  rating_avg,
  rating_count
FROM public.profiles
WHERE role = 'employee';

GRANT SELECT ON public.barbers_public TO anon, authenticated;


-- 4. ENHANCE TABEL CUSTOMERS (Gender, Loyalty Points, Tier, Foto Riwayat Cukur)
ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS gender text DEFAULT 'male'
    CHECK (gender IN ('male', 'female', 'kids', 'unisex')),
  ADD COLUMN IF NOT EXISTS birth_date date DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS loyalty_points integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS tier text NOT NULL DEFAULT 'Bronze',
  ADD COLUMN IF NOT EXISTS haircut_photos jsonb DEFAULT '[]'::jsonb;


-- 5. ENHANCE TABEL BOOKINGS (Multi-Service Items, Varian, Catatan, Promo, Rating)
ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS booking_items jsonb DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS customer_notes text DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS total_price numeric DEFAULT 0,
  ADD COLUMN IF NOT EXISTS total_duration integer DEFAULT 30,
  ADD COLUMN IF NOT EXISTS promo_code text DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS discount_amount numeric DEFAULT 0,
  ADD COLUMN IF NOT EXISTS rating integer DEFAULT NULL CHECK (rating IS NULL OR (rating >= 1 AND rating <= 5)),
  ADD COLUMN IF NOT EXISTS review_text text DEFAULT NULL;


-- 6. ENHANCE TABEL TRANSACTIONS & TRANSACTION_ITEMS (Varian, Addon, Tip Kapster, Poin, Promo)
ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS tip_amount numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS promo_code text DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS points_redeemed integer NOT NULL DEFAULT 0;

ALTER TABLE public.transaction_items
  ADD COLUMN IF NOT EXISTS variant_name text DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS addons_selected jsonb DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS item_notes text DEFAULT NULL;


-- 7. TABEL BARU: PROMOS / VOUCHER DISKON
CREATE TABLE IF NOT EXISTS public.promos (
  id uuid NOT NULL DEFAULT uuid_generate_v4() PRIMARY KEY,
  outlet_id uuid NOT NULL REFERENCES public.outlets(id) ON DELETE CASCADE,
  code text NOT NULL,
  title text NOT NULL,
  description text,
  discount_type text NOT NULL DEFAULT 'percent' CHECK (discount_type IN ('percent', 'nominal')),
  discount_value numeric NOT NULL DEFAULT 0,
  min_order numeric NOT NULL DEFAULT 0,
  max_discount numeric DEFAULT NULL,
  target_gender text NOT NULL DEFAULT 'unisex' CHECK (target_gender IN ('male', 'female', 'kids', 'unisex')),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now()),
  CONSTRAINT uq_outlet_promo_code UNIQUE (outlet_id, code)
);

ALTER TABLE public.promos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "promos_select_all" ON public.promos;
CREATE POLICY "promos_select_all" ON public.promos
  FOR SELECT TO anon, authenticated USING (is_active = true);

DROP POLICY IF EXISTS "promos_manage_owner" ON public.promos;
CREATE POLICY "promos_manage_owner" ON public.promos
  FOR ALL TO authenticated
  USING (outlet_id = public.get_user_outlet_id())
  WITH CHECK (outlet_id = public.get_user_outlet_id());


-- 8. UPDATE RPC submit_public_booking AGAR MENDUKUNG MULTI-LAYANAN, VARIAN & CATATAN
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
  p_dp_paid boolean DEFAULT false,
  p_booking_items jsonb DEFAULT '[]'::jsonb,
  p_customer_notes text DEFAULT NULL,
  p_total_price numeric DEFAULT 0,
  p_total_duration integer DEFAULT 30,
  p_promo_code text DEFAULT NULL,
  p_discount_amount numeric DEFAULT 0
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
    start_time, end_time, status, service_id, dp_amount, dp_paid,
    booking_items, customer_notes, total_price, total_duration, promo_code, discount_amount
  ) VALUES (
    p_outlet_id, v_customer_id, p_employee_id, p_booking_date,
    p_start_time, p_end_time, 'pending', p_service_id, COALESCE(p_dp_amount, 0), COALESCE(p_dp_paid, false),
    COALESCE(p_booking_items, '[]'::jsonb), p_customer_notes, COALESCE(p_total_price, 0), COALESCE(p_total_duration, 30),
    p_promo_code, COALESCE(p_discount_amount, 0)
  ) RETURNING id INTO v_booking_id;

  RETURN v_booking_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.submit_public_booking(
  uuid, text, text, uuid, uuid, date, time without time zone, time without time zone,
  numeric, boolean, jsonb, text, numeric, integer, text, numeric
) TO anon, authenticated;
