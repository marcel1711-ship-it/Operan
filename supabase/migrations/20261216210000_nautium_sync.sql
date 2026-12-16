-- Operan → Nautium booking sync (optional, per listing).
-- Only listings with a row in nautium_sync_links send anything; all other
-- tenants (e.g. BBR) are untouched. Failures never block a reservation write.
create extension if not exists pg_net with schema extensions;

create table if not exists public.nautium_sync_links (
  listing_id uuid primary key references public.listings(id) on delete cascade,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  endpoint_url text not null,
  signing_secret text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.nautium_sync_links enable row level security;
revoke all on public.nautium_sync_links from anon, authenticated;

create or replace function public.sync_reservation_to_nautium()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_link record;
  v_tz text;
  v_body text;
  v_ts text;
  v_sig text;
begin
  if new.listing_id is null then return new; end if;

  select * into v_link from nautium_sync_links
   where listing_id = new.listing_id and is_active;
  if not found then return new; end if;

  if tg_op = 'UPDATE' and
     (new.booking_status, new.start_at, new.end_at, new.guest_count, new.client_name,
      new.total_amount, new.amount_paid, new.listing_id)
     is not distinct from
     (old.booking_status, old.start_at, old.end_at, old.guest_count, old.client_name,
      old.total_amount, old.amount_paid, old.listing_id)
  then
    return new;
  end if;

  select coalesce(new.timezone, l.timezone, 'UTC') into v_tz from listings l where l.id = new.listing_id;

  v_body := jsonb_build_object(
    'event', 'reservation.' || lower(coalesce(new.booking_status, 'updated')),
    'reservation', jsonb_build_object(
      'id', new.id,
      'tenant_id', new.tenant_id,
      'listing_id', new.listing_id,
      'booking_reference', new.booking_reference,
      'client_name', new.client_name,
      'start_at', to_char(new.start_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
      'end_at', to_char(new.end_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
      'timezone', v_tz,
      'guest_count', new.guest_count,
      'total_amount', new.total_amount,
      'amount_paid', new.amount_paid,
      'currency', new.currency,
      'booking_status', new.booking_status
    )
  )::text;

  v_ts := extract(epoch from now())::bigint::text;
  v_sig := encode(hmac(v_ts || '.' || v_body, v_link.signing_secret, 'sha256'), 'hex');

  perform net.http_post(
    url := v_link.endpoint_url,
    body := v_body::jsonb,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'X-OPERAN-Signature', 't=' || v_ts || ',v1=' || v_sig
    )
  );
  return new;
exception when others then
  raise warning 'nautium sync failed for reservation %: %', new.id, sqlerrm;
  return new;
end;
$$;

drop trigger if exists trg_sync_reservation_to_nautium on public.reservations;
create trigger trg_sync_reservation_to_nautium
  after insert or update on public.reservations
  for each row execute function public.sync_reservation_to_nautium();
