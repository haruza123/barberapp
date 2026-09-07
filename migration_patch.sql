-- 1. Tambah durasi (dalam menit) di public.products_services jika belum ada
alter table public.products_services add column if not exists duration integer default 30;

-- 2. Tambah shift_start_time di public.outlets jika belum ada
alter table public.outlets add column if not exists shift_start_time time default '09:00:00'::time;

-- 3. Tambah cash_received, voided_by, void_reason di public.transactions jika belum ada
alter table public.transactions add column if not exists cash_received numeric(12, 2);
alter table public.transactions add column if not exists voided_by uuid references public.profiles;
alter table public.transactions add column if not exists void_reason text;

-- 4. Tambah service_id di public.bookings jika belum ada
alter table public.bookings add column if not exists service_id uuid references public.products_services on delete set null;
