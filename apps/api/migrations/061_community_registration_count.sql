-- Expose only the aggregate. Access to the source records stays restricted.
CREATE FUNCTION public.community_registration_count() RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
AS $$
  SELECT (SELECT count(*) FROM public.legacy_registration_accounts)
       + (SELECT count(*) FROM public.users u
           WHERE NOT EXISTS (SELECT FROM public.legacy_registration_accounts l WHERE l.email = lower(u.email))
             AND NOT EXISTS (SELECT FROM public.legacy_registration_accounts l WHERE l.account_id = u.id))
$$;
GRANT EXECUTE ON FUNCTION public.community_registration_count() TO PUBLIC;
