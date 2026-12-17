'use client';

// "Customer emails" in Booking settings: reply-to address, a custom message added
// to every customer email, which emails are sent, and when the reminder goes out.

import { useEffect, useState } from 'react';
import { Mail, Loader2, Check } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { D } from '@/lib/dashboard-i18n';

type Form = {
  email_reply_to: string;
  email_custom_message: string;
  email_confirmation_enabled: boolean;
  email_reminder_enabled: boolean;
  email_reminder_hours: number;
  email_owner_notify_enabled: boolean;
  email_arrive_minutes: string;
  email_whatsapp: string;
};

function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint: string }) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-4 py-2">
      <span>
        <span className="block text-sm font-medium text-foreground">{label}</span>
        <span className="block text-xs text-muted-foreground">{hint}</span>
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${checked ? 'bg-[var(--brand-primary)]' : 'bg-gray-300'}`}
      >
        <span className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-6' : 'translate-x-1'}`} />
      </button>
    </label>
  );
}

export function CustomerEmailsCard({ tenantId }: { tenantId: string }) {
  const [form, setForm] = useState<Form | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    supabase.from('tenants')
      .select('email, email_reply_to, email_custom_message, email_confirmation_enabled, email_reminder_enabled, email_reminder_hours, email_owner_notify_enabled, email_arrive_minutes, email_whatsapp')
      .eq('id', tenantId).maybeSingle()
      .then(({ data }) => {
        if (!data) return;
        setForm({
          email_reply_to: data.email_reply_to || data.email || '',
          email_custom_message: data.email_custom_message || '',
          email_confirmation_enabled: !!data.email_confirmation_enabled,
          email_reminder_enabled: !!data.email_reminder_enabled,
          email_reminder_hours: Number(data.email_reminder_hours) || 24,
          email_owner_notify_enabled: !!data.email_owner_notify_enabled,
          email_arrive_minutes: data.email_arrive_minutes ? String(data.email_arrive_minutes) : '',
          email_whatsapp: data.email_whatsapp || '',
        });
      });
  }, [tenantId]);

  async function save() {
    if (!form) return;
    const reply = form.email_reply_to.trim();
    if (reply && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(reply)) { setError(D('Enter a valid email address.')); return; }
    setSaving(true); setError(null); setSaved(false);
    const wa = form.email_whatsapp.trim();
    if (wa && wa.replace(/\D/g, '').length < 8) { setError(D('Enter the WhatsApp number with country code, e.g. +52 624 123 4567.')); return; }
    const arriveRaw = Math.round(Number(form.email_arrive_minutes) || 0);
    const arrive = arriveRaw > 0 ? Math.min(240, arriveRaw) : null;
    const hours = Math.min(168, Math.max(1, Math.round(Number(form.email_reminder_hours) || 24)));
    const { error: err } = await supabase.from('tenants').update({
      email_reply_to: reply || null,
      email_custom_message: form.email_custom_message.trim() || null,
      email_confirmation_enabled: form.email_confirmation_enabled,
      email_reminder_enabled: form.email_reminder_enabled,
      email_reminder_hours: hours,
      email_owner_notify_enabled: form.email_owner_notify_enabled,
      email_arrive_minutes: arrive,
      email_whatsapp: wa || null,
    }).eq('id', tenantId);
    setSaving(false);
    if (err) setError(err.message);
    else { setSaved(true); setTimeout(() => setSaved(false), 2500); }
  }

  return (
    <section className="rounded-2xl border border-border bg-[var(--card-bg)] p-6 shadow-sm">
      <div className="mb-1 flex items-center gap-2">
        <Mail className="h-5 w-5 text-[var(--brand-primary)]" />
        <h2 className="text-sm font-bold uppercase tracking-wider text-foreground">{D('Customer emails')}</h2>
      </div>
      <p className="mb-4 text-xs text-muted-foreground">
        {D('Emails go out with your business name and logo. When a customer replies, it reaches your email.')}
      </p>

      {!form ? <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /> : (
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label className="text-xs font-medium text-muted-foreground">{D('Your email (replies and new booking notices)')}</Label>
            <Input type="email" value={form.email_reply_to} onChange={e => setForm({ ...form, email_reply_to: e.target.value })} placeholder="reservations@yourbusiness.com" className="bg-[var(--card-bg)]" />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs font-medium text-muted-foreground">{D('WhatsApp for customers (optional)')}</Label>
              <Input type="tel" inputMode="tel" value={form.email_whatsapp} onChange={e => setForm({ ...form, email_whatsapp: e.target.value })} placeholder="+52 624 123 4567" className="bg-[var(--card-bg)]" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-medium text-muted-foreground">{D('Arrive how many minutes before? (optional)')}</Label>
              <Input type="number" min={0} max={240} inputMode="numeric" value={form.email_arrive_minutes} onChange={e => setForm({ ...form, email_arrive_minutes: e.target.value })} placeholder="15" className="bg-[var(--card-bg)]" />
            </div>
          </div>
          <p className="-mt-2 text-[11px] text-muted-foreground">{D('Customer emails show your email and WhatsApp as clickable contacts, and the arrival time highlighted.')}</p>

          <div className="space-y-1.5">
            <Label className="text-xs font-medium text-muted-foreground">{D('Message added to customer emails (optional)')}</Label>
            <Textarea rows={3} value={form.email_custom_message} onChange={e => setForm({ ...form, email_custom_message: e.target.value })}
              placeholder={D('E.g. what to bring, how to pay the balance, your WhatsApp…')} className="bg-[var(--card-bg)]" />
            <p className="text-[11px] text-muted-foreground">{D('The meeting point and cancellation policy of each boat are added automatically.')}</p>
          </div>

          <div className="divide-y divide-border rounded-xl border border-border px-4">
            <Toggle checked={form.email_confirmation_enabled} onChange={v => setForm({ ...form, email_confirmation_enabled: v })}
              label={D('Booking confirmation')} hint={D('Sent to the customer as soon as the payment is confirmed.')} />
            <div>
              <Toggle checked={form.email_reminder_enabled} onChange={v => setForm({ ...form, email_reminder_enabled: v })}
                label={D('Reminder before the trip')} hint={D('Time, meeting point and your message.')} />
              {form.email_reminder_enabled && (
                <div className="flex items-center gap-2 pb-3 text-sm text-muted-foreground">
                  <Input type="number" min={1} max={168} value={form.email_reminder_hours}
                    onChange={e => setForm({ ...form, email_reminder_hours: Number(e.target.value) })} className="h-8 w-20 bg-[var(--card-bg)]" />
                  {D('hours before the trip')}
                </div>
              )}
            </div>
            <Toggle checked={form.email_owner_notify_enabled} onChange={v => setForm({ ...form, email_owner_notify_enabled: v })}
              label={D('Email me for each new booking')} hint={D('Sent to your email above.')} />
          </div>

          {error && <p className="text-sm text-red-600">{error}</p>}
          <div className="flex items-center gap-3">
            <Button onClick={save} disabled={saving} className="bg-[var(--brand-primary)] text-primary-foreground">
              {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}{D('Save emails')}
            </Button>
            {saved && <span className="flex items-center gap-1 text-xs text-green-600"><Check className="h-4 w-4" />{D('Saved')}</span>}
          </div>
        </div>
      )}
    </section>
  );
}
