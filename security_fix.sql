-- ==========================================
-- SECURITY FIX: Role-Based RLS Policies
-- Jalankan di Supabase SQL Editor
-- ==========================================

-- 1. Helper function: get current user's role
CREATE OR REPLACE FUNCTION public.get_user_role()
RETURNS text AS $$
  SELECT role FROM public.profiles WHERE id = auth.uid();
$$ LANGUAGE sql SECURITY DEFINER;

-- 2. Fix handle_new_user: prevent client from setting 'owner' role on existing outlet
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger AS $$
DECLARE
  requested_role text;
  target_outlet uuid;
  existing_count int;
BEGIN
  target_outlet := (new.raw_user_meta_data->>'outlet_id')::uuid;
  requested_role := coalesce(new.raw_user_meta_data->>'role', 'employee');

  -- Only allow 'owner' if no profiles exist yet for this outlet (first user = creator)
  IF requested_role = 'owner' AND target_outlet IS NOT NULL THEN
    SELECT count(*) INTO existing_count FROM public.profiles WHERE outlet_id = target_outlet;
    IF existing_count > 0 THEN
      requested_role := 'employee';
    END IF;
  END IF;

  INSERT INTO public.profiles (id, email, name, role, outlet_id)
  VALUES (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'name', 'User Baru'),
    requested_role,
    target_outlet
  );
  RETURN new;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- ==========================================
-- 3. DROP ALL EXISTING POLICIES
-- ==========================================

-- Outlets
DROP POLICY IF EXISTS "Allow users to read their own outlet" ON public.outlets;
DROP POLICY IF EXISTS "Allow owners to update their own outlet" ON public.outlets;
DROP POLICY IF EXISTS "Allow anyone to insert outlet (registration)" ON public.outlets;

-- Profiles
DROP POLICY IF EXISTS "Allow users to select profiles in their outlet" ON public.profiles;
DROP POLICY IF EXISTS "Allow users to update profiles in their outlet" ON public.profiles;
DROP POLICY IF EXISTS "Allow profile insert on signup" ON public.profiles;

-- Categories
DROP POLICY IF EXISTS "Manage categories by outlet" ON public.categories;

-- Expense Categories
DROP POLICY IF EXISTS "Manage expense categories by outlet" ON public.expense_categories;

-- Products & Services
DROP POLICY IF EXISTS "Manage products_services by outlet" ON public.products_services;

-- Customers
DROP POLICY IF EXISTS "Manage customers by outlet" ON public.customers;

-- Bookings
DROP POLICY IF EXISTS "Manage bookings by outlet" ON public.bookings;

-- Queues
DROP POLICY IF EXISTS "Manage queues by outlet" ON public.queues;

-- Expenses
DROP POLICY IF EXISTS "Manage expenses by outlet" ON public.expenses;

-- Transactions
DROP POLICY IF EXISTS "Manage transactions by outlet" ON public.transactions;

-- Transaction Items
DROP POLICY IF EXISTS "Manage transaction items by outlet" ON public.transaction_items;

-- Attendance
DROP POLICY IF EXISTS "Manage attendance by outlet" ON public.attendance;

-- Payslips
DROP POLICY IF EXISTS "Manage payslips by outlet" ON public.payslips;

-- ==========================================
-- 4. CREATE NEW ROLE-BASED POLICIES
-- ==========================================

-- === OUTLETS ===
CREATE POLICY "outlets_select" ON public.outlets
  FOR SELECT USING (id = public.get_user_outlet_id());

CREATE POLICY "outlets_update" ON public.outlets
  FOR UPDATE USING (id = public.get_user_outlet_id() AND public.get_user_role() = 'owner');

CREATE POLICY "outlets_insert" ON public.outlets
  FOR INSERT WITH CHECK (true);

-- === PROFILES ===
CREATE POLICY "profiles_select" ON public.profiles
  FOR SELECT USING (outlet_id = public.get_user_outlet_id() OR id = auth.uid());

-- Users can update their own name/phone; owners can update anyone in their outlet
CREATE POLICY "profiles_update" ON public.profiles
  FOR UPDATE USING (
    id = auth.uid()
    OR (outlet_id = public.get_user_outlet_id() AND public.get_user_role() = 'owner')
  );

CREATE POLICY "profiles_insert" ON public.profiles
  FOR INSERT WITH CHECK (true);

