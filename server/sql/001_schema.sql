-- Nyckeluppgifter: databasschema.
-- Körs av databasrollen nu_owner (äger tabellerna).
-- Appen ansluter som nu_app (allt utom inloggning) och nu_auth (bara inloggning).
-- Behörigheten kontrolleras i servern OCH här med radnivåskydd (RLS).
--
-- REGEL: Inga nyckelkoder, cylinderkoder eller delningsuppgifter får finnas i databasen.
-- Därför finns inga sådana kolumner, och textfält kontrolleras (se check_no_code).

create schema if not exists app;

-- Avvisar text som ser ut som en kod: fem eller fler siffror i följd.
create or replace function app.no_code(t text) returns boolean
language sql immutable as $$ select t is null or t !~ '[0-9]{5,}' $$;

create table locksmiths (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 2 and 80 and app.no_code(name)),
  email text not null check (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  phone text check (phone ~ '^[0-9 +()-]{0,20}$'),
  branding jsonb,                       -- plats för färg och logga senare, inget gränssnitt i piloten
  created_at timestamptz not null default now()
);

create table users (
  id uuid primary key default gen_random_uuid(),
  email text not null check (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  name text not null check (length(name) between 2 and 80 and app.no_code(name)),
  phone text check (phone ~ '^[0-9 +()-]{0,20}$'),
  is_owner boolean not null default false,
  locksmith_id uuid references locksmiths(id),
  active boolean not null default true,
  -- Inloggningsuppgifter. Läses bara av nu_auth (kolumnbehörighet nedan).
  password_hash text,
  totp_secret_enc text,
  totp_enabled boolean not null default false,
  created_at timestamptz not null default now(),
  last_login timestamptz
);
create unique index users_email_uq on users (lower(email));

create table customers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 2 and 80 and app.no_code(name)),
  type text not null check (type in ('brf','foretag','annat')),
  address text check (app.no_code(address) and length(address) <= 120),
  locksmith_id uuid references locksmiths(id),      -- null = kör utan ansluten låssmed
  residents_by_locksmith boolean not null default false,
  own_locksmith_name text check (app.no_code(own_locksmith_name)),
  own_locksmith_email text check (own_locksmith_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  price_mode text not null default 'locksmith' check (price_mode in ('locksmith','own')),
  branding jsonb,
  created_at timestamptz not null default now()
);

