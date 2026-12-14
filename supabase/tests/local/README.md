# Uji migrasi di PostgreSQL lokal

Uji ini menjalankan migrasi dan fungsi server di database sementara di komputer sendiri,
tanpa menyentuh database toko. Dipakai 13 Desember 2026 untuk menguji migrasi 20261214 s.d. 20261218.

Butuh PostgreSQL 16 atau lebih baru (`initdb`, `pg_ctl`, `psql`).

1. Buat klaster sementara dan nyalakan di port lain:
   `initdb -D <folder> -U postgres -A trust -E UTF8 --locale=C`, lalu
   `pg_ctl -D <folder> -o "-p 54329 -c listen_addresses=127.0.0.1" start`.
2. Buat database, lalu `ALTER DATABASE <nama> SET search_path TO public, extensions`.
3. Jalankan `00_tiruan_supabase.sql` (peran anon/authenticated, skema auth dan storage tiruan).
4. Bangun skema dasar dari berkas SQL di akar repo (galat "policy already exists" boleh diabaikan):
   `supabase_schema.sql`, `migration_patch.sql`, `security_fix.sql`, `migration_multi_branch.sql`,
   `migration_dp_and_supplies.sql`, `migration_attendance_security.sql`, `migration_critical_fixes.sql`,
   `migration_checkout_booking_reliability.sql`, `production_final_migration.sql`,
   `production_rpc_and_anon.sql`, `production_ready_all_in_one.sql`,
   `migration_catalog_gender_variants_v2.sql`, `migration_bhc_enhancements.sql`.
5. Jalankan semua berkas di `supabase/migrations` berurutan dengan `-v ON_ERROR_STOP=1`.
6. Jalankan `01` sampai `05` berurutan dan baca keluarannya. Baris "DITOLAK" adalah penolakan
   yang memang diharapkan (izin kurang, alasan kosong, dan sejenisnya). Di `03`, T40 sampai T44
   sengaja memakai UPDATE langsung untuk menunjukkan bahwa kasir tidak bisa mengubah transaksi
   tanpa fungsi `set_transaction_void`.

Login ditiru dengan `set_config('request.jwt.claim.sub', '<id profil>', false)` dan `SET ROLE authenticated`.

Batasan: skema dasar dibangun dari berkas di repo, bukan salinan database toko, jadi perbedaan
yang hanya ada di database toko tidak ikut teruji.
