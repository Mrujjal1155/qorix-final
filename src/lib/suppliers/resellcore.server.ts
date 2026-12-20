// ResellCore Reseller API v1.4 (https://resellcore.io/reseller/docs) — server-only adapter.
// One fixed host, no redirects. `Idempotency-Key` is required on a purchase: the
// same key with the same body returns the original order and never charges twice.
import type { SupplierProduct, SupplierRow } from "./api.server";
import { normalizeInputFields } from "@/lib/reseller/customer-inputs";

const ORIGIN = "https://resellcore.io";
const API_PATH = "/api/public/reseller/v1";
/** Both documented bases share one key, balance and orders. */
const BASE_PATHS = ["/", API_PATH, `${API_PATH}/`, "/v1", "/v1/"];
/**
 * Their limiter allows 120 requests a minute per key. Reads inside a few seconds
 * share one catalogue, which still keeps the 5-second stock watch fresh.
 */
const CATALOGUE_TTL_MS = 4_000;
const UNLIMITED_STOCK = 9999;
const catalogueCache = new Map<string, { at: number; products: SupplierProduct[] }>();
/** After a 429 we stay quiet until their Retry-After has passed. */
const blockedUntil = new Map<string, number>();

export function isResellCore(s: SupplierRow) {
  return s.key === "resellcore" || /^https:\/\/resellcore\.io(?:\/|$)/i.test(s.base_url || "");
}

/** 8–128 letters, digits, underscores or hyphens. Same input always gives the same key. */
export function resellCoreKey(reference: string) {
  const key = reference.trim().replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 128);
  return key ? key.padEnd(8, "0") : "";
}

function apiKey(s: SupplierRow) {
  const key = s.api_key?.trim() || process.env["RESELLCORE_API_KEY"]?.trim();
  if (!key) throw new Error("Add the ResellCore API key before testing");
  return key;
}

function outcomeError(message: string, outcome: "rejected" | "unknown", code?: string) {
  return Object.assign(new Error(message), { deliveryOutcome: outcome, ...(code ? { supplierCode: code } : {}) });
}

/** One authenticated request; never follows redirects and never retries. */
async function request(s: SupplierRow, path: string, post?: { body: unknown; key: string }) {
  const base = new URL(s.base_url);
  if (base.origin !== ORIGIN || base.username || base.password || base.search || base.hash ||
    !BASE_PATHS.includes(base.pathname)) throw new Error("Unsupported ResellCore address");
  const key = apiKey(s);
  const wait = (blockedUntil.get(key) ?? 0) - Date.now();
  // Nothing was sent, so this is a definite "not bought".
  if (wait > 0) throw outcomeError(`ResellCore asked us to wait ${Math.ceil(wait / 1000)}s before the next request`, "rejected", "rate_limited");
  const response = await fetch(`${ORIGIN}${API_PATH}/${path}`, {
    method: post ? "POST" : "GET",
    redirect: "manual",
    signal: AbortSignal.timeout(20000),
    headers: {
      Authorization: `Bearer ${key}`, "Content-Type": "application/json", Accept: "application/json",
      ...(post ? { "Idempotency-Key": post.key } : {}),
    },
    ...(post ? { body: JSON.stringify(post.body) } : {}),
  });
  if (response.status >= 300 && response.status < 400) throw new Error("ResellCore redirected the request; check the saved address");
  // Hosting failures may not be JSON: that is an unknown outcome, never a rejection.
  const data: any = await response.json().catch(() => null);
  if (!response.ok || !data || data.ok !== true) {
    const code = typeof data?.error?.code === "string" ? data.error.code : "";
    const text = typeof data?.error?.message === "string" ? data.error.message.slice(0, 200) : "";
    if (response.status === 429) {
      const seconds = Number(response.headers.get("retry-after") ?? data?.error?.retry_after_seconds ?? data?.retry_after_seconds ?? 0);
      // An order cooldown belongs to one product; only the shared limiter silences the key.
      if (code !== "cooldown") {
        if (blockedUntil.size > 20) blockedUntil.clear();
        blockedUntil.set(key, Date.now() + Math.min(900, Math.max(1, Number.isFinite(seconds) ? seconds : 1)) * 1000);
      }
    }
    // Only an answer the API itself gave as a 4xx is a definite "not charged": refused
    // requests create no order. A key conflict means an earlier order exists under
    // this key with other contents, so it needs review.
    const rejected = Boolean(data) && data.ok === false && response.status >= 400 && response.status < 500 &&
      response.status !== 408 && code !== "idempotency_key_conflict";
    throw outcomeError(`${text || code || "ResellCore request failed"} (HTTP ${response.status})`, rejected ? "rejected" : "unknown", code);
  }
  return data;
}