create table memberships (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references customers(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  role text not null check (role in ('admin','resident')),
  unit text check (length(unit) <= 20 and app.no_code(unit)),
  title text check (length(title) <= 40 and app.no_code(title)),
  unique (customer_id, user_id)
);

create table lock_systems (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references customers(id) on delete cascade,
  name text not null check (length(name) between 1 and 60 and app.no_code(name)),
  manufacturer text check (length(manufacturer) <= 40 and app.no_code(manufacturer)),
  system_number text not null check (system_number ~ '^[A-Za-z0-9 -]{1,20}$')
);

create table cylinders (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references customers(id) on delete cascade,
  system_id uuid not null references lock_systems(id) on delete cascade,
  designation text not null check (designation ~ '^[A-Za-zÅÄÖåäö0-9-]{1,8}$'),
  location text not null check (length(location) between 1 and 60 and app.no_code(location)),
  unique (system_id, designation)
);

create table keys (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references customers(id) on delete cascade,
  system_id uuid not null references lock_systems(id) on delete cascade,
  designation text not null check (designation ~ '^[A-Za-zÅÄÖåäö0-9-]{1,8}$'),  -- märkning, t.ex. FS eller H. Aldrig kod.
  name text not null check (length(name) between 1 and 60 and app.no_code(name)),
  plain_name text check (length(plain_name) <= 60 and app.no_code(plain_name)),
  apartment_unit text check (length(apartment_unit) <= 20 and app.no_code(apartment_unit)),
  resident_orderable boolean not null default false,
  unique (system_id, designation)
);

create table key_cylinders (
  key_id uuid not null references keys(id) on delete cascade,
  cylinder_id uuid not null references cylinders(id) on delete cascade,
  customer_id uuid not null references customers(id) on delete cascade,
  primary key (key_id, cylinder_id)
);

create table key_copies (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references customers(id) on delete cascade,
  key_id uuid not null references keys(id) on delete cascade,
  serial int not null,
  status text not null check (status in ('lager','utlamnad','rapporterad_borttappad','aterlamnad')),
  holder_user_id uuid references users(id),
  holder_name text check (length(holder_name) <= 80 and app.no_code(holder_name)),
  unit text check (length(unit) <= 20 and app.no_code(unit)),
  since date not null default current_date,
  unique (key_id, serial)
);

create table lost_reports (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references customers(id) on delete cascade,
  key_copy_id uuid not null references key_copies(id),
  reported_by uuid not null references users(id),
  holder_name text not null,
  unit text,
  created_at timestamptz not null default now(),
  decision text check (decision in ('byt','vanta')),
  decided_by uuid references users(id),
  decided_at timestamptz
);

create table orders (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references customers(id) on delete cascade,
  number int generated always as identity,
  kind text not null default 'nyckel' check (kind in ('nyckel','lasbyte')),
  status text not null check (status in ('vantar','godkand','nekad','klar','utlamnad')),
  created_by uuid not null references users(id),
  orderer_name text not null,
  unit text,
  pickup_name text not null check (length(pickup_name) between 3 and 81 and app.no_code(pickup_name)),
  pickup_is_other boolean not null default false,
  payer text not null default 'resident' check (payer in ('resident','customer')),
  lost_report_id uuid references lost_reports(id),
  decided_by uuid references users(id),
  decided_at timestamptz,
  ready_at timestamptz,
  ready_by uuid references users(id),
  handed_out_at timestamptz,
  emailed_to_own_locksmith_at timestamptz,
  created_at timestamptz not null default now()
);

create table order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id) on delete cascade,
  customer_id uuid not null references customers(id) on delete cascade,
  key_id uuid not null references keys(id),
  key_designation text not null,
  key_name text not null,
  system_number text not null,
  quantity int not null check (quantity between 1 and 50)
);

create table receipts (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references customers(id) on delete cascade,
  order_id uuid references orders(id),
  recipient_name text not null check (app.no_code(recipient_name)),
  items text not null,
  id_checked_by uuid not null references users(id),   -- vem som kontrollerade legitimationen. Ingen kopia, inget id-nummer.
  id_checked_by_name text not null,
  signature_enc text not null,                          -- underskriften, krypterad i appen
  created_at timestamptz not null default now()
);

create table locksmith_prices (
  id uuid primary key default gen_random_uuid(),
  locksmith_id uuid not null references locksmiths(id) on delete cascade,
  item text not null check (item in ('nyckel','lasbyte_cylinder')),
  price_kr int not null check (price_kr between 0 and 100000),
  unique (locksmith_id, item)
);

create table customer_prices (
  customer_id uuid not null references customers(id) on delete cascade,
  item text not null check (item in ('nyckel','lasbyte_cylinder')),
  price_kr int not null check (price_kr between 0 and 100000),
  primary key (customer_id, item)
);

-- Säkerhetslogg. Innehåller id:n och händelser, aldrig koder, legitimationer eller id-nummer.
create table security_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor_user_id uuid,
  event text not null,
  customer_id uuid,
  target text,
  detail jsonb
);

-- Inloggning
create table sessions (
  token_hash text primary key,
  user_id uuid not null references users(id) on delete cascade,
  mfa_ok boolean not null default false,
  via_totp boolean not null default false,   -- sessionen skapades med tvåfaktor
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  last_seen timestamptz not null default now()
);
create table login_codes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  purpose text not null check (purpose in ('login','invite')),
  code_hash text not null,
  expires_at timestamptz not null,
  attempts int not null default 0,
  used_at timestamptz
);
create table login_attempts (
  key text not null,
  at timestamptz not null default now()
);
create index login_attempts_key on login_attempts (key, at);

---------------------------------------------------------------------------
-- Hjälpfunktioner för behörighet. Körs som ägaren så att de inte loopar i RLS.
---------------------------------------------------------------------------
create or replace function app.uid() returns uuid language sql stable as
$$ select nullif(current_setting('app.uid', true), '')::uuid $$;

