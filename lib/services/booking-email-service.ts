// Customer emails for online bookings: confirmation (when the payment is confirmed),
// reminder (N hours before the trip) and a "new booking" notice to the business.
// Sent through Resend with the business's own name; replies go to the business.
// Each email is sent at most once per reservation (timestamps on the reservation).

import { supabaseAdmin } from '@/lib/supabase-server';
import { getPlatformSecret } from '@/lib/integrations/platform-secret-service';
import { createHmac } from 'crypto';

type Lang = 'en' | 'es';

// Sender: the verified Nautium domain for businesses that come from Nautium.
const FROM_ADDRESS_NAUTIUM = process.env.BOOKING_EMAIL_FROM_NAUTIUM || 'bookings@nautium.app';
const FROM_ADDRESS_DEFAULT = process.env.BOOKING_EMAIL_FROM || FROM_ADDRESS_NAUTIUM;

const TXT: Record<Lang, Record<string, string>> = {
  en: {
    confirmedSubject: 'Your booking is confirmed',
    reminderSubject: 'Reminder: your trip is coming up',
    hi: 'Hi',
    confirmedIntro: 'Thank you for your booking. Here are the details:',
    reminderIntro: 'This is a reminder of your upcoming trip:',
    reference: 'Booking reference',
    boat: 'Boat',
    package: 'Package',
    date: 'Date',
    time: 'Time',
    guests: 'Guests',
    paid: 'Paid',
    price: 'Trip price',
    bookingFee: 'Booking fee',
    totalPaid: 'Total paid',
    whatsappBtn: 'Message us on WhatsApp',
    balance: 'Balance due',
    questions: 'Questions? Just reply to this email.',
    seeYou: 'See you on board!',
    ownerSubject: 'New online booking',
    ownerIntro: 'You have a new online booking:',
    customer: 'Customer',
    email: 'Email',
    phone: 'Phone',
    meeting: 'Meeting point',
    cancellation: 'Cancellation policy',
    arrive: 'Please arrive {n} minutes before departure.',
    contactUs: 'Questions? Contact us:',
    cancelledSubject: 'Your booking has been cancelled',
    cancelledIntro: 'your booking has been cancelled. These were the details:',
    reason: 'Reason',
    refundTitle: 'Refund conditions',
    refundNote: 'If a refund applies under these conditions, it will be sent to the card you paid with.',
    balanceSubject: 'Pay the rest of your booking',
    balanceIntro: 'your trip is coming up. This is what is left to pay — you can pay it securely online:',
    payBtn: 'Pay {amount} now',
  },
  es: {
    confirmedSubject: 'Tu reserva está confirmada',
    reminderSubject: 'Recordatorio: tu salida es pronto',
    hi: 'Hola',
    confirmedIntro: 'Gracias por tu reserva. Estos son los detalles:',
    reminderIntro: 'Te recordamos tu próxima salida:',
    reference: 'Referencia',
    boat: 'Barco',
    package: 'Paquete',
    date: 'Fecha',
    time: 'Hora',
    guests: 'Personas',
    paid: 'Pagado',
    price: 'Precio del viaje',
    bookingFee: 'Cargo por reserva',
    totalPaid: 'Total pagado',
    whatsappBtn: 'Escríbenos por WhatsApp',
    balance: 'Saldo pendiente',
    questions: '¿Preguntas? Responde a este correo.',
    seeYou: '¡Nos vemos a bordo!',
    ownerSubject: 'Nueva reserva online',
    ownerIntro: 'Tienes una nueva reserva online:',
    customer: 'Cliente',
    email: 'Correo',
    phone: 'Teléfono',
    meeting: 'Punto de encuentro',
    cancellation: 'Política de cancelación',
    arrive: 'Por favor llega {n} minutos antes de la salida.',
    contactUs: '¿Preguntas? Contáctanos:',
    cancelledSubject: 'Tu reserva ha sido cancelada',
    cancelledIntro: 'tu reserva ha sido cancelada. Estos eran los detalles:',
    reason: 'Motivo',
    refundTitle: 'Condiciones de reembolso',
    refundNote: 'Si corresponde un reembolso según estas condiciones, se hará a la tarjeta con la que pagaste.',
    balanceSubject: 'Paga el resto de tu reserva',
    balanceIntro: 'tu salida se acerca. Esto es lo que queda por pagar; puedes pagarlo online de forma segura:',
    payBtn: 'Pagar {amount} ahora',
  },
};

