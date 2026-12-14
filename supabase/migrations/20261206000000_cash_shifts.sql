-- Tahap 2: buka/tutup kasir tersimpan di database.
--
--  - cash_shifts   : satu baris per shift (modal awal, siapa buka/tutup, kas seharusnya vs dihitung).
--  - cash_deposits : setoran kas ke owner, per shift.
--  - transactions.shift_id, expenses.shift_id : ditempelkan otomatis ke shift yang sedang terbuka.
--  - expenses.paid_from : 'drawer' (dari laci) / 'personal', menggantikan tanda teks [DANA PRIBADI].
-- Semua angka tutup kasir dihitung server. Data lama tidak diubah (tetap tanpa shift).
-- Aman dijalankan ulang.

BEGIN;

-- 1. Tabel ------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.cash_shifts (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  outlet_id     uuid NOT NULL REFERENCES public.outlets(id) ON DELETE CASCADE,
  status        text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  opened_by     uuid NOT NULL REFERENCES public.profiles(id),
  opened_at     timestamptz NOT NULL DEFAULT now(),
  opening_cash  numeric(14,2) NOT NULL DEFAULT 0 CHECK (opening_cash >= 0),
  opening_note  text,
  closed_by     uuid REFERENCES public.profiles(id),
  closed_at     timestamptz,
  expected_cash numeric(14,2),
  counted_cash  numeric(14,2) CHECK (counted_cash IS NULL OR counted_cash >= 0),
  difference    numeric(14,2),
  closing_note  text,
  summary       jsonb
);

-- Hanya satu shift terbuka per outlet (satu laci kas).
CREATE UNIQUE INDEX IF NOT EXISTS cash_shifts_one_open_per_outlet
  ON public.cash_shifts (outlet_id) WHERE status = 'open';
CREATE INDEX IF NOT EXISTS cash_shifts_outlet_opened_idx
  ON public.cash_shifts (outlet_id, opened_at DESC);

CREATE TABLE IF NOT EXISTS public.cash_deposits (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  outlet_id    uuid NOT NULL REFERENCES public.outlets(id) ON DELETE CASCADE,
  shift_id     uuid NOT NULL REFERENCES public.cash_shifts(id) ON DELETE CASCADE,
  amount       numeric(14,2) NOT NULL CHECK (amount > 0),
  status       text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'received')),
  deposited_by uuid NOT NULL REFERENCES public.profiles(id),
  note         text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  received_by  uuid REFERENCES public.profiles(id),
  received_at  timestamptz
);
CREATE INDEX IF NOT EXISTS cash_deposits_shift_idx ON public.cash_deposits (shift_id);
CREATE INDEX IF NOT EXISTS cash_deposits_outlet_status_idx ON public.cash_deposits (outlet_id, status);

ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS shift_id uuid REFERENCES public.cash_shifts(id) ON DELETE SET NULL;
ALTER TABLE public.expenses     ADD COLUMN IF NOT EXISTS shift_id uuid REFERENCES public.cash_shifts(id) ON DELETE SET NULL;
ALTER TABLE public.expenses     ADD COLUMN IF NOT EXISTS paid_from text NOT NULL DEFAULT 'drawer';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'expenses_paid_from_check') THEN
    ALTER TABLE public.expenses ADD CONSTRAINT expenses_paid_from_check CHECK (paid_from IN ('drawer', 'personal'));
  END IF;
END;
$$;

-- Pengeluaran lama yang ditandai lewat teks.
UPDATE public.expenses SET paid_from = 'personal'
WHERE paid_from <> 'personal' AND description LIKE '%[DANA PRIBADI]%';

CREATE INDEX IF NOT EXISTS transactions_shift_idx ON public.transactions (shift_id);
CREATE INDEX IF NOT EXISTS expenses_shift_idx ON public.expenses (shift_id);

-- 2. Hak akses: baca untuk owner & kasir outlet itu; tulis hanya lewat fungsi di bawah. ---------
ALTER TABLE public.cash_shifts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cash_deposits ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "cash_shifts_select" ON public.cash_shifts;
CREATE POLICY "cash_shifts_select" ON public.cash_shifts FOR SELECT TO authenticated
  USING (outlet_id = public.get_user_outlet_id() AND public.get_user_role() IN ('owner', 'cashier'));

