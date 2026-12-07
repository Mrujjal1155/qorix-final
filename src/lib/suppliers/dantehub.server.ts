// Dantehub Partner API (https://dantehub.shop/api-docs) — server-only adapter.
// One fixed host, no redirects. A purchase `ref` is idempotent on their side:
// repeating the identical request returns the original order and never charges twice.
import type { SupplierProduct, SupplierRow } from "./api.server";

const ORIGIN = "https://dantehub.shop";
const API_PATH = "/api/public/v1";
/** Documented per-order limit (qty 1–20). */
export const DANTE_MAX_QTY = 20;
/** Their limiter allows 60 requests a minute per key, so catalogue reads are shared briefly. */
const CATALOGUE_TTL_MS = 10_000;
const catalogueCache = new Map<string, { at: number; products: SupplierProduct[] }>();

export function isDanteHub(s: SupplierRow) {
  return s.key === "dantehub" || /^https:\/\/dantehub\.shop(?:\/|$)/i.test(s.base_url || "");
}

/** Their reference rule: 1–64 characters of [A-Za-z0-9._:-]. Same input always gives the same ref. */
export function danteRef(reference: string) {
  return reference.replace(/[^A-Za-z0-9._:-]/g, "").slice(0, 64);
}

function danteKey(s: SupplierRow) {
  const key = s.api_key?.trim() || process.env["DANTEHUB_API_KEY"]?.trim();
  if (!key) throw new Error("Add the Dantehub API key before testing");
  return key;
}

function outcomeError(message: string, outcome: "rejected" | "unknown", code?: string) {
  return Object.assign(new Error(message), { deliveryOutcome: outcome, ...(code ? { supplierCode: code } : {}) });
}

