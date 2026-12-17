'use client';

import { useEffect, useState, useCallback } from 'react';
import { getResellerCode } from '@/lib/reseller-ref';
import {
  Loader2, Calendar, Clock, Check, ArrowLeft, ArrowRight,
  AlertCircle, Info, Users,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { supabase } from '@/lib/supabase';
import { formatCurrency } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useEmbedPostMessage } from '@/hooks/use-embed-postmessage';
import { T, bookingLocale, useBookingLang } from '@/lib/booking-i18n';
import { BookingLanguageToggle } from '@/components/booking/language-toggle';

function formatTimezoneLabel(tz: string): string {
  try {
    const parts = Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'long' }).formatToParts(new Date());
    const tzName = parts.find(p => p.type === 'timeZoneName')?.value;
    if (tzName) return tzName;
  } catch {}
  return tz.replace(/_/g, ' ').split('/').pop() || tz;
}

export type BookingTenant = {
  id: string; name: string; slug: string;
  primary_color: string; secondary_color: string;
  logo_url: string | null;
  phone: string | null;
};

export type BookingListing = {
  id: string; name: string; slug: string;
  short_description: string | null; full_description: string | null;
  photos: string[]; capacity: number; minimum_guests: number;
  booking_mode: string;
  currency: string; timezone: string; location: string | null;
  boat_type: string | null; year: number | null; amenities: string[];
  payment_mode: string; deposit_type: string; deposit_percentage: number;
  hold_duration_minutes: number; tax_percentage: number;
  cancellation_policy_text: string | null;
  customer_instructions: string | null;
  meeting_instructions: string | null;
  online_booking_enabled: boolean;
  instant_booking: boolean; requires_approval: boolean;
  maximum_advance_days: number;
  minimum_notice_hours: number;
  captain_fee_enabled: boolean;
  captain_fee_amount: number;
  captain_fee_type: string;
  fuel_included: boolean;
  fuel_estimate: number;
  security_deposit_enabled: boolean;
  security_deposit_amount: number;
};

export type BookingPricingOption = {
  id: string; name: string; duration_minutes: number;
  base_price: number; pricing_type: string;
  minimum_guests: number | null; maximum_guests: number | null;
  included_guests: number; price_per_additional_guest: number;
  start_time_restriction: string | null;
};

type Slot = { start: string; start_utc: string; end: string; end_utc: string; remaining_seats?: number; total_capacity?: number };

type PriceBreakdown = {
  base_amount: number; guest_adjustment: number; subtotal_amount: number;
  service_fee_amount: number; tax_amount: number; total_amount: number;
  deposit_amount: number; amount_due_now: number; balance_due: number;
  booking_fee_amount?: number;
  currency: string; pricing_option_name: string; duration_minutes: number;
  payment_mode: string; deposit_type: string; deposit_percentage: number;
  balance_due_timing: string;
};

type BookingStep = 'pick' | 'package' | 'datetime' | 'details' | 'review' | 'success';

export type BookingResult = {
  booking_reference: string;
  booking_status: string;
  expires_at: string;
  reservation_id?: string;
};


// Rate limits are per visitor (a random id kept in this browser), not shared by everyone.
function visitorId(): string {
  try {
    let id = window.localStorage.getItem('operan_visitor_id');
    if (!id) { id = `v_${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`; window.localStorage.setItem('operan_visitor_id', id); }
    return id;
  } catch { return 'public'; }
}