create or replace function app.is_owner() returns boolean language sql stable security definer set search_path = public, app as
$$ select coalesce((select is_owner and active from users where id = app.uid()), false) $$;

create or replace function app.my_locksmith() returns uuid language sql stable security definer set search_path = public, app as
$$ select locksmith_id from users where id = app.uid() and active $$;

create or replace function app.role_in(cid uuid) returns text language sql stable security definer set search_path = public, app as
$$ select m.role from memberships m join users u on u.id = m.user_id
   where m.customer_id = cid and m.user_id = app.uid() and u.active $$;

create or replace function app.is_admin(cid uuid) returns boolean language sql stable as
$$ select coalesce(app.role_in(cid) = 'admin', false) $$;

create or replace function app.is_ls_of(cid uuid) returns boolean language sql stable security definer set search_path = public, app as
$$ select app.my_locksmith() is not null
      and exists (select 1 from customers c where c.id = cid and c.locksmith_id = app.my_locksmith()) $$;

create or replace function app.my_unit(cid uuid) returns text language sql stable security definer set search_path = public, app as
$$ select unit from memberships where customer_id = cid and user_id = app.uid() $$;

-- Får låssmeden se den här beställningen? Bara godkända eller klara, hos egna kunder.
create or replace function app.ls_sees_order(oid uuid) returns boolean language sql stable security definer set search_path = public, app as
$$ select exists (select 1 from orders o where o.id = oid and o.status in ('godkand','klar') and app.is_ls_of(o.customer_id)) $$;

create or replace function app.can_see_order(oid uuid) returns boolean language sql stable security definer set search_path = public, app as
$$ select exists (select 1 from orders o where o.id = oid and (app.is_admin(o.customer_id) or o.created_by = app.uid()))
       or app.ls_sees_order(oid) $$;

-- Priset en boende ser. Boende läser aldrig pristabellerna direkt.
create or replace function app.resident_price(cid uuid, it text) returns int language sql stable security definer set search_path = public, app as
$$ select case when app.role_in(cid) is null then null
   when c.price_mode = 'own' then (select price_kr from customer_prices where customer_id = cid and item = it)
   else (select price_kr from locksmith_prices where locksmith_id = c.locksmith_id and item = it) end
   from customers c where c.id = cid $$;

---------------------------------------------------------------------------
-- Radnivåskydd
---------------------------------------------------------------------------
alter table locksmiths enable row level security;
alter table users enable row level security;
alter table customers enable row level security;
alter table memberships enable row level security;
alter table lock_systems enable row level security;
alter table cylinders enable row level security;
alter table keys enable row level security;
alter table key_cylinders enable row level security;
alter table key_copies enable row level security;
alter table lost_reports enable row level security;
alter table orders enable row level security;
alter table order_items enable row level security;
alter table receipts enable row level security;
alter table locksmith_prices enable row level security;
alter table customer_prices enable row level security;
alter table security_log enable row level security;
alter table sessions enable row level security;
alter table login_codes enable row level security;
alter table login_attempts enable row level security;

-- Låssmedsföretag: ägaren allt, låssmeden sitt eget, kunden sin egen låssmed.
create policy ls_sel on locksmiths for select to nu_app using (
  app.is_owner() or id = app.my_locksmith()
  or exists (select 1 from customers c where c.locksmith_id = locksmiths.id and app.role_in(c.id) is not null));
create policy ls_ins on locksmiths for insert to nu_app with check (app.is_owner());
create policy ls_upd on locksmiths for update to nu_app using (app.is_owner()) with check (app.is_owner());

-- Användare
create policy users_sel on users for select to nu_app using (
  id = app.uid() or app.is_owner()
  or exists (select 1 from memberships m where m.user_id = users.id and app.is_admin(m.customer_id))
  or exists (select 1 from memberships m join customers c on c.id = m.customer_id
             where m.user_id = users.id and app.is_ls_of(c.id)
               and (m.role = 'admin' or c.residents_by_locksmith)));
