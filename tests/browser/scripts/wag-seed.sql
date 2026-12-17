-- Synthetic roster only, in the separate disposable wag_auth_test database.
create table if not exists public."VerifiedNumber" (
  email text,
  is_active boolean not null default true,
  "callDashboardAccess" boolean not null default false,
  "adminAccess" boolean not null default false
);
truncate public."VerifiedNumber";
insert into public."VerifiedNumber" (email, is_active, "callDashboardAccess", "adminAccess") values
  ('admin@eval.test', true, false, true),
  ('priya@eval.test', true, true, false),
  ('raj@eval.test', true, true, false),
  ('gone@eval.test', true, true, false),
  ('nobody@eval.test', true, true, false),
  ('newstarter@eval.test', true, true, false),
  ('admin@perf.test', true, false, true),
  ('bootstrap@eval.test', true, true, false);
insert into public."VerifiedNumber" (email, "callDashboardAccess")
select 'caller' || i || '@perf.test', true from generate_series(0,9) i;
-- The assignment picker test adds eight local callers to exercise search.
insert into public."VerifiedNumber" (email, "callDashboardAccess")
select 'caller' || i || '@eval.test', true from generate_series(1,8) i;

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'callongo_wag_reader') then
    create role callongo_wag_reader login password 'wag-auth-fixture-only';
  end if;
end $$;
alter role callongo_wag_reader set default_transaction_read_only = on;
grant connect on database wag_auth_test to callongo_wag_reader;
grant usage on schema public to callongo_wag_reader;
grant select (email, is_active, "callDashboardAccess", "adminAccess")
  on public."VerifiedNumber" to callongo_wag_reader;
alter table public."VerifiedNumber" enable row level security;
drop policy if exists callongo_wag_reader_select on public."VerifiedNumber";
create policy callongo_wag_reader_select on public."VerifiedNumber"
  for select to callongo_wag_reader using (true);
