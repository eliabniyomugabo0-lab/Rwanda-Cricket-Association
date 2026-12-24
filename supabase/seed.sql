-- ============================================================================
-- RCA Management System — DEVELOPMENT SEED
-- `supabase/seed.sql`
--
-- ⚠️  DEMONSTRATION DATA ONLY.
-- Every record below is fictional and exists solely so `supabase db reset`
-- produces a usable local environment. None of it represents real Rwanda
-- Cricket Association staff, policies or stock.
--
-- This file is executed ONLY by local tooling (`supabase db reset`). It is
-- never applied to production. Demo password for every account: RcaDemo!2026
--
-- Hosted project instead? seed.sql does NOT run automatically there, and
-- direct auth.users inserts are fragile — create these accounts with the
-- Admin API script first (`npm run seed:users`, needs the service-role key
-- in apps/web/.env.local), then load this file (§1 becomes no-ops).
--
-- Requires pgcrypto (installed by 00001_initial_schema.sql) for crypt().
-- ============================================================================

do $$
begin
  if current_setting('request.jwt.claims', true) is not null
     or coalesce(current_user, '') <> 'postgres' then
    raise exception 'seed.sql is for local development only';
  end if;
end;
$$;

-- pgcrypto may live in `extensions` (hosted Supabase) or `public` (local);
-- make crypt()/gen_salt() resolvable either way.
set search_path = public, extensions;

-- ---------------------------------------------------------------------------
-- 1. Demo accounts (auth.users → triggers create profiles)
-- ---------------------------------------------------------------------------

insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
  created_at, updated_at
)
values
  ('00000000-0000-0000-0000-000000000000', '11111111-1111-4111-8111-111111111101',
   'authenticated', 'authenticated', 'admin@rca.rw', crypt('RcaDemo!2026', gen_salt('bf')),
   now(), '{"provider":"email","providers":["email"]}',
   '{"first_name":"System","last_name":"Administrator","role":"super_admin","status":"active"}',
   now(), now()),

  ('00000000-0000-0000-0000-000000000000', '11111111-1111-4111-8111-111111111102',
   'authenticated', 'authenticated', 'operations@rca.rw', crypt('RcaDemo!2026', gen_salt('bf')),
   now(), '{"provider":"email","providers":["email"]}',
   '{"first_name":"Aline","last_name":"Uwase","role":"operations_manager","status":"active","position":"Operations Manager"}',
   now(), now()),

  ('00000000-0000-0000-0000-000000000000', '11111111-1111-4111-8111-111111111103',
   'authenticated', 'authenticated', 'management@rca.rw', crypt('RcaDemo!2026', gen_salt('bf')),
   now(), '{"provider":"email","providers":["email"]}',
   '{"first_name":"Patrick","last_name":"Habimana","role":"association_management","status":"active","position":"General Manager"}',
   now(), now()),

  ('00000000-0000-0000-0000-000000000000', '11111111-1111-4111-8111-111111111104',
   'authenticated', 'authenticated', 'grounds.head@rca.rw', crypt('RcaDemo!2026', gen_salt('bf')),
   now(), '{"provider":"email","providers":["email"]}',
   '{"first_name":"Eric","last_name":"Niyonzima","role":"department_head","status":"active","position":"Head of Grounds"}',
   now(), now()),

  ('00000000-0000-0000-0000-000000000000', '11111111-1111-4111-8111-111111111105',
   'authenticated', 'authenticated', 'staff.one@rca.rw', crypt('RcaDemo!2026', gen_salt('bf')),
   now(), '{"provider":"email","providers":["email"]}',
   '{"first_name":"Claudine","last_name":"Mukamana","role":"staff","status":"active","position":"Groundskeeper"}',
   now(), now()),

  ('00000000-0000-0000-0000-000000000000', '11111111-1111-4111-8111-111111111106',
   'authenticated', 'authenticated', 'staff.two@rca.rw', crypt('RcaDemo!2026', gen_salt('bf')),
   now(), '{"provider":"email","providers":["email"]}',
   '{"first_name":"Jean","last_name":"Claude","role":"staff","status":"active","position":"Equipment Officer"}',
   now(), now()),

  ('00000000-0000-0000-0000-000000000000', '11111111-1111-4111-8111-111111111107',
   'authenticated', 'authenticated', 'guest@rca.rw', crypt('RcaDemo!2026', gen_salt('bf')),
   now(), '{"provider":"email","providers":["email"]}',
   '{"first_name":"External","last_name":"Guest","role":"external_user","status":"active"}',
   now(), now())
on conflict (id) do nothing;

