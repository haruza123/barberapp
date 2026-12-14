-- Tahap 4 (setara BHC): izin per akun, audit nilai lama/baru, kunci komisi.
--
-- Syarat: 20261213000000_pin_staff_and_cashier_sessions.sql sudah dijalankan (tabel staff_sessions).
-- Tidak bergantung pada migrasi 20261214 dan 20261215.
--
-- Isi:
--  1. profiles.permissions: daftar izin per akun. Akun yang ada diberi izin setara dengan yang
--     bisa dilakukannya hari ini, jadi tidak ada yang berubah sampai pemilik mengubahnya.
--  2. Pembatalan transaksi diperiksa server: izin, alasan wajib, kunci slip gaji; stok produk
--     dikembalikan server (bukan lagi oleh aplikasi).
--  3. Izin operatePos (membuat transaksi) dan manageExpenses / correctExpenses.
--  4. Aturan komisi yang berlaku disalin ke baris item saat transaksi dibuat.
--  5. audit_logs menyimpan nilai lama dan baru; trigger pada layanan/produk, kategori, karyawan,
--     promo, outlet, dan pengeluaran.
-- Tidak ada data yang dihapus. Aman dijalankan ulang.

BEGIN;

-- 1. Izin per akun -----------------------------------------------------------------------------
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS permissions text[];

CREATE OR REPLACE FUNCTION public.all_permissions()
RETURNS text[]
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT ARRAY[
    'operatePos', 'viewTransactions', 'requestVoid', 'voidTransaction', 'manageCustomers',
    'manageBooking', 'viewQueue', 'manageExpenses', 'correctExpenses', 'manageCashDeposit',
    'manageProducts', 'manageInventory', 'correctAttendance', 'viewReports'
  ]::text[];
$$;

--    Izin bawaan = yang bisa dilakukan peran itu sebelum izin per akun ada.
CREATE OR REPLACE FUNCTION public.default_permissions(p_role text)
RETURNS text[]
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE p_role
    WHEN 'owner' THEN public.all_permissions()
    WHEN 'cashier' THEN ARRAY[
      'operatePos', 'viewTransactions', 'requestVoid', 'manageCustomers', 'manageBooking',
      'viewQueue', 'manageExpenses', 'correctExpenses', 'manageCashDeposit', 'manageInventory'
    ]::text[]
    ELSE ARRAY['viewQueue']::text[]
  END;
$$;

CREATE OR REPLACE FUNCTION public.set_default_permissions()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  -- Peran berganti (mis. karyawan diangkat jadi kasir): izin mengikuti bawaan peran barunya,
  -- kecuali izinnya ikut diatur dalam perubahan yang sama.
  IF TG_OP = 'UPDATE' AND NEW.role IS DISTINCT FROM OLD.role
     AND NEW.permissions IS NOT DISTINCT FROM OLD.permissions THEN
    NEW.permissions := public.default_permissions(NEW.role);
  END IF;
  IF NEW.permissions IS NULL THEN
    NEW.permissions := public.default_permissions(NEW.role);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_default_permissions ON public.profiles;
CREATE TRIGGER trg_profiles_default_permissions
  BEFORE INSERT OR UPDATE OF role ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_default_permissions();

UPDATE public.profiles SET permissions = public.default_permissions(role) WHERE permissions IS NULL;

