import { afterEach, beforeEach, expect, mock, test } from "bun:test";

// In-memory orders table with the conditional claim the real queries rely on.
let order: any;
const credits: any[] = [], messages: any[] = [], notices: string[] = [], webhooks: any[] = [];
const processingPosts: string[] = [], generalPosts: string[] = [];
const supplier = { id: "s1", key: "qamify", name: "Qamify", base_url: "https://api.qamify.site", api_key: "fixture-not-a-real-key", is_enabled: true };

const db = {
  from(table: string) {
    let patch: any = null;
    const filters: Record<string, any> = {};
    let needsMark = false;
    const q: any = {
      select: () => q,
      update: (p: any) => { patch = p; return q; },
      eq: (k: string, v: any) => { filters[k] = v; return q; },
      not: () => { needsMark = true; return q; },
      order: () => q, limit: () => q,
      maybeSingle: async () => ({ data: table === "suppliers" ? supplier : table === "resellers" ? { telegram_id: 777 } : order }),
      then(resolve: any) {
        const hit = table === "orders" && order.id === filters["id"] && (!filters["status"] || order.status === filters["status"]) && (!needsMark || order.meta?.supplier_pending);
        if (hit && patch) order = { ...order, ...patch };
        return Promise.resolve({ data: hit ? [{ id: order.id }] : [], error: null }).then(resolve);
      },
    };
    return q;
  },
  async rpc(name: string, p: any) {
    if (name === "order_meta_merge") { order = { ...order, meta: { ...order.meta, ...p.p_patch } }; return { error: null }; }
    if (name === "bot_user_credit" || name === "profile_wallet_credit") { credits.push({ name, ...p }); return { data: { ok: true }, error: null }; }
    return { data: null, error: null };
  },
};
mock.module("@/integrations/supabase/client.server", () => ({ supabaseAdmin: db }));
mock.module("@/lib/telegram.server", () => ({ sendMessage: async (...a: unknown[]) => { messages.push(a); } }));
mock.module("@/lib/bot/deliver-items.server", () => ({ deliverItemsToChat: async (...a: unknown[]) => { messages.push(a); } }));
mock.module("@/lib/bot/engine.server", () => ({ notifyAdmins: async (text: string) => { notices.push(text); }, announceOrderSale: async () => {} }));
mock.module("@/lib/reseller/delivery-save.server", () => ({ saveResellerDelivery: async (_orderId: string, content: string) => {
  order = { ...order, status: "completed", delivered_content: content };
  return order;
} }));
mock.module("@/lib/live-update.server", () => ({
  enqueueProcessingPost: async (id: string) => { processingPosts.push(id); },
  enableGeneralPurchasePost: async (id: string) => { generalPosts.push(id); },
}));
mock.module("@/lib/reseller/webhook.server", () => ({ pushResellerOrderEvent: async (...a: unknown[]) => { webhooks.push(a); } }));

const { checkPendingSupplierOrder, markSupplierPending } = await import("../../src/lib/suppliers/pending.server");

const originalFetch = globalThis.fetch;
const supplierSays = (o: any) => { globalThis.fetch = mock(async () => Response.json({ ok: true, order: { code: "RA-1", qty: 1, ...o } })) as unknown as typeof fetch; };
beforeEach(() => {
  processingPosts.length = 0; generalPosts.length = 0;
  credits.length = 0; messages.length = 0; notices.length = 0; webhooks.length = 0;
  order = { id: "o1", order_no: 77, status: "pending", source: "bot", telegram_id: 555, user_id: null, reseller_id: null, total: 5, quantity: 1,
    product_name: "Muse", meta: { paid: true, supplier_pending: { code: "RA-1", supplier_id: "s1", since: "x", checked_at: "x" } } };
});
afterEach(() => { globalThis.fetch = originalFetch; });

test("a still-waiting order stays pending and nothing is credited or delivered", async () => {
  supplierSays({ status: "pending", items: [] });
  expect((await checkPendingSupplierOrder("o1")).ok).toBe(false);
  expect(order.status).toBe("pending");
  expect(order.meta.supplier_pending.code).toBe("RA-1");
  expect(credits).toHaveLength(0);
});

