-- A user belongs to one business only (dashboard opens a single tenant).
CREATE UNIQUE INDEX IF NOT EXISTS tenant_users_one_tenant_per_user ON public.tenant_users (user_id);