-- One deactivated account to demonstrate account lifecycle controls.
insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
  created_at, updated_at
)
values (
  '00000000-0000-0000-0000-000000000000', '11111111-1111-4111-8111-111111111108',
  'authenticated', 'authenticated', 'former.staff@rca.rw', crypt('RcaDemo!2026', gen_salt('bf')),
  now(), '{"provider":"email","providers":["email"]}',
  '{"first_name":"Former","last_name":"Staff","role":"staff","status":"inactive"}',
  now(), now()
)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- 2. Departments (FR-03)
-- ---------------------------------------------------------------------------

insert into public.departments (id, name, code, description, head_id, is_active, created_at, updated_at)
values
  ('22222222-2222-4222-8222-222222222201', 'Operations', 'OPS',
   'Day-to-day coordination of RCA activities and task delivery.',
   '11111111-1111-4111-8111-111111111102', true, now(), now()),
  ('22222222-2222-4222-8222-222222222202', 'Grounds & Facilities', 'GRN',
   'Pitch preparation, stadium upkeep and facility maintenance.',
   '11111111-1111-4111-8111-111111111104', true, now(), now()),
  ('22222222-2222-4222-8222-222222222203', 'Events & Marketing', 'EVT',
   'Tournaments, community programmes and communications.',
   null, true, now(), now()),
  ('22222222-2222-4222-8222-222222222204', 'Finance & Administration', 'FIN',
   'Administration, records and office services.',
   null, true, now(), now()),
  ('22222222-2222-4222-8222-222222222205', 'Cricket Development', 'DEV',
   'Coaching, talent development and grassroots cricket.',
   null, false, now(), now())
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- 3. Profile details + department membership
-- ---------------------------------------------------------------------------

update public.profiles set
  employee_number = 'RCA-0001', hire_date = '2024-01-15',
  department_id = '22222222-2222-4222-8222-222222222201',
  phone = '+250788000001'
where id = '11111111-1111-4111-8111-111111111101';

update public.profiles set
  employee_number = 'RCA-0002', hire_date = '2024-02-01',
  department_id = '22222222-2222-4222-8222-222222222201',
  phone = '+250788000002'
where id = '11111111-1111-4111-8111-111111111102';

update public.profiles set
  employee_number = 'RCA-0003', hire_date = '2023-06-01',
  department_id = '22222222-2222-4222-8222-222222222201',
  phone = '+250788000003'
where id = '11111111-1111-4111-8111-111111111103';

update public.profiles set
  employee_number = 'RCA-0004', hire_date = '2024-03-10',
  department_id = '22222222-2222-4222-8222-222222222202',
  phone = '+250788000004'
where id = '11111111-1111-4111-8111-111111111104';

update public.profiles set
  employee_number = 'RCA-0005', hire_date = '2024-05-20',
  department_id = '22222222-2222-4222-8222-222222222202',
  phone = '+250788000005'
where id = '11111111-1111-4111-8111-111111111105';

update public.profiles set
  employee_number = 'RCA-0006', hire_date = '2024-08-01',
  department_id = '22222222-2222-4222-8222-222222222201',
  phone = '+250788000006'
where id = '11111111-1111-4111-8111-111111111106';

insert into public.department_members (id, department_id, profile_id, title, is_primary, joined_at)
values
  ('99999999-0001-4999-8999-000000000001', '22222222-2222-4222-8222-222222222201',
   '11111111-1111-4111-8111-111111111101', 'System Administrator', true, now()),
  ('99999999-0002-4999-8999-000000000002', '22222222-2222-4222-8222-222222222201',
   '11111111-1111-4111-8111-111111111102', 'Operations Manager', true, now()),
  ('99999999-0003-4999-8999-000000000003', '22222222-2222-4222-8222-222222222201',
   '11111111-1111-4111-8111-111111111103', 'General Manager', true, now()),
  ('99999999-0004-4999-8999-000000000004', '22222222-2222-4222-8222-222222222202',
   '11111111-1111-4111-8111-111111111104', 'Head of Grounds', true, now()),
  ('99999999-0005-4999-8999-000000000005', '22222222-2222-4222-8222-222222222202',
   '11111111-1111-4111-8111-111111111105', 'Groundskeeper', true, now()),
  ('99999999-0006-4999-8999-000000000006', '22222222-2222-4222-8222-222222222201',
   '11111111-1111-4111-8111-111111111106', 'Equipment Officer', true, now())
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- 4. Inventory categories & items (FR-05)
-- ---------------------------------------------------------------------------

