-- BarberEase: permukaan publik halaman booking (tanpa login).
--
-- Sebelum ini kunci publik (anon) bisa membaca: semua kolom outlet (koordinat, nama WiFi),
-- harga modal dan komisi layanan, dan semua booking mendatang di semua outlet termasuk catatan
-- pelanggan. "Cek status booking" di halaman publik juga tidak pernah menemukan apa pun, karena
-- anon tidak boleh membaca tabel pelanggan.
--
-- Sesudah ini:
--   * anon hanya membaca kolom outlet dan layanan yang ditampilkan halaman booking;
--   * jadwal terisi, antrean hari ini, dan status booking dibaca lewat fungsi;
--   * pelanggan bisa membatalkan dan menjadwal ulang booking-nya sendiri (dicocokkan nomor HP);
--   * barber pada booking diperiksa terhadap daftar barber per layanan.
--
-- Halaman booking versi lama (yang memakai select *) berhenti memuat katalog untuk pengunjung
-- tanpa login sampai aplikasi web dibangun ulang. Aplikasi yang login tidak terpengaruh.
-- Butuh 20261217 (service_employees). Aman dijalankan ulang.

BEGIN;

-- Batas waktu pelanggan boleh membatalkan / menjadwal ulang sendiri (jam sebelum mulai).
ALTER TABLE public.outlets ADD COLUMN IF NOT EXISTS booking_change_hours integer NOT NULL DEFAULT 2;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'outlets_booking_change_hours_check') THEN
    ALTER TABLE public.outlets ADD CONSTRAINT outlets_booking_change_hours_check
      CHECK (booking_change_hours BETWEEN 0 AND 168);
  END IF;
END $$;

