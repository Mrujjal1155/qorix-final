CREATE OR REPLACE FUNCTION public.set_order_supplier_ref(p_order uuid, p_ref text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.orders SET meta = coalesce(meta,'{}'::jsonb) || jsonb_build_object('supplier_order_id', left(p_ref, 120))
  WHERE id = p_order AND coalesce(p_ref,'') <> '';
$$;
REVOKE ALL ON FUNCTION public.set_order_supplier_ref(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_order_supplier_ref(uuid, text) TO service_role;