import { afterEach, expect, test } from "bun:test";
import { supplierOrder, supplierOrderStatus, supplierProducts, supplierBalance, supplierPing, supplierReplaysRequestId } from "../../src/lib/suppliers/api.server";
import { supplierInputFields } from "../../src/lib/suppliers/customer-inputs";
import { supportsBuyWatch, buyWatchProductEligible } from "../../src/lib/supplier-buy-rules";

const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });
const BASE = "https://resellcore.io/api/public/reseller/v1";
const PID = "11111111-1111-4111-8111-111111111111";
let n = 0;
// A fresh key per test keeps the adapter's short cache and rate-limit pause from leaking between tests.
const supplier = () => ({ id: `rc-${++n}`, key: "resellcore", name: "ResellCore", base_url: BASE, api_key: `fixture-not-a-real-key-${n}` });
const product = (o: Record<string, unknown> = {}) => ({
  id: PID, name: "Example", description: "d", unit_price_cents: 39, unit_price: "0.39", currency: "USD", delivery_type: "auto",
  stock: 12, stock_unlimited: false, stock_known: true, min_qty: 1, max_qty: 0, units_per_item: 1,
  customer_input_fields: [], customer_input_configuration_valid: true, ...o,
});
const order = (o: Record<string, unknown> = {}) => ({
  code: "RA-7C1D2E3F4A", product_id: PID, qty: 2, units_per_item: 1, status: "completed", delivered_qty: 2, remaining_qty: 0,
  refunded_cents: 0, items: [{ content: "a:1" }, { content: "b:2" }], instructions: "Keep recovery settings unchanged.", ...o,
});
type Call = { method: string; url: string; body: any; auth: string | null; idem: string | null };
function serve(handler: (c: Call) => Response) {
  const calls: Call[] = [];
  globalThis.fetch = (async (url: any, init: any = {}) => {
    const c = { method: init.method ?? "GET", url: String(url), body: init.body ? JSON.parse(init.body) : null, auth: init.headers?.Authorization ?? null, idem: init.headers?.["Idempotency-Key"] ?? null };
    calls.push(c);
    return handler(c);
  }) as typeof fetch;
  return calls;
}
const fail = (status: number, code: string, headers: Record<string, string> = {}) =>
  Response.json({ ok: false, error: { code, message: code } }, { status, headers });
const outcome = (p: Promise<unknown>) => p.then(() => "ok", (e) => (e as { deliveryOutcome?: string }).deliveryOutcome ?? "error");
const withProduct = (post: (c: Call) => Response, p = product()) => (c: Call) =>
  c.method === "POST" ? post(c) : c.url.includes("/products/") ? Response.json({ ok: true, product: p }) : fail(404, "order_not_found");

test("catalogue: cents prices, counted, unlimited, unknown, delivered-later and buyer-detail rows", async () => {
  const calls = serve(() => Response.json({ ok: true, products: [
    product({ id: "a" }),
    product({ id: "b", stock: 0 }),
    product({ id: "c", stock: 0, stock_unlimited: true }),
    product({ id: "d", stock: 5, stock_known: false }),
    product({ id: "e", delivery_type: "manual", stock: 0, stock_unlimited: true, unit_price_cents: 70,
      customer_input_fields: [{ key: "redeem_code", label: "Your redeem code", type: "text", required: true }] }),
    product({ id: "f", customer_input_configuration_valid: false }),
    product({ id: "g", unit_price_cents: 0 }),
    product({ id: "h", unit_price_cents: 39.5 }),
  ] }));
  const s = supplier();
  const list = await supplierProducts(s);
  expect(list.map((p) => [p.external_id, p.stock, p.cost_price])).toEqual([
    ["a", 12, 0.39], ["b", 0, 0.39], ["c", 9999, 0.39], ["d", 0, 0.39], ["e", 9999, 0.7], ["f", 0, 0.39],
  ]);
  expect(supplierInputFields(list[4]?.raw)).toEqual([{ key: "redeem_code", label: "Your redeem code", type: "text", required: true }]);
  expect(buyWatchProductEligible(list[0]?.raw)).toBe(true);
  expect(buyWatchProductEligible(list[4]?.raw)).toBe(false);
  await supplierProducts(s);
  expect(calls).toHaveLength(1);
  expect(calls[0]?.url).toBe(`${BASE}/products`);
  expect(calls[0]?.auth).toBe(`Bearer ${s.api_key}`);
});

