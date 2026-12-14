-- ==============================================================================
-- MIGRATION: BHC ENHANCEMENTS (OFFLINE QUEUE, BOM RECIPES, CUSTOMER FORMULA, SUPPLIER PO)
-- Jalankan di SQL Editor Supabase Anda
-- ==============================================================================

-- 1. Tambah Kolom Catatan Gaya Rambut & Kode Member pada Tabel Pelanggan (Customers)
ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS haircut_notes TEXT,
  ADD COLUMN IF NOT EXISTS member_code TEXT;

-- Index untuk pencarian cepat nomor member / barcode / kartu NFC
CREATE INDEX IF NOT EXISTS idx_customers_member_code ON public.customers(outlet_id, member_code);

-- 2. Tabel Supplier / Vendor Pengadaan Bahan & Alat
CREATE TABLE IF NOT EXISTS public.suppliers (
  id uuid NOT NULL DEFAULT uuid_generate_v4() PRIMARY KEY,
  outlet_id uuid NOT NULL REFERENCES public.outlets(id) ON DELETE CASCADE,
  name text NOT NULL,
  contact_person text,
  phone text,
  address text,
  notes text,
  created_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now())
);

-- RLS untuk suppliers
ALTER TABLE public.suppliers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "suppliers_select" ON public.suppliers;
CREATE POLICY "suppliers_select" ON public.suppliers
  FOR SELECT USING (
    outlet_id = public.get_user_outlet_id()
    OR EXISTS (
      SELECT 1 FROM public.owner_outlets
      WHERE owner_outlets.owner_id = auth.uid()
        AND owner_outlets.outlet_id = suppliers.outlet_id
    )
  );

DROP POLICY IF EXISTS "suppliers_all_owner" ON public.suppliers;
CREATE POLICY "suppliers_all_owner" ON public.suppliers
  FOR ALL USING (
    (outlet_id = public.get_user_outlet_id() AND public.get_user_role() = 'owner')
    OR EXISTS (
      SELECT 1 FROM public.owner_outlets
      WHERE owner_outlets.owner_id = auth.uid()
        AND owner_outlets.outlet_id = suppliers.outlet_id
    )
  );

-- Kasir juga dapat melihat daftar supplier untuk kebutuhan kontak darurat
DROP POLICY IF EXISTS "suppliers_staff_select" ON public.suppliers;
CREATE POLICY "suppliers_staff_select" ON public.suppliers
  FOR SELECT USING (outlet_id = public.get_user_outlet_id());


-- 3. Tabel BOM (Bill of Materials) / Resep Bahan Servis
-- Menghubungkan Layanan (Service) dengan Bahan Internal (Internal Supply)
CREATE TABLE IF NOT EXISTS public.service_materials (
  id uuid NOT NULL DEFAULT uuid_generate_v4() PRIMARY KEY,
  outlet_id uuid NOT NULL REFERENCES public.outlets(id) ON DELETE CASCADE,
  service_id uuid NOT NULL REFERENCES public.products_services(id) ON DELETE CASCADE,
  supply_id uuid NOT NULL REFERENCES public.internal_supplies(id) ON DELETE CASCADE,
  quantity integer NOT NULL DEFAULT 1,
  created_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now()),
  CONSTRAINT uq_service_supply UNIQUE (service_id, supply_id)
);

-- RLS untuk service_materials
ALTER TABLE public.service_materials ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "service_materials_select" ON public.service_materials;
CREATE POLICY "service_materials_select" ON public.service_materials
  FOR SELECT USING (
    outlet_id = public.get_user_outlet_id()
    OR EXISTS (
      SELECT 1 FROM public.owner_outlets
      WHERE owner_outlets.owner_id = auth.uid()
        AND owner_outlets.outlet_id = service_materials.outlet_id
    )
  );

DROP POLICY IF EXISTS "service_materials_all_owner" ON public.service_materials;
CREATE POLICY "service_materials_all_owner" ON public.service_materials
  FOR ALL USING (
    (outlet_id = public.get_user_outlet_id() AND public.get_user_role() = 'owner')
    OR EXISTS (
      SELECT 1 FROM public.owner_outlets
      WHERE owner_outlets.owner_id = auth.uid()
        AND owner_outlets.outlet_id = service_materials.outlet_id
    )
  );

DROP POLICY IF EXISTS "service_materials_staff_select" ON public.service_materials;
CREATE POLICY "service_materials_staff_select" ON public.service_materials
  FOR SELECT USING (outlet_id = public.get_user_outlet_id());

-- 4. Sample default dummy supplier jika tabel kosong (opsional)
-- INSERT INTO public.suppliers (outlet_id, name, contact_person, phone, notes) ...
