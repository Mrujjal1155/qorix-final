/** Buyer details a supplier asks for with an order (pure, shared by sync, checkout, bot and buy orders). */
import { normalizeInputFields, validateCustomerInputs, type CustomerInputField } from "@/lib/reseller/customer-inputs";

/** Fields the supplier's catalogue row requires; an unreadable list counts as none. */
export function supplierInputFields(raw: unknown): CustomerInputField[] {
  const list = (raw as { customer_input_fields?: unknown } | null | undefined)?.customer_input_fields;
  if (!Array.isArray(list) || !list.length) return [];
  const parsed = normalizeInputFields(list);
  return parsed.valid ? parsed.fields : [];
}

/** Saved buyer answers from an order's meta, as a flat key → text object. */
export function savedCustomerInputs(meta: unknown): Record<string, string> | null {
  const raw = (meta as { customer_inputs?: unknown } | null | undefined)?.customer_inputs;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value === "string" && value.trim()) out[key] = value;
  }
  return Object.keys(out).length ? out : null;
}

/** Check buyer answers against a product's stored fields before any money moves. */
export function checkProductInputs(
  storedFields: unknown,
  inputs: unknown,
  email?: string | null,
): { ok: true; values: Record<string, string> | null } | { ok: false; error: string } {
  const config = normalizeInputFields(storedFields);
  if (!config.valid) return { ok: false, error: "This product is temporarily unavailable." };
  if (!config.fields.length) return { ok: true, values: null };
  const checked = validateCustomerInputs(config.fields, inputs, email);
  if (!checked.ok) return { ok: false, error: checked.error };
  return { ok: true, values: checked.values };
}

export type SupplierOrderState = "completed" | "pending" | "refunded";

/** Reads a delivered-later supplier order: only a clear answer ends the wait. */
export function supplierOrderState(order: unknown): { state: SupplierOrderState; refundedCents: number; error: string | null } {
  const o = (order ?? {}) as Record<string, unknown>;
  const status = String(o["status"] ?? "").toLowerCase();
  const refundedCents = Math.max(0, Number(o["refunded_cents"] ?? 0) || 0);
  const error = typeof o["delivery_error"] === "string" && o["delivery_error"] ? String(o["delivery_error"]).slice(0, 300) : null;
  if (status === "completed") return { state: "completed", refundedCents, error };
  if (status === "refunded" || status === "cancelled" || status === "canceled") return { state: "refunded", refundedCents, error };
  return { state: "pending", refundedCents, error };
}

/** True when a just-placed supplier order is paid and waiting for the supplier to deliver. */
export function supplierOrderWaiting(order: unknown): boolean {
  const status = String((order as { status?: unknown } | null | undefined)?.status ?? "").toLowerCase();
  return status === "pending" || status === "preorder" || status === "processing";
}

/** Bounded copy of a client-sent answers object: at most 10 short text values. */
export function cleanInputsPayload(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>).slice(0, 10)) {
    if (typeof value === "string" && key.length <= 40) out[key] = value.slice(0, 254);
  }
  return out;
}