insert into public.inventory_categories (id, name, code, description)
values
  ('33333333-0001-4333-8333-000000000001', 'Cricket Bats',      'BATS',   'Senior and junior bats'),
  ('33333333-0002-4333-8333-000000000002', 'Cricket Balls',     'BALLS',  'Match and practice balls'),
  ('33333333-0003-4333-8333-000000000003', 'Batting Pads',      'PADS',   'Leg guards'),
  ('33333333-0004-4333-8333-000000000004', 'Helmets',           'HELM',   'Batting helmets'),
  ('33333333-0005-4333-8333-000000000005', 'Gloves',            'GLOVE',  'Batting and wicketkeeping gloves'),
  ('33333333-0006-4333-8333-000000000006', 'Uniforms',          'KIT',    'Team kit and training wear'),
  ('33333333-0007-4333-8333-000000000007', 'Ground Equipment',   'GRND',   'Pitch and ground machinery'),
  ('33333333-0008-4333-8333-000000000008', 'Maintenance Equipment', 'MNT', 'Tools and repair equipment'),
  ('33333333-0009-4333-8333-000000000009', 'Office Supplies',    'OFF',    'Consumable office stock'),
  ('33333333-0010-4333-8333-000000000010', 'Protective Equipment', 'PROT', 'Cricket protective gear'),
  ('33333333-0011-4333-8333-000000000011', 'Team Accessories', 'ACC', 'Caps, hats, bags and footwear'),
  ('33333333-0012-4333-8333-000000000012', 'Awards', 'AWARD', 'Medals and other awards')
on conflict (id) do nothing;

insert into public.inventory_items
  (id, name, code, category_id, quantity, unit, minimum_stock, condition, location, notes, created_at, updated_at)
