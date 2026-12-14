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

BEGIN;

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

COMMIT;
