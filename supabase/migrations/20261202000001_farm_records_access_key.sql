-- OPTIONAL: lets the app use the publishable key instead of the service-role key.
-- Requests must send header `x-farmos-key: <FARMOS_DB_KEY>`; only its sha256 is stored here.
-- After applying, register the key once (run in the SQL editor, with your real key):
--   insert into farmos.farmos_access (key_hash) values (encode(sha256(convert_to('<FARMOS_DB_KEY>', 'utf8')), 'hex'));
create schema if not exists farmos;
revoke all on schema farmos from anon, authenticated;

create table if not exists farmos.farmos_access (
  key_hash text primary key,
  created_at timestamptz not null default now()
);

create or replace function farmos.farmos_key_ok()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from farmos.farmos_access
    where key_hash = encode(sha256(convert_to(coalesce(current_setting('request.headers', true)::json ->> 'x-farmos-key', ''), 'utf8')), 'hex')
  );
$$;
revoke all on farmos.farmos_access from public, anon, authenticated;
revoke all on function farmos.farmos_key_ok() from public;
grant usage on schema farmos to anon;
grant execute on function farmos.farmos_key_ok() to anon;

grant select, insert, update, delete on public.farm_records to anon;
drop policy if exists farmos_key_access on public.farm_records;
create policy farmos_key_access on public.farm_records
  for all to anon
  using ((select farmos.farmos_key_ok()))
  with check ((select farmos.farmos_key_ok()));