values
  ('55555555-1001-4555-8555-000000001001', 'Women''s Ball', 'BALL-WOM-01', '33333333-0002-4333-8333-000000000002', 186, 'balls', 0, 'good', 'Equipment Store', 'Current stock as at 21 Jan 2026.', now(), now()),
  ('55555555-1002-4555-8555-000000001002', 'Men''s Ball', 'BALL-MEN-01', '33333333-0002-4333-8333-000000000002', 314, 'balls', 0, 'good', 'Equipment Store', 'Current stock as at 21 Jan 2026.', now(), now()),
  ('55555555-1003-4555-8555-000000001003', 'Kit Bags', 'KIT-BAG-01', '33333333-0011-4333-8333-000000000011', 17, 'units', 0, 'good', 'Equipment Store', 'Current stock as at 21 Jan 2026.', now(), now()),
  ('55555555-1004-4555-8555-000000001004', 'Helmet', 'HELM-BT-02', '33333333-0004-4333-8333-000000000004', 22, 'units', 0, 'good', 'Equipment Store', 'Current stock as at 21 Jan 2026.', now(), now()),
  ('55555555-1005-4555-8555-000000001005', 'Batting Pads - Youth', 'PAD-BT-YOUTH', '33333333-0003-4333-8333-000000000003', 17, 'pairs', 0, 'good', 'Equipment Store', 'Youth size. Current stock as at 21 Jan 2026.', now(), now()),
  ('55555555-1006-4555-8555-000000001006', 'Keeping Pads', 'PAD-KP-01', '33333333-0003-4333-8333-000000000003', 5, 'pairs', 0, 'good', 'Equipment Store', 'Current stock as at 21 Jan 2026.', now(), now()),
  ('55555555-1007-4555-8555-000000001007', 'Batting Gloves', 'GLV-BT-02', '33333333-0005-4333-8333-000000000005', 25, 'pairs', 0, 'good', 'Equipment Store', 'Current stock as at 21 Jan 2026.', now(), now()),
  ('55555555-1008-4555-8555-000000001008', 'Keeping Gloves', 'GLV-KP-01', '33333333-0005-4333-8333-000000000005', 3, 'pairs', 0, 'good', 'Equipment Store', 'Current stock as at 21 Jan 2026.', now(), now()),
  ('55555555-1009-4555-8555-000000001009', 'Bats', 'BAT-STOCK-01', '33333333-0001-4333-8333-000000000001', 17, 'units', 0, 'good', 'Equipment Store', 'Current stock as at 21 Jan 2026.', now(), now()),
  ('55555555-1010-4555-8555-000000001010', 'Shoes', 'SHOE-CRK-01', '33333333-0011-4333-8333-000000000011', 15, 'pairs', 0, 'good', 'Equipment Store', 'Current stock as at 21 Jan 2026.', now(), now()),
  ('55555555-1011-4555-8555-000000001011', 'Body Arm Sleeves', 'ARM-SLV-01', '33333333-0010-4333-8333-000000000010', 8, 'units', 0, 'good', 'Equipment Store', 'Current stock as at 21 Jan 2026.', now(), now()),
  ('55555555-1012-4555-8555-000000001012', 'Thigh Guards - Youth', 'THIGH-YOUTH', '33333333-0010-4333-8333-000000000010', 9, 'pairs', 0, 'good', 'Equipment Store', 'Youth size. Current stock as at 21 Jan 2026.', now(), now()),
  ('55555555-1013-4555-8555-000000001013', 'Medals', 'MEDAL-01', '33333333-0012-4333-8333-000000000012', 4, 'units', 0, 'good', 'Equipment Store', 'Current stock as at 21 Jan 2026.', now(), now()),
  ('55555555-1014-4555-8555-000000001014', 'Caps', 'CAP-01', '33333333-0011-4333-8333-000000000011', 27, 'units', 0, 'good', 'Equipment Store', 'Current stock as at 21 Jan 2026.', now(), now()),
  ('55555555-1015-4555-8555-000000001015', 'Hats', 'HAT-01', '33333333-0011-4333-8333-000000000011', 25, 'units', 0, 'good', 'Equipment Store', 'Current stock as at 21 Jan 2026.', now(), now()),
  ('55555555-1016-4555-8555-000000001016', 'Playing T-Shirt', 'TSH-PLAY-01', '33333333-0006-4333-8333-000000000006', 81, 'units', 0, 'good', 'Equipment Store', 'Blue; men/women. Current stock as at 21 Jan 2026.', now(), now()),
  ('55555555-1017-4555-8555-000000001017', 'Playing Pant', 'PANT-PLAY-01', '33333333-0006-4333-8333-000000000006', 25, 'units', 0, 'good', 'Equipment Store', 'Blue; new version. Current stock as at 21 Jan 2026.', now(), now()),
  ('55555555-1018-4555-8555-000000001018', 'Practice T-Shirt - Green/Yellow', 'TSH-PRAC-01', '33333333-0006-4333-8333-000000000006', 117, 'units', 0, 'good', 'Equipment Store', 'Green/yellow; sleeves/short. Current stock as at 21 Jan 2026.', now(), now()),
  ('55555555-1019-4555-8555-000000001019', 'Practice Pants - Green/Yellow', 'PANT-PRAC-01', '33333333-0006-4333-8333-000000000006', 118, 'units', 0, 'good', 'Equipment Store', 'Green/yellow. Current stock as at 21 Jan 2026.', now(), now()),
  ('55555555-1020-4555-8555-000000001020', 'Track Suits', 'TRACK-01', '33333333-0006-4333-8333-000000000006', 30, 'units', 0, 'good', 'Equipment Store', 'Current stock as at 21 Jan 2026.', now(), now()),
  ('55555555-1021-4555-8555-000000001021', 'Travel T-Shirt', 'TSH-TRAVEL-01', '33333333-0006-4333-8333-000000000006', 28, 'units', 0, 'good', 'Equipment Store', 'Current stock as at 21 Jan 2026.', now(), now()),
  ('55555555-1022-4555-8555-000000001022', 'Practice T-Shirt - Short Stock', 'TSH-PRAC-02', '33333333-0006-4333-8333-000000000006', 12, 'units', 0, 'good', 'Equipment Store', 'Current stock as at 21 Jan 2026.', now(), now()),
  ('55555555-1023-4555-8555-000000001023', 'Vester', 'VEST-01', '33333333-0006-4333-8333-000000000006', 23, 'units', 0, 'good', 'Equipment Store', 'Current stock as at 21 Jan 2026.', now(), now()),
  ('55555555-1024-4555-8555-000000001024', 'Vester J', 'VEST-J-01', '33333333-0006-4333-8333-000000000006', 5, 'units', 0, 'good', 'Equipment Store', 'Current stock as at 21 Jan 2026.', now(), now()),
  ('55555555-1025-4555-8555-000000001025', 'Playing Pant - Old Blue', 'PANT-OLD-01', '33333333-0006-4333-8333-000000000006', 19, 'units', 0, 'good', 'Equipment Store', 'Old version; blue. Current stock as at 21 Jan 2026.', now(), now()),
  ('55555555-1026-4555-8555-000000001026', 'Shorts', 'SHORT-BLU-01', '33333333-0006-4333-8333-000000000006', 3, 'units', 0, 'good', 'Equipment Store', 'Blue. Current stock as at 21 Jan 2026.', now(), now()),
  ('55555555-1101-4555-8555-000000001101', 'Blue Playing T-Shirt - David', 'TSH-NAME-DAVID', '33333333-0006-4333-8333-000000000006', 2, 'units', 0, 'good', 'Equipment Store', 'Men''s named shirt. Current stock as at 21 Jan 2026.', now(), now()),
  ('55555555-1102-4555-8555-000000001102', 'Blue Playing T-Shirt - Rukundo', 'TSH-NAME-RUKUNDO', '33333333-0006-4333-8333-000000000006', 2, 'units', 0, 'good', 'Equipment Store', 'Men''s named shirt. Current stock as at 21 Jan 2026.', now(), now()),
  ('55555555-1103-4555-8555-000000001103', 'Blue Playing T-Shirt - Wilson', 'TSH-NAME-WILSON', '33333333-0006-4333-8333-000000000006', 2, 'units', 0, 'good', 'Equipment Store', 'Men''s named shirt. Current stock as at 21 Jan 2026.', now(), now()),
  ('55555555-1104-4555-8555-000000001104', 'Blue Playing T-Shirt - Chancelier', 'TSH-NAME-CHANCELIER', '33333333-0006-4333-8333-000000000006', 2, 'units', 0, 'good', 'Equipment Store', 'Men''s named shirt. Current stock as at 21 Jan 2026.', now(), now()),
  ('55555555-1105-4555-8555-000000001105', 'Blue Playing T-Shirt - Niyomugaba', 'TSH-NAME-NIYOMUGABA', '33333333-0006-4333-8333-000000000006', 2, 'units', 0, 'good', 'Equipment Store', 'Men''s named shirt. Current stock as at 21 Jan 2026.', now(), now()),
  ('55555555-1106-4555-8555-000000001106', 'Blue Playing T-Shirt - Yossuf', 'TSH-NAME-YOSSUF', '33333333-0006-4333-8333-000000000006', 2, 'units', 0, 'good', 'Equipment Store', 'Men''s named shirt. Current stock as at 21 Jan 2026.', now(), now()),
  ('55555555-1107-4555-8555-000000001107', 'Blue Playing T-Shirt - Theophile', 'TSH-NAME-THEOPHILE', '33333333-0006-4333-8333-000000000006', 2, 'units', 0, 'good', 'Equipment Store', 'Men''s named shirt. Current stock as at 21 Jan 2026.', now(), now()),
  ('55555555-1201-4555-8555-000000001201', 'Blue Playing T-Shirt - Divine', 'TSH-NAME-DIVINE', '33333333-0006-4333-8333-000000000006', 2, 'units', 0, 'good', 'Equipment Store', 'Women''s named shirt. Current stock as at 21 Jan 2026.', now(), now()),
  ('55555555-1202-4555-8555-000000001202', 'Blue Playing T-Shirt - Marie Jose', 'TSH-NAME-MARIE-JOSE', '33333333-0006-4333-8333-000000000006', 2, 'units', 0, 'good', 'Equipment Store', 'Women''s named shirt. Current stock as at 21 Jan 2026.', now(), now()),
  ('55555555-1203-4555-8555-000000001203', 'Blue Playing T-Shirt - Cynthia', 'TSH-NAME-CYNTHIA', '33333333-0006-4333-8333-000000000006', 2, 'units', 0, 'good', 'Equipment Store', 'Women''s named shirt. Current stock as at 21 Jan 2026.', now(), now()),
  ('55555555-1204-4555-8555-000000001204', 'Blue Playing T-Shirt - Zurufati', 'TSH-NAME-ZURUFATI', '33333333-0006-4333-8333-000000000006', 2, 'units', 0, 'good', 'Equipment Store', 'Women''s named shirt. Current stock as at 21 Jan 2026.', now(), now()),
  ('55555555-1205-4555-8555-000000001205', 'Blue Playing T-Shirt - Cesarie', 'TSH-NAME-CESARIE', '33333333-0006-4333-8333-000000000006', 2, 'units', 0, 'good', 'Equipment Store', 'Women''s named shirt. Current stock as at 21 Jan 2026.', now(), now()),
  ('55555555-1206-4555-8555-000000001206', 'Blue Playing T-Shirt - Josiane', 'TSH-NAME-JOSIANE', '33333333-0006-4333-8333-000000000006', 2, 'units', 0, 'good', 'Equipment Store', 'Women''s named shirt. Current stock as at 21 Jan 2026.', now(), now()),
  ('55555555-1207-4555-8555-000000001207', 'Blue Playing T-Shirt - Sifa', 'TSH-NAME-SIFA', '33333333-0006-4333-8333-000000000006', 0, 'units', 0, 'good', 'Equipment Store', 'Women''s named shirt. Current stock as at 21 Jan 2026.', now(), now()),
  ('44444444-0001-4444-8444-000000000001', 'English Willow Bat',      'BAT-EW-01', '33333333-0001-4333-8333-000000000001', 12, 'units', 3, 'good',    'Equipment Store A', null, now(), now()),
  ('44444444-0002-4444-8444-000000000002', 'Tennis Ball (Practice)',  'BALL-TC-01','33333333-0002-4333-8333-000000000002', 40, 'balls', 10, 'good',   'Equipment Store A', null, now(), now()),
  ('44444444-0003-4444-8444-000000000003', 'Leather Match Ball',      'BALL-LM-01','33333333-0002-4333-8333-000000000002', 6,  'balls', 8, 'good',    'Equipment Store A', 'Below reorder threshold', now(), now()),
  ('44444444-0004-4444-8444-000000000004', 'Batting Pads (Pair)',     'PAD-BT-01','33333333-0003-4333-8333-000000000003', 15, 'pairs', 4, 'good',    'Equipment Store B', null, now(), now()),
  ('44444444-0005-4444-8444-000000000005', 'Batting Helmet',          'HELM-BT-01','33333333-0004-4333-8333-000000000004', 9, 'units', 4, 'good',   'Equipment Store B', null, now(), now()),
  ('44444444-0006-4444-8444-000000000006', 'Batting Gloves',          'GLV-BT-01','33333333-0005-4333-8333-000000000005', 18, 'pairs', 5, 'good',   'Equipment Store B', null, now(), now()),
  ('44444444-0007-4444-8444-000000000007', 'Training Bib Set',        'KIT-BIB-01','33333333-0006-4333-8333-000000000006', 24, 'units', 6, 'excellent','Equipment Store C', null, now(), now()),
  ('44444444-0008-4444-8444-000000000008', 'Pitch Roller (Manual)',   'GRND-RL-01','33333333-0007-4333-8333-000000000007', 2, 'units', 1, 'fair',     'Grounds Shed',      null, now(), now()),
  ('44444444-0009-4444-8444-000000000009', 'Mower (Ride-on)',         'GRND-MW-01','33333333-0007-4333-8333-000000000007', 1, 'units', 1, 'good',     'Grounds Shed',      null, now(), now()),
  ('44444444-0010-4444-8444-000000000010', 'Tool Kit (General)',      'MNT-TK-01','33333333-0008-4333-8333-000000000008', 3, 'sets', 1, 'good',     'Maintenance Store', null, now(), now()),
  ('44444444-0011-4444-8444-000000000011', 'A4 Paper (Ream)',         'OFF-PAP-01','33333333-0009-4333-8333-000000000009', 5, 'reams', 10, 'good',   'Office',            'Reorder due', now(), now()),
  ('44444444-0012-4444-8444-000000000012', 'Stump Set',               'GRND-ST-01','33333333-0007-4333-8333-000000000007', 6, 'sets', 3, 'good',    'Equipment Store A', null, now(), now())
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- 5. Facilities (FR-06)
-- ---------------------------------------------------------------------------

