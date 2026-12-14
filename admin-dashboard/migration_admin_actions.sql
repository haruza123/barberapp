-- ============================================================================
-- BARBEREASE ADMIN DASHBOARD - MIGRATION: admin_actions table
-- Run in Supabase Dashboard → SQL Editor. Idempotent (safe to run repeatedly).
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.admin_actions (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  admin_email text NOT NULL,
  action text NOT NULL,
  target_type text NOT NULL,
  target_id text,
  details text,
  created_at timestamptz DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_admin_actions_created ON public.admin_actions(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_actions_action ON public.admin_actions(action);
