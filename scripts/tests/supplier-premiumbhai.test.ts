import { afterEach, expect, test } from "bun:test";
import { supplierOrder, supplierProducts, supplierBalance, supplierPing, supplierReplaysRequestId } from "../../src/lib/suppliers/api.server";
import { supportsBuyWatch } from "../../src/lib/supplier-buy-rules";

const originalFetch = globalThis.fetch;
const realNow = Date.now;
afterEach(() => { globalThis.fetch = originalFetch; Date.now = realNow; });
let n = 0;
const supplier = () => ({ id: `pb-${++n}`, key: "premiumbhai", name: "PremiumBhai", base_url: "https://premiumbhai.store", api_key: "fixture-not-a-real-key" });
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
const outcome = (p: Promise<unknown>) => p.then(() => "ok", (e) => (e as { deliveryOutcome?: string }).deliveryOutcome ?? "error");
const limited = (retry: number) => Response.json({ success: false, retry_after: retry, message: "Rate limit exceeded" }, { status: 429 });

test("catalogue: `_id` is the product id; unpriced, inactive and uncounted rows are handled safely; the key is never in the URL", async () => {
  const calls = serve(() => Response.json({ success: true, walletCurrency: "USD", products: [
    { _id: 5, name: "ChatGPT Plus", price: 2.5, stock: 14, description: "d" },
    { _id: "7", name: "Sold out", price: "1.20", stock: 0 },
    { _id: 8, name: "No count", price: 3 },
    { _id: 9, name: "No price" },
    { _id: 10, name: "Off", price: 1, stock: 4, is_active: false },
    { _id: 11, name: "Other money", price: 100, stock: 4, currency: "BDT" },
  ] }));
  const s = supplier();
  const list = await supplierProducts(s);
  expect(list.map((p) => [p.external_id, p.cost_price, p.stock])).toEqual([["5", 2.5, 14], ["7", 1.2, 0], ["8", 3, 0]]);
  expect(calls[0]?.url).toBe("https://premiumbhai.store/api/telegram-buyer/products");
  expect(calls[0]?.auth).toBe("Bearer fixture-not-a-real-key");
});

test("their 90-second limit: one catalogue request per window, and a 429 is waited out with the last catalogue kept", async () => {
  let now = 1_000_000;
  Date.now = () => now;
  let mode: "ok" | "limited" = "ok";
  const calls = serve(() => mode === "ok" ? Response.json({ success: true, products: [{ _id: 1, name: "A", price: 1, stock: 2 }] }) : limited(87));
  const s = supplier();
  await supplierProducts(s);
  now += 60_000;
  await supplierProducts(s);
  expect(calls).toHaveLength(1);
  now += 40_000;
  mode = "limited";
  expect((await supplierProducts(s)).map((p) => p.external_id)).toEqual(["1"]);
  expect(calls).toHaveLength(2);
  // Inside retry_after nothing more is sent, however often we are asked.
  now += 30_000;
  await supplierProducts(s);
  await supplierProducts(s);
  expect(calls).toHaveLength(2);
  now += 60_000;
  mode = "ok";
  await supplierProducts(s);
  expect(calls).toHaveLength(3);
});

test("an unreadable or unrecognised catalogue is an error, never an empty catalogue", async () => {
  serve(() => new Response("<html>502</html>", { status: 502 }));
  await expect(supplierProducts(supplier())).rejects.toThrow();
  serve(() => Response.json({ success: true, products: [{ foo: 1 }, { bar: 2 }] }));
  await expect(supplierProducts(supplier())).rejects.toThrow("not recognised");
  serve(() => limited(90));
  await expect(supplierProducts(supplier())).rejects.toThrow("rate limit");
});

test("balance is read once per window, test connection uses it, and other hosts are refused", async () => {
  const calls = serve(() => Response.json({ success: true, balance: 12.5, walletCurrency: "USD" }));
  const s = supplier();
  expect(await supplierBalance(s)).toEqual({ balance: 12.5, currency: "USD" });
  expect(await supplierPing(s)).toEqual({ ok: true, status: "active" });
  expect(calls).toHaveLength(1);
  expect(supplierReplaysRequestId(s)).toBe(true);
  expect(supportsBuyWatch("premiumbhai", s.base_url)).toBe(false);
  await expect(supplierBalance({ ...s, base_url: "https://premiumbhai.store.evil.example" })).rejects.toThrow("Unsupported");
  serve(() => Response.json({ success: false, message: "Invalid API key" }, { status: 401 }));
  await expect(supplierPing(supplier())).rejects.toThrow("Invalid API key");
});

test("a delivered purchase sends product, quantity and our key exactly once", async () => {
  const calls = serve(() => Response.json({ success: true, productId: "5", quantity: 2, orderNumber: "PB-77", purchaseId: 77, status: "completed", deliveredAccounts: ["a@x.com:pw1", "b@x.com:pw2"] }));
  expect(await supplierOrder(supplier(), "5", 2, "website order/77")).toEqual({ code: "PB-77", items: ["a@x.com:pw1", "b@x.com:pw2"] });
  expect(calls).toHaveLength(1);
  expect(calls[0]?.url).toBe("https://premiumbhai.store/api/telegram-buyer/purchase");
  expect(calls[0]?.body).toEqual({ product_id: "5", quantity: 2, idempotency_key: "websiteorder77" });
  expect(calls[0]?.idem).toBe("websiteorder77");
});

test("refusals are definite and not charged; uncertain answers are never repeated", async () => {
  const s = supplier();
  let calls = serve(() => Response.json({ success: false, message: "Insufficient balance" }));
  expect(await outcome(supplierOrder(s, "5", 1, "r1"))).toBe("rejected");
  calls = serve(() => Response.json({ success: false, message: "Out of stock" }, { status: 400 }));
  expect(await outcome(supplierOrder(s, "5", 1, "r2"))).toBe("rejected");
  calls = serve(() => new Response("gateway", { status: 502 }));
  expect(await outcome(supplierOrder(s, "5", 1, "r3"))).toBe("unknown");
  expect(calls).toHaveLength(1);
  calls = serve(() => Response.json({ success: true, productId: "5", quantity: 1, purchaseId: 9, status: "pending", deliveredAccounts: [] }));
  expect(await outcome(supplierOrder(s, "5", 1, "r4"))).toBe("unknown");
  calls = serve(() => Response.json({ success: true, productId: "6", quantity: 1, deliveredAccounts: ["x"] }));
  expect(await outcome(supplierOrder(s, "5", 1, "r5"))).toBe("unknown");
  expect(calls).toHaveLength(1);
});

test("a rate-limited purchase is not charged and no further purchase is sent until retry_after passes", async () => {
  let now = 5_000_000;
  Date.now = () => now;
  const s = supplier();
  const calls = serve(() => limited(40));
  expect(await outcome(supplierOrder(s, "5", 1, "q1"))).toBe("rejected");
  expect(await outcome(supplierOrder(s, "5", 1, "q2"))).toBe("rejected");
  expect(calls).toHaveLength(1);
  now += 41_000;
  serve(() => Response.json({ success: true, productId: "5", quantity: 1, purchaseId: 3, deliveredAccounts: ["k"] }));
  expect(await supplierOrder(s, "5", 1, "q3")).toEqual({ code: "3", items: ["k"] });
});
