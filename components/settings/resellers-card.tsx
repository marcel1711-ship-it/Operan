'use client';

// "Resellers" in Booking settings: street sellers, hotels, concierges. Each gets a QR / link
// for customers (bookings paid from it are credited to the reseller) and a private
// "availability" link to check what's free. Shows sales and commission owed per reseller.

import { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Users, Loader2, Plus, Copy, Check, Download, MessageCircle, CalendarSearch, Power } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { D } from '@/lib/dashboard-i18n';
import { codeFromName } from '@/lib/reseller-ref';
import { authFetch } from '@/lib/auth-fetch';

type Reseller = { id: string; name: string; kind: string; phone: string | null; commission_percentage: number; code: string; is_active: boolean };
type Sales = { count: number; total: number };

const KINDS: { v: string; l: string }[] = [
  { v: 'seller', l: 'Street seller' }, { v: 'hotel', l: 'Hotel' }, { v: 'concierge', l: 'Concierge' }, { v: 'agency', l: 'Agency' }, { v: 'other', l: 'Other' },
];

function monthKey(offset: number) { const d = monthStart(offset); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; }
function monthStart(offset: number) { const d = new Date(); d.setDate(1); d.setHours(0, 0, 0, 0); d.setMonth(d.getMonth() + offset); return d; }

