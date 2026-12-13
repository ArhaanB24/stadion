begin;

create table public.shared_routes (
  id text primary key check (id ~ '^[A-Za-z0-9_-]{22}$'),
  payload text not null check (
    octet_length(payload) between 4 and 2700000
    and left(payload, 3) = 'v1.'
  ),
  created_at timestamptz not null default now()
);

alter table public.shared_routes enable row level security;
revoke all on public.shared_routes from public, anon, authenticated, service_role;
grant select, insert on public.shared_routes to service_role;

commit;