/** One authenticated request; never follows redirects and never retries. */
async function danteRequest(s: SupplierRow, path: string, body?: unknown) {
  const base = new URL(s.base_url);
  if (base.origin !== ORIGIN || base.username || base.password || base.search || base.hash ||
    !["/", API_PATH, `${API_PATH}/`].includes(base.pathname)) throw new Error("Unsupported Dantehub address");
  const response = await fetch(`${ORIGIN}${API_PATH}/${path}`, {
    method: body === undefined ? "GET" : "POST",
    redirect: "manual",
    signal: AbortSignal.timeout(15000),
    headers: { Authorization: `Bearer ${danteKey(s)}`, "Content-Type": "application/json", Accept: "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (response.status >= 300 && response.status < 400) throw new Error("Dantehub redirected the request; check the saved address");
  // Hosting failures may not be JSON: that is an unknown outcome, never a rejection.
  const data: any = await response.json().catch(() => null);
  if (!response.ok || !data || data.ok !== true) {
    const code = typeof data?.error?.code === "string" ? data.error.code : "";
    const text = typeof data?.error?.message === "string" ? data.error.message.slice(0, 200) : "";
    // Only an answer the API itself gave as a 4xx is a definite "not charged".
    const rejected = Boolean(data) && response.status >= 400 && response.status < 500 && response.status !== 408;
    throw outcomeError(`${text || code || "Dantehub request failed"} (HTTP ${response.status})`, rejected ? "rejected" : "unknown", code);
  }
  return data;
}

export async function danteBalance(s: SupplierRow) {
  const data = await danteRequest(s, "balance");
  const balance = Number(data.balance);
  if (!Number.isFinite(balance)) throw new Error("Invalid Dantehub balance response");
  return { balance, currency: String(data.currency ?? "USDT") };
}

/** Map one catalogue row; rows we cannot price safely are left out. */
export function danteProduct(p: any): SupplierProduct | null {
  const price = Number(p?.price);
  const currency = String(p?.currency ?? "").toUpperCase();
  if (typeof p?.id !== "string" || !p.id || !Number.isFinite(price) || price < 0) return null;
  // Costs are stored in dollars; a non-dollar product cannot be bought from a USDT wallet anyway.
  if (currency !== "USDT" && currency !== "USD") return null;
  const available = p.in_stock === true && p.stock_status !== "out_of_stock";
  const counted = typeof p.stock === "number" && Number.isFinite(p.stock);
  return {
    external_id: p.id,
    name: String(p.title ?? p.id),
    description: typeof p.description === "string" && p.description ? p.description : null,
    cost_price: price,
    // No published count but available: show what one order can take, never "unlimited".
    stock: !available ? 0 : counted ? Math.max(0, Math.floor(p.stock)) : DANTE_MAX_QTY,
    currency,
    min_qty: 1,
    raw: { ...p, max_qty: DANTE_MAX_QTY },
  };
}

export async function danteProducts(s: SupplierRow): Promise<SupplierProduct[]> {
  const cacheKey = `${s.id}:${danteKey(s)}`;
  const hit = catalogueCache.get(cacheKey);
  if (hit && Date.now() - hit.at < CATALOGUE_TTL_MS) return hit.products;
  // catalogue_unavailable (503) throws, so the last saved catalogue is kept instead of emptied.
  const data = await danteRequest(s, "products");
  if (!Array.isArray(data.products)) throw new Error("Invalid Dantehub catalogue response");
  const products = data.products.map(danteProduct).filter((p: SupplierProduct | null): p is SupplierProduct => p !== null);
  if (catalogueCache.size > 20) catalogueCache.clear();
  catalogueCache.set(cacheKey, { at: Date.now(), products });
  return products;
}

type DanteResult = { code: string | null; items: string[]; pending?: boolean };

/** Turn one of their order objects into our result; anything that does not match is never delivered. */
function danteResult(order: any, productId: string, qty: number, ref: string): DanteResult {
  const code = typeof order?.order_id === "string" && order.order_id ? order.order_id : null;
  if (!code || order.ref !== ref || Number(order.qty) !== qty || (order.product_id != null && order.product_id !== productId))
    throw outcomeError("Dantehub returned a different order for this reference; review required", "unknown");
  const status = String(order.status ?? "").toLowerCase();
  if (status === "delivered") {
    const text = typeof order.delivery === "string" ? order.delivery.trim() : "";
    return { code, items: text ? [text] : [] };
  }
  // Paid and waiting (also a paid preorder): the caller waits, never buys again.
  if (status === "processing") return { code, items: [], pending: true };
  if (status === "pending_payment") throw outcomeError("Dantehub did not take payment for this order (wallet not charged)", "rejected");
  if (status === "cancelled") throw outcomeError("Dantehub cancelled this order", "rejected");
  throw outcomeError("Dantehub returned an unknown order status; review required", "unknown");
}

/**
 * Buy once. An uncertain answer (503 payment_pending, timeout) is read back by the
 * same reference with GET; it is never turned into a second purchase.
 */
export async function danteOrder(s: SupplierRow, externalId: string, qty: number, reference: string, oneShot = false): Promise<DanteResult> {
  const ref = danteRef(reference);
  if (!externalId || !ref) throw new Error("Invalid Dantehub order request");
  if (!Number.isSafeInteger(qty) || qty < 1 || qty > DANTE_MAX_QTY)
    throw outcomeError(`This supplier accepts 1–${DANTE_MAX_QTY} per order`, "rejected");
  let result: DanteResult;
  try {
    const data = await danteRequest(s, "orders", { product_id: externalId, qty, ref });
    result = danteResult(data.order, externalId, qty, ref);
  } catch (error) {
    if ((error as { deliveryOutcome?: string })?.deliveryOutcome === "rejected") throw error;
    let found: any;
    try { found = (await danteRequest(s, `orders/${encodeURIComponent(ref)}`)).order; }
    catch { throw error; }
    result = danteResult(found, externalId, qty, ref);
  }
  // Delivery usually follows within moments; look twice before handing over to the waiting check.
  for (let attempt = 0; !oneShot && result.pending && result.code && attempt < 2; attempt++) {
    await new Promise((r) => setTimeout(r, attempt === 0 ? 1500 : 3000));
    try {
      const again = (await danteRequest(s, `orders/${encodeURIComponent(result.code)}`)).order;
      if (again?.order_id === result.code && String(again.status).toLowerCase() === "delivered") result = danteResult(again, externalId, qty, ref);
    } catch { break; }
  }
  return result;
}

/** Read a waiting order back by its Dantehub order code (GET only, never buys). */
export async function danteOrderStatus(s: SupplierRow, code: string) {
  const order = (await danteRequest(s, `orders/${encodeURIComponent(code)}`)).order;
  if (order?.order_id !== code) throw new Error("Supplier order reference mismatch");
  const status = String(order.status ?? "").toLowerCase();
  const text = status === "delivered" && typeof order.delivery === "string" ? order.delivery.trim() : "";
  return {
    // A paid order that is later cancelled is refunded to the purchasing wallet by Dantehub.
    state: status === "delivered" ? "completed" as const : status === "cancelled" ? "refunded" as const : "pending" as const,
    refundedCents: 0,
    error: null,
    items: text ? [text] : [],
    qty: Number(order.qty) || 0,
  };
}
