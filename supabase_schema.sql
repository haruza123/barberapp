-- ==========================================
-- SKEMA BASIS DATA APLIKASI BARBER
-- Silakan salin dan jalankan skrip ini di SQL Editor Supabase Anda.
-- ==========================================

-- Mengaktifkan ekstensi UUID
create extension if not exists "uuid-ossp";

-- 1. TABEL OUTLET
create table public.outlets (
    id uuid default uuid_generate_v4() primary key,
    name text not null,
    phone text,
    address text,
    shift_start_time time default '09:00:00'::time,
    created_at timestamp with time zone default timezone('utc'::text, now()) not null,
    latitude numeric,
    longitude numeric,
    geofence_radius_m integer default 100,
    wifi_ssid text,
    qris_data text,
    material_deduction_pct numeric(5,2) default 30.00
);

-- 2. TABEL PROFIL PENGGUNA (Terkoneksi dengan auth.users Supabase)
create table public.profiles (
    id uuid references auth.users on delete cascade primary key,
    outlet_id uuid references public.outlets on delete cascade,
    name text not null,
    phone text,
    email text not null,
    role text not null check (role in ('owner', 'cashier', 'employee')),
    basic_salary numeric(12, 2) default 0.00,
    commission_percentage numeric(5, 2) default 0.00, -- contoh: 30.00 untuk 30%
    created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- 3. TABEL KATEGORI (Produk atau Jasa)
create table public.categories (
    id uuid default uuid_generate_v4() primary key,
    outlet_id uuid references public.outlets on delete cascade not null,
    name text not null,
    type text not null check (type in ('product', 'service')),
    created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- 4. TABEL PRODUK & LAYANAN (JASA)
create table public.products_services (
    id uuid default uuid_generate_v4() primary key,
    outlet_id uuid references public.outlets on delete cascade not null,
    category_id uuid references public.categories on delete set null,
    name text not null,
    price numeric(12, 2) not null,
    cost_price numeric(12, 2) default 0.00, -- harga modal (untuk laba/rugi)
    type text not null check (type in ('product', 'service')),
    stock integer default 0, -- jika tipe produk fisik
    commission_type text default 'percentage' check (commission_type in ('percentage', 'fixed')),
    commission_value numeric(12, 2) default 0.00, -- nilai komisi (bisa persen atau nominal rupiah)
    duration integer default 30, -- durasi layanan dalam menit
    created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- 5. TABEL PELANGGAN
create table public.customers (
    id uuid default uuid_generate_v4() primary key,
    outlet_id uuid references public.outlets on delete cascade not null,
    name text not null,
    phone text,
    email text,
    created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- 6. TABEL BOOKING (Pemesanan Jadwal Cukur)
create table public.bookings (
    id uuid default uuid_generate_v4() primary key,
    outlet_id uuid references public.outlets on delete cascade not null,
    customer_id uuid references public.customers on delete cascade not null,
    employee_id uuid references public.profiles on delete set null, -- stylist yang dipesan
    booking_date date not null,
    start_time time not null,
    end_time time not null,
    status text default 'pending' not null check (status in ('pending', 'confirmed', 'cancelled', 'done')),
    service_id uuid references public.products_services on delete set null,
    created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- 7. TABEL NOMOR ANTREAN (Real-time Queue)
create table public.queues (
    id uuid default uuid_generate_v4() primary key,
    outlet_id uuid references public.outlets on delete cascade not null,
    booking_id uuid references public.bookings on delete cascade, -- bisa kosong jika antrean langsung (walk-in)
    queue_number integer not null,
    date date default current_date not null,
    status text default 'waiting' not null check (status in ('waiting', 'serving', 'done', 'skipped')),
    created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- 8. TABEL KATEGORI PENGELUARAN
create table public.expense_categories (
    id uuid default uuid_generate_v4() primary key,
    outlet_id uuid references public.outlets on delete cascade not null,
    name text not null,
    created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- 9. TABEL PENGELUARAN
create table public.expenses (
    id uuid default uuid_generate_v4() primary key,
    outlet_id uuid references public.outlets on delete cascade not null,
    category_id uuid references public.expense_categories on delete set null,
    amount numeric(12, 2) not null,
    description text,
    cashier_id uuid references public.profiles on delete set null, -- kasir/owner yang menginput
    expense_date date default current_date not null,
    created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- 10. TABEL TRANSAKSI UTAMA (POS)
create table public.transactions (
    id uuid default uuid_generate_v4() primary key,
    outlet_id uuid references public.outlets on delete cascade not null,
    customer_id uuid references public.customers on delete set null,
    cashier_id uuid references public.profiles on delete set null, -- kasir yang memproses
    total_amount numeric(12, 2) not null,
    discount numeric(12, 2) default 0.00,
    payment_method text not null check (payment_method in ('cash', 'qris', 'transfer', 'card')),
    status text default 'success' not null check (status in ('success', 'cancelled')),
    cash_received numeric(12, 2),
    voided_by uuid references public.profiles,
    void_reason text,
    created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- 11. TABEL DETAIL TRANSAKSI (Item yang dibeli)
create table public.transaction_items (
    id uuid default uuid_generate_v4() primary key,
    transaction_id uuid references public.transactions on delete cascade not null,
    product_service_id uuid references public.products_services on delete set null not null,
    quantity integer default 1 not null,
    price numeric(12, 2) not null, -- harga beli pada saat transaksi
    employee_id uuid references public.profiles on delete set null, -- stylist/karyawan yang melayani item ini
    commission_amount numeric(12, 2) default 0.00, -- jumlah komisi terhitung untuk stylist
    created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- 12. TABEL ABSENSI KARYAWAN
create table public.attendance (
    id uuid default uuid_generate_v4() primary key,
    user_id uuid references public.profiles on delete cascade not null,
    date date default current_date not null,
    check_in time,
    check_out time,
    status text not null check (status in ('present', 'late', 'absent', 'leave')),
    notes text,
    created_at timestamp with time zone default timezone('utc'::text, now()) not null,
    check_in_photo text,
    check_in_latitude numeric,
    check_in_longitude numeric,
    check_in_wifi text,
    check_out_photo text,
    check_out_latitude numeric,
    check_out_longitude numeric,
    check_out_wifi text,
    unique (user_id, date)
);

-- 13. TABEL SLIP GAJI
create table public.payslips (
    id uuid default uuid_generate_v4() primary key,
    user_id uuid references public.profiles on delete cascade not null,
    period_start date not null,
    period_end date not null,
    basic_salary numeric(12, 2) not null,
    total_commission numeric(12, 2) default 0.00,
    allowances numeric(12, 2) default 0.00, -- tunjangan
    deductions numeric(12, 2) default 0.00, -- potongan
    net_salary numeric(12, 2) not null, -- total bersih
    payment_status text default 'pending' not null check (payment_status in ('pending', 'paid')),
    paid_at timestamp with time zone,
    created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- ==========================================
-- ROW LEVEL SECURITY (RLS) & TRIGGER OTOMATIS
-- ==========================================

-- Aktifkan RLS pada tabel profiles agar pengguna hanya dapat mengakses profil sesuai tenant
alter table public.profiles enable row level security;
alter table public.categories enable row level security;
alter table public.products_services enable row level security;
alter table public.customers enable row level security;
alter table public.bookings enable row level security;
alter table public.queues enable row level security;
alter table public.expenses enable row level security;
alter table public.transactions enable row level security;
alter table public.transaction_items enable row level security;
alter table public.attendance enable row level security;
alter table public.payslips enable row level security;

-- Trigger untuk membuat profil pengguna baru otomatis setelah sign up di auth.users Supabase
-- SECURED: hanya izinkan role 'owner' jika belum ada profil di outlet tersebut
create or replace function public.handle_new_user()
returns trigger as $$
declare
  requested_role text;
  target_outlet uuid;
  existing_count int;
begin
  target_outlet := (new.raw_user_meta_data->>'outlet_id')::uuid;
  requested_role := coalesce(new.raw_user_meta_data->>'role', 'employee');

  if requested_role = 'owner' and target_outlet is not null then
    select count(*) into existing_count from public.profiles where outlet_id = target_outlet;
    if existing_count > 0 then
      requested_role := 'employee';
    end if;
  end if;

  insert into public.profiles (id, email, name, role, outlet_id)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'name', 'User Baru'),
    requested_role,
    target_outlet
  );
  return new;
end;
$$ language plpgsql security definer;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- Enable RLS on remaining tables
alter table public.outlets enable row level security;
alter table public.expense_categories enable row level security;

-- Security Helper Functions
create or replace function public.get_user_outlet_id()
returns uuid as $$
  select outlet_id from public.profiles where id = auth.uid();
$$ language sql security definer;

create or replace function public.get_user_role()
returns text as $$
  select role from public.profiles where id = auth.uid();
$$ language sql security definer;

-- ==========================================
-- ROLE-BASED RLS POLICIES
-- Owner: full access | Cashier: create/read/update | Employee: read only
-- ==========================================

-- Outlets
create policy "outlets_select" on public.outlets
  for select using (id = public.get_user_outlet_id());
create policy "outlets_update" on public.outlets
  for update using (id = public.get_user_outlet_id() and public.get_user_role() = 'owner');
create policy "outlets_insert" on public.outlets
  for insert with check (true);

-- Profiles
create policy "profiles_select" on public.profiles
  for select using (outlet_id = public.get_user_outlet_id() or id = auth.uid());
create policy "profiles_update" on public.profiles
  for update using (
    id = auth.uid()
    or (outlet_id = public.get_user_outlet_id() and public.get_user_role() = 'owner')
  );
create policy "profiles_insert" on public.profiles
  for insert with check (true);
create policy "profiles_delete" on public.profiles
  for delete using (outlet_id = public.get_user_outlet_id() and public.get_user_role() = 'owner');

-- Categories
create policy "categories_select" on public.categories
  for select using (outlet_id = public.get_user_outlet_id());
create policy "categories_insert" on public.categories
  for insert with check (outlet_id = public.get_user_outlet_id() and public.get_user_role() in ('owner', 'cashier'));
create policy "categories_update" on public.categories
  for update using (outlet_id = public.get_user_outlet_id() and public.get_user_role() in ('owner', 'cashier'));
create policy "categories_delete" on public.categories
  for delete using (outlet_id = public.get_user_outlet_id() and public.get_user_role() = 'owner');

-- Expense Categories
create policy "expense_categories_select" on public.expense_categories
  for select using (outlet_id = public.get_user_outlet_id());
create policy "expense_categories_insert" on public.expense_categories
  for insert with check (outlet_id = public.get_user_outlet_id() and public.get_user_role() in ('owner', 'cashier'));
create policy "expense_categories_update" on public.expense_categories
  for update using (outlet_id = public.get_user_outlet_id() and public.get_user_role() in ('owner', 'cashier'));
create policy "expense_categories_delete" on public.expense_categories
  for delete using (outlet_id = public.get_user_outlet_id() and public.get_user_role() = 'owner');

-- Products & Services
create policy "products_services_select" on public.products_services
  for select using (outlet_id = public.get_user_outlet_id());
create policy "products_services_insert" on public.products_services
  for insert with check (outlet_id = public.get_user_outlet_id() and public.get_user_role() in ('owner', 'cashier'));
create policy "products_services_update" on public.products_services
  for update using (outlet_id = public.get_user_outlet_id() and public.get_user_role() in ('owner', 'cashier'));
create policy "products_services_delete" on public.products_services
  for delete using (outlet_id = public.get_user_outlet_id() and public.get_user_role() = 'owner');

-- Customers
create policy "customers_select" on public.customers
  for select using (outlet_id = public.get_user_outlet_id());
create policy "customers_insert" on public.customers
  for insert with check (outlet_id = public.get_user_outlet_id() and public.get_user_role() in ('owner', 'cashier'));
create policy "customers_update" on public.customers
  for update using (outlet_id = public.get_user_outlet_id() and public.get_user_role() in ('owner', 'cashier'));
create policy "customers_delete" on public.customers
  for delete using (outlet_id = public.get_user_outlet_id() and public.get_user_role() = 'owner');

-- Bookings
create policy "bookings_select" on public.bookings
  for select using (outlet_id = public.get_user_outlet_id());
create policy "bookings_insert" on public.bookings
  for insert with check (outlet_id = public.get_user_outlet_id() and public.get_user_role() in ('owner', 'cashier'));
create policy "bookings_update" on public.bookings
  for update using (outlet_id = public.get_user_outlet_id() and public.get_user_role() in ('owner', 'cashier'));
create policy "bookings_delete" on public.bookings
  for delete using (outlet_id = public.get_user_outlet_id() and public.get_user_role() = 'owner');

-- Queues
create policy "queues_select" on public.queues
  for select using (outlet_id = public.get_user_outlet_id());
create policy "queues_insert" on public.queues
  for insert with check (outlet_id = public.get_user_outlet_id() and public.get_user_role() in ('owner', 'cashier'));
create policy "queues_update" on public.queues
  for update using (outlet_id = public.get_user_outlet_id() and public.get_user_role() in ('owner', 'cashier'));
create policy "queues_delete" on public.queues
  for delete using (outlet_id = public.get_user_outlet_id() and public.get_user_role() = 'owner');

-- Expenses
create policy "expenses_select" on public.expenses
  for select using (outlet_id = public.get_user_outlet_id());
create policy "expenses_insert" on public.expenses
  for insert with check (outlet_id = public.get_user_outlet_id() and public.get_user_role() in ('owner', 'cashier'));
create policy "expenses_update" on public.expenses
  for update using (outlet_id = public.get_user_outlet_id() and public.get_user_role() in ('owner', 'cashier'));
create policy "expenses_delete" on public.expenses
  for delete using (outlet_id = public.get_user_outlet_id() and public.get_user_role() = 'owner');

-- Transactions (owner-only update for payment method change/void, no delete)
create policy "transactions_select" on public.transactions
  for select using (outlet_id = public.get_user_outlet_id());
create policy "transactions_insert" on public.transactions
  for insert with check (outlet_id = public.get_user_outlet_id() and public.get_user_role() in ('owner', 'cashier'));
create policy "transactions_update" on public.transactions
  for update using (outlet_id = public.get_user_outlet_id() and public.get_user_role() = 'owner');
create policy "transactions_delete" on public.transactions
  for delete using (false);

-- Transaction Items
create policy "transaction_items_select" on public.transaction_items
  for select using (
    exists (select 1 from public.transactions where public.transactions.id = transaction_id and public.transactions.outlet_id = public.get_user_outlet_id())
  );
create policy "transaction_items_insert" on public.transaction_items
  for insert with check (
    exists (select 1 from public.transactions where public.transactions.id = transaction_id and public.transactions.outlet_id = public.get_user_outlet_id())
    and public.get_user_role() in ('owner', 'cashier')
  );
create policy "transaction_items_delete" on public.transaction_items
  for delete using (false);

-- Attendance (employees can insert/update own, owner can manage all)
create policy "attendance_select" on public.attendance
  for select using (
    exists (select 1 from public.profiles where public.profiles.id = user_id and public.profiles.outlet_id = public.get_user_outlet_id())
  );
create policy "attendance_insert" on public.attendance
  for insert with check (
    user_id = auth.uid()
    or (public.get_user_role() in ('owner', 'cashier')
        and exists (select 1 from public.profiles where public.profiles.id = user_id and public.profiles.outlet_id = public.get_user_outlet_id()))
  );
create policy "attendance_update" on public.attendance
  for update using (user_id = auth.uid() or public.get_user_role() = 'owner');
create policy "attendance_delete" on public.attendance
  for delete using (public.get_user_role() = 'owner');

-- Payslips (employees see own, owner manages all)
create policy "payslips_select" on public.payslips
  for select using (
    user_id = auth.uid()
    or (public.get_user_role() = 'owner'
        and exists (select 1 from public.profiles where public.profiles.id = user_id and public.profiles.outlet_id = public.get_user_outlet_id()))
  );
create policy "payslips_insert" on public.payslips
  for insert with check (
    public.get_user_role() = 'owner'
    and exists (select 1 from public.profiles where public.profiles.id = user_id and public.profiles.outlet_id = public.get_user_outlet_id())
  );
create policy "payslips_update" on public.payslips
  for update using (
    public.get_user_role() = 'owner'
    and exists (select 1 from public.profiles where public.profiles.id = user_id and public.profiles.outlet_id = public.get_user_outlet_id())
  );
create policy "payslips_delete" on public.payslips
  for delete using (public.get_user_role() = 'owner');

-- DATABASE FUNCTIONS FOR ATOMIC STOCK UPDATES (Prevents Race Conditions)

create or replace function public.reduce_stock(product_id uuid, qty integer)
returns void as $$
begin
  update public.products_services
  set stock = greatest(0, stock - qty)
  where id = product_id
    and outlet_id = (select outlet_id from public.profiles where id = auth.uid());
end;
$$ language plpgsql security definer;

create or replace function public.restore_stock(product_id uuid, qty integer)
returns void as $$
begin
  update public.products_services
  set stock = stock + qty
  where id = product_id
    and outlet_id = (select outlet_id from public.profiles where id = auth.uid());
end;
$$ language plpgsql security definer;

-- ==========================================
-- 14. TABEL MULTI-BRANCH (Owner ↔ Outlet Junction)
-- ==========================================

create table public.owner_outlets (
    id uuid default uuid_generate_v4() primary key,
    owner_id uuid references public.profiles(id) on delete cascade not null,
    outlet_id uuid references public.outlets(id) on delete cascade not null,
    created_at timestamptz default now() not null,
    unique (owner_id, outlet_id)
);

alter table public.owner_outlets enable row level security;

create policy "owner_outlets_select" on public.owner_outlets
    for select using (owner_id = auth.uid());

create policy "owner_outlets_insert" on public.owner_outlets
    for insert with check (
        owner_id = auth.uid()
        and (select role from public.profiles where id = auth.uid()) = 'owner'
    );

create policy "owner_outlets_delete" on public.owner_outlets
    for delete using (
        owner_id = auth.uid()
        and (select role from public.profiles where id = auth.uid()) = 'owner'
    );
