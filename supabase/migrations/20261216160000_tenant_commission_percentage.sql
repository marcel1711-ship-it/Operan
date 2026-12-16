-- Per-tenant commission (% of each booking's total), set by super admin.
-- NULL = fall back to the global platform_fee_config (current behaviour).
ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS commission_percentage numeric(5,2)
  CHECK (commission_percentage IS NULL OR (commission_percentage >= 0 AND commission_percentage <= 50));