export function ResellersCard({ tenantId, tenantSlug, currency = 'USD' }: { tenantId: string; tenantSlug: string; currency?: string }) {
  const [list, setList] = useState<Reseller[] | null>(null);
  const [sales, setSales] = useState<Record<string, { now: Sales; prev: Sales }>>({});
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ name: '', kind: 'seller', phone: '', commission: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [paid, setPaid] = useState<Record<string, boolean>>({}); // `${resellerId}:${YYYY-MM}`
  const [paying, setPaying] = useState<string | null>(null);
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://www.operan.io';
  const customerLink = (r: Reseller) => `${origin}/r/${tenantSlug}?v=${r.code}`;
  const sellerLink = (r: Reseller) => `${origin}/r/${tenantSlug}/disponibilidad?v=${r.code}`;
  const money = (n: number) => new Intl.NumberFormat(undefined, { style: 'currency', currency, maximumFractionDigits: 0 }).format(n);

  const load = useCallback(async () => {
    const { data } = await supabase.from('resellers').select('id, name, kind, phone, commission_percentage, code, is_active')
      .eq('tenant_id', tenantId).order('is_active', { ascending: false }).order('name');
    const rows = (data as Reseller[]) || [];
    setList(rows);
    if (!rows.length) return;
    const { data: res } = await supabase.from('reservations').select('reseller_id, total_amount, created_at, booking_status')
      .eq('tenant_id', tenantId).not('reseller_id', 'is', null).gte('created_at', monthStart(-1).toISOString())
      .in('booking_status', ['confirmed', 'completed']);
    const now0 = monthStart(0).getTime();
    const agg: Record<string, { now: Sales; prev: Sales }> = {};
    for (const r of (res || []) as { reseller_id: string; total_amount: number | string; created_at: string }[]) {
      const a = agg[r.reseller_id] ||= { now: { count: 0, total: 0 }, prev: { count: 0, total: 0 } };
      const bucket = new Date(r.created_at).getTime() >= now0 ? a.now : a.prev;
      bucket.count++; bucket.total += Number(r.total_amount) || 0;
    }
    setSales(agg);
    const { data: pays } = await supabase.from('reseller_payouts').select('reseller_id, period_month')
      .eq('tenant_id', tenantId).gte('period_month', `${monthKey(-1)}-01`);
    setPaid(Object.fromEntries(((pays || []) as { reseller_id: string; period_month: string }[]).map(p => [`${p.reseller_id}:${p.period_month.slice(0, 7)}`, true])));
  }, [tenantId]);

  const markPaid = async (r: Reseller, month: string) => {
    if (!window.confirm(D('Mark this commission as paid? It is also recorded as an expense in the boat finances.'))) return;
    setPaying(`${r.id}:${month}`); setError(null);
    const resp = await authFetch('/api/resellers/payout', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tenant_id: tenantId, reseller_id: r.id, month }),
    });
    const out = await resp.json().catch(() => ({}));
    setPaying(null);
    if (!resp.ok) { setError(out.error || D('Could not mark it as paid.')); return; }
    load();
  };

  useEffect(() => { load(); }, [load]);

  const copy = async (text: string, key: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(key); setTimeout(() => setCopied(null), 1500); } catch { /* ignore */ }
  };

  const downloadQr = async (r: Reseller) => {
    const url = await QRCode.toDataURL(customerLink(r), { margin: 2, width: 800 });
    const a = document.createElement('a'); a.href = url; a.download = `QR-${r.code}.png`; a.click();
  };

  const whatsapp = (r: Reseller) => {
    const msg = `${D('Hi')} ${r.name}! ${D('This is your link to check availability')}: ${sellerLink(r)}\n\n${D('And this is the link (or QR) for your customers to book and pay')}: ${customerLink(r)}`;
    const phone = (r.phone || '').replace(/\D/g, '');
    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener');
  };

  const add = async () => {
    setError(null);
    const name = form.name.trim();
    if (!name) { setError(D('Enter a name.')); return; }
    const pct = form.commission === '' ? 0 : Number(form.commission);
    if (!Number.isFinite(pct) || pct < 0 || pct > 100) { setError(D('Commission must be between 0 and 100%.')); return; }
    setBusy(true);
    const taken = new Set((list || []).map(r => r.code));
    const base = codeFromName(name); let code = base; let n = 2;
    while (taken.has(code)) code = `${base}-${n++}`;
    const { error: e } = await supabase.from('resellers').insert({
      tenant_id: tenantId, name, kind: form.kind, phone: form.phone.trim() || null, commission_percentage: pct, code,
    });
    setBusy(false);
    if (e) { setError(e.message); return; }
    setForm({ name: '', kind: 'seller', phone: '', commission: '' }); setAdding(false);
    load();
  };

  const toggle = async (r: Reseller) => {
    if (r.is_active && !window.confirm(D('Deactivate this reseller? Their link and QR stop working.'))) return;
    await supabase.from('resellers').update({ is_active: !r.is_active, updated_at: new Date().toISOString() }).eq('id', r.id).eq('tenant_id', tenantId);
    load();
  };

  return (
    <section className="rounded-[22px] border border-border bg-card p-6 shadow-sm">
      <div className="mb-1 flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-foreground"><Users className="h-5 w-5 text-[var(--brand-primary)]" />{D('Resellers')}</h2>
        {!adding && <Button size="sm" variant="outline" onClick={() => setAdding(true)}><Plus className="mr-1 h-4 w-4" />{D('Add reseller')}</Button>}
      </div>
      <p className="mb-4 text-sm text-muted-foreground">{D('Street sellers, hotels and concierges. Each gets a QR for customers: bookings paid from it are credited to them. They also get a link to check availability.')}</p>

      {adding && (
        <div className="mb-4 space-y-3 rounded-xl border border-border p-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5"><Label className="text-xs text-muted-foreground">{D('Name')}</Label>
              <Input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="Juan / Hotel Riu" /></div>
            <div className="space-y-1.5"><Label className="text-xs text-muted-foreground">{D('Type')}</Label>
              <select value={form.kind} onChange={e => setForm({ ...form, kind: e.target.value })} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm">
                {KINDS.map(k => <option key={k.v} value={k.v}>{D(k.l)}</option>)}
              </select></div>
            <div className="space-y-1.5"><Label className="text-xs text-muted-foreground">{D('WhatsApp (with country code)')}</Label>
              <Input type="tel" value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} placeholder="+52 624 123 4567" /></div>
            <div className="space-y-1.5"><Label className="text-xs text-muted-foreground">{D('Commission %')}</Label>
              <Input type="number" min={0} max={100} value={form.commission} onChange={e => setForm({ ...form, commission: e.target.value })} placeholder="10" /></div>
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <div className="flex gap-2">
            <Button onClick={add} disabled={busy} className="bg-[var(--brand-primary)] text-primary-foreground">{busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Plus className="mr-2 h-4 w-4" />}{D('Create reseller')}</Button>
            <Button variant="ghost" onClick={() => { setAdding(false); setError(null); }}>{D('Cancel')}</Button>
          </div>
        </div>
      )}

      {list === null ? <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /> : list.length === 0 && !adding ? (
        <p className="text-sm text-muted-foreground">{D('No resellers yet.')}</p>
      ) : (
        <div className="divide-y divide-border rounded-xl border border-border">
          {list.map(r => {
            const s = sales[r.id];
            const commission = (n: number) => money(n * (Number(r.commission_percentage) || 0) / 100);
            return (
              <div key={r.id} className={`space-y-2 p-4 ${r.is_active ? '' : 'opacity-60'}`}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-sm font-semibold text-foreground">{r.name} <span className="font-normal text-muted-foreground">· {D(KINDS.find(k => k.v === r.kind)?.l || r.kind)} · {Number(r.commission_percentage)}%</span>{!r.is_active && <span className="ml-2 text-xs text-muted-foreground">({D('inactive')})</span>}</p>
                  <p className="text-xs text-muted-foreground">
                    {D('This month')}: {s?.now.count || 0} · {money(s?.now.total || 0)} · {D('commission')} {commission(s?.now.total || 0)}
                    {s?.prev.count ? <> · {D('Last month')}: {s.prev.count} · {commission(s.prev.total)}</> : null}
                  </p>
                </div>
                {([[-1, s?.prev], [0, s?.now]] as const).map(([off, b]) => {
                  const m = monthKey(off); const owed = (b?.total || 0) * (Number(r.commission_percentage) || 0) / 100;
                  if (!b?.count || owed <= 0) return null;
                  const isPaid = paid[`${r.id}:${m}`];
                  return (
                    <div key={m} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/40 px-3 py-2 text-xs">
                      <span>{off === 0 ? D('This month') : D('Last month')} · {D('commission')} <strong>{money(owed)}</strong></span>
                      {isPaid ? <span className="flex items-center gap-1 font-medium text-emerald-600"><Check className="h-3.5 w-3.5" />{D('Paid')}</span> : (
                        <Button size="sm" variant="outline" disabled={paying === `${r.id}:${m}`} onClick={() => markPaid(r, m)}>
                          {paying === `${r.id}:${m}` ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Check className="mr-1 h-3.5 w-3.5" />}{D('Mark as paid')}
                        </Button>
                      )}
                    </div>
                  );
                })}
                {r.is_active && (
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" onClick={() => downloadQr(r)}><Download className="mr-1 h-4 w-4" />{D('QR for customers')}</Button>
                    <Button size="sm" variant="outline" onClick={() => copy(customerLink(r), `c-${r.id}`)}>{copied === `c-${r.id}` ? <Check className="mr-1 h-4 w-4" /> : <Copy className="mr-1 h-4 w-4" />}{D('Customer link')}</Button>
                    <Button size="sm" variant="outline" onClick={() => copy(sellerLink(r), `s-${r.id}`)}>{copied === `s-${r.id}` ? <Check className="mr-1 h-4 w-4" /> : <CalendarSearch className="mr-1 h-4 w-4" />}{D('Availability link')}</Button>
                    {r.phone && <Button size="sm" variant="outline" onClick={() => whatsapp(r)}><MessageCircle className="mr-1 h-4 w-4" />WhatsApp</Button>}
                    <Button size="sm" variant="ghost" onClick={() => toggle(r)}><Power className="mr-1 h-4 w-4" />{D('Deactivate')}</Button>
                  </div>
                )}
                {!r.is_active && <Button size="sm" variant="ghost" onClick={() => toggle(r)}><Power className="mr-1 h-4 w-4" />{D('Activate')}</Button>}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