insert into public.facilities (id, name, type, location, condition, status, capacity, description, created_at, updated_at)
values
  ('55555555-0001-4555-8555-000000000001', 'Main Pitch',          'pitch',   'Gahanga Cricket Stadium', 'good',     'operational', null, 'Primary international-standard pitch.', now(), now()),
  ('55555555-0002-4555-8555-000000000002', 'Practice Nets',       'nets',    'East side of stadium',    'good',     'operational', null, 'Four net lanes.', now(), now()),
  ('55555555-0003-4555-8555-000000000003', 'Pavilion',            'pavilion','Gahanga Cricket Stadium', 'fair',     'operational', 200, 'Changing rooms and hospitality.', now(), now()),
  ('55555555-0004-4555-8555-000000000004', 'Main Stand',          'stand',   'West side of stadium',    'good',     'operational', 1200, 'Spectator seating.', now(), now()),
  ('55555555-0005-4555-8555-000000000005', 'Equipment Store',     'storage', 'Behind pavilion',         'good',     'operational', null, 'Primary stock location.', now(), now()),
  ('55555555-0006-4555-8555-000000000006', 'Administration Office','office', 'Stadium entrance',        'excellent','operational', 20, 'RCA offices.', now(), now()),
  ('55555555-0007-4555-8555-000000000007', 'Car Park',            'car_park','Stadium entrance',        'fair',     'restricted',  150, 'Surface parking; drainage repair outstanding.', now(), now())
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- 6. Tasks & assignments (FR-04)
-- ---------------------------------------------------------------------------

