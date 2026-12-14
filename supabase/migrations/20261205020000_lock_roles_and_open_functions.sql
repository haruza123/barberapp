-- Langkah 2: menutup jalan menjadi owner / masuk outlet orang lain, dan fungsi yang terbuka.
--
-- Lubang yang ditutup:
--  a. Pengguna bisa UPDATE baris profilnya sendiri tanpa batas kolom (role, outlet_id, gaji).
--  b. Pendaftaran akun mempercayai role & outlet_id kiriman klien, jadi siapa pun bisa
--     mendaftar langsung sebagai owner/kasir outlet mana saja.
--  c. Owner mana pun bisa menautkan dirinya ke outlet mana pun lewat owner_outlets.
--  d. process_checkout (versi 1) tidak memeriksa siapa pemanggilnya; beberapa fungsi bisa
--     dipanggil tanpa login.
-- Aman dijalankan ulang.

BEGIN;

-- 0. Owner lama yang belum punya tautan ke outlet aktifnya (dibuat sebelum multi-cabang).
--    Tanpa tautan ini mereka tidak bisa kembali ke outlet asal setelah menambah cabang.
INSERT INTO public.owner_outlets (owner_id, outlet_id)
SELECT p.id, p.outlet_id
FROM public.profiles AS p
WHERE p.role = 'owner' AND p.outlet_id IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM public.owner_outlets AS oo WHERE oo.owner_id = p.id AND oo.outlet_id = p.outlet_id
  );

