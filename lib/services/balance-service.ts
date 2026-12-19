// The rest of a booking after the deposit: a pay link for the guest (a fresh Stripe Checkout each time it is
// opened, so the link never expires), plus the automatic email N days before the trip.
import { createHmac, timingSafeEqual } from 'crypto';
import { supabaseAdmin } from '@/lib/supabase-server';
import { getAdapter } from '@/lib/integrations';
import type { PaymentAdapter } from '@/lib/integrations/types';
import { getAppBaseUrl } from '@/lib/integrations/stripe-server';

export const balanceOf = (r: { total_amount?: unknown; amount_paid?: unknown }) =>
  Math.max(0, Math.round((Number(r.total_amount || 0) - Number(r.amount_paid || 0)) * 100) / 100);

function linkSecret(): string {
  const s = process.env.BALANCE_LINK_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!s) throw new Error('No secret for balance links');
  return s;
}

export function balanceToken(reservationId: string): string {
  return createHmac('sha256', linkSecret()).update(`balance:${reservationId}`).digest('hex').slice(0, 32);
}

export function checkBalanceToken(reservationId: string, token: string): boolean {
  const expected = Buffer.from(balanceToken(reservationId));
  const got = Buffer.from(String(token || ''));
  return got.length === expected.length && timingSafeEqual(got, expected);
}

/** Where the guest's links point: book.nautium.app for Nautium businesses, operan.io otherwise. */
export function bookingBaseUrl(tenant: { powered_by?: string | null }): string {
  return tenant.powered_by === 'nautium' ? 'https://book.nautium.app' : getAppBaseUrl();
}

export function balancePayUrl(base: string, reference: string, reservationId: string): string {
  return `${base}/api/public/pay-balance?ref=${encodeURIComponent(reference)}&k=${balanceToken(reservationId)}`;
}

/** Is online payment ready for this business (Stripe connected and charging)? */
export async function paymentIntegration(tenantId: string) {
  const { data } = await supabaseAdmin.from('tenant_integrations').select('*')
    .eq('tenant_id', tenantId).eq('category', 'payments').eq('is_default', true).maybeSingle();
  const caps = (data?.capabilities || {}) as Record<string, unknown>;
  return data && data.connection_status === 'connected' && caps.charges_enabled === true && data.enabled === true ? data : null;
}

/** A Stripe Checkout for what is still owed on a confirmed booking. */
export async function createBalanceCheckout(reservationId: string, base: string): Promise<{ url?: string; error?: string }> {
  const { data: r } = await supabaseAdmin.from('reservations').select('*').eq('id', reservationId).maybeSingle();
  if (!r) return { error: 'Booking not found' };
  if (!['confirmed', 'completed'].includes(r.booking_status)) return { error: 'This booking is not confirmed' };
  const amount = balanceOf(r);
  if (amount <= 0) return { error: 'Nothing left to pay' };
  const integration = await paymentIntegration(r.tenant_id);
  if (!integration) return { error: 'Online payments are not set up' };
  const adapter = getAdapter('payments', integration.provider) as PaymentAdapter | null;
  if (!adapter || typeof adapter.createCheckout !== 'function') return { error: 'Payment provider not supported' };

  const currency = r.currency || 'USD';
  const { data: payment, error } = await supabaseAdmin.from('payments').insert({
    tenant_id: r.tenant_id, reservation_id: r.id, integration_id: integration.id,
    provider: integration.provider, environment: integration.environment,
    payment_type: 'balance', amount, currency, platform_fee_amount: 0, status: 'pending',
    idempotency_key: `balance_${r.id}_${Date.now()}`,
    metadata: { booking_reference: r.booking_reference, payment_type: 'balance' },
  }).select('id').single();
  if (error || !payment) return { error: error?.message || 'Could not start the payment' };

  const ref = encodeURIComponent(r.booking_reference || '');
  const credentials = integration.credentials as Record<string, string> | null;
  const result = await adapter.createCheckout({
    tenant_id: r.tenant_id, listing_id: r.listing_id, reservation_id: r.id,
    amount, currency,
    description: `Balance — ${r.booking_reference}`,
    customer_email: r.client_email || null,
    customer_name: r.client_name || 'Customer',
    success_url: `${base}/booking/${ref}/payment/success`,
    cancel_url: `${base}/booking/${ref}/payment/cancelled`,
    tenant_secret_key: credentials?.secret_key || undefined,
    metadata: {
      booking_reference: r.booking_reference || '', payment_type: 'balance',
      internal_payment_id: payment.id, stripe_account_id: integration.external_account_id || undefined,
    },
  });
  if (result.status === 'failed' || !result.checkout_url) {
    await supabaseAdmin.from('payments').update({ status: 'failed', failure_reason: result.error || 'checkout failed', failed_at: new Date().toISOString() }).eq('id', payment.id);
    return { error: result.error || 'Could not start the payment' };
  }
  await supabaseAdmin.from('payments').update({ provider_checkout_session_id: result.checkout_session_id, updated_at: new Date().toISOString() }).eq('id', payment.id);
  return { url: result.checkout_url };
}