// wa.me needs digits only, with country code (e.g. +52 624 123 4567 → 526241234567).
export function whatsappLink(raw: unknown): string | null {
  const digits = String(raw ?? '').replace(/\D/g, '');
  return digits.length >= 8 ? `https://wa.me/${digits}` : null;
}

async function resendKey(): Promise<string | null> {
  return (await getPlatformSecret('resend', 'RESEND_API_KEY', 'production'))
    || (await getPlatformSecret('resend', 'RESEND_API_KEY', 'test'))
    || process.env.RESEND_API_KEY
    || null;
}

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

function money(n: unknown, currency: string, lang: Lang) {
  return new Intl.NumberFormat(lang === 'es' ? 'es-MX' : 'en-US', { style: 'currency', currency: currency || 'USD' }).format(Number(n) || 0);
}

function dateParts(iso: string, endIso: string | null, tz: string, lang: Lang) {
  const loc = lang === 'es' ? 'es-MX' : 'en-US';
  const d = new Date(iso);
  const date = d.toLocaleDateString(loc, { timeZone: tz, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const t = (x: Date) => x.toLocaleTimeString(loc, { timeZone: tz, hour: '2-digit', minute: '2-digit' });
  return { date: date.charAt(0).toUpperCase() + date.slice(1), time: endIso ? `${t(d)} – ${t(new Date(endIso))}` : t(d) };
}

type Ctx = {
  reservation: Record<string, any>;
  listing: Record<string, any>;
  tenant: Record<string, any>;
  optionName: string | null;
  lang: Lang;
  showPolicies?: boolean;
  cancelled?: { reason?: string | null };
  cta?: { href: string; label: string };
};

async function loadContext(reservationId: string): Promise<Ctx | null> {
  const { data: reservation } = await supabaseAdmin.from('reservations').select('*').eq('id', reservationId).maybeSingle();
  if (!reservation) return null;
  const [{ data: listing }, { data: tenant }] = await Promise.all([
    supabaseAdmin.from('listings').select('*').eq('id', reservation.listing_id).maybeSingle(),
    supabaseAdmin.from('tenants').select('*').eq('id', reservation.tenant_id).maybeSingle(),
  ]);
  if (!listing || !tenant) return null;
  const lang: Lang = reservation.customer_language === 'es' ? 'es' : 'en';
  return { reservation, listing, tenant, optionName: null, lang };
}

function layout(ctx: Ctx, title: string, intro: string, rows: [string, string][], footer: string) {
  const { tenant, lang } = ctx;
  const t = TXT[lang];
  const color = tenant.primary_color || '#2563eb';
  const { listing } = ctx;
  const block = (label: string, text: unknown) => text ? `<div style="margin:16px 0 0"><div style="font-size:12px;font-weight:600;color:#64748b;text-transform:uppercase;letter-spacing:.04em">${esc(label)}</div><div style="margin-top:4px;color:#334155;font-size:14px;line-height:1.55;white-space:pre-line">${esc(text)}</div></div>` : '';
  const extras = ctx.cancelled
    ? block(t.reason, ctx.cancelled.reason) + block(t.refundTitle, [listing.cancellation_policy_text, Number(ctx.reservation.amount_paid) > 0 ? t.refundNote : ''].filter(Boolean).join('\n\n'))
    : ctx.showPolicies === false ? '' : block(t.meeting, [listing.meeting_point, listing.meeting_instructions].filter(Boolean).join('\n')) + block(t.cancellation, listing.cancellation_policy_text);
  const arriveMin = Number(tenant.email_arrive_minutes) || 0;
  const arrive = ctx.cancelled || ctx.showPolicies === false || arriveMin <= 0 ? ''
    : `<div style="margin:18px 0 0;padding:12px 16px;background:#fff7ed;border-left:4px solid ${esc(color)};border-radius:8px;color:#0f172a;font-size:15px;font-weight:600">⏰ ${esc(t.arrive.replace('{n}', String(arriveMin)))}</div>`;
  const reply = tenant.email_reply_to || tenant.email || '';
  const wa = whatsappLink(tenant.email_whatsapp);
  const link = (href: string, text: string) => `<a href="${esc(href)}" style="color:${esc(color)};font-weight:600;text-decoration:none">${esc(text)}</a>`;
  const contactParts = [
    reply ? `✉️ ${link(`mailto:${reply}`, reply)}` : '',
    wa ? `💬 ${link(wa, `WhatsApp ${String(tenant.email_whatsapp).trim()}`)}` : '',
  ].filter(Boolean);
  const waButton = wa && footer
    ? `<div style="margin:20px 0 0;text-align:center"><a href="${esc(wa)}" style="display:inline-block;background:#25D366;color:#ffffff;font-weight:700;font-size:15px;text-decoration:none;padding:12px 22px;border-radius:12px">💬 ${esc(t.whatsappBtn)}</a></div>`
    : '';
  const footerHtml = !footer ? ''
    : ctx.showPolicies !== false && contactParts.length
      ? `<p style="margin:22px 0 0;color:#475569;font-size:14px;line-height:1.7">${esc(t.contactUs)}<br>${contactParts.join('<br>')}</p>`
      : `<p style="margin:22px 0 0;color:#475569;font-size:14px">${esc(footer)}</p>`;
  const custom = !ctx.cancelled && tenant.email_custom_message ? `<div style="margin:20px 0 0;padding:14px 16px;background:#f8fafc;border-radius:10px;color:#334155;font-size:14px;line-height:1.55;white-space:pre-line">${esc(tenant.email_custom_message)}</div>` : '';
  const logo = tenant.logo_url
    ? `<img src="${esc(tenant.logo_url)}" alt="${esc(tenant.name)}" style="max-height:48px;max-width:220px">`
    : `<div style="font-size:20px;font-weight:700;color:#0f172a">${esc(tenant.name)}</div>`;
  return `<!doctype html><html><body style="margin:0;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif">
<table width="100%" cellpadding="0" cellspacing="0" style="padding:24px 12px"><tr><td align="center">
<table width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px;overflow:hidden">
<tr><td style="padding:24px 28px;border-bottom:4px solid ${esc(color)}">${logo}</td></tr>
<tr><td style="padding:28px">
<h1 style="margin:0 0 8px;font-size:22px;color:#0f172a">${esc(title)}</h1>
<p style="margin:0 0 18px;color:#475569;font-size:15px">${esc(intro)}</p>
<table width="100%" cellpadding="0" cellspacing="0" style="font-size:14px;color:#0f172a">
${rows.map(([k, v]) => `<tr><td style="padding:8px 0;color:#64748b;border-bottom:1px solid #f1f5f9">${esc(k)}</td><td style="padding:8px 0;text-align:right;font-weight:600;border-bottom:1px solid #f1f5f9">${esc(v)}</td></tr>`).join('')}
</table>
${ctx.cta ? `<div style="margin:22px 0 4px;text-align:center"><a href="${esc(ctx.cta.href)}" style="display:inline-block;background:${esc(color)};color:#ffffff;font-weight:700;font-size:16px;text-decoration:none;padding:14px 26px;border-radius:12px">${esc(ctx.cta.label)}</a></div>` : ''}
${arrive}
${extras}
${custom}
${waButton}
${footerHtml}
<p style="margin:6px 0 0;color:#475569;font-size:14px">${ctx.cancelled ? '' : esc(t.seeYou) + '<br>'}<strong>${esc(tenant.name)}</strong>${tenant.phone ? ` · ${esc(tenant.phone)}` : ''}</p>
</td></tr></table></td></tr></table></body></html>`;
}

function bookingRows(ctx: Ctx): [string, string][] {
  const { reservation: r, listing, lang, optionName } = ctx;
  const t = TXT[lang];
  const tz = r.timezone || listing.timezone || 'UTC';
  const { date, time } = dateParts(r.start_at, r.end_at, tz, lang);
  const rows: [string, string][] = [
    [t.reference, r.booking_reference],
    [t.boat, listing.name],
  ];
  if (optionName) rows.push([t.package, optionName]);
  rows.push([t.date, date], [t.time, time], [t.guests, String(r.guest_count ?? '')]);
  const cur = r.currency || listing.currency || 'USD';
  // Show everything the guest was charged: trip price + booking fee = total paid.
  const fee = Number(r.booking_fee_amount) || 0;
  if (fee > 0 && Number(r.amount_paid) > 0) {
    rows.push([t.price, money(r.total_amount, cur, lang)], [t.bookingFee, money(fee, cur, lang)], [t.totalPaid, money(Number(r.amount_paid) + fee, cur, lang)]);
  } else if (Number(r.amount_paid) > 0) rows.push([t.paid, money(r.amount_paid, cur, lang)]);
  if (Number(r.balance_due) > 0) rows.push([t.balance, money(r.balance_due, cur, lang)]);
  return rows;
}

// Businesses linked to Nautium: Nautium sends the email with its own Resend account
// (same signed channel as the booking sync), so Operan needs no Resend key for them.
async function sendViaNautium(listingId: string, payload: Record<string, unknown>) {
  const { data: link } = await supabaseAdmin.from('nautium_sync_links')
    .select('endpoint_url, signing_secret').eq('listing_id', listingId).eq('is_active', true).maybeSingle();
  if (!link?.endpoint_url || !link.signing_secret) return null;
  const url = String(link.endpoint_url).replace(/\/operan-webhook\/?$/, '/operan-email');
  if (url === link.endpoint_url) return null;
  const body = JSON.stringify({ listing_id: listingId, ...payload });
  const t = Math.floor(Date.now() / 1000);
  const v1 = createHmac('sha256', link.signing_secret).update(`${t}.${body}`).digest('hex');
  const resp = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-OPERAN-Signature': `t=${t},v1=${v1}` }, body });
  if (!resp.ok) return { ok: false, error: `Nautium ${resp.status}: ${(await resp.text().catch(() => '')).slice(0, 200)}` };
  return { ok: true };
}

async function send(params: { to: string; subject: string; html: string; fromName: string; replyTo?: string | null; tenant: Record<string, any>; listingId?: string }) {
  if (params.tenant.powered_by === 'nautium' && params.listingId) {
    const viaNautium = await sendViaNautium(params.listingId, {
      to: params.to, subject: params.subject, html: params.html, from_name: params.fromName, reply_to: params.replyTo || null,
    });
    if (viaNautium) return viaNautium;
  }
  const key = await resendKey();
  if (!key) return { ok: false, error: 'Resend not configured' };
  const fromAddr = params.tenant.powered_by === 'nautium' ? FROM_ADDRESS_NAUTIUM : FROM_ADDRESS_DEFAULT;
  const fromName = params.fromName.replace(/["<>]/g, '');
  const resp = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: `${fromName} <${fromAddr}>`,
      to: [params.to],
      subject: params.subject,
      html: params.html,
      ...(params.replyTo ? { reply_to: params.replyTo } : {}),
    }),
  });
  if (!resp.ok) {
    const body = await resp.text().catch(() => '');
    return { ok: false, error: `Resend ${resp.status}: ${body.slice(0, 200)}` };
  }
  return { ok: true };
}