-- Only owner can delete profiles (remove employees)
CREATE POLICY "profiles_delete" ON public.profiles
  FOR DELETE USING (
    outlet_id = public.get_user_outlet_id() AND public.get_user_role() = 'owner'
  );

-- === CATEGORIES ===
CREATE POLICY "categories_select" ON public.categories
  FOR SELECT USING (outlet_id = public.get_user_outlet_id());

CREATE POLICY "categories_insert" ON public.categories
  FOR INSERT WITH CHECK (
    outlet_id = public.get_user_outlet_id()
    AND public.get_user_role() IN ('owner', 'cashier')
  );

CREATE POLICY "categories_update" ON public.categories
  FOR UPDATE USING (
    outlet_id = public.get_user_outlet_id()
    AND public.get_user_role() IN ('owner', 'cashier')
  );

CREATE POLICY "categories_delete" ON public.categories
  FOR DELETE USING (
    outlet_id = public.get_user_outlet_id()
    AND public.get_user_role() = 'owner'
  );

-- === EXPENSE CATEGORIES ===
CREATE POLICY "expense_categories_select" ON public.expense_categories
  FOR SELECT USING (outlet_id = public.get_user_outlet_id());

CREATE POLICY "expense_categories_insert" ON public.expense_categories
  FOR INSERT WITH CHECK (
    outlet_id = public.get_user_outlet_id()
    AND public.get_user_role() IN ('owner', 'cashier')
  );

CREATE POLICY "expense_categories_update" ON public.expense_categories
  FOR UPDATE USING (
    outlet_id = public.get_user_outlet_id()
    AND public.get_user_role() IN ('owner', 'cashier')
  );

CREATE POLICY "expense_categories_delete" ON public.expense_categories
  FOR DELETE USING (
    outlet_id = public.get_user_outlet_id()
    AND public.get_user_role() = 'owner'
  );

-- === PRODUCTS & SERVICES ===
CREATE POLICY "products_services_select" ON public.products_services
  FOR SELECT USING (outlet_id = public.get_user_outlet_id());

CREATE POLICY "products_services_insert" ON public.products_services
  FOR INSERT WITH CHECK (
    outlet_id = public.get_user_outlet_id()
    AND public.get_user_role() IN ('owner', 'cashier')
  );

CREATE POLICY "products_services_update" ON public.products_services
  FOR UPDATE USING (
    outlet_id = public.get_user_outlet_id()
    AND public.get_user_role() IN ('owner', 'cashier')
  );

CREATE POLICY "products_services_delete" ON public.products_services
  FOR DELETE USING (
    outlet_id = public.get_user_outlet_id()
    AND public.get_user_role() = 'owner'
  );

-- === CUSTOMERS ===
CREATE POLICY "customers_select" ON public.customers
  FOR SELECT USING (outlet_id = public.get_user_outlet_id());

CREATE POLICY "customers_insert" ON public.customers
  FOR INSERT WITH CHECK (
    outlet_id = public.get_user_outlet_id()
    AND public.get_user_role() IN ('owner', 'cashier')
  );

CREATE POLICY "customers_update" ON public.customers
  FOR UPDATE USING (
    outlet_id = public.get_user_outlet_id()
    AND public.get_user_role() IN ('owner', 'cashier')
  );

CREATE POLICY "customers_delete" ON public.customers
  FOR DELETE USING (
    outlet_id = public.get_user_outlet_id()
    AND public.get_user_role() = 'owner'
  );

-- === BOOKINGS ===
CREATE POLICY "bookings_select" ON public.bookings
  FOR SELECT USING (outlet_id = public.get_user_outlet_id());

CREATE POLICY "bookings_insert" ON public.bookings
  FOR INSERT WITH CHECK (
    outlet_id = public.get_user_outlet_id()
    AND public.get_user_role() IN ('owner', 'cashier')
  );

CREATE POLICY "bookings_update" ON public.bookings
  FOR UPDATE USING (
    outlet_id = public.get_user_outlet_id()
    AND public.get_user_role() IN ('owner', 'cashier')
  );

CREATE POLICY "bookings_delete" ON public.bookings
  FOR DELETE USING (
    outlet_id = public.get_user_outlet_id()
    AND public.get_user_role() = 'owner'
  );

-- === QUEUES ===
CREATE POLICY "queues_select" ON public.queues
  FOR SELECT USING (outlet_id = public.get_user_outlet_id());

