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
    created_at timestamp with time zone default timezone('utc'::text, now()) not null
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
create or replace function public.handle_new_user()
returns trigger as $$
begin
  insert into public.profiles (id, email, name, role)
  values (
    new.id, 
    new.email, 
    coalesce(new.raw_user_meta_data->>'name', 'User Baru'), 
    coalesce(new.raw_user_meta_data->>'role', 'employee')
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

-- Security Helper Function to get authenticated user's outlet_id
create or replace function public.get_user_outlet_id()
returns uuid as $$
  select outlet_id from public.profiles where id = auth.uid();
$$ language sql security definer;

-- RLS POLICIES

-- Outlets
create policy "Allow users to read their own outlet" on public.outlets
  for select using (id = public.get_user_outlet_id());
create policy "Allow owners to update their own outlet" on public.outlets
  for update using (id = public.get_user_outlet_id());
create policy "Allow anyone to insert outlet (registration)" on public.outlets
  for insert with check (true);

-- Profiles
create policy "Allow users to select profiles in their outlet" on public.profiles
  for select using (outlet_id = public.get_user_outlet_id() or id = auth.uid());
create policy "Allow users to update profiles in their outlet" on public.profiles
  for update using (outlet_id = public.get_user_outlet_id() or id = auth.uid());
create policy "Allow profile insert on signup" on public.profiles
  for insert with check (true);

-- Categories
create policy "Manage categories by outlet" on public.categories
  for all using (outlet_id = public.get_user_outlet_id());

-- Expense Categories
create policy "Manage expense categories by outlet" on public.expense_categories
  for all using (outlet_id = public.get_user_outlet_id());

-- Products & Services
create policy "Manage products_services by outlet" on public.products_services
  for all using (outlet_id = public.get_user_outlet_id());

-- Customers
create policy "Manage customers by outlet" on public.customers
  for all using (outlet_id = public.get_user_outlet_id());

-- Bookings
create policy "Manage bookings by outlet" on public.bookings
  for all using (outlet_id = public.get_user_outlet_id());

-- Queues
create policy "Manage queues by outlet" on public.queues
  for all using (outlet_id = public.get_user_outlet_id());

-- Expenses
create policy "Manage expenses by outlet" on public.expenses
  for all using (outlet_id = public.get_user_outlet_id());

-- Transactions
create policy "Manage transactions by outlet" on public.transactions
  for all using (outlet_id = public.get_user_outlet_id());

-- Transaction Items
create policy "Manage transaction items by outlet" on public.transaction_items
  for all using (
    exists (
      select 1 from public.transactions
      where public.transactions.id = transaction_id
      and public.transactions.outlet_id = public.get_user_outlet_id()
    )
  );

-- Attendance
create policy "Manage attendance by outlet" on public.attendance
  for all using (
    exists (
      select 1 from public.profiles
      where public.profiles.id = user_id
      and public.profiles.outlet_id = public.get_user_outlet_id()
    )
  );

-- Payslips
create policy "Manage payslips by outlet" on public.payslips
  for all using (
    exists (
      select 1 from public.profiles
      where public.profiles.id = user_id
      and public.profiles.outlet_id = public.get_user_outlet_id()
    )
  );

-- DATABASE FUNCTIONS FOR ATOMIC STOCK UPDATES (Prevents Race Conditions)

create or replace function public.reduce_stock(product_id uuid, qty integer)
returns void as $$
begin
  update public.products_services
  set stock = greatest(0, stock - qty)
  where id = product_id;
end;
$$ language plpgsql security definer;

create or replace function public.restore_stock(product_id uuid, qty integer)
returns void as $$
begin
  update public.products_services
  set stock = stock + qty
  where id = product_id;
end;
$$ language plpgsql security definer;