const replyToOf = (tenant: Record<string, any>) => tenant.email_reply_to || tenant.email || null;

/** Confirmation to the customer + "new booking" notice to the business. Safe to call more than once. */
export async function sendBookingConfirmedEmails(reservationId: string): Promise<void> {
  try {
    const ctx = await loadContext(reservationId);
    if (!ctx) return;
    const { reservation: r, tenant, lang } = ctx;
    if (r.booking_status !== 'confirmed' || r.confirmation_email_sent_at) return;

    // Claim it first so two callers (webhook + success page) never send twice.
    const { data: claimed } = await supabaseAdmin.from('reservations')
      .update({ confirmation_email_sent_at: new Date().toISOString() })
      .eq('id', r.id).is('confirmation_email_sent_at', null).select('id');
    if (!claimed || claimed.length === 0) return;

    const rows = bookingRows(ctx);
    if (tenant.email_confirmation_enabled && r.client_email) {
      const t = TXT[lang];
      const name = String(r.client_name || '').trim().split(' ')[0];
      const res = await send({
        to: r.client_email,
        subject: `${t.confirmedSubject} · ${tenant.name}`,
        html: layout(ctx, t.confirmedSubject, `${t.hi}${name ? ' ' + name : ''}, ${t.confirmedIntro.charAt(0).toLowerCase()}${t.confirmedIntro.slice(1)}`, rows, t.questions),
        fromName: tenant.name, replyTo: replyToOf(tenant), tenant, listingId: r.listing_id,
      });
      if (!res.ok) console.error('[booking-email] confirmation', res.error);
    }

    const ownerTo = replyToOf(tenant);
    if (tenant.email_owner_notify_enabled && ownerTo) {
      // The business sees it in the language of its dashboard; default Spanish for Nautium businesses.
      const ownerLang: Lang = tenant.powered_by === 'nautium' ? 'es' : 'en';
      const t = TXT[ownerLang];
      const ownerCtx = { ...ctx, lang: ownerLang };
      const ownerRows = bookingRows(ownerCtx);
      ownerRows.splice(1, 0, [t.customer, r.client_name || ''], ...(r.client_email ? [[t.email, r.client_email] as [string, string]] : []), ...(r.client_phone ? [[t.phone, r.client_phone] as [string, string]] : []));
      const res = await send({
        to: ownerTo,
        subject: `${t.ownerSubject} · ${r.booking_reference}`,
        html: layout({ ...ownerCtx, showPolicies: false, tenant: { ...tenant, email_custom_message: null } }, t.ownerSubject, t.ownerIntro, ownerRows, ''),
        fromName: tenant.name, replyTo: r.client_email || null, tenant, listingId: r.listing_id,
      });
      if (!res.ok) console.error('[booking-email] owner', res.error);
    }
  } catch (err) {
    console.error('[booking-email] confirmed', err);
  }
}

