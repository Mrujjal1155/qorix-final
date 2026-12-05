CREATE OR REPLACE FUNCTION public.order_meta_merge(p_order uuid, p_patch jsonb)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.orders SET meta = coalesce(meta,'{}'::jsonb) || p_patch
  WHERE id = p_order AND jsonb_typeof(p_patch) = 'object';
$$;
REVOKE ALL ON FUNCTION public.order_meta_merge(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.order_meta_merge(uuid, jsonb) TO service_role;