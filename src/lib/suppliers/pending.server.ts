// Supplier orders that are paid and queued for later delivery on the supplier side.
// They are only ever read back (GET) — never bought again — until the supplier
// delivers or refunds them.

import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { RetryResult } from "@/lib/suppliers/fulfil.server";

const db = supabaseAdmin as any;
const RECHECK_MS = 60_000;

function esc(t: string) {
  return String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

async function adminNotice(text: string) {
  try {
    const { notifyAdmins } = await import("@/lib/bot/engine.server");
    await notifyAdmins(text);
  } catch { /* notice is best effort */ }
}

/** Remember that this paid order is waiting at the supplier under `code`. */
export async function markSupplierPending(orderId: string, supplierId: string, code: string) {
  const now = new Date().toISOString();
  const { error } = await db.rpc("order_meta_merge", {
    p_order: orderId,
    p_patch: {
      supplier_order_id: code.slice(0, 120),
      supplier_pending: { code: code.slice(0, 120), supplier_id: supplierId, since: now, checked_at: now },
    },
  });
  if (error) throw new Error("Supplier accepted the order but the reference could not be saved; review required (do not repurchase).");
  // Group notice only; it can never undo the saved waiting mark.
  try {
    const { enqueueProcessingPost } = await import("@/lib/live-update.server");
    await enqueueProcessingPost(orderId);
  } catch { /* notice is best effort */ }
}

/** Read one waiting order back from the supplier and deliver, refund or keep waiting. */
export async function checkPendingSupplierOrder(orderId: string): Promise<RetryResult> {
  const { data: order } = await db.from("orders").select("*").eq("id", orderId).maybeSingle();
  const mark = order?.meta?.supplier_pending as { code?: string; supplier_id?: string; since?: string } | undefined;
  if (!order || !mark?.code || !mark.supplier_id) return { ok: false, reason: "Order is not waiting for a supplier delivery" };
  if (order.status !== "pending") return { ok: false, reason: "Order is no longer pending" };
  const { data: sup } = await db.from("suppliers").select("*").eq("id", mark.supplier_id).maybeSingle();
  if (!sup) return { ok: false, reason: "Supplier record not found" };

  let result: Awaited<ReturnType<typeof import("@/lib/suppliers/api.server").supplierOrderStatus>>;
  try {
    const { supplierOrderStatus } = await import("@/lib/suppliers/api.server");
    result = await supplierOrderStatus(sup, mark.code);
  } catch (e) {
    await db.rpc("order_meta_merge", { p_order: orderId, p_patch: { supplier_pending: { ...mark, checked_at: new Date().toISOString() } } });
    return { ok: false, reason: `Supplier order could not be read yet: ${e instanceof Error ? e.message : String(e)}` };
  }

  // Only the request that still finds the order waiting may change it.
  const claim = (patch: Record<string, unknown>) => db.from("orders").update(patch)
    .eq("id", orderId).eq("status", "pending").not("meta->>supplier_pending", "is", null).select("id");
  const meta = { ...((order.meta as Record<string, unknown>) ?? {}) };
  delete meta["supplier_pending"];
  delete meta["supplier_error"];
  delete meta["supplier_error_at"];

  if (result.state === "completed" && result.items.length) {
    const content = result.items.join("\n---\n");
    if (result.refundedCents > 0) meta["supplier_partial_refund_cents"] = result.refundedCents;
    if (meta["website_supplier_state"]) meta["website_supplier_state"] = "completed";
    if (order.reseller_id) {
      // Reseller orders complete through their own balance-checked save.
      const { data: claimed } = await claim({ meta });
      if (!(claimed ?? []).length) return { ok: true, reason: "Order was already handled" };
      const { saveResellerDelivery } = await import("@/lib/reseller/delivery-save.server");
      const done = await saveResellerDelivery(orderId, content);
      if (done?.status !== "completed") {
        await db.rpc("order_meta_merge", { p_order: orderId, p_patch: { supplier_pending: mark } });
        return { ok: false, reason: "Delivery received but could not be saved; it will be retried." };
      }
    } else {
      const { data: saved, error } = await claim({ status: "completed", delivered_content: content, meta });
      if (error) return { ok: false, reason: "Delivery received but could not be saved; it will be retried." };
      if (!(saved ?? []).length) return { ok: true, reason: "Order was already handled" };
    }
    const { announceSupplierDelivery } = await import("@/lib/suppliers/fulfil.server");
    await announceSupplierDelivery(order, result.items, content).catch((e) => console.error("[supplier-pending] announce failed", orderId, e));
    if (result.refundedCents > 0) {
      await adminNotice(
        `⚠️ <b>Order #${order.order_no}</b> was delivered only in part by the supplier.\n` +
          `${order.quantity}× ${esc(order.product_name)}\nSupplier refunded: <b>$${(result.refundedCents / 100).toFixed(2)}</b> (supplier cost)\n` +
          `<i>Please refund the buyer for the undelivered part.</i>`,
      );
    }
    return { ok: true, items: result.items };
  }

  if (result.state === "refunded") {
    const reason = `Supplier could not deliver and refunded the order${result.error ? `: ${result.error}` : ""}`;
    if (order.reseller_id) {
      await db.rpc("order_meta_merge", { p_order: orderId, p_patch: { supplier_pending: null, supplier_outcome: "rejected" } });
      const { refundResellerDeliveryFailure } = await import("@/lib/reseller/failure-refund.server");
      const refund = await refundResellerDeliveryFailure(orderId, "delivery_failed", reason);
      if (!("refunded" in refund)) {
        await adminNotice(`⚠️ <b>API order #${order.order_no}</b>: supplier refunded it, but the reseller refund needs review.\n${esc(reason)}`);
        return { ok: false, reason: `${reason}. Reseller refund needs review.` };
      }
      try {
        const { data: done } = await db.from("orders").select("*").eq("id", orderId).maybeSingle();
        const { pushResellerOrderEvent } = await import("@/lib/reseller/webhook.server");
        await pushResellerOrderEvent(String(order.reseller_id), done);
      } catch { /* webhook is best effort */ }
      return { ok: false, reason: `${reason}. The reseller was refunded.` };
    }

    const telegramId = Number(order.telegram_id ?? 0);
    const amount = Number(order.total ?? 0);
    if (!(telegramId > 0) && !order.user_id) {
      // Guest website buyer: there is no wallet to refund into.
      meta["supplier_error"] = reason.slice(0, 500);
      meta["supplier_error_at"] = new Date().toISOString();
      meta["supplier_refunded"] = true;
      const { data: parked } = await claim({ meta });
      if ((parked ?? []).length) {
        await adminNotice(
          `⚠️ <b>Order #${order.order_no}</b>: the supplier refunded this order.\n${order.quantity}× ${esc(order.product_name)}\n` +
            `Buyer: ${esc(String(order.customer_email ?? "-"))}\n<i>The buyer has no wallet — please refund them manually. Do not retry the purchase.</i>`,
        );
      }
      return { ok: false, reason: `${reason}. The buyer has no wallet; refund manually.` };
    }
    // Claim once: only the request that cancels the order may credit the wallet.
    const { data: claimed } = await claim({
      status: "cancelled",
      meta: { ...meta, paid: true, refunded: true, refund_amount: amount, refunded_at: new Date().toISOString(), refund_reason: "Could not be delivered — credited to wallet" },
    });
    if (!(claimed ?? []).length) return { ok: true, reason: "Order was already handled" };
    const reference = `order-${order.order_no}-supplier-refund`;
    const note = `Order #${order.order_no} could not be delivered`;
    const { data: credit, error: creditError } = telegramId > 0
      ? await db.rpc("bot_user_credit", { _telegram_id: telegramId, _amount: amount, _type: "refund", _method: "wallet", _reference: reference, _note: note })
      : await db.rpc("profile_wallet_credit", { _user_id: order.user_id, _amount: amount, _type: "refund", _reference: reference, _note: note });
    const credited = !creditError && ((credit as any)?.ok || (credit as any)?.duplicate);
    if (!credited) {
      await adminNotice(
        `⚠️ <b>Order #${order.order_no}</b> was cancelled after a supplier refund, but the wallet refund of <b>$${amount.toFixed(2)}</b> failed.\n` +
          `<i>Please refund the buyer manually.</i>`,
      );
      return { ok: false, reason: `${reason}. Wallet refund failed; refund manually.` };
    }
    if (telegramId > 0 && (credit as any)?.ok) {
      try {
        const { sendMessage } = await import("@/lib/telegram.server");
        await sendMessage(
          telegramId,
          `❌ <b>Order #${order.order_no}</b> could not be delivered.\n${order.quantity}× ${esc(order.product_name)}\n` +
            `💰 <b>$${amount.toFixed(2)}</b> was refunded to your wallet.`,
        );
      } catch { /* the refund is saved; the notice is best effort */ }
    }
    return { ok: false, reason: `${reason}. The buyer's wallet was refunded.` };
  }

  await db.rpc("order_meta_merge", { p_order: orderId, p_patch: { supplier_pending: { ...mark, checked_at: new Date().toISOString() } } });
  return { ok: false, reason: "The supplier has not delivered this order yet. It is sent to the buyer automatically when ready." };
}

/** Bounded check of waiting orders on the existing notification tick. */
export async function settlePendingSupplierOrders(limit = 5): Promise<{ checked: number; delivered: number }> {
  const { data } = await db.from("orders").select("id,meta").eq("status", "pending")
    .not("meta->>supplier_pending", "is", null).order("created_at", { ascending: true }).limit(50);
  const due = ((data ?? []) as { id: string; meta: any }[])
    .filter((row) => Date.now() - Date.parse(String(row.meta?.supplier_pending?.checked_at ?? 0)) >= RECHECK_MS || !row.meta?.supplier_pending?.checked_at)
    .sort((a, b) => String(a.meta?.supplier_pending?.checked_at ?? "").localeCompare(String(b.meta?.supplier_pending?.checked_at ?? "")))
    .slice(0, limit);
  const started = Date.now();
  let checked = 0;
  let delivered = 0;
  for (const row of due) {
    if (Date.now() - started > 20_000) break;
    checked++;
    const result = await checkPendingSupplierOrder(row.id).catch(() => ({ ok: false }) as RetryResult);
    if (result.ok && result.items?.length) delivered++;
  }
  return { checked, delivered };
}
