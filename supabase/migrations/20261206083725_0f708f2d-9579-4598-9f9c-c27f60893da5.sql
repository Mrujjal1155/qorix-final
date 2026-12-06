ALTER TABLE public.supplier_buy_orders DROP CONSTRAINT supplier_buy_orders_status_check;
ALTER TABLE public.supplier_buy_orders ADD CONSTRAINT supplier_buy_orders_status_check CHECK (status IN ('watching','paused','purchasing','waiting','completed','review','cancelled'));
DROP INDEX public.supplier_buy_unresolved_batch;
CREATE UNIQUE INDEX supplier_buy_unresolved_batch ON public.supplier_buy_batches(buy_order_id) WHERE status IN ('submitted','waiting','unknown');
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
  UPDATE public.supplier_buy_batches SET status = 'waiting', supplier_order_id = left(p_supplier_order, 120), message = 'Paid - waiting for supplier delivery' WHERE id = p_batch;
  UPDATE public.supplier_buy_orders SET status = CASE WHEN status = 'purchasing' THEN 'waiting' ELSE status END, message = 'Paid - waiting for supplier delivery' WHERE id = o.id;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.wait_supplier_buy_batch(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.wait_supplier_buy_batch(uuid,text) TO service_role;
CREATE OR REPLACE FUNCTION public.claim_supplier_buy_batch(p_order uuid,p_qty integer) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE o public.supplier_buy_orders; b uuid;
BEGIN
 SELECT * INTO o FROM public.supplier_buy_orders WHERE id=p_order FOR UPDATE;
 IF o.id IS NULL OR o.status<>'watching' OR p_qty<1 OR p_qty>o.target-o.acquired THEN RETURN NULL; END IF;
 IF EXISTS(SELECT 1 FROM public.supplier_buy_batches WHERE buy_order_id=p_order AND status IN ('submitted','waiting','unknown')) THEN RETURN NULL; END IF;
 IF o.quantity_choices IS NOT NULL AND (o.acquired<>0 OR NOT p_qty=ANY(o.quantity_choices) OR EXISTS(SELECT 1 FROM public.supplier_buy_batches WHERE buy_order_id=p_order AND (status='completed' OR (status='rejected' AND quantity<=p_qty)))) THEN RETURN NULL; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(o.supplier_id::text||':'||o.external_id,0));
 IF NOT EXISTS(SELECT 1 FROM public.suppliers WHERE id=o.supplier_id AND is_enabled) THEN RETURN NULL; END IF;
 IF EXISTS(SELECT 1 FROM public.supplier_buy_batches b JOIN public.supplier_buy_orders old ON old.id=b.buy_order_id WHERE old.supplier_id=o.supplier_id AND old.external_id=o.external_id AND b.status IN ('submitted','unknown')) THEN RETURN NULL; END IF;
 INSERT INTO public.supplier_buy_batches(buy_order_id,quantity) VALUES(p_order,p_qty) RETURNING id INTO b;
 UPDATE public.supplier_buy_orders SET status='purchasing',message='' WHERE id=p_order;
 RETURN b;
END $$;
REVOKE ALL ON FUNCTION public.claim_supplier_buy_batch(uuid,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_supplier_buy_batch(uuid,integer) TO service_role;