insert into public.tasks
  (id, reference, title, description, status, priority, source, created_by, department_id, start_date, due_date, completed_at, created_at, updated_at)
values
  ('66666666-0001-4666-8666-000000000001', 'RCA-T-0001',
   'Prepare main pitch for Saturday fixture',
   'Roll, mark and water the main pitch. Inspect for divots before match day.',
   'in_progress', 'high', 'operations',
   '11111111-1111-4111-8111-111111111102', '22222222-2222-4222-8222-222222222202',
   '2026-12-08', '2026-12-12', null, now(), now()),

  ('66666666-0002-4666-8666-000000000002', 'RCA-T-0002',
   'Reconcile equipment store records',
   'Count all bats, balls and protective gear; update inventory quantities.',
   'assigned', 'medium', 'operations',
   '11111111-1111-4111-8111-111111111102', '22222222-2222-4222-8222-222222222201',
   '2026-12-10', '2026-12-18', null, now(), now()),

  ('66666666-0003-4666-8666-000000000003', 'RCA-T-0003',
   'Service ride-on mower',
   'Change oil, replace blades and record service in maintenance log.',
   'submitted', 'medium', 'department',
   '11111111-1111-4111-8111-111111111104', '22222222-2222-4222-8222-222222222202',
   '2026-12-01', '2026-12-09', null, now(), now()),

  ('66666666-0004-4666-8666-000000000004', 'RCA-T-0004',
   'Publish December community programme announcement',
   'Write and publish the announcement for the under-16 community programme.',
   'completed', 'low', 'management',
   '11111111-1111-4111-8111-111111111103', '22222222-2222-4222-8222-222222222203',
   '2026-11-25', '2026-12-05', now() - interval '3 days', now(), now()),

  ('66666666-0005-4666-8666-000000000005', 'RCA-T-0005',
   'Restock office consumables',
   'Order A4 paper, toner and stationery; record arrival in inventory.',
   'draft', 'low', 'operations',
   '11111111-1111-4111-8111-111111111102', '22222222-2222-4222-8222-222222222204',
   null, '2026-12-20', null, now(), now()),

  ('66666666-0006-4666-8666-000000000006', 'RCA-T-0006',
   'Inspect practice net lanes',
   'Check net tension, frame fixings and surface wear across all four lanes.',
   'assigned', 'urgent', 'department',
   '11111111-1111-4111-8111-111111111104', '22222222-2222-4222-8222-222222222202',
   '2026-12-09', '2026-12-11', null, now(), now())