DROP POLICY IF EXISTS "cash_deposits_select" ON public.cash_deposits;
CREATE POLICY "cash_deposits_select" ON public.cash_deposits FOR SELECT TO authenticated
  USING (outlet_id = public.get_user_outlet_id() AND public.get_user_role() IN ('owner', 'cashier'));

REVOKE ALL ON public.cash_shifts, public.cash_deposits FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.cash_shifts, public.cash_deposits TO authenticated;

-- 3. Menempelkan transaksi & pengeluaran ke shift yang sedang terbuka. --------------------------
--    Untuk permintaan dari aplikasi nilainya selalu ditentukan server; shift_id yang sudah
--    tercatat tidak bisa dipindah dari aplikasi.
CREATE OR REPLACE FUNCTION public.attach_open_shift()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF auth.uid() IS NOT NULL THEN
      NEW.shift_id := OLD.shift_id;
    END IF;
    RETURN NEW;
  END IF;

  IF auth.uid() IS NOT NULL OR NEW.shift_id IS NULL THEN
    NEW.shift_id := (
      SELECT s.id FROM public.cash_shifts AS s
      WHERE s.outlet_id = NEW.outlet_id AND s.status = 'open'
    );
  END IF;

  -- Aplikasi versi lama menandai dana pribadi lewat teks keterangan.
  --   (IF bersarang: kolom description hanya ada di tabel expenses.)
  IF TG_TABLE_NAME = 'expenses' THEN
    IF NEW.description LIKE '%[DANA PRIBADI]%' THEN
      NEW.paid_from := 'personal';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_transactions_attach_shift ON public.transactions;
CREATE TRIGGER trg_transactions_attach_shift
  BEFORE INSERT OR UPDATE OF shift_id ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.attach_open_shift();

DROP TRIGGER IF EXISTS trg_expenses_attach_shift ON public.expenses;
CREATE TRIGGER trg_expenses_attach_shift
  BEFORE INSERT OR UPDATE OF shift_id ON public.expenses
  FOR EACH ROW EXECUTE FUNCTION public.attach_open_shift();

