import { afterEach, expect, test } from "bun:test";
import { supplierOrder, supplierOrderStatus, supplierProducts, supplierBalance, supplierReplaysRequestId } from "../../src/lib/suppliers/api.server";
import { supportsBuyWatch } from "../../src/lib/supplier-buy-rules";

const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });
let n = 0;
const supplier = () => ({ id: `dante-${++n}`, key: "dantehub", name: "Dantehub", base_url: "https://dantehub.shop/api/public/v1", api_key: "fixture-not-a-real-key" });
const PID = "00000000-0000-4000-8000-000000000001";
const order = (o: Record<string, unknown> = {}) => ({ order_id: "DH-1", ref: "qorix-1", status: "delivered", product_id: PID, qty: 1, delivery: "login: a\npass: b", ...o });
type Call = { method: string; url: string; body: any; auth: string | null };
function serve(handler: (c: Call) => Response) {
  const calls: Call[] = [];
  globalThis.fetch = (async (url: any, init: any = {}) => {
    const c = { method: init.method ?? "GET", url: String(url), body: init.body ? JSON.parse(init.body) : null, auth: init.headers?.Authorization ?? null };
    calls.push(c);
    return handler(c);
  }) as typeof fetch;
  return calls;
}
const fail = (status: number, code: string) => Response.json({ ok: false, error: { code, message: code } }, { status });

test("catalogue: counted, sold-out, uncounted and non-dollar rows", async () => {
  const calls = serve(() => Response.json({ ok: true, products: [
    { id: "a", title: "A", price: 1.7, currency: "USDT", in_stock: true, stock: 12, stock_status: "available" },
    { id: "b", title: "B", price: 2, currency: "USDT", in_stock: false, stock: 0, stock_status: "out_of_stock", preorder_available: true },
    { id: "c", title: "C", price: 3, currency: "USDT", in_stock: true, stock: null, stock_status: "available" },
    { id: "d", title: "D", price: 3, currency: "EUR", in_stock: true, stock: 5 },
  ] }));
  const s = supplier();
  const list = await supplierProducts(s);
  expect(list.map((p) => [p.external_id, p.stock, p.cost_price])).toEqual([["a", 12, 1.7], ["b", 0, 2], ["c", 20, 3]]);
  await supplierProducts(s);
  expect(calls).toHaveLength(1); // shared briefly to stay inside their request budget
  expect(calls[0]?.url).toBe("https://dantehub.shop/api/public/v1/products");
  expect(calls[0]?.auth).toBe("Bearer fixture-not-a-real-key");
});

test("an unreadable catalogue is an error, never an empty catalogue", async () => {
  serve(() => fail(503, "catalogue_unavailable"));
  await expect(supplierProducts(supplier())).rejects.toThrow();
});

test("balance and capability flags", async () => {
  serve(() => Response.json({ ok: true, balance: 50, currency: "USDT" }));
  const s = supplier();
  expect(await supplierBalance(s)).toEqual({ balance: 50, currency: "USDT" });
  expect(supplierReplaysRequestId(s)).toBe(true);
  expect(supportsBuyWatch("dantehub", s.base_url)).toBe(true);
  expect(supportsBuyWatch("dantehub", "https://dantehub.shop.evil.example")).toBe(false);
});

test("a delivered order sends product, quantity and our reference once", async () => {
  const calls = serve(() => Response.json({ ok: true, duplicate: false, order: order() }, { status: 201 }));
  const res = await supplierOrder(supplier(), PID, 1, "qorix-1");
  expect(res).toEqual({ code: "DH-1", items: ["login: a\npass: b"] });
  expect(calls).toHaveLength(1);
  expect(calls[0]?.body).toEqual({ product_id: PID, qty: 1, ref: "qorix-1" });
});

test("a paid order still processing is reported as waiting, not failed, with no second purchase", async () => {
  const calls = serve(() => Response.json({ ok: true, order: order({ status: "processing", delivery: null }) }));
  const res = await supplierOrder(supplier(), PID, 1, "qorix-1", { oneShot: true });
  expect(res).toEqual({ code: "DH-1", items: [], pending: true });
  expect(calls.filter((c) => c.method === "POST")).toHaveLength(1);
});

test("insufficient balance and sold out are definite rejections", async () => {
  for (const [status, code] of [[402, "insufficient_balance"], [409, "out_of_stock"]] as const) {
    const calls = serve(() => fail(status, code));
    const error = await supplierOrder(supplier(), PID, 1, "qorix-1").catch((e) => e);
    expect(error.deliveryOutcome).toBe("rejected");
    expect(calls).toHaveLength(1);
  }
});

test("an uncertain payment is read back by reference and never bought again", async () => {
  const calls = serve((c) => c.method === "POST" ? fail(503, "payment_pending") : Response.json({ ok: true, order: order() }));
  const res = await supplierOrder(supplier(), PID, 1, "qorix-1", { oneShot: true });
  expect(res.items).toEqual(["login: a\npass: b"]);
  expect(calls.map((c) => c.method)).toEqual(["POST", "GET"]);
  expect(calls[1]?.url).toBe("https://dantehub.shop/api/public/v1/orders/qorix-1");
});

test("an uncertain payment with no readable order stays unknown", async () => {
  const calls = serve((c) => c.method === "POST" ? new Response("gateway", { status: 502 }) : fail(404, "not_found"));
  const error = await supplierOrder(supplier(), PID, 1, "qorix-1").catch((e) => e);
  expect(error.deliveryOutcome).toBe("unknown");
  expect(calls.filter((c) => c.method === "POST")).toHaveLength(1);
});

test("an order for another reference or quantity is never delivered", async () => {
  serve(() => Response.json({ ok: true, order: order({ qty: 2 }) }));
  const error = await supplierOrder(supplier(), PID, 1, "qorix-1", { oneShot: true }).catch((e) => e);
  expect(error.deliveryOutcome).toBe("unknown");
});

test("more than 20 per order is refused before anything is sent", async () => {
  const calls = serve(() => Response.json({ ok: true, order: order() }));
  const error = await supplierOrder(supplier(), PID, 21, "qorix-1").catch((e) => e);
  expect(error.deliveryOutcome).toBe("rejected");
  expect(calls).toHaveLength(0);
});

test("waiting order check: delivered, cancelled and still processing", async () => {
  serve(() => Response.json({ ok: true, order: order() }));
  expect(await supplierOrderStatus(supplier(), "DH-1")).toMatchObject({ state: "completed", items: ["login: a\npass: b"] });
  serve(() => Response.json({ ok: true, order: order({ status: "cancelled", delivery: null }) }));
  expect(await supplierOrderStatus(supplier(), "DH-1")).toMatchObject({ state: "refunded", items: [] });
  serve(() => Response.json({ ok: true, order: order({ status: "processing", delivery: null }) }));
  expect(await supplierOrderStatus(supplier(), "DH-1")).toMatchObject({ state: "pending", items: [] });
  serve(() => Response.json({ ok: true, order: order({ order_id: "DH-OTHER" }) }));
  await expect(supplierOrderStatus(supplier(), "DH-1")).rejects.toThrow();
});

test("only the documented address is accepted and redirects are refused", async () => {
  const calls = serve(() => new Response(null, { status: 302, headers: { Location: "https://evil.example" } }));
  await expect(supplierBalance({ ...supplier(), base_url: "https://dantehub.shop/other" })).rejects.toThrow("Unsupported");
  expect(calls).toHaveLength(0);
  await expect(supplierBalance(supplier())).rejects.toThrow("redirected");
});
