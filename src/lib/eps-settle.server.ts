// Server-only settlement for EPS hosted-checkout website orders.
//
// The success redirect is never trusted: every call re-verifies the payment
// with EPS, refuses underpayments, and credits a merchant transaction id only
// once (unique row in `binance_used_txs`).

import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { resolveSiteOrigin } from "@/lib/site-url";
import { paymentAttemptOpen } from "@/lib/payment-deadline";
import { withEpsLastCheck } from "@/lib/eps-check";

const db = supabaseAdmin as any;

async function noteEpsOrderCheck(order: any, reason: unknown) {
  try {
    const { data: current, error: readError } = await db.from("orders").select("id,meta")
      .eq("id", order.id).eq("status", "pending").maybeSingle();
    if (readError) {
      console.error("EPS website verification note could not be read", readError);
      return;
    }
    if (!current) return;
    const { error } = await db.from("orders")
      .update({ meta: withEpsLastCheck(current.meta, reason) })
      .eq("id", order.id).eq("status", "pending");
    if (error) console.error("EPS website verification note could not be saved", error);
  } catch (error) {
    console.error("EPS website verification note could not be saved", error);
  }
}

export async function epsSettings(): Promise<Record<string, string>> {
  const map: Record<string, string> = {};
  const { data } = await db
    .from("bot_settings")
    .select("key,value")
    .in("key", [
      "eps_enabled",
      "eps_base",
      "eps_username",
      "eps_password",
      "eps_hash_key",
      "eps_secret_key",
      "eps_merchant_id",
      "eps_store_id",
      "paykori_enabled",
      "paykori_api_key",
      "bdt_rate",
      "notify_email",
      "bot_name",
    ]);
  for (const r of data ?? []) map[r.key as string] = String(r.value ?? "").trim();
  return map;
}

export type EpsSettleResult = { ok: boolean; orderNo?: number; email?: string; reason?: string };

/** Verify with EPS, mark the order paid, then try to deliver it automatically. */
export async function settleEpsPayment(
  merchantTransactionId: string,
  epsTransactionId?: string | null,
): Promise<EpsSettleResult> {
  const mtid = String(merchantTransactionId || "").trim();
  if (!mtid) return { ok: false, reason: "Missing transaction id." };

  const { data: order } = await db.from("orders").select("*").eq("txid", `EPS-${mtid}`).maybeSingle();
  if (!order) return { ok: false, reason: "Order not found for this payment." };
  if (order.status === "completed" || (order.meta as any)?.eps_paid) {
    if (order.status === "pending" && order.delivery_type === "auto") await autoDeliver(order);
    return { ok: true, orderNo: order.order_no, email: order.customer_email };
  }
  if (!paymentAttemptOpen(order)) return { ok: false, reason: "Payment expired. Contact support if funds were sent." };

  const settings = await epsSettings();
  const { epsConfig, verifyTransaction, isPaid, usdToBdt } = await import("@/lib/eps.server");
  const cfg = epsConfig(settings);

  const v = await verifyTransaction(cfg, { merchantTransactionId: mtid, epsTransactionId: epsTransactionId ?? null });
  if (!v.ok) {
    await noteEpsOrderCheck(order, `Could not verify yet: ${v.error}`);
    return { ok: false, orderNo: order.order_no, email: order.customer_email, reason: v.error };
  }
  const info = v.info;
  if (!isPaid(info.status)) {
    await noteEpsOrderCheck(order, `Payment is not confirmed yet (EPS status: ${info.status || "pending"}).`);
    return {
      ok: false,
      orderNo: order.order_no,
      email: order.customer_email,
      reason: `Payment is not confirmed yet (status: ${info.status || "pending"}).`,
    };
  }

  const expectedBdt = Number((order.meta as any)?.bdt ?? usdToBdt(Number(order.total ?? 0), cfg.rate));
  if (expectedBdt > 0 && info.amount + 1 < expectedBdt) {
    console.error(`[eps] underpayment on order #${order.order_no}: paid ${info.amount} of ${expectedBdt}`);
    await noteEpsOrderCheck(order, `Received ৳${info.amount}, but this order needs ৳${expectedBdt.toFixed(2)}.`);
    return {
      ok: false,
      orderNo: order.order_no,
      email: order.customer_email,
      reason: `We received ৳${info.amount} but this order needs ৳${expectedBdt.toFixed(2)}.`,
    };
  }

  // Replay protection — one merchant transaction id can only settle once.
  const { error: paidError } = await db.rpc("settle_verified_website_payment", {
    _order_id: order.id, _gateway: "eps", _amount: info.amount, _reference: mtid,
    _secondary: info.epsTransactionId ?? null, _details: { entity: info.financialEntity },
  });

  if (paidError) {
    await noteEpsOrderCheck(order, "EPS confirmed the payment, but the existing settlement step could not finish. It will retry.");
    return { ok: false, reason: "Payment could not be settled. Contact support." };
  }

  await noteEpsOrderCheck(order, "EPS confirmed the payment; the existing settlement path accepted it.");
  await autoDeliver(order);
  await sendPaidEmails(order, settings, info.financialEntity);

  return { ok: true, orderNo: order.order_no, email: order.customer_email };
}

