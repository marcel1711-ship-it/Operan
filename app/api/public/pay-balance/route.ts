// The guest's "pay the rest" link. Each visit opens a fresh Stripe Checkout for what is still owed,
// so the link in the email or WhatsApp never expires. Signed per booking (k), nothing else is trusted.
import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-server';
import { balanceOf, checkBalanceToken, createBalanceCheckout, bookingBaseUrl } from '@/lib/services/balance-service';

export const dynamic = 'force-dynamic';

function page(title: string, text: string, status = 200) {
  const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
  return new NextResponse(`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title></head>
<body style="margin:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;background:#f1f5f9">
<div style="max-width:460px;margin:60px auto;background:#fff;border-radius:16px;padding:28px;text-align:center">
<h1 style="font-size:20px;color:#0f172a;margin:0 0 8px">${esc(title)}</h1><p style="color:#475569;font-size:15px;margin:0">${esc(text)}</p></div></body></html>`,
    { status, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}

export async function GET(req: NextRequest) {
  const ref = (req.nextUrl.searchParams.get('ref') || '').slice(0, 40);
  const k = (req.nextUrl.searchParams.get('k') || '').slice(0, 64);
  if (!ref || !k) return page('Link not valid', 'Please ask the business for a new payment link.', 400);
  const { data: r } = await supabaseAdmin.from('reservations')
    .select('id, tenant_id, booking_status, total_amount, amount_paid').eq('booking_reference', ref).maybeSingle();
  if (!r || !checkBalanceToken(r.id, k)) return page('Link not valid', 'Please ask the business for a new payment link.', 404);
  if (balanceOf(r) <= 0) return page('Nothing left to pay', 'This booking is fully paid. Thank you!');
  if (!['confirmed', 'completed'].includes(r.booking_status)) return page('Booking not active', 'Please contact the business about this booking.');
  const { data: tenant } = await supabaseAdmin.from('tenants').select('powered_by').eq('id', r.tenant_id).maybeSingle();
  const out = await createBalanceCheckout(r.id, bookingBaseUrl(tenant || {}));
  if (!out.url) return page('Payment not available right now', 'Please try again later or contact the business.', 503);
  return NextResponse.redirect(out.url, 303);
}
