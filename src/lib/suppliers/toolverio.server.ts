// Toolverio Reseller API (https://www.toolverio.com/docs) — server-only adapter.
// One fixed host, no redirects. `Idempotency-Key` is required on a purchase: the
// same key with the same body returns the original order and never charges twice.
import type { SupplierProduct, SupplierRow } from "./api.server";

const ORIGIN = "https://api.toolverio.com";
const API_PATH = "/v1";
/** Their limiter allows 60 requests a minute per key, so catalogue reads are shared briefly. */
const CATALOGUE_TTL_MS = 30_000;
const catalogueCache = new Map<string, { at: number; products: SupplierProduct[] }>();

export function isToolverio(s: SupplierRow) {
  return s.key === "toolverio" || /^https:\/\/api\.toolverio\.com(?:\/|$)/i.test(s.base_url || "");
}

/** Up to 64 URL-safe characters. Same input always gives the same key. */
export function toolverioKey(reference: string) {
  return reference.replace(/[^A-Za-z0-9._:-]/g, "").slice(0, 64);
}

function apiKey(s: SupplierRow) {
  const key = s.api_key?.trim() || process.env["TOOLVERIO_API_KEY"]?.trim();
  if (!key) throw new Error("Add the Toolverio API key before testing");
  return key;
}

function outcomeError(message: string, outcome: "rejected" | "unknown", code?: string) {
  return Object.assign(new Error(message), { deliveryOutcome: outcome, ...(code ? { supplierCode: code } : {}) });
}

/** One authenticated request; never follows redirects and never retries. */
async function request(s: SupplierRow, path: string, post?: { body: unknown; key: string }) {
  const base = new URL(s.base_url);
  if (base.origin !== ORIGIN || base.username || base.password || base.search || base.hash ||
    !["/", API_PATH, `${API_PATH}/`].includes(base.pathname)) throw new Error("Unsupported Toolverio address");
  const response = await fetch(`${ORIGIN}${API_PATH}/${path}`, {
    method: post ? "POST" : "GET",
    redirect: "manual",
    signal: AbortSignal.timeout(20000),
    headers: {
      Authorization: `Bearer ${apiKey(s)}`, "Content-Type": "application/json", Accept: "application/json",
      ...(post ? { "Idempotency-Key": post.key } : {}),
    },
    ...(post ? { body: JSON.stringify(post.body) } : {}),
  });
  if (response.status >= 300 && response.status < 400) throw new Error("Toolverio redirected the request; check the saved address");
  // Hosting failures may not be JSON: that is an unknown outcome, never a rejection.
  const data: any = await response.json().catch(() => null);
  if (!response.ok || !data || data.ok !== true) {
    const code = typeof data?.error?.code === "string" ? data.error.code : "";
    const text = typeof data?.error?.message === "string" ? data.error.message.slice(0, 200) : "";
    // Only an answer the API itself gave as a 4xx is a definite "not charged". A key
    // conflict means an earlier order exists under this key, so it needs review.
    const rejected = Boolean(data) && response.status >= 400 && response.status < 500 &&
      response.status !== 408 && code !== "idempotency_conflict";
    throw outcomeError(`${text || code || "Toolverio request failed"} (HTTP ${response.status})`, rejected ? "rejected" : "unknown", code);
  }
  return data;
}

export async function toolverioBalance(s: SupplierRow) {
  const data = await request(s, "balance");
  const balance = Number(data.balance);
  if (!Number.isFinite(balance)) throw new Error("Invalid Toolverio balance response");
  return { balance, currency: String(data.currency ?? "USDT") };
}

/** Our stored field key for one of their field names ("Email" → "email"). */
function fieldKey(name: string) {
  const slug = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 38);
  return /^[a-z]/.test(slug) ? slug : `f_${slug}`;
}

/** Their `required_fields` as our buyer fields; null when the list cannot be represented safely. */
function inputFields(required: unknown) {
  if (required == null) return [];
  if (!Array.isArray(required) || required.length > 10) return null;
  const fields: { key: string; label: string; type: "email" | "text"; required: true; supplier_name: string }[] = [];
  for (const name of required) {
    if (typeof name !== "string" || !name.trim() || name.length > 80) return null;
    const key = fieldKey(name);
    if (key === "f_" || fields.some((f) => f.key === key)) return null;
    fields.push({ key, label: name.trim(), type: /e-?mail/i.test(name) ? "email" : "text", required: true, supplier_name: name });
  }
  return fields;
}

/** Map one catalogue row; rows we cannot price or sell safely are left out. */
export function toolverioProduct(p: any): SupplierProduct | null {
  const price = Number(p?.unit_price);
  const currency = String(p?.currency ?? "USDT").toUpperCase();
  if (typeof p?.id !== "string" || !p.id || !Number.isFinite(price) || price < 0) return null;
  if (currency !== "USDT" && currency !== "USD") return null;
  const fields = inputFields(p.required_fields);
  if (!fields) return null;
  const min = Number.isSafeInteger(p.min_qty) && p.min_qty > 0 ? p.min_qty : 1;
  const max = Number.isSafeInteger(p.max_qty) && p.max_qty >= min ? p.max_qty : null;
  const counted = typeof p.stock === "number" && Number.isFinite(p.stock);
  return {
    external_id: p.id,
    name: String(p.name ?? p.id),
    description: typeof p.description === "string" && p.description ? p.description : null,
    cost_price: price,
    // `null` stock means unlimited: show what one order can take, never an invented count.
    stock: p.in_stock !== true ? 0 : counted ? Math.max(0, Math.floor(p.stock)) : (max ?? 999),
    currency,
    min_qty: min,
    raw: {
      ...p,
      // Team-delivered products are still ordered through the API, but never by the stock watch.
      delivery_mode: p.delivery === "manual" ? "manual" : "instant",
      ...(fields.length ? { customer_input_fields: fields } : {}),
    },
  };
}