export function BookingFlow({
  tenant,
  listing,
  pricingOptions,
  isEmbed,
  onBookingComplete,
}: {
  tenant: BookingTenant;
  listing: BookingListing;
  pricingOptions: BookingPricingOption[];
  isEmbed: boolean;
  onBookingComplete?: (result: BookingResult) => void;
}) {
  const lang = useBookingLang(); // re-render on EN/ES switch
  const { sendStepChanged, sendBookingCompleted } = useEmbedPostMessage(isEmbed);

  // Date first (like the best booking widgets): calendar → times of every package that day
  const [step, setStep] = useState<BookingStep>(pricingOptions.length > 0 ? 'pick' : 'package');
  // A reseller's QR for one departure opens the boat on that day (?date=YYYY-MM-DD).
  const [pickDate, setPickDate] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    const d = new URLSearchParams(window.location.search).get('date') || '';
    return /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= new Date().toISOString().slice(0, 10) ? d : '';
  });
  const [pickSlots, setPickSlots] = useState<Record<string, Slot[]>>({});
  const [loadingPick, setLoadingPick] = useState(false);
  const [pickAvailability, setPickAvailability] = useState<Record<string, boolean>>({});
  const [selectedOption, setSelectedOption] = useState<BookingPricingOption | null>(null);
  const [guestCount, setGuestCount] = useState(1);
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [slots, setSlots] = useState<Slot[]>([]);
  const [selectedSlot, setSelectedSlot] = useState<Slot | null>(null);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [price, setPrice] = useState<PriceBreakdown | null>(null);
  const [loadingPrice, setLoadingPrice] = useState(false);
  const [customer, setCustomer] = useState({ name: '', email: '', phone: '', notes: '' });
  const [honeypot, setHoneypot] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [rateLimited, setRateLimited] = useState(false);
  const [tenantCanAcceptPayments, setTenantCanAcceptPayments] = useState(false);
  const [bookingResult, setBookingResult] = useState<BookingResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const d = pickDate ? new Date(`${pickDate}T12:00:00`) : new Date();
    return { year: d.getFullYear(), month: d.getMonth() };
  });
  const [monthAvailability, setMonthAvailability] = useState<Record<string, boolean>>({});
  const [loadingMonth, setLoadingMonth] = useState(false);

  // Check payment capability
  useEffect(() => {
    (async () => {
      // Server-side check: the public page must not read tenant_integrations (it holds Stripe tokens).
      const { data: canPay } = await supabase.rpc('tenant_can_accept_payments', { p_tenant_id: tenant.id });
      setTenantCanAcceptPayments(canPay === true);
    })();
  }, [tenant.id]);

  // Notify parent of step changes
  const goToStep = useCallback((newStep: BookingStep) => {
    setStep(newStep);
    sendStepChanged(newStep);
  }, [sendStepChanged]);

  // Load slots when date changes
  useEffect(() => {
    if (step !== 'datetime') return;
    if (!selectedDate || !selectedOption || !tenant || !listing) return;
    setLoadingSlots(true);
    setSelectedSlot(null);
    supabase.rpc('check_rate_limit', {
      p_identifier: visitorId(),
      p_endpoint: '/availability',
      p_max_requests: 30,
      p_window_minutes: 1,
    }).then(({ data: rlData }) => {
      if (rlData && !rlData.allowed) { setRateLimited(true); setLoadingSlots(false); return; }
      setRateLimited(false);
      supabase.rpc('get_public_availability', {
        p_tenant_slug: tenant.slug,
        p_listing_slug: listing.slug,
        p_pricing_option_id: selectedOption.id,
        p_date: selectedDate,
      }).then(({ data }) => {
        const slotsData = data?.slots || [];
        setSlots(slotsData);
        setLoadingSlots(false);
      });
    });
  }, [step, selectedDate, selectedOption, tenant, listing]);

  // Date-first: which days have any departure (any package) this month
  useEffect(() => {
    if (step !== 'pick' || pricingOptions.length === 0) return;
    const { year, month } = calendarMonth;
    const last = new Date(year, month + 1, 0).getDate();
    const now0 = new Date(); now0.setHours(0, 0, 0, 0);
    const maxD = new Date(); maxD.setDate(maxD.getDate() + (listing.maximum_advance_days || 365));
    const dates: string[] = [];
    for (let day = 1; day <= last; day++) {
      const d = new Date(year, month, day);
      if (d >= now0 && d <= maxD) dates.push(`${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`);
    }
    let active = true;
    setPickAvailability({});
    (async () => {
      const avail: Record<string, boolean> = {};
      for (let i = 0; i < dates.length; i += 5) {
        if (!active) return;
        const batch = dates.slice(i, i + 5);
        const res = await Promise.all(batch.map(async (dateStr) => {
          for (const opt of pricingOptions) {
            const { data } = await supabase.rpc('get_public_availability', {
              p_tenant_slug: tenant.slug, p_listing_slug: listing.slug, p_pricing_option_id: opt.id, p_date: dateStr,
            });
            if ((data?.slots?.length || 0) > 0) return { dateStr, ok: true };
          }
          return { dateStr, ok: false };
        }));
        for (const r of res) avail[r.dateStr] = r.ok;
        if (active) setPickAvailability({ ...avail });
      }
    })().catch(() => null);
    return () => { active = false; };
  }, [step, calendarMonth, pricingOptions, tenant, listing]);

  // Date-first: times of every package for the chosen day
  useEffect(() => {
    if (step !== 'pick' || !pickDate) return;
    let active = true;
    setLoadingPick(true);
    Promise.all(pricingOptions.map(opt =>
      supabase.rpc('get_public_availability', {
        p_tenant_slug: tenant.slug, p_listing_slug: listing.slug, p_pricing_option_id: opt.id, p_date: pickDate,
      }).then(({ data }) => [opt.id, (data?.slots || []) as Slot[]] as const)
    )).then(entries => {
      if (!active) return;
      setPickSlots(Object.fromEntries(entries));
      setLoadingPick(false);
    }).catch(() => setLoadingPick(false));
    return () => { active = false; };
  }, [step, pickDate, pricingOptions, tenant, listing]);

  function choosePick(opt: BookingPricingOption, slot: Slot) {
    setSelectedOption(opt);
    setGuestCount(Math.max(opt.minimum_guests || 1, listing.minimum_guests));
    setSelectedDate(pickDate);
    setSelectedSlot(slot);
    goToStep('package');
  }

  // Prefetch month availability
  useEffect(() => {
    if (!selectedOption || !tenant || !listing) return;
    setLoadingMonth(true);
    const year = calendarMonth.year;
    const month = calendarMonth.month;
    const lastDayOfMonth = new Date(year, month + 1, 0).getDate();
    const now = new Date(); now.setHours(0, 0, 0, 0);
    const maxAdv = listing.maximum_advance_days || 365;
    const maxD = new Date(); maxD.setDate(maxD.getDate() + maxAdv);

    const datesToCheck: string[] = [];
    for (let day = 1; day <= lastDayOfMonth; day++) {
      const d = new Date(year, month, day);
      if (d >= now && d <= maxD) {
        datesToCheck.push(d.toISOString().split('T')[0]);
      }
    }

    if (datesToCheck.length === 0) {
      setMonthAvailability({});
      setLoadingMonth(false);
      return;
    }

    let active = true;
    (async () => {
      const avail: Record<string, boolean> = {};
      const batchSize = 5;
      for (let i = 0; i < datesToCheck.length; i += batchSize) {
        if (!active) return;
        const batch = datesToCheck.slice(i, i + batchSize);
        const results = await Promise.all(
          batch.map(dateStr =>
            supabase.rpc('get_public_availability', {
              p_tenant_slug: tenant.slug,
              p_listing_slug: listing.slug,
              p_pricing_option_id: selectedOption.id,
              p_date: dateStr,
            }).then(({ data }) => ({ date: dateStr, hasSlots: (data?.slots?.length || 0) > 0 }))
          )
        );
        for (const r of results) avail[r.date] = r.hasSlots;
        setMonthAvailability({ ...avail });
      }
      setLoadingMonth(false);
    })().catch(() => setLoadingMonth(false));
    return () => { active = false; };
  }, [calendarMonth, selectedOption, tenant, listing]);

  // Calculate price
  useEffect(() => {
    if (!selectedOption || !listing) return;
    setLoadingPrice(true);
    supabase.rpc('check_rate_limit', {
      p_identifier: visitorId(),
      p_endpoint: '/price-calc',
      p_max_requests: 30,
      p_window_minutes: 1,
    }).then(({ data: rlData }) => {
      if (rlData && !rlData.allowed) { setPrice(null); setLoadingPrice(false); return; }
      supabase.rpc('calculate_booking_price', {
        p_listing_id: listing.id,
        p_pricing_option_id: selectedOption.id,
        p_guest_count: guestCount,
      }).then(({ data }) => {
        setPrice(data as PriceBreakdown);
        setLoadingPrice(false);
      });
    });
  }, [selectedOption, guestCount, listing]);

  async function submitBooking() {
    if (!listing || !selectedOption || !selectedSlot || !tenant) return;
    setSubmitting(true);
    setError(null);
    if (honeypot) { setSubmitting(false); return; }

    const { data: rlData } = await supabase.rpc('check_rate_limit', {
      p_identifier: visitorId(),
      p_endpoint: '/booking-submit',
      p_max_requests: 6,
      p_window_minutes: 10,
    });
    if (rlData && !rlData.allowed) {
      setError(T('Too many booking attempts. Please try again later.'));
      setSubmitting(false);
      return;
    }

    const { data, error: rpcError } = await supabase.rpc('create_public_booking_hold', {
      p_tenant_id: tenant.id,
      p_listing_id: listing.id,
      p_pricing_option_id: selectedOption.id,
      p_client_name: customer.name,
      p_start_at: selectedSlot.start_utc,
      p_guest_count: guestCount,
      p_client_email: customer.email || null,
      p_client_phone: customer.phone || null,
      p_notes: customer.notes || null,
    });

    if (rpcError) { setError(rpcError.message); setSubmitting(false); return; }
    const result = data as { error?: string; booking_reference?: string; booking_status?: string; expires_at?: string; reservation_id?: string };
    if (result?.error) { setError(result.error); setSubmitting(false); return; }

    const booking: BookingResult = {
      booking_reference: result.booking_reference || '',
      booking_status: result.booking_status || '',
      expires_at: result.expires_at || '',
      reservation_id: result.reservation_id,
    };
    setBookingResult(booking);

    // If awaiting payment and tenant can accept payments, redirect to checkout
    if (result.booking_status === 'awaiting_payment' && tenantCanAcceptPayments && result.reservation_id) {
      try {
        const { data: tokenData, error: tokenError } = await supabase.rpc('create_booking_access_token', {
          p_reservation_id: result.reservation_id,
        });
        if (tokenError) {
          console.error('[BookingFlow] Token creation failed:', tokenError);
          throw new Error(tokenError.message);
        }
        const accessToken = (tokenData as { token?: string; error?: string })?.token || '';
        const tokenErr = (tokenData as { error?: string })?.error;
        if (tokenErr || !accessToken) {
          console.error('[BookingFlow] Token RPC returned error:', tokenErr);
          throw new Error(tokenErr || 'No token returned');
        }

        const checkoutResponse = await fetch('/api/create-checkout', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            reservation_id: result.reservation_id,
            booking_reference: result.booking_reference,
            access_token: accessToken,
            lang,
            reseller_code: getResellerCode(tenant.slug) || undefined,
          }),
        });
        const checkoutData = await checkoutResponse.json();
        if (checkoutData.checkout_url) {
          window.location.href = checkoutData.checkout_url;
          return;
        }
        console.error('[BookingFlow] Checkout API error:', checkoutData);
        setError(checkoutData.error || T('Payment redirect failed. Please try again.'));
        setSubmitting(false);
        return;
      } catch (err) {
        console.error('[BookingFlow] Checkout redirect failed:', err);
        setError(T('Payment setup failed. Please try again or contact the business.'));
        setSubmitting(false);
        return;
      }
    }

    // Notify parent of completion (safe values only)
    sendBookingCompleted(
      result.reservation_id || '',
      result.booking_status || '',
      result.booking_reference || '',
    );
    onBookingComplete?.(booking);
    goToStep('success');
    setSubmitting(false);
  }

  const primary = tenant.primary_color || '#0d9488';

  // Calendar
  const firstDay = new Date(calendarMonth.year, calendarMonth.month, 1);
  const lastDay = new Date(calendarMonth.year, calendarMonth.month + 1, 0);
  const daysInMonth = lastDay.getDate();
  const startWeekday = firstDay.getDay();
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const maxAdvance = listing.maximum_advance_days || 365;
  const maxDate = new Date(); maxDate.setDate(maxDate.getDate() + maxAdvance);

  function isDateAvailable(d: Date): boolean {
    if (d < today) return false;
    if (d > maxDate) return false;
    const dStr = d.toISOString().split('T')[0];
    if (Object.keys(monthAvailability).length > 0 && monthAvailability[dStr] === false) return false;
    return true;
  }

  // Success step
  if (step === 'success' && bookingResult) {
    return (
      <div className={cn('p-6 text-center', isEmbed && 'p-4')}>
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full" style={{ backgroundColor: `${primary}15` }}>
          <Check className="h-8 w-8" style={{ color: primary }} />
        </div>
        <h3 className="mt-4 text-lg font-bold text-foreground">
          {bookingResult.booking_status === 'pending' ? T('Request Submitted!') : T('Booking Held!')}
        </h3>
        <p className="mt-1 text-sm text-muted-foreground">
          {bookingResult.booking_status === 'pending'
            ? T('We will review your request and get back to you soon.')
            : `Your booking is held for ${listing.hold_duration_minutes} minutes. Complete payment to confirm.`}
        </p>
        <div className="mt-4 rounded-lg bg-secondary px-4 py-3">
          <p className="text-xs text-muted-foreground">{T("Booking Reference")}</p>
          <p className="text-lg font-bold text-foreground">{bookingResult.booking_reference}</p>
        </div>
        {!isEmbed && (
          <a href={`/r/${tenant.slug}`} className="mt-4 inline-flex items-center gap-1.5 text-sm hover:underline" style={{ color: primary }}>
            <ArrowLeft className="h-4 w-4" /> {T("Back to listings")}
          </a>
        )}
      </div>
    );
  }

  return (
    <div className={cn('space-y-4', isEmbed ? 'p-4' : 'p-5')}>
      {/* Step: Date first — calendar + every package's times that day */}
      {step === 'pick' && (
        <>
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-base font-bold text-foreground">{T('Choose a date')}</h3>
            <BookingLanguageToggle />
          </div>
          <div className={cn('grid gap-5', isEmbed && 'md:grid-cols-[minmax(0,320px)_1fr]')}>
            <div className="rounded-xl border border-border p-3">
              <div className="flex items-center justify-between mb-2">
                <button onClick={() => setCalendarMonth(m => m.month === 0 ? { year: m.year - 1, month: 11 } : { ...m, month: m.month - 1 })} className="p-1 text-muted-foreground hover:text-foreground" aria-label="Previous month"><ArrowLeft className="h-4 w-4" /></button>
                <span className="text-sm font-semibold text-foreground capitalize">{firstDay.toLocaleDateString(bookingLocale(), { month: 'long', year: 'numeric' })}</span>
                <button onClick={() => setCalendarMonth(m => m.month === 11 ? { year: m.year + 1, month: 0 } : { ...m, month: m.month + 1 })} className="p-1 text-muted-foreground hover:text-foreground" aria-label="Next month"><ArrowRight className="h-4 w-4" /></button>
              </div>
              <div className="grid grid-cols-7 gap-1 text-center">
                {(lang === 'es' ? ['D', 'L', 'M', 'X', 'J', 'V', 'S'] : ['S', 'M', 'T', 'W', 'T', 'F', 'S']).map((d, i) => <div key={i} className="text-[10px] text-muted-foreground py-1">{d}</div>)}
                {Array.from({ length: startWeekday }).map((_, i) => <div key={`e${i}`} />)}
                {Array.from({ length: daysInMonth }).map((_, i) => {
                  const dayNum = i + 1;
                  const d = new Date(calendarMonth.year, calendarMonth.month, dayNum);
                  const dStr = `${calendarMonth.year}-${String(calendarMonth.month + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
                  const inRange = d >= today && d <= maxDate;
                  const known = dStr in pickAvailability;
                  const available = inRange && (!known || pickAvailability[dStr]);
                  const selected = pickDate === dStr;
                  return (
                    <button key={dayNum} disabled={!available} onClick={() => setPickDate(dStr)}
                      className={cn('aspect-square rounded-lg text-sm font-semibold transition-all',
                        selected ? 'text-white shadow-sm' : available && known ? 'text-white hover:opacity-90' : available ? 'text-foreground hover:bg-secondary' : 'text-muted-foreground/30 cursor-not-allowed')}
                      style={selected ? { backgroundColor: '#0f172a' } : available && known ? { backgroundColor: primary } : {}}>
                      {dayNum}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="min-w-0">
              {!pickDate ? (
                <p className="text-sm text-muted-foreground py-6">{T('Pick a day to see the available times.')}</p>
              ) : (
                <>
                  <p className="text-base font-semibold text-foreground capitalize mb-3">
                    {new Date(`${pickDate}T12:00:00`).toLocaleDateString(bookingLocale(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
                  </p>
                  {loadingPick ? (
                    <div className="flex justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
                  ) : (
                    <div className="space-y-3">
                      {pricingOptions.map(opt => {
                        const times = pickSlots[opt.id] || [];
                        return (
                          <div key={opt.id} className="rounded-xl border border-border p-3">
                            <div className="flex items-baseline justify-between gap-2">
                              <span className="text-sm font-semibold text-foreground">{opt.name}</span>
                              <span className="text-sm font-bold text-foreground">{formatCurrency(opt.base_price, listing.currency)}</span>
                            </div>
                            <div className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                              <Clock className="h-3 w-3" /> {Math.floor(opt.duration_minutes / 60)}h {opt.duration_minutes % 60 > 0 ? `${opt.duration_minutes % 60}m` : ''}
                              {opt.pricing_type === 'per_person' && <span>· {T('per person')}</span>}
                            </div>
                            {times.length === 0 ? (
                              <p className="mt-2 text-xs text-muted-foreground">{T('No available times for this date.')}</p>
                            ) : (
                              <div className="mt-2 flex flex-wrap gap-2">
                                {times.map((slot, i) => (
                                  <button key={i} onClick={() => choosePick(opt, slot)}
                                    className="rounded-lg border px-3 py-1.5 text-sm font-semibold transition-all hover:text-white"
                                    style={{ borderColor: primary, color: primary }}
                                    onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = primary; e.currentTarget.style.color = '#fff'; }}
                                    onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = ''; e.currentTarget.style.color = primary; }}>
                                    {slot.start}
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </>
      )}

      {/* Step: Package selection */}
      {step === 'package' && (
        <>
          {selectedSlot && selectedOption ? (
            <div className="flex items-start justify-between gap-3 rounded-xl border border-border p-3">
              <div>
                <p className="text-sm font-semibold text-foreground">{selectedOption.name}</p>
                <p className="text-xs text-muted-foreground capitalize">
                  {new Date(`${selectedDate}T12:00:00`).toLocaleDateString(bookingLocale(), { weekday: 'long', day: 'numeric', month: 'long' })} · {selectedSlot.start} – {selectedSlot.end}
                </p>
              </div>
              <button onClick={() => { setSelectedSlot(null); goToStep('pick'); }} className="text-xs font-medium hover:underline shrink-0" style={{ color: primary }}>{T('Change')}</button>
            </div>
          ) : (
          <div className="flex items-center justify-between gap-2"><h3 className="text-base font-bold text-foreground">{T("Choose Your Charter")}</h3><BookingLanguageToggle /></div>
          )}
          {selectedSlot && selectedOption ? null : pricingOptions.length === 0 ? (
            <p className="text-sm text-muted-foreground">{T("No booking options available for this listing.")}</p>
          ) : (
            <div className="space-y-2">
              {pricingOptions.map(opt => (
                <button key={opt.id}
                  onClick={() => { setSelectedOption(opt); setGuestCount(Math.max(opt.minimum_guests || 1, listing.minimum_guests)); }}
                  className={cn('w-full rounded-xl border-2 p-3 text-left transition-all',
                    selectedOption?.id === opt.id ? 'bg-opacity-5' : 'border-border hover:border-opacity-40')}
                  style={selectedOption?.id === opt.id ? { borderColor: primary, backgroundColor: `${primary}0D` } : {}}>
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-foreground">{opt.name}</span>
                    <span className="text-sm font-bold text-foreground">{formatCurrency(opt.base_price, listing.currency)}</span>
                  </div>
                  <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                    <Clock className="h-3 w-3" /> {Math.floor(opt.duration_minutes / 60)}h {opt.duration_minutes % 60 > 0 ? `${opt.duration_minutes % 60}m` : ''}
                    {opt.pricing_type === 'per_person' && <span>· {T("per person")}</span>}
                  </div>
                </button>
              ))}
            </div>
          )}
          {selectedOption && (
            <>
              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-muted-foreground">{T("Guests")}</Label>
                {(() => {
                  const isShared = listing.booking_mode === 'shared';
                  const maxGuests = isShared && selectedSlot?.remaining_seats != null
                    ? Math.min(listing.capacity, selectedSlot.remaining_seats)
                    : listing.capacity;
                  return (
                    <div className="flex items-center gap-3">
                      <Button size="sm" variant="outline" onClick={() => setGuestCount(Math.max(selectedOption.minimum_guests || listing.minimum_guests, guestCount - 1))} className="border-border bg-card">-</Button>
                      <span className="text-lg font-bold text-foreground w-8 text-center">{guestCount}</span>
                      <Button size="sm" variant="outline" onClick={() => setGuestCount(Math.min(maxGuests, guestCount + 1))} className="border-border bg-card">+</Button>
                      <span className="text-xs text-muted-foreground ml-1">
                        {isShared && selectedSlot?.remaining_seats != null
                          ? `${selectedSlot.remaining_seats} seats left`
                          : `Max ${listing.capacity}`}
                      </span>
                    </div>
                  );
                })()}
              </div>
              {price && !loadingPrice && (
                <div className="rounded-lg bg-secondary/50 p-3 space-y-1 text-xs">
                  <div className="flex justify-between"><span className="text-muted-foreground">{T("Base")}</span><span className="font-medium text-foreground">{formatCurrency(price.base_amount, price.currency)}</span></div>
                  {price.guest_adjustment > 0 && <div className="flex justify-between"><span className="text-muted-foreground">{T("Additional guests")}</span><span className="font-medium text-foreground">{formatCurrency(price.guest_adjustment, price.currency)}</span></div>}
                  {price.service_fee_amount > 0 && <div className="flex justify-between"><span className="text-muted-foreground">{T("Service fee")}</span><span className="font-medium text-foreground">{formatCurrency(price.service_fee_amount, price.currency)}</span></div>}
                  {price.tax_amount > 0 && <div className="flex justify-between"><span className="text-muted-foreground">{T("Tax")}</span><span className="font-medium text-foreground">{formatCurrency(price.tax_amount, price.currency)}</span></div>}
                  {listing.captain_fee_enabled && listing.captain_fee_amount > 0 && (() => {
                    const hours = selectedOption!.duration_minutes / 60;
                    const captainTotal = listing.captain_fee_type === 'per_hour' ? listing.captain_fee_amount * hours : listing.captain_fee_amount;
                    return <div className="flex justify-between"><span className="text-muted-foreground">{T("Captain fee")}{listing.captain_fee_type === 'per_hour' ? ` (${hours}h)` : ''}</span><span className="font-medium text-foreground">{formatCurrency(captainTotal, price.currency)}</span></div>;
                  })()}
                  {!listing.fuel_included && listing.fuel_estimate > 0 && (() => {
                    const hours = selectedOption!.duration_minutes / 60;
                    return <div className="flex justify-between"><span className="text-muted-foreground">{T("Fuel (est.")} {hours}h)</span><span className="font-medium text-foreground">{formatCurrency(listing.fuel_estimate * hours, price.currency)}</span></div>;
                  })()}
                  {(() => {
                    const hours = selectedOption!.duration_minutes / 60;
                    const captainTotal = listing.captain_fee_enabled ? (listing.captain_fee_type === 'per_hour' ? listing.captain_fee_amount * hours : listing.captain_fee_amount) : 0;
                    const fuelTotal = !listing.fuel_included ? listing.fuel_estimate * hours : 0;
                    const bookingFee = Number(price.booking_fee_amount || 0);
                    const grandTotal = price.total_amount + captainTotal + fuelTotal + bookingFee;
                    const balanceDue = grandTotal - price.deposit_amount - bookingFee;
                    return <>
                      {bookingFee > 0 && <div className="flex justify-between"><span className="text-muted-foreground">{T("Booking fee")}</span><span className="font-medium text-foreground">{formatCurrency(bookingFee, price.currency)}</span></div>}
                      <div className="flex justify-between border-t border-border pt-1"><span className="font-semibold text-foreground">{T("Total")}</span><span className="font-bold text-foreground">{formatCurrency(grandTotal, price.currency)}</span></div>
                      {price.deposit_amount > 0 && (
                        <div className="flex justify-between"><span className="font-medium" style={{ color: primary }}>{T("Due now")}</span><span className="font-bold" style={{ color: primary }}>{formatCurrency(price.deposit_amount + bookingFee, price.currency)}</span></div>
                      )}
                      {balanceDue > 0 && <div className="flex justify-between"><span className="text-muted-foreground">{T("Balance due")}</span><span className="font-medium text-foreground">{formatCurrency(balanceDue, price.currency)}</span></div>}
                    </>;
                  })()}
                </div>
              )}
              <Button onClick={() => goToStep(selectedSlot ? 'details' : 'datetime')} className="w-full text-primary-foreground hover:opacity-90" style={{ backgroundColor: primary }}>
                {T("Continue")} <ArrowRight className="ml-2 h-4 w-4" />
              </Button>
            </>
          )}
        </>
      )}

      {/* Step: Date & Time */}
      {step === 'datetime' && (
        <>
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-foreground">{T("Select Date & Time")}</h3>
            <button onClick={() => goToStep('package')} className="text-xs text-muted-foreground hover:text-foreground"><ArrowLeft className="h-3.5 w-3.5 inline" /> {T("Back")}</button>
          </div>
          <div className="rounded-xl border border-border p-3">
            <div className="flex items-center justify-between mb-3">
              <button onClick={() => setCalendarMonth(m => m.month === 0 ? { year: m.year - 1, month: 11 } : { ...m, month: m.month - 1 })} className="p-1 text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" /></button>
              <span className="text-sm font-semibold text-foreground">{firstDay.toLocaleDateString(bookingLocale(), { month: 'long', year: 'numeric' })}</span>
              <button onClick={() => setCalendarMonth(m => m.month === 11 ? { year: m.year + 1, month: 0 } : { ...m, month: m.month + 1 })} className="p-1 text-muted-foreground hover:text-foreground"><ArrowRight className="h-4 w-4" /></button>
            </div>
            <div className="grid grid-cols-7 gap-1 text-center">
              {(lang === 'es' ? ['D', 'L', 'M', 'X', 'J', 'V', 'S'] : ['S', 'M', 'T', 'W', 'T', 'F', 'S']).map((d, i) => <div key={i} className="text-[10px] text-muted-foreground py-1">{d}</div>)}
              {Array.from({ length: startWeekday }).map((_, i) => <div key={`e${i}`} />)}
              {Array.from({ length: daysInMonth }).map((_, i) => {
                const dayNum = i + 1;
                const d = new Date(calendarMonth.year, calendarMonth.month, dayNum);
                const dStr = d.toISOString().split('T')[0];
                const available = isDateAvailable(d);
                const selected = selectedDate === dStr;
                return (
                  <button key={dayNum} disabled={!available} onClick={() => setSelectedDate(dStr)}
                    className={cn('aspect-square rounded-lg text-xs font-medium transition-all',
                      selected ? 'text-white shadow-sm' : available ? 'text-foreground hover:bg-secondary' : 'text-muted-foreground/30 cursor-not-allowed line-through')}
                    style={selected ? { backgroundColor: primary } : {}}>
                    {dayNum}
                  </button>
                );
              })}
            </div>
            {loadingMonth && (
              <div className="flex items-center justify-center py-1">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
              </div>
            )}
          </div>
          {rateLimited && <p className="text-xs text-warning">{T("Too many requests. Please slow down.")}</p>}
          {selectedDate && (
            <div className="space-y-2">
              <Label className="text-xs font-medium text-muted-foreground">{T("Available Times")}</Label>
              {loadingSlots ? (
                <div className="flex items-center justify-center py-4"><Loader2 className="h-5 w-5 animate-spin" style={{ color: primary }} /></div>
              ) : slots.length === 0 ? (
                <p className="text-xs text-muted-foreground py-4 text-center">{T("No available times for this date.")}</p>
              ) : (
                <div className="grid grid-cols-3 gap-2">
                  {slots.map((slot, i) => {
                    const isShared = listing.booking_mode === 'shared';
                    const seatsLeft = slot.remaining_seats;
                    const tooFew = isShared && seatsLeft != null && seatsLeft < guestCount;
                    return (
                      <button key={i} onClick={() => { if (!tooFew) setSelectedSlot(slot); }}
                        className={cn('rounded-lg border-2 py-2 text-sm font-medium transition-all',
                          tooFew ? 'border-border text-muted-foreground opacity-50 cursor-not-allowed' :
                          selectedSlot?.start === slot.start ? 'bg-opacity-5' : 'border-border text-foreground hover:border-opacity-40')}
                        style={selectedSlot?.start === slot.start && !tooFew ? { borderColor: primary, color: primary, backgroundColor: `${primary}0D` } : {}}
                        disabled={tooFew}>
                        <span>{slot.start}</span>
                        {isShared && seatsLeft != null && (
                          <span className={cn('block text-[10px]', seatsLeft <= 3 ? 'text-orange-500' : 'text-muted-foreground')}>
                            {seatsLeft} {seatsLeft === 1 ? T('seat') : T('seats')}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
          {selectedSlot && (
            <Button onClick={() => goToStep('details')} className="w-full text-primary-foreground hover:opacity-90" style={{ backgroundColor: primary }}>
              {T("Continue")} <ArrowRight className="ml-2 h-4 w-4" />
            </Button>
          )}
        </>
      )}

      {/* Step: Customer Details */}
      {step === 'details' && (
        <>
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-foreground">{T("Your Details")}</h3>
            <button onClick={() => goToStep(step === 'details' ? 'package' : 'datetime')} className="text-xs text-muted-foreground hover:text-foreground"><ArrowLeft className="h-3.5 w-3.5 inline" /> {T("Back")}</button>
          </div>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-medium text-muted-foreground">{T("Full Name *")}</Label>
              <Input value={customer.name} onChange={(e) => setCustomer({ ...customer, name: e.target.value })} className="bg-card" placeholder="John Doe" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-medium text-muted-foreground">{T("Email")}</Label>
              <Input type="email" value={customer.email} onChange={(e) => setCustomer({ ...customer, email: e.target.value })} className="bg-card" placeholder="john@example.com" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-medium text-muted-foreground">{T("Phone")}</Label>
              <Input type="tel" value={customer.phone} onChange={(e) => setCustomer({ ...customer, phone: e.target.value })} className="bg-card" placeholder="+1 555-0100" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-medium text-muted-foreground">{T("Notes (optional)")}</Label>
              <Textarea value={customer.notes} onChange={(e) => setCustomer({ ...customer, notes: e.target.value })} rows={2} className="resize-none bg-card" placeholder={T("Special requests...")} />
            </div>
            <input type="text" value={honeypot} onChange={(e) => setHoneypot(e.target.value)} className="hidden" tabIndex={-1} autoComplete="off" />
          </div>
          <Button onClick={() => goToStep('review')} disabled={!customer.name.trim()} className="w-full text-primary-foreground hover:opacity-90" style={{ backgroundColor: primary }}>
            Review Booking <ArrowRight className="ml-2 h-4 w-4" />
          </Button>
        </>
      )}

      {/* Step: Review */}
      {step === 'review' && (
        <>
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-foreground">{T("Review & Confirm")}</h3>
            <button onClick={() => goToStep('details')} className="text-xs text-muted-foreground hover:text-foreground"><ArrowLeft className="h-3.5 w-3.5 inline" /> {T("Back")}</button>
          </div>
          <div className="space-y-2 rounded-xl bg-secondary/50 p-4 text-sm">
            <div className="flex justify-between"><span className="text-muted-foreground">{T("Charter")}</span><span className="font-medium text-foreground">{selectedOption?.name}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">{T("Date")}</span><span className="font-medium text-foreground">{selectedDate}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">{T("Time")}</span><span className="font-medium text-foreground">{selectedSlot?.start} - {selectedSlot?.end}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">{T("Guests")}</span><span className="font-medium text-foreground">{guestCount}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">{T("Name")}</span><span className="font-medium text-foreground">{customer.name}</span></div>
          </div>
          {price && (
            <div className="space-y-1 rounded-xl border border-border p-4 text-sm">
              <div className="flex justify-between"><span className="text-muted-foreground">{T("Base price")}</span><span className="font-medium text-foreground">{formatCurrency(price.total_amount, price.currency)}</span></div>
              {listing.captain_fee_enabled && listing.captain_fee_amount > 0 && (() => {
                const hours = selectedOption!.duration_minutes / 60;
                const captainTotal = listing.captain_fee_type === 'per_hour' ? listing.captain_fee_amount * hours : listing.captain_fee_amount;
                return <div className="flex justify-between"><span className="text-muted-foreground">{T("Captain fee")}{listing.captain_fee_type === 'per_hour' ? ` (${hours}h)` : ''}</span><span className="font-medium text-foreground">{formatCurrency(captainTotal, price.currency)}</span></div>;
              })()}
              {!listing.fuel_included && listing.fuel_estimate > 0 && (() => {
                const hours = selectedOption!.duration_minutes / 60;
                return <div className="flex justify-between"><span className="text-muted-foreground">{T("Fuel (est.")} {hours}h)</span><span className="font-medium text-foreground">{formatCurrency(listing.fuel_estimate * hours, price.currency)}</span></div>;
              })()}
              {(() => {
                const hours = selectedOption!.duration_minutes / 60;
                const captainTotal = listing.captain_fee_enabled ? (listing.captain_fee_type === 'per_hour' ? listing.captain_fee_amount * hours : listing.captain_fee_amount) : 0;
                const fuelTotal = !listing.fuel_included ? listing.fuel_estimate * hours : 0;
                const bookingFee = Number(price.booking_fee_amount || 0);
                    const grandTotal = price.total_amount + captainTotal + fuelTotal + bookingFee;
                const balanceDue = grandTotal - price.deposit_amount - bookingFee;
                return <>
                  {bookingFee > 0 && <div className="flex justify-between"><span className="text-muted-foreground">{T("Booking fee")}</span><span className="font-medium text-foreground">{formatCurrency(bookingFee, price.currency)}</span></div>}
                      <div className="flex justify-between border-t border-border pt-1"><span className="font-semibold text-foreground">{T("Total")}</span><span className="font-bold text-foreground">{formatCurrency(grandTotal, price.currency)}</span></div>
                  {price.deposit_amount > 0 ? (
                    <>
                      <div className="flex justify-between"><span className="font-medium" style={{ color: primary }}>{T("Due now")}</span><span className="font-bold" style={{ color: primary }}>{formatCurrency(price.deposit_amount + bookingFee, price.currency)}</span></div>
                      <div className="flex justify-between"><span className="text-muted-foreground">{T("Balance")}</span><span className="font-medium text-foreground">{formatCurrency(balanceDue, price.currency)}</span></div>
                    </>
                  ) : (
                    <p className="text-xs text-muted-foreground">{listing.payment_mode === 'request_only' ? T('No payment required — this is a request.') : T('No payment due at this time.')}</p>
                  )}
                </>;
              })()}
            </div>
          )}
          {listing.security_deposit_enabled && listing.security_deposit_amount > 0 && (
            <p className="text-xs text-muted-foreground flex items-start gap-1.5">
              <Info className="h-3.5 w-3.5 mt-0.5 shrink-0" />
              {T('A refundable security deposit of')} {formatCurrency(listing.security_deposit_amount, price?.currency || listing.currency)} {T('will be held on your card and released after the charter if no damages occur.')}
            </p>
          )}
          {listing.cancellation_policy_text && (
            <p className="text-xs text-muted-foreground flex items-start gap-1.5"><Info className="h-3.5 w-3.5 mt-0.5 shrink-0" />{listing.cancellation_policy_text}</p>
          )}
          {error && <p className="text-xs text-destructive">{error}</p>}
          {listing.payment_mode !== 'request_only' && !tenantCanAcceptPayments && price && price.amount_due_now > 0 && (
            <div className="rounded-lg border border-warning/20 bg-warning/10 p-3">
              <p className="text-xs text-warning flex items-start gap-1.5">
                <AlertCircle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                {T('Online payment is not available for this business yet. Your booking will be held as a request — they will contact you to arrange payment.')}
              </p>
            </div>
          )}
          <Button onClick={submitBooking} disabled={submitting} className="w-full text-primary-foreground hover:opacity-90" style={{ backgroundColor: primary }}>
            {submitting ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />{T('Processing...')}</> : listing.payment_mode === 'request_only' ? T('Submit Request') : (price && price.amount_due_now > 0 && !tenantCanAcceptPayments) ? T('Submit Request') : (tenantCanAcceptPayments && listing.payment_mode !== 'request_only' && listing.payment_mode !== 'pay_at_location') ? T('Pay & Reserve') : T('Hold My Booking')}
          </Button>
        </>
      )}
    </div>
  );
}
