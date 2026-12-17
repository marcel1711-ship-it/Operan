// Mark a reseller's commission for a month as paid. Records the payout and, when the
// business is connected to Nautium, sends the expense to each boat's finances there.
import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { createHmac } from 'crypto';
import { supabaseAdmin } from '@/lib/supabase-server';

export const dynamic = 'force-dynamic';

async function member(req: NextRequest, tenantId: string) {
  const auth = req.headers.get('authorization') || '';
  if (!auth.startsWith('Bearer ') || !tenantId) return null;
  const userClient = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { global: { headers: { Authorization: auth } } });
  const { data: { user } } = await userClient.auth.getUser();
  if (!user) return null;
  const { data } = await supabaseAdmin.from('tenant_users').select('tenant_id').eq('user_id', user.id).eq('tenant_id', tenantId).maybeSingle();
  return data ? user.id : null;
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const tenantId = String(body.tenant_id || '');
    const resellerId = String(body.reseller_id || '');
    const month = String(body.month || ''); // YYYY-MM
    if (!/^\d{4}-\d{2}$/.test(month)) return NextResponse.json({ error: 'invalid month' }, { status: 400 });
    const userId = await member(req, tenantId);
    if (!userId) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

    const { data: reseller } = await supabaseAdmin.from('resellers').select('id, name, commission_percentage')
      .eq('id', resellerId).eq('tenant_id', tenantId).maybeSingle();
    if (!reseller) return NextResponse.json({ error: 'reseller not found' }, { status: 404 });

    const start = new Date(`${month}-01T00:00:00Z`);
    const end = new Date(start); end.setUTCMonth(end.getUTCMonth() + 1);
    const { data: rows } = await supabaseAdmin.from('reservations')
      .select('listing_id, total_amount, currency')
      .eq('tenant_id', tenantId).eq('reseller_id', resellerId).in('booking_status', ['confirmed', 'completed'])
      .gte('created_at', start.toISOString()).lt('created_at', end.toISOString());
    const pct = Number(reseller.commission_percentage) || 0;
    const perListing = new Map<string, number>();
    let currency = 'USD';
    for (const r of rows || []) {
      currency = r.currency || currency;
      const c = (Number(r.total_amount) || 0) * pct / 100;
      perListing.set(r.listing_id, (perListing.get(r.listing_id) || 0) + c);
    }
    const amount = Math.round(Array.from(perListing.values()).reduce((a, b) => a + b, 0) * 100) / 100;
    if (amount <= 0) return NextResponse.json({ error: 'nothing to pay' }, { status: 400 });

    const { data: payout, error } = await supabaseAdmin.from('reseller_payouts').insert({
      tenant_id: tenantId, reseller_id: resellerId, period_month: `${month}-01`, amount, currency, created_by: userId,
    }).select('id').single();
    if (error) return NextResponse.json({ error: error.code === '23505' ? 'already paid' : error.message }, { status: 409 });

    // Expense per boat in Nautium (best effort; the payout is recorded either way).
    const monthLabel = new Intl.DateTimeFormat('es-MX', { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(start);
    let sent = 0;
    for (const [listingId, value] of Array.from(perListing.entries())) {
      const { data: link } = await supabaseAdmin.from('nautium_sync_links').select('endpoint_url, signing_secret')
        .eq('listing_id', listingId).eq('is_active', true).maybeSingle();
      if (!link?.endpoint_url || !link.signing_secret) continue;
      const url = String(link.endpoint_url).replace(/\/operan-webhook\/?$/, '/operan-expense');
      if (url === link.endpoint_url) continue;
      const payload = JSON.stringify({
        listing_id: listingId, payout_id: payout.id, amount: Math.round(value * 100) / 100, currency,
        description: `Comisión revendedor ${reseller.name} · ${monthLabel}`,
      });
      const t = Math.floor(Date.now() / 1000);
      const v1 = createHmac('sha256', link.signing_secret).update(`${t}.${payload}`).digest('hex');
      const resp = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-OPERAN-Signature': `t=${t},v1=${v1}` }, body: payload }).catch(() => null);
      if (resp?.ok) sent++;
    }
    return NextResponse.json({ ok: true, amount, currency, expenses_sent: sent });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'error' }, { status: 500 });
  }
}