export async function resellCoreBalance(s: SupplierRow) {
  const data = await request(s, "balance");
  if (!Number.isSafeInteger(data.balance_cents)) throw new Error("Invalid ResellCore balance response");
  return { balance: data.balance_cents / 100, currency: String(data.currency ?? "USD") };
}

const positiveInt = (v: unknown) => (Number.isSafeInteger(v) && (v as number) > 0 ? (v as number) : null);

/** Map one catalogue row; rows we cannot price safely are left out, rows we cannot sell safely show no stock. */
export function resellCoreProduct(p: any): SupplierProduct | null {
  if (typeof p?.id !== "string" || !p.id) return null;
  // Money is exact integer cents; free and unpriceable products are never sold.
  if (!Number.isSafeInteger(p.unit_price_cents) || p.unit_price_cents <= 0) return null;
  const currency = String(p.currency ?? "USD").toUpperCase();
  if (currency !== "USD") return null;
  const fields = normalizeInputFields(p.customer_input_fields ?? []);
  const sellable = fields.valid && p.customer_input_configuration_valid !== false;
  const min = positiveInt(p.min_qty) ?? 1;
  const max = positiveInt(p.max_qty);
  const counted = typeof p.stock === "number" && Number.isFinite(p.stock) ? Math.max(0, Math.floor(p.stock)) : 0;
  // Unlimited products stay available with stock 0; unknown stock is never sold.
  const stock = !sellable ? 0 : p.stock_unlimited === true ? (max ?? UNLIMITED_STOCK) : p.stock_known === false ? 0 : counted;
  const { customer_input_fields: _fields, ...rest } = p;
  return {
    external_id: p.id,
    name: String(p.name ?? p.id),
    description: typeof p.description === "string" && p.description ? p.description : null,
    cost_price: p.unit_price_cents / 100,
    stock,
    currency,
    min_qty: min,
    raw: {
      ...rest,
      // Delivered-later products are still ordered through the API, but never by the stock watch.
      delivery_mode: p.delivery_type === "manual" ? "manual" : "instant",
      ...(fields.valid && fields.fields.length ? { customer_input_fields: fields.fields } : {}),
    },
  };
}

export async function resellCoreProducts(s: SupplierRow): Promise<SupplierProduct[]> {
  const cacheKey = `${s.id}:${apiKey(s)}`;
  const hit = catalogueCache.get(cacheKey);
  if (hit && Date.now() - hit.at < CATALOGUE_TTL_MS) return hit.products;
  // A failed read throws, so the last saved catalogue is kept instead of emptied.
  const data = await request(s, "products");
  if (!Array.isArray(data.products)) throw new Error("Invalid ResellCore catalogue response");
  const products = data.products.map(resellCoreProduct).filter((p: SupplierProduct | null): p is SupplierProduct => p !== null);
  if (catalogueCache.size > 20) catalogueCache.clear();
  catalogueCache.set(cacheKey, { at: Date.now(), products });
  return products;
}

/** The product as it is right now plus the buyer answers it declares. Any failure here happens before a purchase. */
async function orderPlan(s: SupplierRow, externalId: string, qty: number, inputs: Record<string, string> | null | undefined) {
  let product: SupplierProduct | null;
  try {
    const read = await request(s, `products/${encodeURIComponent(externalId)}`);
    product = resellCoreProduct(read.product ?? read);
  } catch (error) {
    throw outcomeError(`Could not read the product before ordering (nothing was bought): ${(error as Error).message}`, "rejected");
  }
  if (!product || product.external_id !== externalId || product.raw?.customer_input_configuration_valid === false)
    throw outcomeError("This product cannot be ordered right now (nothing was bought)", "rejected");
  const max = positiveInt(product.raw?.max_qty);
  if (qty < product.min_qty || (max !== null && qty > max))
    throw outcomeError(`Quantity must be between ${product.min_qty} and ${max ?? "any"} (nothing was bought)`, "rejected");
  const answers: Record<string, string> = {};
  for (const f of (product.raw?.customer_input_fields ?? []) as { key: string; label: string; required: boolean }[]) {
    const value = inputs?.[f.key]?.trim();
    if (value) answers[f.key] = value;
    else if (f.required) throw outcomeError(`Buyer detail "${f.label}" is missing (nothing was bought)`, "rejected");
  }
  return { answers: Object.keys(answers).length ? answers : null, units: positiveInt(product.raw?.units_per_item) ?? 1 };
}

