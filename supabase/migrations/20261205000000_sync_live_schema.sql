-- Menyamakan database live dengan kode aplikasi (5 Des 2026).
-- Sumber: migration_catalog_gender_variants_v2.sql (bagian 1-7), migration_bhc_enhancements.sql
-- (hanya member_code), migration_critical_fixes.sql (hanya delete_own_account).
-- Hanya menambah kolom/tabel/policy; tidak ada data yang dihapus atau diubah.
-- Aman dijalankan ulang.

BEGIN;

-- 1. Kategori: segmen gender, ikon, urutan, aktif
ALTER TABLE public.categories
  ADD COLUMN IF NOT EXISTS target_gender text NOT NULL DEFAULT 'unisex'
    CHECK (target_gender IN ('male', 'female', 'kids', 'unisex')),
  ADD COLUMN IF NOT EXISTS icon_name text DEFAULT 'content-cut',
  ADD COLUMN IF NOT EXISTS sort_order integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;

CREATE INDEX IF NOT EXISTS idx_categories_outlet_gender
  ON public.categories(outlet_id, type, target_gender, sort_order);

-- Halaman booking publik perlu membaca kategori aktif
DROP POLICY IF EXISTS "categories_select_anon" ON public.categories;
CREATE POLICY "categories_select_anon" ON public.categories
  FOR SELECT TO anon USING (is_active = true);

-- 2. Layanan/produk: gender, deskripsi, varian, add-on, harga coret, SKU, merek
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

-- 3. Profil kapster: foto, level, spesialis gender, keahlian, hari libur, bio, rating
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

-- View publik kapster (tanpa email, telepon, gaji, PIN)
DROP VIEW IF EXISTS public.barbers_public;
CREATE VIEW public.barbers_public AS
SELECT id, name, outlet_id, avatar_url, tier, serves_gender, specialties, off_days, bio, rating_avg, rating_count
FROM public.profiles
WHERE role = 'employee';

GRANT SELECT ON public.barbers_public TO anon, authenticated;

-- 4. Pelanggan: gender, tanggal lahir, poin, tier, foto, kode member
ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS gender text DEFAULT 'male'
    CHECK (gender IN ('male', 'female', 'kids', 'unisex')),
  ADD COLUMN IF NOT EXISTS birth_date date DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS loyalty_points integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS tier text NOT NULL DEFAULT 'Bronze',
  ADD COLUMN IF NOT EXISTS haircut_photos jsonb DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS member_code text;

CREATE INDEX IF NOT EXISTS idx_customers_member_code ON public.customers(outlet_id, member_code);

-- 5. Booking multi-layanan (dipakai submit_public_booking_v2 yang sudah ada di live)
ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS booking_items jsonb DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS customer_notes text DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS total_price numeric DEFAULT 0,
  ADD COLUMN IF NOT EXISTS total_duration integer DEFAULT 30,
  ADD COLUMN IF NOT EXISTS promo_code text DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS discount_amount numeric DEFAULT 0,
  ADD COLUMN IF NOT EXISTS rating integer DEFAULT NULL CHECK (rating IS NULL OR (rating >= 1 AND rating <= 5)),
  ADD COLUMN IF NOT EXISTS review_text text DEFAULT NULL;

-- 6. Transaksi: tip, promo, poin; item: varian, add-on, catatan
ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS tip_amount numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS promo_code text DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS points_redeemed integer NOT NULL DEFAULT 0;

ALTER TABLE public.transaction_items
  ADD COLUMN IF NOT EXISTS variant_name text DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS addons_selected jsonb DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS item_notes text DEFAULT NULL;

-- 7. Voucher promo
CREATE TABLE IF NOT EXISTS public.promos (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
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

-- BEDA DARI BERKAS ASLI: berkas asli mengizinkan anon membaca semua kode promo aktif di semua
-- outlet, dan semua staf (bukan hanya owner) mengubah promo. Di sini: staf membaca promo
-- outletnya sendiri, hanya owner yang mengubah.
DROP POLICY IF EXISTS "promos_select_all" ON public.promos;
DROP POLICY IF EXISTS "promos_select_staff" ON public.promos;
CREATE POLICY "promos_select_staff" ON public.promos
  FOR SELECT TO authenticated
  USING (
    outlet_id = public.get_user_outlet_id()
    OR EXISTS (
      SELECT 1 FROM public.owner_outlets
      WHERE owner_outlets.owner_id = auth.uid() AND owner_outlets.outlet_id = promos.outlet_id
    )
  );

DROP POLICY IF EXISTS "promos_manage_owner" ON public.promos;
CREATE POLICY "promos_manage_owner" ON public.promos
  FOR ALL TO authenticated
  USING (
    public.get_user_role() = 'owner'
    AND (
      outlet_id = public.get_user_outlet_id()
      OR EXISTS (
        SELECT 1 FROM public.owner_outlets
        WHERE owner_outlets.owner_id = auth.uid() AND owner_outlets.outlet_id = promos.outlet_id
      )
    )
  )
  WITH CHECK (
    public.get_user_role() = 'owner'
    AND (
      outlet_id = public.get_user_outlet_id()
      OR EXISTS (
        SELECT 1 FROM public.owner_outlets
        WHERE owner_outlets.owner_id = auth.uid() AND owner_outlets.outlet_id = promos.outlet_id
      )
    )
  );

-- 8. Hapus akun sendiri (dipanggil dari Pengaturan).
-- BEDA DARI BERKAS ASLI: search_path dikunci dan akses anon dicabut.
CREATE OR REPLACE FUNCTION public.delete_own_account()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Tidak ada sesi login' USING ERRCODE = '42501';
  END IF;
  DELETE FROM public.profiles WHERE id = auth.uid();
  DELETE FROM auth.users WHERE id = auth.uid();
END;
$$;

REVOKE ALL ON FUNCTION public.delete_own_account() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_own_account() TO authenticated;

COMMIT;