-- 4. Hitungan satu shift (dipakai layar tutup kasir dan struk). Fungsi dalam, tidak dipanggil
--    langsung dari aplikasi.
CREATE OR REPLACE FUNCTION public.compute_shift_summary(p_shift_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH s AS (
    SELECT * FROM public.cash_shifts WHERE id = p_shift_id
  ),
  tx AS (
    SELECT t.* FROM public.transactions AS t WHERE t.shift_id = p_shift_id
  ),
  ok AS (
    SELECT * FROM tx WHERE status = 'success'
  ),
  pay AS (
    SELECT
      coalesce(sum(total_amount) FILTER (WHERE payment_method = 'cash'), 0)     AS cash,
      coalesce(sum(total_amount) FILTER (WHERE payment_method = 'qris'), 0)     AS qris,
      coalesce(sum(total_amount) FILTER (WHERE payment_method = 'transfer'), 0) AS transfer,
      coalesce(sum(total_amount) FILTER (WHERE payment_method = 'card'), 0)     AS card,
      coalesce(sum(total_amount) FILTER (WHERE payment_method IS NULL
        OR payment_method NOT IN ('cash', 'qris', 'transfer', 'card')), 0)      AS other,
      coalesce(sum(total_amount), 0)                                            AS total,
      coalesce(sum(discount), 0)                                                AS discount,
      coalesce(sum(tip_amount), 0)                                              AS tip,
      count(*)                                                                  AS tx_count
    FROM ok
  ),
  ex AS (
    SELECT coalesce(sum(amount) FILTER (WHERE paid_from = 'drawer'), 0)   AS drawer,
           coalesce(sum(amount) FILTER (WHERE paid_from = 'personal'), 0) AS personal
    FROM public.expenses WHERE shift_id = p_shift_id
  ),
  barber AS (
    SELECT i.employee_id,
           coalesce(p.name, 'Tanpa barber') AS name,
           count(DISTINCT i.transaction_id) AS tx_count,
           coalesce(sum(i.price * i.quantity), 0) AS amount
    FROM public.transaction_items AS i
    JOIN ok ON ok.id = i.transaction_id
    LEFT JOIN public.profiles AS p ON p.id = i.employee_id
    GROUP BY i.employee_id, p.name
  )
  SELECT jsonb_build_object(
    'shift_id', s.id,
    'outlet_id', s.outlet_id,
    'status', s.status,
    'opened_at', s.opened_at,
    'opened_by_name', (SELECT name FROM public.profiles WHERE id = s.opened_by),
    'opening_cash', s.opening_cash,
    'opening_note', s.opening_note,
    'tx_count', pay.tx_count,
    'void_count', (SELECT count(*) FROM tx WHERE status IN ('cancelled', 'pending_void')),
    'sales', jsonb_build_object(
      'cash', pay.cash, 'qris', pay.qris, 'transfer', pay.transfer, 'card', pay.card,
      'other', pay.other, 'total', pay.total),
    'discount', pay.discount,
    'tip', pay.tip,
    'cash_in', pay.cash,
    'drawer_expenses', ex.drawer,
    'personal_expenses', ex.personal,
    'expected_cash', s.opening_cash + pay.cash - ex.drawer,
    'per_barber', coalesce((
      SELECT jsonb_agg(jsonb_build_object('employee_id', b.employee_id, 'name', b.name,
                                          'tx_count', b.tx_count, 'amount', b.amount)
                       ORDER BY b.amount DESC, b.name)
      FROM barber AS b), '[]'::jsonb)
  )
  FROM s, pay, ex;
$$;

-- 5. Siapa yang boleh mengoperasikan kasir outlet aktifnya: owner dan kasir. --------------------
CREATE OR REPLACE FUNCTION public.caller_cashier_outlet()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT p.outlet_id FROM public.profiles AS p
  WHERE p.id = auth.uid() AND p.role IN ('owner', 'cashier') AND p.outlet_id IS NOT NULL;
$$;

-- 6. Buka kasir. -------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.open_shift(p_opening_cash numeric, p_note text DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_outlet uuid := public.caller_cashier_outlet();
  v_id uuid;
BEGIN
  IF v_outlet IS NULL THEN
    RAISE EXCEPTION 'Hanya owner atau kasir yang dapat membuka kasir' USING ERRCODE = '42501';
  END IF;
  IF p_opening_cash IS NULL OR p_opening_cash < 0 THEN
    RAISE EXCEPTION 'Modal awal tidak valid' USING ERRCODE = '22023';
  END IF;

  BEGIN
    INSERT INTO public.cash_shifts (outlet_id, opened_by, opening_cash, opening_note)
    VALUES (v_outlet, auth.uid(), p_opening_cash, nullif(trim(p_note), ''))
    RETURNING id INTO v_id;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'Kasir sudah dibuka. Tutup shift yang berjalan terlebih dahulu.' USING ERRCODE = 'P0001';
  END;

  PERFORM public.insert_audit_log('open_shift', 'cash_shift', v_id::text,
    'Buka kasir, modal awal ' || p_opening_cash::text);
  RETURN v_id;
END;
$$;

-- 7. Laporan satu shift: langsung dari data bila masih terbuka, salinan tersimpan bila sudah tutup.
CREATE OR REPLACE FUNCTION public.get_shift_report(p_shift_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_outlet uuid := public.caller_cashier_outlet();
  v_shift public.cash_shifts%ROWTYPE;
BEGIN
  IF v_outlet IS NULL THEN
    RAISE EXCEPTION 'Tidak berhak melihat laporan kasir' USING ERRCODE = '42501';
  END IF;

  IF p_shift_id IS NULL THEN
    SELECT * INTO v_shift FROM public.cash_shifts WHERE outlet_id = v_outlet AND status = 'open';
  ELSE
    SELECT * INTO v_shift FROM public.cash_shifts WHERE id = p_shift_id AND outlet_id = v_outlet;
  END IF;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  IF v_shift.status = 'closed' AND v_shift.summary IS NOT NULL THEN
    RETURN v_shift.summary || jsonb_build_object('deposits', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', d.id, 'amount', d.amount, 'status', d.status,
                                          'received_at', d.received_at) ORDER BY d.created_at)
      FROM public.cash_deposits AS d WHERE d.shift_id = v_shift.id), '[]'::jsonb));
  END IF;
  RETURN public.compute_shift_summary(v_shift.id);
