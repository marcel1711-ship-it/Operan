-- Resellers (street sellers, hotels, concierges, agencies). Each has a code that goes in its
-- link / QR: bookings paid from that link are attributed to it. Additive.
create table if not exists public.resellers (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  name text not null,
  kind text not null default 'seller' check (kind in ('seller', 'hotel', 'concierge', 'agency', 'other')),
  phone text,
  commission_percentage numeric(5,2) not null default 0 check (commission_percentage >= 0 and commission_percentage <= 100),
  code text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists resellers_tenant_code on public.resellers (tenant_id, lower(code));
create index if not exists resellers_tenant on public.resellers (tenant_id);

alter table public.resellers enable row level security;
drop policy if exists resellers_member_all on public.resellers;
create policy resellers_member_all on public.resellers for all to authenticated
  using (public.is_super_admin() or public.is_tenant_member(tenant_id))
  with check (public.is_super_admin() or public.is_tenant_member(tenant_id));

alter table public.reservations add column if not exists reseller_id uuid references public.resellers(id) on delete set null;
create index if not exists reservations_reseller on public.reservations (reseller_id) where reseller_id is not null;

-- Public: is this code a live reseller of this business? (name only — nothing private)
create or replace function public.get_public_reseller(p_tenant_slug text, p_code text)
returns jsonb language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select coalesce((
    select jsonb_build_object('name', r.name, 'kind', r.kind)
    from resellers r join tenants t on t.id = r.tenant_id
    where t.slug = p_tenant_slug and lower(r.code) = lower(coalesce(p_code, '')) and r.is_active
  ), 'null'::jsonb)
$$;
grant execute on function public.get_public_reseller(text, text) to anon, authenticated;
