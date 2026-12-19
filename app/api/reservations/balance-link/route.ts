// The business asks for a "pay the rest" link for a booking: returns the link (to copy or share on WhatsApp)
// and, when asked, emails it to the guest.
import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { supabaseAdmin } from '@/lib/supabase-server';
import { sendBalanceLinkEmail } from '@/lib/services/booking-email-service';
import { balanceOf, balancePayUrl, bookingBaseUrl, paymentIntegration } from '@/lib/services/balance-service';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const reservationId = String(body.reservation_id || '');
    const auth = req.headers.get('authorization') || '';
    if (!reservationId || !auth.startsWith('Bearer ')) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
    const userClient = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      { global: { headers: { Authorization: auth } } });
    const { data: { user } } = await userClient.auth.getUser();
    if (!user) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
    const { data: r } = await supabaseAdmin.from('reservations')
      .select('id, tenant_id, booking_reference, booking_status, total_amount, amount_paid, client_email').eq('id', reservationId).maybeSingle();
    if (!r) return NextResponse.json({ error: 'not found' }, { status: 404 });
    const { data: m } = await supabaseAdmin.from('tenant_users').select('tenant_id').eq('user_id', user.id).eq('tenant_id', r.tenant_id).maybeSingle();
    if (!m) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

    if (!['confirmed', 'completed'].includes(r.booking_status)) return NextResponse.json({ error: 'This booking is not confirmed' }, { status: 400 });
    if (balanceOf(r) <= 0) return NextResponse.json({ error: 'Nothing left to pay' }, { status: 400 });
    if (!r.booking_reference) return NextResponse.json({ error: 'Booking has no reference' }, { status: 400 });
    if (!(await paymentIntegration(r.tenant_id))) return NextResponse.json({ error: 'Online payments are not set up (connect Stripe first)' }, { status: 400 });

    const { data: tenant } = await supabaseAdmin.from('tenants').select('powered_by').eq('id', r.tenant_id).maybeSingle();
    const url = balancePayUrl(bookingBaseUrl(tenant || {}), r.booking_reference, r.id);
    let emailed = false;
    if (body.send_email && r.client_email) {
      emailed = (await sendBalanceLinkEmail(r.id, url)).ok;
      if (emailed) await supabaseAdmin.from('reservations').update({ balance_link_sent_at: new Date().toISOString() }).eq('id', r.id);
    }
    return NextResponse.json({ url, emailed, balance: balanceOf(r) });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
