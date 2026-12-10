import { beforeEach, expect, test } from "bun:test";
import { PGlite } from "@electric-sql/pglite";
import { readdir, readFile } from "node:fs/promises";

// Runs the real fingerprint migration against a minimal copy of the payment tables.
const SQL_PATH = process.env["CHAIN_FP_SQL"];
async function migrationSql() {
  if (SQL_PATH) return readFile(SQL_PATH, "utf8");
  const dir = new URL("../../supabase/migrations/", import.meta.url);
  for (const f of (await readdir(dir)).sort().reverse()) {
    const sql = await readFile(new URL(f, dir), "utf8");
    if (sql.includes("CREATE TABLE public.chain_fingerprints")) return sql;
  }
  throw new Error("fingerprint migration not found");
}
const ADDR = { trc20: "TTestAddress", bep20: "0xtestaddress" } as const;
let db: PGlite; let seq = 0;

beforeEach(async () => {
  db = new PGlite(); seq = 0;
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA auth;
    CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT 'service_role'::text $$;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULL::uuid $$;
    CREATE TYPE public.app_role AS ENUM ('admin','moderator','user');
    CREATE FUNCTION public.has_role(_u uuid, _r public.app_role) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
    CREATE FUNCTION public.blockchain_touch_updated() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.updated_at=now(); RETURN NEW; END $$;
    CREATE FUNCTION public.payment_order_is_paid(_meta jsonb) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT coalesce(_meta->>'paid','false')='true' $$;
    CREATE TABLE public.blockchain_gateways (network text PRIMARY KEY, address text);
    INSERT INTO public.blockchain_gateways VALUES ('trc20','${ADDR.trc20}'),('bep20','${ADDR.bep20}');
    CREATE TABLE public.bot_users (telegram_id bigint PRIMARY KEY, balance numeric NOT NULL DEFAULT 0);
    INSERT INTO public.bot_users VALUES (1,0),(2,0),(3,0);
    CREATE TABLE public.binance_deposits (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), telegram_id bigint, kind text, address text, amount_usdt numeric, status text NOT NULL DEFAULT 'pending', tx_id text, meta jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL);
    CREATE TABLE public.orders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), source text, payment_method text, reseller_id uuid, status text, txid text, total numeric, meta jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now());
    CREATE TABLE public.transactions (telegram_id bigint, type text, amount numeric, method text, reference text, note text);
    CREATE TABLE public.payment_requests (telegram_id bigint, method text, amount numeric, txid text, status text, admin_note text);
    CREATE TABLE public.binance_used_txs (tx_id text PRIMARY KEY);
    CREATE TABLE public.blockchain_transfers (network text, txid text, sender text, receiver text, amount text, confirmed boolean DEFAULT false, matched boolean DEFAULT false, occurred_at timestamptz, updated_at timestamptz DEFAULT now(), PRIMARY KEY(network,txid));
    CREATE TABLE public.checkout_calls (deposit_id uuid, tx text, amount numeric, deliverable boolean);
    CREATE FUNCTION public.settle_bot_checkout(_deposit_id uuid,_txid text,_amount numeric,_method text,_deliverable boolean) RETURNS jsonb LANGUAGE plpgsql AS $$ BEGIN
      INSERT INTO public.binance_used_txs VALUES(_txid);
      INSERT INTO public.checkout_calls VALUES(_deposit_id,_txid,_amount,_deliverable);
      UPDATE public.binance_deposits SET status='credited',tx_id=_txid WHERE id=_deposit_id;
      RETURN jsonb_build_object('changed',true,'status','ready'); END $$;
  `);
  await db.exec(await migrationSql());
});

type Net = keyof typeof ADDR;
const one = async <T,>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0]!;
async function deposit(net: Net, user: number, base: number, cap = 1, meta: object = {}) {
  const d = await one<{ id: string }>("INSERT INTO binance_deposits(telegram_id,kind,address,amount_usdt,meta,expires_at) VALUES($1,$2,$3,$4,$5,now()+interval '30 minutes') RETURNING id", [user, `chain_${net}`, ADDR[net], base, JSON.stringify(meta)]);
  const r = await one<{ f: any }>("SELECT reserve_chain_fingerprint($1,$2,$3,$4,NULL,$5,$6,now()+interval '30 minutes') f", [net, ADDR[net], user, d.id, base, cap]);
  return { depositId: d.id, fp: r.f as { id: string; code: number; payable_amount: number } };
}
async function order(net: Net, total: number, cap: number) {
  const o = await one<{ id: string }>("INSERT INTO orders(source,payment_method,status,total) VALUES('website',$1,'pending',$2) RETURNING id", [`chain_${net}`, total]);
  const r = await one<{ f: any }>("SELECT reserve_chain_fingerprint($1,$2,0,NULL,$3,$4,$5,now()+interval '30 minutes') f", [net, ADDR[net], o.id, total, cap]);
  return { orderId: o.id, fp: r.f as { id: string; code: number; payable_amount: number } };
}
/** A scanner sighting: record once, then decide. */
async function arrive(net: Net, amount: number | string, txid = `tx${++seq}`, when = "now()") {
  await db.query(`INSERT INTO chain_incoming_transfers(network,txid,sender,receiver,amount,occurred_at) VALUES($1,$2,'sender',$3,$4,${when}) ON CONFLICT DO NOTHING`, [net, txid, ADDR[net], amount]);
  const r = await one<{ m: any }>("SELECT match_chain_transfer($1,$2) m", [net, txid]);
  return { txid, ...(r.m as { status: string; reason?: string; fingerprint_id?: string; changed: boolean }) };
}
const settle = async (id: string, deliverable = false) => (await one<{ s: any }>("SELECT settle_chain_fingerprint($1,$2) s", [id, deliverable])).s;
const balance = async (u: number) => Number((await one<{ balance: string }>("SELECT balance FROM bot_users WHERE telegram_id=$1", [u])).balance);
const less = (payable: number, fee: number) => (Number(payable) - fee).toFixed(4);

test("two customers never receive the same payable amount, and it ends in the code", async () => {
  const seen = new Set<number>();
  for (let i = 0; i < 99; i++) {
    const { fp } = await deposit("trc20", 1, 10);
    expect(Number(fp.payable_amount)).toBeCloseTo(10 + fp.code / 10000, 6);
    expect(seen.has(fp.code)).toBe(false);
    seen.add(fp.code);
  }
  // All 99 codes near 10 USDT are taken: no guessing, the 100th is refused…
  await expect(deposit("trc20", 2, 10)).rejects.toThrow(/No payment code available/);
  await expect(deposit("trc20", 2, 11.5)).rejects.toThrow(/No payment code available/);
  // …but an amount more than 2 USDT away, and the other network, still get one.
  expect((await deposit("trc20", 2, 12.5)).fp.code).toBeGreaterThan(0);
  expect((await deposit("bep20", 2, 10)).fp.code).toBeGreaterThan(0);
});

test("asking again for the same deposit returns the same reservation", async () => {
  const a = await deposit("bep20", 1, 25);
  const again = await one<{ f: any }>("SELECT reserve_chain_fingerprint('bep20',$1,1,$2,NULL,25,1,now()+interval '30 minutes') f", [ADDR.bep20, a.depositId]);
  expect(again.f.id).toBe(a.fp.id);
});

test("a closed code stays blocked for 24 hours, then is free again", async () => {
  for (let i = 0; i < 99; i++) await deposit("trc20", 1, 10);
  await db.exec("UPDATE chain_fingerprints SET expires_at = now() - interval '1 hour'; SELECT expire_chain_fingerprints();");
  await expect(deposit("trc20", 2, 10)).rejects.toThrow(/No payment code available/);
  await db.exec("UPDATE chain_fingerprints SET expires_at = now() - interval '25 hours'");
  expect((await deposit("trc20", 2, 10)).fp.code).toBeGreaterThan(0);
});

for (const net of ["trc20", "bep20"] as const) {
  test(`${net}: exact amount credits the wallet with what was received`, async () => {
    const { fp, depositId } = await deposit(net, 1, 10);
    const m = await arrive(net, fp.payable_amount);
    expect(m.status).toBe("matched");
    expect((await settle(fp.id)).status).toBe("wallet");
    expect(await balance(1)).toBe(10);
    expect((await one<{ status: string }>("SELECT status FROM binance_deposits WHERE id=$1", [depositId])).status).toBe("credited");
  });

  test(`${net}: an exchange fee of 0.01, 0.1 or 1 keeps the code and still matches`, async () => {
    for (const [user, fee, credited] of [[1, 0.01, 9.99], [2, 0.1, 9.9], [3, 1, 9]] as const) {
      const { fp } = await deposit(net, user, 10);
      const m = await arrive(net, less(fp.payable_amount, fee));
      expect(m.fingerprint_id).toBe(fp.id);
      await settle(fp.id);
      expect(await balance(user)).toBe(credited);
    }
  });
}

test("the transfer goes to the customer whose code it carries, not to whoever asks", async () => {
  const a = await deposit("trc20", 1, 10), b = await deposit("trc20", 2, 10);
  const m = await arrive("trc20", less(b.fp.payable_amount, 0.1));
  expect(m.fingerprint_id).toBe(b.fp.id);
  await expect(settle(a.fp.id)).rejects.toThrow(/no verified transfer/);
  await settle(b.fp.id);
  expect([await balance(1), await balance(2)]).toEqual([0, 9.9]);
});

test("re-running the scanner or the settlement never credits twice", async () => {
  const { fp } = await deposit("bep20", 1, 10);
  const first = await arrive("bep20", fp.payable_amount, "dup");
  const again = await arrive("bep20", fp.payable_amount, "dup");
  expect([first.changed, again.changed, again.status]).toEqual([true, false, "matched"]);
  await settle(fp.id);
  expect((await settle(fp.id)).status).toBe("already_settled");
  expect(await balance(1)).toBe(10);
  // The transaction is consumed in the shared anti-double-credit tables.
  expect((await db.query("SELECT 1 FROM binance_used_txs WHERE tx_id='chain:bep20:dup'")).rows.length).toBe(1);
  expect((await one<{ matched: boolean }>("SELECT matched FROM blockchain_transfers WHERE txid='dup'")).matched).toBe(true);
});

test("a second payment with the same code is held for review, never credited", async () => {
  const { fp } = await deposit("trc20", 1, 10);
  await arrive("trc20", fp.payable_amount); await settle(fp.id);
  const second = await arrive("trc20", fp.payable_amount);
  expect([second.status, second.reason]).toEqual(["review", "duplicate_payment"]);
  expect(await balance(1)).toBe(10);
});

test("a payment after expiry goes to review and a new customer cannot get that code", async () => {
  const { fp } = await deposit("trc20", 1, 10);
  await db.exec("UPDATE chain_fingerprints SET created_at = now() - interval '40 minutes', expires_at = now() - interval '10 minutes'; UPDATE binance_deposits SET status='expired'; SELECT expire_chain_fingerprints();");
  const fresh = await deposit("trc20", 2, 10);
  expect(fresh.fp.code).not.toBe(fp.code);
  const late = await arrive("trc20", fp.payable_amount);
  expect([late.status, late.reason]).toEqual(["review", "late"]);
  expect([await balance(1), await balance(2)]).toEqual([0, 0]);
});

test("a transfer sent in time but found after the deadline is not auto-credited", async () => {
  const { fp } = await deposit("bep20", 1, 10);
  const m = await arrive("bep20", fp.payable_amount);
  expect(m.status).toBe("matched");
  await db.exec("UPDATE binance_deposits SET created_at = now() - interval '31 minutes', expires_at = now() - interval '1 minute'");
  expect((await settle(fp.id)).status).toBe("review");
  expect(await balance(1)).toBe(0);
  expect((await one<{ status: string; reason: string }>("SELECT status, reason FROM chain_incoming_transfers")).reason).toBe("late");
});

test("overpayment, a shortfall above the cap, odd fees and unknown amounts are held", async () => {
  const { fp } = await deposit("trc20", 1, 10);
  const p = Number(fp.payable_amount);
  expect((await arrive("trc20", (p + 1).toFixed(4))).reason).toBe("overpaid");
  expect((await arrive("trc20", (p - 1.01).toFixed(4))).reason).toBe("underpaid");
  expect((await arrive("trc20", (p - 0.8001).toFixed(4))).reason).toBe("no_pending_match"); // fee broke the code
  expect((await arrive("trc20", "9.99471")).reason).toBe("non_round_amount");
  expect((await arrive("trc20", "500")).reason).toBe("no_pending_match");
  expect(await balance(1)).toBe(0);
  expect((await one<{ status: string }>("SELECT status FROM chain_fingerprints WHERE id=$1", [fp.id])).status).toBe("pending");
});

test("two possible owners means nobody is credited", async () => {
  const a = await deposit("trc20", 1, 10);
  const d = await one<{ id: string }>("INSERT INTO binance_deposits(telegram_id,kind,address,amount_usdt,expires_at) VALUES(2,'chain_trc20',$1,10.5,now()+interval '30 minutes') RETURNING id", [ADDR.trc20]);
  // Force the situation the allocator forbids: same code half a dollar apart.
  await db.query("INSERT INTO chain_fingerprints(network,address,telegram_id,target,deposit_id,base_amount,payable_amount,code,fee_cap,expires_at) VALUES('trc20',$1,2,'deposit',$2,10.5,$3,$4,1,now()+interval '30 minutes')", [ADDR.trc20, d.id, 10.5 + a.fp.code / 10000, a.fp.code]);
  const m = await arrive("trc20", a.fp.payable_amount);
  expect([m.status, m.reason]).toEqual(["review", "ambiguous"]);
  expect([await balance(1), await balance(2)]).toEqual([0, 0]);
});

test("a transaction already used by the TxHash flow is ignored by the scanner", async () => {
  const { fp } = await deposit("bep20", 1, 10);
  await db.exec("INSERT INTO binance_used_txs VALUES('chain:bep20:old')");
  expect((await arrive("bep20", fp.payable_amount, "old")).status).toBe("ignored");
  expect(await balance(1)).toBe(0);
});

test("bot product checkout settles at its reserved price even after a fee inside the cap", async () => {
  const { fp, depositId } = await deposit("trc20", 1, 5, 0.5, { items: [{ product_id: "p", qty: 1 }] });
  expect((await arrive("trc20", less(fp.payable_amount, 0.1))).status).toBe("matched");
  expect((await settle(fp.id, true)).status).toBe("ready");
  const call = await one<{ amount: string; deliverable: boolean; deposit_id: string }>("SELECT * FROM checkout_calls");
  expect([Number(call.amount), call.deliverable, call.deposit_id]).toEqual([5, true, depositId]);
});

test("website order: paid on match, cheap products keep the 10% cap", async () => {
  const cheap = await order("bep20", 2, 0.2);
  expect((await arrive("bep20", less(cheap.fp.payable_amount, 1))).status).toBe("review");
  const m = await arrive("bep20", less(cheap.fp.payable_amount, 0.1), "webtx");
  expect(m.fingerprint_id).toBe(cheap.fp.id);
  expect((await settle(cheap.fp.id)).status).toBe("ready");
  const o = await one<{ txid: string; meta: any }>("SELECT txid, meta FROM orders WHERE id=$1", [cheap.orderId]);
  expect([o.txid, o.meta.paid, o.meta.blockchain.status]).toEqual(["webtx", true, "verified"]);
  expect((await settle(cheap.fp.id)).status).toBe("already_settled");
});
