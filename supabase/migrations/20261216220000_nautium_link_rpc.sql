-- Lets Nautium (master admin) link a Nautium vessel to an Operan listing.
-- Authenticated by a platform key (only its SHA-256 hash is stored here) and
-- only allows sending to Nautium's own Supabase projects.
create table if not exists public.platform_integration_keys (
  name text primary key,
  key_hash text not null,
  created_at timestamptz not null default now()
);
alter table public.platform_integration_keys enable row level security;
revoke all on public.platform_integration_keys from anon, authenticated;

create or replace function public.nautium_register_link(
  p_key text,
  p_tenant_slug text,
  p_listing_slug text,
  p_endpoint_url text,
  p_signing_secret text,
  p_active boolean default true
) returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_hash text;
  v_listing record;
begin
  select key_hash into v_hash from platform_integration_keys where name = 'nautium';
  if v_hash is null or v_hash <> encode(digest(coalesce(p_key, ''), 'sha256'), 'hex') then
    raise exception 'unauthorized';
  end if;

  if p_endpoint_url not like 'https://zgrgzgdgbuijslbmwjkj.supabase.co/functions/v1/%'
     and p_endpoint_url not like 'https://fsxjbgopxxbtidlkkafc.supabase.co/functions/v1/%' then
    raise exception 'endpoint not allowed';
  end if;

  select l.id, l.name, l.slug, t.id as tenant_id, t.name as tenant_name, t.slug as tenant_slug
    into v_listing
    from listings l join tenants t on t.id = l.tenant_id
   where t.slug = p_tenant_slug and l.slug = p_listing_slug;
  if not found then
    raise exception 'listing not found';
  end if;

  if p_active then
    if coalesce(length(p_signing_secret), 0) < 32 then raise exception 'weak secret'; end if;
    insert into nautium_sync_links (listing_id, tenant_id, endpoint_url, signing_secret, is_active)
    values (v_listing.id, v_listing.tenant_id, p_endpoint_url, p_signing_secret, true)
    on conflict (listing_id) do update
      set endpoint_url = excluded.endpoint_url,
          signing_secret = excluded.signing_secret,
          is_active = true;
  else
    update nautium_sync_links set is_active = false where listing_id = v_listing.id;
  end if;

  return jsonb_build_object(
    'listing_id', v_listing.id,
    'listing_name', v_listing.name,
    'tenant_id', v_listing.tenant_id,
    'tenant_name', v_listing.tenant_name,
    'booking_url', 'https://operan.io/r/' || v_listing.tenant_slug || '/' || v_listing.slug,
    'active', p_active
  );
end;
$$;

revoke all on function public.nautium_register_link(text, text, text, text, text, boolean) from public;
grant execute on function public.nautium_register_link(text, text, text, text, text, boolean) to anon;
