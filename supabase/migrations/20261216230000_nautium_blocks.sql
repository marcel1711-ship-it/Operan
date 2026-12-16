-- Nautium → Operan: trips/maintenance in Nautium block those hours online.
alter table public.listing_blocks add column if not exists external_source text;
alter table public.listing_blocks add column if not exists external_id text;
create unique index if not exists listing_blocks_external_key
  on public.listing_blocks (external_source, external_id) where external_id is not null;

create or replace function public.nautium_sync_block(
  p_key text,
  p_listing_id uuid,
  p_external_id text,
  p_start_date date,
  p_start_time time,
  p_end_date date,
  p_end_time time,
  p_reason text,
  p_delete boolean default false
) returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_hash text;
  v_tz text;
  v_start timestamptz;
  v_end timestamptz;
begin
  select key_hash into v_hash from platform_integration_keys where name = 'nautium';
  if v_hash is null or v_hash <> encode(digest(coalesce(p_key, ''), 'sha256'), 'hex') then
    raise exception 'unauthorized';
  end if;

  -- Only listings that are linked to Nautium can be blocked from Nautium.
  if not exists (select 1 from nautium_sync_links where listing_id = p_listing_id and is_active) then
    raise exception 'listing not linked';
  end if;

  if p_delete then
    delete from listing_blocks where external_source = 'nautium' and external_id = p_external_id;
    return jsonb_build_object('deleted', true);
  end if;

  select coalesce(timezone, 'UTC') into v_tz from listings where id = p_listing_id;
  v_start := (p_start_date + coalesce(p_start_time, time '00:00')) at time zone v_tz;
  v_end := case
    when p_end_time is not null then (coalesce(p_end_date, p_start_date) + p_end_time) at time zone v_tz
    else (coalesce(p_end_date, p_start_date) + 1) at time zone v_tz  -- all day: until midnight
  end;
  if v_end <= v_start then v_end := v_start + interval '1 hour'; end if;

  insert into listing_blocks (listing_id, start_at, end_at, block_type, reason, notes, external_source, external_id)
  values (p_listing_id, v_start, v_end, 'external', left(coalesce(p_reason, 'Nautium'), 200), 'Synced from Nautium', 'nautium', p_external_id)
  on conflict (external_source, external_id) where external_id is not null
  do update set listing_id = excluded.listing_id, start_at = excluded.start_at, end_at = excluded.end_at, reason = excluded.reason;

  return jsonb_build_object('start_at', v_start, 'end_at', v_end);
end;
$$;

revoke all on function public.nautium_sync_block(text, uuid, text, date, time, date, time, text, boolean) from public;
grant execute on function public.nautium_sync_block(text, uuid, text, date, time, date, time, text, boolean) to anon;
