-- Skydd för beställningar: vem får ändra vad, och i vilken ordning.
create or replace function app.orders_guard() returns trigger language plpgsql as $$
declare
  admin boolean := app.is_admin(old.customer_id);
  ok boolean := false;
begin
  -- Gallringen (003_gallring.sql) får ta bort namn i gamla beställningar, inget annat.
  if current_user = 'nu_owner' then if app.gallring_pagar() then return new; end if; end if;
  if new.customer_id <> old.customer_id or new.created_by <> old.created_by or new.orderer_name <> old.orderer_name
     or new.kind <> old.kind or new.number <> old.number or new.created_at <> old.created_at
     or new.unit is distinct from old.unit or new.lost_report_id is distinct from old.lost_report_id then
    raise exception 'Fältet får inte ändras';
  end if;
  if (new.pickup_name <> old.pickup_name or new.pickup_is_other <> old.pickup_is_other or new.payer <> old.payer)
     and not (admin and old.status = 'vantar') then
    raise exception 'Hämtare och betalare kan bara ändras före godkännande';
  end if;
  if new.status <> old.status then
    ok := case
      when old.status = 'vantar' and new.status in ('godkand','nekad') then admin
      when old.status = 'godkand' and new.status = 'klar' then admin or app.is_ls_of(old.customer_id)
      when old.status = 'godkand' and new.status = 'nekad' then admin
      when old.status = 'klar' and new.status = 'utlamnad' then admin or app.is_ls_of(old.customer_id)
      else false end;
    if not ok then raise exception 'Otillåten statusändring % -> %', old.status, new.status; end if;
    -- Har kunden en låssmed sköter låssmeden klar och utlämning
    if new.status in ('klar','utlamnad') and not app.is_ls_of(old.customer_id)
       and (select locksmith_id from customers where id = old.customer_id) is not null then
      raise exception 'Låssmeden markerar den här beställningen';
    end if;
  end if;
  return new;
end $$;
create trigger orders_guard before update on orders for each row execute function app.orders_guard();

-- Beställningar mot nycklar i en annan kunds register stoppas.
-- Märkning, namn och systemnummer fylls i här, så att ingen kan skicka in egna värden.
create or replace function app.items_guard() returns trigger language plpgsql security definer set search_path = public, app as $$
declare k record;
begin
  select k2.designation, k2.name, s.system_number into k from keys k2 join lock_systems s on s.id = k2.system_id
   where k2.id = new.key_id and k2.customer_id = new.customer_id;
  if not found then raise exception 'Nyckeln hör inte till kunden'; end if;
  new.key_designation := k.designation; new.key_name := k.name; new.system_number := k.system_number;
  return new;
end $$;

-- E-post till kundens administratörer, för aviseringar utan innehåll.
create or replace function app.admin_emails(cid uuid) returns setof text language sql stable security definer set search_path = public, app as
$$ select u.email from memberships m join users u on u.id = m.user_id
    where m.customer_id = cid and m.role = 'admin' and u.active
      and (app.role_in(cid) is not null or app.is_ls_of(cid)) $$;
create trigger items_guard before insert on order_items for each row execute function app.items_guard();

-- Säkerhetsloggen går inte att ändra eller radera.
create or replace function app.log_immutable() returns trigger language plpgsql as $$
begin
  -- Enda undantaget: gallringen raderar rader som är äldre än 12 månader.
  if tg_op = 'DELETE' and current_user = 'nu_owner' and old.at < now() - interval '12 months' then
    if app.gallring_pagar() then return old; end if;
  end if;
  raise exception 'Säkerhetsloggen kan inte ändras';
end $$;
create trigger log_no_update before update or delete on security_log for each row execute function app.log_immutable();

grant execute on all functions in schema app to nu_app, nu_auth;

alter table lost_reports add column lock_changed_at timestamptz;

-- Nästa löpnummer för en nyckel. Låssmeden ser inte vem som har nycklarna, så numret räknas här.
create or replace function app.next_serial(kid uuid) returns int language sql volatile security definer set search_path = public, app as
$$ select case when app.is_admin(k.customer_id) or app.is_ls_of(k.customer_id)
               then coalesce((select max(serial) from key_copies where key_id = kid), 0) + 1 end
     from keys k where k.id = kid $$;

-- E-post till låssmedens personal, för aviseringar utan innehåll.
create or replace function app.locksmith_emails(cid uuid) returns setof text language sql stable security definer set search_path = public, app as
$$ select u.email from customers c join users u on u.locksmith_id = c.locksmith_id
    where c.id = cid and u.active and (app.is_admin(cid) or app.is_ls_of(cid)) $$;

-- Uppgifter om en beställning som behövs för att registrera nya nycklar (låssmeden ser inte key_copies).
create or replace function app.orders_done() returns trigger language plpgsql security definer set search_path = public, app as $$
begin
  if new.status = 'utlamnad' and old.status <> 'utlamnad' and new.kind = 'lasbyte' and new.lost_report_id is not null then
    update lost_reports set lock_changed_at = now() where id = new.lost_report_id;
  end if;
  return new;
end $$;
create trigger orders_done after update on orders for each row execute function app.orders_done();

grant execute on all functions in schema app to nu_app, nu_auth;

-- Behöver användaren tvåfaktor? Inloggningen (nu_auth) ser inte medlemskapen, så den frågar här.
create or replace function app.needs_mfa(u uuid) returns boolean language sql stable security definer set search_path = public, app as
$$ select coalesce((select x.is_owner or x.locksmith_id is not null
     or exists (select 1 from memberships m where m.user_id = x.id and m.role = 'admin') from users x where x.id = u), true) $$;
revoke execute on function app.needs_mfa(uuid) from public;
grant execute on function app.needs_mfa(uuid) to nu_auth;

-- Låssmeden markerar utlämnad. Efteråt ser låssmeden inte beställningen, därför en egen funktion.
create or replace function app.ls_handed_out(oid uuid) returns void language plpgsql security definer set search_path = public, app as $$
begin
  if not exists (select 1 from orders where id = oid and status = 'klar' and app.is_ls_of(customer_id)) then
    raise exception 'Beställningen är inte klar att lämna ut';
  end if;
  if not exists (select 1 from receipts where order_id = oid and id_checked_by = app.uid()) then
    raise exception 'Kvittens saknas';
  end if;
  update orders set status = 'utlamnad', handed_out_at = now() where id = oid;
end $$;
revoke execute on function app.ls_handed_out(uuid) from public;
grant execute on function app.ls_handed_out(uuid) to nu_app;
