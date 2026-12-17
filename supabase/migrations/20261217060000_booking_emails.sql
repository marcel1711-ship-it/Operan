-- Recorded: applied directly to prod.
alter table public.tenants
  add column if not exists email_reply_to text,
  add column if not exists email_custom_message text,
  add column if not exists email_confirmation_enabled boolean not null default false,
  add column if not exists email_reminder_enabled boolean not null default false,
  add column if not exists email_reminder_hours int not null default 24 check (email_reminder_hours between 1 and 168),
  add column if not exists email_owner_notify_enabled boolean not null default false;
alter table public.reservations
  add column if not exists customer_language text not null default 'en' check (customer_language in ('en','es')),
  add column if not exists confirmation_email_sent_at timestamptz,
  add column if not exists reminder_email_sent_at timestamptz;
