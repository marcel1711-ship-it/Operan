import { NextRequest, NextResponse } from 'next/server';
import { createHash, timingSafeEqual } from 'crypto';
import { supabaseAdmin } from '@/lib/supabase-server';

// Nautium → Operan single sign-on.
// Nautium's server (never the browser) sends its platform key plus the email of
// the signed-in Nautium user and the Operan tenant linked to that company.
// If that email is a member of that tenant, we return a one-time login token
// that /auth/nautium exchanges for a session. No user is ever created here.
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const key = String(body.key || '');
    const email = String(body.email || '').trim().toLowerCase();
    const tenantId = String(body.tenant_id || '');
    if (!key || !email || !tenantId) return NextResponse.json({ error: 'bad request' }, { status: 400 });

    // One key per Nautium environment (production, staging): any of them is valid.
    const { data: keyRows } = await supabaseAdmin
      .from('platform_integration_keys').select('key_hash').like('name', 'nautium%');
    const given = Buffer.from(createHash('sha256').update(key).digest('hex'));
    const ok = (keyRows || []).some(r => {
      const stored = Buffer.from(r.key_hash || '');
      return stored.length === given.length && timingSafeEqual(stored, given);
    });
    if (!ok) {
      return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
    }

    // Find the Operan user with that email
    let userId: string | null = null;
    for (let page = 1; page <= 20 && !userId; page++) {
      const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 200 });
      if (error) return NextResponse.json({ error: 'lookup failed' }, { status: 500 });
      userId = data.users.find(u => (u.email || '').toLowerCase() === email)?.id ?? null;
      if (data.users.length < 200) break;
    }
    if (!userId) return NextResponse.json({ error: 'no_access' }, { status: 403 });

    const { data: member } = await supabaseAdmin
      .from('tenant_users').select('id').eq('user_id', userId).eq('tenant_id', tenantId).maybeSingle();
    if (!member) return NextResponse.json({ error: 'no_access' }, { status: 403 });

    const { data: link, error: linkErr } = await supabaseAdmin.auth.admin.generateLink({ type: 'magiclink', email });
    if (linkErr || !link?.properties?.hashed_token) {
      return NextResponse.json({ error: 'could not sign in' }, { status: 500 });
    }

    const next = typeof body.next === 'string' && /^\/[a-z/-]*(\?(view=[a-z]+|lang=(en|es))(&(view=[a-z]+|lang=(en|es)))*)?$/.test(body.next) ? body.next : '/reservations';
    const shell = body.shell === 'nautium' ? '&shell=nautium' : '';
    const url = `https://operan.io/auth/nautium?token_hash=${encodeURIComponent(link.properties.hashed_token)}&next=${encodeURIComponent(next)}${shell}`;
    return NextResponse.json({ url });
  } catch {
    return NextResponse.json({ error: 'failed' }, { status: 500 });
  }
}