on conflict (id) do nothing;

insert into public.task_assignments (id, task_id, profile_id, assigned_by, assigned_at)
values
  ('77777777-0001-4777-8777-000000000001', '66666666-0001-4666-8666-000000000001',
   '11111111-1111-4111-8111-111111111105', '11111111-1111-4111-8111-111111111102', now()),
  ('77777777-0002-4777-8777-000000000002', '66666666-0002-4666-8666-000000000002',
   '11111111-1111-4111-8111-111111111106', '11111111-1111-4111-8111-111111111102', now()),
  ('77777777-0003-4777-8777-000000000003', '66666666-0003-4666-8666-000000000003',
   '11111111-1111-4111-8111-111111111105', '11111111-1111-4111-8111-111111111104', now()),
  ('77777777-0004-4777-8777-000000000004', '66666666-0004-4666-8666-000000000004',
   '11111111-1111-4111-8111-111111111103', '11111111-1111-4111-8111-111111111103', now()),
  ('77777777-0005-4777-8777-000000000005', '66666666-0006-4666-8666-000000000006',
   '11111111-1111-4111-8111-111111111105', '11111111-1111-4111-8111-111111111104', now())
on conflict (id) do nothing;

insert into public.task_comments (id, task_id, author_id, body, created_at, updated_at)
values
  ('88888888-0001-4888-8888-000000000001', '66666666-0001-4666-8666-000000000001',
   '11111111-1111-4111-8111-111111111105', 'Rolling completed this morning; watering scheduled for 16:00.',
   now() - interval '5 hours', now() - interval '5 hours'),
  ('88888888-0002-4888-8888-000000000002', '66666666-0003-4666-8666-000000000003',
   '11111111-1111-4111-8111-111111111104', 'Please confirm the blade part number before ordering.',
   now() - interval '2 days', now() - interval '2 days')
on conflict (id) do nothing;

insert into public.task_submissions
  (id, task_id, submitted_by, notes, status, created_at)
values
  ('88888888-0101-4888-8888-000000000101', '66666666-0003-4666-8666-000000000003',
   '11111111-1111-4111-8111-111111111105',
   'Oil changed, blades replaced, test run completed. Ready for review.',
   'pending', now() - interval '1 day')
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- 7. Inventory transactions (FR-05)
-- ---------------------------------------------------------------------------

insert into public.inventory_transactions
  (id, item_id, type, quantity, condition_before, condition_after, status, reference, notes,
   performed_by, approved_by, created_at)
values
  ('aaaaaaaa-0001-4aaa-8aaa-000000000001', '44444444-0002-4444-8444-000000000002',
   'addition', 40, null, 'good', 'approved', 'GRN-2026-001',
   'Initial stock receipt.', '11111111-1111-4111-8111-111111111106',
   '11111111-1111-4111-8111-111111111102', now() - interval '10 days'),
  ('aaaaaaaa-0002-4aaa-8aaa-000000000002', '44444444-0006-4444-8444-000000000006',
   'issuance', 2, 'good', 'good', 'approved', 'ISS-2026-014',
   'Issued to junior training session.', '11111111-1111-4111-8111-111111111106',
   '11111111-1111-4111-8111-111111111102', now() - interval '4 days'),
  ('aaaaaaaa-0003-4aaa-8aaa-000000000003', '44444444-0001-4444-8444-000000000001',
   'return', 1, 'fair', 'good', 'approved', 'RET-2026-003',
   'Returned after re-gripping.', '11111111-1111-4111-8111-111111111106',
   '11111111-1111-4111-8111-111111111102', now() - interval '2 days'),
  ('aaaaaaaa-0004-4aaa-8aaa-000000000004', '44444444-0011-4444-8444-000000000011',
   'adjustment', 2, 'good', 'good', 'pending', 'ADJ-2026-002',
   'Stock count variance — two reams unaccounted for.',
   '11111111-1111-4111-8111-111111111106', null, now() - interval '1 day')
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- 8. Maintenance requests (FR-06)
-- ---------------------------------------------------------------------------

