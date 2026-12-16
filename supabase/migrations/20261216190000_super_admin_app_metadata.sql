-- Super admin role moves from user_metadata (editable by the user) to
-- app_metadata (server-only).
UPDATE auth.users
SET raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"role":"super_admin"}'::jsonb
WHERE raw_user_meta_data->>'role' = 'super_admin';

UPDATE auth.users
SET raw_user_meta_data = raw_user_meta_data - 'role'
WHERE raw_user_meta_data->>'role' = 'super_admin';

CREATE OR REPLACE FUNCTION public.is_super_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE
AS $function$
  SELECT coalesce((auth.jwt() -> 'app_metadata' ->> 'role') = 'super_admin', false);
$function$;

-- Rewrite every RLS policy that checked user_metadata.role
DO $$
DECLARE r record; q text; c text; stmt text;
BEGIN
  FOR r IN
    SELECT schemaname, tablename, policyname, qual, with_check
    FROM pg_policies
    WHERE coalesce(qual,'') || coalesce(with_check,'') ILIKE '%user_metadata%'
  LOOP
    q := replace(r.qual, '''user_metadata''', '''app_metadata''');
    c := replace(r.with_check, '''user_metadata''', '''app_metadata''');
    stmt := format('ALTER POLICY %I ON %I.%I', r.policyname, r.schemaname, r.tablename);
    IF q IS NOT NULL THEN stmt := stmt || ' USING (' || q || ')'; END IF;
    IF c IS NOT NULL THEN stmt := stmt || ' WITH CHECK (' || c || ')'; END IF;
    EXECUTE stmt;
  END LOOP;
END $$;
