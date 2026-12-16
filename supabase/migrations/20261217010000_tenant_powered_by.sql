-- Footer brand per tenant: 'operan' (default) or 'nautium' for tenants that come from Nautium.
alter table public.tenants add column if not exists powered_by text not null default 'operan' check (powered_by in ('operan','nautium'));
update public.tenants set powered_by = 'nautium' where slug = 'loscabosboating';
