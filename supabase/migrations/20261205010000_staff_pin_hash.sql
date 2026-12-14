-- Tahap 1a: PIN staf disimpan sebagai hash, diverifikasi di server, dengan batas percobaan.
-- Menggantikan kolom teks polos profiles.pin_code.
-- Aman dijalankan ulang.

BEGIN;

-- 1. Tempat hash PIN. RLS aktif tanpa policy: tidak bisa dibaca/ditulis langsung dari aplikasi,
--    hanya lewat fungsi di bawah.
CREATE TABLE IF NOT EXISTS public.staff_pins (
  profile_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  pin_hash text NOT NULL,
  failed_attempts integer NOT NULL DEFAULT 0,
  locked_until timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);

ALTER TABLE public.staff_pins ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.staff_pins FROM PUBLIC, anon, authenticated;

-- 2. Penanda "sudah punya PIN" untuk tampilan. Nilainya selalu dihitung ulang dari staff_pins,
--    jadi tidak bisa dipalsukan lewat UPDATE profiles.
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS has_pin boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.sync_profile_has_pin()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  NEW.has_pin := EXISTS (SELECT 1 FROM public.staff_pins WHERE profile_id = NEW.id);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_has_pin ON public.profiles;
CREATE TRIGGER trg_profiles_has_pin
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.sync_profile_has_pin();

-- 3. Pindahkan PIN lama (bila ada) menjadi hash, lalu buang kolom teks polosnya.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'pin_code'
  ) THEN
    EXECUTE $q$
      INSERT INTO public.staff_pins (profile_id, pin_hash)
      SELECT id, extensions.crypt(pin_code, extensions.gen_salt('bf', 10))
      FROM public.profiles
      WHERE pin_code ~ '^[0-9]{6}$'
      ON CONFLICT (profile_id) DO NOTHING
    $q$;
    ALTER TABLE public.profiles DROP COLUMN pin_code;
  END IF;
END;
$$;

UPDATE public.profiles SET has_pin = has_pin;  -- memicu hitung ulang penanda

-- 4. Siapa yang boleh mengatur PIN seseorang: orang itu sendiri, atau owner outlet-nya.
CREATE OR REPLACE FUNCTION public.can_manage_staff_pin(p_staff_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT auth.uid() IS NOT NULL AND (
    auth.uid() = p_staff_id
    OR EXISTS (
      SELECT 1
      FROM public.profiles AS me
      JOIN public.profiles AS staff ON staff.id = p_staff_id
      WHERE me.id = auth.uid()
        AND me.role = 'owner'
        AND staff.outlet_id IS NOT NULL
        AND (
          staff.outlet_id = me.outlet_id
          OR EXISTS (
            SELECT 1 FROM public.owner_outlets AS oo
            WHERE oo.owner_id = me.id AND oo.outlet_id = staff.outlet_id
          )
        )
    )
  );
$$;

-- 5. Atur / ganti PIN (6 angka).
CREATE OR REPLACE FUNCTION public.set_staff_pin(p_staff_id uuid, p_pin text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT public.can_manage_staff_pin(p_staff_id) THEN
    RAISE EXCEPTION 'Tidak berhak mengatur PIN akun ini' USING ERRCODE = '42501';
  END IF;
  IF p_pin IS NULL OR p_pin !~ '^[0-9]{6}$' THEN
    RAISE EXCEPTION 'PIN harus 6 angka';
  END IF;

  INSERT INTO public.staff_pins (profile_id, pin_hash, failed_attempts, locked_until, updated_at, updated_by)
  VALUES (p_staff_id, extensions.crypt(p_pin, extensions.gen_salt('bf', 10)), 0, NULL, now(), auth.uid())
  ON CONFLICT (profile_id) DO UPDATE SET
    pin_hash = EXCLUDED.pin_hash,
    failed_attempts = 0,
    locked_until = NULL,
    updated_at = now(),
    updated_by = auth.uid();

  UPDATE public.profiles SET has_pin = true WHERE id = p_staff_id;

  IF public.get_user_outlet_id() IS NOT NULL THEN
    PERFORM public.insert_audit_log('set_staff_pin', 'profile', p_staff_id::text, 'PIN diatur atau diganti');
  END IF;
END;
$$;

-- 6. Hapus PIN.
CREATE OR REPLACE FUNCTION public.clear_staff_pin(p_staff_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT public.can_manage_staff_pin(p_staff_id) THEN
    RAISE EXCEPTION 'Tidak berhak menghapus PIN akun ini' USING ERRCODE = '42501';
  END IF;

  DELETE FROM public.staff_pins WHERE profile_id = p_staff_id;
  UPDATE public.profiles SET has_pin = false WHERE id = p_staff_id;

  IF public.get_user_outlet_id() IS NOT NULL THEN
    PERFORM public.insert_audit_log('clear_staff_pin', 'profile', p_staff_id::text, 'PIN dihapus');
  END IF;
END;
$$;

-- 7. Verifikasi PIN. Mengembalikan 'ok' | 'wrong' | 'locked' | 'no_pin' | 'forbidden'.
--    5 kali salah berturut-turut mengunci selama 5 menit. Sengaja tidak memakai RAISE untuk
--    PIN salah, supaya hitungan percobaan tidak ikut dibatalkan.
--    Boleh dipanggil oleh: orang itu sendiri, atau akun lain di outlet yang sama
--    (untuk ganti kasir di satu perangkat), atau owner outlet tersebut.
CREATE OR REPLACE FUNCTION public.verify_staff_pin(p_staff_id uuid, p_pin text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  rec public.staff_pins%ROWTYPE;
  allowed boolean;
BEGIN
  SELECT auth.uid() IS NOT NULL AND (
    auth.uid() = p_staff_id
    OR public.can_manage_staff_pin(p_staff_id)
    OR EXISTS (
      SELECT 1
      FROM public.profiles AS me
      JOIN public.profiles AS staff ON staff.id = p_staff_id
      WHERE me.id = auth.uid() AND me.outlet_id IS NOT NULL AND me.outlet_id = staff.outlet_id
    )
  ) INTO allowed;

  IF NOT allowed THEN
    RETURN 'forbidden';
  END IF;

  SELECT * INTO rec FROM public.staff_pins WHERE profile_id = p_staff_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'no_pin';
  END IF;

  IF rec.locked_until IS NOT NULL AND rec.locked_until > now() THEN
    RETURN 'locked';
  END IF;

  IF p_pin IS NOT NULL AND rec.pin_hash = extensions.crypt(p_pin, rec.pin_hash) THEN
    UPDATE public.staff_pins SET failed_attempts = 0, locked_until = NULL WHERE profile_id = p_staff_id;
    RETURN 'ok';
  END IF;

  IF rec.failed_attempts + 1 >= 5 THEN
    UPDATE public.staff_pins
      SET failed_attempts = 0, locked_until = now() + interval '5 minutes'
      WHERE profile_id = p_staff_id;
    RETURN 'locked';
  END IF;

  UPDATE public.staff_pins SET failed_attempts = rec.failed_attempts + 1 WHERE profile_id = p_staff_id;
  RETURN 'wrong';
END;
$$;

-- 8. Hak panggil: hanya pengguna yang sudah login.
REVOKE ALL ON FUNCTION public.sync_profile_has_pin() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.can_manage_staff_pin(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_staff_pin(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.clear_staff_pin(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.verify_staff_pin(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_manage_staff_pin(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_staff_pin(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.clear_staff_pin(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.verify_staff_pin(uuid, text) TO authenticated;

COMMIT;