CREATE POLICY "queues_insert" ON public.queues
  FOR INSERT WITH CHECK (
    outlet_id = public.get_user_outlet_id()
    AND public.get_user_role() IN ('owner', 'cashier')
  );

CREATE POLICY "queues_update" ON public.queues
  FOR UPDATE USING (
    outlet_id = public.get_user_outlet_id()
    AND public.get_user_role() IN ('owner', 'cashier')
  );

CREATE POLICY "queues_delete" ON public.queues
  FOR DELETE USING (
    outlet_id = public.get_user_outlet_id()
    AND public.get_user_role() = 'owner'
  );

-- === EXPENSES ===
CREATE POLICY "expenses_select" ON public.expenses
  FOR SELECT USING (outlet_id = public.get_user_outlet_id());

CREATE POLICY "expenses_insert" ON public.expenses
  FOR INSERT WITH CHECK (
    outlet_id = public.get_user_outlet_id()
    AND public.get_user_role() IN ('owner', 'cashier')
  );

CREATE POLICY "expenses_update" ON public.expenses
  FOR UPDATE USING (
    outlet_id = public.get_user_outlet_id()
    AND public.get_user_role() IN ('owner', 'cashier')
  );

CREATE POLICY "expenses_delete" ON public.expenses
  FOR DELETE USING (
    outlet_id = public.get_user_outlet_id()
    AND public.get_user_role() = 'owner'
  );

-- === TRANSACTIONS ===
CREATE POLICY "transactions_select" ON public.transactions
  FOR SELECT USING (outlet_id = public.get_user_outlet_id());

CREATE POLICY "transactions_insert" ON public.transactions
  FOR INSERT WITH CHECK (
    outlet_id = public.get_user_outlet_id()
    AND public.get_user_role() IN ('owner', 'cashier')
  );

-- Only owner can update transactions (e.g. change payment method, void)
CREATE POLICY "transactions_update" ON public.transactions
  FOR UPDATE USING (
    outlet_id = public.get_user_outlet_id()
    AND public.get_user_role() = 'owner'
  );

-- No delete — use void (status = 'cancelled') instead
CREATE POLICY "transactions_delete" ON public.transactions
  FOR DELETE USING (false);

-- === TRANSACTION ITEMS ===
CREATE POLICY "transaction_items_select" ON public.transaction_items
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.transactions
      WHERE public.transactions.id = transaction_id
      AND public.transactions.outlet_id = public.get_user_outlet_id()
    )
  );

CREATE POLICY "transaction_items_insert" ON public.transaction_items
  FOR INSERT WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.transactions
      WHERE public.transactions.id = transaction_id
      AND public.transactions.outlet_id = public.get_user_outlet_id()
    )
    AND public.get_user_role() IN ('owner', 'cashier')
  );

CREATE POLICY "transaction_items_delete" ON public.transaction_items
  FOR DELETE USING (false);

-- === ATTENDANCE ===
CREATE POLICY "attendance_select" ON public.attendance
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE public.profiles.id = user_id
      AND public.profiles.outlet_id = public.get_user_outlet_id()
    )
  );

-- All roles can insert attendance (employees check themselves in)
CREATE POLICY "attendance_insert" ON public.attendance
  FOR INSERT WITH CHECK (
    user_id = auth.uid()
    OR (public.get_user_role() IN ('owner', 'cashier')
        AND EXISTS (
          SELECT 1 FROM public.profiles
          WHERE public.profiles.id = user_id
          AND public.profiles.outlet_id = public.get_user_outlet_id()
        ))
  );

-- Users can update their own attendance; owners can update any
CREATE POLICY "attendance_update" ON public.attendance
  FOR UPDATE USING (
    user_id = auth.uid()
    OR public.get_user_role() = 'owner'
  );

CREATE POLICY "attendance_delete" ON public.attendance
  FOR DELETE USING (public.get_user_role() = 'owner');

-- === PAYSLIPS ===
-- Employees can see their own; owner sees all in outlet
CREATE POLICY "payslips_select" ON public.payslips
  FOR SELECT USING (
    user_id = auth.uid()
    OR (public.get_user_role() = 'owner'
        AND EXISTS (
          SELECT 1 FROM public.profiles
          WHERE public.profiles.id = user_id
          AND public.profiles.outlet_id = public.get_user_outlet_id()
        ))
  );

