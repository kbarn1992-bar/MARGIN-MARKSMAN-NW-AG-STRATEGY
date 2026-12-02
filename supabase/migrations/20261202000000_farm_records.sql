-- MARGIN MARKSMAN Farm OS storage table (used when STORAGE_PROVIDER=supabase).
-- One generic JSON document table keeps the schema stable as modules evolve.
create table if not exists public.farm_records (
  id uuid primary key default gen_random_uuid(),
  collection text not null,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists farm_records_collection_idx on public.farm_records (collection, created_at);
create index if not exists farm_records_data_idx on public.farm_records using gin (data jsonb_path_ops);

-- Only the server (service role) reads or writes. No policies = no access for anon/auth users.
alter table public.farm_records enable row level security;
revoke all on public.farm_records from anon, authenticated;
