-- Also send the payer's email/phone so Nautium can list them as the charterer guest.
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
      new.total_amount, new.amount_paid, new.listing_id, new.payment_status)
     is not distinct from
     (old.booking_status, old.start_at, old.end_at, old.guest_count, old.client_name,
      old.total_amount, old.amount_paid, old.listing_id, old.payment_status)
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
      'client_email', new.client_email,
      'client_phone', new.client_phone,
      'start_at', to_char(new.start_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
      'end_at', to_char(new.end_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
      'timezone', v_tz,
      'guest_count', new.guest_count,
      'total_amount', new.total_amount,
      'amount_paid', new.amount_paid,
      'currency', new.currency,
      'booking_status', new.booking_status,
      'payment_status', new.payment_status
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

