-- Blocks made in Operan (Availability "Block hours", Boats & prices) go to Nautium
-- as voyages, so the crew calendar and the owner see maintenance / owner use.
-- Blocks that came FROM Nautium (external_source = 'nautium') are never sent back.
create or replace function public.sync_block_to_nautium()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'extensions'
as $$
declare
  v_row public.listing_blocks%rowtype;
  v_link record;
  v_tenant uuid;
  v_tz text;
  v_body text;
  v_ts text;
  v_sig text;
  v_event text;
begin
  v_row := case when tg_op = 'DELETE' then old else new end;
  if coalesce(v_row.external_source, '') = 'nautium' then return null; end if;

  select * into v_link from nautium_sync_links where listing_id = v_row.listing_id and is_active;
  if not found then return null; end if;

  select tenant_id, coalesce(timezone, 'UTC') into v_tenant, v_tz from listings where id = v_row.listing_id;
  v_event := case when tg_op = 'DELETE' then 'block.deleted' else 'block.upsert' end;

  v_body := jsonb_build_object(
    'event', v_event,
    'block', jsonb_build_object(
      'id', v_row.id,
      'tenant_id', v_tenant,
      'listing_id', v_row.listing_id,
      'start_at', to_char(v_row.start_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
      'end_at', to_char(v_row.end_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
      'timezone', v_tz,
      'block_type', v_row.block_type,
      'reason', v_row.reason,
      'notes', v_row.notes
    )
  )::text;

  v_ts := extract(epoch from now())::bigint::text;
  v_sig := encode(hmac(v_ts || '.' || v_body, v_link.signing_secret, 'sha256'), 'hex');

  perform net.http_post(
    url := v_link.endpoint_url,
    body := v_body::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'X-OPERAN-Signature', 't=' || v_ts || ',v1=' || v_sig)
  );
  return null;
exception when others then
  raise warning 'nautium block sync failed for block %: %', v_row.id, sqlerrm;
  return null;
end;
$$;

revoke execute on function public.sync_block_to_nautium() from public, anon, authenticated;

drop trigger if exists trg_sync_block_to_nautium on public.listing_blocks;
create trigger trg_sync_block_to_nautium
  after insert or update or delete on public.listing_blocks
  for each row execute function public.sync_block_to_nautium();