-- Nomor HP jadi angka saja, awalan 62 disamakan dengan 0.
CREATE OR REPLACE FUNCTION public.phone_digits(p_phone text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT regexp_replace(regexp_replace(COALESCE(p_phone, ''), '[^0-9]', '', 'g'), '^62', '0');
$$;

-- 1. Jadwal terisi pada satu tanggal: hanya jam dan barber, tanpa data pelanggan.
CREATE OR REPLACE FUNCTION public.get_public_busy_slots(p_outlet_id uuid, p_date date)
RETURNS TABLE (start_time time, end_time time, employee_id uuid)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT b.start_time, b.end_time, b.employee_id
  FROM public.bookings AS b
  WHERE b.outlet_id = p_outlet_id
    AND b.booking_date = p_date
    AND b.status IN ('pending', 'confirmed');
$$;

-- 2. Antrean hari ini (untuk halaman booking dan layar TV antrean): nomor saja.
CREATE OR REPLACE FUNCTION public.get_public_queue(p_outlet_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'outlet_name', (SELECT o.name FROM public.outlets AS o WHERE o.id = p_outlet_id),
    'date', (now() AT TIME ZONE 'Asia/Jakarta')::date,
    'serving', COALESCE((SELECT jsonb_agg(q.queue_number ORDER BY q.queue_number)
                         FROM public.queues AS q
                         WHERE q.outlet_id = p_outlet_id AND q.status = 'serving'
                           AND q.date = (now() AT TIME ZONE 'Asia/Jakarta')::date), '[]'::jsonb),
    'waiting', COALESCE((SELECT jsonb_agg(q.queue_number ORDER BY q.queue_number)
                         FROM public.queues AS q
                         WHERE q.outlet_id = p_outlet_id AND q.status = 'waiting'
                           AND q.date = (now() AT TIME ZONE 'Asia/Jakarta')::date), '[]'::jsonb),
    'done_count', (SELECT count(*) FROM public.queues AS q
                   WHERE q.outlet_id = p_outlet_id AND q.status = 'done'
                     AND q.date = (now() AT TIME ZONE 'Asia/Jakarta')::date)
  );
$$;

-- 3. Booking milik satu nomor HP di satu outlet (10 terbaru).
CREATE OR REPLACE FUNCTION public.get_public_bookings(p_outlet_id uuid, p_phone text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_phone text := public.phone_digits(p_phone);
  v_hours integer;
  v_result jsonb;
BEGIN
  IF length(v_phone) < 9 THEN
    RAISE EXCEPTION 'Masukkan nomor HP lengkap yang dipakai saat booking';
  END IF;
  SELECT o.booking_change_hours INTO v_hours FROM public.outlets AS o WHERE o.id = p_outlet_id;

  SELECT COALESCE(jsonb_agg(row_data ORDER BY sort_key DESC), '[]'::jsonb) INTO v_result
  FROM (
    SELECT
      (b.booking_date + b.start_time) AS sort_key,
      jsonb_build_object(
        'id', b.id,
        'booking_date', b.booking_date,
        'start_time', b.start_time,
        'end_time', b.end_time,
        'status', b.status,
        'total_price', b.total_price,
        'total_duration', b.total_duration,
        'dp_amount', b.dp_amount,
        'dp_paid', b.dp_paid,
        'booking_items', b.booking_items,
        'employee_id', b.employee_id,
        'employee_name', (SELECT e.name FROM public.profiles AS e WHERE e.id = b.employee_id),
        'customer_name', c.name,
        'can_change', b.status IN ('pending', 'confirmed')
          AND (b.booking_date + b.start_time)
              > (now() AT TIME ZONE 'Asia/Jakarta') + make_interval(hours => COALESCE(v_hours, 2))
      ) AS row_data
    FROM public.bookings AS b
    JOIN public.customers AS c ON c.id = b.customer_id
    WHERE b.outlet_id = p_outlet_id
      AND public.phone_digits(c.phone) = v_phone
    ORDER BY b.booking_date DESC, b.start_time DESC
    LIMIT 10
  ) AS rows;
  RETURN v_result;
END;
$$;

-- Booking yang boleh diubah pelanggan: nomor HP cocok, masih aktif, belum melewati batas waktu.
CREATE OR REPLACE FUNCTION public.lock_public_booking(p_booking_id uuid, p_phone text)
RETURNS public.bookings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_booking public.bookings%ROWTYPE;
  v_hours integer;
BEGIN
  SELECT b.* INTO v_booking
  FROM public.bookings AS b
  JOIN public.customers AS c ON c.id = b.customer_id
  WHERE b.id = p_booking_id
    AND length(public.phone_digits(p_phone)) >= 9
    AND public.phone_digits(c.phone) = public.phone_digits(p_phone)
  FOR UPDATE OF b;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Booking tidak ditemukan untuk nomor HP ini';
  END IF;
  IF v_booking.status NOT IN ('pending', 'confirmed') THEN
    RAISE EXCEPTION 'Booking ini sudah selesai atau dibatalkan';
  END IF;
  SELECT o.booking_change_hours INTO v_hours FROM public.outlets AS o WHERE o.id = v_booking.outlet_id;
  IF (v_booking.booking_date + v_booking.start_time)
     <= (now() AT TIME ZONE 'Asia/Jakarta') + make_interval(hours => COALESCE(v_hours, 2)) THEN
    RAISE EXCEPTION 'Booking hanya bisa diubah paling lambat % jam sebelum jadwal. Hubungi outlet.', COALESCE(v_hours, 2);
  END IF;
  RETURN v_booking;
END;
$$;

REVOKE ALL ON FUNCTION public.lock_public_booking(uuid, text) FROM PUBLIC, anon, authenticated;

-- 4. Pelanggan membatalkan booking-nya.
CREATE OR REPLACE FUNCTION public.cancel_public_booking(p_booking_id uuid, p_phone text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_booking public.bookings%ROWTYPE;
BEGIN
  v_booking := public.lock_public_booking(p_booking_id, p_phone);
  UPDATE public.bookings SET status = 'cancelled' WHERE id = v_booking.id;
  UPDATE public.queues SET status = 'skipped' WHERE booking_id = v_booking.id AND status = 'waiting';
  RETURN 'cancelled';
END;
$$;

-- 5. Pelanggan menjadwal ulang: tanggal dan jam baru, lama dan barber tetap.
CREATE OR REPLACE FUNCTION public.reschedule_public_booking(
  p_booking_id uuid, p_phone text, p_date date, p_start_time time
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_booking public.bookings%ROWTYPE;
  v_end time;
  v_minutes integer;
  v_today date := (now() AT TIME ZONE 'Asia/Jakarta')::date;
BEGIN
  v_booking := public.lock_public_booking(p_booking_id, p_phone);

  IF p_date IS NULL OR p_start_time IS NULL THEN
    RAISE EXCEPTION 'Tanggal dan jam baru wajib diisi';
  END IF;
  IF (p_date + p_start_time) <= (now() AT TIME ZONE 'Asia/Jakarta') THEN
    RAISE EXCEPTION 'Jadwal baru sudah lewat';
  END IF;
  IF p_date > v_today + 60 THEN
    RAISE EXCEPTION 'Jadwal baru paling jauh 60 hari ke depan';
  END IF;

  v_minutes := COALESCE(NULLIF(v_booking.total_duration, 0),
                        (extract(epoch FROM (v_booking.end_time - v_booking.start_time)) / 60)::integer);
  IF v_minutes IS NULL OR v_minutes <= 0 THEN
    v_minutes := 30;
  END IF;
  IF extract(epoch FROM p_start_time) / 60 + v_minutes >= 24 * 60 THEN
    RAISE EXCEPTION 'Jam baru melewati tengah malam';
  END IF;
  v_end := p_start_time + make_interval(mins => v_minutes);

  PERFORM pg_advisory_xact_lock(hashtextextended(v_booking.outlet_id::text || ':' || p_date::text, 0));
  IF EXISTS (
    SELECT 1 FROM public.bookings AS other
    WHERE other.outlet_id = v_booking.outlet_id
      AND other.booking_date = p_date
      AND other.id <> v_booking.id
      AND other.status IN ('pending', 'confirmed')
      AND (v_booking.employee_id IS NULL OR other.employee_id IS NULL OR other.employee_id = v_booking.employee_id)
      AND p_start_time < other.end_time AND v_end > other.start_time
  ) THEN
    RAISE EXCEPTION 'Jadwal sudah terisi. Silakan pilih waktu lain.';
  END IF;

  UPDATE public.bookings
  SET booking_date = p_date, start_time = p_start_time, end_time = v_end
  WHERE id = v_booking.id;
  -- Nomor antrean yang sudah dibuat untuk tanggal lama tidak berlaku lagi.
  UPDATE public.queues SET status = 'skipped'
  WHERE booking_id = v_booking.id AND status = 'waiting' AND date <> p_date;

  RETURN jsonb_build_object('id', v_booking.id, 'booking_date', p_date, 'start_time', p_start_time, 'end_time', v_end);
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_busy_slots(uuid, date) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_public_queue(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_public_bookings(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.cancel_public_booking(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.reschedule_public_booking(uuid, text, date, time) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_busy_slots(uuid, date) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_queue(uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_bookings(uuid, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_public_booking(uuid, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reschedule_public_booking(uuid, text, date, time) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.phone_digits(text) TO anon, authenticated;

-- 6. Barber pada booking harus termasuk daftar barber layanan itu (bila layanan punya daftar).
CREATE OR REPLACE FUNCTION public.guard_booking_employee()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_service text;
BEGIN
  IF NEW.employee_id IS NULL OR NEW.status NOT IN ('pending', 'confirmed') THEN
    RETURN NEW;
  END IF;

  SELECT s.name INTO v_service
  FROM (
    SELECT NULLIF(item->>'service_id', '')::uuid AS service_id
    FROM jsonb_array_elements(
      CASE WHEN jsonb_typeof(NEW.booking_items) = 'array' THEN NEW.booking_items ELSE '[]'::jsonb END
    ) AS item
    UNION
    SELECT NEW.service_id
  ) AS wanted
  JOIN public.products_services AS s ON s.id = wanted.service_id
  WHERE EXISTS (SELECT 1 FROM public.service_employees AS se WHERE se.service_id = s.id)
    AND NOT EXISTS (
      SELECT 1 FROM public.service_employees AS se
      WHERE se.service_id = s.id AND se.employee_id = NEW.employee_id
    )
  LIMIT 1;

  IF v_service IS NOT NULL THEN
    RAISE EXCEPTION 'Barber yang dipilih tidak mengerjakan layanan %', v_service;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_bookings_guard_employee ON public.bookings;
CREATE TRIGGER trg_bookings_guard_employee
  BEFORE INSERT OR UPDATE OF employee_id, booking_items, service_id ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.guard_booking_employee();

REVOKE ALL ON FUNCTION public.guard_booking_employee() FROM PUBLIC, anon, authenticated;

-- 7. Tutup pembacaan langsung oleh anon.
DROP POLICY IF EXISTS bookings_select_anon ON public.bookings;
REVOKE ALL ON public.bookings FROM anon;

REVOKE SELECT ON public.outlets FROM anon;
GRANT SELECT (
  id, name, phone, address, created_at, shift_start_time, shift_end_time,
  requires_dp, dp_type, dp_amount, qris_data, code, tax_rate, tax_inclusive, tax_name,
  booking_change_hours
) ON public.outlets TO anon;

REVOKE SELECT ON public.products_services FROM anon;
GRANT SELECT (
  id, outlet_id, category_id, name, price, type, created_at, duration, image_url,
  target_gender, description, service_includes, original_price, variants, addons, badge_text
) ON public.products_services TO anon;

-- 8. Ulasan dari layar pelanggan: nilai 1 sampai 5 dan catatan pendek saja.
DROP POLICY IF EXISTS customer_reviews_insert ON public.customer_reviews;
CREATE POLICY customer_reviews_insert ON public.customer_reviews
  FOR INSERT TO anon, authenticated
  WITH CHECK (
    rating BETWEEN 1 AND 5
    AND length(COALESCE(notes, '')) <= 500
    AND EXISTS (SELECT 1 FROM public.outlets AS o WHERE o.id = customer_reviews.outlet_id)
  );

COMMIT;
