import { beforeAll, expect, test } from "bun:test";
import { PGlite } from "@electric-sql/pglite";
import { readdir, readFile } from "node:fs/promises";

// Runs the real migration that adds recipient / login-code cleanup to the daily job.
let db: PGlite;
const EVENT = "00000000-0000-0000-0000-0000000000e1";

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    CREATE TABLE public.stock_notification_events (id uuid PRIMARY KEY, status text, updated_at timestamptz DEFAULT now());
    CREATE TABLE public.visibility_alerts (resolved boolean, created_at timestamptz);
    CREATE TABLE public.supplier_sync_runs (created_at timestamptz);
    CREATE TABLE public.stock_notification_recipients (event_id uuid, telegram_id bigint, status text,
      updated_at timestamptz, PRIMARY KEY (event_id, telegram_id));
    CREATE TABLE public.web_login_codes (code text PRIMARY KEY, expires_at timestamptz);
    CREATE TABLE public.web_link_codes (code text PRIMARY KEY, expires_at timestamptz);
    CREATE ROLE anon; CREATE ROLE authenticated;
    INSERT INTO public.stock_notification_events(id,status) VALUES ('${EVENT}','sending');
    -- 12,000 old sent rows prove more than one 5,000-row batch runs.
    INSERT INTO public.stock_notification_recipients
      SELECT '${EVENT}', g, 'sent', now() - interval '3 days' FROM generate_series(1, 12000) g;
    INSERT INTO public.stock_notification_recipients VALUES
      ('${EVENT}', 20001, 'cancelled',   now() - interval '5 days'),
      ('${EVENT}', 20002, 'unreachable', now() - interval '49 hours'),
      ('${EVENT}', 30001, 'sent',        now() - interval '47 hours'),
      ('${EVENT}', 30002, 'cancelled',   now() - interval '1 hour'),
      ('${EVENT}', 30003, 'unreachable', now()),
      ('${EVENT}', 40001, 'pending',     now() - interval '30 days'),
      ('${EVENT}', 40002, 'retry',       now() - interval '30 days'),
      ('${EVENT}', 40003, 'sending',     now() - interval '30 days');
    INSERT INTO public.web_login_codes VALUES ('old', now() - interval '3 days'), ('recent', now() - interval '1 day'), ('live', now() + interval '5 minutes');
    INSERT INTO public.web_link_codes VALUES ('old', now() - interval '3 days'), ('live', now() + interval '5 minutes');
  `);
  const dir = new URL("../../supabase/migrations/", import.meta.url);
  const file = (await readdir(dir)).find((f) => f.startsWith("20261211055409_"));
  await db.exec(await readFile(new URL(file!, dir), "utf8"));
}, 60_000);

const ids = async (sql: string) => (await db.query<{ v: string }>(sql)).rows.map((r) => String(r.v));

test("finished recipient rows older than 2 days go; recent and waiting rows stay", async () => {
  const { rows } = await db.query<{ r: Record<string, number> }>("SELECT public.cleanup_old_logs() AS r");
  expect(rows[0]!.r["recipients"]).toBe(12002);
  expect(await ids("SELECT telegram_id AS v FROM public.stock_notification_recipients ORDER BY 1"))
    .toEqual(["30001", "30002", "30003", "40001", "40002", "40003"]);
});

test("expired website codes older than 2 days go; newer ones stay", async () => {
  expect(await ids("SELECT code AS v FROM public.web_login_codes ORDER BY 1")).toEqual(["live", "recent"]);
  expect(await ids("SELECT code AS v FROM public.web_link_codes ORDER BY 1")).toEqual(["live"]);
});

test("a second run has nothing left to remove", async () => {
  const { rows } = await db.query<{ r: Record<string, number> }>("SELECT public.cleanup_old_logs() AS r");
  expect(rows[0]!.r["recipients"]).toBe(0);
  expect(rows[0]!.r["login_codes"]).toBe(0);
});
