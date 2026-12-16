import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-server';
import { requireSuperAdmin } from '@/lib/integrations/super-admin-auth';

// Super-admin management of who can access a tenant's dashboard.
// Removing access only unlinks the user from the tenant; the account is kept.
export async function POST(req: NextRequest) {
  const authResult = await requireSuperAdmin(req);
  if (authResult instanceof NextResponse) return authResult;

  try {
    const body = await req.json().catch(() => ({}));
    const { action, tenant_id } = body as { action?: string; tenant_id?: string };
    if (!tenant_id) return NextResponse.json({ error: 'tenant_id is required.' }, { status: 400 });

    const { data: tenant } = await supabaseAdmin.from('tenants').select('id').eq('id', tenant_id).maybeSingle();
    if (!tenant) return NextResponse.json({ error: 'Tenant not found.' }, { status: 404 });

    if (action === 'list') {
      const { data: links, error } = await supabaseAdmin
        .from('tenant_users')
        .select('user_id, role, created_at')
        .eq('tenant_id', tenant_id)
        .order('created_at', { ascending: true });
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });

      const users = await Promise.all((links || []).map(async (l) => {
        const { data } = await supabaseAdmin.auth.admin.getUserById(l.user_id);
        return {
          user_id: l.user_id,
          role: l.role,
          email: data?.user?.email ?? '(unknown)',
          last_sign_in_at: data?.user?.last_sign_in_at ?? null,
        };
      }));
      return NextResponse.json({ users });
    }

    if (action === 'add') {
      const email = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');
      if (!email || !email.includes('@')) {
        return NextResponse.json({ error: 'A valid email is required.' }, { status: 400 });
      }

      // Reuse the account if it already exists
      let userId: string | null = null;
      let created = false;
      for (let page = 1; page <= 20 && !userId; page++) {
        const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 200 });
        if (error) return NextResponse.json({ error: error.message }, { status: 500 });
        const match = data.users.find(u => (u.email || '').toLowerCase() === email);
        if (match) userId = match.id;
        if (data.users.length < 200) break;
      }

      if (!userId) {
        if (password.length < 8) {
          return NextResponse.json({ error: 'Password must be at least 8 characters.' }, { status: 400 });
        }
        const { data, error } = await supabaseAdmin.auth.admin.createUser({
          email,
          password,
          email_confirm: true,
        });
        if (error || !data.user) {
          return NextResponse.json({ error: error?.message || 'Could not create user.' }, { status: 500 });
        }
        userId = data.user.id;
        created = true;
      }

      // One business per user: the dashboard opens a single tenant, so a user
      // linked to two would see the wrong one's data.
      if (!created) {
        const { data: other } = await supabaseAdmin
          .from('tenant_users')
          .select('tenant_id, tenants(name)')
          .eq('user_id', userId)
          .neq('tenant_id', tenant_id)
          .limit(1);
        if (other && other.length > 0) {
          const t = other[0].tenants as { name?: string } | { name?: string }[] | null;
          const name = (Array.isArray(t) ? t[0]?.name : t?.name) || 'another business';
          return NextResponse.json(
            { error: `This email already has access to ${name}. Remove it there first, or use a different email.` },
            { status: 409 },
          );
        }
      }

      const { data: existing } = await supabaseAdmin
        .from('tenant_users')
        .select('id')
        .eq('tenant_id', tenant_id)
        .eq('user_id', userId)
        .maybeSingle();
      if (!existing) {
        const { error } = await supabaseAdmin
          .from('tenant_users')
          .insert({ tenant_id, user_id: userId, role: 'tenant_admin' });
        if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      }

      return NextResponse.json({ success: true, created, already_linked: !!existing, email });
    }

    if (action === 'remove') {
      const userId = String(body.user_id || '');
      if (!userId) return NextResponse.json({ error: 'user_id is required.' }, { status: 400 });
      const { error } = await supabaseAdmin
        .from('tenant_users')
        .delete()
        .eq('tenant_id', tenant_id)
        .eq('user_id', userId);
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      return NextResponse.json({ success: true });
    }

    return NextResponse.json({ error: 'Invalid action' }, { status: 400 });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}
