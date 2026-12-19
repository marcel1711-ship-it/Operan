'use client';

import { D } from '@/lib/dashboard-i18n';
import { useEffect, useState, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import {
  CalendarDays, Search, Loader2, Filter, Users,
  Phone, Mail, Anchor, DollarSign,
  ChevronLeft, ChevronRight, Check, X, Clock, Globe, Trash2, AlertTriangle, Banknote, Link2, Copy, MessageCircle,
} from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { fetchReservationsByTenant, cancelReservation } from '@/lib/services/reservation-service';
import { appAlert, appPrompt } from '@/components/ui/app-dialog';
import { authFetch } from '@/lib/auth-fetch';
import { supabase } from '@/lib/supabase';
import { Button } from '@/components/ui/button';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { ReservationCalendar, type CalendarBlock } from '@/components/dashboard/reservation-calendar';
import { formatCurrency, formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import { getReservationStartDate, getReservationVessel } from '@/lib/reservation-utils';
import type { BookingStatus } from '@/lib/types';
import type { NormalizedReservation } from '@/lib/reservation-utils';

type ViewMode = 'list' | 'calendar' | 'departures';
const REFUND_LABEL: Record<string, string> = { refunded: 'Refunded', partially_refunded: 'Partly refunded', retained: 'No refund' };
const isRefundPending = (r: { booking_status: string; amount_paid: number; payment_status: string }) =>
  r.booking_status === 'cancelled' && Number(r.amount_paid) > 0 && !REFUND_LABEL[r.payment_status];

const SOURCE_LABEL: Record<string, string> = {
  public_booking: 'Online booking', online_booking: 'Online booking', public_request: 'Online request', manual: 'Manual', imported_ghl: 'Imported', timetree: 'External calendar',
};

type SourceFilter = 'all' | 'public_booking' | 'public_request' | 'manual' | 'imported_ghl' | 'timetree';

const PAGE_SIZE = 50;

const STATUS_COLORS: Record<BookingStatus, string> = {
  inquiry: 'bg-[rgba(99,119,255,0.10)] text-[var(--brand-primary)] border-primary/20',
  pending: 'bg-[rgba(251,191,36,0.12)] text-[#FCD34D] border-warning/20',
  awaiting_payment: 'bg-[rgba(251,191,36,0.12)] text-[#FCD34D] border-warning/20',
  confirmed: 'bg-[rgba(99,119,255,0.10)] text-[var(--brand-primary)] border-primary/30',
  in_progress: 'bg-violet-50 text-violet-600 border-violet-200',
  completed: 'bg-[rgba(74,222,128,0.12)] text-[#86EFAC] border-success/20',
  cancelled: 'bg-[rgba(251,113,133,0.12)] text-[#FB7185] border-destructive/20',
  expired: 'bg-secondary/30 text-muted-foreground border-border',
  no_show: 'bg-[rgba(251,113,133,0.12)] text-[#FB7185] border-destructive/20',
};

export default function ReservationsPage() {
  const router = useRouter();
  const { user, role, tenant, loading: authLoading } = useAuth();
  const [reservations, setReservations] = useState<NormalizedReservation[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<ViewMode>(() => {
    if (typeof window === 'undefined') return 'list';
    const v = new URLSearchParams(window.location.search).get('view');
    return v === 'calendar' || v === 'departures' ? v : 'list';
  });
  // Nautium tabs (Calendar / Bookings / Departures) change the view without reloading.
  useEffect(() => {
    function onNav(e: Event) {
      const path = String((e as CustomEvent).detail || '');
      if (!path.startsWith('/reservations')) return;
      const v = new URLSearchParams(path.split('?')[1] || '').get('view');
      setView(v === 'calendar' || v === 'departures' ? v : 'list');
    }
    window.addEventListener('shell-navigate', onNav);
    return () => window.removeEventListener('shell-navigate', onNav);
  }, []);
  const [nautiumBlocks, setNautiumBlocks] = useState<CalendarBlock[]>([]);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [page, setPage] = useState(0);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(0);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const load = useCallback(async (tenantId: string, silent = false) => {
    if (!silent) setLoading(true);
    try {
      const result = await fetchReservationsByTenant(tenantId, {
        status: statusFilter,
        search: debouncedSearch || undefined,
        page,
        pageSize: PAGE_SIZE,
      });
      setReservations(result.data);
      setTotal(result.total);
    } catch (e) {
      console.error(e);
    }
    setLoading(false);
  }, [statusFilter, debouncedSearch, page]);

  useEffect(() => {
    if (!authLoading) {
      if (!user) { router.push('/login'); return; }
      if (role === 'super_admin') { router.push('/super-admin'); return; }
      if (tenant) load(tenant.id);
    }
  }, [authLoading, user, role, tenant, router, load]);

  // New bookings appear on their own: quiet refresh every 20 s and when the tab comes back into view.
  useEffect(() => {
    if (!tenant?.id) return;
    const tick = () => { if (document.visibilityState === 'visible') load(tenant.id, true); };
    const timer = window.setInterval(tick, 20000);
    document.addEventListener('visibilitychange', tick);
    window.addEventListener('focus', tick);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', tick); window.removeEventListener('focus', tick); };
  }, [tenant?.id, load]);

  // Blocked hours (made here or synced from Nautium), shown greyed out in the calendar
  useEffect(() => {
    if (!tenant?.id || view !== 'calendar') return;
    supabase
      .from('listing_blocks')
      .select('id, start_at, end_at, reason, external_source, listings!inner(name, timezone, tenant_id)')
      .eq('listings.tenant_id', tenant.id)
      .then(({ data }) => {
        setNautiumBlocks(((data || []) as unknown as {
          id: string; start_at: string; end_at: string; reason: string | null; external_source: string | null;
          listings: { name: string | null; timezone: string | null } | { name: string | null; timezone: string | null }[];
        }[]).map((b) => {
          const l = Array.isArray(b.listings) ? b.listings[0] : b.listings;
          return { id: b.id, start_at: b.start_at, end_at: b.end_at, reason: b.reason, listing_name: l?.name ?? null, timezone: l?.timezone ?? null, from_nautium: b.external_source === 'nautium' };
        }));
      });
  }, [tenant?.id, view]);

  async function approveRequest(reservationId: string) {
    setActionLoading(reservationId);
    const { data, error } = await supabase.rpc('approve_booking_request', {
      p_reservation_id: reservationId,
      p_acting_user_id: user?.id || null,
      p_actor_name: 'Tenant Admin',
    });
    if (!error && (data as { success?: boolean })?.success) {
      setReservations(prev => prev.map(r => r.id === reservationId ? { ...r, booking_status: 'awaiting_payment' as BookingStatus } : r));
    }
    setActionLoading(null);
  }

  async function declineRequest(reservationId: string) {
    setActionLoading(reservationId);
    const { data, error } = await supabase.rpc('decline_booking_request', {
      p_reservation_id: reservationId,
      p_acting_user_id: user?.id || null,
      p_actor_name: 'Tenant Admin',
      p_reason: 'Declined by operator',
    });
    if (!error && (data as { success?: boolean })?.success) {
      setReservations(prev => prev.map(r => r.id === reservationId ? { ...r, booking_status: 'cancelled' as BookingStatus } : r));
    }
    setActionLoading(null);
  }

  async function deleteReservation(reservationId: string) {
    if (!tenant) return;
    setActionLoading(reservationId);
    const { data, error } = await supabase.rpc('delete_reservation', {
      p_reservation_id: reservationId,
      p_tenant_id: tenant.id,
    });
    if (!error && (data as { success?: boolean })?.success) {
      setReservations(prev => prev.filter(r => r.id !== reservationId));
      setTotal(prev => prev - 1);
    } else {
      appAlert(D('Could not delete the booking.'));
    }
    setActionLoading(null);
    setDeleteConfirm(null);
  }

  // Refund follow-up for cancelled bookings that were paid (the refund itself is done in Stripe).
  const [refundFor, setRefundFor] = useState<NormalizedReservation | null>(null);
  const [refundPartial, setRefundPartial] = useState('');
  async function saveRefund(r: NormalizedReservation, kind: 'refunded' | 'partially_refunded' | 'retained') {
    let patch: Record<string, unknown> = { payment_status: kind, updated_at: new Date().toISOString() };
    if (kind === 'partially_refunded') {
      const amt = Number(refundPartial);
      if (!Number.isFinite(amt) || amt <= 0 || amt >= Number(r.amount_paid)) { appAlert(D('Enter the refunded amount (less than what was paid).')); return; }
      patch = { ...patch, amount_paid: Math.round((Number(r.amount_paid) - amt) * 100) / 100 };
    }
    setActionLoading(r.id);
    const { error } = await supabase.from('reservations').update(patch).eq('id', r.id).eq('tenant_id', tenant!.id);
    setActionLoading(null);
    if (error) { appAlert(`${D('Could not save.')} ${error.message}`); return; }
    setReservations(prev => prev.map(x => x.id === r.id ? { ...x, ...(patch as Partial<NormalizedReservation>) } : x));
    setRefundFor(null); setRefundPartial('');
  }

  // What is left after the deposit: record a payment taken outside Operan, or send the guest a pay link.
  const balanceLeft = (r: NormalizedReservation) => Math.max(0, Math.round((Number(r.total_amount || 0) - Number(r.amount_paid || 0)) * 100) / 100);
  const canCollect = (r: NormalizedReservation) => ['confirmed', 'completed'].includes(r.booking_status) && balanceLeft(r) > 0;
  const [payFor, setPayFor] = useState<NormalizedReservation | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<'cash' | 'card' | 'transfer' | 'other'>('cash');
  const [payNote, setPayNote] = useState('');
  const [linkFor, setLinkFor] = useState<{ r: NormalizedReservation; url?: string; emailed?: boolean; error?: string } | null>(null);

  function openRecordPayment(r: NormalizedReservation) {
    setPayFor(r); setPayAmount(String(balanceLeft(r))); setPayMethod('cash'); setPayNote('');
  }
  async function saveManualPayment() {
    if (!payFor) return;
    const amt = Number(payAmount);
    if (!Number.isFinite(amt) || amt <= 0 || amt > balanceLeft(payFor) + 0.009) { appAlert(D('Enter an amount up to the balance due.')); return; }
    setActionLoading(payFor.id);
    const { data, error } = await supabase.rpc('record_manual_payment', { p_reservation_id: payFor.id, p_amount: amt, p_method: payMethod, p_note: payNote || null });
    setActionLoading(null);
    const res = data as { ok?: boolean; error?: string; balance?: number } | null;
    if (error || !res?.ok) { appAlert(`${D('Could not save.')} ${error?.message || res?.error || ''}`); return; }
    const paid = Math.round((Number(payFor.amount_paid || 0) + amt) * 100) / 100;
    const left = Number(res.balance || 0);
    setReservations(prev => prev.map(x => x.id === payFor.id ? { ...x, amount_paid: paid, balance_due: left, payment_status: left <= 0 ? 'paid' : x.payment_status } : x));
    setPayFor(null);
  }
  async function makePayLink(r: NormalizedReservation, sendEmail: boolean) {
    setLinkFor({ r });
    try {
      const resp = await authFetch('/api/reservations/balance-link', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reservation_id: r.id, send_email: sendEmail }),
      });
      const out = await resp.json().catch(() => ({}));
      if (!resp.ok || !out.url) { setLinkFor({ r, error: out.error || D('Could not create the link.') }); return; }
      setLinkFor({ r, url: out.url, emailed: !!out.emailed });
    } catch (e) {
      setLinkFor({ r, error: (e as Error).message });
    }
  }

  async function cancelBooking(r: NormalizedReservation) {
    const reason = await appPrompt(`${r.client_name}${r.booking_reference ? ` (${r.booking_reference})` : ''}\n${D('Reason (optional). The guest gets a cancellation email with your refund conditions. If they paid, refund it in your Stripe.')}`,
      { title: D('Cancel this booking?'), confirmLabel: D('Cancel booking'), cancelLabel: D('Back'), danger: true, placeholder: D('Reason (optional)') });
    if (reason === null) return;
    setActionLoading(r.id);
    const result = await cancelReservation(r.id, reason.trim() || null, user?.id || null, 'Operator');
    if (result.success) {
      setReservations(prev => prev.map(x => x.id === r.id ? { ...x, booking_status: 'cancelled' as BookingStatus } : x));
      // Tell the guest (with the boat's refund conditions). Best effort.
      authFetch('/api/reservations/cancelled-email', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reservation_id: r.id }),
      }).catch(() => {});
    } else {
      appAlert(`${D('Could not cancel the booking.')} ${result.error || ''}`);
    }
    setActionLoading(null);
  }

  const totalPages = Math.ceil(total / PAGE_SIZE);

  if (authLoading || loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (role !== 'tenant_admin') return null;

  const filteredReservations = reservations.filter(r => {
    if (sourceFilter === 'all') return true;
    if (sourceFilter === 'public_booking') return r.source === 'public_booking';
    if (sourceFilter === 'public_request') return r.source === 'public_request';
    if (sourceFilter === 'manual') return r.source === 'manual';
    if (sourceFilter === 'imported_ghl') return r.source === 'imported_ghl';
    if (sourceFilter === 'timetree') return r.source === 'timetree';
    return true;
  });

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-border bg-[var(--card-bg)] px-4 py-5 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-primary to-primary-dark shadow-md shadow-teal/20">
              <CalendarDays className="h-5 w-5 text-white" />
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight text-foreground">{D("Reservations")}</h1>
              <p className="text-xs text-muted-foreground">{total} total bookings</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <div className="shell-hide flex items-center gap-1 rounded-lg border border-border bg-secondary/30 p-1">
              <button onClick={() => setView('list')} className={cn('rounded-md px-3 py-1.5 text-xs font-medium transition-colors', view === 'list' ? 'bg-[var(--card-bg)] text-foreground shadow-sm' : 'text-muted-foreground')}>{D("List")}</button>
              <button onClick={() => setView('calendar')} className={cn('rounded-md px-3 py-1.5 text-xs font-medium transition-colors', view === 'calendar' ? 'bg-[var(--card-bg)] text-foreground shadow-sm' : 'text-muted-foreground')}>{D("Calendar")}</button>
              <button onClick={() => setView('departures')} className={cn('rounded-md px-3 py-1.5 text-xs font-medium transition-colors', view === 'departures' ? 'bg-[var(--card-bg)] text-foreground shadow-sm' : 'text-muted-foreground')}>{D("Departures")}</button>
            </div>
          </div>
        </div>
      </header>

      <main className="px-4 py-6 sm:px-6 lg:px-8">
        {view === 'list' && (
          <div className="space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <input type="text" placeholder={D("Search by name, email, vessel...")} value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full rounded-lg border border-border bg-[var(--card-bg)] py-2 pl-9 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-teal/30" />
              </div>
              <div className="flex items-center gap-2">
                <Filter className="h-4 w-4 text-muted-foreground" />
                <Select value={statusFilter} onValueChange={(v) => { setStatusFilter(v); setPage(0); }}>
                  <SelectTrigger className="w-40 bg-[var(--card-bg)]"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{D("All Statuses")}</SelectItem>
                    <SelectItem value="pending">{D("Pending Approval")}</SelectItem>
                    <SelectItem value="awaiting_payment">{D("Awaiting Payment")}</SelectItem>
                    <SelectItem value="confirmed">{D("Confirmed")}</SelectItem>
                    <SelectItem value="in_progress">{D("In Progress")}</SelectItem>
                    <SelectItem value="completed">{D("Completed")}</SelectItem>
                    <SelectItem value="cancelled">{D("Cancelled")}</SelectItem>
                    <SelectItem value="expired">{D("Expired")}</SelectItem>
                  </SelectContent>
                </Select>
                <Select value={sourceFilter} onValueChange={(v) => setSourceFilter(v as SourceFilter)}>
                  <SelectTrigger className="w-36 bg-[var(--card-bg)]"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{D("All Sources")}</SelectItem>
                    <SelectItem value="public_booking">{D("Public Booking")}</SelectItem>
                    <SelectItem value="public_request">{D("Public Request")}</SelectItem>
                    <SelectItem value="manual">{D("Manual")}</SelectItem>
                    <SelectItem value="imported_ghl">{D("Imported")}</SelectItem>
                    <SelectItem value="timetree">TimeTree</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {filteredReservations.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-4 rounded-2xl border border-border bg-[var(--card-bg)] py-20 shadow-sm">
                <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-secondary"><CalendarDays className="h-8 w-8 text-muted-foreground" /></div>
                <div className="text-center">
                  <h3 className="text-sm font-semibold text-foreground">{total === 0 ? 'No reservations yet' : 'No matches found'}</h3>
                  <p className="mt-1 max-w-sm text-sm text-muted-foreground">{total === 0 ? 'Bookings will appear here once customers reserve or you create them manually.' : 'Try adjusting your search or filter.'}</p>
                </div>
              </div>
            ) : (
              <>
              {(() => {
                const pending = reservations.filter(isRefundPending);
                return pending.length > 0 ? (
                  <div className="mb-3 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    {pending.length === 1 ? D('1 cancelled booking was paid: decide the refund.') : `${pending.length} ${D('cancelled bookings were paid: decide the refunds.')}`}
                  </div>
                ) : null;
              })()}
              <div className="overflow-x-auto rounded-[18px] border border-border shadow-sm">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border bg-secondary/30 text-left text-xs uppercase tracking-wider text-muted-foreground">
                      <th className="px-4 py-3">{D("Client")}</th>
                      <th className="px-4 py-3 hidden md:table-cell">{D("Listing")}</th>
                      <th className="px-4 py-3 hidden lg:table-cell">{D("Date")}</th>
                      <th className="px-4 py-3 hidden sm:table-cell">{D("Guests")}</th>
                      <th className="px-4 py-3 text-right">{D("Total")}</th>
                      <th className="px-4 py-3 text-right hidden sm:table-cell">{D("Status")}</th>
                      <th className="px-4 py-3 text-right hidden sm:table-cell">{D("Actions")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredReservations.map((r) => {
                      const d = getReservationStartDate(r);
                      const vessel = getReservationVessel(r);
                      const statusCls = STATUS_COLORS[r.booking_status as BookingStatus] || STATUS_COLORS.confirmed;
                      const isPending = r.booking_status === 'pending';
                      const isAwaitingPayment = r.booking_status === 'awaiting_payment';
                      const isExpired = r.booking_status === 'expired';
                      const isPublicBooking = r.source === 'public_booking' || r.source === 'public_request';
                      const isTimeTree = r.source === 'timetree';
                      const holdExpiringSoon = isAwaitingPayment && r.expires_at && new Date(r.expires_at).getTime() - Date.now() < 10 * 60 * 1000;
                      const actionsEl = (
                            <div className="flex flex-wrap items-center justify-end gap-1">
                              {isPending && (
                                <>
                                  <Button size="sm" variant="outline" onClick={() => approveRequest(r.id)} disabled={actionLoading === r.id}
                                    className="border-primary/30 bg-primary/5 text-[var(--brand-primary)] hover:bg-primary/10 px-2 py-1 text-xs">
                                    {actionLoading === r.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />} Approve
                                  </Button>
                                  <Button size="sm" variant="outline" onClick={() => declineRequest(r.id)} disabled={actionLoading === r.id}
                                    className="border-destructive/30 bg-destructive/5 text-[#FB7185] hover:bg-destructive/10 px-2 py-1 text-xs">
                                    {actionLoading === r.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <X className="h-3 w-3" />} Decline
                                  </Button>
                                </>
                              )}
                              {isAwaitingPayment && (
                                <span className="text-[10px] text-[#FCD34D] mr-1">
                                  {r.payment_status === 'processing' ? 'Payment processing' : 'Awaiting payment'}
                                </span>
                              )}
                              {(r.booking_status === 'confirmed' || r.booking_status === 'completed') && r.payment_status && r.payment_status !== 'unpaid' && (
                                <span className="text-[10px] text-[#86EFAC]">{r.payment_status.replace(/_/g, ' ')}</span>
                              )}
                              {['confirmed', 'awaiting_payment'].includes(r.booking_status) && deleteConfirm !== r.id && (
                                <Button size="sm" variant="outline" onClick={() => cancelBooking(r)} disabled={actionLoading === r.id}
                                  className="border-border px-2 py-1 text-xs">
                                  {actionLoading === r.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <X className="h-3 w-3" />} {D('Cancel booking')}
                                </Button>
                              )}
                              {canCollect(r) && deleteConfirm !== r.id && (
                                <>
                                  <Button size="sm" variant="outline" onClick={() => openRecordPayment(r)} disabled={actionLoading === r.id}
                                    className="border-emerald-300 bg-emerald-50 px-2 py-1 text-xs text-emerald-800 hover:bg-emerald-100">
                                    <Banknote className="h-3 w-3" /> {D('Record payment')}
                                  </Button>
                                  <Button size="sm" variant="outline" onClick={() => setLinkFor({ r })} disabled={actionLoading === r.id}
                                    className="border-border px-2 py-1 text-xs">
                                    <Link2 className="h-3 w-3" /> {D('Pay link')}
                                  </Button>
                                </>
                              )}
                              {isRefundPending(r) && (
                                <Button size="sm" variant="outline" onClick={() => { setRefundPartial(''); setRefundFor(r); }}
                                  className="border-amber-300 bg-amber-50 px-2 py-1 text-xs text-amber-800 hover:bg-amber-100">
                                  <AlertTriangle className="h-3 w-3" /> {D('Refund pending')}
                                </Button>
                              )}
                              {r.booking_status === 'cancelled' && REFUND_LABEL[r.payment_status] && (
                                <span className="text-[10px] font-semibold text-muted-foreground mr-1">{D(REFUND_LABEL[r.payment_status])}</span>
                              )}
                              {deleteConfirm === r.id ? (
                                <div className="flex items-center gap-1">
                                  <Button size="sm" variant="outline" onClick={() => deleteReservation(r.id)} disabled={actionLoading === r.id}
                                    className="border-destructive/30 bg-destructive/10 text-[#FB7185] hover:bg-destructive/20 px-2 py-1 text-xs">
                                    {actionLoading === r.id ? <Loader2 className="h-3 w-3 animate-spin" /> : 'Confirm'}
                                  </Button>
                                  <Button size="sm" variant="outline" onClick={() => setDeleteConfirm(null)}
                                    className="border-border px-2 py-1 text-xs">
                                    {D("Cancel")}
                                  </Button>
                                </div>
                              ) : (
                                <Button size="sm" variant="ghost" onClick={() => setDeleteConfirm(r.id)}
                                  className="text-muted-foreground hover:text-[#FB7185] px-1.5 py-1">
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              )}
                            </div>
                      );
                      const tz = r.timezone || undefined;
                      const timeRange = r.start_at
                        ? new Date(r.start_at).toLocaleTimeString('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }) + (r.end_at ? ' – ' + new Date(r.end_at).toLocaleTimeString('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }) : '')
                        : null;
                      return (
                        <tr key={r.id} className={cn('border-b border-border transition-colors hover:bg-secondary/30 last:border-0', isExpired && 'opacity-50', isTimeTree && 'border-l-[3px] border-l-purple-500 bg-purple-500/5')}>
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2">
                              <div>
                                <p className="font-medium text-foreground">{r.client_name}</p>
                                {r.booking_reference && <p className="text-xs text-muted-foreground">{r.booking_reference}</p>}
                              </div>
                              {isPublicBooking && <Globe className="h-3 w-3 text-[var(--brand-primary)]" />}
                              {isTimeTree && <span className="inline-flex items-center gap-0.5 rounded-full bg-purple-100 px-1.5 py-0.5 text-[9px] font-semibold text-purple-700">{D("External")}</span>}
                            </div>
                            {r.client_email && <p className="text-xs text-muted-foreground mt-0.5 flex items-center gap-1"><Mail className="h-3 w-3" />{r.client_email}</p>}
                            <p className="mt-1">
                              {r.reseller?.name
                                ? <span className="inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">{D('Sold by')} {r.reseller.name}</span>
                                : <span className="inline-flex items-center rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-semibold text-gray-600">{D(SOURCE_LABEL[r.source] || 'Other')}</span>}
                            </p>
                            {/* Boat, day and time: the columns for them only fit on wider screens */}
                            <div className="lg:hidden mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs font-medium text-foreground/80">
                              <span className="md:hidden inline-flex items-center gap-1"><Anchor className="h-3 w-3" />{vessel || '—'}</span>
                              {d && <span className="inline-flex items-center gap-1"><CalendarDays className="h-3 w-3" />{d.toLocaleDateString('en-US', { timeZone: tz, weekday: 'short', month: 'short', day: 'numeric' })}{timeRange ? ` · ${timeRange}` : ''}</span>}
                            </div>
                            <div className="sm:hidden mt-2 flex flex-wrap items-center gap-2">
                              <span className={cn('inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold', statusCls)}>{r.booking_status.replace(/_/g, ' ')}</span>
                              {holdExpiringSoon && <span className="text-[10px] text-[#FCD34D]">{D("Expiring soon!")}</span>}
                              <div className="[&>div]:justify-start">{actionsEl}</div>
                            </div>
                          </td>
                          <td className="px-4 py-3 hidden md:table-cell">
                            <span className="flex items-center gap-1.5 text-muted-foreground"><Anchor className="h-3.5 w-3.5" />{vessel || '—'}</span>
                          </td>
                          <td className="px-4 py-3 hidden lg:table-cell text-xs text-muted-foreground">
                            {d ? d.toLocaleDateString('en-US', { timeZone: r.timezone || undefined, month: 'short', day: 'numeric', year: 'numeric' }) : '—'}
                            {timeRange && <p className="text-[10px]">{timeRange}</p>}
                          </td>
                          <td className="px-4 py-3 hidden sm:table-cell text-xs text-muted-foreground">{r.guest_count || '—'}</td>
                          <td className="px-4 py-3 text-right">
                            {isTimeTree ? (
                              <span className="text-xs text-purple-600">
                                {r.start_at && r.end_at ? `${Math.round((new Date(r.end_at).getTime() - new Date(r.start_at).getTime()) / 3600000)}h` : '—'}
                              </span>
                            ) : (
                              <>
                                <span className="font-medium text-foreground">{formatCurrency(r.total_amount || 0)}</span>
                                {canCollect(r) ? (
                                  <p className="text-[10px] font-semibold text-amber-700">{D('Due')} {formatCurrency(balanceLeft(r), r.currency)}</p>
                                ) : r.deposit_amount > 0 && r.deposit_amount < r.total_amount && (
                                  <p className="text-[10px] text-muted-foreground">Dep: {formatCurrency(r.deposit_amount)}</p>
                                )}
                              </>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right hidden sm:table-cell">
                            <span className={cn('inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold', statusCls)}>
                              {r.booking_status.replace(/_/g, ' ')}
                            </span>
                            {holdExpiringSoon && <p className="text-[10px] text-[#FCD34D] mt-0.5">{D("Expiring soon!")}</p>}
                            {r.source === 'public_request' && <p className="text-[10px] text-[var(--brand-primary)] mt-0.5">{D("Request")}</p>}
                          </td>
                          <td className="px-4 py-3 text-right hidden sm:table-cell">{actionsEl}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              </>
            )}

            {totalPages > 1 && (
              <div className="flex items-center justify-center gap-2">
                <Button variant="outline" size="sm" onClick={() => setPage(Math.max(0, page - 1))} disabled={page === 0} className="border-border bg-[var(--card-bg)]"><ChevronLeft className="h-4 w-4" /></Button>
                <span className="text-xs text-muted-foreground">Page {page + 1} of {totalPages}</span>
                <Button variant="outline" size="sm" onClick={() => setPage(Math.min(totalPages - 1, page + 1))} disabled={page >= totalPages - 1} className="border-border bg-[var(--card-bg)]"><ChevronRight className="h-4 w-4" /></Button>
              </div>
            )}
          </div>
        )}

        {payFor && (
          <div className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center bg-black/40 p-0 sm:p-4" onClick={() => setPayFor(null)}>
            <div className="w-full max-w-md rounded-t-2xl sm:rounded-2xl bg-card p-6 shadow-xl" onClick={e => e.stopPropagation()}>
              <p className="text-base font-semibold text-foreground">{D('Record a payment')}</p>
              <p className="mt-1 text-sm text-muted-foreground">{payFor.client_name}{payFor.booking_reference ? ` · ${payFor.booking_reference}` : ''} · {D('Due')} {formatCurrency(balanceLeft(payFor), payFor.currency)}</p>
              <p className="mt-2 text-xs text-muted-foreground">{D('For money taken outside Operan (cash, card at the dock, transfer). The boat finances in Nautium update automatically.')}</p>
              <label className="mt-4 block text-xs font-semibold text-muted-foreground">{D('Amount')}</label>
              <input type="number" inputMode="decimal" min={0} value={payAmount} onChange={e => setPayAmount(e.target.value)}
                className="mt-1 w-full rounded-xl border border-border bg-background px-4 py-3 text-base text-foreground" />
              <div className="mt-3 grid grid-cols-4 gap-2">
                {([['cash', 'Cash'], ['card', 'Card'], ['transfer', 'Transfer'], ['other', 'Other']] as const).map(([k, label]) => (
                  <button key={k} type="button" onClick={() => setPayMethod(k)}
                    className={cn('rounded-xl border px-2 py-2 text-xs font-semibold', payMethod === k ? 'border-emerald-500 bg-emerald-50 text-emerald-800' : 'border-border text-foreground hover:bg-muted')}>{D(label)}</button>
                ))}
              </div>
              <input value={payNote} onChange={e => setPayNote(e.target.value)} placeholder={D('Note (optional)')}
                className="mt-3 w-full rounded-xl border border-border bg-background px-4 py-3 text-sm text-foreground" />
              <div className="mt-5 flex justify-end gap-2">
                <button type="button" onClick={() => setPayFor(null)} className="rounded-xl px-4 py-2 text-sm font-semibold text-muted-foreground hover:bg-muted">{D('Cancel')}</button>
                <button type="button" disabled={actionLoading === payFor.id} onClick={saveManualPayment}
                  className="rounded-xl bg-emerald-600 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60">
                  {actionLoading === payFor.id ? <Loader2 className="h-4 w-4 animate-spin" /> : D('Save payment')}
                </button>
              </div>
            </div>
          </div>
        )}

        {linkFor && (
          <div className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center bg-black/40 p-0 sm:p-4" onClick={() => setLinkFor(null)}>
            <div className="w-full max-w-md rounded-t-2xl sm:rounded-2xl bg-card p-6 shadow-xl" onClick={e => e.stopPropagation()}>
              <p className="text-base font-semibold text-foreground">{D('Payment link for the balance')}</p>
              <p className="mt-1 text-sm text-muted-foreground">{linkFor.r.client_name}{linkFor.r.booking_reference ? ` · ${linkFor.r.booking_reference}` : ''} · {D('Due')} {formatCurrency(balanceLeft(linkFor.r), linkFor.r.currency)}</p>
              {!linkFor.url && !linkFor.error && (
                <div className="mt-5 space-y-2">
                  <button type="button" disabled={!linkFor.r.client_email} onClick={() => makePayLink(linkFor.r, true)}
                    className="w-full rounded-xl bg-[var(--brand-primary)] px-4 py-3 text-sm font-semibold text-white disabled:opacity-50">
                    {D('Email the link to the guest')}{linkFor.r.client_email ? ` (${linkFor.r.client_email})` : ''}
                  </button>
                  <button type="button" onClick={() => makePayLink(linkFor.r, false)}
                    className="w-full rounded-xl border border-border px-4 py-3 text-sm font-semibold text-foreground hover:bg-muted">{D('Just get the link (to copy or WhatsApp)')}</button>
                  <p className="text-xs text-muted-foreground">{D('Guests also get it automatically a few days before the trip if something is still due.')}</p>
                </div>
              )}
              {linkFor.error && <p className="mt-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{linkFor.error}</p>}
              {linkFor.url && (
                <div className="mt-4 space-y-3">
                  {linkFor.emailed && <p className="flex items-center gap-1.5 text-sm font-semibold text-emerald-700"><Check className="h-4 w-4" /> {D('Emailed to the guest')}</p>}
                  <div className="break-all rounded-xl border border-border bg-muted/40 px-3 py-2 text-xs text-foreground">{linkFor.url}</div>
                  <div className="flex gap-2">
                    <button type="button" onClick={() => { navigator.clipboard?.writeText(linkFor.url!).catch(() => {}); }}
                      className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-border px-3 py-2.5 text-sm font-semibold text-foreground hover:bg-muted"><Copy className="h-4 w-4" /> {D('Copy')}</button>
                    <a href={`https://wa.me/${String(linkFor.r.client_phone || '').replace(/\D/g, '')}?text=${encodeURIComponent(`${D('Here is the link to pay the rest of your booking')} ${linkFor.r.booking_reference || ''}: ${linkFor.url}`)}`}
                      target="_blank" rel="noopener noreferrer"
                      className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#25D366] px-3 py-2.5 text-sm font-semibold text-white"><MessageCircle className="h-4 w-4" /> WhatsApp</a>
                  </div>
                </div>
              )}
              <div className="mt-4 flex justify-end">
                <button type="button" onClick={() => setLinkFor(null)} className="rounded-xl px-4 py-2 text-sm font-semibold text-muted-foreground hover:bg-muted">{D('Close')}</button>
              </div>
            </div>
          </div>
        )}

        {refundFor && (
          <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/40 p-4" onClick={() => setRefundFor(null)}>
            <div className="w-full max-w-md rounded-2xl bg-card p-6 shadow-xl" onClick={e => e.stopPropagation()}>
              <p className="text-base font-semibold text-foreground">{D('Refund for this cancelled booking')}</p>
              <p className="mt-1 text-sm text-muted-foreground">{refundFor.client_name}{refundFor.booking_reference ? ` · ${refundFor.booking_reference}` : ''} · {D('Paid')} {formatCurrency(refundFor.amount_paid, refundFor.currency)}</p>
              <p className="mt-2 text-xs text-muted-foreground">{D('Do the refund in your Stripe, then record here what you did. The boat finances in Nautium update automatically.')}</p>
              <div className="mt-5 space-y-2">
                <button type="button" disabled={actionLoading === refundFor.id} onClick={() => saveRefund(refundFor, 'refunded')}
                  className="w-full rounded-xl border border-border px-4 py-3 text-left text-sm font-semibold text-foreground hover:bg-muted">{D('Refunded in full')}</button>
                <div className="flex gap-2">
                  <input type="number" min={0} value={refundPartial} onChange={e => setRefundPartial(e.target.value)} placeholder={D('Amount refunded')}
                    className="min-w-0 flex-1 rounded-xl border border-border bg-background px-4 py-3 text-sm text-foreground" />
                  <button type="button" disabled={actionLoading === refundFor.id} onClick={() => saveRefund(refundFor, 'partially_refunded')}
                    className="rounded-xl border border-border px-4 py-3 text-sm font-semibold text-foreground hover:bg-muted">{D('Partly refunded')}</button>
                </div>
                <button type="button" disabled={actionLoading === refundFor.id} onClick={() => saveRefund(refundFor, 'retained')}
                  className="w-full rounded-xl border border-border px-4 py-3 text-left text-sm font-semibold text-foreground hover:bg-muted">{D('No refund (per the cancellation policy)')}</button>
              </div>
              <div className="mt-4 flex justify-end">
                <button type="button" onClick={() => setRefundFor(null)} className="rounded-xl px-4 py-2 text-sm font-semibold text-muted-foreground hover:bg-muted">{D('Decide later')}</button>
              </div>
            </div>
          </div>
        )}

        {view === 'calendar' && <ReservationCalendar reservations={reservations} blocks={nautiumBlocks} />}

        {view === 'departures' && <DeparturesView tenantId={tenant?.id} />}
      </main>
    </div>
  );
}

type DepartureSlot = {
  listing_id: string;
  listing_name: string;
  capacity: number;
  start_at: string;
  end_at: string;
  total_guests: number;
  booking_count: number;
  reservations: {
    id: string;
    booking_reference: string;
    client_name: string;
    client_email: string;
    client_phone: string;
    guest_count: number;
    booking_status: string;
    payment_status: string;
    total_amount: number;
    currency: string;
  }[];
};

function DeparturesView({ tenantId }: { tenantId?: string }) {
  const [date, setDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [departures, setDepartures] = useState<DepartureSlot[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedSlot, setExpandedSlot] = useState<string | null>(null);

  useEffect(() => {
    if (!tenantId) return;
    setLoading(true);
    (async () => {
      const dayStart = `${date}T00:00:00Z`;
      const dayEnd = `${date}T23:59:59Z`;

      const { data: sharedListings } = await supabase
        .from('listings')
        .select('id, name, capacity, booking_mode')
        .eq('tenant_id', tenantId)
        .eq('booking_mode', 'shared')
        .eq('is_active', true);

      if (!sharedListings || sharedListings.length === 0) {
        setDepartures([]);
        setLoading(false);
        return;
      }

      const listingIds = sharedListings.map(l => l.id);

      const { data: reservations } = await supabase
        .from('reservations')
        .select('id, listing_id, booking_reference, client_name, client_email, client_phone, guest_count, booking_status, payment_status, total_amount, currency, start_at, end_at')
        .eq('tenant_id', tenantId)
        .in('listing_id', listingIds)
        .gte('start_at', dayStart)
        .lte('start_at', dayEnd)
        .not('booking_status', 'in', '("cancelled","expired","no_show")')
        .order('start_at');

      const slotMap = new Map<string, DepartureSlot>();

      for (const r of reservations || []) {
        const key = `${r.listing_id}|${r.start_at}|${r.end_at}`;
        const listing = sharedListings.find(l => l.id === r.listing_id);
        if (!slotMap.has(key)) {
          slotMap.set(key, {
            listing_id: r.listing_id,
            listing_name: listing?.name || 'Unknown',
            capacity: listing?.capacity || 0,
            start_at: r.start_at,
            end_at: r.end_at,
            total_guests: 0,
            booking_count: 0,
            reservations: [],
          });
        }
        const slot = slotMap.get(key)!;
        slot.total_guests += r.guest_count || 1;
        slot.booking_count += 1;
        slot.reservations.push({
          id: r.id,
          booking_reference: r.booking_reference,
          client_name: r.client_name,
          client_email: r.client_email,
          client_phone: r.client_phone,
          guest_count: r.guest_count || 1,
          booking_status: r.booking_status,
          payment_status: r.payment_status,
          total_amount: r.total_amount,
          currency: r.currency,
        });
      }

      setDepartures(Array.from(slotMap.values()).sort((a, b) => a.start_at.localeCompare(b.start_at)));
      setLoading(false);
    })();
  }, [tenantId, date]);

  const changeDate = (delta: number) => {
    const d = new Date(date);
    d.setDate(d.getDate() + delta);
    setDate(d.toISOString().split('T')[0]);
  };

  if (loading) {
    return <div className="flex items-center justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <Button variant="outline" size="sm" onClick={() => changeDate(-1)} className="border-border bg-[var(--card-bg)]"><ChevronLeft className="h-4 w-4" /></Button>
        <input type="date" value={date} onChange={e => setDate(e.target.value)} className="rounded-lg border border-border bg-[var(--card-bg)] px-3 py-1.5 text-sm text-foreground" />
        <Button variant="outline" size="sm" onClick={() => changeDate(1)} className="border-border bg-[var(--card-bg)]"><ChevronRight className="h-4 w-4" /></Button>
        <Button variant="outline" size="sm" onClick={() => setDate(new Date().toISOString().split('T')[0])} className="border-border bg-[var(--card-bg)] text-xs">{D("Today")}</Button>
      </div>

      {departures.length === 0 ? (
        <div className="rounded-xl border border-border bg-[var(--card-bg)] p-8 text-center">
          <Users className="mx-auto h-8 w-8 text-muted-foreground mb-2" />
          <p className="text-sm text-muted-foreground">{D("No shared departures scheduled for this date.")}</p>
          <p className="text-xs text-muted-foreground mt-1">{D("Only listings with Shared Experience booking mode appear here.")}</p>
        </div>
      ) : (
        <div className="space-y-3">
          {departures.map((slot) => {
            const key = `${slot.listing_id}|${slot.start_at}`;
            const isExpanded = expandedSlot === key;
            const occupancy = slot.capacity > 0 ? Math.round((slot.total_guests / slot.capacity) * 100) : 0;
            const startTime = new Date(slot.start_at).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
            const endTime = new Date(slot.end_at).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });

            return (
              <div key={key} className="rounded-xl border border-border bg-[var(--card-bg)] overflow-hidden">
                <button
                  onClick={() => setExpandedSlot(isExpanded ? null : key)}
                  className="w-full flex items-center justify-between p-4 text-left hover:bg-secondary/20 transition-colors"
                >
                  <div className="flex items-center gap-4">
                    <div className="text-center">
                      <div className="text-sm font-bold text-foreground">{startTime}</div>
                      <div className="text-[10px] text-muted-foreground">{endTime}</div>
                    </div>
                    <div>
                      <div className="text-sm font-semibold text-foreground">{slot.listing_name}</div>
                      <div className="text-xs text-muted-foreground">{slot.booking_count} booking{slot.booking_count !== 1 ? 's' : ''}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="text-right">
                      <div className="text-sm font-bold text-foreground">{slot.total_guests}/{slot.capacity}</div>
                      <div className="text-[10px] text-muted-foreground">{D("guests")}</div>
                    </div>
                    <div className="w-16 h-2 rounded-full bg-secondary/30 overflow-hidden">
                      <div
                        className={cn('h-full rounded-full transition-all', occupancy >= 90 ? 'bg-red-500' : occupancy >= 60 ? 'bg-amber-500' : 'bg-[var(--brand-primary)]')}
                        style={{ width: `${Math.min(occupancy, 100)}%` }}
                      />
                    </div>
                  </div>
                </button>

                {isExpanded && (
                  <div className="border-t border-border">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-border text-xs text-muted-foreground">
                          <th className="px-4 py-2 text-left font-medium">{D("Guest")}</th>
                          <th className="px-4 py-2 text-left font-medium">{D("Contact")}</th>
                          <th className="px-4 py-2 text-center font-medium">{D("Pax")}</th>
                          <th className="px-4 py-2 text-center font-medium">{D("Status")}</th>
                          <th className="px-4 py-2 text-right font-medium">{D("Amount")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {slot.reservations.map((r) => (
                          <tr key={r.id} className="border-b border-border/50 last:border-0">
                            <td className="px-4 py-2.5">
                              <div className="font-medium text-foreground">{r.client_name}</div>
                              <div className="text-[10px] text-muted-foreground">{r.booking_reference}</div>
                            </td>
                            <td className="px-4 py-2.5">
                              <div className="flex flex-col gap-0.5 text-xs text-muted-foreground">
                                {r.client_email && <span className="flex items-center gap-1"><Mail className="h-3 w-3" />{r.client_email}</span>}
                                {r.client_phone && <span className="flex items-center gap-1"><Phone className="h-3 w-3" />{r.client_phone}</span>}
                              </div>
                            </td>
                            <td className="px-4 py-2.5 text-center font-semibold text-foreground">{r.guest_count}</td>
                            <td className="px-4 py-2.5 text-center">
                              <span className={cn('inline-flex rounded-full px-2 py-0.5 text-[10px] font-medium border', STATUS_COLORS[r.booking_status as BookingStatus] || 'bg-secondary text-muted-foreground')}>
                                {r.booking_status.replace(/_/g, ' ')}
                              </span>
                            </td>
                            <td className="px-4 py-2.5 text-right font-medium text-foreground">
                              {formatCurrency(r.total_amount, r.currency)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr className="bg-secondary/20">
                          <td className="px-4 py-2 font-semibold text-foreground" colSpan={2}>{D("Total")}</td>
                          <td className="px-4 py-2 text-center font-bold text-foreground">{slot.total_guests}</td>
                          <td className="px-4 py-2 text-center text-xs text-muted-foreground">{slot.capacity - slot.total_guests} seats left</td>
                          <td className="px-4 py-2 text-right font-bold text-foreground">
                            {formatCurrency(slot.reservations.reduce((s, r) => s + (r.total_amount || 0), 0), slot.reservations[0]?.currency || 'USD')}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
