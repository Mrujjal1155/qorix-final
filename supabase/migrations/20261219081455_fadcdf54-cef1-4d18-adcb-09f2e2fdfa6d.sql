CREATE OR REPLACE FUNCTION public.product_units_sold(_product_id uuid)
RETURNS bigint
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce(sum(greatest(quantity, 0)), 0)::bigint
  FROM public.orders
  WHERE product_id = _product_id AND status = 'completed';
$$;

REVOKE ALL ON FUNCTION public.product_units_sold(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.product_units_sold(uuid) TO service_role;

CREATE INDEX IF NOT EXISTS orders_product_completed_idx ON public.orders (product_id) WHERE status = 'completed';