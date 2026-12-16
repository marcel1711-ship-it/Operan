// Server-side Super Admin authorization helper.
// Verifies the requesting user is authenticated and has the 'super_admin' role.

import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

export type SuperAdminContext = {
  userId: string;
  email: string;
};

export async function requireSuperAdmin(req: NextRequest): Promise<SuperAdminContext | NextResponse> {
  const authHeader = req.headers.get('authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }

  const token = authHeader.replace('Bearer ', '');

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

  // Use anon key to verify the user's JWT (this validates the session)
  const userClient = createClient(supabaseUrl, supabaseAnonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data: userData, error: userError } = await userClient.auth.getUser(token);
  if (userError || !userData.user) {
    return NextResponse.json({ error: 'Invalid or expired session' }, { status: 401 });
  }

  // Super admin = app_metadata.role 'super_admin'. app_metadata can only be
  // written server-side (users can edit their own user_metadata), and it is
  // the same rule as the frontend and the DB function is_super_admin().
  // Legacy fallback: a tenant_users row with role 'super_admin'.
  const metaRole = (userData.user.app_metadata as Record<string, unknown> | null)?.role;
  if (metaRole !== 'super_admin') {
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;
    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data: legacy } = await adminClient
      .from('tenant_users')
      .select('role')
      .eq('user_id', userData.user.id)
      .eq('role', 'super_admin')
      .limit(1);

    if (!legacy || legacy.length === 0) {
      return NextResponse.json({ error: 'Super Admin access required' }, { status: 403 });
    }
  }

  return {
    userId: userData.user.id,
    email: userData.user.email || '',
  };
}