/** Cancellation email to the guest, with the reason and the refund conditions of the boat. */
export async function sendBookingCancelledEmail(reservationId: string, reason?: string | null): Promise<{ ok: boolean; skipped?: string }> {
  try {
    const ctx = await loadContext(reservationId);
    if (!ctx) return { ok: false, skipped: 'not found' };
    const { reservation: r, tenant, lang } = ctx;
    if (r.booking_status !== 'cancelled') return { ok: false, skipped: 'not cancelled' };
    if (!tenant.email_confirmation_enabled || !r.client_email) return { ok: true, skipped: 'emails off or no email' };
    const t = TXT[lang];
    const name = String(r.client_name || '').trim().split(' ')[0];
    const res = await send({
      to: r.client_email,
      subject: `${t.cancelledSubject} · ${tenant.name}`,
      html: layout({ ...ctx, cancelled: { reason: reason || r.cancellation_reason || null } }, t.cancelledSubject,
        `${t.hi}${name ? ' ' + name : ''}, ${t.cancelledIntro}`, bookingRows(ctx), t.questions),
      fromName: tenant.name, replyTo: replyToOf(tenant), tenant, listingId: r.listing_id,
    });
    if (!res.ok) console.error('[booking-email] cancelled', res.error);
    return { ok: !!res.ok };
  } catch (err) {
    console.error('[booking-email] cancelled', err);
    return { ok: false };
  }
}

