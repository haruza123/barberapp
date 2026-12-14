-- ==============================================================================
-- SKRIP FINALISASI BASIS DATA PRODUCTION (BARBEREASE POS)
-- Jalankan skrip ini di SQL Editor Dashboard Supabase Anda
-- ==============================================================================

-- 1. Tambah kolom image_url ke tabel products_services jika belum ada
ALTER TABLE public.products_services 
  ADD COLUMN IF NOT EXISTS image_url text;

-- 2. Pastikan tabel junction multi-cabang (owner_outlets) memiliki UNIQUE constraint
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'owner_outlets_owner_outlet_unique'
  ) THEN
    ALTER TABLE public.owner_outlets
      ADD CONSTRAINT owner_outlets_owner_outlet_unique UNIQUE (owner_id, outlet_id);
  END IF;
END $$;

-- 3. Buat tabel audit_logs untuk rekam jejak aktivitas operasional
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid NOT NULL DEFAULT uuid_generate_v4(),
  outlet_id uuid NOT NULL REFERENCES public.outlets(id) ON DELETE CASCADE,
  user_id uuid,
  user_name text,
  action text NOT NULL,
  target_type text NOT NULL,
  target_id text,
  details text,
  created_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now()),
  CONSTRAINT audit_logs_pkey PRIMARY KEY (id)
);

-- 4. Aktifkan Row Level Security (RLS) di SELURUH tabel untuk keamanan publik
ALTER TABLE public.outlets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products_services ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.queues ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expense_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transaction_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payslips ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.owner_outlets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- 5. Helper Functions untuk RLS
CREATE OR REPLACE FUNCTION public.get_user_outlet_id()
RETURNS uuid AS $$
  SELECT outlet_id FROM public.profiles WHERE id = auth.uid();
$$ LANGUAGE sql STABLE SECURITY DEFINER;

CREATE OR REPLACE FUNCTION public.get_user_role()
RETURNS text AS $$
  SELECT role FROM public.profiles WHERE id = auth.uid();
$$ LANGUAGE sql STABLE SECURITY DEFINER;

-- 6. View Aman untuk Booking Pelanggan Publik (Hanya mengekspos id, nama, outlet_id)
CREATE OR REPLACE VIEW public.barbers_public AS
SELECT id, name, outlet_id
FROM public.profiles
WHERE role = 'employee';

-- Berikan izin akses view untuk publik anonim & user login
GRANT SELECT ON public.barbers_public TO anon;
GRANT SELECT ON public.barbers_public TO authenticated;

-- 7. Policy Audit Logs
DROP POLICY IF EXISTS "audit_logs_select" ON public.audit_logs;
CREATE POLICY "audit_logs_select" ON public.audit_logs
  FOR SELECT USING (outlet_id = public.get_user_outlet_id() AND public.get_user_role() = 'owner');

DROP POLICY IF EXISTS "audit_logs_insert" ON public.audit_logs;
CREATE POLICY "audit_logs_insert" ON public.audit_logs
  FOR INSERT WITH CHECK (outlet_id = public.get_user_outlet_id());

-- 8. RPC insert_audit_log (Mempermudah client mencatat audit log)
CREATE OR REPLACE FUNCTION public.insert_audit_log(
  p_action text,
  p_target_type text,
  p_target_id text DEFAULT NULL,
  p_details text DEFAULT NULL
)
RETURNS void AS $$
BEGIN
  INSERT INTO public.audit_logs (outlet_id, user_id, user_name, action, target_type, target_id, details)
  VALUES (
    public.get_user_outlet_id(),
    auth.uid(),
    (SELECT name FROM public.profiles WHERE id = auth.uid()),
    p_action,
    p_target_type,
    p_target_id,
    p_details
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

GRANT EXECUTE ON FUNCTION public.insert_audit_log TO authenticated;

-- 9. Trigger Otomatis Log Void Transaksi
CREATE OR REPLACE FUNCTION public.log_transaction_void()
RETURNS trigger AS $$
BEGIN
  IF OLD.status = 'success' AND NEW.status = 'cancelled' THEN
    INSERT INTO public.audit_logs (outlet_id, user_id, user_name, action, target_type, target_id, details)
    VALUES (
      NEW.outlet_id,
      NEW.voided_by,
      (SELECT name FROM public.profiles WHERE id = NEW.voided_by),
      'void_transaction',
      'transaction',
      NEW.id::text,
      'Void transaksi senilai ' || to_char(NEW.total_amount, 'FM999,999,999') || '. Alasan: ' || coalesce(NEW.void_reason, '-')
    );
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS trg_log_void ON public.transactions;
CREATE TRIGGER trg_log_void
  AFTER UPDATE ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.log_transaction_void();
