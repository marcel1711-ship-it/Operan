-- Public booking page checks payments through this function instead of reading tenant_integrations.
create or replace function public.tenant_can_accept_payments(p_tenant_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(bool_or(connection_status = 'connected' and enabled = true and (capabilities->>'charges_enabled')::boolean is true), false)
  from tenant_integrations
  where tenant_id = p_tenant_id and category = 'payments' and is_default = true;
$$;
grant execute on function public.tenant_can_accept_payments(uuid) to anon, authenticated;

-- tenant_integrations holds provider tokens: no public access.
drop policy if exists "Users can read own tenant integrations" on public.tenant_integrations;
drop policy if exists "Users can update own tenant integrations" on public.tenant_integrations;
drop policy if exists "Users can insert own tenant integrations" on public.tenant_integrations;
create policy "Super admins can read all integrations" on public.tenant_integrations for select to authenticated using (public.is_super_admin());
