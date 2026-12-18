import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";

const db = new PGlite();
const orderId = "11111111-1111-4111-8111-111111111111";
const depositId = "22222222-2222-4222-8222-222222222222";

beforeAll(async () => {
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth;
    CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql AS $$ SELECT coalesce(current_setting('test.role',true),'service_role') $$;
    CREATE TABLE orders(id uuid PRIMARY KEY,status text,payment_method text,meta jsonb);
    CREATE TABLE binance_deposits(id uuid PRIMARY KEY,kind text,status text,meta jsonb);`);
  await db.exec(await readFile(new URL("../../supabase/migrations/20261218092219_dbf1c81f-2f73-406a-8c56-a1c16f3c9420.sql", import.meta.url), "utf8"));
}, 30000);

afterAll(() => db.close());

beforeEach(async () => {
  await db.exec("SET test.role='service_role'; DELETE FROM orders; DELETE FROM binance_deposits;");
  await db.query("INSERT INTO orders VALUES($1,'pending','eps_card',$2)", [orderId, {
    eps_paid: true, paid_at: "2026-12-18T09:00:00Z", eps_transaction_id: "provider-1",
    website_supplier_attempt: "reservation-1", awaiting_payment: false,
  }]);
  await db.query("INSERT INTO binance_deposits VALUES($1,'eps','pending',$2)", [depositId, {
    mtid: "merchant-1", items: [{ product_id: "product-1", qty: 1 }], next_check_at: "2026-12-18T09:30:00Z",
  }]);
});

test("order diagnostic merge preserves paid and supplier reservation metadata", async () => {
  await db.query("SELECT public.record_eps_last_check('order',$1,'EPS confirmed; settlement accepted')", [orderId]);
  const row = (await db.query<any>("SELECT meta FROM orders WHERE id=$1", [orderId])).rows[0];
  expect(row.meta.eps_paid).toBe(true);
  expect(row.meta.paid_at).toBe("2026-12-18T09:00:00Z");
  expect(row.meta.eps_transaction_id).toBe("provider-1");
  expect(row.meta.website_supplier_attempt).toBe("reservation-1");
  expect(row.meta.eps_last_check.reason).toBe("EPS confirmed; settlement accepted");
});

test("deposit diagnostic merge preserves checkout and scheduler metadata", async () => {
  await db.query("SELECT public.record_eps_last_check('deposit',$1,'Still pending at EPS')", [depositId]);
  const row = (await db.query<any>("SELECT meta FROM binance_deposits WHERE id=$1", [depositId])).rows[0];
  expect(row.meta.mtid).toBe("merchant-1");
  expect(row.meta.items).toEqual([{ product_id: "product-1", qty: 1 }]);
  expect(row.meta.next_check_at).toBe("2026-12-18T09:30:00Z");
  expect(row.meta.eps_last_check.reason).toBe("Still pending at EPS");
});

test("non-pending and non-EPS records cannot be changed by the diagnostic function", async () => {
  await db.exec("UPDATE orders SET status='completed',payment_method='binance'; UPDATE binance_deposits SET status='credited',kind='bybit';");
  const beforeOrders = (await db.query("SELECT meta FROM orders")).rows[0];
  const beforeDeposits = (await db.query("SELECT meta FROM binance_deposits")).rows[0];
  await db.query("SELECT public.record_eps_last_check('order',$1,'must not write')", [orderId]);
  await db.query("SELECT public.record_eps_last_check('deposit',$1,'must not write')", [depositId]);
  expect((await db.query("SELECT meta FROM orders")).rows[0]).toEqual(beforeOrders);
  expect((await db.query("SELECT meta FROM binance_deposits")).rows[0]).toEqual(beforeDeposits);
});

test("non-service callers cannot write EPS diagnostics", async () => {
  await db.exec("SET test.role='authenticated'");
  await expect(db.query("SELECT public.record_eps_last_check('order',$1,'forbidden')", [orderId])).rejects.toThrow("Forbidden");
  await db.exec("SET test.role='service_role'");
  const row = (await db.query<any>("SELECT meta FROM orders WHERE id=$1", [orderId])).rows[0];
  expect(row.meta.eps_last_check).toBeUndefined();
});
