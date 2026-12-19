-- Collect the rest of a booking after the deposit:
--  1) the operator records a payment taken outside Operan (cash, card at the dock, transfer);
--  2) the guest pays a Stripe link for the balance (sent by the operator, or automatically N days before the trip).
-- Both update amount_paid / balance_due / payment_status, which the Nautium sync already carries over.

alter table public.reservations add column if not exists balance_link_sent_at timestamptz;
-- Days before the trip to email the balance link automatically (0 = never). Default 3.
alter table public.tenants add column if not exists balance_link_days integer not null default 3;

create or replace function public.record_manual_payment(
  p_reservation_id uuid, p_amount numeric, p_method text default 'cash', p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_res record;
  v_amount numeric := round(coalesce(p_amount, 0), 2);
  v_method text := lower(coalesce(nullif(trim(p_method), ''), 'cash'));
  v_balance numeric;
begin
  select * into v_res from reservations where id = p_reservation_id for update;
  if v_res.id is null then return jsonb_build_object('error', 'Reservation not found'); end if;
  if not exists (select 1 from tenant_users where tenant_id = v_res.tenant_id and user_id = auth.uid()) then
    return jsonb_build_object('error', 'Not allowed');
  end if;
  if v_res.booking_status not in ('confirmed', 'completed') then
    return jsonb_build_object('error', 'Only confirmed bookings take payments');
  end if;
  if v_method not in ('cash', 'card', 'transfer', 'other') then v_method := 'other'; end if;
  v_balance := greatest(0, coalesce(v_res.total_amount, 0) - coalesce(v_res.amount_paid, 0));
  if v_amount <= 0 or v_amount > v_balance + 0.009 then
    return jsonb_build_object('error', 'Amount must be more than 0 and at most the balance', 'balance', v_balance);
  end if;

  insert into payments (tenant_id, reservation_id, provider, environment, payment_type, amount, currency,
                        platform_fee_amount, status, paid_at, metadata)
  values (v_res.tenant_id, v_res.id, 'manual', 'live', 'balance', v_amount, coalesce(v_res.currency, 'USD'),
          0, 'succeeded', now(),
          jsonb_build_object('method', v_method, 'note', nullif(trim(coalesce(p_note, '')), ''), 'recorded_by', auth.uid()));

  update reservations set
    amount_paid = coalesce(amount_paid, 0) + v_amount,
    balance_due = greatest(0, v_balance - v_amount),
    payment_status = case when v_balance - v_amount <= 0.009 then 'paid' else coalesce(payment_status, 'deposit_paid') end,
    updated_at = now()
  where id = v_res.id;

  return jsonb_build_object('ok', true, 'balance', greatest(0, v_balance - v_amount));
end $$;

revoke all on function public.record_manual_payment(uuid, numeric, text, text) from public, anon;
grant execute on function public.record_manual_payment(uuid, numeric, text, text) to authenticated;

-- Stripe confirmation: a "balance" payment adds to what was paid on an already confirmed booking.
create or replace function public.confirm_payment_from_webhook(p_provider text, p_environment text, p_provider_event_id text, p_provider_checkout_id text, p_provider_payment_id text default null::text, p_provider_charge_id text default null::text, p_amount numeric default null::numeric, p_currency text default null::text, p_payment_type text default 'deposit'::text, p_metadata jsonb default '{}'::jsonb)
 returns jsonb
 language plpgsql
 security definer
as $function$
declare
  v_payment record;
  v_reservation record;
  v_charged numeric;
  v_net numeric;
begin
  select * into v_payment from payments
  where provider_checkout_session_id = p_provider_checkout_id and provider = p_provider
  order by created_at desc limit 1
  for update;

  if v_payment.id is null then
    return jsonb_build_object('status', 'not_found');
  end if;

  -- Balance after the deposit (booking already confirmed). Recorded only from the checkout event, which names
  -- this exact session; the payment-intent event only knows "the latest payment" and is skipped here.
  if v_payment.payment_type = 'balance' then
    if p_metadata ? 'payment_intent_id' then
      return jsonb_build_object('status', 'balance_waits_for_checkout', 'payment_id', v_payment.id);
    end if;
    if v_payment.status = 'succeeded' then
      return jsonb_build_object('status', 'already_recorded', 'payment_id', v_payment.id);
    end if;
    v_charged := coalesce(p_amount, v_payment.amount);
    update payments set status = 'succeeded',
      provider_payment_id = coalesce(p_provider_payment_id, provider_payment_id),
      paid_at = now(), updated_at = now()
    where id = v_payment.id;
    update reservations set
      amount_paid = coalesce(amount_paid, 0) + v_charged,
      balance_due = greatest(0, coalesce(total_amount, 0) - coalesce(amount_paid, 0) - v_charged),
      payment_status = case when coalesce(total_amount, 0) - coalesce(amount_paid, 0) - v_charged <= 0.009 then 'paid' else payment_status end,
      updated_at = now()
    where id = v_payment.reservation_id;
    return jsonb_build_object('status', 'balance_paid', 'payment_id', v_payment.id);
  end if;

  if v_payment.status <> 'succeeded' then
    update payments set
      status = 'succeeded',
      provider_payment_id = coalesce(p_provider_payment_id, provider_payment_id),
      provider_charge_id = coalesce(p_provider_charge_id, provider_charge_id),
      paid_at = now(), updated_at = now()
    where id = v_payment.id;
  end if;

  select * into v_reservation from reservations where id = v_payment.reservation_id for update;

  if v_reservation.id is null or v_reservation.booking_status = 'confirmed' then
    return jsonb_build_object('status', case when v_payment.status = 'succeeded' then 'already_confirmed' else 'confirmed' end, 'payment_id', v_payment.id);
  end if;

  -- The platform booking fee is charged on top of the first payment; it is not the operator's money.
  v_charged := coalesce(p_amount, v_payment.amount);
  v_net := greatest(0, v_charged - case when coalesce(v_reservation.amount_paid, 0) = 0 then coalesce(v_reservation.booking_fee_amount, 0) else 0 end);

  update reservations set
    booking_status = 'confirmed',
    payment_status = case when p_payment_type = 'full_payment' then 'paid' else 'deposit_paid' end,
    amount_paid = coalesce(amount_paid, 0) + v_net,
    balance_due = greatest(0, coalesce(total_amount, 0) - coalesce(amount_paid, 0) - v_net),
    deposit_amount = case when p_payment_type = 'deposit' then v_net else deposit_amount end,
    confirmed_at = now(), expires_at = null, updated_at = now()
  where id = v_payment.reservation_id;

  perform trigger_automations_for_event(
    v_reservation.tenant_id, 'reservation.confirmed', gen_random_uuid(),
    'reservation', v_reservation.id, v_reservation.id, v_reservation.customer_id,
    jsonb_build_object('payment_id', v_payment.id, 'payment_type', p_payment_type,
      'amount', v_net, 'booking_fee', v_charged - v_net, 'provider_event_id', p_provider_event_id));

  return jsonb_build_object('status', case when v_payment.status = 'succeeded' then 'confirmed_from_retry' else 'confirmed' end, 'payment_id', v_payment.id);
end;
$function$;