/** Reminders for confirmed trips starting within each business's reminder window. */
export async function sendDueReminders(): Promise<{ sent: number; checked: number }> {
  const { data: tenants } = await supabaseAdmin.from('tenants').select('id, email_reminder_hours').eq('email_reminder_enabled', true);
  let sent = 0, checked = 0;
  for (const tn of tenants || []) {
    const hours = Number(tn.email_reminder_hours) || 24;
    const { data: due } = await supabaseAdmin.from('reservations')
      .select('id')
      .eq('tenant_id', tn.id)
      .eq('booking_status', 'confirmed')
      .is('reminder_email_sent_at', null)
      .not('client_email', 'is', null)
      .gt('start_at', new Date().toISOString())
      .lte('start_at', new Date(Date.now() + hours * 3600_000).toISOString());
    for (const row of due || []) {
      checked++;
      const ctx = await loadContext(row.id);
      if (!ctx) continue;
      const { data: claimed } = await supabaseAdmin.from('reservations')
        .update({ reminder_email_sent_at: new Date().toISOString() })
        .eq('id', row.id).is('reminder_email_sent_at', null).select('id');
      if (!claimed || claimed.length === 0) continue;
      const t = TXT[ctx.lang];
      const name = String(ctx.reservation.client_name || '').trim().split(' ')[0];
      const res = await send({
        to: ctx.reservation.client_email,
        subject: `${t.reminderSubject} · ${ctx.tenant.name}`,
        html: layout(ctx, t.reminderSubject, `${t.hi}${name ? ' ' + name : ''}, ${t.reminderIntro.charAt(0).toLowerCase()}${t.reminderIntro.slice(1)}`, bookingRows(ctx), t.questions),
        fromName: ctx.tenant.name, replyTo: replyToOf(ctx.tenant), tenant: ctx.tenant, listingId: ctx.reservation.listing_id,
      });
      if (res.ok) sent++;
      else console.error('[booking-email] reminder', res.error);
    }
  }
  return { sent, checked };
}

