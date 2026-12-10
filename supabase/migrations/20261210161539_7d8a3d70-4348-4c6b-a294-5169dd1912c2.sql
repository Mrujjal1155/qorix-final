-- USDT amount fingerprint (TRC20/BEP20): each pending deposit or order reserves a
-- unique payable amount whose last two decimals are its code; a scanner matches
-- incoming transfers to exactly one pending reservation. Nothing here runs until
-- the admin switch (bot_settings.chain_fingerprint_enabled) is turned on.

CREATE TABLE public.chain_fingerprints (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  network text NOT NULL REFERENCES public.blockchain_gateways(network),
  address text NOT NULL,
  telegram_id bigint NOT NULL DEFAULT 0,
  target text NOT NULL,
  deposit_id uuid REFERENCES public.binance_deposits(id) ON DELETE CASCADE,
  order_id uuid REFERENCES public.orders(id) ON DELETE CASCADE,
  base_amount numeric NOT NULL,
  payable_amount numeric NOT NULL,
  code smallint NOT NULL,
  fee_cap numeric NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  expires_at timestamptz NOT NULL,
  matched_txid text,
  received_amount numeric,
  matched_at timestamptz,
  settled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chain_fingerprints_target CHECK ((target = 'deposit' AND deposit_id IS NOT NULL AND order_id IS NULL) OR (target = 'order' AND order_id IS NOT NULL AND deposit_id IS NULL)),
  CONSTRAINT chain_fingerprints_status CHECK (status IN ('pending','matched','settled','expired','cancelled','review')),
  CONSTRAINT chain_fingerprints_amounts CHECK (base_amount > 0 AND code BETWEEN 1 AND 99 AND payable_amount = base_amount + code / 10000.0 AND fee_cap >= 0 AND fee_cap <= 1)
);
GRANT SELECT ON public.chain_fingerprints TO authenticated;
GRANT ALL ON public.chain_fingerprints TO service_role;
ALTER TABLE public.chain_fingerprints ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins read chain fingerprints" ON public.chain_fingerprints FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));
CREATE UNIQUE INDEX chain_fingerprints_active_payable ON public.chain_fingerprints (network, payable_amount) WHERE status = 'pending';
CREATE UNIQUE INDEX chain_fingerprints_deposit ON public.chain_fingerprints (deposit_id) WHERE deposit_id IS NOT NULL;
CREATE UNIQUE INDEX chain_fingerprints_order ON public.chain_fingerprints (order_id) WHERE order_id IS NOT NULL;
CREATE INDEX chain_fingerprints_code ON public.chain_fingerprints (network, code, expires_at);
CREATE INDEX chain_fingerprints_status ON public.chain_fingerprints (status, expires_at);
CREATE TRIGGER chain_fingerprints_touch BEFORE UPDATE ON public.chain_fingerprints FOR EACH ROW EXECUTE FUNCTION public.blockchain_touch_updated();

-- Every USDT transfer the scanner saw arriving at a gateway address, once per transaction.
CREATE TABLE public.chain_incoming_transfers (
  network text NOT NULL REFERENCES public.blockchain_gateways(network),
  txid text NOT NULL,
  sender text NOT NULL DEFAULT '',
  receiver text NOT NULL,
  amount numeric NOT NULL,
  occurred_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'new',
  reason text NOT NULL DEFAULT '',
  fingerprint_id uuid REFERENCES public.chain_fingerprints(id) ON DELETE SET NULL,
  resolved_at timestamptz,
  resolved_by uuid,
  resolution text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (network, txid),
  CONSTRAINT chain_incoming_status CHECK (status IN ('new','matched','review','ignored','resolved'))
);
GRANT SELECT ON public.chain_incoming_transfers TO authenticated;
GRANT ALL ON public.chain_incoming_transfers TO service_role;
ALTER TABLE public.chain_incoming_transfers ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins read incoming chain transfers" ON public.chain_incoming_transfers FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));
CREATE INDEX chain_incoming_status ON public.chain_incoming_transfers (status, occurred_at);
CREATE INDEX chain_incoming_fingerprint ON public.chain_incoming_transfers (fingerprint_id);
CREATE TRIGGER chain_incoming_touch BEFORE UPDATE ON public.chain_incoming_transfers FOR EACH ROW EXECUTE FUNCTION public.blockchain_touch_updated();

