// PremiumBhai Buyer API (https://premiumbhai.store/api/docs) — server-only adapter.
// One fixed host, no redirects, key sent as a Bearer header (never in a URL).
// Their limits are strict (products and balance: 1 request per 90 seconds; a key
// that keeps hammering after a 429 can be revoked), so reads are cached for the
// whole window and a 429's `retry_after` is always waited out before the next call.
import type { SupplierProduct, SupplierRow } from "./api.server";

const ORIGIN = "https://premiumbhai.store";
const API_PATH = "/api/telegram-buyer";
/** Just over their 90-second window for products and balance. */
const READ_TTL_MS = 95_000;
/** While they rate-limit us, the last catalogue stays usable this long; after that reads fail instead. */
const STALE_MAX_MS = 15 * 60_000;

type Kind = "products" | "balance" | "purchase";
type State = {
  products?: { at: number; list: SupplierProduct[] };
  balance?: { at: number; value: { balance: number; currency: string } };
  blockedUntil: Partial<Record<Kind, number>>;
};
const states = new Map<string, State>();

export function isPremiumBhai(s: SupplierRow) {
  return s.key === "premiumbhai" || /^https:\/\/premiumbhai\.store(?:\/|$)/i.test(s.base_url || "");
}

/** Up to 64 URL-safe characters. Same input always gives the same key. */
export function premiumBhaiKey(reference: string) {
  return reference.replace(/[^A-Za-z0-9._:-]/g, "").slice(0, 64);
}

function apiKey(s: SupplierRow) {
  const key = s.api_key?.trim() || process.env["PREMIUMBHAI_API_KEY"]?.trim();
  if (!key) throw new Error("Add the PremiumBhai API key before testing");
  return key;
}

function stateFor(s: SupplierRow) {
  // Checked before any cached answer is used, so a wrong address never looks connected.
  const base = new URL(s.base_url);
  if (base.origin !== ORIGIN || base.username || base.password || base.search || base.hash ||
    !["/", "/api", "/api/", API_PATH, `${API_PATH}/`].includes(base.pathname)) throw new Error("Unsupported PremiumBhai address");
  const id = `${s.id}:${apiKey(s)}`;
  let state = states.get(id);
  if (!state) {
    if (states.size > 20) states.clear();
    state = { blockedUntil: {} };
    states.set(id, state);
  }
  return state;
}

function outcomeError(message: string, outcome: "rejected" | "unknown", extra: Record<string, unknown> = {}) {
  return Object.assign(new Error(message), { deliveryOutcome: outcome, ...extra });
}

