import { afterEach, expect, test } from "bun:test";
import { supplierOrder, supplierOrderStatus, supplierProducts, supplierBalance, supplierReplaysRequestId } from "../../src/lib/suppliers/api.server";
import { supplierInputFields } from "../../src/lib/suppliers/customer-inputs";
import { supportsBuyWatch, buyWatchProductEligible } from "../../src/lib/supplier-buy-rules";

const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });
let n = 0;
const supplier = () => ({ id: `tv-${++n}`, key: "toolverio", name: "Toolverio", base_url: "https://api.toolverio.com/v1", api_key: "fixture-not-a-real-key" });
const product = (o: Record<string, unknown> = {}) => ({ id: "p12", name: "Gemini", description: "d", unit_price: 0.42, currency: "USDT", stock: 120, min_qty: 1, max_qty: 100, delivery: "instant", required_fields: [], in_stock: true, ...o });
const order = (o: Record<string, unknown> = {}) => ({ code: "TVR-1", status: "delivered", product_id: "p12", quantity: 2, items: ["link-a", "link-b"], note: "open the link", ...o });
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
const fail = (status: number, code: string) => Response.json({ ok: false, error: { code, message: code } }, { status });
const outcome = (p: Promise<unknown>) => p.then(() => "ok", (e) => (e as { deliveryOutcome?: string }).deliveryOutcome ?? "error");

test("catalogue: counted, sold-out, unlimited, team-delivered and buyer-detail rows", async () => {
  const calls = serve(() => Response.json({ ok: true, products: [
    product({ id: "a" }),
    product({ id: "b", stock: 0, in_stock: false }),
    product({ id: "c", stock: null, max_qty: 50 }),
    product({ id: "d", delivery: "manual", required_fields: ["Email", "Account Name"] }),
    product({ id: "e", unit_price: "x" }),
  ] }));
  const s = supplier();
  const list = await supplierProducts(s);
  expect(list.map((p) => [p.external_id, p.stock, p.cost_price])).toEqual([["a", 120, 0.42], ["b", 0, 0.42], ["c", 50, 0.42], ["d", 120, 0.42]]);
  expect(supplierInputFields(list[3]?.raw)).toEqual([
    { key: "email", label: "Email", type: "email", required: true },
    { key: "account_name", label: "Account Name", type: "text", required: true },
  ]);
  expect(buyWatchProductEligible(list[0]?.raw)).toBe(true);
  expect(buyWatchProductEligible(list[3]?.raw)).toBe(false);
  await supplierProducts(s);
  expect(calls).toHaveLength(1);
  expect(calls[0]?.url).toBe("https://api.toolverio.com/v1/products");
  expect(calls[0]?.auth).toBe("Bearer fixture-not-a-real-key");
});

test("an unreadable catalogue is an error, never an empty catalogue", async () => {
  serve(() => fail(500, "internal_error"));
  await expect(supplierProducts(supplier())).rejects.toThrow();
});

test("balance, capability flags and address check", async () => {
  serve(() => Response.json({ ok: true, balance: 12.5, currency: "USDT" }));
  const s = supplier();
  expect(await supplierBalance(s)).toEqual({ balance: 12.5, currency: "USDT" });
  expect(supplierReplaysRequestId(s)).toBe(true);
  expect(supportsBuyWatch("toolverio", s.base_url)).toBe(true);
  expect(supportsBuyWatch("toolverio", "https://api.toolverio.com.evil.example")).toBe(false);
  await expect(supplierBalance({ ...s, base_url: "https://evil.example/v1" })).rejects.toThrow("Unsupported");
});

test("a delivered order sends product, quantity and our key once", async () => {
  const calls = serve((c) => c.method === "POST"
    ? Response.json({ ok: true, order: order(), balance_after: 1 }, { status: 201 })
    : Response.json({ ok: true, product: product() }));
  expect(await supplierOrder(supplier(), "p12", 2, "website-order-77")).toEqual({ code: "TVR-1", items: ["link-a", "link-b"] });
  const posts = calls.filter((c) => c.method === "POST");
  expect(posts).toHaveLength(1);
  expect(posts[0]?.body).toEqual({ product_id: "p12", quantity: 2 });
  expect(posts[0]?.idem).toBe("website-order-77");
});