/** Supplier API purchase or in-house stock claim; manual products stay pending. */
export async function autoDeliver(order: any) {
  try {
    const { fulfillWebsiteOrder } = await import("@/lib/website-fulfillment.server");
    const result = await fulfillWebsiteOrder(String(order.id));
    if (!result.ok) console.error(`[website] delivery pending for #${order.order_no}: ${result.reason}`);
  } catch (e) {
    console.error("[eps] auto delivery failed:", e);
  }
}

/** Buyer receipt + admin notification. Email problems never fail a payment. */
export async function sendPaidEmails(order: any, settings: Record<string, string>, entity: string, gateway = "EPS") {
  try {
    const origin = resolveSiteOrigin();
    const siteName = settings["bot_name"] || "Qorix Store";
    const notifyEmail = (settings["notify_email"] || "").trim();
    const { sendResendEmail, getEmailBrand } = await import("@/lib/email/resend.server");
    const { logoUrl } = await getEmailBrand();
    const { orderReceiptEmail, adminNewOrderEmail } = await import("@/lib/email/templates");
    const method = `${gateway}${entity ? ` · ${entity}` : ""}`;
    const { orderAccessToken } = await import("@/lib/order-access.server");
    const trackUrl = `${origin}/track?order=${order.order_no}&email=${encodeURIComponent(order.customer_email ?? "")}&t=${orderAccessToken(order.order_no, order.customer_email ?? "")}`;

    await Promise.allSettled([
      order.customer_email
        ? sendResendEmail({
            to: order.customer_email,
            kind: "order_receipt",
            ...orderReceiptEmail({
              siteName,
              logoUrl,
              customerName: order.customer_name ?? "",
              orderNo: order.order_no,
              productName: order.product_name,
              quantity: Number(order.quantity ?? 1),
              total: Number(order.total ?? 0),
              paymentMethod: method,
              txid: String(order.txid ?? ""),
              trackUrl,
            }),
          })
        : Promise.resolve(),
      notifyEmail
        ? sendResendEmail({
            to: notifyEmail,
            kind: "admin_notify",
            ...adminNewOrderEmail({
              siteName,
              logoUrl,
              orderNo: order.order_no,
              productName: order.product_name,
              quantity: Number(order.quantity ?? 1),
              total: Number(order.total ?? 0),
              customerName: order.customer_name ?? "",
              customerEmail: order.customer_email ?? "",
              paymentMethod: method,
              txid: String(order.txid ?? ""),
              adminUrl: `${origin}/admin/orders`,
            }),
          })
        : Promise.resolve(),
    ]);
  } catch (e) {
    console.error("[eps] paid email side-effect failed:", e);
  }
}
