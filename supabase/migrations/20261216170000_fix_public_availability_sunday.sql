-- UI stores day_of_week as 0=Sunday..6=Saturday; isodow returned 7 for Sunday,
-- so Sundays never had online slots. Applied in prod 2026-12-16.
DO $$
DECLARE d text;
BEGIN
  d := pg_get_functiondef('public.get_public_availability(text,text,uuid,text)'::regprocedure);
  d := replace(d, 'extract(isodow from v_date)', 'extract(dow from v_date)');
  EXECUTE d;
END $$;
