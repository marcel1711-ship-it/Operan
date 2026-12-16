'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loader2, Users, UserPlus, Trash2, KeyRound, Copy, Check } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

type TenantUser = {
  user_id: string;
  email: string;
  role: string;
  last_sign_in_at: string | null;
};

function generateTempPassword() {
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#';
  const bytes = new Uint32Array(12);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, b => chars[b % chars.length]).join('');
}

async function callApi(body: Record<string, unknown>) {
  const { data: { session } } = await supabase.auth.getSession();
  const resp = await fetch('/api/admin/tenant-users', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session?.access_token ?? ''}`,
    },
    body: JSON.stringify(body),
  });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(json.error || 'Request failed');
  return json;
}

export function TenantUsersPanel({ tenantId }: { tenantId: string }) {
  const [users, setUsers] = useState<TenantUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<{ email: string; password: string | null } | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const json = await callApi({ action: 'list', tenant_id: tenantId });
      setUsers(json.users || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load users');
    }
    setLoading(false);
  }, [tenantId]);

  useEffect(() => { load(); }, [load]);

  async function addUser() {
    setError(null);
    setCreated(null);
    if (!email.trim()) { setError('Enter an email.'); return; }
    setBusy(true);
    try {
      const json = await callApi({ action: 'add', tenant_id: tenantId, email: email.trim(), password });
      setCreated({ email: json.email, password: json.created ? password : null });
      setEmail('');
      setPassword('');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not add user');
    }
    setBusy(false);
  }

  async function removeUser(u: TenantUser) {
    if (!window.confirm(`Remove ${u.email}'s access to this business? The account itself is kept.`)) return;
    setBusy(true);
    setError(null);
    try {
      await callApi({ action: 'remove', tenant_id: tenantId, user_id: u.user_id });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not remove user');
    }
    setBusy(false);
  }

  return (
    <div className="rounded-[18px] border border-[var(--border-default)] bg-[var(--card-bg)] p-5 shadow-sm">
      <h2 className="mb-4 flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
        <Users className="h-4 w-4 text-[var(--brand-primary)]" />
        Users with access
      </h2>

      {loading ? (
        <Loader2 className="h-5 w-5 animate-spin text-[var(--brand-primary)]" />
      ) : users.length === 0 ? (
        <p className="text-xs text-[var(--text-muted)]">No users yet. Add one below.</p>
      ) : (
        <ul className="divide-y divide-[var(--border-default)]">
          {users.map(u => (
            <li key={u.user_id} className="flex items-center justify-between gap-3 py-2">
              <div>
                <p className="text-sm text-[var(--text-primary)]">{u.email}</p>
                <p className="text-[11px] text-[var(--text-muted)]">
                  {u.role} · {u.last_sign_in_at ? `last sign-in ${new Date(u.last_sign_in_at).toLocaleDateString()}` : 'never signed in'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => removeUser(u)}
                disabled={busy}
                aria-label={`Remove ${u.email}`}
                className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--panel-bg)] hover:text-[#FB7185]"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label className="text-xs text-[var(--text-secondary)]">Email</Label>
          <Input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="user@business.com"
            className="border-[var(--border-default)] bg-[var(--card-bg)] text-[var(--text-primary)]"
          />
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs text-[var(--text-secondary)]">Temporary password</Label>
          <div className="flex gap-2">
            <Input
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Min. 8 characters"
              className="border-[var(--border-default)] bg-[var(--card-bg)] text-[var(--text-primary)]"
            />
            <Button type="button" variant="outline" onClick={() => setPassword(generateTempPassword())} aria-label="Generate password">
              <KeyRound className="h-4 w-4" />
            </Button>
          </div>
          <p className="text-[11px] text-[var(--text-muted)]">Not needed if the email already has an account.</p>
        </div>
      </div>

      {error && <p className="mt-3 text-xs text-[#FB7185]">{error}</p>}

      {created && (
        <div className="mt-3 rounded-lg bg-[var(--panel-bg)] p-3 text-xs text-[var(--text-secondary)]">
          <p className="font-medium text-[var(--text-primary)]">Access granted to {created.email}</p>
          {created.password ? (
            <div className="mt-1 flex items-center gap-2">
              <span>Temporary password: <code>{created.password}</code></span>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(`${created.email} / ${created.password}`);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }}
                aria-label="Copy credentials"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              </button>
            </div>
          ) : (
            <p className="mt-1">This email already had an account; they sign in with their existing password.</p>
          )}
        </div>
      )}

      <Button
        type="button"
        onClick={addUser}
        disabled={busy}
        className="mt-4 bg-[var(--brand-primary)] text-white hover:bg-[var(--brand-hover)]"
      >
        {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <UserPlus className="mr-2 h-4 w-4" />}
        Add user
      </Button>
    </div>
  );
}
