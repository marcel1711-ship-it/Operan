'use client';

// Resellers: street sellers, hotels, concierges. Each gets a QR / link for customers
// (bookings paid from it are credited to the reseller) and a private "availability" link.
// Shows sales and commission owed; edit, deactivate, or delete (only if it never sold).

import { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Handshake, Loader2, Plus, Copy, Check, Download, MessageCircle, CalendarSearch, Power, Pencil, Trash2, X, ExternalLink, QrCode,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { D } from '@/lib/dashboard-i18n';
import { codeFromName } from '@/lib/reseller-ref';
import { authFetch } from '@/lib/auth-fetch';
import { getAppUrl } from '@/lib/utils';
import { appAlert, appConfirm } from '@/components/ui/app-dialog';

type Reseller = { id: string; name: string; kind: string; phone: string | null; commission_percentage: number; code: string; is_active: boolean };
type Sales = { count: number; total: number };
type Form = { name: string; kind: string; phone: string; commission: string };

const KINDS: { v: string; l: string }[] = [
  { v: 'seller', l: 'Street seller' }, { v: 'hotel', l: 'Hotel' }, { v: 'concierge', l: 'Concierge' }, { v: 'agency', l: 'Agency' }, { v: 'other', l: 'Other' },
];
const EMPTY: Form = { name: '', kind: 'seller', phone: '', commission: '' };

// Nautium-style building blocks (tokens are mapped to Nautium colors inside the app)
const BTN = 'inline-flex items-center justify-center gap-1.5 rounded-xl border border-border bg-background px-3 py-2 text-sm font-medium text-foreground transition-colors hover:bg-muted disabled:opacity-50';
const BTN_PRIMARY = 'inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--brand-primary)] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:opacity-90 disabled:opacity-50';
const INPUT = 'w-full rounded-xl border border-border bg-background px-4 py-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]';
const LABEL = 'mb-2 block text-sm font-medium text-foreground';

function monthKey(offset: number) { const d = monthStart(offset); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; }
function monthStart(offset: number) { const d = new Date(); d.setDate(1); d.setHours(0, 0, 0, 0); d.setMonth(d.getMonth() + offset); return d; }

async function copyText(text: string) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* iframe / old browser fallback below */ }
  try {
    const ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select(); const ok = document.execCommand('copy'); document.body.removeChild(ta); return ok;
  } catch { return false; }
}

