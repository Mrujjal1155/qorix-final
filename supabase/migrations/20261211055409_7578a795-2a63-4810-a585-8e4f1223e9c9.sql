-- Daily cleanup: stop finished notification recipient rows and expired website login/link codes from piling up.
CREATE INDEX IF NOT EXISTS stock_recipients_terminal_age
  ON public.stock_notification_recipients (updated_at)
  WHERE status IN ('sent','cancelled','unreachable');

CREATE OR REPLACE FUNCTION public.cleanup_old_logs()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE a int; b int; c int; d int := 0; e int := 0;
  f bigint := 0; g bigint := 0; h int := 0; n int; i int;
  cutoff timestamptz := now() - interval '2 days';
BEGIN
  DELETE FROM public.stock_notification_events WHERE status IN ('delivered','failed') AND updated_at < now() - interval '7 days';
  GET DIAGNOSTICS a = ROW_COUNT;
  DELETE FROM public.visibility_alerts WHERE resolved = true AND created_at < now() - interval '30 days';
  GET DIAGNOSTICS b = ROW_COUNT;
  DELETE FROM public.supplier_sync_runs WHERE created_at < now() - interval '3 days';
  GET DIAGNOSTICS c = ROW_COUNT;
  BEGIN
    DELETE FROM cron.job_run_details WHERE end_time < now() - interval '2 days';
    GET DIAGNOSTICS d = ROW_COUNT;
  EXCEPTION WHEN OTHERS THEN d := -1; END;
  BEGIN
    DELETE FROM net._http_response WHERE created < now() - interval '1 day';
    GET DIAGNOSTICS e = ROW_COUNT;
  EXCEPTION WHEN OTHERS THEN e := -1; END;

  -- Finished recipient rows (sent / cancelled / unreachable) older than 2 days.
  -- Small batches, oldest first, skipping any row another job holds: only row locks, never a table lock.
  -- Waiting rows (pending / retry / sending) are never selected.
  BEGIN
    FOR i IN 1..200 LOOP
      DELETE FROM public.stock_notification_recipients r
      USING (
        SELECT event_id, telegram_id FROM public.stock_notification_recipients
        WHERE status IN ('sent','cancelled','unreachable') AND updated_at < cutoff
        ORDER BY updated_at LIMIT 5000 FOR UPDATE SKIP LOCKED
      ) x
      WHERE r.event_id = x.event_id AND r.telegram_id = x.telegram_id;
      GET DIAGNOSTICS n = ROW_COUNT;
      f := f + n;
      EXIT WHEN n < 5000;
    END LOOP;
  EXCEPTION WHEN OTHERS THEN f := -1; END;

  -- Website login codes: short-lived, useless once expired.
  BEGIN
    FOR i IN 1..50 LOOP
      DELETE FROM public.web_login_codes w
      USING (
        SELECT code FROM public.web_login_codes WHERE expires_at < cutoff
        LIMIT 5000 FOR UPDATE SKIP LOCKED
      ) x
      WHERE w.code = x.code;
      GET DIAGNOSTICS n = ROW_COUNT;
      g := g + n;
      EXIT WHEN n < 5000;
    END LOOP;
  EXCEPTION WHEN OTHERS THEN g := -1; END;

  -- Website "connect Telegram" codes: same rule.
  BEGIN
    DELETE FROM public.web_link_codes WHERE expires_at < cutoff;
    GET DIAGNOSTICS h = ROW_COUNT;
  EXCEPTION WHEN OTHERS THEN h := -1; END;

  RETURN jsonb_build_object('alerts',a,'visibility',b,'sync_runs',c,'cron_runs',d,'http_logs',e,
    'recipients',f,'login_codes',g,'link_codes',h);
END $function$;

REVOKE ALL ON FUNCTION public.cleanup_old_logs() FROM PUBLIC, anon, authenticated;