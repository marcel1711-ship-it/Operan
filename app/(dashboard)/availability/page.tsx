'use client';

// Staff availability: every boat, every package, the free start times for a day.
// Quick answer to "is X free on Saturday at 10?" while talking to a customer, with a
// link to the booking page for that boat and day.

import { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Ship, Copy, Check, ExternalLink } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { D, dashboardLang } from '@/lib/dashboard-i18n';
import { getAppUrl } from '@/lib/utils';

type Listing = { id: string; name: string; slug: string; capacity: number | null; photos: string[] | null };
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
      const { data: l } = await supabase.from('listings').select('id, name, slug, capacity, photos')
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
      if (active) { setFree(out); setLoadingDay(false); }
    })().catch(() => { if (active) setLoadingDay(false); });
    return () => { active = false; };
  }, [tenant?.slug, listings, options, day, tick]);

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
                {any && !loadingDay && (
                  <div className="mt-4 flex flex-wrap gap-2 border-t border-border pt-3">
                    <button type="button" onClick={() => copy(bookingLink(l), l.id)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-background px-3 py-2 text-sm font-medium text-foreground hover:bg-muted">
                      {copied === l.id ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}{copied === l.id ? D('Copied') : D('Copy booking link')}
                    </button>
                    <a href={bookingLink(l)} target="_blank" rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-background px-3 py-2 text-sm font-medium text-foreground hover:bg-muted">
                      <ExternalLink className="h-4 w-4" />{D('Open booking page')}
                    </a>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </main>
  );
}
