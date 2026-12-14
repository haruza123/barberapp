-- Saat karyawan dilepas dari outlet, PIN-nya ikut dihapus, supaya akun yang sudah tidak
-- bekerja di outlet mana pun tidak menyimpan PIN aktif. Aman dijalankan ulang.

BEGIN;

CREATE OR REPLACE FUNCTION public.release_staff(p_staff_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  -- PIN dihapus lebih dulu supaya penanda has_pin ikut terhitung ulang oleh UPDATE di bawah.
  -- Bila karyawan ternyata bukan dari outlet pemanggil, RAISE membatalkan penghapusan ini juga.
  DELETE FROM public.staff_pins WHERE profile_id = p_staff_id;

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

-- PIN yang tertinggal pada akun non-owner yang sudah tidak punya outlet.
DELETE FROM public.staff_pins AS sp
USING public.profiles AS p
WHERE p.id = sp.profile_id AND p.outlet_id IS NULL AND p.role <> 'owner';

-- Hitung ulang penanda has_pin untuk akun yang PIN-nya baru saja dihapus.
UPDATE public.profiles AS p SET has_pin = false
WHERE p.has_pin AND NOT EXISTS (SELECT 1 FROM public.staff_pins AS sp WHERE sp.profile_id = p.id);

COMMIT;
