// Send the cancellation email to the guest after the business cancels a booking.
import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { supabaseAdmin } from '@/lib/supabase-server';
import { sendBookingCancelledEmail } from '@/lib/services/booking-email-service';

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
    const { data: r } = await supabaseAdmin.from('reservations').select('tenant_id, cancellation_reason').eq('id', reservationId).maybeSingle();
    if (!r) return NextResponse.json({ error: 'not found' }, { status: 404 });
    const { data: m } = await supabaseAdmin.from('tenant_users').select('tenant_id').eq('user_id', user.id).eq('tenant_id', r.tenant_id).maybeSingle();
    const { data: sa } = m ? { data: true } : await userClient.rpc('is_super_admin');
    if (!m && !sa) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
    const out = await sendBookingCancelledEmail(reservationId, r.cancellation_reason);
    return NextResponse.json(out);
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
