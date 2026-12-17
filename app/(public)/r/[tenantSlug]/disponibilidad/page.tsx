'use client';

// Reseller availability: a quick read-only "what's free today?" for a reseller's own link
// (…/r/<business>/disponibilidad?v=<code>). Every boat with its free departures for the chosen
// day, plus the reseller's QR to hand to the customer. No booking or payment happens here.

import { useEffect, useMemo, useState, Suspense } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import { Loader2, Ship, QrCode } from 'lucide-react';
import QRCode from 'qrcode';
import { supabase } from '@/lib/supabase';
import { T, useBookingLang, bookingLocale } from '@/lib/booking-i18n';
import { BookingLanguageToggle } from '@/components/booking/language-toggle';
import { PoweredByOperan } from '@/components/powered-by-operan';
import { useTenantFavicon } from '@/hooks/use-tenant-favicon';

type Tenant = { id: string; name: string; slug: string; primary_color: string | null; logo_url: string | null };
type Listing = { id: string; name: string; slug: string; capacity: number | null; timezone: string | null };
type Option = { id: string; listing_id: string; name: string };
type Slot = { start: string };

function ymd(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export default function ResellerAvailabilityPage() {
  return (
    <Suspense fallback={<div className="flex min-h-screen items-center justify-center"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>}>
      <Inner />
    </Suspense>
  );
}

function Inner() {
  useBookingLang();
  const params = useParams();
  const slug = params.tenantSlug as string;
  const code = (useSearchParams().get('v') || '').trim().toLowerCase();
  const [tenant, setTenant] = useState<Tenant | null>(null);
  const [reseller, setReseller] = useState<{ name: string } | null>(null);
  const [listings, setListings] = useState<Listing[]>([]);
  const [options, setOptions] = useState<Option[]>([]);
  const [loading, setLoading] = useState(true);
  const [invalid, setInvalid] = useState(false);
  const days = useMemo(() => Array.from({ length: 14 }, (_, i) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + i); return d; }), []);
  const [day, setDay] = useState(ymd(days[0]));
  const [free, setFree] = useState<Record<string, string[]>>({});
  const [loadingDay, setLoadingDay] = useState(false);
  const [qr, setQr] = useState<string>('');
  // Tapping a free time shows a QR that opens that boat on that day for the customer.
  const [picked, setPicked] = useState<{ listing: Listing; time: string; qr: string } | null>(null);
  useEffect(() => { setPicked(null); }, [day]);
  const pick = async (l: Listing, time: string) => {
    if (picked && picked.listing.id === l.id && picked.time === time) { setPicked(null); return; }
    const url = `${window.location.origin}/r/${slug}/${l.slug}?v=${encodeURIComponent(code)}&date=${day}`;
    const img = await QRCode.toDataURL(url, { margin: 1, width: 360 }).catch(() => '');
    setPicked({ listing: l, time, qr: img });
  };

  useTenantFavicon(tenant?.logo_url);

  useEffect(() => {
    (async () => {
      const [{ data: t }, { data: r }] = await Promise.all([
        supabase.from('tenants').select('id, name, slug, primary_color, logo_url').eq('slug', slug).eq('is_active', true).maybeSingle(),
        supabase.rpc('get_public_reseller', { p_tenant_slug: slug, p_code: code }),
      ]);
      if (!t || !r) { setInvalid(true); setLoading(false); return; }
      setTenant(t as Tenant);
      setReseller(r as { name: string });
      document.title = `${(t as Tenant).name} — ${T('Availability')}`;
      const { data: l } = await supabase.from('listings').select('id, name, slug, capacity, timezone')
        .eq('tenant_id', (t as Tenant).id).eq('is_active', true).order('sort_order').order('created_at', { ascending: false });
      const ls = (l as Listing[]) || [];
      setListings(ls);
      if (ls.length) {
        const { data: o } = await supabase.from('listing_pricing_options').select('id, listing_id, name')
          .in('listing_id', ls.map(x => x.id)).eq('is_active', true).order('sort_order');
        setOptions((o as Option[]) || []);
      }
      const customerLink = `${window.location.origin}/r/${slug}?v=${encodeURIComponent(code)}`;
      QRCode.toDataURL(customerLink, { margin: 1, width: 360 }).then(setQr).catch(() => null);
      setLoading(false);
    })().catch(() => { setInvalid(true); setLoading(false); });
  }, [slug, code]);

  useEffect(() => {
    if (!tenant || listings.length === 0) return;
    let active = true;
    setLoadingDay(true);
    (async () => {
      const out: Record<string, string[]> = {};
      await Promise.all(listings.map(async (l) => {
        const times = new Set<string>();
        for (const o of options.filter(x => x.listing_id === l.id)) {
          const { data } = await supabase.rpc('get_public_availability', {
            p_tenant_slug: tenant.slug, p_listing_slug: l.slug, p_pricing_option_id: o.id, p_date: day,
          });
          for (const s of ((data?.slots || []) as Slot[])) if (s.start) times.add(String(s.start).slice(0, 5));
        }
        out[l.id] = Array.from(times).sort();
      }));
      if (active) { setFree(out); setLoadingDay(false); }
    })().catch(() => { if (active) setLoadingDay(false); });
    return () => { active = false; };
  }, [tenant, listings, options, day]);

  if (loading) return <div className="flex min-h-screen items-center justify-center"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>;
  if (invalid || !tenant || !reseller) {
    return <div className="flex min-h-screen items-center justify-center p-6 text-center text-sm text-muted-foreground">{T('This link is not active. Ask the business for a new one.')}</div>;
  }

  const primary = tenant.primary_color || '#0d9488';
  const fmtDay = (d: Date, i: number) => i === 0 ? T('Today') : new Intl.DateTimeFormat(bookingLocale(), { weekday: 'short' }).format(d);

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="mx-auto max-w-xl px-4 py-5">
        <div className="mb-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {tenant.logo_url ? <img src={tenant.logo_url} alt="" className="h-9 w-9 rounded-lg object-cover" /> : <Ship className="h-7 w-7" style={{ color: primary }} />}
            <div className="min-w-0">
              <p className="truncate text-base font-semibold text-gray-900">{tenant.name}</p>
              <p className="truncate text-xs text-gray-500">{T('Availability')} · {reseller.name}</p>
            </div>
          </div>
          <BookingLanguageToggle />
        </div>

        <div className="mb-4 flex gap-2 overflow-x-auto pb-1">
          {days.map((d, i) => {
            const v = ymd(d); const on = v === day;
            return (
              <button key={v} onClick={() => setDay(v)}
                className={`min-w-[56px] rounded-xl border px-2 py-2 text-center text-xs ${on ? 'font-semibold text-white' : 'border-gray-200 bg-white text-gray-600'}`}
                style={on ? { backgroundColor: primary, borderColor: primary } : undefined}>
                <span className="block capitalize">{fmtDay(d, i)}</span>
                <span className="block text-sm">{d.getDate()}</span>
              </button>
            );
          })}
        </div>

        <div className="divide-y divide-gray-100 rounded-2xl border border-gray-200 bg-white">
          {listings.map(l => {
            const times = free[l.id] || [];
            return (
              <div key={l.id} className="px-4 py-3">
                <div className="flex items-baseline justify-between gap-2">
                  <p className="text-sm font-semibold text-gray-900">{l.name}</p>
                  {l.capacity ? <p className="text-xs text-gray-400">{T('Up to')} {l.capacity}</p> : null}
                </div>
                {loadingDay ? (
                  <p className="mt-1.5 text-xs text-gray-400">…</p>
                ) : times.length ? (
                  <>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {times.map(t => {
                      const on = picked?.listing.id === l.id && picked.time === t;
                      return (
                        <button key={t} onClick={() => pick(l, t)} className="rounded-lg border px-2 py-1 text-xs font-medium"
                          style={on ? { backgroundColor: primary, borderColor: primary, color: '#fff' } : { borderColor: primary, color: primary }}>{t}</button>
                      );
                    })}
                  </div>
                  {picked?.listing.id === l.id && (
                    <div className="mt-3 rounded-xl border border-gray-200 bg-gray-50 p-3 text-center">
                      <p className="text-xs font-semibold text-gray-800">{l.name} · {day} · {picked.time}</p>
                      <p className="mt-0.5 text-xs text-gray-500">{T('The customer scans it, picks the package and pays.')}</p>
                      {picked.qr && <img src={picked.qr} alt="QR" className="mx-auto mt-2 h-48 w-48" />}
                    </div>
                  )}
                  </>
                ) : (
                  <p className="mt-1.5 text-xs text-gray-400">{T('Fully booked')}</p>
                )}
              </div>
            );
          })}
        </div>

        <div className="mt-5 rounded-2xl border border-gray-200 bg-white p-4 text-center">
          <p className="flex items-center justify-center gap-1.5 text-sm font-semibold text-gray-900"><QrCode className="h-4 w-4" />{T('Your QR for customers')}</p>
          <p className="mt-1 text-xs text-gray-500">{T('The customer scans it, chooses and pays on their own phone.')}</p>
          {qr ? <img src={qr} alt="QR" className="mx-auto mt-3 h-56 w-56" /> : <Loader2 className="mx-auto mt-3 h-6 w-6 animate-spin text-gray-300" />}
        </div>

        <div className="mt-6"><PoweredByOperan tenantSlug={tenant.slug} /></div>
      </div>
    </div>
  );
}