/** Email the guest a link to pay what is left. Returns ok=false (with a reason) when it cannot be sent. */
export async function sendBalanceLinkEmail(reservationId: string, payUrl: string): Promise<{ ok: boolean; skipped?: string }> {
  try {
    const ctx = await loadContext(reservationId);
    if (!ctx) return { ok: false, skipped: 'not found' };
    const { reservation: r, tenant, lang, listing } = ctx;
    if (!r.client_email) return { ok: false, skipped: 'no email' };
    const t = TXT[lang];
    const cur = r.currency || listing.currency || 'USD';
    const due = Math.max(0, Number(r.total_amount || 0) - Number(r.amount_paid || 0));
    if (due <= 0) return { ok: false, skipped: 'nothing due' };
    const name = String(r.client_name || '').trim().split(' ')[0];
    const res = await send({
      to: r.client_email,
      subject: `${t.balanceSubject} · ${tenant.name}`,
      html: layout({ ...ctx, cta: { href: payUrl, label: t.payBtn.replace('{amount}', money(due, cur, lang)) } }, t.balanceSubject,
        `${t.hi}${name ? ' ' + name : ''}, ${t.balanceIntro}`, bookingRows(ctx), t.questions),
      fromName: tenant.name, replyTo: replyToOf(tenant), tenant, listingId: r.listing_id,
    });
    if (!res.ok) console.error('[booking-email] balance', res.error);
    return { ok: !!res.ok };
  } catch (err) {
    console.error('[booking-email] balance', err);
    return { ok: false };
  }
}

/** Automatic balance links: confirmed trips with something left to pay, N days before (per business). */
export async function sendDueBalanceLinks(): Promise<{ sent: number; checked: number }> {
  const { balancePayUrl, bookingBaseUrl, paymentIntegration } = await import('./balance-service');
  const { data: tenants } = await supabaseAdmin.from('tenants').select('id, powered_by, balance_link_days').gt('balance_link_days', 0);
  let sent = 0, checked = 0;
  for (const tn of tenants || []) {
    if (!(await paymentIntegration(tn.id))) continue;
    const { data: due } = await supabaseAdmin.from('reservations')
      .select('id, booking_reference, total_amount, amount_paid')
      .eq('tenant_id', tn.id).eq('booking_status', 'confirmed')
      .is('balance_link_sent_at', null).not('client_email', 'is', null)
      .gt('start_at', new Date().toISOString())
      .lte('start_at', new Date(Date.now() + Number(tn.balance_link_days) * 86400_000).toISOString());
    for (const r of due || []) {
      if (Number(r.total_amount || 0) - Number(r.amount_paid || 0) <= 0.009 || !r.booking_reference) continue;
      checked++;
      const { data: claimed } = await supabaseAdmin.from('reservations')
        .update({ balance_link_sent_at: new Date().toISOString() })
        .eq('id', r.id).is('balance_link_sent_at', null).select('id');
      if (!claimed || claimed.length === 0) continue;
      const res = await sendBalanceLinkEmail(r.id, balancePayUrl(bookingBaseUrl(tn), r.booking_reference, r.id));
      if (res.ok) sent++;
    }
  }
  return { sent, checked };
}

/** For previews/tests: the customer confirmation HTML built from plain data. */
export function previewConfirmationHtml(ctx: Ctx): string {
  const t = TXT[ctx.lang];
  return layout(ctx, t.confirmedSubject, t.confirmedIntro, bookingRows(ctx), t.questions);
}
