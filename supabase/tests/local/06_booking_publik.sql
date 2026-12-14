\set QUIET on
\pset tuples_only on
\pset format unaligned
\set O '00000000-0000-0000-0000-00000000000f'
\set BA '00000000-0000-0000-0000-0000000000b1'
\set BB '00000000-0000-0000-0000-0000000000b2'
\set SVC '00000000-0000-0000-0000-0000000000c1'
SELECT set_config('request.jwt.claim.sub','',false) IS NOT NULL;
DELETE FROM public.queues; DELETE FROM public.bookings;
GRANT USAGE ON SCHEMA t TO anon; GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA t TO anon;
SET ROLE anon;
SELECT 'P01 anon select * outlets: '||t.try('SELECT count(*)::text FROM (SELECT * FROM public.outlets) s');
SELECT 'P02 anon kolom outlet publik: '||t.try('SELECT name FROM public.outlets LIMIT 1');
SELECT 'P03 anon wifi_ssid: '||t.try('SELECT wifi_ssid FROM public.outlets LIMIT 1');
SELECT 'P04 anon harga modal: '||t.try('SELECT cost_price::text FROM public.products_services LIMIT 1');
SELECT 'P05 anon layanan publik: '||t.try('SELECT name||'' ''||price FROM public.products_services LIMIT 1');
SELECT 'P06 anon baca bookings: '||t.try('SELECT count(*)::text FROM public.bookings');
SELECT 'P10 booking A besok 10:00: '||(public.submit_public_booking_v2(:'O', 'Budi', '0812-3456-7890', :'BA', (now() AT TIME ZONE 'Asia/Jakarta')::date + 1, '10:00', '10:45',
  jsonb_build_array(jsonb_build_object('service_id', :'SVC', 'name', 'Potong', 'price', 35000)), 'tolong rapi', 35000, 45, null, 0) IS NOT NULL);
SELECT 'P11 booking barber B (tidak ditugaskan): '||t.try(format($q$SELECT public.submit_public_booking_v2(%L, 'Tono', '081200000001', %L, (now() AT TIME ZONE 'Asia/Jakarta')::date + 1, '13:00', '13:45', '[{"service_id":"%s"}]'::jsonb, null, 35000, 45, null, 0)::text$q$, :'O', :'BB', :'SVC'));
SELECT 'P12 booking kedua Siti besok 11:00: '||(public.submit_public_booking_v2(:'O', 'Siti', '081299990000', :'BA', (now() AT TIME ZONE 'Asia/Jakarta')::date + 1, '11:00', '11:45',
  jsonb_build_array(jsonb_build_object('service_id', :'SVC')), null, 35000, 45, null, 0) IS NOT NULL);
SELECT 'P13 jadwal terisi: '||string_agg(start_time::text||'-'||end_time::text, ', ' ORDER BY start_time) FROM public.get_public_busy_slots(:'O', (now() AT TIME ZONE 'Asia/Jakarta')::date + 1);
SELECT 'P14 cek status +62: '||jsonb_array_length(public.get_public_bookings(:'O', '+62 812 3456 7890'))||' booking, bisa diubah='||(public.get_public_bookings(:'O', '+62 812 3456 7890')->0->>'can_change')||', nama='||(public.get_public_bookings(:'O', '6281234567890')->0->>'customer_name');
SELECT 'P15 nomor lain: '||jsonb_array_length(public.get_public_bookings(:'O', '081211112222'));
SELECT 'P16 nomor pendek: '||t.try(format('SELECT public.get_public_bookings(%L, %L)::text', :'O', '0812'));
SELECT 'P17 jadwal ulang ke jam Siti: '||t.try(format($q$SELECT public.reschedule_public_booking((public.get_public_bookings(%L, '081234567890')->0->>'id')::uuid, '081234567890', (now() AT TIME ZONE 'Asia/Jakarta')::date + 1, '11:30')::text$q$, :'O'));
SELECT 'P18 jadwal ulang lusa 15:00: '||t.try(format($q$SELECT public.reschedule_public_booking((public.get_public_bookings(%L, '081234567890')->0->>'id')::uuid, '081234567890', (now() AT TIME ZONE 'Asia/Jakarta')::date + 2, '15:00')->>'end_time'$q$, :'O'));
SELECT 'P19 batal dengan nomor orang lain: '||t.try(format($q$SELECT public.cancel_public_booking((public.get_public_bookings(%L, '081234567890')->0->>'id')::uuid, '081299990000')$q$, :'O'));
SELECT 'P20 batal: '||t.try(format($q$SELECT public.cancel_public_booking((public.get_public_bookings(%L, '081234567890')->0->>'id')::uuid, '081234567890')$q$, :'O'));
SELECT 'P21 batal lagi: '||t.try(format($q$SELECT public.cancel_public_booking((public.get_public_bookings(%L, '081234567890')->0->>'id')::uuid, '081234567890')$q$, :'O'));
SELECT 'P22 booking hari ini 1 jam lagi lalu batal (batas 2 jam): '||t.try(format($q$SELECT public.submit_public_booking_v2(%L, 'Dedi', '081277770000', null, ((now() AT TIME ZONE 'Asia/Jakarta') + interval '1 hour')::date, ((now() AT TIME ZONE 'Asia/Jakarta') + interval '1 hour')::time, ((now() AT TIME ZONE 'Asia/Jakarta') + interval '90 minutes')::time, '[{"service_id":"%s"}]'::jsonb, null, 35000, 30, null, 0)::text$q$, :'O', :'SVC'));
SELECT 'P23 -> '||t.try(format($q$SELECT public.cancel_public_booking((public.get_public_bookings(%L, '081277770000')->0->>'id')::uuid, '081277770000')$q$, :'O'));
SELECT 'P24 antrean publik: '||public.get_public_queue(:'O')::text;
SELECT 'P25 ulasan nilai 9: '||t.try(format('WITH i AS (INSERT INTO public.customer_reviews (outlet_id, rating) VALUES (%L, 9) RETURNING 1) SELECT count(*)::text FROM i', :'O'));
SELECT 'P26 ulasan nilai 5: '||t.try(format('WITH i AS (INSERT INTO public.customer_reviews (outlet_id, rating) VALUES (%L, 5) RETURNING 1) SELECT count(*)::text FROM i', :'O'));
RESET ROLE;
SELECT 'P27 status akhir: '||string_agg(c.name||'='||b.status, ', ' ORDER BY c.name) FROM public.bookings b JOIN public.customers c ON c.id=b.customer_id;
