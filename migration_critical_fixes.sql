-- ==============================================================================
-- MIGRATION: CRITICAL SECURITY & INTEGRITY FIXES
-- Jalankan di SQL Editor Supabase Anda
-- ==============================================================================

-- 1. Atomic stock decrement untuk products_services (mencegah race condition)
CREATE OR REPLACE FUNCTION public.decrement_product_stock(p_id UUID, p_qty INT)
RETURNS VOID AS $$
BEGIN
  UPDATE public.products_services
  SET stock = GREATEST(0, stock - p_qty)
  WHERE id = p_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 2. Atomic stock decrement untuk internal_supplies
CREATE OR REPLACE FUNCTION public.decrement_supply_stock(p_id UUID, p_qty NUMERIC)
RETURNS VOID AS $$
BEGIN
  UPDATE public.internal_supplies
  SET stock = GREATEST(0, stock - p_qty)
  WHERE id = p_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 3. Hapus akun sendiri (profile + auth user)
CREATE OR REPLACE FUNCTION public.delete_own_account()
RETURNS VOID AS $$
BEGIN
  DELETE FROM public.profiles WHERE id = auth.uid();
  DELETE FROM auth.users WHERE id = auth.uid();
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;
