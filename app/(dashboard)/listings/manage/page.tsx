'use client';

import { D } from '@/lib/dashboard-i18n';
import { appConfirm } from '@/components/ui/app-dialog';
import { useEffect, useState, useCallback, useRef } from 'react';
import {
  Plus, Ship, Trash2, Pencil, X, Loader2, Anchor, DollarSign,
  Users, MapPin, Upload, GripVertical, ImageIcon, ExternalLink, Globe,
  Clock, Calendar, Settings, CheckCircle2, AlertCircle, Copy, Zap,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from '@/components/ui/dialog';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { supabase } from '@/lib/supabase';
import { formatCurrency } from '@/lib/format';
import { useAuth } from '@/lib/auth';
import { cn, getAppUrl, buildListingUrl, buildBookingUrl, buildEmbedBookingUrl } from '@/lib/utils';
import { EmbedLinksSection } from '@/components/listings/embed-links-section';
import { getPlanConfig } from '@/lib/plans';

type PricingOption = {
  id: string;
  name: string;
  duration_minutes: number;
  base_price: number;
  pricing_type: string;
  minimum_guests: number | null;
  maximum_guests: number | null;
  price_per_additional_guest: number;
  included_guests: number;
  start_time_restriction: string | null;
  is_active: boolean;
  sort_order: number;
};

type OperatingHour = {
  id: string;
  day_of_week: number;
  start_time: string;
  end_time: string;
  is_active: boolean;
};

type ListingBlock = {
  id: string;
  start_at: string;
  end_at: string;
  reason: string | null;
  block_type: string;
  notes: string | null;
  external_source?: string | null;
};

type FixedStartTime = {
  id: string;
  day_of_week: number;
  start_time: string;
  pricing_option_id: string | null;
  is_active: boolean;
  sort_order: number;
};

type Listing = {
  id: string;
  name: string;
  slug: string | null;
  description: string | null;
  short_description: string | null;
  full_description: string | null;
  photos: string[];
  price_per_hour: number;
  price_half_day: number;
  price_full_day: number;
  deposit_amount: number;
  booking_durations: number[];
  capacity: number;
  minimum_guests: number;
  length_ft: number | null;
  boat_type: string | null;
  year: number | null;
  location: string | null;
  amenities: string[];
  is_active: boolean;
  sort_order: number;
  created_at: string;
  listing_type: string;
  meeting_point: string | null;
  currency: string;
  timezone: string;
  buffer_before_minutes: number;
  buffer_after_minutes: number;
  minimum_notice_hours: number;
  maximum_advance_days: number;
  booking_mode: string;
  instant_booking: boolean;
  requires_approval: boolean;
  payment_mode: string;
  deposit_type: string;
  deposit_percentage: number;
  deposit_fixed_amount: number;
  hold_duration_minutes: number;
  tax_percentage: number;
  service_fee_type: string;
  service_fee_percentage: number;
  service_fee_fixed_amount: number;
  slot_mode: string;
  slot_interval_minutes: number;
  online_booking_enabled: boolean;
  request_to_book_enabled: boolean;
  request_blocks_availability: boolean;
  request_expiration_hours: number;
  meeting_instructions: string | null;
  customer_instructions: string | null;
  cancellation_policy_text: string | null;
  terms_summary: string | null;
  updated_at: string | null;
  external_calendar_url: string | null;
  security_deposit_enabled: boolean;
  security_deposit_amount: number;
  captain_fee_enabled: boolean;
  captain_fee_amount: number;
  captain_fee_type: string;
  fuel_included: boolean;
  fuel_estimate: number;
};

type Tab = 'basic' | 'pricing' | 'deposit' | 'availability' | 'rules' | 'website';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const PRICING_TYPES = [
  { value: 'flat', label: 'Flat Rate' },
  { value: 'per_person', label: 'Per Person' },
  { value: 'flat_plus_additional_guest', label: 'Flat + Additional Guests' },
  { value: 'hourly', label: 'Hourly' },
  { value: 'custom_package', label: 'Custom Package' },
];

const PAYMENT_MODES = [
  { value: 'deposit', label: 'Deposit Required' },
  { value: 'full_payment', label: 'Full Payment' },
  { value: 'request_only', label: 'Request Only (No Payment)' },
  { value: 'pay_at_location', label: 'Pay at Location' },
];

const DEPOSIT_TYPES = [
  { value: 'percentage', label: 'Percentage' },
  { value: 'fixed', label: 'Fixed Amount' },
  { value: 'none', label: 'No Deposit' },
];

const SLOT_MODES = [
  { value: 'interval', label: 'Fixed Interval (e.g. every 60 min)' },
  { value: 'fixed_times', label: 'Fixed Departure Times' },
  { value: 'request_any_time', label: 'Request Any Time' },
];

function defaultForm(): Partial<Listing> {
  return {
    name: '', slug: '', description: '', short_description: '', full_description: '',
    photos: [], capacity: 1, minimum_guests: 1,
    length_ft: null, boat_type: '', year: null, location: '',
    amenities: [], is_active: true, listing_type: 'boat', booking_mode: 'private',
    meeting_point: '', currency: 'USD', timezone: 'America/New_York',
    buffer_before_minutes: 0, buffer_after_minutes: 0,
    minimum_notice_hours: 24, maximum_advance_days: 365,
    instant_booking: true, requires_approval: false,
    payment_mode: 'deposit', deposit_type: 'percentage',
    deposit_percentage: 30, deposit_fixed_amount: 0,
    hold_duration_minutes: 15, tax_percentage: 0,
    service_fee_type: 'none', service_fee_percentage: 0,
    service_fee_fixed_amount: 0, slot_mode: 'interval',
    slot_interval_minutes: 60, online_booking_enabled: false,
    request_to_book_enabled: false, request_blocks_availability: false,
    request_expiration_hours: 48,
    meeting_instructions: '', customer_instructions: '',
    cancellation_policy_text: '', terms_summary: '',
    external_calendar_url: null,
    security_deposit_enabled: false,
    security_deposit_amount: 0,
    captain_fee_enabled: false,
    captain_fee_amount: 0,
    captain_fee_type: 'per_trip',
    fuel_included: true,
    fuel_estimate: 0,
    price_per_hour: 0, price_half_day: 0, price_full_day: 0,
    deposit_amount: 0, booking_durations: [], sort_order: 0,
  };
}

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

// "2026-12-20T09:00" typed for the boat's timezone → UTC ISO (not the viewer's or the server's timezone).
function tzOffsetMs(ts: number, tz: string): number {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(ts));
  const g = (k: string) => Number(p.find(x => x.type === k)?.value);
  return Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'), g('second')) - ts;
}
function localToUtcIso(local: string, tz: string): string {
  const [d, t = '00:00'] = local.split('T');
  const [y, m, da] = d.split('-').map(Number);
  const [h, mi] = t.split(':').map(Number);
  const guess = Date.UTC(y, m - 1, da, h, mi);
  const first = guess - tzOffsetMs(guess, tz);
  return new Date(guess - tzOffsetMs(first, tz)).toISOString();
}
const fmtInTz = (iso: string, tz: string) => new Date(iso).toLocaleString('en-US', { timeZone: tz, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export default function ListingsPage() {
  const { tenant } = useAuth();
  const [listings, setListings] = useState<Listing[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Listing | null>(null);
  const [form, setForm] = useState<Partial<Listing>>(defaultForm());
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState<Tab>('basic');
  const [pricingOptions, setPricingOptions] = useState<PricingOption[]>([]);
  const [operatingHours, setOperatingHours] = useState<OperatingHour[]>([]);
  const [blocks, setBlocks] = useState<ListingBlock[]>([]);
  const [fixedStartTimes, setFixedStartTimes] = useState<FixedStartTime[]>([]);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [ttSyncMap, setTtSyncMap] = useState<Record<string, { last_sync: string; count: number }>>({});
  const [workerHealth, setWorkerHealth] = useState<{ last_check: string; success: boolean } | null>(null);
  const [showDialog, setShowDialog] = useState(false);
  const [newBlock, setNewBlock] = useState({ start_at: '', end_at: '', block_type: 'manual', reason: '', notes: '' });
  const [showBlockForm, setShowBlockForm] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    if (!tenant?.id) return;
    setLoading(true);
    const { data, error } = await supabase
      .from('listings')
      .select('*')
      .eq('tenant_id', tenant.id)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: false });
    if (error) setError(error.message);
    setListings((data as Listing[]) || []);

    // Fetch TimeTree sync status per listing
    const { data: syncData } = await supabase
      .from('reservations')
      .select('listing_id, updated_at')
      .eq('tenant_id', tenant.id)
      .eq('source', 'timetree');
    if (syncData && syncData.length > 0) {
      const map: Record<string, { last_sync: string; count: number }> = {};
      for (const row of syncData) {
        if (!row.listing_id) continue;
        const prev = map[row.listing_id];
        if (!prev) {
          map[row.listing_id] = { last_sync: row.updated_at, count: 1 };
        } else {
          prev.count++;
          if (row.updated_at > prev.last_sync) prev.last_sync = row.updated_at;
        }
      }
      setTtSyncMap(map);
    }

    const { data: healthRow } = await supabase
      .from('worker_health_log')
      .select('invoked_at, success')
      .eq('worker_name', 'process-workflows')
      .order('invoked_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (healthRow) {
      setWorkerHealth({ last_check: healthRow.invoked_at, success: healthRow.success });
    }

    setLoading(false);
  }, [tenant?.id]);

  useEffect(() => { load(); }, [load]);

  const planConfig = getPlanConfig(tenant?.plan ?? 'starter');
  const listingLimitReached = listings.length >= planConfig.maxListings;

  function openCreate() {
    if (listingLimitReached) {
      setError(`Your ${planConfig.name} plan allows up to ${planConfig.maxListings} listings. Upgrade your plan to add more.`);
      return;
    }
    setEditing(null);
    setForm(defaultForm());
    setPricingOptions([]);
    setOperatingHours([]);
    setBlocks([]);
    setFixedStartTimes([]);
    setTab('basic');
    setSaveSuccess(false);
    setShowDialog(true);
  }

  async function openEdit(l: Listing) {
    setEditing(l);
    setForm(l);
    setTab('basic');
    setShowDialog(true);
    const [po, oh, bl, ft] = await Promise.all([
      supabase.from('listing_pricing_options').select('*').eq('listing_id', l.id).order('sort_order'),
      supabase.from('listing_operating_hours').select('*').eq('listing_id', l.id).order('day_of_week'),
      supabase.from('listing_blocks').select('*').eq('listing_id', l.id).order('start_at'),
      supabase.from('listing_fixed_start_times').select('*').eq('listing_id', l.id).order('day_of_week').order('start_time'),
    ]);
    setPricingOptions((po.data as PricingOption[]) || []);
    setOperatingHours((oh.data as OperatingHour[]) || []);
    setBlocks((bl.data as ListingBlock[]) || []);
    setFixedStartTimes((ft.data as FixedStartTime[]) || []);
  }

  async function save() {
    if (!form.name?.trim() || !tenant?.id) return;
    setSaving(true);
    setError(null);
    setSaveSuccess(false);
    const slug = form.slug?.trim() || form.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const payload = { ...form, slug, tenant_id: tenant.id, updated_at: new Date().toISOString() };
    delete (payload as Record<string, unknown>).created_at;
    delete (payload as Record<string, unknown>).id;

    let listingId = editing?.id;

    if (editing) {
      const { error } = await supabase.from('listings').update(payload).eq('id', editing.id);
      if (error) { setError(error.message); setSaving(false); return; }
    } else {
      const { data, error } = await supabase.from('listings').insert(payload).select().single();
      if (error) { setError(error.message); setSaving(false); return; }
      setEditing(data as Listing);
      listingId = (data as Listing).id;
    }

    // Persist pricing options
    if (listingId) {
      for (const opt of pricingOptions) {
        const optPayload = {
          tenant_id: tenant.id,
          listing_id: listingId,
          name: opt.name,
          duration_minutes: opt.duration_minutes,
          base_price: opt.base_price,
          pricing_type: opt.pricing_type,
          minimum_guests: opt.minimum_guests,
          maximum_guests: opt.maximum_guests,
          price_per_additional_guest: opt.price_per_additional_guest,
          included_guests: opt.included_guests,
          start_time_restriction: opt.start_time_restriction,
          is_active: opt.is_active,
          sort_order: opt.sort_order,
          updated_at: new Date().toISOString(),
        };
        if (opt.id) {
          const { error } = await supabase.from('listing_pricing_options').update(optPayload).eq('id', opt.id);
          if (error) { setError(`Pricing option "${opt.name}": ${error.message}`); setSaving(false); return; }
        } else {
          const { error } = await supabase.from('listing_pricing_options').insert(optPayload);
          if (error) { setError(`Pricing option "${opt.name}": ${error.message}`); setSaving(false); return; }
        }
      }
    }

    setSaving(false);
    setSaveSuccess(true);
    setTimeout(() => setSaveSuccess(false), 3000);
    await load();
  }

  async function savePricingOption(idx: number) {
    const opt = pricingOptions[idx];
    if (!opt || !editing || !tenant?.id) return;
    if (!opt.name?.trim()) { setError('Option name is required'); return; }
    if (opt.duration_minutes <= 0) { setError('Duration must be greater than 0'); return; }
    if (opt.base_price < 0) { setError('Base price cannot be negative'); return; }
    const optPayload = {
      tenant_id: tenant.id,
      listing_id: editing.id,
      name: opt.name,
      duration_minutes: opt.duration_minutes,
      base_price: opt.base_price,
      pricing_type: opt.pricing_type,
      minimum_guests: opt.minimum_guests,
      maximum_guests: opt.maximum_guests,
      price_per_additional_guest: opt.price_per_additional_guest,
      included_guests: opt.included_guests,
      start_time_restriction: opt.start_time_restriction,
      is_active: opt.is_active,
      sort_order: opt.sort_order,
      updated_at: new Date().toISOString(),
    };
    if (opt.id) {
      const { data, error } = await supabase.from('listing_pricing_options').update(optPayload).eq('id', opt.id).select().single();
      if (error) { setError(error.message); return; }
      const next = [...pricingOptions]; next[idx] = data as PricingOption; setPricingOptions(next);
    } else {
      const { data, error } = await supabase.from('listing_pricing_options').insert(optPayload).select().single();
      if (error) { setError(error.message); return; }
      const next = [...pricingOptions]; next[idx] = data as PricingOption; setPricingOptions(next);
    }
  }

  async function togglePricingOptionActive(idx: number) {
    const opt = pricingOptions[idx];
    if (!opt?.id) return;
    const next = [...pricingOptions]; next[idx] = { ...opt, is_active: !opt.is_active };
    setPricingOptions(next);
    await supabase.from('listing_pricing_options').update({ is_active: !opt.is_active }).eq('id', opt.id);
  }

  async function deletePricingOption(idx: number) {
    const opt = pricingOptions[idx];
    if (!(await appConfirm(`${D('Delete pricing option')} "${opt.name || 'Untitled'}"?`, { confirmLabel: D('Delete'), danger: true }))) return;
    if (opt.id) {
      const { error: delErr } = await supabase.from('listing_pricing_options').delete().eq('id', opt.id);
      if (delErr) { setError(`Failed to delete: ${delErr.message}`); return; }
    }
    setPricingOptions(pricingOptions.filter((_, i) => i !== idx));
  }

  async function addBlock() {
    if (!editing || !tenant?.id || !newBlock.start_at || !newBlock.end_at) return;
    if (new Date(newBlock.start_at) >= new Date(newBlock.end_at)) { setError('Block start must be before end'); return; }
    const tz = form.timezone || editing.timezone || 'UTC';
    const startIso = localToUtcIso(newBlock.start_at, tz);
    const endIso = localToUtcIso(newBlock.end_at, tz);
    // Warn if a booking (or another block) already uses that time.
    const { data: clash } = await supabase.from('reservations')
      .select('client_name, booking_reference, start_at, end_at')
      .eq('listing_id', editing.id).not('booking_status', 'in', '("cancelled","expired","no_show")')
      .lt('start_at', endIso).gt('end_at', startIso).limit(5);
    const overlapBlocks = blocks.filter(b => b.start_at < endIso && b.end_at > startIso);
    if ((clash && clash.length) || overlapBlocks.length) {
      const lines = [
        ...(clash || []).map(c => `• ${c.client_name || D('Booking')}${c.booking_reference ? ` (${c.booking_reference})` : ''} · ${fmtInTz(c.start_at, tz)} – ${fmtInTz(c.end_at, tz)}`),
        ...overlapBlocks.map(b => `• ${D('Block')}: ${b.reason || b.block_type} · ${fmtInTz(b.start_at, tz)} – ${fmtInTz(b.end_at, tz)}`),
      ];
      const ok = await appConfirm(`${lines.join('\n')}\n${D('The booking stays as it is. Block the time anyway?')}`,
        { title: D('This time is already taken'), confirmLabel: D('Block anyway'), cancelLabel: D('Back'), danger: true });
      if (!ok) return;
    }
    const { data, error } = await supabase.from('listing_blocks').insert({
      listing_id: editing.id,
      start_at: startIso, end_at: endIso,
      block_type: newBlock.block_type, reason: newBlock.reason || null, notes: newBlock.notes || null,
    }).select().single();
    if (error) { setError(error.message); return; }
    setBlocks([...blocks, data as ListingBlock]);
    setNewBlock({ start_at: '', end_at: '', block_type: 'manual', reason: '', notes: '' });
    setShowBlockForm(false);
  }

  async function removeBlock(id: string) {
    await supabase.from('listing_blocks').delete().eq('id', id);
    setBlocks(blocks.filter(b => b.id !== id));
  }

  async function addFixedTime(dayIdx: number) {
    if (!editing || !tenant?.id) return;
    const { data, error } = await supabase.from('listing_fixed_start_times').insert({
      listing_id: editing.id,
      day_of_week: dayIdx, start_time: '09:00', is_active: true, sort_order: 0,
    }).select().single();
    if (error) { setError(error.message); return; }
    setFixedStartTimes([...fixedStartTimes, data as FixedStartTime]);
  }

  async function updateFixedTime(id: string, field: string, value: unknown) {
    await supabase.from('listing_fixed_start_times').update({ [field]: value }).eq('id', id);
    setFixedStartTimes(fixedStartTimes.map(f => f.id === id ? { ...f, [field]: value } as FixedStartTime : f));
  }

  async function removeFixedTime(id: string) {
    await supabase.from('listing_fixed_start_times').delete().eq('id', id);
    setFixedStartTimes(fixedStartTimes.filter(f => f.id !== id));
  }

  async function uploadPhotos(files: FileList) {
    if (!editing?.id || !tenant?.id) return;
    setUploadingPhoto(true);
    const newPhotos: string[] = [];
    for (const file of Array.from(files)) {
      const ext = file.name.split('.').pop()?.toLowerCase() || 'jpg';
      const fileName = `${tenant.slug}/${editing.id}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
      const { error: upErr } = await supabase.storage.from('listing-photos').upload(fileName, file);
      if (upErr) { setError(upErr.message); setUploadingPhoto(false); return; }
      const { data: urlData } = supabase.storage.from('listing-photos').getPublicUrl(fileName);
      newPhotos.push(urlData.publicUrl);
    }
    const updatedPhotos = [...(form.photos || []), ...newPhotos];
    setForm({ ...form, photos: updatedPhotos });
    const { error: dbErr } = await supabase.from('listings').update({ photos: updatedPhotos }).eq('id', editing.id);
    if (dbErr) { setError(dbErr.message); setUploadingPhoto(false); return; }
    setUploadingPhoto(false);
  }

  async function removePhoto(idx: number) {
    if (!editing?.id) return;
    const updatedPhotos = (form.photos || []).filter((_, i) => i !== idx);
    setForm({ ...form, photos: updatedPhotos });
    await supabase.from('listings').update({ photos: updatedPhotos }).eq('id', editing.id);
  }

  async function toggleActive(l: Listing) {
    await supabase.from('listings').update({ is_active: !l.is_active }).eq('id', l.id);
    setListings(prev => prev.map(x => x.id === l.id ? { ...x, is_active: !x.is_active } : x));
  }

  async function deleteListing() {
    if (!deleteId) return;
    await supabase.from('listings').delete().eq('id', deleteId);
    setListings(prev => prev.filter(x => x.id !== deleteId));
    setDeleteId(null);
  }

  function getReadiness(l: Listing): { ready: boolean; missing: string[] } {
    const missing: string[] = [];
    if (!l.slug) missing.push('URL slug');
    if (!l.capacity || l.capacity < 1) missing.push('Capacity');
    if (!l.currency) missing.push('Currency');
    if (!l.timezone) missing.push('Timezone');
    if (!l.photos?.length) missing.push('At least one photo');
    if (!l.online_booking_enabled) missing.push('Online booking enabled');
    if (!l.payment_mode) missing.push('Payment mode');
    if (l.payment_mode === 'deposit' && l.deposit_type === 'percentage' && (!l.deposit_percentage || l.deposit_percentage <= 0)) missing.push('Deposit percentage');
    if (l.payment_mode === 'deposit' && l.deposit_type === 'fixed' && (!l.deposit_fixed_amount || l.deposit_fixed_amount <= 0)) missing.push('Fixed deposit amount');
    // A deposit of nothing would charge the customer only the booking fee: choose Full Payment instead.
    if (l.payment_mode === 'deposit' && l.deposit_type !== 'percentage' && l.deposit_type !== 'fixed') missing.push('Deposit amount (or choose Full Payment)');
    if (l.payment_mode !== 'request_only' && (!l.hold_duration_minutes || l.hold_duration_minutes < 5)) missing.push('Hold duration (min 5 min)');
    return { ready: missing.length === 0, missing };
  }

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-border bg-[var(--card-bg)] px-4 py-5 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-primary to-primary-dark shadow-md">
              <Ship className="h-5 w-5 text-white" />
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight text-foreground">{D("Listings")}</h1>
              <p className="text-xs text-muted-foreground">{listings.length} listings · {listings.filter(l => l.is_active).length} active</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {tenant && (
              <a href={`${getAppUrl()}/r/${tenant.slug}`} target="_blank" rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-[var(--card-bg)] px-3 py-2 text-sm font-medium text-foreground hover:bg-secondary">
                <ExternalLink className="h-4 w-4" /> {D("View Public Page")}
              </a>
            )}
            {planConfig.maxListings < Infinity && (
              <span className="text-xs text-muted-foreground">
                {listings.length}/{planConfig.maxListings} listings
              </span>
            )}
            <Button onClick={openCreate} disabled={listingLimitReached} className="bg-[var(--brand-primary)] text-primary-foreground hover:bg-primary/90">
              <Plus className="mr-2 h-4 w-4" /> {D("New Listing")}
            </Button>
          </div>
        </div>
      </header>

      <main className="space-y-6 px-4 py-6 sm:px-6 lg:px-8">
        {error && (
          <div className="flex items-center gap-2 rounded-[18px] border border-destructive/20 bg-destructive/5 px-4 py-3 text-sm text-[#FB7185]">
            <span className="flex-1">{error}</span>
            <button onClick={() => setError(null)}><X className="h-4 w-4" /></button>
          </div>
        )}

        {loading ? (
          <div className="flex items-center justify-center py-20"><Loader2 className="h-6 w-6 animate-spin" /></div>
        ) : listings.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-4 py-20">
            <Anchor className="h-12 w-12 text-muted-foreground/40" />
            <p className="text-sm text-muted-foreground">{D("No listings yet. Create your first listing to get started.")}</p>
            <Button onClick={openCreate} className="bg-[var(--brand-primary)] text-primary-foreground"><Plus className="mr-2 h-4 w-4" />{D("New Listing")}</Button>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {listings.map((l) => {
              const readiness = getReadiness(l);
              return (
                <Card key={l.id} className={cn('overflow-hidden border-border shadow-sm transition-all hover:shadow-md', !l.is_active && 'opacity-60')}>
                  <div className="relative h-44 overflow-hidden bg-secondary">
                    {l.photos?.length > 0 ? (
                      <img src={l.photos[0]} alt={l.name} className="h-full w-full object-cover" />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center"><Ship className="h-10 w-10 text-muted-foreground/40" /></div>
                    )}
                    <div className="absolute right-2 top-2">
                      <Badge className={cn('border-0 text-xs font-semibold', l.is_active ? 'bg-[#86EFAC] text-success-foreground' : 'bg-secondary text-muted-foreground')}>
                        {l.is_active ? 'Active' : 'Hidden'}
                      </Badge>
                    </div>
                  </div>
                  <CardContent className="space-y-3 p-4">
                    <div>
                      <h3 className="text-sm font-bold text-foreground">{l.name}</h3>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        {l.boat_type && <span className="flex items-center gap-1"><Anchor className="h-3 w-3" />{l.boat_type}</span>}
                        {l.capacity && <span className="flex items-center gap-1"><Users className="h-3 w-3" />{l.capacity} guests</span>}
                        {l.location && <span className="flex items-center gap-1"><MapPin className="h-3 w-3" />{l.location}</span>}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {readiness.ready ? (
                        <Badge className="bg-[rgba(99,119,255,0.10)] text-xs text-[var(--brand-primary)]"><CheckCircle2 className="mr-1 h-3 w-3" />{D("Ready for Booking")}</Badge>
                      ) : (
                        <Badge className="bg-[rgba(251,191,36,0.12)] text-xs text-[#FCD34D]"><AlertCircle className="mr-1 h-3 w-3" />{D("Config Incomplete")}</Badge>
                      )}
                      {l.online_booking_enabled && <Badge className="bg-[rgba(99,119,255,0.10)] text-xs text-[var(--brand-primary)]">{D("Online Booking")}</Badge>}
                    </div>
                    {l.external_calendar_url && (
                      <div className="flex items-center gap-1.5 text-[10px]">
                        <Calendar className="h-3 w-3 text-purple-400" />
                        <span className="font-medium text-purple-400">TimeTree</span>
                        {ttSyncMap[l.id] ? (
                          <>
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                            <span className="text-muted-foreground">
                              {ttSyncMap[l.id].count} events · {timeAgo(ttSyncMap[l.id].last_sync)}
                            </span>
                          </>
                        ) : (
                          <>
                            <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                            <span className="text-muted-foreground">{D("Pending sync")}</span>
                          </>
                        )}
                      </div>
                    )}
                    {workerHealth && (
                      <div className="flex items-center gap-1.5 text-[10px]">
                        <Zap className="h-3 w-3 text-[var(--brand-primary)]" />
                        <span className="font-medium text-[var(--brand-primary)]">{D("Automations")}</span>
                        {(() => {
                          const minAgo = Math.round((Date.now() - new Date(workerHealth.last_check).getTime()) / 60000);
                          const healthy = workerHealth.success && minAgo < 10;
                          const warning = minAgo >= 10 && minAgo < 30;
                          return (
                            <>
                              <span className={`h-1.5 w-1.5 rounded-full ${healthy ? 'bg-emerald-400' : warning ? 'bg-amber-400' : 'bg-red-400'}`} />
                              <span className="text-muted-foreground">
                                {healthy ? 'Active' : warning ? 'Delayed' : 'Down'} · {timeAgo(workerHealth.last_check)}
                              </span>
                            </>
                          );
                        })()}
                      </div>
                    )}
                    <div className="flex items-center justify-between border-t border-border pt-3">
                      <div className="flex items-center gap-2">
                        <Switch checked={l.is_active} onCheckedChange={() => toggleActive(l)} />
                        <span className="text-[10px] text-muted-foreground">{l.is_active ? 'Visible' : 'Hidden'}</span>
                      </div>
                      <div className="flex items-center gap-1">
                        <button onClick={() => openEdit(l)} className="rounded-lg p-2 text-muted-foreground hover:bg-secondary hover:text-[var(--brand-primary)]">
                          <Settings className="h-4 w-4" />
                        </button>
                        <button onClick={(e) => { e.stopPropagation(); setDeleteId(l.id); }} className="rounded-lg p-2 text-muted-foreground hover:bg-destructive/10 hover:text-[#FB7185]">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </main>

      {/* Edit/Create Dialog */}
      <Dialog open={showDialog} onOpenChange={(v) => { if (!v) { setShowDialog(false); setEditing(null); setForm(defaultForm()); } }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto border-border bg-[var(--card-bg)] shadow-xl sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="text-foreground">{editing ? 'Edit Listing' : 'New Listing'}</DialogTitle>
          </DialogHeader>

          {/* Tabs */}
          <div className="flex flex-wrap gap-1 rounded-[18px] border border-border bg-[var(--card-bg)] p-1">
            {([
              { id: 'basic', label: 'Basic Info', icon: Ship },
              { id: 'pricing', label: 'Pricing', icon: DollarSign },
              { id: 'deposit', label: 'Deposit & Payment', icon: DollarSign },
              { id: 'availability', label: 'Availability', icon: Clock },
              { id: 'rules', label: 'Booking Rules', icon: Calendar },
              { id: 'website', label: 'Website & Booking', icon: Globe },
            ] as { id: Tab; label: string; icon: typeof Ship }[]).map(({ id, label, icon: Icon }) => (
              <button key={id} onClick={() => setTab(id)}
                className={cn('flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors',
                  tab === id ? 'bg-[var(--brand-primary)] text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
                <Icon className="h-3.5 w-3.5" /> {label}
              </button>
            ))}
          </div>

          {/* Basic Info Tab */}
          {tab === 'basic' && (
            <div className="space-y-4 py-2">
              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-muted-foreground">{D("Listing Name *")}</Label>
                <Input value={form.name || ''} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder={D("e.g. Sea Ray 230 Sundancer")} className="bg-[var(--card-bg)]" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-muted-foreground">{D("URL Slug")}</Label>
                  <Input value={form.slug || ''} onChange={(e) => setForm({ ...form, slug: e.target.value })} placeholder={D("auto-generated from name")} className="bg-[var(--card-bg)]" />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-muted-foreground">{D("Listing Type")}</Label>
                  <Input value={form.listing_type || 'boat'} onChange={(e) => setForm({ ...form, listing_type: e.target.value })} placeholder={D("boat, yacht, tour...")} className="bg-[var(--card-bg)]" />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-muted-foreground">{D("Booking Mode")}</Label>
                <div className="grid grid-cols-2 gap-2">
                  <button type="button"
                    onClick={() => setForm({ ...form, booking_mode: 'private' })}
                    className={`rounded-lg border-2 p-3 text-left transition-all ${form.booking_mode === 'shared' ? 'border-[var(--border-color)] opacity-60' : 'border-[var(--accent-color)]'}`}>
                    <div className="text-sm font-semibold" style={{ color: 'var(--foreground)' }}>{D("Private Charter")}</div>
                    <div className="text-xs mt-0.5" style={{ color: 'var(--muted-foreground)' }}>{D("One booking blocks the entire slot")}</div>
                  </button>
                  <button type="button"
                    onClick={() => setForm({ ...form, booking_mode: 'shared' })}
                    className={`rounded-lg border-2 p-3 text-left transition-all ${form.booking_mode === 'shared' ? 'border-[var(--accent-color)]' : 'border-[var(--border-color)] opacity-60'}`}>
                    <div className="text-sm font-semibold" style={{ color: 'var(--foreground)' }}>{D("Shared Experience")}</div>
                    <div className="text-xs mt-0.5" style={{ color: 'var(--muted-foreground)' }}>{D("Multiple bookings per slot up to capacity")}</div>
                  </button>
                </div>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-muted-foreground">{D("External Calendar (TimeTree)")}</Label>
                <Input value={form.external_calendar_url || ''} onChange={(e) => setForm({ ...form, external_calendar_url: e.target.value || null })} placeholder="https://timetreeapp.com/calendars/..." className="bg-[var(--card-bg)]" />
                {form.external_calendar_url && <p className="text-[10px] text-muted-foreground">{D("Events from this calendar will automatically block availability via the Chrome extension.")}</p>}
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-muted-foreground">{D("Short Description")}</Label>
                <Input value={form.short_description || ''} onChange={(e) => setForm({ ...form, short_description: e.target.value })} placeholder={D("One-line summary for cards")} className="bg-[var(--card-bg)]" />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-muted-foreground">{D("Full Description")}</Label>
                <Textarea value={form.full_description || form.description || ''} onChange={(e) => setForm({ ...form, full_description: e.target.value, description: e.target.value })} rows={3} className="resize-none bg-[var(--card-bg)]" />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-muted-foreground">{form.booking_mode === 'shared' ? 'Seats per Departure *' : 'Capacity *'}</Label>
                  <Input type="number" value={form.capacity ?? ''} onChange={(e) => setForm({ ...form, capacity: e.target.value === '' ? undefined : parseInt(e.target.value) })} className="bg-[var(--card-bg)]" />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-muted-foreground">{D("Min Guests")}</Label>
                  <Input type="number" value={form.minimum_guests ?? ''} onChange={(e) => setForm({ ...form, minimum_guests: e.target.value === '' ? undefined : parseInt(e.target.value) })} className="bg-[var(--card-bg)]" />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-muted-foreground">{D("Length (ft)")}</Label>
                  <Input type="number" value={form.length_ft ?? ''} onChange={(e) => setForm({ ...form, length_ft: e.target.value === '' ? undefined : parseFloat(e.target.value) })} className="bg-[var(--card-bg)]" />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-muted-foreground">{D("Boat Type")}</Label>
                  <Input value={form.boat_type || ''} onChange={(e) => setForm({ ...form, boat_type: e.target.value })} placeholder={D("Yacht")} className="bg-[var(--card-bg)]" />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-muted-foreground">{D("Year")}</Label>
                  <Input type="number" value={form.year ?? ''} onChange={(e) => setForm({ ...form, year: e.target.value === '' ? undefined : parseInt(e.target.value) })} className="bg-[var(--card-bg)]" />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-muted-foreground">{D("Location")}</Label>
                  <Input value={form.location || ''} onChange={(e) => setForm({ ...form, location: e.target.value })} placeholder="Marina Bay, FL" className="bg-[var(--card-bg)]" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-muted-foreground">{D("Currency")}</Label>
                  <Input value={form.currency || 'USD'} onChange={(e) => setForm({ ...form, currency: e.target.value })} className="bg-[var(--card-bg)]" />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-muted-foreground">{D("Timezone")}</Label>
                  <Input value={form.timezone || 'America/New_York'} onChange={(e) => setForm({ ...form, timezone: e.target.value })} className="bg-[var(--card-bg)]" />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-muted-foreground">{D("Amenities (comma separated)")}</Label>
                <Input value={(form.amenities || []).join(', ')} onChange={(e) => setForm({ ...form, amenities: e.target.value.split(',').map(s => s.trim()).filter(Boolean) })} placeholder={D("Cooler, Sound System, GPS")} className="bg-[var(--card-bg)]" />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-muted-foreground">{D("Meeting Point")}</Label>
                <Input value={form.meeting_point || ''} onChange={(e) => setForm({ ...form, meeting_point: e.target.value })} placeholder={D("Dock A, Slip 12")} className="bg-[var(--card-bg)]" />
              </div>
              <div className="flex items-center gap-3">
                <Switch checked={form.is_active ?? true} onCheckedChange={(v) => setForm({ ...form, is_active: v })} />
                <Label className="text-sm text-muted-foreground">{D("Visible on public page")}</Label>
              </div>

              {/* Photos */}
              <div className="space-y-2">
                <Label className="text-xs font-medium text-muted-foreground">{D("Photos")}</Label>
                {!editing && (
                  <p className="text-xs text-[#FCD34D]">{D("Save the listing first before uploading photos.")}</p>
                )}
                {editing && (
                  <>
                    <div className="grid grid-cols-3 gap-2">
                      {(form.photos || []).map((photo, idx) => (
                        <div key={idx} className="group relative aspect-square overflow-hidden rounded-lg border border-border bg-secondary">
                          <img src={photo} alt={`Photo ${idx + 1}`} className="h-full w-full object-cover" />
                          <button
                            onClick={() => removePhoto(idx)}
                            className="absolute right-1 top-1 rounded-full bg-black/60 p-1 text-white opacity-0 transition-opacity group-hover:opacity-100"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      ))}
                      <button
                        onClick={() => fileInputRef.current?.click()}
                        disabled={uploadingPhoto}
                        className="flex aspect-square items-center justify-center rounded-lg border-2 border-dashed border-border bg-card text-muted-foreground hover:border-primary hover:text-primary transition-colors"
                      >
                        {uploadingPhoto ? (
                          <Loader2 className="h-5 w-5 animate-spin" />
                        ) : (
                          <div className="flex flex-col items-center gap-1">
                            <Upload className="h-5 w-5" />
                            <span className="text-[10px]">{D("Upload")}</span>
                          </div>
                        )}
                      </button>
                    </div>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      multiple
                      className="hidden"
                      onChange={(e) => { if (e.target.files?.length) uploadPhotos(e.target.files); e.target.value = ''; }}
                    />
                    <p className="text-[10px] text-muted-foreground">{D("Click the upload button to add photos. The first photo is used as the cover image.")}</p>
                  </>
                )}
              </div>
            </div>
          )}

          {/* Pricing Tab */}
          {tab === 'pricing' && (
            <div className="space-y-4 py-2">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-foreground">{D("Pricing Options")}</h3>
                <Button size="sm" variant="outline" onClick={() => {
                  if (!editing) { setError('Save the listing first'); return; }
                  setPricingOptions([...pricingOptions, {
                    id: '', name: '', duration_minutes: 120, base_price: 0,
                    pricing_type: 'flat', minimum_guests: null, maximum_guests: null,
                    price_per_additional_guest: 0, included_guests: 0,
                    start_time_restriction: null, is_active: true, sort_order: pricingOptions.length,
                  }]);
                }}>
                  <Plus className="mr-1 h-3.5 w-3.5" /> {D("Add Option")}
                </Button>
              </div>
              {saveSuccess && <p className="text-xs text-primary">{D("Saved successfully!")}</p>}
              {!editing && <p className="text-xs text-[#FCD34D]">{D("Save the listing first before adding pricing options.")}</p>}
              {pricingOptions.length === 0 && editing && (
                <p className="text-xs text-muted-foreground">{D("No pricing options yet. Add at least one to enable online booking.")}</p>
              )}
              <div className="space-y-3">
                {pricingOptions.map((opt, idx) => (
                  <div key={idx} className="rounded-xl border border-border bg-card p-3 space-y-3">
                    <div className="grid grid-cols-2 gap-2">
                      <Input placeholder={D("Option name (e.g. 4 Hours)")} value={opt.name}
                        onChange={(e) => { const next = [...pricingOptions]; next[idx] = { ...opt, name: e.target.value }; setPricingOptions(next); }}
                        className="bg-[var(--card-bg)] text-sm" />
                      <Select value={opt.pricing_type} onValueChange={(v) => { const next = [...pricingOptions]; next[idx] = { ...opt, pricing_type: v }; setPricingOptions(next); }}>
                        <SelectTrigger className="bg-[var(--card-bg)] text-sm"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {PRICING_TYPES.map(pt => <SelectItem key={pt.value} value={pt.value}>{pt.label}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <Label className="text-[10px] text-muted-foreground">{D("Duration (min)")}</Label>
                        <Input type="number" value={opt.duration_minutes}
                          onChange={(e) => { const next = [...pricingOptions]; next[idx] = { ...opt, duration_minutes: parseInt(e.target.value) || 60 }; setPricingOptions(next); }}
                          className="bg-[var(--card-bg)] text-sm" />
                      </div>
                      <div>
                        <Label className="text-[10px] text-muted-foreground">{D("Base Price")}</Label>
                        <Input type="number" step="0.01" value={opt.base_price}
                          onChange={(e) => { const next = [...pricingOptions]; next[idx] = { ...opt, base_price: parseFloat(e.target.value) || 0 }; setPricingOptions(next); }}
                          className="bg-[var(--card-bg)] text-sm" />
                      </div>
                      <div>
                        <Label className="text-[10px] text-muted-foreground">{D("Start Time")}</Label>
                        <Input type="time" value={opt.start_time_restriction || ''}
                          onChange={(e) => { const next = [...pricingOptions]; next[idx] = { ...opt, start_time_restriction: e.target.value || null }; setPricingOptions(next); }}
                          className="bg-[var(--card-bg)] text-sm" />
                      </div>
                    </div>
                    {opt.pricing_type === 'flat_plus_additional_guest' && (
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <Label className="text-[10px] text-muted-foreground">{D("Included Guests")}</Label>
                          <Input type="number" value={opt.included_guests}
                            onChange={(e) => { const next = [...pricingOptions]; next[idx] = { ...opt, included_guests: parseInt(e.target.value) || 0 }; setPricingOptions(next); }}
                            className="bg-[var(--card-bg)] text-sm" />
                        </div>
                        <div>
                          <Label className="text-[10px] text-muted-foreground">{D("Add'l Guest Price")}</Label>
                          <Input type="number" step="0.01" value={opt.price_per_additional_guest}
                            onChange={(e) => { const next = [...pricingOptions]; next[idx] = { ...opt, price_per_additional_guest: parseFloat(e.target.value) || 0 }; setPricingOptions(next); }}
                            className="bg-[var(--card-bg)] text-sm" />
                        </div>
                      </div>
                    )}
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Switch checked={opt.is_active} onCheckedChange={() => togglePricingOptionActive(idx)} />
                        <span className="text-[10px] text-muted-foreground">{opt.is_active ? 'Active' : 'Inactive'}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <Button size="sm" variant="outline" onClick={() => savePricingOption(idx)} disabled={!opt.name?.trim()} className="border-primary/30 bg-primary/5 text-[var(--brand-primary)] hover:bg-primary/10 px-2 py-1 text-xs">
                          {opt.id ? 'Save' : 'Save'}
                        </Button>
                        <button onClick={() => deletePricingOption(idx)} className="rounded-lg p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-[#FB7185]">
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Deposit & Payment Tab */}
          {tab === 'deposit' && (
            <div className="space-y-4 py-2">
              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-muted-foreground">{D("Payment Mode")}</Label>
                <Select value={form.payment_mode || 'deposit'} onValueChange={(v) => setForm({ ...form, payment_mode: v })}>
                  <SelectTrigger className="bg-[var(--card-bg)]"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {PAYMENT_MODES.map(m => <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              {form.payment_mode === 'deposit' && (
                <>
                  <div className="space-y-1.5">
                    <Label className="text-xs font-medium text-muted-foreground">{D("Deposit Type")}</Label>
                    <Select value={form.deposit_type || 'percentage'} onValueChange={(v) => setForm({ ...form, deposit_type: v })}>
                      <SelectTrigger className="bg-[var(--card-bg)]"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {DEPOSIT_TYPES.map(d => <SelectItem key={d.value} value={d.value}>{d.label}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  {form.deposit_type === 'percentage' && (
                    <div className="space-y-1.5">
                      <Label className="text-xs font-medium text-muted-foreground">{D("Deposit Percentage (%)")}</Label>
                      <Input type="number" min="0" max="100" step="1" value={form.deposit_percentage ?? 30}
                        onChange={(e) => setForm({ ...form, deposit_percentage: parseFloat(e.target.value) || 0 })} className="bg-[var(--card-bg)]" />
                      <p className="text-[10px] text-muted-foreground">{D("Percentage of total to collect as deposit. Not hardcoded — each listing can have its own value.")}</p>
                    </div>
                  )}
                  {form.deposit_type === 'fixed' && (
                    <div className="space-y-1.5">
                      <Label className="text-xs font-medium text-muted-foreground">{D("Fixed Deposit Amount")}</Label>
                      <Input type="number" step="0.01" value={form.deposit_fixed_amount ?? 0}
                        onChange={(e) => setForm({ ...form, deposit_fixed_amount: parseFloat(e.target.value) || 0 })} className="bg-[var(--card-bg)]" />
                    </div>
                  )}
                </>
              )}
              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-muted-foreground">{D("Hold Duration (minutes)")}</Label>
                <Input type="number" min="5" step="5" value={form.hold_duration_minutes ?? 15}
                  onChange={(e) => setForm({ ...form, hold_duration_minutes: parseInt(e.target.value) || 15 })} className="bg-[var(--card-bg)]" />
                <p className="text-[10px] text-muted-foreground">{D("How long a booking hold lasts before expiring. Default: 15 minutes.")}</p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-muted-foreground">{D("Tax (%)")}</Label>
                  <Input type="number" min="0" max="100" step="0.01" value={form.tax_percentage ?? 0}
                    onChange={(e) => setForm({ ...form, tax_percentage: parseFloat(e.target.value) || 0 })} className="bg-[var(--card-bg)]" />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-muted-foreground">{D("Service Fee Type")}</Label>
                  <Select value={form.service_fee_type || 'none'} onValueChange={(v) => setForm({ ...form, service_fee_type: v })}>
                    <SelectTrigger className="bg-[var(--card-bg)]"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">{D("None")}</SelectItem>
                      <SelectItem value="percentage">{D("Percentage")}</SelectItem>
                      <SelectItem value="fixed">{D("Fixed Amount")}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              {form.service_fee_type === 'percentage' && (
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-muted-foreground">{D("Service Fee (%)")}</Label>
                  <Input type="number" min="0" step="0.01" value={form.service_fee_percentage ?? 0}
                    onChange={(e) => setForm({ ...form, service_fee_percentage: parseFloat(e.target.value) || 0 })} className="bg-[var(--card-bg)]" />
                </div>
              )}
              {form.service_fee_type === 'fixed' && (
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-muted-foreground">{D("Service Fee (Fixed)")}</Label>
                  <Input type="number" step="0.01" value={form.service_fee_fixed_amount ?? 0}
                    onChange={(e) => setForm({ ...form, service_fee_fixed_amount: parseFloat(e.target.value) || 0 })} className="bg-[var(--card-bg)]" />
                </div>
              )}
              <div className="border-t border-border pt-4 mt-4">
                <div className="flex items-center justify-between">
                  <div>
                    <Label className="text-xs font-medium text-foreground">{D("Captain Fee")}</Label>
                    <p className="text-[10px] text-muted-foreground mt-0.5">{D("Add an optional captain fee as a separate line item. Not included in deposit calculation.")}</p>
                  </div>
                  <Switch checked={form.captain_fee_enabled ?? false} onCheckedChange={(v) => setForm({ ...form, captain_fee_enabled: v })} />
                </div>
                {form.captain_fee_enabled && (
                  <div className="grid grid-cols-2 gap-3 mt-3">
                    <div className="space-y-1.5">
                      <Label className="text-xs font-medium text-muted-foreground">{D("Captain Fee ($)")}</Label>
                      <Input type="number" min="0" step="25" value={form.captain_fee_amount ?? 0}
                        onChange={(e) => setForm({ ...form, captain_fee_amount: parseFloat(e.target.value) || 0 })} className="bg-[var(--card-bg)]" />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs font-medium text-muted-foreground">{D("Fee Type")}</Label>
                      <Select value={form.captain_fee_type || 'per_trip'} onValueChange={(v) => setForm({ ...form, captain_fee_type: v })}>
                        <SelectTrigger className="bg-[var(--card-bg)]"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="per_trip">{D("Per Trip")}</SelectItem>
                          <SelectItem value="per_hour">{D("Per Hour")}</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                )}
              </div>
              <div className="border-t border-border pt-4 mt-4">
                <div className="flex items-center justify-between">
                  <div>
                    <Label className="text-xs font-medium text-foreground">{D("Fuel")}</Label>
                    <p className="text-[10px] text-muted-foreground mt-0.5">{D("Toggle off if fuel is not included. You can set an estimated cost for the customer to see.")}</p>
                  </div>
                  <Switch checked={form.fuel_included ?? true} onCheckedChange={(v) => setForm({ ...form, fuel_included: v })} />
                </div>
                {!form.fuel_included && (
                  <div className="space-y-1.5 mt-3">
                    <Label className="text-xs font-medium text-muted-foreground">{D("Estimated Fuel Cost ($)")}</Label>
                    <Input type="number" min="0" step="25" value={form.fuel_estimate ?? 0}
                      onChange={(e) => setForm({ ...form, fuel_estimate: parseFloat(e.target.value) || 0 })} className="bg-[var(--card-bg)]" />
                    <p className="text-[10px] text-muted-foreground">{D("Shown as an estimate to the customer. Actual cost may vary based on usage.")}</p>
                  </div>
                )}
              </div>
              <div className="border-t border-border pt-4 mt-4">
                <div className="flex items-center justify-between">
                  <div>
                    <Label className="text-xs font-medium text-foreground">{D("Security Deposit")}</Label>
                    <p className="text-[10px] text-muted-foreground mt-0.5">Pre-authorize an amount on the customer&apos;s card without charging. Released automatically if no damage claim.</p>
                  </div>
                  <Switch checked={form.security_deposit_enabled ?? false} onCheckedChange={(v) => setForm({ ...form, security_deposit_enabled: v })} />
                </div>
                {form.security_deposit_enabled && (
                  <div className="space-y-1.5 mt-3">
                    <Label className="text-xs font-medium text-muted-foreground">{D("Deposit Amount ($)")}</Label>
                    <Input type="number" min="0" step="50" value={form.security_deposit_amount ?? 0}
                      onChange={(e) => setForm({ ...form, security_deposit_amount: parseFloat(e.target.value) || 0 })} className="bg-[var(--card-bg)]" />
                    <p className="text-[10px] text-muted-foreground">This amount will be held (not charged) on the customer&apos;s card for up to 7 days. No Stripe fees unless you capture it.</p>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Availability Tab */}
          {tab === 'availability' && (
            <div className="space-y-4 py-2">
              <div>
                <h3 className="text-sm font-semibold text-foreground">{D("Operating Hours")}</h3>
                <p className="text-xs text-muted-foreground mt-0.5">Set when this listing is available. Times are in {form.timezone || 'America/New_York'}.</p>
              </div>
              {!editing && <p className="text-xs text-[#FCD34D]">{D("Save the listing first before configuring hours.")}</p>}
              {DAYS.map((day, dayIdx) => {
                const hours = operatingHours.filter(h => h.day_of_week === dayIdx);
                return (
                  <div key={day} className="flex items-start gap-3 rounded-lg border border-border bg-card p-3">
                    <div className="w-24 shrink-0 pt-1.5 text-sm font-medium text-foreground">{day}</div>
                    <div className="flex-1 space-y-2">
                      {hours.length === 0 ? (
                        <p className="text-xs text-muted-foreground">{D("Closed")}</p>
                      ) : hours.map((h, hIdx) => (
                        <div key={hIdx} className="flex items-center gap-2">
                          <Input type="time" value={h.start_time}
                            onChange={(e) => { const next = [...operatingHours]; const fi = next.findIndex(x => x.id === h.id); next[fi] = { ...h, start_time: e.target.value }; setOperatingHours(next); }}
                            className="bg-[var(--card-bg)] text-xs w-28" />
                          <span className="text-xs text-muted-foreground">{D("to")}</span>
                          <Input type="time" value={h.end_time}
                            onChange={(e) => { const next = [...operatingHours]; const fi = next.findIndex(x => x.id === h.id); next[fi] = { ...h, end_time: e.target.value }; setOperatingHours(next); }}
                            className="bg-[var(--card-bg)] text-xs w-28" />
                          <button onClick={async () => {
                            if (h.id) await supabase.from('listing_operating_hours').delete().eq('id', h.id);
                            setOperatingHours(operatingHours.filter(x => x.id !== h.id));
                          }} className="text-muted-foreground hover:text-destructive"><X className="h-3.5 w-3.5" /></button>
                        </div>
                      ))}
                      {editing && (
                        <button onClick={async () => {
                          const newHour = { listing_id: editing.id, day_of_week: dayIdx, start_time: '09:00', end_time: '17:00', is_active: true };
                          const { data } = await supabase.from('listing_operating_hours').insert(newHour).select().single();
                          if (data) setOperatingHours([...operatingHours, data as OperatingHour]);
                        }} className="text-xs text-primary hover:underline">+ Add hours</button>
                      )}
                    </div>
                  </div>
                );
              })}
              {editing && (
                <Button size="sm" variant="outline" onClick={async () => {
                  const mondayHours = operatingHours.filter(h => h.day_of_week === 1);
                  for (const dayIdx of [2, 3, 4, 5]) {
                    for (const h of mondayHours) {
                      await supabase.from('listing_operating_hours').insert({ listing_id: editing.id, day_of_week: dayIdx, start_time: h.start_time, end_time: h.end_time, is_active: true });
                    }
                  }
                  const { data } = await supabase.from('listing_operating_hours').select('*').eq('listing_id', editing.id).order('day_of_week');
                  setOperatingHours((data as OperatingHour[]) || []);
                }}>{D("Copy Monday to Tue-Fri")}</Button>
              )}

              {/* Fixed Start Times */}
              {form.slot_mode === 'fixed_times' && editing && (
                <div className="mt-6 space-y-3">
                  <div>
                    <h3 className="text-sm font-semibold text-foreground">{D("Fixed Departure Times")}</h3>
                    <p className="text-xs text-muted-foreground mt-0.5">{D("Set specific departure times for each day. Duration comes from the selected pricing option.")}</p>
                  </div>
                  {DAYS.map((day, dayIdx) => {
                    const times = fixedStartTimes.filter(f => f.day_of_week === dayIdx);
                    return (
                      <div key={day} className="flex items-start gap-3 rounded-lg border border-border bg-card p-3">
                        <div className="w-24 shrink-0 pt-1.5 text-sm font-medium text-foreground">{day}</div>
                        <div className="flex-1 space-y-2">
                          {times.length === 0 && <p className="text-xs text-muted-foreground">{D("No fixed times")}</p>}
                          {times.map((ft) => (
                            <div key={ft.id} className="flex items-center gap-2">
                              <Input type="time" value={ft.start_time}
                                onChange={(e) => updateFixedTime(ft.id, 'start_time', e.target.value)}
                                className="bg-[var(--card-bg)] text-xs w-28" />
                              <Switch checked={ft.is_active} onCheckedChange={(v) => updateFixedTime(ft.id, 'is_active', v)} />
                              <span className="text-[10px] text-muted-foreground">{ft.is_active ? 'Active' : 'Inactive'}</span>
                              <button onClick={() => removeFixedTime(ft.id)} className="text-muted-foreground hover:text-destructive"><X className="h-3.5 w-3.5" /></button>
                            </div>
                          ))}
                          <button onClick={() => addFixedTime(dayIdx)} className="text-xs text-primary hover:underline">+ Add time</button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Blocked Dates */}
              <div className="mt-6 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-semibold text-foreground">{D("Blocked Dates")}</h3>
                    <p className="text-xs text-muted-foreground mt-0.5">{D("Block time periods for maintenance, owner use, weather, etc.")}</p>
                  </div>
                  {editing && (
                    <Button size="sm" variant="outline" onClick={() => setShowBlockForm(!showBlockForm)}>
                      {showBlockForm ? 'Cancel' : <><Plus className="mr-1 h-3.5 w-3.5" />{D("Add Block")}</>}
                    </Button>
                  )}
                </div>
                {showBlockForm && editing && (
                  <div className="rounded-xl border border-border bg-card p-3 space-y-3">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <Label className="text-[10px] text-muted-foreground">{D("Start (date/time)")}</Label>
                        <Input type="datetime-local" value={newBlock.start_at}
                          onChange={(e) => setNewBlock({ ...newBlock, start_at: e.target.value })}
                          className="bg-[var(--card-bg)] text-sm" />
                      </div>
                      <div>
                        <Label className="text-[10px] text-muted-foreground">{D("End (date/time)")}</Label>
                        <Input type="datetime-local" value={newBlock.end_at}
                          onChange={(e) => setNewBlock({ ...newBlock, end_at: e.target.value })}
                          className="bg-[var(--card-bg)] text-sm" />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <Label className="text-[10px] text-muted-foreground">{D("Block Type")}</Label>
                        <Select value={newBlock.block_type} onValueChange={(v) => setNewBlock({ ...newBlock, block_type: v })}>
                          <SelectTrigger className="bg-[var(--card-bg)] text-sm"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="maintenance">{D("Maintenance")}</SelectItem>
                            <SelectItem value="owner_use">{D("Owner Use")}</SelectItem>
                            <SelectItem value="weather">{D("Weather")}</SelectItem>
                            <SelectItem value="private_event">{D("Private Event")}</SelectItem>
                            <SelectItem value="external_booking">{D("External Booking")}</SelectItem>
                            <SelectItem value="manual">{D("Manual")}</SelectItem>
                            <SelectItem value="other">{D("Other")}</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div>
                        <Label className="text-[10px] text-muted-foreground">{D("Reason")}</Label>
                        <Input value={newBlock.reason} onChange={(e) => setNewBlock({ ...newBlock, reason: e.target.value })} className="bg-[var(--card-bg)] text-sm" />
                      </div>
                    </div>
                    <div>
                      <Label className="text-[10px] text-muted-foreground">{D("Internal Notes")}</Label>
                      <Input value={newBlock.notes} onChange={(e) => setNewBlock({ ...newBlock, notes: e.target.value })} className="bg-[var(--card-bg)] text-sm" />
                    </div>
                    <Button size="sm" onClick={addBlock} disabled={!newBlock.start_at || !newBlock.end_at} className="bg-primary text-primary-foreground">{D("Add Block")}</Button>
                  </div>
                )}
                {blocks.length === 0 ? (
                  <p className="text-xs text-muted-foreground">{D("No blocks configured.")}</p>
                ) : (
                  <div className="space-y-2">
                    {blocks.map((b) => (
                      <div key={b.id} className="flex items-center justify-between rounded-lg border border-border bg-card p-3">
                        <div className="text-xs">
                          <span className="font-medium text-foreground">{b.block_type.replace(/_/g, ' ')}</span>
                          <span className="text-muted-foreground ml-2">{fmtInTz(b.start_at, form.timezone || 'UTC')} — {fmtInTz(b.end_at, form.timezone || 'UTC')}</span>
                          {b.reason && <span className="text-muted-foreground ml-2">({b.reason})</span>}
                        </div>
                        {b.external_source === 'nautium' ? (
                          <span className="text-[10px] text-muted-foreground" title="Synced from Nautium. Change it in Nautium.">Nautium</span>
                        ) : (
                          <button onClick={() => removeBlock(b.id)} className="text-muted-foreground hover:text-destructive"><Trash2 className="h-3.5 w-3.5" /></button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Booking Rules Tab */}
          {tab === 'rules' && (
            <div className="space-y-4 py-2">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-muted-foreground">{D("Buffer Before (min)")}</Label>
                  <Input type="number" min="0" value={form.buffer_before_minutes ?? 0}
                    onChange={(e) => setForm({ ...form, buffer_before_minutes: parseInt(e.target.value) || 0 })} className="bg-[var(--card-bg)]" />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-muted-foreground">{D("Buffer After (min)")}</Label>
                  <Input type="number" min="0" value={form.buffer_after_minutes ?? 0}
                    onChange={(e) => setForm({ ...form, buffer_after_minutes: parseInt(e.target.value) || 0 })} className="bg-[var(--card-bg)]" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-muted-foreground">{D("Minimum Notice (hours)")}</Label>
                  <Input type="number" min="0" value={form.minimum_notice_hours ?? 24}
                    onChange={(e) => setForm({ ...form, minimum_notice_hours: parseInt(e.target.value) || 0 })} className="bg-[var(--card-bg)]" />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-muted-foreground">{D("Max Advance (days)")}</Label>
                  <Input type="number" min="1" value={form.maximum_advance_days ?? 365}
                    onChange={(e) => setForm({ ...form, maximum_advance_days: parseInt(e.target.value) || 365 })} className="bg-[var(--card-bg)]" />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-muted-foreground">{D("Slot Mode")}</Label>
                <Select value={form.slot_mode || 'interval'} onValueChange={(v) => setForm({ ...form, slot_mode: v })}>
                  <SelectTrigger className="bg-[var(--card-bg)]"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {SLOT_MODES.map(m => <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              {form.slot_mode === 'interval' && (
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-muted-foreground">{D("Slot Interval (minutes)")}</Label>
                  <Input type="number" min="15" step="15" value={form.slot_interval_minutes ?? 60}
                    onChange={(e) => setForm({ ...form, slot_interval_minutes: parseInt(e.target.value) || 60 })} className="bg-[var(--card-bg)]" />
                </div>
              )}
              <div className="space-y-3 rounded-lg border border-border bg-card p-3">
                <div className="flex items-center gap-3">
                  <Switch checked={form.online_booking_enabled ?? false} onCheckedChange={(v) => setForm({ ...form, online_booking_enabled: v })} />
                  <Label className="text-sm text-muted-foreground">{D("Enable Online Booking")}</Label>
                </div>
                <div className="flex items-center gap-3">
                  <Switch checked={form.request_to_book_enabled ?? false} onCheckedChange={(v) => setForm({ ...form, request_to_book_enabled: v })} />
                  <Label className="text-sm text-muted-foreground">{D("Allow Request to Book")}</Label>
                </div>
                {form.request_to_book_enabled && (
                  <div className="flex items-center gap-3 pl-4">
                    <Switch checked={form.request_blocks_availability ?? false} onCheckedChange={(v) => setForm({ ...form, request_blocks_availability: v })} />
                    <Label className="text-xs text-muted-foreground">{D("Pending requests block the time slot")}</Label>
                  </div>
                )}
                <div className="flex items-center gap-3">
                  <Switch checked={form.instant_booking ?? true} onCheckedChange={(v) => setForm({ ...form, instant_booking: v })} />
                  <Label className="text-sm text-muted-foreground">{D("Instant Booking (no approval needed)")}</Label>
                </div>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-muted-foreground">{D("Cancellation Policy")}</Label>
                <Textarea value={form.cancellation_policy_text || ''} onChange={(e) => setForm({ ...form, cancellation_policy_text: e.target.value })} rows={2} className="resize-none bg-[var(--card-bg)] text-sm" placeholder={D("Free cancellation up to 48 hours before...")} />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-muted-foreground">{D("Customer Instructions")}</Label>
                <Textarea value={form.customer_instructions || ''} onChange={(e) => setForm({ ...form, customer_instructions: e.target.value })} rows={2} className="resize-none bg-[var(--card-bg)] text-sm" placeholder={D("Arrive 15 minutes early...")} />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-muted-foreground">{D("Meeting Instructions")}</Label>
                <Textarea value={form.meeting_instructions || ''} onChange={(e) => setForm({ ...form, meeting_instructions: e.target.value })} rows={2} className="resize-none bg-[var(--card-bg)] text-sm" placeholder={D("Meet at Dock A...")} />
              </div>
            </div>
          )}

          {/* Website & Booking Tab */}
          {tab === 'website' && (
            <div className="space-y-4 py-2">
              {editing && tenant ? (
                <EmbedLinksSection
                  tenantSlug={tenant.slug}
                  listingSlug={form.slug || ''}
                  listingName={form.name || ''}
                  status={{
                    is_active: form.is_active ?? true,
                    online_booking_enabled: form.online_booking_enabled ?? false,
                    slug: form.slug ?? null,
                    updated_at: (editing as Listing).updated_at || null,
                  }}
                  onRegenerateSlug={() => {
                    const newSlug = (form.name || 'listing').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
                    setForm({ ...form, slug: newSlug });
                  }}
                />
              ) : (
                <p className="text-xs text-[#FCD34D]">{D("Save the listing first to access website and booking links.")}</p>
              )}
              <div className="rounded-lg border border-border bg-card p-4">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-3">{D("Listing Readiness")}</h4>
                <div className="space-y-2">
                  {[
                    { label: 'Has name', ok: !!form.name?.trim() },
                    { label: 'Has slug', ok: !!form.slug?.trim() },
                    { label: 'Has photos', ok: (form.photos?.length || 0) > 0 },
                    { label: 'Has capacity set', ok: (form.capacity || 0) > 0 },
                    { label: 'Has currency', ok: !!form.currency },
                    { label: 'Has timezone', ok: !!form.timezone },
                    { label: 'Has saved active pricing options', ok: pricingOptions.filter(p => p.is_active && p.id).length > 0 },
                    { label: 'Online booking enabled', ok: !!form.online_booking_enabled },
                    { label: 'Has operating hours', ok: operatingHours.length > 0 },
                    { label: 'Has valid payment config', ok: !!form.payment_mode && (form.payment_mode !== 'deposit' || form.deposit_type === 'none' || (form.deposit_type === 'percentage' && (form.deposit_percentage || 0) > 0) || (form.deposit_type === 'fixed' && (form.deposit_fixed_amount || 0) > 0)) },
                    { label: 'Has valid hold duration', ok: form.payment_mode !== 'request_only' ? (form.hold_duration_minutes || 0) >= 5 : true },
                    { label: 'Slot mode implemented', ok: form.slot_mode === 'interval' || form.slot_mode === 'fixed_times' },
                  ].map((check) => (
                    <div key={check.label} className="flex items-center gap-2 text-xs">
                      {check.ok ? <CheckCircle2 className="h-4 w-4 text-[var(--brand-primary)]" /> : <AlertCircle className="h-4 w-4 text-[#FCD34D]" />}
                      <span className={check.ok ? 'text-foreground' : 'text-muted-foreground'}>{check.label}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {error && (
            <p className="rounded-lg border border-destructive/30 bg-[rgba(251,113,133,0.12)] px-3 py-2 text-xs text-[#FB7185]">{error}</p>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => { setShowDialog(false); setEditing(null); setForm(defaultForm()); }} className="border-border bg-card">{D("Cancel")}</Button>
            <Button onClick={save} disabled={saving || !form.name?.trim()} className="bg-primary text-primary-foreground hover:bg-primary/90">
              {saving ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />{D("Saving...")}</> : editing ? 'Save Changes' : 'Create Listing'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete confirmation */}
      <Dialog open={!!deleteId} onOpenChange={(v) => !v && setDeleteId(null)}>
        <DialogContent className="border-border bg-card shadow-xl sm:max-w-sm">
          <DialogHeader><DialogTitle className="text-foreground">{D("Delete Listing?")}</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">{D("This will permanently remove the listing and all its pricing options.")}</p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteId(null)} className="border-border bg-card">{D("Cancel")}</Button>
            <Button onClick={deleteListing} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">{D("Delete")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
