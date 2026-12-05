ALTER TABLE public.supplier_buy_orders ADD COLUMN IF NOT EXISTS customer_inputs jsonb;

ALTER TABLE public.supplier_buy_batches DROP CONSTRAINT IF EXISTS supplier_buy_batches_status_check;
ALTER TABLE public.supplier_buy_batches ADD CONSTRAINT supplier_buy_batches_status_check
  CHECK (status = ANY (ARRAY['submitted'::text, 'waiting'::text, 'completed'::text, 'rejected'::text, 'unknown'::text]));

CREATE OR REPLACE FUNCTION public.wait_supplier_buy_batch(p_batch uuid, p_supplier_order text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.supplier_buy_batches; o public.supplier_buy_orders;
BEGIN
  SELECT * INTO b FROM public.supplier_buy_batches WHERE id = p_batch;
  IF b.id IS NULL THEN RAISE EXCEPTION 'Batch unavailable'; END IF;
  SELECT * INTO o FROM public.supplier_buy_orders WHERE id = b.buy_order_id FOR UPDATE;
  SELECT * INTO b FROM public.supplier_buy_batches WHERE id = p_batch FOR UPDATE;
  IF b.status <> 'submitted' THEN RETURN false; END IF;
  IF coalesce(btrim(p_supplier_order), '') = '' THEN RAISE EXCEPTION 'Supplier reference required'; END IF;
  UPDATE public.supplier_buy_batches SET status = 'waiting', supplier_order_id = left(p_supplier_order, 120),
    message = 'Paid - waiting for supplier delivery' WHERE id = p_batch;
  UPDATE public.supplier_buy_orders SET message = 'Paid - waiting for supplier delivery' WHERE id = o.id;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.wait_supplier_buy_batch(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.wait_supplier_buy_batch(uuid, text) TO service_role;

CREATE OR REPLACE FUNCTION public.settle_supplier_buy_batch(p_batch uuid, p_status text, p_items jsonb, p_message text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.supplier_buy_batches; o public.supplier_buy_orders; n integer;
BEGIN
  SELECT * INTO b FROM public.supplier_buy_batches WHERE id = p_batch;
  IF b.id IS NULL THEN RAISE EXCEPTION 'Batch unavailable'; END IF;
  SELECT * INTO o FROM public.supplier_buy_orders WHERE id = b.buy_order_id FOR UPDATE;
  SELECT * INTO b FROM public.supplier_buy_batches WHERE id = p_batch FOR UPDATE;
  IF b.status <> 'waiting' THEN RETURN false; END IF;
  IF p_status NOT IN ('completed', 'rejected') OR jsonb_typeof(p_items) <> 'array' THEN RAISE EXCEPTION 'Invalid outcome'; END IF;
  IF p_status = 'completed' AND jsonb_array_length(p_items) = 0 THEN RAISE EXCEPTION 'Completed batch has no delivery'; END IF;
  IF p_status = 'rejected' AND jsonb_array_length(p_items) <> 0 THEN RAISE EXCEPTION 'Rejected batch has delivery'; END IF;
  n := CASE WHEN p_status = 'completed' THEN least(b.quantity, o.target - o.acquired) ELSE 0 END;
  UPDATE public.supplier_buy_batches SET status = p_status, items = p_items, message = left(coalesce(p_message, ''), 300) WHERE id = p_batch;
  UPDATE public.supplier_buy_orders SET acquired = acquired + n,
    status = CASE
      WHEN o.status = 'cancelled' THEN 'cancelled'
      WHEN p_status = 'completed' AND (o.quantity_choices IS NOT NULL OR o.acquired + n = o.target) THEN 'completed'
      WHEN p_status = 'completed' THEN 'watching'
      ELSE 'cancelled' END,
    message = left(coalesce(p_message, ''), 300)
  WHERE id = o.id;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.settle_supplier_buy_batch(uuid, text, jsonb, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.settle_supplier_buy_batch(uuid, text, jsonb, text) TO service_role;