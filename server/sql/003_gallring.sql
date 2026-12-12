-- Gallring enligt docs/gdpr/3-gallring.md. Körs en gång per dygn av servern.
-- Funktionen körs som ägaren av tabellerna, men kan bara radera enligt de fasta reglerna nedan.

alter table users add column deactivated_at timestamptz;
create or replace function app.users_deactivated() returns trigger language plpgsql as $$
begin
  if new.active is distinct from old.active then
    new.deactivated_at := case when new.active then null else now() end;
  end if;
  return new;
end $$;
create trigger users_deactivated before update on users for each row execute function app.users_deactivated();

-- Gallringen markerar sig med en hemlig nyckel som bara databasägaren kan läsa.
-- Då kan ingen annan databasfunktion låtsas vara gallringen och komma förbi skydden.
create table app.gallring_nyckel (v text not null);
insert into app.gallring_nyckel values (gen_random_uuid()::text || gen_random_uuid()::text);
revoke all on app.gallring_nyckel from public;
create or replace function app.gallring_pagar() returns boolean language sql stable as
$$ select coalesce(current_setting('app.gallring', true) = (select v from app.gallring_nyckel), false) $$;
revoke all on function app.gallring_pagar() from public;

create or replace function app.gallra() returns jsonb language plpgsql security definer set search_path = public, app as $$
declare n jsonb := '{}'; k int;
  -- En nyckel som fortfarande gäller: utlämnad, eller borttappad utan att låset har bytts.
begin
  perform set_config('app.gallring', (select v from app.gallring_nyckel), true);

  delete from login_codes where expires_at < now() or used_at is not null;
  get diagnostics k = row_count; n := n || jsonb_build_object('inloggningskoder', k);
  delete from login_attempts where at < now() - interval '1 day';
  get diagnostics k = row_count; n := n || jsonb_build_object('inloggningsforsok', k);
  delete from sessions where expires_at < now();
  get diagnostics k = row_count; n := n || jsonb_build_object('sessioner', k);

  -- Kvittenser: 2 år efter utlämningen, och bara när personen inte har någon nyckel som fortfarande gäller.
  delete from receipts r
   where r.created_at < now() - interval '2 years'
     and not exists (
       select 1 from key_copies kc
         left join lost_reports lr on lr.key_copy_id = kc.id
        where kc.customer_id = r.customer_id
          and (kc.status = 'utlamnad' or (kc.status = 'rapporterad_borttappad' and lr.lock_changed_at is null))
          and (kc.holder_name = r.recipient_name
               or kc.holder_user_id = (select o.created_by from orders o where o.id = r.order_id)));
  get diagnostics k = row_count; n := n || jsonb_build_object('kvittenser', k);

  -- Vem som hade en nyckel: tas bort 2 år efter återlämning eller låsbyte.
  update key_copies kc set holder_user_id = null, holder_name = null, unit = null
   where (kc.holder_name is not null or kc.holder_user_id is not null)
     and ((kc.status = 'aterlamnad' and kc.since < current_date - interval '2 years')
       or (kc.status = 'rapporterad_borttappad' and exists (
             select 1 from lost_reports lr where lr.key_copy_id = kc.id
                and lr.lock_changed_at < now() - interval '2 years')));
  get diagnostics k = row_count; n := n || jsonb_build_object('nyckelinnehav', k);

  update lost_reports set holder_name = 'Gallrad', unit = null
   where lock_changed_at < now() - interval '2 years' and holder_name <> 'Gallrad';
  get diagnostics k = row_count; n := n || jsonb_build_object('borttappade', k);

  -- Beställningar: namnen tas bort 2 år efter utlämning eller nej.
  update orders set orderer_name = 'Gallrad', pickup_name = 'Gallrad', unit = null
   where status in ('utlamnad','nekad') and orderer_name <> 'Gallrad'
     and coalesce(handed_out_at, decided_at, created_at) < now() - interval '2 years';
  get diagnostics k = row_count; n := n || jsonb_build_object('bestallningar', k);

  -- Stängda konton: uppgifterna tas bort 30 dagar efter att kontot stängdes.
  -- Raden finns kvar som "Gallrad", eftersom gamla beställningar pekar på den.
  delete from memberships m using users u where u.id = m.user_id and not u.active and u.deactivated_at < now() - interval '30 days';
  update users set email = 'gallrad-' || id || '@gallrad.invalid', name = 'Gallrad', phone = null,
         password_hash = null, totp_secret_enc = null, totp_enabled = false, is_owner = false, locksmith_id = null
   where not active and deactivated_at < now() - interval '30 days' and name <> 'Gallrad';
  get diagnostics k = row_count; n := n || jsonb_build_object('konton', k);

  delete from security_log where at < now() - interval '12 months';
  get diagnostics k = row_count; n := n || jsonb_build_object('sakerhetslogg', k);

  perform set_config('app.gallring', '', true);
  insert into security_log (event, detail) values ('gallring', n);
  return n;
end $$;
revoke all on function app.gallra() from public;
grant execute on function app.gallra() to nu_app;