CREATE POLICY "payslips_insert" ON public.payslips
  FOR INSERT WITH CHECK (
    public.get_user_role() = 'owner'
    AND EXISTS (
      SELECT 1 FROM public.profiles
      WHERE public.profiles.id = user_id
      AND public.profiles.outlet_id = public.get_user_outlet_id()
    )
  );

CREATE POLICY "payslips_update" ON public.payslips
  FOR UPDATE USING (
    public.get_user_role() = 'owner'
    AND EXISTS (
      SELECT 1 FROM public.profiles
      WHERE public.profiles.id = user_id
      AND public.profiles.outlet_id = public.get_user_outlet_id()
    )
  );

CREATE POLICY "payslips_delete" ON public.payslips
  FOR DELETE USING (
    public.get_user_role() = 'owner'
  );

-- ==========================================
-- 5. ATOMIC QUEUE NUMBER (fix race condition)
-- ==========================================
CREATE OR REPLACE FUNCTION public.next_queue_number(p_outlet_id uuid, p_date date)
RETURNS int AS $$
DECLARE
  next_num int;
BEGIN
  SELECT coalesce(max(queue_number), 0) + 1
    INTO next_num
    FROM public.queues
   WHERE outlet_id = p_outlet_id AND date = p_date
   FOR UPDATE;
  RETURN next_num;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- ==========================================
-- 6. ATOMIC POS CHECKOUT (database transaction)
-- ==========================================
CREATE OR REPLACE FUNCTION public.process_checkout(
  p_outlet_id uuid,
  p_customer_id uuid,
  p_cashier_id uuid,
  p_total_amount numeric,
  p_discount numeric,
  p_payment_method text,
  p_cash_received numeric,
  p_items jsonb
)
RETURNS uuid AS $$
DECLARE
  tx_id uuid;
  item jsonb;
  comm numeric;
  svc_type text;
BEGIN
  INSERT INTO public.transactions (outlet_id, customer_id, cashier_id, total_amount, discount, payment_method, status, cash_received)
  VALUES (p_outlet_id, p_customer_id, p_cashier_id, p_total_amount, p_discount, p_payment_method, 'success', p_cash_received)
  RETURNING id INTO tx_id;

  FOR item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    SELECT type INTO svc_type FROM public.products_services WHERE id = (item->>'product_service_id')::uuid;

    comm := coalesce((item->>'commission_amount')::numeric, 0);

    INSERT INTO public.transaction_items (transaction_id, product_service_id, quantity, price, employee_id, commission_amount)
    VALUES (
      tx_id,
      (item->>'product_service_id')::uuid,
      (item->>'quantity')::int,
      (item->>'price')::numeric,
      NULLIF(item->>'employee_id', '')::uuid,
      comm
    );

    IF svc_type = 'product' THEN
      UPDATE public.products_services
         SET stock = stock - (item->>'quantity')::int
       WHERE id = (item->>'product_service_id')::uuid;
    END IF;
  END LOOP;

  RETURN tx_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- ==========================================
-- 7. PUBLIC BOOKING: anon RLS policies
-- ==========================================

-- Allow anonymous users to read outlet info
CREATE POLICY "outlets_select_anon" ON public.outlets
  FOR SELECT TO anon USING (true);

-- Allow anonymous to read services
CREATE POLICY "products_services_select_anon" ON public.products_services
  FOR SELECT TO anon USING (true);

-- Allow anonymous to read barber profiles (employees)
CREATE POLICY "profiles_select_anon" ON public.profiles
  FOR SELECT TO anon USING (role = 'employee');

-- Allow anonymous to read bookings (for availability check)
CREATE POLICY "bookings_select_anon" ON public.bookings
  FOR SELECT TO anon USING (true);

-- Allow anonymous to insert bookings
CREATE POLICY "bookings_insert_anon" ON public.bookings
  FOR INSERT TO anon WITH CHECK (true);

-- Allow anonymous to insert customers (for public booking form)
CREATE POLICY "customers_select_anon" ON public.customers
  FOR SELECT TO anon USING (true);

CREATE POLICY "customers_insert_anon" ON public.customers
  FOR INSERT TO anon WITH CHECK (true);

CREATE POLICY "customers_update_anon" ON public.customers
  FOR UPDATE TO anon USING (true);