test("buyer details go under the supplier's own field names; a missing detail never reaches the purchase", async () => {
  const calls = serve((c) => c.method === "POST"
    ? Response.json({ ok: true, order: order({ quantity: 1, status: "pending", items: [] }) }, { status: 201 })
    : Response.json({ ok: true, product: product({ required_fields: ["Email"] }) }));
  const res = await supplierOrder(supplier(), "p12", 1, "k1", { customerInputs: { email: "buyer@mail.com" }, oneShot: true });
  expect(res).toEqual({ code: "TVR-1", items: [], pending: true });
  expect(calls.find((c) => c.method === "POST")?.body).toEqual({ product_id: "p12", quantity: 1, fields: { Email: "buyer@mail.com" } });
  calls.length = 0;
  expect(await outcome(supplierOrder(supplier(), "p12", 1, "k2", { oneShot: true }))).toBe("rejected");
  expect(calls.some((c) => c.method === "POST")).toBe(false);
});

test("definite refusals are rejections; a key conflict needs review", async () => {
  for (const [status, code, want] of [[402, "insufficient_balance", "rejected"], [409, "out_of_stock", "rejected"], [400, "missing_fields", "rejected"], [409, "idempotency_conflict", "unknown"]] as const) {
    const calls = serve((c) => c.method === "POST" ? fail(status, code) : c.url.includes("by-idempotency") ? fail(404, "order_not_found") : Response.json({ ok: true, product: product() }));
    expect(await outcome(supplierOrder(supplier(), "p12", 2, "k", { oneShot: true }))).toBe(want);
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(1);
  }
});

test("an uncertain purchase is read back by the same key and never bought again", async () => {
  const calls = serve((c) => c.method === "POST" ? new Response("gateway", { status: 502 })
    : c.url.endsWith("/orders/by-idempotency/k9") ? Response.json({ ok: true, order: order() })
    : Response.json({ ok: true, product: product() }));
  expect(await supplierOrder(supplier(), "p12", 2, "k9", { oneShot: true })).toEqual({ code: "TVR-1", items: ["link-a", "link-b"] });
  expect(calls.filter((c) => c.method === "POST")).toHaveLength(1);
});

test("an uncertain purchase with no readable order stays unknown", async () => {
  serve((c) => c.method === "POST" ? new Response("gateway", { status: 502 })
    : c.url.includes("by-idempotency") ? fail(404, "order_not_found") : Response.json({ ok: true, product: product() }));
  expect(await outcome(supplierOrder(supplier(), "p12", 2, "k", { oneShot: true }))).toBe("unknown");
});

test("an order for another product or quantity is never delivered", async () => {
  serve((c) => c.method === "POST" ? Response.json({ ok: true, order: order({ quantity: 5 }) })
    : c.url.includes("by-idempotency") ? Response.json({ ok: true, order: order({ product_id: "zz" }) }) : Response.json({ ok: true, product: product() }));
  expect(await outcome(supplierOrder(supplier(), "p12", 2, "k", { oneShot: true }))).toBe("unknown");
});

test("waiting orders are read back: delivered, refunded or still waiting", async () => {
  let status = "processing";
  serve(() => Response.json({ ok: true, order: order({ status, items: status === "delivered" ? ["x", "y"] : [] }) }));
  const s = supplier();
  expect((await supplierOrderStatus(s, "TVR-1")).state).toBe("pending");
  status = "pending";
  expect((await supplierOrderStatus(s, "TVR-1")).state).toBe("pending");
  status = "refunded";
  expect((await supplierOrderStatus(s, "TVR-1")).state).toBe("refunded");
  status = "delivered";
  expect(await supplierOrderStatus(s, "TVR-1")).toMatchObject({ state: "completed", items: ["x", "y"], instructions: "open the link" });
  await expect(supplierOrderStatus(s, "TVR-2")).rejects.toThrow("mismatch");
});
