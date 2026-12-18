import { beforeEach, expect, mock, test } from "bun:test";

const depositId = "11111111-1111-4111-8111-111111111111";
const orderId = "22222222-2222-4222-8222-222222222222";
let deposit: any;
let order: any;
let botResult: any;
let websiteResult: any;
const botCalls: unknown[][] = [];
const websiteCalls: unknown[][] = [];

mock.module("@/integrations/supabase/client.server", () => ({ supabaseAdmin: {
  from(table: string) {
    let failed = false;
    const query: any = {
      // orders has no expires_at column: selecting it makes the real read fail.
      select: (cols: string) => { if (table === "orders" && /expires_at/.test(cols)) failed = true; return query; },
      eq: () => query,
      maybeSingle: async () => failed
        ? { data: null, error: { message: "column orders.expires_at does not exist" } }
        : { data: table === "binance_deposits" ? deposit : order, error: null },
    };
    return query;
  },
} }));
mock.module("@/lib/bot/engine.server", () => ({ settleEpsBotPayment: async (...args: unknown[]) => {
  botCalls.push(args);
  return botResult;
} }));
mock.module("@/lib/eps-settle.server", () => ({ settleEpsPayment: async (...args: unknown[]) => {
  websiteCalls.push(args);
  return websiteResult;
} }));

const { recheckPendingEpsPayment } = await import("../../src/lib/eps-recheck.server");

beforeEach(() => {
  deposit = { id: depositId, kind: "eps", status: "pending", created_at: new Date().toISOString(), expires_at: null };
  order = { id: orderId, status: "pending", txid: "EPS-merchant-1", created_at: new Date().toISOString(), expires_at: null, meta: {} };
  botResult = { ok: false, reason: "Payment is pending at EPS." };
  websiteResult = { ok: false, reason: "Payment is pending at EPS." };
  botCalls.length = 0;
  websiteCalls.length = 0;
});

test("pending bot EPS recheck uses only the existing bot settlement path", async () => {
  const result = await recheckPendingEpsPayment(`d-${depositId}`);
  expect(result).toEqual({ ok: false, reason: "Payment is pending at EPS.", credited: false });
  expect(botCalls).toEqual([[depositId]]);
  expect(websiteCalls).toHaveLength(0);
});

test("expired bot EPS payment cannot enter settlement", async () => {
  deposit.created_at = "2026-12-18T08:00:00.000Z";
  deposit.expires_at = "2026-12-18T08:30:00.000Z";
  const result = await recheckPendingEpsPayment(`d-${depositId}`);
  expect(result.ok).toBe(false);
  expect(result.reason).toContain("window has closed");
  expect(botCalls).toHaveLength(0);
});

test("pending website EPS recheck reuses its saved merchant ID and existing settlement", async () => {
  order.meta.eps_transaction_id = "provider-1";
  websiteResult = { ok: true, orderNo: 1042 };
  const result = await recheckPendingEpsPayment(`o-${orderId}`);
  expect(result.ok).toBe(true);
  expect(websiteCalls).toEqual([["merchant-1", "provider-1"]]);
  expect(botCalls).toHaveLength(0);
});

test("completed or non-EPS-looking website orders cannot be rechecked", async () => {
  order.status = "completed";
  expect((await recheckPendingEpsPayment(`o-${orderId}`)).ok).toBe(false);
  order.status = "pending";
  order.txid = "BINANCE-not-eps";
  expect((await recheckPendingEpsPayment(`o-${orderId}`)).ok).toBe(false);
  expect(websiteCalls).toHaveLength(0);
});

test("invalid references fail closed without calling a provider", async () => {
  expect((await recheckPendingEpsPayment("d-not-a-uuid")).ok).toBe(false);
  expect((await recheckPendingEpsPayment("x-11111111-1111-4111-8111-111111111111")).ok).toBe(false);
  expect(botCalls).toHaveLength(0);
  expect(websiteCalls).toHaveLength(0);
});