test("an unreadable catalogue is an error, never an empty catalogue", async () => {
  serve(() => fail(500, "internal_error"));
  await expect(supplierProducts(supplier())).rejects.toThrow();
});

test("balance in cents, key check, capability flags and address check", async () => {
  serve(() => Response.json({ ok: true, balance_cents: 961, balance: "9.61", currency: "USD" }));
  const s = supplier();
  expect(await supplierBalance(s)).toEqual({ balance: 9.61, currency: "USD" });
  expect(await supplierPing(s)).toEqual({ ok: true, status: "active" });
  expect(supplierReplaysRequestId(s)).toBe(true);
  expect(supportsBuyWatch("resellcore", s.base_url)).toBe(true);
  expect(supportsBuyWatch("resellcore", "https://resellcore.io.evil.example")).toBe(false);
  await expect(supplierBalance({ ...s, base_url: "https://evil.example/v1" })).rejects.toThrow("Unsupported");
  // The short documented base reaches the same API.
  expect(await supplierBalance({ ...s, base_url: "https://resellcore.io/v1" })).toEqual({ balance: 9.61, currency: "USD" });
});

test("a completed order sends product, qty and our key once", async () => {
  const calls = serve(withProduct(() => Response.json({ ok: true, replayed: false, order: order(), balance_cents: 1 }, { status: 201 })));
  expect(await supplierOrder(supplier(), PID, 2, "website:order/77")).toEqual({ code: "RA-7C1D2E3F4A", items: ["a:1", "b:2"] });
  const posts = calls.filter((c) => c.method === "POST");
  expect(posts).toHaveLength(1);
  expect(posts[0]?.url).toBe(`${BASE}/orders`);
  expect(posts[0]?.body).toEqual({ product_id: PID, qty: 2 });
  expect(posts[0]?.idem).toBe("website_order_77");
});

test("several delivered items per unit are grouped per bought unit", async () => {
  serve(withProduct(() => Response.json({ ok: true, order: order({ units_per_item: 2, items: ["a", "b", "c", "d"].map((content) => ({ content })) }) }, { status: 201 })));
  expect((await supplierOrder(supplier(), PID, 2, "order-group-1")).items).toEqual(["a\nb", "c\nd"]);
});

test("buyer details go only under declared keys; a missing detail never reaches the purchase", async () => {
  const p = product({ delivery_type: "manual", stock_unlimited: true, customer_input_fields: [{ key: "redeem_code", label: "Your redeem code", type: "text", required: true }] });
  const calls = serve(withProduct(() => Response.json({ ok: true, order: order({ qty: 1, status: "pending", delivered_qty: 0, items: [] }) }, { status: 202 }), p));
  expect(await supplierOrder(supplier(), PID, 1, "order-inputs-1", { customerInputs: { redeem_code: " AB12CD ", extra: "x" }, oneShot: true }))
    .toEqual({ code: "RA-7C1D2E3F4A", items: [], pending: true });
  expect(calls.find((c) => c.method === "POST")?.body).toEqual({ product_id: PID, qty: 1, customer_inputs: { redeem_code: "AB12CD" } });
  const before = calls.length;
  expect(await outcome(supplierOrder(supplier(), PID, 1, "order-inputs-2", { oneShot: true }))).toBe("rejected");
  expect(calls.slice(before).some((c) => c.method === "POST")).toBe(false);
});

