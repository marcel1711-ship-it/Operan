-- Platform commission paid by the customer (like FareHarbor's booking fee):
-- shown as its own line, added to what the customer pays now, and sent to the
-- platform by Stripe. The operator's price and totals are unchanged.
-- Only for tenants with commission_percentage and online payment.
alter table public.reservations add column if not exists booking_fee_amount numeric not null default 0;

CREATE OR REPLACE FUNCTION public.calculate_booking_price(p_listing_id uuid, p_pricing_option_id uuid, p_guest_count integer DEFAULT 1)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_option record;
  v_listing record;
  v_base_amount numeric;
  v_guest_adjustment numeric := 0;
  v_subtotal numeric;
  v_service_fee numeric := 0;
  v_tax_amount numeric := 0;
  v_total numeric;
  v_deposit_amount numeric := 0;
  v_amount_due_now numeric;
  v_balance_due numeric;
  v_guests int;
  v_commission numeric;
  v_booking_fee numeric := 0;
BEGIN
  SELECT * INTO v_option FROM listing_pricing_options
  WHERE id = p_pricing_option_id AND listing_id = p_listing_id AND is_active = true;
  IF v_option IS NULL THEN RETURN jsonb_build_object('error', 'Pricing option not found'); END IF;

  SELECT payment_mode, deposit_type, deposit_percentage, deposit_fixed_amount,
         tax_percentage, service_fee_type, service_fee_percentage, service_fee_fixed_amount, currency, tenant_id
  INTO v_listing FROM listings WHERE id = p_listing_id AND is_active = true;
  IF v_listing IS NULL THEN RETURN jsonb_build_object('error', 'Listing not found'); END IF;

  v_guests := greatest(p_guest_count, coalesce(v_option.minimum_guests, 1));
  v_base_amount := v_option.base_price;

  IF v_guests > coalesce(v_option.included_guests, 1) AND coalesce(v_option.price_per_additional_guest, 0) > 0 THEN
    v_guest_adjustment := (v_guests - v_option.included_guests) * v_option.price_per_additional_guest;
  END IF;

  v_subtotal := v_base_amount + v_guest_adjustment;

  IF v_listing.service_fee_type = 'percentage' AND coalesce(v_listing.service_fee_percentage, 0) > 0 THEN
    v_service_fee := round(v_subtotal * v_listing.service_fee_percentage / 100, 2);
  ELSIF v_listing.service_fee_type = 'fixed' AND coalesce(v_listing.service_fee_fixed_amount, 0) > 0 THEN
    v_service_fee := v_listing.service_fee_fixed_amount;
  END IF;

  IF coalesce(v_listing.tax_percentage, 0) > 0 THEN
    v_tax_amount := round((v_subtotal + v_service_fee) * v_listing.tax_percentage / 100, 2);
  END IF;

  v_total := v_subtotal + v_service_fee + v_tax_amount;

  IF v_listing.payment_mode = 'deposit' THEN
    IF v_listing.deposit_type = 'fixed' THEN
      v_deposit_amount := least(coalesce(v_listing.deposit_fixed_amount, 0), v_total);
    ELSE
      v_deposit_amount := round(v_total * coalesce(v_listing.deposit_percentage, 50) / 100, 2);
    END IF;
    v_amount_due_now := v_deposit_amount;
    v_balance_due := v_total - v_deposit_amount;
  ELSIF v_listing.payment_mode = 'full_payment' THEN
    v_deposit_amount := v_total; v_amount_due_now := v_total; v_balance_due := 0;
  ELSE
    v_deposit_amount := 0; v_amount_due_now := 0; v_balance_due := v_total;
  END IF;

  -- Booking fee (platform commission) paid by the customer with the online payment
  IF v_listing.payment_mode IN ('deposit', 'full_payment') THEN
    SELECT commission_percentage INTO v_commission FROM tenants WHERE id = v_listing.tenant_id;
    IF coalesce(v_commission, 0) > 0 THEN
      v_booking_fee := round(v_total * v_commission / 100, 2);
      v_amount_due_now := v_amount_due_now + v_booking_fee;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'base_amount', v_base_amount, 'guest_adjustment', v_guest_adjustment,
    'subtotal_amount', v_subtotal, 'service_fee_amount', v_service_fee,
    'tax_amount', v_tax_amount, 'total_amount', v_total,
    'deposit_amount', v_deposit_amount, 'amount_due_now', v_amount_due_now,
    'balance_due', v_balance_due, 'currency', coalesce(v_listing.currency, 'USD'),
    'pricing_option_name', v_option.name, 'duration_minutes', v_option.duration_minutes,
    'payment_mode', coalesce(v_listing.payment_mode, 'deposit'),
    'deposit_type', coalesce(v_listing.deposit_type, 'percentage'),
    'deposit_percentage', coalesce(v_listing.deposit_percentage, 50),
    'booking_fee_amount', v_booking_fee,
    'booking_fee_percentage', coalesce(v_commission, 0),
    'balance_due_timing', 'before_departure'
  );
END;
$function$;

-- Store the booking fee on the hold
DO $$
DECLARE d text;
BEGIN
  d := pg_get_functiondef('public.create_public_booking_hold(uuid,uuid,uuid,text,timestamptz,integer,text,text,text)'::regprocedure);
  d := regexp_replace(d, 'total_amount,\s*deposit_amount,\s*balance_due,', 'total_amount, deposit_amount, balance_due, booking_fee_amount,');
  d := regexp_replace(d, '\(v_price->>''balance_due''\)::numeric,', '(v_price->>''balance_due'')::numeric, coalesce((v_price->>''booking_fee_amount'')::numeric, 0),');
  IF position('booking_fee_amount' in d) = 0 OR (length(d) - length(replace(d, 'booking_fee_amount', ''))) / length('booking_fee_amount') <> 2 THEN
    RAISE EXCEPTION 'hold function patch did not match';
  END IF;
  EXECUTE d;
END $$;
