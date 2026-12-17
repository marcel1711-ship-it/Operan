-- Commission paid to a reseller for a month. Marking it paid also records the expense in
-- Nautium (per boat) for businesses connected to Nautium. Additive.
create table if not exists public.reseller_payouts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  reseller_id uuid not null references public.resellers(id) on delete cascade,
  period_month date not null,
  amount numeric(12,2) not null,
  currency text not null default 'USD',
  paid_at timestamptz not null default now(),
  created_by uuid
);
create unique index if not exists reseller_payouts_one_per_month on public.reseller_payouts (reseller_id, period_month);
alter table public.reseller_payouts enable row level security;
drop policy if exists reseller_payouts_member_select on public.reseller_payouts;
create policy reseller_payouts_member_select on public.reseller_payouts for select to authenticated
  using (public.is_super_admin() or public.is_tenant_member(tenant_id));