-- Where the address scanner stopped (BSC block number / TRON millisecond timestamp).
CREATE TABLE public.chain_scan_state (
  network text PRIMARY KEY REFERENCES public.blockchain_gateways(network),
  scan_cursor bigint NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.chain_scan_state TO service_role;
ALTER TABLE public.chain_scan_state ENABLE ROW LEVEL SECURITY;

-- Reserve a payable amount. A code is reused only when every reservation holding it
-- (pending, or closed less than 24 hours ago) is more than 2 USDT away.
CREATE FUNCTION public.reserve_chain_fingerprint(_network text, _address text, _telegram_id bigint, _deposit_id uuid, _order_id uuid, _base numeric, _fee_cap numeric, _expires_at timestamptz)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public AS $$
DECLARE f public.chain_fingerprints%ROWTYPE; base numeric := round(_base, 2); picked integer;
BEGIN
 IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Forbidden' USING ERRCODE='42501'; END IF;
 IF _network NOT IN ('trc20','bep20') OR nullif(btrim(_address),'') IS NULL OR base IS NULL OR base <= 0 OR _expires_at <= now() OR (_deposit_id IS NULL) = (_order_id IS NULL) THEN RAISE EXCEPTION 'Invalid payment reservation'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('chain_fingerprint:' || _network));
 SELECT * INTO f FROM public.chain_fingerprints WHERE (_deposit_id IS NOT NULL AND deposit_id = _deposit_id) OR (_order_id IS NOT NULL AND order_id = _order_id);
 IF FOUND THEN RETURN to_jsonb(f); END IF;
 SELECT c INTO picked FROM generate_series(1, 99) c
  WHERE NOT EXISTS (SELECT 1 FROM public.chain_fingerprints x WHERE x.network = _network AND x.code = c
    AND (x.status = 'pending' OR x.expires_at + interval '24 hours' > now())
    AND abs(x.payable_amount - (base + c / 10000.0)) <= 2)
  ORDER BY random() LIMIT 1;
 IF picked IS NULL THEN RAISE EXCEPTION 'No payment code available' USING ERRCODE='53400'; END IF;
 INSERT INTO public.chain_fingerprints(network, address, telegram_id, target, deposit_id, order_id, base_amount, payable_amount, code, fee_cap, expires_at)
 VALUES (_network, btrim(_address), coalesce(_telegram_id, 0), CASE WHEN _deposit_id IS NULL THEN 'order' ELSE 'deposit' END, _deposit_id, _order_id, base, base + picked / 10000.0, picked, least(1, greatest(0, round(coalesce(_fee_cap, 0), 4))), _expires_at)
 RETURNING * INTO f;
 RETURN to_jsonb(f);
