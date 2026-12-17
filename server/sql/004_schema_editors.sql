-- Vem får lägga in och ändra låsschemat (låssystem, cylindrar, nycklar och vilka dörrar nycklarna passar i)?
--   * ägaren,
--   * kundens anslutna låssmed,
--   * kundens administratör, men bara när kunden inte har någon ansluten låssmed (kunden sköter då schemat själv).
-- Låssmeden ser schemat för sina egna kunder men ALDRIG vem som har vilken nyckel (key_copies är oförändrad).
-- Bara kunden (eller ägaren) kan ta bort ett låssystem. Låssmeden kan inte.

create or replace function app.can_edit_schema(cid uuid) returns boolean language sql stable security definer set search_path = public, app as
$$ select app.is_owner() or app.is_ls_of(cid)
       or (app.is_admin(cid) and exists (select 1 from customers c where c.id = cid and c.locksmith_id is null)) $$;

-- Är nyckeln i bruk (utlämnade exemplar, förråd eller beställningar)? Svarar bara ja eller nej, inget om vem.
create or replace function app.key_in_use(kid uuid) returns boolean language sql stable security definer set search_path = public, app as
$$ select exists (select 1 from key_copies where key_id = kid) or exists (select 1 from order_items where key_id = kid) $$;

drop policy sys_sel on lock_systems;
drop policy sys_mod on lock_systems;
create policy sys_sel on lock_systems for select to nu_app using (
  app.is_owner() or app.is_admin(customer_id) or app.is_ls_of(customer_id));
create policy sys_ins on lock_systems for insert to nu_app with check (app.can_edit_schema(customer_id));
create policy sys_upd on lock_systems for update to nu_app using (app.can_edit_schema(customer_id)) with check (app.can_edit_schema(customer_id));
create policy sys_del on lock_systems for delete to nu_app using (app.is_owner() or app.is_admin(customer_id));

drop policy cyl_sel on cylinders;
drop policy cyl_mod on cylinders;
create policy cyl_sel on cylinders for select to nu_app using (app.is_owner() or app.is_admin(customer_id) or app.is_ls_of(customer_id));
create policy cyl_mod on cylinders for all to nu_app using (app.can_edit_schema(customer_id)) with check (app.can_edit_schema(customer_id));

drop policy keys_sel on keys;
drop policy keys_mod on keys;
create policy keys_sel on keys for select to nu_app using (
  app.is_owner() or app.is_admin(customer_id) or app.is_ls_of(customer_id)
  or (app.role_in(customer_id) = 'resident' and (
        (resident_orderable and (apartment_unit is null or apartment_unit = app.my_unit(customer_id)))
        or exists (select 1 from key_copies kc where kc.key_id = keys.id and kc.holder_user_id = app.uid()))));
create policy keys_ins on keys for insert to nu_app with check (app.can_edit_schema(customer_id));
create policy keys_upd on keys for update to nu_app using (app.can_edit_schema(customer_id)) with check (app.can_edit_schema(customer_id));
-- En nyckel som är i bruk tas aldrig bort, annars skulle registret över vem som har den försvinna.
create policy keys_del on keys for delete to nu_app using (app.can_edit_schema(customer_id) and not app.key_in_use(id));

drop policy kcyl_sel on key_cylinders;
drop policy kcyl_mod on key_cylinders;
create policy kcyl_sel on key_cylinders for select to nu_app using (app.is_owner() or app.is_admin(customer_id) or app.is_ls_of(customer_id));
create policy kcyl_mod on key_cylinders for all to nu_app using (app.can_edit_schema(customer_id)) with check (app.can_edit_schema(customer_id));

-- Databasen ser själv till att allt i schemat hör till samma kund och samma låssystem,
-- så att ingen kan koppla ihop en egen nyckel med en annan kunds cylinder.
create or replace function app.schema_guard() returns trigger language plpgsql security definer set search_path = public, app as $$
begin
  if tg_table_name in ('keys', 'cylinders') then
    if not exists (select 1 from lock_systems s where s.id = new.system_id and s.customer_id = new.customer_id) then
      raise exception 'Låssystemet hör inte till kunden';
    end if;
    if tg_op = 'UPDATE' and (new.customer_id <> old.customer_id or new.system_id <> old.system_id) then
      raise exception 'Fältet får inte ändras';
    end if;
  elsif tg_table_name = 'key_cylinders' then
    if not exists (select 1 from keys k join cylinders c on c.system_id = k.system_id
                    where k.id = new.key_id and c.id = new.cylinder_id and k.customer_id = new.customer_id and c.customer_id = new.customer_id) then
      raise exception 'Nyckel och cylinder hör inte ihop';
    end if;
  elsif tg_table_name = 'lock_systems' and tg_op = 'UPDATE' and new.customer_id <> old.customer_id then
    raise exception 'Fältet får inte ändras';
  end if;
  return new;
end $$;
create trigger keys_schema_guard before insert or update on keys for each row execute function app.schema_guard();
create trigger cyl_schema_guard before insert or update on cylinders for each row execute function app.schema_guard();
create trigger kcyl_schema_guard before insert or update on key_cylinders for each row execute function app.schema_guard();
create trigger sys_schema_guard before update on lock_systems for each row execute function app.schema_guard();