END;
$$;

-- 8. Tutup kasir: server menghitung, kasir hanya memasukkan uang yang dihitung (dan setoran). ---
CREATE OR REPLACE FUNCTION public.close_shift(
  p_counted_cash numeric,
  p_note text DEFAULT NULL,
  p_deposit numeric DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_outlet uuid := public.caller_cashier_outlet();
  v_shift public.cash_shifts%ROWTYPE;
  v_sum jsonb;
  v_expected numeric;
  v_deposit numeric := coalesce(p_deposit, 0);
BEGIN
  IF v_outlet IS NULL THEN
    RAISE EXCEPTION 'Hanya owner atau kasir yang dapat menutup kasir' USING ERRCODE = '42501';
  END IF;
  IF p_counted_cash IS NULL OR p_counted_cash < 0 THEN
    RAISE EXCEPTION 'Jumlah kas dihitung tidak valid' USING ERRCODE = '22023';
  END IF;
  IF v_deposit < 0 OR v_deposit > p_counted_cash THEN
    RAISE EXCEPTION 'Setoran tidak boleh melebihi kas yang dihitung' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_shift FROM public.cash_shifts
  WHERE outlet_id = v_outlet AND status = 'open'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Tidak ada kasir yang sedang dibuka' USING ERRCODE = 'P0001';
  END IF;

  v_sum := public.compute_shift_summary(v_shift.id);
  v_expected := (v_sum->>'expected_cash')::numeric;

  v_sum := v_sum || jsonb_build_object(
    'status', 'closed',
    'closed_at', now(),
    'closed_by_name', (SELECT name FROM public.profiles WHERE id = auth.uid()),
    'counted_cash', p_counted_cash,
    'difference', p_counted_cash - v_expected,
    'deposit', v_deposit,
    'closing_note', nullif(trim(p_note), '')
  );

  UPDATE public.cash_shifts SET
    status = 'closed',
    closed_by = auth.uid(),
    closed_at = now(),
    expected_cash = v_expected,
    counted_cash = p_counted_cash,
    difference = p_counted_cash - v_expected,
    closing_note = nullif(trim(p_note), ''),
    summary = v_sum
  WHERE id = v_shift.id;

  IF v_deposit > 0 THEN
    INSERT INTO public.cash_deposits (outlet_id, shift_id, amount, deposited_by)
    VALUES (v_outlet, v_shift.id, v_deposit, auth.uid());
  END IF;

  PERFORM public.insert_audit_log('close_shift', 'cash_shift', v_shift.id::text,
    'Tutup kasir: seharusnya ' || v_expected::text || ', dihitung ' || p_counted_cash::text
    || ', selisih ' || (p_counted_cash - v_expected)::text);

  RETURN public.get_shift_report(v_shift.id);
END;
$$;

-- 9. Owner menandai setoran sudah diterima. ----------------------------------------------------
CREATE OR REPLACE FUNCTION public.receive_deposit(p_deposit_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.cash_deposits
  SET status = 'received', received_by = auth.uid(), received_at = now()
  WHERE id = p_deposit_id AND status = 'pending' AND public.caller_owns_outlet(outlet_id);

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Setoran tidak ditemukan, sudah diterima, atau bukan dari outlet Anda' USING ERRCODE = '42501';
  END IF;

  PERFORM public.insert_audit_log('receive_deposit', 'cash_deposit', p_deposit_id::text, 'Setoran kas diterima owner');
END;
$$;

-- 10. Hak panggil. -----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.attach_open_shift() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.compute_shift_summary(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.caller_cashier_outlet() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.open_shift(numeric, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_shift_report(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.close_shift(numeric, text, numeric) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.receive_deposit(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.caller_cashier_outlet() TO authenticated;
GRANT EXECUTE ON FUNCTION public.open_shift(numeric, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_shift_report(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.close_shift(numeric, text, numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION public.receive_deposit(uuid) TO authenticated;

COMMIT;