test("a delivered order completes once and a second check does not deliver again", async () => {
  supplierSays({ status: "completed", items: [{ content: "Tokens added to your account." }] });
  const first = await checkPendingSupplierOrder("o1");
  expect(first.ok).toBe(true);
  expect(order.status).toBe("completed");
  expect(order.delivered_content).toContain("Tokens added to your account.");
  expect(order.meta.supplier_pending).toBeUndefined();
  const sent = messages.length;
  expect(sent).toBeGreaterThan(0);
  const second = await checkPendingSupplierOrder("o1");
  expect(second.items).toBeUndefined();
  expect(messages.length).toBe(sent);
  expect(credits).toHaveLength(0);
});

test("a completed reseller supplier order notifies the linked Telegram and webhook exactly once", async () => {
  order = { ...order, source: "api_website", telegram_id: 0, reseller_id: "r1", external_ref: "reseller-ref" };
  supplierSays({ status: "completed", items: [{ content: "Tokens added to your account." }] });

  expect((await checkPendingSupplierOrder("o1")).ok).toBe(true);
  expect(order.status).toBe("completed");
  expect(messages).toHaveLength(1);
  expect(messages[0]?.[0]).toBe(777);
  expect(messages[0]?.[1]).toContain("API order #77");
  expect(messages[0]?.[1]).toContain("completed");
  expect(webhooks).toHaveLength(1);
  expect(webhooks[0]?.[0]).toBe("r1");

  await checkPendingSupplierOrder("o1");
  expect(messages).toHaveLength(1);
  expect(webhooks).toHaveLength(1);
  expect(credits).toHaveLength(0);
});

test("a supplier refund cancels the order and credits the buyer's wallet exactly once", async () => {
  supplierSays({ status: "refunded", items: [], delivery_error: "Invalid code" });
  await checkPendingSupplierOrder("o1");
  expect(order.status).toBe("cancelled");
  expect(order.meta.refunded).toBe(true);
  expect(credits).toEqual([expect.objectContaining({ name: "bot_user_credit", _telegram_id: 555, _amount: 5, _reference: "order-77-supplier-refund" })]);
  await checkPendingSupplierOrder("o1");
  expect(credits).toHaveLength(1);
});

test("a guest website order with no wallet is never auto-refunded; the admin is told", async () => {
  order = { ...order, source: "website", telegram_id: 0, user_id: null, customer_email: "buyer@example.com" };
  supplierSays({ status: "refunded", items: [] });
  await checkPendingSupplierOrder("o1");
  expect(order.status).toBe("pending");
  expect(order.meta.supplier_refunded).toBe(true);
  expect(order.meta.supplier_pending).toBeUndefined();
  expect(credits).toHaveLength(0);
  expect(notices).toHaveLength(1);
});

test("an email-account website order is refunded to its website wallet", async () => {
  order = { ...order, source: "website", telegram_id: 0, user_id: "u1" };
  supplierSays({ status: "refunded", items: [] });
  await checkPendingSupplierOrder("o1");
  expect(order.status).toBe("cancelled");
  expect(credits).toEqual([expect.objectContaining({ name: "profile_wallet_credit", _user_id: "u1", _amount: 5 })]);
});

test("an order that starts waiting at the supplier queues one processing group post", async () => {
  await markSupplierPending("o1", "s1", "RA-9");
  expect(order.meta.supplier_pending.code).toBe("RA-9");
  expect(processingPosts).toEqual(["o1"]);
});

test("bot and reseller orders completed after waiting get their General Chat post once; website orders keep their own path", async () => {
  supplierSays({ status: "completed", items: [{ content: "Tokens added to your account." }] });
  await checkPendingSupplierOrder("o1");
  await checkPendingSupplierOrder("o1");
  expect(generalPosts).toEqual(["o1"]);

  generalPosts.length = 0;
  order = { ...order, status: "pending", source: "api_website", telegram_id: 0, reseller_id: "r1",
    meta: { paid: true, supplier_pending: { code: "RA-1", supplier_id: "s1", since: "x", checked_at: "x" } } };
  await checkPendingSupplierOrder("o1");
  expect(generalPosts).toEqual(["o1"]);
});
