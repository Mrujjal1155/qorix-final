-- Admin 2-step verification is enforced where the admin role is decided, so every
-- RLS policy, RPC and server check that asks has_role(..., 'admin') refuses a
-- password-only session of an admin who enrolled an authenticator.

DO $$
BEGIN
  -- The function below runs as its owner (the role applying this migration);
  -- stop here rather than lock admins out if that role cannot read factors.
  PERFORM 1 FROM auth.mfa_factors LIMIT 1;
END $$;

CREATE OR REPLACE FUNCTION private.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = _user_id AND role = _role
  )
  AND (
    _role <> 'admin'::public.app_role
    -- Internal callers (triggers, scheduled jobs, the service role) carry no user session.
    OR coalesce(auth.jwt() ->> 'role', 'service_role') = 'service_role'
    -- The session already passed the authenticator code.
    OR coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
    -- 2-step verification is optional: without a verified factor the password is enough.
    OR NOT EXISTS (
      SELECT 1 FROM auth.mfa_factors f
      WHERE f.user_id = _user_id AND f.status::text = 'verified'
    )
  )
$function$;

DO $$
BEGIN
  PERFORM private.has_role(gen_random_uuid(), 'admin'::public.app_role);
END $$;