export function ResellersCard({ tenantId, tenantSlug, currency = 'USD' }: { tenantId: string; tenantSlug: string; currency?: string }) {
  const [list, setList] = useState<Reseller[] | null>(null);
  const [sales, setSales] = useState<Record<string, { now: Sales; prev: Sales; ever: number; unpaid: Sales }>>({});
  const [paidNow, setPaidNow] = useState<Record<string, number>>({});
  const [qr, setQr] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<Reseller | 'new' | null>(null);
  const [form, setForm] = useState<Form>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [showQr, setShowQr] = useState<Reseller | null>(null);
  const [paying, setPaying] = useState<string | null>(null);
  const origin = getAppUrl();
  const customerLink = (r: Reseller) => `${origin}/r/${tenantSlug}?v=${r.code}`;
  const sellerLink = (r: Reseller) => `${origin}/r/${tenantSlug}/disponibilidad?v=${r.code}`;
  const money = (n: number) => new Intl.NumberFormat(undefined, { style: 'currency', currency, maximumFractionDigits: 0 }).format(n);

  const load = useCallback(async () => {
    const { data } = await supabase.from('resellers').select('id, name, kind, phone, commission_percentage, code, is_active')
      .eq('tenant_id', tenantId).order('is_active', { ascending: false }).order('name');
    const rows = (data as Reseller[]) || [];
    setList(rows);
    if (!rows.length) return;
    const { data: res } = await supabase.from('reservations').select('reseller_id, total_amount, created_at, booking_status, reseller_payout_id')
      .eq('tenant_id', tenantId).not('reseller_id', 'is', null);
    const now0 = monthStart(0).getTime(); const prev0 = monthStart(-1).getTime();
    const agg: Record<string, { now: Sales; prev: Sales; ever: number; unpaid: Sales }> = {};
    for (const r of (res || []) as { reseller_id: string; total_amount: number | string; created_at: string; booking_status: string; reseller_payout_id: string | null }[]) {
      const a = agg[r.reseller_id] ||= { now: { count: 0, total: 0 }, prev: { count: 0, total: 0 }, ever: 0, unpaid: { count: 0, total: 0 } };
      a.ever++;
      if (!['confirmed', 'completed'].includes(r.booking_status)) continue;
      // Commission still owed: confirmed sales not covered by any payout yet (any month)
      if (!r.reseller_payout_id) { a.unpaid.count++; a.unpaid.total += Number(r.total_amount) || 0; }
      const t = new Date(r.created_at).getTime();
      const bucket = t >= now0 ? a.now : t >= prev0 ? a.prev : null;
      if (bucket) { bucket.count++; bucket.total += Number(r.total_amount) || 0; }
    }
    setSales(agg);
    const { data: pays } = await supabase.from('reseller_payouts').select('reseller_id, amount, paid_at')
      .eq('tenant_id', tenantId).gte('paid_at', monthStart(0).toISOString());
    const pn: Record<string, number> = {};
    for (const p of (pays || []) as { reseller_id: string; amount: number | string }[]) pn[p.reseller_id] = (pn[p.reseller_id] || 0) + (Number(p.amount) || 0);
    setPaidNow(pn);
  }, [tenantId]);

  useEffect(() => { load(); }, [load]);

  // QR images for every reseller (shown on the card, downloadable)
  useEffect(() => {
    if (!list) return;
    let alive = true;
    (async () => {
      const out: Record<string, string> = {};
      for (const r of list) out[r.id] = await QRCode.toDataURL(customerLink(r), { margin: 2, width: 800 });
      if (alive) setQr(out);
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list, tenantSlug]);

  const copy = async (text: string, key: string) => {
    if (await copyText(text)) { setCopied(key); setTimeout(() => setCopied(null), 1800); }
  };

  const downloadQr = (r: Reseller) => {
    const url = qr[r.id]; if (!url) return;
    const a = document.createElement('a'); a.href = url; a.download = `QR-${r.code}.png`; document.body.appendChild(a); a.click(); a.remove();
  };

  const whatsapp = (r: Reseller) => {
    const msg = `${D('Hi')} ${r.name}! ${D('This is your link to check availability')}: ${sellerLink(r)}\n\n${D('And this is the link (or QR) for your customers to book and pay')}: ${customerLink(r)}`;
    const phone = (r.phone || '').replace(/\D/g, '');
    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener');
  };

  const openNew = () => { setForm(EMPTY); setError(null); setEditing('new'); };
  const openEdit = (r: Reseller) => {
    setForm({ name: r.name, kind: r.kind, phone: r.phone || '', commission: String(Number(r.commission_percentage)) });
    setError(null); setEditing(r);
  };

  const save = async () => {
    setError(null);
    const name = form.name.trim();
    if (!name) { setError(D('Enter a name.')); return; }
    const pct = form.commission === '' ? 0 : Number(form.commission);
    if (!Number.isFinite(pct) || pct < 0 || pct > 100) { setError(D('Commission must be between 0 and 100%.')); return; }
    setBusy(true);
    let e;
    if (editing === 'new') {
      const taken = new Set((list || []).map(r => r.code));
      const base = codeFromName(name); let code = base; let n = 2;
      while (taken.has(code)) code = `${base}-${n++}`;
      ({ error: e } = await supabase.from('resellers').insert({
        tenant_id: tenantId, name, kind: form.kind, phone: form.phone.trim() || null, commission_percentage: pct, code,
      }));
    } else if (editing) {
      // The code stays the same, so QRs already printed keep working.
      ({ error: e } = await supabase.from('resellers').update({
        name, kind: form.kind, phone: form.phone.trim() || null, commission_percentage: pct, updated_at: new Date().toISOString(),
      }).eq('id', editing.id).eq('tenant_id', tenantId));
    }
    setBusy(false);
    if (e) { setError(e.message); return; }
    setEditing(null); load();
  };

  const toggle = async (r: Reseller) => {
    if (r.is_active && !(await appConfirm(D('Deactivate this reseller? Their link and QR stop working.'), { confirmLabel: D('Deactivate'), danger: true }))) return;
    await supabase.from('resellers').update({ is_active: !r.is_active, updated_at: new Date().toISOString() }).eq('id', r.id).eq('tenant_id', tenantId);
    load();
  };

  const remove = async (r: Reseller) => {
    if (sales[r.id]?.ever) { appAlert(D('This reseller already has bookings, so it cannot be deleted. Deactivate it instead.')); return; }
    if (!(await appConfirm(D('Delete this reseller? This cannot be undone.'), { confirmLabel: D('Delete'), danger: true }))) return;
    const { error: e } = await supabase.from('resellers').delete().eq('id', r.id).eq('tenant_id', tenantId);
    if (e) { appAlert(e.message); return; }
    setEditing(null); load();
  };

  const markPaid = async (r: Reseller) => {
    if (!(await appConfirm(D('Mark this commission as paid? It is also recorded as an expense in the boat finances.'), { confirmLabel: D('Mark as paid') }))) return;
    setPaying(r.id);
    const resp = await authFetch('/api/resellers/payout', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tenant_id: tenantId, reseller_id: r.id }),
    });
    const out = await resp.json().catch(() => ({}));
    setPaying(null);
    if (!resp.ok) { appAlert(out.error || D('Could not mark it as paid.')); return; }
    load();
  };

  const LinkRow = ({ icon: Icon, label, url, k }: { icon: typeof Copy; label: string; url: string; k: string }) => (
    <div>
      <p className="mb-1 flex items-center gap-1.5 text-xs font-medium text-muted-foreground"><Icon className="h-3.5 w-3.5" />{label}</p>
      <div className="flex items-center gap-2">
        <input readOnly value={url} onFocus={e => e.currentTarget.select()}
          className="min-w-0 flex-1 truncate rounded-lg border border-border bg-muted px-3 py-2 text-xs text-foreground" />
        <button type="button" onClick={() => copy(url, k)} className={BTN} title={D('Copy')}>
          {copied === k ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
          <span className="hidden sm:inline">{copied === k ? D('Copied') : D('Copy')}</span>
        </button>
        <a href={url} target="_blank" rel="noopener noreferrer" className={BTN} title={D('Open')}><ExternalLink className="h-4 w-4" /></a>
      </div>
    </div>
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-bold text-foreground"><Handshake className="h-5 w-5 text-[var(--brand-primary)]" />{D('Resellers')}</h2>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{D('Street sellers, hotels and concierges. Each gets a QR for customers: bookings paid from it are credited to them. They also get a link to check availability.')}</p>
        </div>
        <button type="button" onClick={openNew} className={BTN_PRIMARY}><Plus className="h-4 w-4" />{D('Add reseller')}</button>
      </div>

      {list === null ? (
        <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
      ) : list.length === 0 ? (
        <div className="rounded-2xl border-2 border-dashed border-border bg-card p-12 text-center">
          <Handshake className="mx-auto mb-3 h-10 w-10 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">{D('No resellers yet.')}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {list.map(r => {
            const s = sales[r.id];
            const pct = Number(r.commission_percentage) || 0;
            return (
              <div key={r.id} className={`overflow-hidden rounded-2xl border border-border bg-card ${r.is_active ? '' : 'opacity-60'}`}>
                <div className="flex items-start gap-4 p-5">
                  <button type="button" onClick={() => setShowQr(r)} disabled={!r.is_active || !qr[r.id]}
                    className="shrink-0 rounded-xl border border-border bg-white p-1.5" title={D('QR for customers')}>
                    {qr[r.id] ? <img src={qr[r.id]} alt="QR" className="h-20 w-20" /> : <QrCode className="m-5 h-10 w-10 text-muted-foreground" />}
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-base font-semibold text-foreground">{r.name}</p>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-semibold text-muted-foreground">{D(KINDS.find(k => k.v === r.kind)?.l || r.kind)}</span>
                          <span className="rounded-full bg-[var(--accent-blue-bg)] px-2 py-0.5 text-xs font-semibold text-[var(--brand-primary)]">{pct}% {D('commission')}</span>
                          {!r.is_active && <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-semibold text-muted-foreground">{D('inactive')}</span>}
                        </div>
                      </div>
                      <button type="button" onClick={() => openEdit(r)} className="rounded-lg p-2 text-muted-foreground hover:bg-muted" title={D('Edit')}><Pencil className="h-4 w-4" /></button>
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                      <div className="rounded-xl bg-muted px-3 py-2"><p className="text-muted-foreground">{D('This month')}</p>
                        <p className="font-semibold text-foreground">{s?.now.count || 0} · {money(s?.now.total || 0)}</p></div>
                      <div className="rounded-xl bg-muted px-3 py-2"><p className="text-muted-foreground">{D('Commission')}</p>
                        <p className="font-semibold text-foreground">{money((s?.now.total || 0) * pct / 100)}</p></div>
                    </div>
                  </div>
                </div>

                {(() => {
                  const owed = Math.round((s?.unpaid.total || 0) * pct) / 100;
                  const paidThisMonth = paidNow[r.id] || 0;
                  if (owed <= 0 && paidThisMonth <= 0) return null;
                  return (
                    <div className="mx-5 mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border px-3 py-2 text-sm">
                      {owed > 0 ? (
                        <>
                          <span className="text-foreground">{D('Commission to pay')} <strong>{money(owed)}</strong> · {s?.unpaid.count} {s?.unpaid.count === 1 ? D('booking') : D('bookings')}</span>
                          <button type="button" className={BTN} disabled={paying === r.id} onClick={() => markPaid(r)}>
                            {paying === r.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}{D('Mark as paid')}
                          </button>
                        </>
                      ) : (
                        <span className="flex items-center gap-1 text-xs font-semibold text-emerald-600"><Check className="h-3.5 w-3.5" />{D('All paid')} · {D('this month')} {money(paidThisMonth)}</span>
                      )}
                    </div>
                  );
                })()}

                {r.is_active ? (
                  <div className="space-y-3 border-t border-border p-5">
                    <LinkRow icon={QrCode} label={D('Customer link (book and pay)')} url={customerLink(r)} k={`c-${r.id}`} />
                    <LinkRow icon={CalendarSearch} label={D('Availability link (for the reseller)')} url={sellerLink(r)} k={`s-${r.id}`} />
                    <div className="flex flex-wrap gap-2 pt-1">
                      <button type="button" onClick={() => downloadQr(r)} className={BTN}><Download className="h-4 w-4" />{D('Download QR')}</button>
                      {r.phone && <button type="button" onClick={() => whatsapp(r)} className={BTN}><MessageCircle className="h-4 w-4" />WhatsApp</button>}
                      <button type="button" onClick={() => toggle(r)} className={BTN}><Power className="h-4 w-4" />{D('Deactivate')}</button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2 border-t border-border p-5">
                    <button type="button" onClick={() => toggle(r)} className={BTN}><Power className="h-4 w-4" />{D('Activate')}</button>
                    {!s?.ever && <button type="button" onClick={() => remove(r)} className={`${BTN} text-red-600`}><Trash2 className="h-4 w-4" />{D('Delete')}</button>}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setEditing(null)}>
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-card" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-border px-6 py-4">
              <h3 className="text-lg font-bold text-foreground">{editing === 'new' ? D('Add reseller') : D('Edit reseller')}</h3>
              <button type="button" onClick={() => setEditing(null)} className="rounded-xl p-2 hover:bg-muted"><X className="h-5 w-5 text-muted-foreground" /></button>
            </div>
            <div className="space-y-5 p-6">
              <div><label className={LABEL}>{D('Name')}</label>
                <input className={INPUT} value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="Juan / Hotel Riu" autoFocus /></div>
              <div className="grid grid-cols-2 gap-4">
                <div><label className={LABEL}>{D('Type')}</label>
                  <select className={INPUT} value={form.kind} onChange={e => setForm({ ...form, kind: e.target.value })}>
                    {KINDS.map(k => <option key={k.v} value={k.v}>{D(k.l)}</option>)}
                  </select></div>
                <div><label className={LABEL}>{D('Commission %')}</label>
                  <input className={INPUT} type="number" min={0} max={100} value={form.commission} onChange={e => setForm({ ...form, commission: e.target.value })} placeholder="10" /></div>
              </div>
              <div><label className={LABEL}>{D('WhatsApp (with country code)')}</label>
                <input className={INPUT} type="tel" value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} placeholder="+52 624 123 4567" /></div>
              {editing !== 'new' && <p className="text-xs text-muted-foreground">{D('The QR and links stay the same after editing.')}</p>}
              {error && <p className="text-sm text-red-600">{error}</p>}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                {editing !== 'new' && !sales[editing.id]?.ever
                  ? <button type="button" onClick={() => remove(editing)} className={`${BTN} text-red-600`}><Trash2 className="h-4 w-4" />{D('Delete')}</button>
                  : <span />}
                <div className="flex gap-2">
                  <button type="button" onClick={() => setEditing(null)} className={BTN}>{D('Cancel')}</button>
                  <button type="button" onClick={save} disabled={busy} className={BTN_PRIMARY}>
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}{editing === 'new' ? D('Create reseller') : D('Save')}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {showQr && qr[showQr.id] && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setShowQr(null)}>
          <div className="w-full max-w-sm rounded-2xl bg-card p-6 text-center" onClick={e => e.stopPropagation()}>
            <p className="text-lg font-bold text-foreground">{showQr.name}</p>
            <p className="mb-4 text-sm text-muted-foreground">{D('Customers scan it to book and pay. The booking is credited to this reseller.')}</p>
            <img src={qr[showQr.id]} alt="QR" className="mx-auto w-64 rounded-xl border border-border bg-white" />
            <div className="mt-5 flex justify-center gap-2">
              <button type="button" onClick={() => setShowQr(null)} className={BTN}>{D('Close')}</button>
              <button type="button" onClick={() => downloadQr(showQr)} className={BTN_PRIMARY}><Download className="h-4 w-4" />{D('Download QR')}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