test("quantity outside the product's limits is refused before any purchase", async () => {
  const calls = serve(withProduct(() => Response.json({ ok: true, order: order() }), product({ min_qty: 3, max_qty: 10 })));
  expect(await outcome(supplierOrder(supplier(), PID, 2, "order-limit-1", { oneShot: true }))).toBe("rejected");
  expect(calls.some((c) => c.method === "POST")).toBe(false);
});

test("definite refusals are rejections; a key conflict needs review", async () => {
  for (const [status, code] of [[409, "out_of_stock"], [409, "insufficient_balance"], [400, "customer_input_required"], [429, "cooldown"]] as const) {
    serve(withProduct(() => fail(status, code)));
    expect(await outcome(supplierOrder(supplier(), PID, 2, `order-refused-${code}`, { oneShot: true }))).toBe("rejected");
  }
  serve(withProduct(() => fail(409, "idempotency_key_conflict")));
  expect(await outcome(supplierOrder(supplier(), PID, 2, "order-conflict", { oneShot: true }))).toBe("unknown");
});

test("an uncertain purchase is read back by the same key and never bought again", async () => {
  const calls = serve((c) => c.method === "POST" ? new Response("gateway", { status: 502 })
    : c.url.endsWith("/orders/by-idempotency/order-lost-9") ? Response.json({ ok: true, order: order() })
    : Response.json({ ok: true, product: product() }));
  expect(await supplierOrder(supplier(), PID, 2, "order-lost-9", { oneShot: true })).toEqual({ code: "RA-7C1D2E3F4A", items: ["a:1", "b:2"] });
  expect(calls.filter((c) => c.method === "POST")).toHaveLength(1);
});

test("an uncertain purchase with no readable order stays unknown", async () => {
  serve(withProduct(() => new Response("gateway", { status: 502 })));
  expect(await outcome(supplierOrder(supplier(), PID, 2, "order-lost-10", { oneShot: true }))).toBe("unknown");
});

test("another product, another quantity or a partly delivered order is never delivered", async () => {
  for (const o of [order({ qty: 5 }), order({ product_id: "zz" }), order({ delivered_qty: 1, refunded_cents: 39 })]) {
    serve(withProduct(() => Response.json({ ok: true, order: o })));
    expect(await outcome(supplierOrder(supplier(), PID, 2, "order-mismatch", { oneShot: true }))).toBe("unknown");
  }
});

test("a rate limit pauses every later request until Retry-After has passed", async () => {
  const calls = serve(() => fail(429, "rate_limited", { "Retry-After": "30" }));
  const s = supplier();
  await expect(supplierBalance(s)).rejects.toThrow();
  await expect(supplierProducts(s)).rejects.toThrow("wait");
  expect(calls).toHaveLength(1);
});

test("waiting orders are read back: completed, refunded or still waiting", async () => {
  const s = supplier();
  serve(() => Response.json({ ok: true, order: order() }));
  expect(await supplierOrderStatus(s, "RA-7C1D2E3F4A")).toEqual({ state: "completed", refundedCents: 0, error: null, items: ["a:1", "b:2"], instructions: "Keep recovery settings unchanged." });
  serve(() => Response.json({ ok: true, order: order({ status: "refunded", refunded_cents: 78, items: [] }) }));
  expect(await supplierOrderStatus(s, "RA-7C1D2E3F4A")).toMatchObject({ state: "refunded", refundedCents: 78, items: [] });
  serve(() => Response.json({ ok: true, order: order({ status: "pending", items: [{ content: "a:1" }] }) }));
  expect(await supplierOrderStatus(s, "RA-7C1D2E3F4A")).toMatchObject({ state: "pending", items: [] });
  serve(() => Response.json({ ok: true, order: order({ code: "RA-OTHER" }) }));
  await expect(supplierOrderStatus(s, "RA-7C1D2E3F4A")).rejects.toThrow("mismatch");
});