create policy users_ins on users for insert to nu_app with check (
  app.is_owner()
  or (not is_owner and locksmith_id is null and app.uid() is not null
      and exists (select 1 from memberships m where m.user_id = app.uid() and m.role = 'admin'))
  or (not is_owner and locksmith_id is null and app.my_locksmith() is not null));
create policy users_upd on users for update to nu_app using (
  id = app.uid() or app.is_owner()
  or exists (select 1 from memberships m where m.user_id = users.id and m.role = 'resident' and app.is_admin(m.customer_id)))
  with check (app.is_owner() or (not is_owner and locksmith_id is not distinct from app.my_locksmith()) or (not is_owner and locksmith_id is null));
create policy users_auth on users for all to nu_auth using (true) with check (true);

-- Kunder
create policy cust_sel on customers for select to nu_app using (
  app.is_owner() or app.role_in(id) is not null or app.is_ls_of(id));
create policy cust_ins on customers for insert to nu_app with check (app.is_owner());
create policy cust_upd on customers for update to nu_app using (app.is_owner() or app.is_admin(id)) with check (app.is_owner() or app.is_admin(id));

-- Medlemskap: kunden, ägaren, låssmeden bara adminkonton (eller boende om kunden valt det)
create policy mem_sel on memberships for select to nu_app using (
  user_id = app.uid() or app.is_owner() or app.is_admin(customer_id)
  or (app.is_ls_of(customer_id) and (role = 'admin' or (select residents_by_locksmith from customers where id = customer_id))));
create policy mem_ins on memberships for insert to nu_app with check (
  app.is_owner()
  or (app.is_admin(customer_id) and role = 'resident')
  or (app.is_ls_of(customer_id) and (role = 'admin' or (select residents_by_locksmith from customers where id = customer_id))));
create policy mem_upd on memberships for update to nu_app using (app.is_owner() or (app.is_admin(customer_id) and role = 'resident'))
  with check (app.is_owner() or (app.is_admin(customer_id) and role = 'resident'));
create policy mem_del on memberships for delete to nu_app using (app.is_owner() or (app.is_admin(customer_id) and role = 'resident'));

-- Låssystem: kunden och ägaren. Låssmeden ser systemen (nummer), men inte nycklar och cylindrar.
create policy sys_sel on lock_systems for select to nu_app using (
  app.is_owner() or app.is_admin(customer_id) or app.is_ls_of(customer_id));
create policy sys_mod on lock_systems for all to nu_app using (app.is_owner()) with check (app.is_owner());

create policy cyl_sel on cylinders for select to nu_app using (app.is_owner() or app.is_admin(customer_id));
create policy cyl_mod on cylinders for all to nu_app using (app.is_owner()) with check (app.is_owner());

-- Nycklar: kunden och ägaren. Boende ser bara nycklar de har eller får beställa.
create policy keys_sel on keys for select to nu_app using (
  app.is_owner() or app.is_admin(customer_id)
  or (app.role_in(customer_id) = 'resident' and (
        (resident_orderable and (apartment_unit is null or apartment_unit = app.my_unit(customer_id)))
        or exists (select 1 from key_copies kc where kc.key_id = keys.id and kc.holder_user_id = app.uid()))));
create policy keys_mod on keys for all to nu_app using (app.is_owner()) with check (app.is_owner());

create policy kcyl_sel on key_cylinders for select to nu_app using (app.is_owner() or app.is_admin(customer_id));
create policy kcyl_mod on key_cylinders for all to nu_app using (app.is_owner()) with check (app.is_owner());

-- Vem som har vilken nyckel: bara kunden. Boende bara sina egna. Varken ägaren eller låssmeden.
create policy copies_sel on key_copies for select to nu_app using (
  app.is_admin(customer_id) or holder_user_id = app.uid());
create policy copies_ins on key_copies for insert to nu_app with check (
  app.is_admin(customer_id)
  or exists (select 1 from orders o where o.customer_id = key_copies.customer_id and app.ls_sees_order(o.id)));
create policy copies_upd on key_copies for update to nu_app using (
  app.is_admin(customer_id) or holder_user_id = app.uid())
  with check (app.is_admin(customer_id) or (holder_user_id = app.uid() and status = 'rapporterad_borttappad'));