-- 1. Pembantu: apakah pemanggil pemilik outlet ini; apakah outlet ini belum dimiliki siapa pun.
CREATE OR REPLACE FUNCTION public.caller_owns_outlet(p_outlet_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT p_outlet_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.profiles AS me
    WHERE me.id = auth.uid() AND me.role = 'owner'
      AND (
        me.outlet_id = p_outlet_id
        OR EXISTS (
          SELECT 1 FROM public.owner_outlets AS oo
          WHERE oo.owner_id = me.id AND oo.outlet_id = p_outlet_id
        )
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.outlet_is_unclaimed(p_outlet_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT p_outlet_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1 FROM public.owner_outlets AS oo
      WHERE oo.outlet_id = p_outlet_id AND oo.owner_id IS DISTINCT FROM auth.uid()
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.profiles AS p
      WHERE p.outlet_id = p_outlet_id AND p.id IS DISTINCT FROM auth.uid()
    );
$$;

-- 2. Penjaga perubahan profil. Hanya berlaku untuk permintaan pengguna aplikasi (auth.uid()
--    terisi). Proses server (pendaftaran akun, dasbor admin dengan service role) tidak dibatasi.
CREATE OR REPLACE FUNCTION public.guard_profile_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_my_role text;
BEGIN
  IF v_uid IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT role INTO v_my_role FROM public.profiles WHERE id = v_uid;

  IF TG_OP = 'INSERT' THEN
    -- Upsert atas baris yang sudah ada diperiksa di jalur UPDATE.
    IF EXISTS (SELECT 1 FROM public.profiles WHERE id = NEW.id) THEN
      RETURN NEW;
    END IF;

    IF NEW.id = v_uid THEN
      -- Membuat profil sendiri: hanya boleh ke outlet yang belum dimiliki siapa pun.
      IF NEW.outlet_id IS NOT NULL AND NOT public.outlet_is_unclaimed(NEW.outlet_id) THEN
        RAISE EXCEPTION 'Tidak berhak bergabung ke outlet ini' USING ERRCODE = '42501';
      END IF;
    ELSE
      -- Owner membuat profil staf.
      IF NEW.role = 'owner' OR NOT public.caller_owns_outlet(NEW.outlet_id) THEN
        RAISE EXCEPTION 'Tidak berhak membuat profil ini' USING ERRCODE = '42501';
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  -- UPDATE
  IF NEW.id IS DISTINCT FROM OLD.id THEN
    RAISE EXCEPTION 'ID profil tidak dapat diubah' USING ERRCODE = '42501';
  END IF;

  IF OLD.id = v_uid THEN
    -- Mengubah profil sendiri.
    IF NEW.role IS DISTINCT FROM OLD.role THEN
      RAISE EXCEPTION 'Peran tidak dapat diubah sendiri' USING ERRCODE = '42501';
    END IF;
    IF OLD.role <> 'owner' AND (
      NEW.basic_salary IS DISTINCT FROM OLD.basic_salary
      OR NEW.commission_percentage IS DISTINCT FROM OLD.commission_percentage
    ) THEN
      RAISE EXCEPTION 'Gaji dan komisi hanya dapat diubah owner' USING ERRCODE = '42501';
    END IF;
    IF NEW.outlet_id IS DISTINCT FROM OLD.outlet_id AND NEW.outlet_id IS NOT NULL THEN
      IF OLD.role <> 'owner' THEN
        RAISE EXCEPTION 'Outlet hanya dapat diatur owner' USING ERRCODE = '42501';
      END IF;
      IF NOT (
        EXISTS (SELECT 1 FROM public.owner_outlets AS oo WHERE oo.owner_id = v_uid AND oo.outlet_id = NEW.outlet_id)
        OR public.outlet_is_unclaimed(NEW.outlet_id)
      ) THEN
        RAISE EXCEPTION 'Tidak berhak berpindah ke outlet ini' USING ERRCODE = '42501';
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  -- Mengubah profil orang lain: hanya owner, hanya untuk staf, hanya ke outlet miliknya.
  IF v_my_role IS DISTINCT FROM 'owner' THEN
    RAISE EXCEPTION 'Hanya owner yang dapat mengubah profil staf' USING ERRCODE = '42501';
  END IF;
  IF OLD.role = 'owner' OR NEW.role = 'owner' THEN
    RAISE EXCEPTION 'Peran owner tidak dapat diberikan atau diubah dari aplikasi' USING ERRCODE = '42501';
  END IF;
  IF OLD.outlet_id IS NOT NULL AND NOT public.caller_owns_outlet(OLD.outlet_id) THEN
    RAISE EXCEPTION 'Staf ini bukan dari outlet Anda' USING ERRCODE = '42501';
  END IF;
  IF NEW.outlet_id IS NOT NULL AND NOT public.caller_owns_outlet(NEW.outlet_id) THEN
    RAISE EXCEPTION 'Tidak berhak menempatkan staf di outlet ini' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_profile_write ON public.profiles;
CREATE TRIGGER trg_guard_profile_write
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_profile_write();

-- 3. Pendaftaran akun: outlet_id kiriman klien tidak lagi dipercaya. Akun baru selalu dibuat
--    tanpa outlet; owner yang menambah karyawan menempatkannya lewat upsert profil (sudah
--    dilakukan aplikasi), dan itu diperiksa penjaga di atas.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role text;
  v_basic_salary numeric;
  v_commission numeric;
BEGIN
  v_role := coalesce(new.raw_user_meta_data->>'role', 'owner');
  IF v_role NOT IN ('owner', 'cashier', 'employee') THEN
    v_role := 'employee';
  END IF;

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
    NULL,
    new.raw_user_meta_data->>'phone',
    v_basic_salary,
    v_commission
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN new;
END;
$$;

-- 3b. Owner menempatkan akun staf yang baru dibuatnya ke outlet aktifnya. Akun baru lahir tanpa
--     outlet sehingga belum terlihat oleh owner (RLS); fungsi ini jembatannya. Hanya untuk akun
--     non-owner yang belum punya outlet, dan email harus cocok (owner tahu karena dia yang membuat).
CREATE OR REPLACE FUNCTION public.assign_new_staff(p_staff_id uuid, p_email text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_outlet uuid;
BEGIN
  SELECT outlet_id INTO v_outlet FROM public.profiles WHERE id = v_uid AND role = 'owner';
  IF v_outlet IS NULL THEN
    RAISE EXCEPTION 'Hanya owner yang dapat menambah karyawan' USING ERRCODE = '42501';
  END IF;

  UPDATE public.profiles
  SET outlet_id = v_outlet
  WHERE id = p_staff_id
    AND id <> v_uid
    AND outlet_id IS NULL
    AND role <> 'owner'
    AND lower(email) = lower(trim(p_email));

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Akun karyawan tidak ditemukan atau sudah terdaftar di outlet lain' USING ERRCODE = '42501';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.assign_new_staff(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.assign_new_staff(uuid, text) TO authenticated;

-- 3c. Owner melepas karyawan dari outletnya (tombol "Hapus karyawan"). Update langsung ditolak
--     RLS karena baris hasilnya (tanpa outlet) tidak lagi terlihat oleh owner.
CREATE OR REPLACE FUNCTION public.release_staff(p_staff_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.profiles
  SET outlet_id = NULL
  WHERE id = p_staff_id
    AND id <> auth.uid()
    AND role <> 'owner'
    AND public.caller_owns_outlet(outlet_id);

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Karyawan tidak ditemukan di outlet Anda' USING ERRCODE = '42501';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.release_staff(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.release_staff(uuid) TO authenticated;

-- 4. Menautkan diri ke outlet: hanya outlet yang belum dimiliki siapa pun.
DROP POLICY IF EXISTS "owner_outlets_insert" ON public.owner_outlets;
CREATE POLICY "owner_outlets_insert" ON public.owner_outlets
  FOR INSERT
  WITH CHECK (
    owner_id = auth.uid()
    AND (SELECT profiles.role FROM public.profiles WHERE profiles.id = auth.uid()) = 'owner'
    AND public.outlet_is_unclaimed(outlet_id)
  );

-- 5. Fungsi yang terbuka.
--    process_checkout (v1) tidak memeriksa pemanggil dan sudah digantikan process_checkout_v2.
REVOKE ALL ON FUNCTION public.process_checkout(uuid, uuid, uuid, numeric, numeric, text, numeric, jsonb)
  FROM PUBLIC, anon, authenticated;
--    reduce_stock tidak dipakai aplikasi.
REVOKE ALL ON FUNCTION public.reduce_stock(uuid, integer) FROM PUBLIC, anon, authenticated;
--    Sisanya hanya untuk pengguna yang sudah login.
REVOKE ALL ON FUNCTION public.restore_stock(uuid, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.insert_audit_log(text, text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.next_queue_number(uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.restore_stock(uuid, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.insert_audit_log(text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.next_queue_number(uuid, date) TO authenticated;

REVOKE ALL ON FUNCTION public.guard_profile_write() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.caller_owns_outlet(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.outlet_is_unclaimed(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.caller_owns_outlet(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.outlet_is_unclaimed(uuid) TO authenticated;

COMMIT;