/** One authenticated request; never follows redirects, never retries, never calls while rate-limited. */
async function request(s: SupplierRow, kind: Kind, body?: Record<string, unknown>, idempotencyKey?: string) {
  const state = stateFor(s);
  const wait = (state.blockedUntil[kind] ?? 0) - Date.now();
  // Nothing is sent while their limiter is counting down, so nothing can be charged.
  if (wait > 0) throw outcomeError(`PremiumBhai rate limit: try again in ${Math.ceil(wait / 1000)}s (nothing was sent)`, "rejected", { rateLimited: true });
  const response = await fetch(`${ORIGIN}${API_PATH}/${kind}`, {
    method: body ? "POST" : "GET",
    redirect: "manual",
    signal: AbortSignal.timeout(20000),
    headers: {
      Authorization: `Bearer ${apiKey(s)}`, "Content-Type": "application/json", Accept: "application/json",
      ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (response.status >= 300 && response.status < 400) throw new Error("PremiumBhai redirected the request; check the saved address");
  // Hosting failures may not be JSON: that is an unknown outcome, never a rejection.
  const data: any = await response.json().catch(() => null);
  if (response.status === 429) {
    const seconds = Number(data?.retry_after);
    const retry = Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds, 3600) : 90;
    state.blockedUntil[kind] = Date.now() + retry * 1000;
    throw outcomeError(`PremiumBhai rate limit: try again in ${Math.ceil(retry)}s`, "rejected", { rateLimited: true });
  }
  // A purchase counts only when they say so explicitly; reads fail only on an explicit refusal.
  const refused = body ? data?.success !== true : data?.success === false;
  if (!response.ok || !data || typeof data !== "object" || refused) {
    const text = typeof data?.message === "string" ? data.message.slice(0, 200)
      : Array.isArray(data?.detail) ? "The request was not accepted" : "";
    // Only an answer the API itself gave (4xx, or success:false) is a definite "not charged".
    const rejected = Boolean(data) && typeof data === "object" &&
      ((response.status >= 400 && response.status < 500 && response.status !== 408) || (response.ok && data.success === false));
    throw outcomeError(`${text || "PremiumBhai request failed"} (HTTP ${response.status})`, rejected ? "rejected" : "unknown");
  }
  return data;
}

export async function premiumBhaiBalance(s: SupplierRow) {
  const state = stateFor(s);
  if (state.balance && Date.now() - state.balance.at < READ_TTL_MS) return state.balance.value;
  let data: any;
  try { data = await request(s, "balance"); }
  catch (error) {
    if ((error as { rateLimited?: boolean }).rateLimited && state.balance && Date.now() - state.balance.at < STALE_MAX_MS) return state.balance.value;
    throw error;
  }
  const raw = data.balance ?? data.data?.balance ?? data.wallet?.balance;
  const balance = typeof raw === "number" || (typeof raw === "string" && raw.trim()) ? Number(raw) : NaN;
  if (!Number.isFinite(balance)) throw new Error("Invalid PremiumBhai balance response");
  const value = { balance, currency: String(data.walletCurrency ?? data.currency ?? data.data?.currency ?? "USD") };
  state.balance = { at: Date.now(), value };
  return value;
}

const firstNumber = (...values: unknown[]) => {
  for (const v of values) {
    if (typeof v === "number" && Number.isFinite(v)) return v;
    if (typeof v === "string" && v.trim() && Number.isFinite(Number(v))) return Number(v);
  }
  return null;
};

/** Map one catalogue row; rows we cannot identify or price safely are left out. */
export function premiumBhaiProduct(p: any, walletCurrency = "USD"): SupplierProduct | null {
  if (!p || typeof p !== "object") return null;
  // Their docs: "Use the `_id` field from the response as the `product_id`".
  const id = [p._id, p.id, p.productId, p.product_id].find((v) => (typeof v === "string" && v.trim()) || typeof v === "number");
  if (id == null) return null;
  if (p.is_active === false || p.active === false || String(p.status ?? "").toLowerCase() === "inactive") return null;
  const priced = p.price && typeof p.price === "object" ? p.price : null;
  const price = firstNumber(priced ? priced.amount : p.price, p.unit_price, p.priceUsd, p.price_usd);
  if (price == null || price < 0) return null;
  const currency = String(priced?.currency ?? p.currency ?? walletCurrency).toUpperCase();
  if (currency !== "USD" && currency !== "USDT") return null;
  const counted = firstNumber(p.stock, p.availableStock, p.available_stock, p.stock_quantity, p.stockCount, p.availability?.available, p.quantity);
  const soldOut = p.in_stock === false || p.inStock === false || p.available === false;
  const min = firstNumber(p.min_qty, p.minQuantity, p.purchaseRequirements?.minQuantity);
  const kind = String(p.productType ?? p.type ?? p.delivery ?? "").toLowerCase();
  return {
    external_id: String(id).trim(),
    name: String(p.name ?? p.title ?? id),
    description: typeof p.description === "string" && p.description ? p.description : null,
    cost_price: price,
    // No count in the row means no stock is shown: a count is never invented.
    stock: soldOut || counted == null ? 0 : Math.max(0, Math.floor(counted)),
    currency,
    min_qty: min != null && Number.isSafeInteger(min) && min > 0 ? min : 1,
    raw: { ...p, ...(/manual|activation/.test(kind) ? { delivery_mode: "manual" } : {}) },
  };
}

export async function premiumBhaiProducts(s: SupplierRow): Promise<SupplierProduct[]> {
  const state = stateFor(s);
  if (state.products && Date.now() - state.products.at < READ_TTL_MS) return state.products.list;
  let data: any;
  try { data = await request(s, "products"); }
  catch (error) {
    // While their limiter counts down, the last full catalogue is still the best answer.
    if ((error as { rateLimited?: boolean }).rateLimited && state.products && Date.now() - state.products.at < STALE_MAX_MS) return state.products.list;
    // Any other failed read throws, so the saved catalogue is kept instead of emptied.
    throw error;
  }
  const rows = Array.isArray(data) ? data : data.products ?? data.data?.products ?? data.data?.items ?? data.items ?? data.data;
  if (!Array.isArray(rows)) throw new Error("Invalid PremiumBhai catalogue response");
  const wallet = String(data.walletCurrency ?? data.currency ?? "USD");
  const list = rows.map((p) => premiumBhaiProduct(p, wallet)).filter((p): p is SupplierProduct => p !== null);
  // A full list where nothing could be read means their format changed: never treat it as "no products".
  if (rows.length && !list.length) throw new Error("PremiumBhai catalogue format was not recognised; nothing was changed");
  state.products = { at: Date.now(), list };
  return list;
}

/**
 * Buy once. Their API has no order lookup, so an uncertain answer is never
 * repeated here; a delivered purchase must name the same product and quantity.
 */
export async function premiumBhaiOrder(s: SupplierRow, externalId: string, qty: number, reference: string) {
  const key = premiumBhaiKey(reference);
  if (!externalId || !key) throw new Error("Invalid PremiumBhai order request");
  if (!Number.isSafeInteger(qty) || qty < 1) throw outcomeError("Invalid quantity", "rejected");
  const data = await request(s, "purchase", { product_id: externalId, quantity: qty, idempotency_key: key }, key);
  const codeValue = data.orderNumber ?? data.purchaseId;
  const code = typeof codeValue === "string" || typeof codeValue === "number" ? String(codeValue) : null;
  if ((data.productId != null && String(data.productId) !== externalId) || (data.quantity != null && Number(data.quantity) !== qty))
    throw outcomeError("PremiumBhai returned a different order for this reference; review required", "unknown", { supplierOrderCode: code });
  const items: unknown[] = Array.isArray(data.deliveredAccounts) ? data.deliveredAccounts.filter((x: unknown) => x != null && x !== "") : [];
  // Charged but nothing handed over (for example a team-delivered product): never buy again.
  if (!items.length) throw outcomeError(
    `PremiumBhai accepted the order${code ? ` ${code}` : ""} but returned no delivery; review required — do not buy again`, "unknown", { supplierOrderCode: code });
  return { code, items };
}
