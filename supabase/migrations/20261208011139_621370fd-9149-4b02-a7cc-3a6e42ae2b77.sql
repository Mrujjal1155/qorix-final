CREATE OR REPLACE FUNCTION public.guard_owner_reseller_order()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE old_debit text; new_debit text; num constant text := '^-?[0-9]+(\.[0-9]+)?$';
BEGIN
 IF OLD.reseller_id IS NULL OR OLD.meta->>'reseller_owner_rule' IS DISTINCT FROM 'true' THEN RETURN NEW; END IF;
 IF NEW.reseller_id IS DISTINCT FROM OLD.reseller_id OR NEW.external_ref IS DISTINCT FROM OLD.external_ref OR NEW.product_id IS DISTINCT FROM OLD.product_id OR NEW.quantity IS DISTINCT FROM OLD.quantity OR NEW.total IS DISTINCT FROM OLD.total OR NEW.unit_price IS DISTINCT FROM OLD.unit_price OR NEW.payment_method IS DISTINCT FROM OLD.payment_method OR NEW.meta->>'reseller_owner_rule' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Order financial identity is immutable'; END IF;
 IF OLD.meta ? 'debit_amount' THEN
  old_debit := OLD.meta->>'debit_amount'; new_debit := NEW.meta->>'debit_amount';
  -- The same amount written as 5 or 5.00 is not a change; anything else is.
  IF old_debit ~ num AND new_debit ~ num THEN
   IF old_debit::numeric <> new_debit::numeric THEN RAISE EXCEPTION 'Original debit is immutable'; END IF;
  ELSIF new_debit IS DISTINCT FROM old_debit THEN RAISE EXCEPTION 'Original debit is immutable';
  END IF;
 END IF;
 IF OLD.meta->>'refunded'='true' AND (NEW.status IS DISTINCT FROM OLD.status OR NEW.delivered_content IS DISTINCT FROM OLD.delivered_content OR NEW.meta->>'refunded' IS DISTINCT FROM 'true' OR NEW.meta->>'refund_amount' IS DISTINCT FROM OLD.meta->>'refund_amount') THEN RAISE EXCEPTION 'Refunded order is terminal'; END IF;
 IF OLD.status IN ('completed','cancelled','expired','refunded','failed') AND (NEW.status IS DISTINCT FROM OLD.status OR NEW.delivered_content IS DISTINCT FROM OLD.delivered_content) THEN RAISE EXCEPTION 'Terminal order delivery is immutable'; END IF;
 IF NEW.status IN ('cancelled','expired') THEN NEW.delivered_content:=NULL; NEW.meta:=coalesce(NEW.meta,'{}'::jsonb)||jsonb_build_object('refunded',false); END IF;
 RETURN NEW;
END $function$;