--    Staf yang sedang bertugas di perangkat ini: kasir yang masuk dengan PIN, atau akunnya sendiri.
CREATE OR REPLACE FUNCTION public.acting_staff_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(
    (SELECT s.staff_id FROM public.staff_sessions AS s
     WHERE s.device_user_id = auth.uid() AND s.ended_at IS NULL
     ORDER BY s.started_at DESC LIMIT 1),
    auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.staff_has_permission(p_staff_id uuid, p_permission text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE((
    SELECT p.role = 'owner'
        OR p_permission = ANY (COALESCE(p.permissions, public.default_permissions(p.role)))
    FROM public.profiles AS p WHERE p.id = p_staff_id
  ), false);
$$;

CREATE OR REPLACE FUNCTION public.has_permission(p_permission text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT public.staff_has_permission(public.acting_staff_id(), p_permission);
$$;

REVOKE ALL ON FUNCTION public.acting_staff_id() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.staff_has_permission(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.has_permission(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.acting_staff_id() TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_permission(text) TO authenticated;

--    Hanya pemilik outlet yang boleh mengubah izin staf.
CREATE OR REPLACE FUNCTION public.guard_permissions_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NOT NULL
     AND NEW.permissions IS DISTINCT FROM OLD.permissions
     AND NOT public.caller_owns_outlet(OLD.outlet_id) THEN
    RAISE EXCEPTION 'Hanya pemilik yang dapat mengubah izin staf' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_guard_permissions ON public.profiles;
CREATE TRIGGER trg_profiles_guard_permissions
  BEFORE UPDATE OF permissions ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_permissions_change();

CREATE OR REPLACE FUNCTION public.set_staff_permissions(p_staff_id uuid, p_permissions text[])
RETURNS text[]
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_staff public.profiles%ROWTYPE;
  v_clean text[];
BEGIN
  SELECT * INTO v_staff FROM public.profiles WHERE id = p_staff_id;
  IF NOT FOUND OR v_staff.outlet_id IS NULL OR NOT public.caller_owns_outlet(v_staff.outlet_id) THEN
    RAISE EXCEPTION 'Staf tidak ditemukan di outlet Anda' USING ERRCODE = '42501';
  END IF;
  IF v_staff.role = 'owner' THEN
    RAISE EXCEPTION 'Izin pemilik tidak dapat dibatasi';
  END IF;

  SELECT COALESCE(array_agg(DISTINCT perm ORDER BY perm), '{}'::text[]) INTO v_clean
  FROM unnest(COALESCE(p_permissions, '{}'::text[])) AS perm
  WHERE perm = ANY (public.all_permissions());

  UPDATE public.profiles SET permissions = v_clean WHERE id = p_staff_id;
  RETURN v_clean;
END;
$$;

REVOKE ALL ON FUNCTION public.set_staff_permissions(uuid, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_staff_permissions(uuid, text[]) TO authenticated;

-- 2. Audit: nilai lama dan baru ----------------------------------------------------------------
ALTER TABLE public.audit_logs
  ADD COLUMN IF NOT EXISTS entity_type text,
  ADD COLUMN IF NOT EXISTS entity_id text,
  ADD COLUMN IF NOT EXISTS old_value jsonb,
  ADD COLUMN IF NOT EXISTS new_value jsonb;

CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON public.audit_logs (entity_type, entity_id);

--    Satu pintu untuk menulis audit dari trigger.
CREATE OR REPLACE FUNCTION public.write_audit(
  p_outlet_id uuid, p_action text, p_entity_type text, p_entity_id text,
  p_details text, p_old jsonb, p_new jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor uuid := public.acting_staff_id();
BEGIN
  IF p_outlet_id IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO public.audit_logs (
    outlet_id, user_id, user_name, action, target_type, target_id, details,
    entity_type, entity_id, old_value, new_value
  ) VALUES (
    p_outlet_id, v_actor,
    COALESCE((SELECT name FROM public.profiles WHERE id = v_actor), 'Sistem'),
    p_action, p_entity_type, p_entity_id, p_details,
    p_entity_type, p_entity_id, p_old, p_new
  );
END;
$$;

REVOKE ALL ON FUNCTION public.write_audit(uuid, text, text, text, text, jsonb, jsonb) FROM PUBLIC, anon, authenticated;

--    Trigger umum. Argumen 1: nama entitas. Argumen 2: kolom yang diabaikan (dipisah koma),
--    misalnya stok yang berubah di setiap transaksi. Pada UPDATE hanya kolom yang berubah
--    yang dicatat; PIN tidak pernah ikut tercatat.
CREATE OR REPLACE FUNCTION public.audit_row_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_entity text := TG_ARGV[0];
  v_ignore text[] := string_to_array(COALESCE(TG_ARGV[1], ''), ',')
                     || ARRAY['pin_code', 'pin_hash', 'created_at', 'updated_at'];
  v_old jsonb;
  v_new jsonb;
  v_row jsonb;
  v_outlet uuid;
  v_keys text;
BEGIN
  IF TG_OP <> 'INSERT' THEN v_old := to_jsonb(OLD) - v_ignore; END IF;
  IF TG_OP <> 'DELETE' THEN v_new := to_jsonb(NEW) - v_ignore; END IF;
  v_row := COALESCE(v_new, v_old);
  v_outlet := CASE WHEN TG_TABLE_NAME = 'outlets' THEN (v_row ->> 'id')::uuid
                   ELSE NULLIF(v_row ->> 'outlet_id', '')::uuid END;

  IF TG_OP = 'UPDATE' THEN
    -- Sisakan hanya kolom yang nilainya berubah.
    SELECT jsonb_object_agg(o.key, o.value), jsonb_object_agg(o.key, v_new -> o.key),
           string_agg(o.key, ', ' ORDER BY o.key)
    INTO v_old, v_new, v_keys
    FROM jsonb_each(v_old) AS o
    WHERE o.value IS DISTINCT FROM (v_new -> o.key);
    IF v_old IS NULL THEN
      RETURN NULL;
    END IF;
  END IF;

  PERFORM public.write_audit(
    v_outlet,
    v_entity || '.' || lower(TG_OP),
    v_entity,
    v_row ->> 'id',
    CASE TG_OP
      WHEN 'INSERT' THEN 'Menambah ' || COALESCE(v_row ->> 'name', v_row ->> 'title', v_row ->> 'code', v_row ->> 'description', v_entity)
      WHEN 'DELETE' THEN 'Menghapus ' || COALESCE(v_row ->> 'name', v_row ->> 'title', v_row ->> 'code', v_row ->> 'description', v_entity)
      ELSE 'Mengubah ' || COALESCE(v_row ->> 'name', v_row ->> 'title', v_row ->> 'code', v_row ->> 'description', v_entity) || ': ' || v_keys
    END,
    v_old, v_new
  );
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.audit_row_change() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_audit_products_services ON public.products_services;
CREATE TRIGGER trg_audit_products_services
  AFTER INSERT OR UPDATE OR DELETE ON public.products_services
  FOR EACH ROW EXECUTE FUNCTION public.audit_row_change('product', 'stock');

DROP TRIGGER IF EXISTS trg_audit_categories ON public.categories;
CREATE TRIGGER trg_audit_categories
  AFTER INSERT OR UPDATE OR DELETE ON public.categories
  FOR EACH ROW EXECUTE FUNCTION public.audit_row_change('category', '');

DROP TRIGGER IF EXISTS trg_audit_profiles ON public.profiles;
CREATE TRIGGER trg_audit_profiles
  AFTER INSERT OR UPDATE OR DELETE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.audit_row_change('staff', 'rating,rating_count,has_pin');

DROP TRIGGER IF EXISTS trg_audit_promos ON public.promos;
CREATE TRIGGER trg_audit_promos
  AFTER INSERT OR UPDATE OR DELETE ON public.promos
  FOR EACH ROW EXECUTE FUNCTION public.audit_row_change('promo', '');

DROP TRIGGER IF EXISTS trg_audit_outlets ON public.outlets;
CREATE TRIGGER trg_audit_outlets
  AFTER UPDATE ON public.outlets
  FOR EACH ROW EXECUTE FUNCTION public.audit_row_change('outlet', '');

DROP TRIGGER IF EXISTS trg_audit_expenses ON public.expenses;
CREATE TRIGGER trg_audit_expenses
  AFTER UPDATE OR DELETE ON public.expenses
  FOR EACH ROW EXECUTE FUNCTION public.audit_row_change('expense', 'shift_id');

-- 3. Pembatalan transaksi ----------------------------------------------------------------------
--    Aturan diperiksa di sini, apa pun layar yang memicunya:
--      success -> pending_void : izin requestVoid (atau voidTransaction), alasan wajib
--      * -> cancelled          : izin voidTransaction, alasan wajib, tidak terkunci slip gaji
--      pending_void -> success : izin voidTransaction (menolak pengajuan)
--    Kunci slip gaji berlaku untuk semua pemanggil, termasuk dasbor pengawas.
CREATE OR REPLACE FUNCTION public.guard_transaction_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;

  IF OLD.status = 'cancelled' THEN
    RAISE EXCEPTION 'Transaksi yang sudah dibatalkan tidak dapat diubah lagi';
  END IF;

  IF NEW.status = 'cancelled' AND EXISTS (
    SELECT 1
    FROM public.transaction_items AS i
    JOIN public.payslips AS slip ON slip.user_id = i.employee_id
    WHERE i.transaction_id = OLD.id
      AND slip.payment_status = 'paid'
      AND (OLD.created_at AT TIME ZONE 'Asia/Jakarta')::date BETWEEN slip.period_start AND slip.period_end
  ) THEN
    RAISE EXCEPTION 'Transaksi ini sudah masuk slip gaji yang dibayar, jadi tidak dapat dibatalkan';
  END IF;

  -- Tanpa pengguna (service role / dasbor pengawas): izin tidak diperiksa.
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.status = 'pending_void' THEN
    IF OLD.status <> 'success' THEN
      RAISE EXCEPTION 'Hanya transaksi berhasil yang dapat diajukan batal';
    END IF;
    IF NOT (public.has_permission('requestVoid') OR public.has_permission('voidTransaction')) THEN
      RAISE EXCEPTION 'Anda tidak punya izin mengajukan pembatalan' USING ERRCODE = '42501';
    END IF;
    IF NULLIF(trim(COALESCE(NEW.void_reason, '')), '') IS NULL THEN
      RAISE EXCEPTION 'Alasan pembatalan wajib diisi';
    END IF;
  ELSIF NEW.status = 'cancelled' THEN
    IF NOT public.has_permission('voidTransaction') THEN
      RAISE EXCEPTION 'Anda tidak punya izin membatalkan transaksi' USING ERRCODE = '42501';
    END IF;
    IF NULLIF(trim(COALESCE(NEW.void_reason, OLD.void_reason, '')), '') IS NULL THEN
      RAISE EXCEPTION 'Alasan pembatalan wajib diisi';
    END IF;
    NEW.void_reason := COALESCE(NULLIF(trim(COALESCE(NEW.void_reason, '')), ''), OLD.void_reason);
    NEW.voided_by := public.acting_staff_id();
  ELSIF NEW.status = 'success' THEN
    IF OLD.status <> 'pending_void' OR NOT public.has_permission('voidTransaction') THEN
      RAISE EXCEPTION 'Anda tidak punya izin menolak pengajuan pembatalan' USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_transactions_guard_status ON public.transactions;
CREATE TRIGGER trg_transactions_guard_status
  BEFORE UPDATE OF status ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.guard_transaction_status();

REVOKE ALL ON FUNCTION public.guard_transaction_status() FROM PUBLIC, anon, authenticated;

--    Sesudah status berubah: kembalikan stok produk (sekali, saat menjadi 'cancelled') dan catat audit.
CREATE OR REPLACE FUNCTION public.after_transaction_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NULL;
  END IF;

  IF NEW.status = 'cancelled' THEN
    -- Tanda untuk buku mutasi stok (migrasi 20261217): penambahan stok berikut adalah pembatalan.
    PERFORM set_config('barberease.stock_ctx', 'void:' || NEW.id::text, true);
    UPDATE public.products_services AS product
    SET stock = product.stock + sold.qty
    FROM (
      SELECT i.product_service_id, sum(i.quantity) AS qty
      FROM public.transaction_items AS i
      WHERE i.transaction_id = NEW.id
      GROUP BY i.product_service_id
    ) AS sold
    WHERE product.id = sold.product_service_id
      AND product.outlet_id = NEW.outlet_id
      AND product.type = 'product';
  END IF;

  PERFORM public.write_audit(
    NEW.outlet_id,
    CASE NEW.status
      WHEN 'cancelled' THEN 'void_transaction'
      WHEN 'pending_void' THEN 'transaction.void_request'
      ELSE 'transaction.void_reject'
    END,
    'transaction',
    NEW.id::text,
    CASE NEW.status
      WHEN 'cancelled' THEN 'Membatalkan transaksi: ' || COALESCE(NEW.void_reason, '-')
      WHEN 'pending_void' THEN 'Mengajukan pembatalan: ' || COALESCE(NEW.void_reason, '-')
      ELSE 'Menolak pengajuan pembatalan'
    END,
    jsonb_build_object('status', OLD.status),
    jsonb_build_object('status', NEW.status, 'void_reason', NEW.void_reason, 'total_amount', NEW.total_amount)
  );
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_transactions_after_status ON public.transactions;
CREATE TRIGGER trg_transactions_after_status
  AFTER UPDATE OF status ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.after_transaction_status();

REVOKE ALL ON FUNCTION public.after_transaction_status() FROM PUBLIC, anon, authenticated;

--    Aplikasi versi lama memanggil restore_stock sesudah membatalkan. Stok kini dikembalikan
--    trigger di atas, jadi panggilan itu dijadikan tanpa efek supaya stok tidak bertambah dua kali.
CREATE OR REPLACE FUNCTION public.restore_stock(product_id uuid, qty integer)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  RETURN;
END;
$$;

-- 4. Izin membuat transaksi dan mencatat pengeluaran --------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_transaction_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NEW.cashier_id IS NOT NULL
     AND NOT public.staff_has_permission(NEW.cashier_id, 'operatePos') THEN
    RAISE EXCEPTION 'Akun ini tidak punya izin mengoperasikan kasir' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_transactions_guard_insert ON public.transactions;
CREATE TRIGGER trg_transactions_guard_insert
  BEFORE INSERT ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.guard_transaction_insert();

REVOKE ALL ON FUNCTION public.guard_transaction_insert() FROM PUBLIC, anon, authenticated;

--    Mencatat pengeluaran: manageExpenses. Mengubah nominal/keterangan atau menghapus:
--    correctExpenses. Perubahan yang hanya menyentuh shift_id (dipasang sistem) tidak diperiksa.
CREATE OR REPLACE FUNCTION public.guard_expense_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NOT public.has_permission('manageExpenses') THEN
      RAISE EXCEPTION 'Anda tidak punya izin mencatat pengeluaran' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND (to_jsonb(NEW) - 'shift_id') = (to_jsonb(OLD) - 'shift_id') THEN
    RETURN NEW;
  END IF;

  IF NOT public.has_permission('correctExpenses') THEN
    RAISE EXCEPTION 'Anda tidak punya izin mengoreksi pengeluaran' USING ERRCODE = '42501';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_expenses_guard_write ON public.expenses;
CREATE TRIGGER trg_expenses_guard_write
  BEFORE INSERT OR UPDATE OR DELETE ON public.expenses
  FOR EACH ROW EXECUTE FUNCTION public.guard_expense_write();

REVOKE ALL ON FUNCTION public.guard_expense_write() FROM PUBLIC, anon, authenticated;

-- 5. Kunci komisi: aturan yang berlaku disalin ke baris item -----------------------------------
ALTER TABLE public.transaction_items ADD COLUMN IF NOT EXISTS commission_rule jsonb;

CREATE OR REPLACE FUNCTION public.snapshot_commission_rule()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.commission_rule IS NULL AND NEW.employee_id IS NOT NULL THEN
    SELECT jsonb_build_object(
      'commission_type', product.commission_type,
      'commission_value', product.commission_value,
      'employee_pct', staff.commission_percentage,
      'material_deduction_pct', outlet.material_deduction_pct,
      'employee_name', staff.name
    )
    INTO NEW.commission_rule
    FROM public.products_services AS product
    LEFT JOIN public.profiles AS staff ON staff.id = NEW.employee_id
    LEFT JOIN public.outlets AS outlet ON outlet.id = product.outlet_id
    WHERE product.id = NEW.product_service_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_transaction_items_commission_rule ON public.transaction_items;
CREATE TRIGGER trg_transaction_items_commission_rule
  BEFORE INSERT ON public.transaction_items
  FOR EACH ROW EXECUTE FUNCTION public.snapshot_commission_rule();

REVOKE ALL ON FUNCTION public.snapshot_commission_rule() FROM PUBLIC, anon, authenticated;

--    Status 'pending_void' (pengajuan batal) harus diizinkan aturan tabel. Skema awal hanya
--    mengenal 'success' dan 'cancelled', sehingga pengajuan batal ditolak database.
--    NOT VALID: baris lama tidak diperiksa ulang, hanya perubahan sesudah ini.
DO $$
DECLARE
  c record;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.transactions'::regclass AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%status%'
      AND pg_get_constraintdef(oid) NOT ILIKE '%payment%'
  LOOP
    EXECUTE format('ALTER TABLE public.transactions DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

ALTER TABLE public.transactions
  ADD CONSTRAINT transactions_status_check
  CHECK (status IN ('success', 'cancelled', 'pending_void')) NOT VALID;

--    Pembatalan lewat satu fungsi. Aturan akses tabel hanya mengizinkan pemilik mengubah transaksi,
--    jadi pengajuan oleh kasir (dan pembatalan oleh kasir berizin atau kasir PIN) harus lewat sini.
--    Izin, alasan, dan kunci slip gaji diperiksa trigger guard_transaction_status.
--    p_action: 'request' (ajukan), 'void' (batalkan / setujui pengajuan), 'reject' (tolak pengajuan).
CREATE OR REPLACE FUNCTION public.set_transaction_void(
  p_transaction_id uuid, p_action text, p_reason text DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_tx public.transactions%ROWTYPE;
  v_reason text := NULLIF(trim(COALESCE(p_reason, '')), '');
BEGIN
  SELECT * INTO v_tx FROM public.transactions WHERE id = p_transaction_id FOR UPDATE;
  IF NOT FOUND OR auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.profiles AS p
    WHERE p.id = auth.uid() AND (p.outlet_id = v_tx.outlet_id OR public.caller_owns_outlet(v_tx.outlet_id))
  ) THEN
    RAISE EXCEPTION 'Transaksi tidak ditemukan di outlet Anda' USING ERRCODE = '42501';
  END IF;

  IF v_tx.status = 'cancelled' THEN
    RAISE EXCEPTION 'Transaksi ini sudah dibatalkan';
  END IF;
  IF p_action = 'reject' AND v_tx.status <> 'pending_void' THEN
    RAISE EXCEPTION 'Tidak ada pengajuan pembatalan untuk transaksi ini';
  END IF;

  IF p_action = 'request' THEN
    UPDATE public.transactions SET status = 'pending_void', void_reason = v_reason WHERE id = p_transaction_id;
    RETURN 'pending_void';
  ELSIF p_action = 'void' THEN
    UPDATE public.transactions SET status = 'cancelled', void_reason = COALESCE(v_reason, void_reason)
    WHERE id = p_transaction_id;
    RETURN 'cancelled';
  ELSIF p_action = 'reject' THEN
    UPDATE public.transactions SET status = 'success', void_reason = NULL, voided_by = NULL
    WHERE id = p_transaction_id;
    RETURN 'success';
  END IF;
  RAISE EXCEPTION 'Tindakan pembatalan tidak dikenal';
END;
$$;

REVOKE ALL ON FUNCTION public.set_transaction_void(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_transaction_void(uuid, text, text) TO authenticated;

COMMIT;
