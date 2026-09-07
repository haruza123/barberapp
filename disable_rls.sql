-- ==========================================
-- SCRIPT UNTUK MEMATIKAN RLS (ROW LEVEL SECURITY)
-- Jalankan ini di SQL Editor Supabase Anda jika Anda mengalami masalah:
-- "Error fetching profile" atau data tidak muncul/gagal disimpan.
-- ==========================================

alter table public.profiles disable row level security;
alter table public.outlets disable row level security;
alter table public.categories disable row level security;
alter table public.products_services disable row level security;
alter table public.customers disable row level security;
alter table public.bookings disable row level security;
alter table public.queues disable row level security;
alter table public.expenses disable row level security;
alter table public.expense_categories disable row level security;
alter table public.transactions disable row level security;
alter table public.transaction_items disable row level security;
alter table public.attendance disable row level security;
alter table public.payslips disable row level security;

-- Info: RLS dimatikan agar selama masa pengembangan/testing lokal,
-- aplikasi kita dapat bebas melakukan read/write tanpa diblokir kebijakan akses.
-- Nanti sebelum naik ke Play Store (produksi), kita akan aktifkan kembali dan pasang policy yang aman.