create policy lost_sel on lost_reports for select to nu_app using (app.is_admin(customer_id) or reported_by = app.uid());
create policy lost_ins on lost_reports for insert to nu_app with check (
  reported_by = app.uid() and app.role_in(customer_id) is not null);
create policy lost_upd on lost_reports for update to nu_app using (app.is_admin(customer_id)) with check (app.is_admin(customer_id));

-- Beställningar
create policy ord_sel on orders for select to nu_app using (
  app.is_admin(customer_id) or created_by = app.uid()
  or (status in ('godkand','klar') and app.is_ls_of(customer_id)));
create policy ord_ins on orders for insert to nu_app with check (
  created_by = app.uid() and app.role_in(customer_id) is not null
  and (status = 'vantar' or (status = 'godkand' and app.is_admin(customer_id))));
create policy ord_upd_admin on orders for update to nu_app using (app.is_admin(customer_id)) with check (app.is_admin(customer_id));
create policy ord_upd_ls on orders for update to nu_app
  using (status in ('godkand','klar') and app.is_ls_of(customer_id))
  with check (status in ('klar','utlamnad') and app.is_ls_of(customer_id));

create policy items_sel on order_items for select to nu_app using (app.can_see_order(order_id));
create policy items_ins on order_items for insert to nu_app with check (
  exists (select 1 from orders o where o.id = order_id and o.created_by = app.uid() and o.customer_id = order_items.customer_id));

-- Kvittenser: bara kunden läser. Låssmeden får skapa en vid utlämning men inte läsa den.
create policy rec_sel on receipts for select to nu_app using (app.is_admin(customer_id));
create policy rec_ins on receipts for insert to nu_app with check (
  id_checked_by = app.uid()
  and (app.is_admin(customer_id) or (order_id is not null and app.ls_sees_order(order_id))));

-- Priser
create policy lp_sel on locksmith_prices for select to nu_app using (
  locksmith_id = app.my_locksmith() or app.is_owner()
  or exists (select 1 from customers c where c.locksmith_id = locksmith_prices.locksmith_id and app.is_admin(c.id)));
create policy lp_mod on locksmith_prices for all to nu_app using (locksmith_id = app.my_locksmith()) with check (locksmith_id = app.my_locksmith());
create policy cp_all on customer_prices for all to nu_app using (app.is_admin(customer_id)) with check (app.is_admin(customer_id));

-- Säkerhetslogg: alla får skriva sina egna händelser, bara ägaren läser.
create policy log_ins on security_log for insert to nu_app with check (actor_user_id is not distinct from app.uid());
create policy log_sel on security_log for select to nu_app using (app.is_owner());
create policy log_auth on security_log for insert to nu_auth with check (true);

create policy sess_auth on sessions for all to nu_auth using (true) with check (true);
create policy codes_auth on login_codes for all to nu_auth using (true) with check (true);
create policy att_auth on login_attempts for all to nu_auth using (true) with check (true);

---------------------------------------------------------------------------
-- Rättigheter. nu_app kommer aldrig åt lösenord, tvåfaktornycklar eller sessioner.
---------------------------------------------------------------------------
grant usage on schema app to nu_app, nu_auth;
grant execute on all functions in schema app to nu_app, nu_auth;
grant select, insert, update on locksmiths, customers, lock_systems, cylinders, keys, key_cylinders,
  key_copies, lost_reports, orders, order_items, locksmith_prices, customer_prices to nu_app;
grant delete on lock_systems, cylinders, keys, key_cylinders, memberships, customer_prices, locksmith_prices to nu_app;
grant select, insert, update on memberships to nu_app;
grant select, insert on receipts to nu_app;
grant select, insert on security_log to nu_app;
grant select (id, email, name, phone, is_owner, locksmith_id, active, created_at, last_login) on users to nu_app;
grant insert (id, email, name, phone, is_owner, locksmith_id) on users to nu_app;
grant update (name, phone, active) on users to nu_app;

grant select, insert, update on users to nu_auth;
grant select, insert, update, delete on sessions, login_codes, login_attempts to nu_auth;
grant insert on security_log to nu_auth;
