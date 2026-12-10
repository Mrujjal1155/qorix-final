// Server-only helper that (re)tries automatic supplier fulfilment for one order.
// Used by the bot admin panel ("Retry API delivery") and the website admin orders page.

import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  BOT_SUPPLIER_RECOVERY_GRACE_MS,
  botSupplierRetryPlan,
  interruptedBotSupplierOrder,
  type BotSupplierRetryPlan,
} from "@/lib/suppliers/bot-attempt";
import { savedCustomerInputs, supplierInputFields } from "@/lib/suppliers/customer-inputs";

const db = supabaseAdmin as any;

function esc(t: string) {
  return String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export type SupplierPreflight = { ok: boolean; reason?: string | undefined; balance?: number | undefined; currency?: string | undefined };

/** Resolve the supplier's own unit cost; customer selling prices must never be used here. */
export async function supplierUnitCost(
  productId: string,
  supplierId: string,
  externalId: string,
  liveCost?: number,
): Promise<number | null> {
  if (Number.isFinite(liveCost) && Number(liveCost) > 0) return Number(liveCost);

  const exact = await db
    .from("supplier_products")
    .select("cost_price")
    .eq("supplier_id", supplierId)
    .eq("external_id", externalId)
    .maybeSingle();
  if (Number(exact.data?.cost_price) > 0) return Number(exact.data.cost_price);

  const linked = await db
    .from("supplier_products")
    .select("cost_price")
    .eq("product_id", productId)
    .order("last_synced_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return Number(linked.data?.cost_price) > 0 ? Number(linked.data.cost_price) : null;
}

/** Check the supplier wallet the API key sees, so "insufficient balance" is reported clearly. */
export async function supplierPreflight(supplier: any, needed: number): Promise<SupplierPreflight> {
  try {
    const { supplierBalance } = await import("@/lib/suppliers/api.server");
    const bal = await supplierBalance(supplier);
    if (Number(bal.balance) + 1e-9 < needed) {
      return {
        ok: false,
        balance: Number(bal.balance),
        currency: bal.currency,
        reason:
          `Supplier API wallet balance is ${bal.balance} ${bal.currency}, but this order needs about ` +
          `${needed.toFixed(2)} ${bal.currency}. Top up the reseller/API account that owns this API key ` +
          `(bot wallet balance does not count).`,
      };
    }
    return { ok: true, balance: Number(bal.balance), currency: bal.currency };
  } catch (e) {
    // Balance endpoint problems must not block the actual order attempt.
    return { ok: true, reason: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * Buyer answers the supplier itself asks for with this product. Keys the
 * supplier does not declare are never sent (it would refuse the whole order).
 */
export async function supplierCustomerInputs(
  supplierId: string, externalId: string, meta: unknown,
): Promise<Record<string, string> | null> {
  const saved = savedCustomerInputs(meta);
  if (!saved) return null;
  const { data } = await db.from("supplier_products").select("raw").eq("supplier_id", supplierId).eq("external_id", externalId).maybeSingle();
  const out: Record<string, string> = {};
  for (const field of supplierInputFields(data?.raw)) {
    const value = saved[field.key];
    if (value) out[field.key] = value;
  }
  return Object.keys(out).length ? out : null;
}

export type RetryResult = { ok: boolean; reason?: string | undefined; items?: string[] | undefined };

/**
 * Supplier purchase with one automatic retry a few seconds later. Both attempts
 * use the same reference, and only clear rejections are retried, so one order
 * can never be bought twice.
 */
export async function supplierOrderWithRetry(
  sup: any,
  externalId: string,
  qty: number,
  ref: string,
  opts?: { customerEmail?: string | null; customerInputs?: Record<string, string> | null },
) {
  const { supplierOrder } = await import("@/lib/suppliers/api.server");
  const { isInsightStore } = await import("@/lib/suppliers/insight.server");
  // Insight owns its bounded, refund-verified replacement; never add a transport retry.
  if (isInsightStore(sup)) return supplierOrder(sup, externalId, qty, ref, opts as any);
  try {
    const res = await supplierOrder(sup, externalId, qty, ref, opts as any);
    // Paid and queued on the supplier side: the caller waits for delivery, never buys again.
    if (res.items.length || res.pending) return res;
    throw new Error(`Supplier accepted the order but returned no items${res.code ? ` (ref ${res.code})` : ""}`);
  } catch (e) {
    if ((e as { deliveryOutcome?: string })?.deliveryOutcome !== "rejected") throw e;
    await new Promise((r) => setTimeout(r, 5000));
    return await supplierOrder(sup, externalId, qty, ref, opts as any);
  }
}

/** Store (or clear) the last supplier failure on the order so admins see it in Orders. */
export async function recordSupplierError(orderId: string, reason: string | null) {
  const { data: o } = await db.from("orders").select("meta").eq("id", orderId).maybeSingle();
  const meta = { ...((o?.meta as any) ?? {}) };
  if (reason) {
    meta.supplier_error = reason.slice(0, 500);
    meta.supplier_error_at = new Date().toISOString();
  } else {
    delete meta.supplier_error;
    delete meta.supplier_error_at;
  }
  await db.from("orders").update({ meta }).eq("id", orderId);
}


/** Tell the buyer (bot chat, website channels or reseller webhook) about a saved supplier delivery. */
export async function announceSupplierDelivery(order: any, items: string[], content: string) {
  // Bot orders are announced by the bot flow; website orders are announced here.
  if ((order as any).source === "website") {
    const { announceOrderSale } = await import("@/lib/bot/engine.server");
    await announceOrderSale(String(order.id));
    const { sendWebsiteOrderDelivery } = await import("@/lib/website-order-delivery.server");
    await sendWebsiteOrderDelivery(String(order.id)).catch(() => false);
  } else {
    // Bot and reseller orders that waited at the supplier never got their
    // General Chat card at checkout; the queue posts it once now.
    try {
      const { enableGeneralPurchasePost } = await import("@/lib/live-update.server");
      await enableGeneralPurchasePost(String(order.id));
    } catch { /* group notice is best effort */ }
  }

  // The purchase is already paid for and stored — a Telegram hiccup must not
  // report the delivery as failed.
  if (order.telegram_id && order.source !== "website") {
    try {
      const { sendMessage } = await import("@/lib/telegram.server");
      const { deliverItemsToChat } = await import("@/lib/bot/deliver-items.server");
      await sendMessage(
        order.telegram_id,
        `✅ <b>Order #${order.order_no}</b> delivered!\n${order.quantity}× ${esc(order.product_name)}\n` +
          `Sending <b>${items.length}</b> item(s) below 👇`,
      );
      await deliverItemsToChat(order.telegram_id, order.product_name, items, {
        orderNo: order.order_no,
        orderId: order.id,
      });
    } catch (sendErr) {
      console.error("Delivery saved but Telegram send failed:", sendErr);
    }
  }

  // Reseller API order: tell the reseller in Telegram and push to their webhook
  // so their own bot/site can deliver to their customer.
  if ((order as any).reseller_id) {
    const rid = String((order as any).reseller_id);
    try {
      const { data: r } = await db.from("resellers").select("telegram_id").eq("id", rid).maybeSingle();
      if (r?.telegram_id) {
        const { sendMessage } = await import("@/lib/telegram.server");
        await sendMessage(
          r.telegram_id,
          `✅ <b>API order #${order.order_no}</b> completed\n${order.quantity}× ${esc(order.product_name)}` +
            `${order.external_ref ? `\nRef: <code>${esc(order.external_ref)}</code>` : ""}\n` +
            `Items are now available via GET /orders/${order.id}.`,
        );
      }
    } catch (e) {
      console.error("Reseller Telegram notice failed:", e);
    }
    const { pushResellerOrderEvent } = await import("@/lib/reseller/webhook.server");
    await pushResellerOrderEvent(rid, { ...order, status: "completed", delivered_content: content });
  }
}

/** Re-run the supplier API purchase for a pending order and deliver on success. */
export async function retrySupplierDelivery(orderId: string): Promise<RetryResult> {
  const { data: order } = await db.from("orders").select("*").eq("id", orderId).maybeSingle();
  if (!order) return { ok: false, reason: "Order not found" };
  // Already paid and queued at the supplier: only read it back, never buy again.
  if (order.meta?.supplier_pending) {
    const { checkPendingSupplierOrder } = await import("@/lib/suppliers/pending.server");
    return checkPendingSupplierOrder(orderId);
  }
  if (order.source === "website" && order.payment_method !== "wallet" &&
    (order.meta?.website_supplier_attempt || (!order.meta?.supplier_error && !order.meta?.insight_reference))) {
    const { fulfillWebsiteOrder } = await import("@/lib/website-fulfillment.server");
    return fulfillWebsiteOrder(orderId);
  }
  if (order.payment_method === "wallet" && order.meta?.wallet_supplier_attempt)
    return { ok: false, reason: "Wallet delivery attempt requires review before another purchase" };
  if (order.reseller_id && (order.meta?.refunded === true || ["failed", "refunded", "cancelled", "expired"].includes(order.status)))
    return { ok: false, reason: "Terminal orders cannot be retried for delivery" };
  if (order.meta?.reseller_owner_rule && order.meta?.supplier_outcome === "unknown")
    return { ok: false, reason: "Delivery outcome needs reconciliation before retry" };

  const { data: product } = await db
    .from("products")
    .select("id,name,supplier_id,supplier_external_id")
    .eq("id", String(order.product_id ?? ""))
    .maybeSingle();
  if (product && !product.supplier_id) {
    if (order.reseller_id) {
      const { fulfillChargedResellerStock } = await import("@/lib/reseller/charged-stock.server");
      const result = await fulfillChargedResellerStock(orderId);
      if (result.status !== "completed") return { ok: false, reason: "Paid stock delivery is unavailable. Check payment and stock." };
      const { data: done } = await db.from("orders").select("*").eq("id", orderId).maybeSingle();
      const { pushResellerOrderEvent } = await import("@/lib/reseller/webhook.server");
      await pushResellerOrderEvent(String(order.reseller_id), done);
      return { ok: true };
    }
    const { retryInhouseDelivery } = await import("@/lib/inhouse-retry.server");
    return retryInhouseDelivery(orderId);
  }
  if (order.status === "completed") return { ok: false, reason: "Order is already completed" };
  if (!product?.supplier_id || !product.supplier_external_id)
    return { ok: false, reason: "This product is not linked to a supplier API — deliver it manually." };
  // New supplier purchases own their attempt. Never race a pending initial
  // purchase/refund with this legacy timestamp-reference retry path.
  if (order.meta?.reseller_owner_rule)
    return { ok: false, reason: "Delivery outcome needs reconciliation before retry" };

  if (order.meta?.supplier_request_id && (order.meta?.paid !== true || order.meta?.refunded === true || order.meta?.awaiting_payment === true || order.status !== "pending"))
    return { ok: false, reason: "Only paid, non-refunded pending orders can recover supplier delivery" };

  const { data: sup } = await db.from("suppliers").select("*").eq("id", product.supplier_id).maybeSingle();
  if (!sup) return { ok: false, reason: "Supplier record not found" };
  if (!sup.is_enabled) return { ok: false, reason: `Supplier “${sup.name ?? sup.key}” is disabled in admin` };
  const { isInsightStore, insightRetryDelivery } = await import("@/lib/suppliers/insight.server");
  const insight = isInsightStore(sup);
  // Legacy Insight recovery is provider-idempotent. Never replay legacy buys
  // for another provider when the earlier delivery outcome is unknown.
  if (order.source === "website" && !insight)
    return { ok: false, reason: "Earlier delivery requires reconciliation before another purchase" };
  if (insight && (order.meta?.paid !== true || order.meta?.refunded === true || order.meta?.awaiting_payment === true || order.status !== "pending"))
    return { ok: false, reason: "Only paid, non-refunded pending orders can recover Insight delivery" };
  // Bot orders that saved a request ID before buying: replay it on suppliers
  // that return the original order, otherwise stop for review — never buy twice.
  let plan: BotSupplierRetryPlan | null = null;
  if (!insight && !order.reseller_id) {
    const { supplierReplaysRequestId, supplierSupportsOrderLookup } = await import("@/lib/suppliers/api.server");
    plan = botSupplierRetryPlan(order.meta, supplierReplaysRequestId(sup), supplierSupportsOrderLookup(sup));
    if (plan.kind === "review") {
      // Not saved as supplier_error: that field marks a definite failure that may be bought again.
      return { ok: false, reason: "The first supplier purchase may already be complete. Check the supplier panel and use Deliver now — no new purchase was made." };
    }
  }
  const reference = insight
    ? undefined
    : plan?.kind === "replay" || plan?.kind === "lookup"
    ? plan.requestId
    : `qorix-retry-${order.id}-${Date.now()}`;

  // A lookup reads the original purchase, independent of today's stock/price/id.
  let liveCost: number | undefined;
  if (plan?.kind !== "lookup") {
    try {
      const { refreshLiveStock } = await import("@/lib/suppliers/live-stock.server");
      const live = await refreshLiveStock(String(product.id), 8000);
      if (live) {
        product.supplier_external_id = live.external_id;
        liveCost = live.price;
      }
    } catch { /* fall back to the stored id */ }
  }

  // Advisory only: some supplier balance endpoints under-report (or return 0)
  // even when the API wallet is funded, so never block the purchase on it —
  // the supplier API itself is the authority and rejects unfunded orders.
  const supplierCost = plan?.kind === "lookup" ? null : await supplierUnitCost(
    String(product.id),
    String(product.supplier_id),
    String(product.supplier_external_id),
    liveCost,
  );
  const pre = supplierCost
    ? await supplierPreflight(sup, supplierCost * Number(order.quantity ?? 1))
    : { ok: true };

  try {
    const { supplierRecoverOrder } = await import("@/lib/suppliers/api.server");
    const res = plan?.kind === "lookup" ? await supplierRecoverOrder(sup, plan.requestId, Number(order.quantity ?? 1)) : insight ? await insightRetryDelivery(
      sup, String(product.supplier_external_id), Number(order.quantity ?? 1), String(order.id), order.meta?.insight_reference,
    ) : await supplierOrderWithRetry(
      sup as any,
      String(product.supplier_external_id),
      Number(order.quantity ?? 1),
      reference as string,
      { customerEmail: (order as any).customer_email ?? null, customerInputs: await supplierCustomerInputs(String(product.supplier_id), String(product.supplier_external_id), order.meta) },
    );
    if (!res.items.length && (res as { pending?: boolean }).pending && res.code) {
      const { markSupplierPending } = await import("@/lib/suppliers/pending.server");
      await markSupplierPending(String(order.id), String(sup.id), String(res.code));
      return { ok: false, reason: "The supplier accepted this order and will deliver it later. It is sent to the buyer automatically — no new purchase is needed." };
    }

    const content = res.items.join("\n---\n");
    const meta = { ...((order.meta as any) ?? {}) };
    delete meta.supplier_error;
    delete meta.supplier_error_at;
    if (res.code) meta.supplier_order_id = String(res.code).slice(0, 120);
    let saveQuery = db
      .from("orders")
      .update({ status: "completed", delivered_content: content, meta })
      .eq("id", order.id)
      .neq("status", "completed");
    if (plan?.kind === "lookup" || plan?.kind === "replay") {
      saveQuery = saveQuery.eq("status", "pending").eq("meta->>paid", "true")
        .not("meta", "cs", JSON.stringify({ refunded: true }))
        .not("meta", "cs", JSON.stringify({ awaiting_payment: true }));
    }
    const { data: saved, error: saveError } = await saveQuery.select("id");
    if (saveError) throw new Error("Delivery received but could not be saved; manual review or safe recovery required before delivery");
    // A parallel retry/recovery already completed it: never message the buyer twice.
    if (!(saved ?? []).length) {
      const { data: current } = await db.from("orders").select("status").eq("id", order.id).maybeSingle();
      return current?.status === "completed" ? { ok: true, reason: "Order was already completed" } : { ok: false, reason: "Order changed during recovery; no delivery sent" };
    }
    await announceSupplierDelivery(order, res.items, content);

    return { ok: true, items: res.items };
  } catch (e) {
    let msg = e instanceof Error ? e.message : String(e);
    // The most common supplier failure: the item's id changed on their side.
    // Say so in plain words instead of echoing the raw API sentence.
    if (/product not found|not\s*found|invalid product/i.test(msg)) {
      msg =
        `Supplier no longer has this product id (it was replaced with a new batch). ` +
        `Run "Sync catalogue" for ${sup.name ?? sup.key} and retry, or deliver manually. [${msg}]`;
    }
    const reason = pre.ok ? msg : `${msg} — ${pre.reason}`;
    try { await recordSupplierError(String(order.id), reason); } catch { /* display only */ }
    return { ok: false, reason };
  }


}

/**
 * Bot orders whose supplier purchase stopped mid-way (the worker ended before
 * the result was saved). Replay-safe suppliers are read back with the saved
 * request ID — never a new purchase; other suppliers go to the admin for review.
 * Each order is tried automatically once.
 */
export async function recoverInterruptedBotSupplierOrders(limit = 3): Promise<number> {
  const cutoff = new Date(Date.now() - BOT_SUPPLIER_RECOVERY_GRACE_MS).toISOString();
  const { data, error } = await db
    .from("orders")
    .select("id,order_no,telegram_id,product_id,product_name,quantity,status,source,reseller_id,delivered_content,meta")
    .eq("status", "pending")
    .is("delivered_content", null)
    .not("meta->>supplier_request_id", "is", null)
    .is("meta->>supplier_error", null)
    .is("meta->>supplier_auto_recovery_at", null)
    .lt("meta->>supplier_attempt_at", cutoff)
    .order("created_at", { ascending: true })
    .limit(limit);
  if (error) throw new Error("Interrupted supplier order recovery will retry.");
  let delivered = 0;
  for (const order of (data ?? []) as any[]) {
    if (!interruptedBotSupplierOrder(order, Date.now())) continue;
    const meta = { ...((order.meta as any) ?? {}), supplier_auto_recovery_at: new Date().toISOString() };
    // Claim once: only one tick may handle this order.
    const { data: claimed } = await db
      .from("orders")
      .update({ meta })
      .eq("id", order.id)
      .eq("status", "pending")
      .is("meta->>supplier_auto_recovery_at", null)
      .select("id");
    if (!(claimed ?? []).length) continue;
    const r = await retrySupplierDelivery(String(order.id)).catch((e) => ({
      ok: false,
      reason: e instanceof Error ? e.message : String(e),
    }) as RetryResult);
    if (r.ok) {
      delivered++;
      continue;
    }
    try {
      const { notifyAdmins } = await import("@/lib/bot/engine.server");
      await notifyAdmins(
        `⚠️ <b>Supplier purchase interrupted — order #${order.order_no}</b>\n` +
          `${order.quantity}× ${esc(order.product_name)}\nBuyer: <code>${order.telegram_id}</code>\n` +
          `Automatic recovery: <code>${esc(r.reason ?? "Unknown")}</code>\n` +
          `<i>Check the supplier panel before any retry, then deliver manually if needed.</i>`,
        [
          [{ text: "🔁 Retry API delivery", callback_data: `adm:ar:${order.id}` }],
          [{ text: "🚚 Deliver now", callback_data: `adm:od:${order.id}` }],
        ],
      );
    } catch {
      /* admin notice is best effort */
    }
  }
  return delivered;
}
