-- ==========================================
-- MIGRATION: Multi-Branch (Multi-Outlet) Support
-- Jalankan di SQL Editor Supabase
-- ==========================================

-- 1. Tabel junction owner ↔ outlet
CREATE TABLE IF NOT EXISTS public.owner_outlets (
    id uuid DEFAULT uuid_generate_v4() PRIMARY KEY,
    owner_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
    outlet_id uuid REFERENCES public.outlets(id) ON DELETE CASCADE NOT NULL,
    created_at timestamptz DEFAULT now() NOT NULL,
    UNIQUE (owner_id, outlet_id)
);

ALTER TABLE public.owner_outlets ENABLE ROW LEVEL SECURITY;

-- 2. RLS policies untuk owner_outlets
CREATE POLICY "owner_outlets_select" ON public.owner_outlets
    FOR SELECT USING (owner_id = auth.uid());

CREATE POLICY "owner_outlets_insert" ON public.owner_outlets
    FOR INSERT WITH CHECK (
        owner_id = auth.uid()
        AND (SELECT role FROM public.profiles WHERE id = auth.uid()) = 'owner'
    );

CREATE POLICY "owner_outlets_delete" ON public.owner_outlets
    FOR DELETE USING (
        owner_id = auth.uid()
        AND (SELECT role FROM public.profiles WHERE id = auth.uid()) = 'owner'
    );

-- 3. Backfill: masukkan semua owner existing ke owner_outlets
INSERT INTO public.owner_outlets (owner_id, outlet_id)
SELECT id, outlet_id FROM public.profiles
WHERE role = 'owner' AND outlet_id IS NOT NULL
ON CONFLICT DO NOTHING;

-- 4. Update outlets_select agar owner bisa lihat semua outlet miliknya (untuk switcher)
DROP POLICY IF EXISTS "outlets_select" ON public.outlets;
CREATE POLICY "outlets_select" ON public.outlets
    FOR SELECT USING (
        id = public.get_user_outlet_id()
        OR EXISTS (
            SELECT 1 FROM public.owner_outlets
            WHERE owner_outlets.owner_id = auth.uid()
              AND owner_outlets.outlet_id = outlets.id
        )
    );

-- 5. Update outlets_update agar owner bisa edit semua outlet miliknya
DROP POLICY IF EXISTS "outlets_update" ON public.outlets;
CREATE POLICY "outlets_update" ON public.outlets
    FOR UPDATE USING (
        (id = public.get_user_outlet_id() AND public.get_user_role() = 'owner')
        OR EXISTS (
            SELECT 1 FROM public.owner_outlets
            WHERE owner_outlets.owner_id = auth.uid()
              AND owner_outlets.outlet_id = outlets.id
        )
    );
