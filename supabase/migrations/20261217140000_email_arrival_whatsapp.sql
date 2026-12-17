-- Customer emails: "arrive N minutes before" and a WhatsApp contact. Additive.
alter table public.tenants
  add column if not exists email_arrive_minutes integer check (email_arrive_minutes is null or email_arrive_minutes between 1 and 240),
  add column if not exists email_whatsapp text;
