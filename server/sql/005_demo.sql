-- Demoläge: ägaren kan visa appen som boende, styrelse eller låssmed, men bara med testkonton.
-- Konton och kunder märkta is_demo innehåller bara påhittade uppgifter. Riktiga konton märks aldrig.
alter table users add column is_demo boolean not null default false;
alter table customers add column is_demo boolean not null default false;

-- Pilotservern som redan finns: där är allt testdata (pilot-seed lämnar en markering i loggen).
-- Ägaren själv märks inte.
do $$ begin
  if exists (select 1 from security_log where detail->>'pilotdata' = 'true') then
    update users set is_demo = true where not is_owner;
    update customers set is_demo = true;
  end if;
end $$;

-- Bara ägaren får se och ändra markeringen, via databasen direkt (inte via appen).
create or replace function app.is_demo_user(uid uuid) returns boolean language sql stable security definer set search_path = public, app as
$$ select coalesce((select is_demo and active and not is_owner from users where id = uid), false)
      and not exists (select 1 from memberships m join customers c on c.id = m.customer_id where m.user_id = uid and not c.is_demo)
      and not exists (select 1 from users u join customers c on c.locksmith_id = u.locksmith_id where u.id = uid and not c.is_demo) $$;
grant execute on function app.is_demo_user(uuid) to nu_auth, nu_app;
