CREATE OR REPLACE FUNCTION public.record_eps_last_check(_target text, _id uuid, _reason text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  IF _target = 'deposit' THEN
    UPDATE public.binance_deposits
    SET meta = coalesce(meta, '{}'::jsonb) || jsonb_build_object(
      'eps_last_check', jsonb_build_object(
        'checked_at', now(),
        'reason', left(btrim(_reason), 500)
      )
    )
    WHERE id = _id AND kind = 'eps' AND status = 'pending';
  ELSIF _target = 'order' THEN
    UPDATE public.orders
    SET meta = coalesce(meta, '{}'::jsonb) || jsonb_build_object(
      'eps_last_check', jsonb_build_object(
        'checked_at', now(),
        'reason', left(btrim(_reason), 500)
      )
    )
    WHERE id = _id AND status = 'pending' AND payment_method ILIKE 'eps%';
  ELSE
    RAISE EXCEPTION 'Invalid EPS diagnostic target' USING ERRCODE = '22023';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.record_eps_last_check(text, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_eps_last_check(text, uuid, text) TO service_role;