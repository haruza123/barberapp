\set QUIET on
\pset tuples_only on
\pset format unaligned
-- Data uji
INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
 ('00000000-0000-0000-0000-0000000000a1','owner@test.local','{}'),
 ('00000000-0000-0000-0000-0000000000a2','kasir@test.local','{}')
ON CONFLICT DO NOTHING;
INSERT INTO public.outlets (id, name) VALUES ('00000000-0000-0000-0000-00000000000f','Toko Uji') ON CONFLICT DO NOTHING;
SELECT 'profil otomatis: '||count(*) FROM public.profiles;
INSERT INTO public.profiles (id, outlet_id, name, role) VALUES
 ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000000f','Pemilik','owner'),
 ('00000000-0000-0000-0000-0000000000a2','00000000-0000-0000-0000-00000000000f','Kasir','cashier'),
 ('00000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-00000000000f','Barber A','employee'),
 ('00000000-0000-0000-0000-0000000000b2','00000000-0000-0000-0000-00000000000f','Barber B','employee')
ON CONFLICT (id) DO UPDATE SET outlet_id = EXCLUDED.outlet_id, name = EXCLUDED.name, role = EXCLUDED.role;
INSERT INTO public.owner_outlets (owner_id, outlet_id) VALUES ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000000f') ON CONFLICT DO NOTHING;
INSERT INTO public.products_services (id, outlet_id, name, price, type, stock, cost_price) VALUES
 ('00000000-0000-0000-0000-0000000000c1','00000000-0000-0000-0000-00000000000f','Potong',35000,'service',0,0),
 ('00000000-0000-0000-0000-0000000000c2','00000000-0000-0000-0000-00000000000f','Pomade',50000,'product',10,30000)
ON CONFLICT DO NOTHING;
INSERT INTO public.customers (id, outlet_id, name, phone) VALUES ('00000000-0000-0000-0000-0000000000d1','00000000-0000-0000-0000-00000000000f','Pelanggan','0811') ON CONFLICT DO NOTHING;
SELECT 'izin: '||role||' '||coalesce(array_length(permissions,1),0) FROM public.profiles ORDER BY role, name;
SELECT 'kode outlet: '||coalesce(code,'(null)') FROM public.outlets;
SELECT 'mutasi awal: '||type||' '||qty_change FROM public.stock_movements;