insert into public.maintenance_requests
  (id, reference, facility_id, title, description, status, priority,
   reported_by, assigned_to, scheduled_date, completed_at, resolution_notes, created_at, updated_at)
values
  ('bbbbbbbb-0001-4bbb-8bbb-000000000001', 'RCA-M-0001', '55555555-0007-4555-8555-000000000007',
   'Car park drainage repair',
   'Standing water after rain; surface near the entrance is deteriorating.',
   'assigned', 'high',
   '11111111-1111-4111-8111-111111111104', '11111111-1111-4111-8111-111111111105',
   '2026-12-15', null, null, now() - interval '6 days', now()),
  ('bbbbbbbb-0002-4bbb-8bbb-000000000002', 'RCA-M-0002', '55555555-0003-4555-8555-000000000003',
   'Pavilion changing room light',
   'Two fluorescent fittings flickering in the home changing room.',
   'in_progress', 'medium',
   '11111111-1111-4111-8111-111111111102', '11111111-1111-4111-8111-111111111104',
   '2026-12-11', null, null, now() - interval '3 days', now()),
  ('bbbbbbbb-0003-4bbb-8bbb-000000000003', 'RCA-M-0003', '55555555-0002-4555-8555-000000000002',
   'Replace worn net section (lane 3)',
   'Netting frayed at the base; replacement ordered.',
   'completed', 'medium',
   '11111111-1111-4111-8111-111111111105', '11111111-1111-4111-8111-111111111104',
   '2026-12-05', now() - interval '2 days', 'Netting replaced and tensioned.', now() - interval '9 days', now())
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- 9. Events (FR-06)
-- ---------------------------------------------------------------------------

insert into public.events
  (id, title, description, start_date, end_date, location, status, created_by, created_at, updated_at)
values
  ('cccccccc-0001-4ccc-8ccc-000000000001',
   'Kigali T20 Community League — Round 4',
   'Community league fixtures on the main pitch.',
   '2026-12-12T09:00:00+00:00', '2026-12-12T17:00:00+00:00',
   'Gahanga Cricket Stadium', 'published',
   '11111111-1111-4111-8111-111111111103', now(), now()),
  ('cccccccc-0002-4ccc-8ccc-000000000002',
   'Under-16 Development Camp',
   'Five-day coaching camp for under-16 players.',
   '2026-12-15T08:00:00+00:00', '2026-12-19T16:00:00+00:00',
   'Practice Nets', 'published',
   '11111111-1111-4111-8111-111111111103', now(), now()),
  ('cccccccc-0003-4ccc-8ccc-000000000003',
   'Annual General Meeting',
   'RCA annual general meeting.',
   '2027-02-20T10:00:00+00:00', null,
   'Pavilion', 'draft',
   '11111111-1111-4111-8111-111111111101', now(), now())
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- 10. Announcement (FR-07) — fans out notifications to all active profiles
-- ---------------------------------------------------------------------------

insert into public.announcements
  (id, title, body, audience, department_id, published_by, published_at, created_at)
values
  ('dddddddd-0001-4ddd-8ddd-000000000001',
   'Stadium closed for pitch renovation — 18 to 22 December',
   'The main pitch will be closed for renovation from 18 to 22 December. ' ||
   'Please use the practice nets for training during this period. ' ||
   'Contact the Operations Manager if you need access to the pavilion.',
   'all', null,
   '11111111-1111-4111-8111-111111111102', now(), now())
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- Summary (development convenience)
-- ---------------------------------------------------------------------------

-- Continue past the seeded references so generated ones never collide.
select setval('public.task_reference_seq', 6, true);
select setval('public.maintenance_reference_seq', 3, true);

do $$
declare
  v_profiles int;
  v_tasks int;
  v_items int;
begin
  select count(*) into v_profiles from public.profiles;
  select count(*) into v_tasks from public.tasks;
  select count(*) into v_items from public.inventory_items;
  raise notice 'RCA seed complete: % profiles, % tasks, % inventory items', v_profiles, v_tasks, v_items;
end;
$$;
