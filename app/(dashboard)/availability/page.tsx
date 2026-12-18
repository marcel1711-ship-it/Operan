'use client';

// Staff availability: every boat, every package, the free start times for a day.
// Quick answer to "is X free on Saturday at 10?" while talking to a customer, with a
// link to the booking page for that boat and day.

import { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Ship, Copy, Check, ExternalLink, Ban, X } from 'lucide-react';
import { appAlert, appConfirm } from '@/components/ui/app-dialog';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { D, dashboardLang } from '@/lib/dashboard-i18n';
import { getAppUrl } from '@/lib/utils';

type Listing = { id: string; name: string; slug: string; capacity: number | null; photos: string[] | null; timezone: string | null };
type Block = { id: string; listing_id: string; start_at: string; end_at: string; block_type: string | null; reason: string | null; external_source: string | null };
const BLOCK_TYPES: { v: string; l: string }[] = [
  { v: 'maintenance', l: 'Maintenance' }, { v: 'owner_use', l: 'Owner Use' }, { v: 'weather', l: 'Weather' }, { v: 'other', l: 'Other' },
];

// A wall-clock time in the boat's timezone → UTC ISO.
function tzOffsetMs(ts: number, tz: string): number {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(ts));
  const g = (k: string) => Number(p.find(x => x.type === k)?.value);
  return Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'), g('second')) - ts;
}
function localToUtcIso(date: string, time: string, tz: string): string {
  const [y, m, d] = date.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, h, mi);
  return new Date(guess - tzOffsetMs(guess - tzOffsetMs(guess, tz), tz)).toISOString();
}
const hm = (iso: string, tz: string) => new Date(iso).toLocaleTimeString('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit' });
function nextDay(date: string) { const d = new Date(`${date}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); }
type Option = { id: string; listing_id: string; name: string };

function ymd(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

async function copyText(text: string) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* fallback */ }
  try {
    const ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select(); const ok = document.execCommand('copy'); document.body.removeChild(ta); return ok;
  } catch { return false; }
}

export default function AvailabilityPage() {
  const { tenant } = useAuth();
  const [listings, setListings] = useState<Listing[] | null>(null);
  const [options, setOptions] = useState<Option[]>([]);
  const days = useMemo(() => Array.from({ length: 21 }, (_, i) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + i); return d; }), []);
  const [day, setDay] = useState(ymd(days[0]));
  const [free, setFree] = useState<Record<string, string[]>>({}); // option id -> times
  const [loadingDay, setLoadingDay] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  // Re-check every 30 s (and when the tab comes back) so a new booking frees/takes slots on its own.
  const [tick, setTick] = useState(0);
  const shownDay = useRef<string | null>(null);
  useEffect(() => {
    const bump = () => { if (document.visibilityState === 'visible') setTick(t => t + 1); };
    const timer = window.setInterval(bump, 30000);
    document.addEventListener('visibilitychange', bump);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', bump); };
  }, []);
  const locale = dashboardLang() === 'es' ? 'es-MX' : 'en-US';

  useEffect(() => {
    if (!tenant?.id) return;
    (async () => {
      const { data: l } = await supabase.from('listings').select('id, name, slug, capacity, photos, timezone')
        .eq('tenant_id', tenant.id).eq('is_active', true).order('sort_order').order('created_at', { ascending: false });
      const ls = (l as Listing[]) || [];
      if (ls.length) {
        const { data: o } = await supabase.from('listing_pricing_options').select('id, listing_id, name')
          .in('listing_id', ls.map(x => x.id)).eq('is_active', true).order('sort_order');
        setOptions((o as Option[]) || []);
      }
      setListings(ls);
    })();
  }, [tenant?.id]);

  useEffect(() => {
    if (!tenant?.slug || !listings?.length) return;
    let active = true;
    if (shownDay.current !== day) { setLoadingDay(true); shownDay.current = day; }
    (async () => {
      const out: Record<string, string[]> = {};
      await Promise.all(options.map(async (o) => {
        const l = listings.find(x => x.id === o.listing_id);
        if (!l) return;
        const { data } = await supabase.rpc('get_public_availability', {
          p_tenant_slug: tenant.slug, p_listing_slug: l.slug, p_pricing_option_id: o.id, p_date: day,
        });
        const times = new Set<string>();
        for (const s of ((data?.slots || []) as { start?: string }[])) if (s.start) times.add(String(s.start).slice(0, 5));
        out[o.id] = Array.from(times).sort();
      }));
      // Blocks that touch this day (each boat in its own timezone)
      const { data: bl } = await supabase.from('listing_blocks')
        .select('id, listing_id, start_at, end_at, block_type, reason, external_source')
        .in('listing_id', listings.map(x => x.id))
        .lt('start_at', localToUtcIso(nextDay(day), '12:00', 'UTC')).gt('end_at', localToUtcIso(day, '00:00', 'Pacific/Kiritimati'));
      const byListing: Record<string, Block[]> = {};
      for (const b of (bl || []) as Block[]) {
        const l = listings.find(x => x.id === b.listing_id); const tz = l?.timezone || 'UTC';
        if (b.start_at < localToUtcIso(nextDay(day), '00:00', tz) && b.end_at > localToUtcIso(day, '00:00', tz)) (byListing[b.listing_id] ||= []).push(b);
      }
      if (active) { setFree(out); setBlocks(byListing); setLoadingDay(false); }
    })().catch(() => { if (active) setLoadingDay(false); });
    return () => { active = false; };
  }, [tenant?.slug, listings, options, day, tick]);

  // "Block hours" for a boat on the chosen day
  const [blocks, setBlocks] = useState<Record<string, Block[]>>({});
  const [blockFor, setBlockFor] = useState<Listing | null>(null);
  const [blockForm, setBlockForm] = useState({ from: '09:00', to: '13:00', type: 'maintenance', notes: '' });
  const [savingBlock, setSavingBlock] = useState(false);

  const saveBlock = async () => {
    if (!blockFor) return;
    const tz = blockFor.timezone || 'UTC';
    if (blockForm.from >= blockForm.to) { appAlert(D('The end time must be after the start time.')); return; }
    const startIso = localToUtcIso(day, blockForm.from, tz);
    const endIso = localToUtcIso(day, blockForm.to, tz);
    const { data: clash } = await supabase.from('reservations')
      .select('client_name, booking_reference, start_at, end_at')
      .eq('listing_id', blockFor.id).not('booking_status', 'in', '("cancelled","expired","no_show")')
      .lt('start_at', endIso).gt('end_at', startIso).limit(5);
    if (clash && clash.length) {
      const lines = clash.map(c => `• ${c.client_name || D('Booking')}${c.booking_reference ? ` (${c.booking_reference})` : ''} · ${hm(c.start_at, tz)}–${hm(c.end_at, tz)}`);
      const ok = await appConfirm(`${lines.join('\n')}\n${D('The booking stays as it is. Block the time anyway?')}`,
        { title: D('This time is already taken'), confirmLabel: D('Block anyway'), cancelLabel: D('Back'), danger: true });
      if (!ok) return;
    }
    setSavingBlock(true);
    const label = BLOCK_TYPES.find(t => t.v === blockForm.type)?.l || 'Other';
    const { error } = await supabase.from('listing_blocks').insert({
      listing_id: blockFor.id, start_at: startIso, end_at: endIso, block_type: blockForm.type,
      reason: blockForm.notes.trim() || label, notes: blockForm.notes.trim() || null,
    });
    setSavingBlock(false);
    if (error) { appAlert(error.message); return; }
    setBlockFor(null);
    setTick(t => t + 1);
  };

  const removeBlock = async (b: Block) => {
    if (!(await appConfirm(D('Remove this block? These hours become bookable again.'), { confirmLabel: D('Remove') }))) return;
    const { error } = await supabase.from('listing_blocks').delete().eq('id', b.id);
    if (error) { appAlert(error.message); return; }
    setTick(t => t + 1);
  };

  const bookingLink = (l: Listing) => `${getAppUrl()}/r/${tenant?.slug}/${l.slug}?date=${day}`;
  const copy = async (text: string, key: string) => { if (await copyText(text)) { setCopied(key); setTimeout(() => setCopied(null), 1800); } };

  return (
    <main className="w-full px-4 py-6 sm:px-6">
      <div className="mb-4">
        <h2 className="text-lg font-bold text-foreground">{D('Availability')}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{D('Free start times per boat and package. Share the link so the customer books and pays.')}</p>
      </div>

      <div className="mb-5 flex gap-2 overflow-x-auto pb-1">
        {days.map((d, i) => {
          const v = ymd(d); const on = v === day;
          return (
            <button key={v} type="button" onClick={() => setDay(v)}
              className={`min-w-[60px] rounded-xl border px-2 py-2 text-center text-xs transition-colors ${on ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)] font-semibold text-white' : 'border-border bg-card text-muted-foreground hover:bg-muted'}`}>
              <span className="block capitalize">{i === 0 ? D('Today') : new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(d)}</span>
              <span className="block text-sm">{d.getDate()}</span>
            </button>
          );
        })}
      </div>

      {listings === null ? (
        <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
      ) : listings.length === 0 ? (
        <p className="text-sm text-muted-foreground">{D('No active boats.')}</p>
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {listings.map(l => {
            const opts = options.filter(o => o.listing_id === l.id);
            const any = opts.some(o => (free[o.id] || []).length > 0);
            return (
              <div key={l.id} className="rounded-2xl border border-border bg-card p-5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-3">
                    {l.photos?.[0]
                      ? <img src={l.photos[0]} alt="" className="h-14 w-20 shrink-0 rounded-xl object-cover" />
                      : <div className="flex h-14 w-20 shrink-0 items-center justify-center rounded-xl bg-muted"><Ship className="h-5 w-5 text-[var(--brand-primary)]" /></div>}
                    <div className="min-w-0">
                      <p className="truncate text-base font-semibold text-foreground">{l.name}</p>
                      {l.capacity ? <p className="text-xs text-muted-foreground">{D('Up to')} {l.capacity}</p> : null}
                    </div>
                  </div>
                  {!loadingDay && !any && <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-semibold text-muted-foreground">{D('Fully booked')}</span>}
                </div>
                <div className="mt-3 space-y-2">
                  {opts.map(o => (
                    <div key={o.id} className="flex flex-wrap items-center gap-1.5">
                      <span className="w-24 shrink-0 text-xs font-semibold text-muted-foreground">{o.name}</span>
                      {loadingDay ? <span className="text-xs text-muted-foreground">…</span>
                        : (free[o.id] || []).length ? (free[o.id] || []).map(t => (
                          <span key={t} className="rounded-lg border border-[var(--brand-primary)] px-2 py-1 text-xs font-medium text-[var(--brand-primary)]">{t}</span>
                        )) : <span className="text-xs text-muted-foreground">—</span>}
                    </div>
                  ))}
                </div>
                {(blocks[l.id] || []).length > 0 && (
                  <div className="mt-3 space-y-1.5">
                    {(blocks[l.id] || []).map(b => (
                      <div key={b.id} className="flex items-center justify-between gap-2 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">
                        <span className="flex items-center gap-1.5"><Ban className="h-3.5 w-3.5" />
                          <strong>{hm(b.start_at, l.timezone || 'UTC')}–{hm(b.end_at, l.timezone || 'UTC')}</strong> · {D(BLOCK_TYPES.find(t => t.v === b.block_type)?.l || b.reason || 'Blocked')}
                          {b.external_source === 'nautium' ? ` · ${D('from a Nautium voyage')}` : ''}
                        </span>
                        {b.external_source !== 'nautium' && (
                          <button type="button" onClick={() => removeBlock(b)} className="rounded-lg p-1 hover:bg-amber-100" title={D('Remove')}><X className="h-3.5 w-3.5" /></button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
                {!loadingDay && (
                  <div className="mt-4 flex flex-wrap gap-2 border-t border-border pt-3">
                    <button type="button" onClick={() => { setBlockForm({ from: '09:00', to: '13:00', type: 'maintenance', notes: '' }); setBlockFor(l); }}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-background px-3 py-2 text-sm font-medium text-foreground hover:bg-muted">
                      <Ban className="h-4 w-4" />{D('Block hours')}
                    </button>
                    {any && <>
                    <button type="button" onClick={() => copy(bookingLink(l), l.id)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-background px-3 py-2 text-sm font-medium text-foreground hover:bg-muted">
                      {copied === l.id ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}{copied === l.id ? D('Copied') : D('Copy booking link')}
                    </button>
                    <a href={bookingLink(l)} target="_blank" rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-background px-3 py-2 text-sm font-medium text-foreground hover:bg-muted">
                      <ExternalLink className="h-4 w-4" />{D('Open booking page')}
                    </a>
                    </>}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      {blockFor && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setBlockFor(null)}>
          <div className="w-full max-w-md rounded-2xl bg-card p-6 shadow-xl" onClick={e => e.stopPropagation()}>
            <p className="text-base font-semibold text-foreground">{D('Block hours')} · {blockFor.name}</p>
            <p className="mt-1 text-sm text-muted-foreground">{new Date(`${day}T12:00:00Z`).toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })}. {D('Those hours will not be bookable online.')}</p>
            <div className="mt-5 grid grid-cols-2 gap-3">
              <div><label className="mb-1.5 block text-sm font-medium text-foreground">{D('From')}</label>
                <input type="time" value={blockForm.from} onChange={e => setBlockForm({ ...blockForm, from: e.target.value })}
                  className="w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm text-foreground" /></div>
              <div><label className="mb-1.5 block text-sm font-medium text-foreground">{D('To')}</label>
                <input type="time" value={blockForm.to} onChange={e => setBlockForm({ ...blockForm, to: e.target.value })}
                  className="w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm text-foreground" /></div>
            </div>
            <div className="mt-3"><label className="mb-1.5 block text-sm font-medium text-foreground">{D('Reason')}</label>
              <div className="flex flex-wrap gap-2">
                {BLOCK_TYPES.map(t => (
                  <button key={t.v} type="button" onClick={() => setBlockForm({ ...blockForm, type: t.v })}
                    className={`rounded-xl border px-3 py-2 text-sm font-medium ${blockForm.type === t.v ? 'border-[var(--brand-primary)] bg-[var(--accent-blue-bg)] text-[var(--brand-primary)]' : 'border-border text-foreground hover:bg-muted'}`}>{D(t.l)}</button>
                ))}
              </div></div>
            <div className="mt-3"><label className="mb-1.5 block text-sm font-medium text-foreground">{D('Note (optional)')}</label>
              <input value={blockForm.notes} onChange={e => setBlockForm({ ...blockForm, notes: e.target.value })} placeholder={D('e.g. engine service')}
                className="w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm text-foreground" /></div>
            <div className="mt-6 flex justify-end gap-2">
              <button type="button" onClick={() => setBlockFor(null)} className="rounded-xl border border-border px-4 py-2.5 text-sm font-semibold text-foreground hover:bg-muted">{D('Cancel')}</button>
              <button type="button" onClick={saveBlock} disabled={savingBlock}
                className="inline-flex items-center gap-2 rounded-xl bg-[var(--brand-primary)] px-4 py-2.5 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50">
                {savingBlock ? <Loader2 className="h-4 w-4 animate-spin" /> : <Ban className="h-4 w-4" />}{D('Block hours')}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
