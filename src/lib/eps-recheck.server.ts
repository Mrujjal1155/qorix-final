import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { paymentAttemptOpen } from "@/lib/payment-deadline";

export type EpsRecheckResult = { ok: boolean; reason: string; credited?: boolean };

/**
 * Admin recheck enters the existing settlement paths only for a still-open,
 * pending EPS attempt. It has no manual-credit or order-override branch.
 */
export async function recheckPendingEpsPayment(key: string): Promise<EpsRecheckResult> {
  const match = /^(d|o)-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.exec(key);
  const kind = match?.[1];
  const id = match?.[2];
  if (!kind || !id) return { ok: false, reason: "This EPS payment reference is invalid." };

  const db = supabaseAdmin as any;
  if (kind === "d") {
    const { data: row, error } = await db.from("binance_deposits")
      .select("id,kind,status,created_at,expires_at").eq("id", id).eq("kind", "eps").maybeSingle();
    if (error) return { ok: false, reason: "Could not load this payment. Refresh and try again." };
    if (!row) return { ok: false, reason: "EPS payment not found." };
    if (!paymentAttemptOpen(row)) return { ok: false, reason: "This payment is no longer pending or its payment window has closed." };

    try {
      const { settleEpsBotPayment } = await import("@/lib/bot/engine.server");
      const result = await settleEpsBotPayment(id);
      return {
        ok: result.ok,
        reason: "reason" in result && result.reason ? result.reason : result.ok ? "EPS verified this payment through the existing settlement path." : "EPS has not confirmed this payment yet.",
        credited: "credited" in result && result.credited === true,
      };
    } catch {
      return { ok: false, reason: "EPS verification was interrupted. Refresh to see the last saved verification reason." };
    }
  }

  const { data: order, error } = await db.from("orders")
    .select("id,status,txid,created_at,expires_at,meta").eq("id", id).maybeSingle();
  if (error) return { ok: false, reason: "Could not load this payment. Refresh and try again." };
  if (!order) return { ok: false, reason: "EPS payment not found." };
  if (!paymentAttemptOpen(order)) return { ok: false, reason: "This payment is no longer pending or its payment window has closed." };
  const mtid = /^EPS-(.+)$/.exec(String(order.txid ?? ""))?.[1];
  if (!mtid) return { ok: false, reason: "This order has no EPS merchant transaction ID." };

  try {
    const { settleEpsPayment } = await import("@/lib/eps-settle.server");
    const secondary = (order.meta as any)?.eps_transaction_id;
    const result = await settleEpsPayment(mtid, secondary ? String(secondary) : null);
    return {
      ok: result.ok,
      reason: result.reason ?? (result.ok ? "EPS verified this payment through the existing settlement path." : "EPS has not confirmed this payment yet."),
    };
  } catch {
    return { ok: false, reason: "EPS verification was interrupted. Refresh to see the last saved verification reason." };
  }
}