export async function toolverioProducts(s: SupplierRow): Promise<SupplierProduct[]> {
  const cacheKey = `${s.id}:${apiKey(s)}`;
  const hit = catalogueCache.get(cacheKey);
  if (hit && Date.now() - hit.at < CATALOGUE_TTL_MS) return hit.products;
  // A failed read throws, so the last saved catalogue is kept instead of emptied.
  const data = await request(s, "products");
  if (!Array.isArray(data.products)) throw new Error("Invalid Toolverio catalogue response");
  const products = data.products.map(toolverioProduct).filter((p: SupplierProduct | null): p is SupplierProduct => p !== null);
  if (catalogueCache.size > 20) catalogueCache.clear();
  catalogueCache.set(cacheKey, { at: Date.now(), products });
  return products;
}

/** Buyer answers under the supplier's own field names. Any failure here happens before a purchase. */
async function orderFields(s: SupplierRow, externalId: string, inputs: Record<string, string> | null | undefined) {
  let product: SupplierProduct | null | undefined;
  try {
    const hit = catalogueCache.get(`${s.id}:${apiKey(s)}`);
    product = hit && Date.now() - hit.at < CATALOGUE_TTL_MS ? hit.products.find((p) => p.external_id === externalId) : undefined;
    if (!product) product = toolverioProduct((await request(s, `products/${encodeURIComponent(externalId)}`)).product);
  } catch (error) {
    throw outcomeError(`Could not read the product before ordering (nothing was bought): ${(error as Error).message}`, "rejected");
  }
  if (!product || product.external_id !== externalId) throw outcomeError("This product cannot be ordered right now (nothing was bought)", "rejected");
  const fields: Record<string, string> = {};
  for (const f of (product.raw?.customer_input_fields ?? []) as { key: string; supplier_name: string }[]) {
    const value = inputs?.[f.key]?.trim();
    if (!value) throw outcomeError(`Buyer detail "${f.supplier_name}" is missing (nothing was bought)`, "rejected");
    fields[f.supplier_name] = value;
  }
  return Object.keys(fields).length ? fields : null;
}

type ToolverioResult = { code: string | null; items: string[]; pending?: boolean };

const orderItems = (order: any) =>
  Array.isArray(order?.items) ? order.items.filter((x: unknown): x is string => typeof x === "string" && x.trim().length > 0) : [];

/** Turn one of their order objects into our result; anything that does not match is never delivered. */
function orderResult(order: any, productId: string, qty: number): ToolverioResult {
  const code = typeof order?.code === "string" && order.code ? order.code : null;
  if (!code || order.product_id !== productId || Number(order.quantity) !== qty)
    throw outcomeError("Toolverio returned a different order for this reference; review required", "unknown");
  const status = String(order.status ?? "").toLowerCase();
  if (status === "delivered") return { code, items: orderItems(order) };
  // Paid and being prepared, or waiting for their team: the caller waits, never buys again.
  if (status === "processing" || status === "pending") return { code, items: [], pending: true };
  if (status === "refunded") throw outcomeError("Toolverio could not deliver this order and refunded it", "rejected");
  throw outcomeError("Toolverio returned an unknown order status; review required", "unknown");
}

/**
 * Buy once. An uncertain answer (server error, timeout) is read back by the same
 * Idempotency-Key with GET; it is never turned into a second purchase.
 */
export async function toolverioOrder(
  s: SupplierRow, externalId: string, qty: number, reference: string,
  opts: { customerInputs?: Record<string, string> | null; oneShot?: boolean } = {},
): Promise<ToolverioResult> {
  const key = toolverioKey(reference);
  if (!externalId || !key) throw new Error("Invalid Toolverio order request");
  if (!Number.isSafeInteger(qty) || qty < 1) throw outcomeError("Invalid quantity", "rejected");
  const fields = await orderFields(s, externalId, opts.customerInputs);
  let result: ToolverioResult;
  try {
    const data = await request(s, "orders", { key, body: { product_id: externalId, quantity: qty, ...(fields ? { fields } : {}) } });
    result = orderResult(data.order, externalId, qty);
  } catch (error) {
    if ((error as { deliveryOutcome?: string })?.deliveryOutcome === "rejected") throw error;
    let found: any;
    try { found = (await request(s, `orders/by-idempotency/${encodeURIComponent(key)}`)).order; }
    catch { throw error; }
    result = orderResult(found, externalId, qty);
  }
  // Delivery usually follows within seconds; look twice before handing over to the waiting check.
  for (let attempt = 0; !opts.oneShot && result.pending && result.code && attempt < 2; attempt++) {
    await new Promise((r) => setTimeout(r, 3000));
    try {
      const again = (await request(s, `orders/${encodeURIComponent(result.code)}`)).order;
      if (again?.code === result.code && String(again.status).toLowerCase() === "delivered") result = orderResult(again, externalId, qty);
    } catch { break; }
  }
  return result;
}

/** Read a waiting order back by its Toolverio order code (GET only, never buys). */
export async function toolverioOrderStatus(s: SupplierRow, code: string) {
  const order = (await request(s, `orders/${encodeURIComponent(code)}`)).order;
  if (order?.code !== code) throw new Error("Supplier order reference mismatch");
  const status = String(order.status ?? "").toLowerCase();
  return {
    // A refunded order has its full total back in the purchasing API balance.
    state: status === "delivered" ? "completed" as const : status === "refunded" ? "refunded" as const : "pending" as const,
    refundedCents: 0,
    error: null,
    items: status === "delivered" ? orderItems(order) : [],
    instructions: typeof order.note === "string" && order.note ? order.note.slice(0, 2000) : null,
  };
}
