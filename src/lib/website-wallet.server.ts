import { supabaseAdmin as db } from "@/integrations/supabase/client.server";
import { savedCustomerInputs } from "@/lib/suppliers/customer-inputs";

/** Persist the charged order first; only one request can own an external purchase attempt. */
export async function deliverWebsiteWalletOrder(orderId: string) {
  const { data: order } = await db.from("orders").select("*").eq("id", orderId).maybeSingle();
  if (!order || order.payment_method !== "wallet" || !(order.meta as any)?.paid) return;
  const { data: product } = await db.from("products").select("*").eq("id", order.product_id ?? "").maybeSingle();
  if (order.status === "completed") return;
  if (!product) return;
  if (product.delivery_type === "manual") {
    const { enqueueProcessingPost } = await import("@/lib/live-update.server");
    await enqueueProcessingPost(orderId);
    return;
  }
  if (!product.supplier_id || !product.supplier_external_id) return;
  // Conditional status claim is durable. An interrupted/uncertain attempt remains for admin review.
  const { data: claimed } = await db.from("orders").update({ meta: { ...((order.meta as any) ?? {}), wallet_supplier_attempt: true } })
    .eq("id", orderId).eq("status", "pending").is("meta->>wallet_supplier_attempt", null).select("id").maybeSingle();
  if (!claimed) return;
  try {
    const { supplierOrder } = await import("@/lib/suppliers/api.server");
    const { data: supplier } = await db.from("suppliers").select("*").eq("id", product.supplier_id).eq("is_enabled", true).maybeSingle();
    if (!supplier) throw new Error("Product unavailable");
    const { supplierCustomerInputs } = await import("@/lib/suppliers/fulfil.server");
    const customerInputs = savedCustomerInputs(order.meta)
      ? await supplierCustomerInputs(String(product.supplier_id), String(product.supplier_external_id), order.meta) : null;
    const result = customerInputs
      ? await supplierOrder(supplier as any, product.supplier_external_id, order.quantity, `website-wallet-${orderId}`, { customerInputs })
      : await supplierOrder(supplier as any, product.supplier_external_id, order.quantity, `website-wallet-${orderId}`);
    if (result.code) await (db as any).rpc("set_order_supplier_ref", { p_order: orderId, p_ref: String(result.code) }).then(() => {}, () => {});
    if (!result.items.length && result.pending && result.code) {
      // Paid and queued at the supplier: the scheduled check delivers or refunds it.
      const { markSupplierPending } = await import("@/lib/suppliers/pending.server");
      await markSupplierPending(orderId, String(supplier.id), String(result.code));
      return;
    }
    if (result.items.length !== order.quantity) {
      await db.from("orders").update({ meta: { ...((order.meta as any) ?? {}), wallet_supplier_attempt: true, wallet_delivery_review: true, wallet_partial_items: result.items } }).eq("id", orderId);
      return;
    }
    const { error } = await db.from("orders").update({ status: "completed", delivered_content: result.items.join("\n---\n") }).eq("id", orderId).eq("status", "pending");
    if (error) throw error;
    const { sendWebsiteOrderDelivery } = await import("@/lib/website-order-delivery.server");
    await sendWebsiteOrderDelivery(orderId).catch(() => false);
    const { postOrderCardsNow } = await import("@/lib/live-update.server");
    await postOrderCardsNow(orderId);
  } catch (error) {
    console.error("[website-wallet] delivery needs review", orderId, error);
    // Never replay an uncertain supplier buy. The paid row and wallet debit remain visible.
  }
}