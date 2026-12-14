-- BarberEase: shift dan pengeluaran dicatat atas nama staf yang sedang bertugas.
--
-- Sebelum ini kasir yang masuk dengan PIN tetap tercatat sebagai akun perangkat pada
-- "dibuka oleh", "ditutup oleh", dan pencatat pengeluaran, karena kolom itu diisi auth.uid().
-- acting_staff_id() (migrasi 20261216) mengembalikan kasir PIN bila ada sesi PIN terbuka di
-- perangkat itu, selain itu akun login sendiri, jadi tanpa kasir PIN tidak ada yang berubah.
-- Butuh 20261206 (cash_shifts) dan 20261216. Aman dijalankan ulang.

BEGIN;

CREATE OR REPLACE FUNCTION public.stamp_acting_staff_on_shift()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.opened_by = auth.uid() THEN
      NEW.opened_by := public.acting_staff_id();
    END IF;
  ELSIF NEW.closed_by IS DISTINCT FROM OLD.closed_by AND NEW.closed_by = auth.uid() THEN
    NEW.closed_by := public.acting_staff_id();
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_cash_shifts_acting_staff ON public.cash_shifts;
CREATE TRIGGER trg_cash_shifts_acting_staff
  BEFORE INSERT OR UPDATE OF closed_by ON public.cash_shifts
  FOR EACH ROW EXECUTE FUNCTION public.stamp_acting_staff_on_shift();

CREATE OR REPLACE FUNCTION public.stamp_acting_staff_on_expense()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND (NEW.cashier_id IS NULL OR NEW.cashier_id = auth.uid()) THEN
    NEW.cashier_id := public.acting_staff_id();
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_expenses_acting_staff ON public.expenses;
CREATE TRIGGER trg_expenses_acting_staff
  BEFORE INSERT ON public.expenses
  FOR EACH ROW EXECUTE FUNCTION public.stamp_acting_staff_on_expense();

REVOKE ALL ON FUNCTION public.stamp_acting_staff_on_shift() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.stamp_acting_staff_on_expense() FROM PUBLIC, anon, authenticated;

COMMIT;
