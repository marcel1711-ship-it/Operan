'use client';

// "Online payments (Stripe)" card shown in Booking settings inside Nautium.
// Stripe does not allow its pages inside an iframe, so "Connect" opens Stripe in a
// separate window; when it finishes, /stripe-connected tells this card to refresh.

import { useCallback, useEffect, useRef, useState } from 'react';
import { appConfirm } from '@/components/ui/app-dialog';
import { CreditCard, Loader2, CheckCircle2, AlertTriangle, ExternalLink } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Button } from '@/components/ui/button';
import { D } from '@/lib/dashboard-i18n';

type Status = 'loading' | 'not_connected' | 'incomplete' | 'ready';

async function callOnboarding(body: Record<string, unknown>) {
  const token = (await supabase.auth.getSession()).data.session?.access_token;
  const res = await fetch('/api/stripe-onboarding', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, data };
}

export function StripePaymentsCard({ tenantId }: { tenantId: string }) {
  const [status, setStatus] = useState<Status>('loading');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const popupRef = useRef<Window | null>(null);

  const load = useCallback(async (refreshFromStripe = false) => {
    if (refreshFromStripe) await callOnboarding({ tenant_id: tenantId, action: 'refresh' });
    const { data } = await supabase
      .from('tenant_integrations')
      .select('connection_status, enabled, capabilities')
      .eq('tenant_id', tenantId)
      .eq('category', 'payments')
      .eq('provider', 'stripe')
      .maybeSingle();
    if (!data || data.connection_status === 'disconnected' || data.connection_status === 'not_connected') {
      setStatus('not_connected');
      return;
    }
    const caps = (data.capabilities || {}) as { charges_enabled?: boolean };
    setStatus(data.enabled && caps.charges_enabled === true ? 'ready' : 'incomplete');
  }, [tenantId]);

  useEffect(() => { load(); }, [load]);

  // Stripe's pages can cut the link to this window, so also re-check when the person comes back.
  useEffect(() => {
    const onFocus = () => { load(); };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => { window.removeEventListener('focus', onFocus); document.removeEventListener('visibilitychange', onFocus); };
  }, [load]);

  // The Stripe window reports back when it is done.
  useEffect(() => {
    function onMessage(e: MessageEvent) {
      if (e.origin !== window.location.origin) return;
      const d = e.data as { type?: string; status?: string; reason?: string } | null;
      if (d?.type !== 'operan-stripe-connected') return;
      setBusy(false);
      if (d.status === 'error') setMessage(`${D('Stripe could not be connected.')}${d.reason ? ` (${d.reason})` : ''}`);
      else setMessage(null);
      load(true);
    }
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [load]);

  async function connect() {
    setMessage(null);
    setBusy(true);
    // Open the window right away (inside the click) so the browser does not block it.
    const win = window.open('', 'operan-stripe', 'width=520,height=760');
    popupRef.current = win;
    const { ok, data } = await callOnboarding({ tenant_id: tenantId, action: 'connect', return_to: 'popup' });
    if (!ok || !data.auth_url) {
      win?.close();
      setBusy(false);
      setMessage(D('Stripe could not be connected.') + (data.error ? ` (${data.error})` : ''));
      return;
    }
    if (win) {
      win.location.href = data.auth_url;
      // If the person closes the window without finishing, stop waiting.
      // Stop the spinner after a while in case the window's link to us is lost.
      setTimeout(() => setBusy(false), 60000);
    } else {
      setBusy(false);
      setMessage(D('Your browser blocked the Stripe window. Allow pop-ups for this page and try again.'));
    }
  }

  async function disconnect() {
    if (!(await appConfirm(D('Disconnect Stripe? Online payments will stop until you connect again.'), { confirmLabel: D('Disconnect'), danger: true }))) return;
    setBusy(true);
    await callOnboarding({ tenant_id: tenantId, action: 'disconnect' });
    setBusy(false);
    load();
  }

  return (
    <section className="rounded-2xl border border-border bg-[var(--card-bg)] p-6 shadow-sm">
      <div className="mb-4 flex items-center gap-2">
        <CreditCard className="h-5 w-5 text-[var(--brand-primary)]" />
        <h2 className="text-sm font-bold uppercase tracking-wider text-foreground">{D('Online payments (Stripe)')}</h2>
      </div>

      {status === 'loading' && <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />}

      {status === 'ready' && (
        <div className="flex items-start gap-2 text-sm text-foreground">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-green-600" />
          <span>{D('Connected and ready to accept payments. Customer payments go straight to your Stripe account.')}</span>
        </div>
      )}

      {status === 'incomplete' && (
        <div className="flex items-start gap-2 text-sm text-foreground">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
          <span>{D('Connected, but Stripe still needs some details before you can accept payments. Finish them in your Stripe account, then press Check again.')}</span>
        </div>
      )}

      {status === 'not_connected' && (
        <p className="text-sm text-muted-foreground">
          {D('Connect your Stripe account so customers can pay when they book. Stripe opens in a new window.')}
        </p>
      )}

      {message && <p className="mt-3 text-sm text-red-600">{message}</p>}

      <div className="mt-4 flex flex-wrap gap-2">
        {status === 'not_connected' && (
          <Button onClick={connect} disabled={busy} className="bg-[var(--brand-primary)] text-primary-foreground">
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ExternalLink className="mr-2 h-4 w-4" />}
            {busy ? D('Waiting for Stripe…') : D('Connect Stripe')}
          </Button>
        )}
        {status === 'incomplete' && (
          <>
            <Button variant="outline" onClick={() => window.open('https://dashboard.stripe.com', '_blank', 'noopener')}>
              <ExternalLink className="mr-2 h-4 w-4" /> {D('Open Stripe')}
            </Button>
            <Button variant="outline" onClick={() => load(true)}>{D('Check again')}</Button>
          </>
        )}
        {(status === 'ready' || status === 'incomplete') && (
          <Button variant="ghost" onClick={disconnect} disabled={busy} className="text-muted-foreground">
            {D('Disconnect')}
          </Button>
        )}
      </div>
    </section>
  );
}
