// Pure rules for one Telegram bot order's supplier purchase attempt.
// The request ID is saved on the order before the supplier is called, so an
// interrupted purchase can be read back instead of bought a second time.

export const BOT_SUPPLIER_RECOVERY_GRACE_MS = 3 * 60_000;

/** Durable supplier request ID for one bot order. */
export function botSupplierRequestId(orderId: string): string {
  return `qorix-bot-${orderId}`;
}

export type BotSupplierRetryPlan =
  | { kind: "lookup"; requestId: string }
  | { kind: "replay"; requestId: string }
  | { kind: "review" }
  | { kind: "fresh" };

/**
 * How a retry may proceed for an order.
 * - lookup: read the original purchase by reference; never submit a new purchase.
 * - replay: the supplier returns the original order for a repeated request ID.
 * - review: the earlier purchase outcome is unknown and cannot be replayed safely.
 * - fresh: no saved attempt (legacy), or a recorded failure on a non-replay supplier.
 */
export function botSupplierRetryPlan(meta: unknown, supplierReplays: boolean, supplierLookup = false): BotSupplierRetryPlan {
  const m = (meta ?? {}) as Record<string, unknown>;
  const requestId = typeof m["supplier_request_id"] === "string" ? String(m["supplier_request_id"]).trim() : "";
  if (!requestId) return { kind: "fresh" };
  if (supplierLookup) return { kind: "lookup", requestId };
  if (supplierReplays) return { kind: "replay", requestId };
  return m["supplier_error"] ? { kind: "fresh" } : { kind: "review" };
}

type OrderLike = {
  status?: string | null;
  source?: string | null;
  delivered_content?: string | null;
  reseller_id?: string | null;
  meta?: unknown;
};

/** A paid bot order whose saved supplier attempt stopped without any recorded outcome. */
export function interruptedBotSupplierOrder(
  order: OrderLike,
  nowMs: number,
  graceMs = BOT_SUPPLIER_RECOVERY_GRACE_MS,
): boolean {
  const m = (order.meta ?? {}) as Record<string, unknown>;
  if (order.status !== "pending" || order.source === "website" || order.reseller_id) return false;
  if (order.delivered_content) return false;
  if (m["paid"] !== true || m["refunded"] === true || m["awaiting_payment"] === true) return false;
  if (typeof m["supplier_request_id"] !== "string" || !m["supplier_request_id"]) return false;
  if (m["supplier_error"] || m["supplier_auto_recovery_at"]) return false;
  const startedAt = Date.parse(String(m["supplier_attempt_at"] ?? ""));
  return Number.isFinite(startedAt) && nowMs - startedAt >= graceMs;
}
