-- BarberEase: perbaikan dari pemeriksaan database toko, 13 Desember 2026.
-- BELUM dijalankan dan belum diuji di database mana pun. Aman dijalankan ulang.

BEGIN;

-- 1. admin_actions (log tindakan dasbor pengawas) tidak punya pengaman baris, dan kunci publik
--    aplikasi (anon) boleh membaca, menambah, mengubah, dan menghapusnya.
--    Dasbor pengawas memakai kunci service role, yang tidak terpengaruh.
ALTER TABLE public.admin_actions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.admin_actions FROM anon, authenticated;

-- 2. Kasir yang izinnya diisi sebelum 'manageInventory' masuk izin bawaan: tambahkan,
--    supaya lembar Stok (adjust_stock) tidak menolak kasir. Hanya kasir yang izinnya masih
--    persis izin bawaan lama; kasir yang sudah diatur pemilik tidak disentuh.
UPDATE public.profiles
SET permissions = public.default_permissions('cashier')
WHERE role = 'cashier'
  AND permissions @> (SELECT array_agg(p) FROM unnest(public.default_permissions('cashier')) AS p WHERE p <> 'manageInventory')
  AND array_length(permissions, 1) = array_length(public.default_permissions('cashier'), 1) - 1
  AND NOT ('manageInventory' = ANY (permissions));

-- 3. Kebijakan transactions_update_cashier mengizinkan kasir mengubah kolom APA PUN pada
--    transaksi outletnya (termasuk total dan metode bayar) lewat API. Pengajuan batal kini
--    lewat fungsi set_transaction_void, jadi kebijakan ini tidak diperlukan lagi.
--    Akibat: di aplikasi versi lama (sebelum dibangun ulang), tombol "Ajukan pembatalan"
--    milik kasir tidak lagi berfungsi; pemilik tetap bisa membatalkan.
DROP POLICY IF EXISTS transactions_update_cashier ON public.transactions;

COMMIT;
