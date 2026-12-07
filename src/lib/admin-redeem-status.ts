import { savedCustomerInputs } from "@/lib/suppliers/customer-inputs";

/** Admin-only display evidence; saved input or a purchase attempt alone is not acceptance. */
export function redeemCodeWasSent(order: { status?: unknown; meta?: unknown }): boolean {
  if (!order.meta || typeof order.meta !== "object" || Array.isArray(order.meta)) return false;
  const meta = order.meta as Record<string, unknown>;
  const inputs = savedCustomerInputs(meta);
  if (!inputs || !Object.keys(inputs).some((key) => {
    const normalized = key.replace(/([a-z])([A-Z])/g, "$1_$2").toLowerCase();
    return /(?:^|_)(?:redeem|invite)_code(?:$|_)/.test(normalized);
  })) return false;
  const reference = meta["supplier_order_id"];
  if (typeof reference !== "string" || !reference.trim()) return false;
  if (order.status === "completed") return true;
  const pending = meta["supplier_pending"];
  if (order.status !== "pending" || !pending || typeof pending !== "object" || Array.isArray(pending)) return false;
  const evidence = pending as Record<string, unknown>;
  return evidence["code"] === reference && typeof evidence["supplier_id"] === "string" && Boolean(evidence["supplier_id"].trim());
}