type ResellCoreResult = { code: string | null; items: string[]; pending?: boolean };

/** `items[].content`, grouped so one entry is what one bought quantity unit delivers. */
function orderItems(order: any, qty: number) {
  const items: string[] = Array.isArray(order?.items)
    ? order.items.map((x: any) => x?.content).filter((x: unknown): x is string => typeof x === "string" && x.trim().length > 0)
    : [];
  const units = positiveInt(order?.units_per_item) ?? 1;
  if (units === 1 || qty < 1 || items.length !== qty * units) return items;
  return Array.from({ length: qty }, (_, i) => items.slice(i * units, (i + 1) * units).join("\n"));
}

/** Turn one of their order objects into our result; anything that does not match is never delivered. */
function orderResult(order: any, productId: string, qty: number): ResellCoreResult {
  const code = typeof order?.code === "string" && order.code ? order.code : null;
  if (!code || order.product_id !== productId || Number(order.qty) !== qty)
    throw outcomeError("ResellCore returned a different order for this reference; review required", "unknown");
  const status = String(order.status ?? "").toLowerCase();
  if (status === "completed") {
    // A completed order with a refunded remainder was only partly delivered: a person decides.
    if (Number(order.refunded_cents ?? 0) > 0 || (order.delivered_qty != null && Number(order.delivered_qty) !== qty))
      throw outcomeError("ResellCore delivered only part of this order; review required", "unknown");
    return { code, items: orderItems(order, qty) };
  }
  // Paid and waiting for their delivery: the caller waits, never buys again.
  if (status === "pending" || status === "preorder") return { code, items: [], pending: true };
  if (status === "refunded") throw outcomeError("ResellCore could not deliver this order and refunded it", "rejected");
  throw outcomeError("ResellCore returned an unknown order status; review required", "unknown");
}

/**
 * Buy once. An uncertain answer (server error, timeout) is read back by the same
 * Idempotency-Key with GET; it is never turned into a second purchase. We never
 * send `preorder`, so short stock is refused instead of becoming a pre-order.
 */
export async function resellCoreOrder(
  s: SupplierRow, externalId: string, qty: number, reference: string,
  opts: { customerInputs?: Record<string, string> | null; oneShot?: boolean } = {},
): Promise<ResellCoreResult> {
  const key = resellCoreKey(reference);
  if (!externalId || !key) throw new Error("Invalid ResellCore order request");
  if (!Number.isSafeInteger(qty) || qty < 1) throw outcomeError("Invalid quantity", "rejected");
  const plan = await orderPlan(s, externalId, qty, opts.customerInputs);
  let result: ResellCoreResult;
  try {
    const data = await request(s, "orders", {
      key, body: { product_id: externalId, qty, ...(plan.answers ? { customer_inputs: plan.answers } : {}) },
    });
    result = orderResult(data.order, externalId, qty);
  } catch (error) {
    if ((error as { deliveryOutcome?: string })?.deliveryOutcome === "rejected") throw error;
    let found: any;
    try { found = (await request(s, `orders/by-idempotency/${encodeURIComponent(key)}`)).order; }
    catch { throw error; }
    result = orderResult(found, externalId, qty);
  }
  // Delivery often follows within seconds; look twice before handing over to the waiting check.
  for (let attempt = 0; !opts.oneShot && result.pending && result.code && attempt < 2; attempt++) {
    await new Promise((r) => setTimeout(r, 3000));
    try {
      const again = (await request(s, `orders/${encodeURIComponent(result.code)}`)).order;
      if (again?.code === result.code && String(again.status).toLowerCase() === "completed") result = orderResult(again, externalId, qty);
    } catch { break; }
  }
  return result;
}

/** Read a waiting order back by its ResellCore order code (GET only, never buys). */
export async function resellCoreOrderStatus(s: SupplierRow, code: string) {
  const order = (await request(s, `orders/${encodeURIComponent(code)}`)).order;
  if (order?.code !== code) throw new Error("Supplier order reference mismatch");
  const status = String(order.status ?? "").toLowerCase();
  const refundedCents = Math.max(0, Number(order.refunded_cents ?? 0) || 0);
  return {
    // A refunded order has its full payment back on the purchasing balance.
    state: status === "completed" ? "completed" as const : status === "refunded" ? "refunded" as const : "pending" as const,
    refundedCents,
    error: null,
    items: status === "completed" ? orderItems(order, Number(order.qty) || 0) : [],
    instructions: typeof order.instructions === "string" && order.instructions ? order.instructions.slice(0, 2000) : null,
  };
}
