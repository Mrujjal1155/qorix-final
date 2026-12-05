import { afterEach, expect, mock, test } from "bun:test";
import { supplierOrder, supplierOrderStatus, supplierProducts } from "../../src/lib/suppliers/api.server";
import { checkProductInputs, savedCustomerInputs, supplierInputFields, supplierOrderState } from "../../src/lib/suppliers/customer-inputs";
import { existingProductSyncPatch } from "../../src/lib/suppliers/sync-patch";
import { requiredBuyInputs } from "../../src/lib/suppliers/buy-now.server";

const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });

const supplier = { id: "qamify-test", key: "qamify", name: "Qamify", base_url: "https://api.qamify.site", api_key: "fixture-not-a-real-key" };
const museFields = [{ key: "muse_redeem_code", label: "Your Muse Invite / Redeem Code (6-char)", type: "text", required: true }];

test("supplier fields are read from the catalogue row; an unreadable list counts as none", () => {
  expect(supplierInputFields({ customer_input_fields: museFields })).toEqual(museFields as any);
  expect(supplierInputFields({ customer_input_fields: [] })).toEqual([]);
  expect(supplierInputFields({ customer_input_fields: [{ key: "Bad Key", label: "x", type: "text" }] })).toEqual([]);
  expect(supplierInputFields(null)).toEqual([]);
});

test("a sync writes the supplier's required fields and leaves products without them untouched", () => {
  expect(existingProductSyncPatch({ price: 5, stock: 9, supplierEnabled: true, supplierInputFields: museFields })).toEqual({
    price: 5, supplier_stock: 9, customer_input_fields: museFields,
  });
  expect(existingProductSyncPatch({ price: 5, stock: 9, supplierEnabled: true, supplierInputFields: [] })).toEqual({ price: 5, supplier_stock: 9 });
});

test("buyer details are checked before any money moves", () => {
  expect(checkProductInputs(museFields, {})).toEqual({ ok: false, error: expect.any(String) } as any);
  expect(checkProductInputs(museFields, { muse_redeem_code: " AB12CD " })).toEqual({ ok: true, values: { muse_redeem_code: "AB12CD" } });
  expect(checkProductInputs([], { anything: "x" })).toEqual({ ok: true, values: null });
  expect(checkProductInputs([{ key: "your_email", label: "Your Email", type: "email", required: true }], { your_email: "not-an-email" }).ok).toBe(false);
  expect(savedCustomerInputs({ customer_inputs: { muse_redeem_code: "AB12CD", empty: " " } })).toEqual({ muse_redeem_code: "AB12CD" });
  expect(savedCustomerInputs({})).toBeNull();
});

test("Buy Orders refuse a product that needs details when they are missing", () => {
  expect(() => requiredBuyInputs({ customer_input_fields: museFields }, {})).toThrow("nothing was bought");
  expect(requiredBuyInputs({ customer_input_fields: museFields }, { muse_redeem_code: "AB12CD" })).toEqual({ muse_redeem_code: "AB12CD" });
  expect(requiredBuyInputs({}, undefined)).toBeNull();
});

test("only a clear supplier answer ends the wait", () => {
  expect(supplierOrderState({ status: "pending" }).state).toBe("pending");
  expect(supplierOrderState({ status: "preorder" }).state).toBe("pending");
  expect(supplierOrderState({ status: "weird" }).state).toBe("pending");
  expect(supplierOrderState({ status: "completed", refunded_cents: 30 })).toEqual({ state: "completed", refundedCents: 30, error: null });
  expect(supplierOrderState({ status: "refunded", delivery_error: "Invalid code" })).toEqual({ state: "refunded", refundedCents: 0, error: "Invalid code" });
});

test("the order carries the buyer details once and a queued order is reported as pending, not bought again", async () => {
  const calls: { url: string; method: string; body: any }[] = [];
  const pendingOrder = { code: "RA-7C1D2E3F4A", status: "pending", delivery_type: "manual", qty: 1, items: [] };
  globalThis.fetch = mock(async (url: any, init: any) => {
    calls.push({ url: String(url), method: String(init?.method ?? "GET"), body: init?.body ? JSON.parse(String(init.body)) : null });
    return Response.json({ ok: true, order: pendingOrder }, { status: init?.method === "POST" ? 202 : 200 });
  }) as unknown as typeof fetch;

  const result = await supplierOrder(supplier as any, "185", 1, "website-order-abc12345", { customerInputs: { muse_redeem_code: "AB12CD" }, oneShot: true });
  expect(result).toEqual({ code: "RA-7C1D2E3F4A", items: [], pending: true });
  const posts = calls.filter((c) => c.method === "POST");
  expect(posts).toHaveLength(1);
  expect(posts[0]?.url).toBe("https://api.qamify.site/v1/orders");
  expect(posts[0]?.body).toMatchObject({ product_id: 185, qty: 1, customer_inputs: { muse_redeem_code: "AB12CD" } });
});

test("an order without buyer details sends no customer_inputs key", async () => {
  let body: any = null;
  globalThis.fetch = mock(async (_url: any, init: any) => {
    if (init?.method === "POST") body = JSON.parse(String(init.body));
    return Response.json({ ok: true, order: { code: "RA-1", status: "completed", items: [{ content: "user:pass" }] } }, { status: 201 });
  }) as unknown as typeof fetch;
  const result = await supplierOrder(supplier as any, "10", 1, "website-order-abc12345", { oneShot: true });
  expect(result.items).toHaveLength(1);
  expect(result.pending).toBeUndefined();
  expect("customer_inputs" in body).toBe(false);
});

test("a waiting order is read back with GET only and delivers, refunds or keeps waiting", async () => {
  const answer = (order: any) => {
    const fetchMock = mock(async () => Response.json({ ok: true, order }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    return fetchMock;
  };
  let fetchMock = answer({ code: "RA-1", status: "completed", qty: 1, items: [{ content: "Tokens added to your account." }] });
  const done = await supplierOrderStatus(supplier as any, "RA-1");
  expect(done.state).toBe("completed");
  expect(done.items).toHaveLength(1);
  expect(done.items[0]).toContain("Tokens added to your account.");
  for (const [, init] of fetchMock.mock.calls as any[]) expect(init?.method ?? "GET").toBe("GET");

  answer({ code: "RA-1", status: "refunded", qty: 1, items: [], delivery_error: "Invalid code" });
  expect(await supplierOrderStatus(supplier as any, "RA-1")).toMatchObject({ state: "refunded", items: [], error: "Invalid code" });

  answer({ code: "RA-1", status: "pending", qty: 1, items: [] });
  expect((await supplierOrderStatus(supplier as any, "RA-1")).state).toBe("pending");

  answer({ code: "RA-OTHER", status: "completed", qty: 1, items: [{ content: "x" }] });
  await expect(supplierOrderStatus(supplier as any, "RA-1")).rejects.toThrow("mismatch");
});

test("an unlimited-stock product is sellable even though its stock number is 0", async () => {
  globalThis.fetch = mock(async () => Response.json({ ok: true, products: [
    { id: 185, name: "Muse 30B", unit_price_cents: 160, stock: 0, stock_unlimited: true, delivery_type: "manual", customer_input_fields: museFields },
    { id: 10, name: "Plain", unit_price_cents: 39, stock: 0, stock_unlimited: false },
  ] })) as unknown as typeof fetch;
  const list = await supplierProducts(supplier as any);
  expect(list.find((p) => p.external_id === "185")?.stock).toBe(9999);
  expect(list.find((p) => p.external_id === "10")?.stock).toBe(0);
});
