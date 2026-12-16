-- Legacy trigger added every new or updated user as tenant_admin of the
-- "first" tenant (BBR). Tenants and users are now linked explicitly.
CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RETURN NEW;
END;
$function$;