END $$;
REVOKE ALL ON FUNCTION public.reserve_chain_fingerprint(text, text, bigint, uuid, uuid, numeric, numeric, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_chain_fingerprint(text, text, bigint, uuid, uuid, numeric, numeric, timestamptz) TO service_role;

-- Close reservations whose time is over; their codes stay blocked for 24 hours.
CREATE FUNCTION public.expire_chain_fingerprints()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public AS $$
DECLARE n integer;
BEGIN
 IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Forbidden' USING ERRCODE='42501'; END IF;
 UPDATE public.chain_fingerprints SET status = 'expired' WHERE status = 'pending' AND expires_at <= now();
 GET DIAGNOSTICS n = ROW_COUNT; RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.expire_chain_fingerprints() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.expire_chain_fingerprints() TO service_role;

-- Decide one recorded transfer: bind it to exactly one pending reservation, or hold it for review.
CREATE FUNCTION public.match_chain_transfer(_network text, _txid text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public AS $$
DECLARE t public.chain_incoming_transfers%ROWTYPE; scaled numeric; c integer; hits uuid[]; near uuid[]; why text;
BEGIN
 IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Forbidden' USING ERRCODE='42501'; END IF;
 SELECT * INTO t FROM public.chain_incoming_transfers WHERE network = _network AND txid = _txid FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Transfer not recorded'; END IF;
 IF t.status <> 'new' THEN RETURN jsonb_build_object('status', t.status, 'fingerprint_id', t.fingerprint_id, 'changed', false); END IF;
 IF EXISTS (SELECT 1 FROM public.binance_used_txs WHERE tx_id = 'chain:' || _network || ':' || _txid)
    OR EXISTS (SELECT 1 FROM public.blockchain_transfers WHERE network = _network AND txid = _txid AND matched) THEN
  UPDATE public.chain_incoming_transfers SET status = 'ignored', reason = 'already_used' WHERE network = _network AND txid = _txid;
  RETURN jsonb_build_object('status', 'ignored', 'changed', true);
 END IF;
 PERFORM pg_advisory_xact_lock(hashtext('chain_fingerprint:' || _network));
 scaled := t.amount * 10000;
 IF t.amount <= 0 OR scaled <> trunc(scaled) THEN why := 'non_round_amount';
 ELSE
  c := (scaled % 100)::integer;
  SELECT array_agg(f.id) INTO hits FROM public.chain_fingerprints f
   WHERE f.network = _network AND f.address = t.receiver AND f.status = 'pending' AND f.code = c
     AND t.amount <= f.payable_amount AND t.amount >= f.payable_amount - f.fee_cap
     AND t.occurred_at >= f.created_at AND t.occurred_at <= f.expires_at AND f.expires_at > now();
  IF coalesce(array_length(hits, 1), 0) = 1 THEN
   UPDATE public.chain_fingerprints SET status = 'matched', matched_txid = _txid, received_amount = t.amount, matched_at = now() WHERE id = hits[1];
   UPDATE public.chain_incoming_transfers SET status = 'matched', fingerprint_id = hits[1], reason = '' WHERE network = _network AND txid = _txid;
   RETURN jsonb_build_object('status', 'matched', 'fingerprint_id', hits[1], 'changed', true);
  END IF;
  IF coalesce(array_length(hits, 1), 0) > 1 THEN why := 'ambiguous';
  ELSE
   -- Nothing open fits: name the nearest explanation for the admin, never credit.
   SELECT array_agg(f.id) INTO near FROM public.chain_fingerprints f
    WHERE f.network = _network AND f.address = t.receiver AND f.code = c
      AND t.amount >= f.payable_amount - 2 AND t.amount <= f.payable_amount + 2
      AND f.created_at <= t.occurred_at AND f.expires_at + interval '24 hours' >= t.occurred_at;
   why := CASE WHEN coalesce(array_length(near, 1), 0) <> 1 THEN 'no_pending_match'
     WHEN (SELECT status FROM public.chain_fingerprints WHERE id = near[1]) IN ('matched','settled') THEN 'duplicate_payment'
     WHEN t.amount > (SELECT payable_amount FROM public.chain_fingerprints WHERE id = near[1]) THEN 'overpaid'
     WHEN t.amount < (SELECT payable_amount - fee_cap FROM public.chain_fingerprints WHERE id = near[1]) THEN 'underpaid'
     ELSE 'late' END;
  END IF;
 END IF;
 UPDATE public.chain_incoming_transfers SET status = 'review', reason = why, fingerprint_id = CASE WHEN coalesce(array_length(near, 1), 0) = 1 THEN near[1] END WHERE network = _network AND txid = _txid;
 RETURN jsonb_build_object('status', 'review', 'reason', why, 'changed', true);
END $$;
REVOKE ALL ON FUNCTION public.match_chain_transfer(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.match_chain_transfer(text, text) TO service_role;

-- Pay out a bound reservation exactly once: wallet credit of the received amount,
-- the bot checkout at its reserved price, or a website order marked paid.
CREATE FUNCTION public.settle_chain_fingerprint(_fingerprint_id uuid, _deliverable boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public AS $$
DECLARE f public.chain_fingerprints%ROWTYPE; d public.binance_deposits%ROWTYPE; o public.orders%ROWTYPE; t public.chain_incoming_transfers%ROWTYPE;
 tx_key text; credit numeric; new_balance numeric; result jsonb; late boolean := false;
BEGIN
 IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Forbidden' USING ERRCODE='42501'; END IF;
 SELECT * INTO f FROM public.chain_fingerprints WHERE id = _fingerprint_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Reservation not found'; END IF;
 IF f.status = 'settled' THEN RETURN jsonb_build_object('changed', false, 'status', 'already_settled'); END IF;
 IF f.status <> 'matched' OR f.matched_txid IS NULL OR f.received_amount IS NULL THEN RAISE EXCEPTION 'Reservation has no verified transfer'; END IF;
 SELECT * INTO t FROM public.chain_incoming_transfers WHERE network = f.network AND txid = f.matched_txid AND status = 'matched' AND fingerprint_id = f.id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Verified transfer required'; END IF;
 tx_key := 'chain:' || f.network || ':' || f.matched_txid;
 IF f.target = 'deposit' THEN
  SELECT * INTO d FROM public.binance_deposits WHERE id = f.deposit_id FOR UPDATE;
  IF NOT FOUND OR d.kind <> 'chain_' || f.network OR d.telegram_id <= 0 OR d.meta ? 'reseller_id' THEN RAISE EXCEPTION 'Invalid blockchain deposit'; END IF;
  IF d.status = 'credited' THEN
   UPDATE public.chain_fingerprints SET status = 'settled', settled_at = now() WHERE id = f.id;
   RETURN jsonb_build_object('changed', false, 'status', 'already_settled');
  END IF;
  late := d.status <> 'pending' OR least(d.expires_at, d.created_at + interval '30 minutes') <= clock_timestamp();
  IF NOT late THEN
   IF jsonb_typeof(d.meta->'items') = 'array' AND jsonb_array_length(d.meta->'items') > 0 THEN
    -- A fee shortfall inside the cap is accepted: the checkout settles at its reserved price.
    result := public.settle_bot_checkout(d.id, tx_key, d.amount_usdt, d.kind, _deliverable);
   ELSE
    credit := trunc(f.received_amount, 2);
    IF credit <= 0 THEN RAISE EXCEPTION 'Invalid blockchain payment'; END IF;
    PERFORM telegram_id FROM public.bot_users WHERE telegram_id = d.telegram_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Customer not found'; END IF;
    INSERT INTO public.binance_used_txs(tx_id) VALUES (tx_key);
    UPDATE public.bot_users SET balance = balance + credit WHERE telegram_id = d.telegram_id RETURNING balance INTO new_balance;
    INSERT INTO public.transactions(telegram_id, type, amount, method, reference, note) VALUES (d.telegram_id, 'deposit', credit, d.kind, tx_key, 'Verified blockchain USDT');
    INSERT INTO public.payment_requests(telegram_id, method, amount, txid, status, admin_note) VALUES (d.telegram_id, d.kind, credit, f.matched_txid, 'approved', 'Verified blockchain USDT');
    UPDATE public.binance_deposits SET status = 'credited', tx_id = tx_key, meta = coalesce(meta, '{}'::jsonb) || jsonb_build_object('settled_at', now(), 'received_amount', f.received_amount) WHERE id = d.id;
    result := jsonb_build_object('changed', true, 'status', 'wallet', 'balance', new_balance, 'amount', credit);
   END IF;
  END IF;
 ELSE
  SELECT * INTO o FROM public.orders WHERE id = f.order_id FOR UPDATE;
  IF NOT FOUND OR o.source <> 'website' OR o.payment_method <> 'chain_' || f.network OR o.reseller_id IS NOT NULL THEN RAISE EXCEPTION 'Invalid blockchain order'; END IF;
  IF public.payment_order_is_paid(o.meta) THEN
   UPDATE public.chain_fingerprints SET status = 'settled', settled_at = now() WHERE id = f.id;
   RETURN jsonb_build_object('changed', false, 'status', 'already_settled');
  END IF;
  late := o.status <> 'pending' OR o.created_at + interval '30 minutes' <= clock_timestamp();
  IF NOT late THEN
   INSERT INTO public.binance_used_txs(tx_id) VALUES (tx_key);
   UPDATE public.orders SET txid = f.matched_txid, meta = coalesce(meta, '{}'::jsonb) || jsonb_build_object('paid', true, 'paid_at', now(), 'awaiting_payment', false, 'blockchain', jsonb_build_object('status', 'verified', 'checked_at', now(), 'amount', f.received_amount, 'payable', f.payable_amount)) WHERE id = o.id;
   result := jsonb_build_object('changed', true, 'status', 'ready');
  END IF;
 END IF;
 IF late THEN
  -- The transfer was found after the attempt closed: no automatic credit, an admin decides.
  UPDATE public.chain_fingerprints SET status = 'review' WHERE id = f.id;
  UPDATE public.chain_incoming_transfers SET status = 'review', reason = 'late' WHERE network = f.network AND txid = f.matched_txid;
  RETURN jsonb_build_object('changed', false, 'status', 'review');
 END IF;
 INSERT INTO public.blockchain_transfers(network, txid, sender, receiver, amount, confirmed, matched, occurred_at)
 VALUES (f.network, f.matched_txid, t.sender, t.receiver, f.received_amount::text, true, true, t.occurred_at)
 ON CONFLICT (network, txid) DO UPDATE SET matched = true;
 UPDATE public.chain_fingerprints SET status = 'settled', settled_at = now() WHERE id = f.id;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.settle_chain_fingerprint(uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.settle_chain_fingerprint(uuid, boolean) TO service_role;