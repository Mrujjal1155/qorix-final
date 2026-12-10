import { normalizeInputFields, validateCustomerInputs } from "./customer-inputs";
import { likeExact } from "@/lib/ilike-escape";
import { TtlCache, sha256Hex, AUTH_TTL_MS, PRODUCT_TTL_MS, LAST_USED_MIN_GAP_MS } from "./read-cache.server";
// Server-only core for the public Reseller API (website + bot channels).
// Handles API-key auth, catalogue projection, balance debit and auto delivery.

import { supabaseAdmin } from "@/integrations/supabase/client.server";

const db = supabaseAdmin as any;

export type Reseller = {
  id: string;
  name: string;
  balance: number;
  discount_percent: number;
  is_active: boolean;
  allow_website: boolean;
  allow_bot: boolean;
};

export type Channel = "website" | "bot" | "all";

export function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "authorization, x-api-key, content-type",
      "access-control-allow-methods": "GET, POST, OPTIONS",
    },
  });
}

export function fail(message: string, status = 400, extra: Record<string, unknown> = {}) {
  return json({ ok: false, error: message, ...extra }, status);
}

export function preflight() {
  return json({ ok: true });
}

export function readApiKey(request: Request): string {
  const header = request.headers.get("authorization") ?? "";
  const bearer = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
  return bearer || (request.headers.get("x-api-key") ?? "").trim();
}

// Read-only caches (product GET only). Bounded so memory cannot grow unchecked.
const authCache = new TtlCache<Reseller>(AUTH_TTL_MS, 500);
const productCache = new TtlCache<ReturnType<typeof publicProduct> | null>(PRODUCT_TTL_MS, 2000);
const lastUsedMark = new TtlCache<true>(LAST_USED_MIN_GAP_MS, 500);

/**
 * Stamp last_used_at at most once per reseller per ~60s. The in-memory marker
 * skips the request inside one isolate; the conditional filter makes writes
 * from other isolates inside the same window no-ops.
 */
function touchLastUsed(id: string) {
  if (lastUsedMark.get(id)) return;
  lastUsedMark.set(id, true);
  const now = Date.now();
  const cutoff = new Date(now - LAST_USED_MIN_GAP_MS).toISOString();
  void db
    .from("resellers")
    .update({ last_used_at: new Date(now).toISOString() })
    .eq("id", id)
    .or(`last_used_at.is.null,last_used_at.lt.${cutoff}`)
    .then(() => {}, () => {});
}

function checkReseller(data: any, channel: Channel): Response | null {
  if (!data.is_active) return fail("This reseller account is disabled", 403);
  if (channel === "website" && !data.allow_website) return fail("Website API access is disabled for this account", 403);
  if (channel === "bot" && !data.allow_bot) return fail("Bot API access is disabled for this account", 403);
  return null;
}

/**
 * Resolve the API key to an active reseller, or return a Response to send back.
 * `cached: true` is only for read-only product lookups — order, balance and
 * transaction endpoints always do a live lookup (they rely on live balance).
 */
export async function authReseller(
  request: Request,
  channel: Channel = "all",
  opts: { cached?: boolean } = {},
): Promise<{ reseller: Reseller } | { error: Response }> {
  const key = readApiKey(request);
  if (!key) return { error: fail("Missing API key. Send `Authorization: Bearer <key>`.", 401) };

  const keyHash = opts.cached ? await sha256Hex(key) : "";
  if (opts.cached) {
    const hit = authCache.get(keyHash);
    if (hit) {
      const denied = checkReseller(hit, channel);
      if (denied) return { error: denied };
      touchLastUsed(hit.id);
      return { reseller: hit };
    }
  }

  const { data } = await db.from("resellers").select("*").eq("api_key", key).maybeSingle();
  if (!data) return { error: fail("Invalid API key", 401) };
  const denied = checkReseller(data, channel);
  if (denied) return { error: denied };

  if (opts.cached) {
    // Only the fields needed for authorization + pricing — never the key/secrets.
    authCache.set(keyHash, {
      id: data.id,
      name: data.name,
      balance: Number(data.balance ?? 0),
      discount_percent: Number(data.discount_percent ?? 0),
      is_active: Boolean(data.is_active),
      allow_website: Boolean(data.allow_website),
      allow_bot: Boolean(data.allow_bot),
    });
  }
  touchLastUsed(data.id);
  return { reseller: data as Reseller };
}

/** singleProduct with a 10s per-(reseller, product) cache. Not-found is not cached. */
export async function singleProductCached(reseller: Reseller, id: string) {
  const k = `${reseller.id}:${reseller.discount_percent}:${id}`;
  const hit = productCache.get(k);
  if (hit) return hit;
  const fresh = await singleProduct(reseller, id);
  if (fresh) productCache.set(k, fresh);
  return fresh;
}

/**
 * What an API user pays for one item. A custom admin "API user price" is a
 * fixed price (no reseller discount). During a supplier flash sale the same
 * supplier discount also comes off the API price, so our profit is unchanged.
 * Without a custom price the normal discount on the (already sale-adjusted)
 * retail price applies.
 */
export function apiUnitPrice(p: any, reseller: { discount_percent: number | null | undefined }) {
  const custom = Number(p?.api_price ?? 0);
  if (custom > 0) {
    const flashOn = p?.flash_ends_at && Date.parse(String(p.flash_ends_at)) > Date.now();
    const off = flashOn ? Number(p?.flash_discount ?? 0) : 0;
    return Math.max(0.01, Math.round((custom - off) * 100) / 100);
  }
  return resellerPrice(Number(p?.price ?? 0), Number(reseller.discount_percent ?? 0));
}

export function resellerPrice(price: number, discountPercent: number) {
  const p = Number(price) * (1 - Number(discountPercent || 0) / 100);
  return Math.max(0, Math.round(p * 100) / 100);
}

export type ResellerCustomPrice = { price: number; min_qty: number };

/**
 * Per-reseller custom prices set by the admin. A custom price is FINAL: the
 * reseller's discount percent and bulk discounts do not apply, and it only
 * kicks in when the order quantity reaches min_qty.
 */
export async function resellerCustomPrices(
  resellerId: string,
  productIds: string[],
): Promise<Record<string, ResellerCustomPrice>> {
  if (!productIds.length) return {};
  const { data } = await db
    .from("reseller_product_prices")
    .select("product_id,price,min_qty")
    .eq("reseller_id", resellerId)
    .in("product_id", productIds);
  const map: Record<string, ResellerCustomPrice> = {};
  for (const r of (data ?? []) as any[])
    map[String(r.product_id)] = { price: Number(r.price), min_qty: Number(r.min_qty ?? 1) };
  return map;
}

function channelFilter(channel: Channel) {
  // categories.channel is 'both' | 'website' | 'telegram'
  if (channel === "website") return (c: any) => c.channel !== "telegram";
  if (channel === "bot") return (c: any) => c.channel !== "website";
  return () => true;
}

/** Full catalogue a reseller may resell, with their price and live stock. */
export async function catalogue(reseller: Reseller, channel: Channel) {
  const [{ data: cats }, { data: prods }] = await Promise.all([
    db.from("categories").select("id,name,emoji,sort_order,channel").eq("is_active", true).order("sort_order"),
    db
      .from("products")
      .select(
        "id,name,emoji,description,important_note,quick_guide,price,old_price,delivery_type,category_id,sort_order,image_url,delivery_time,badge,featured_rank,supplier_id,supplier_stock,owner_reseller_id,is_active,api_price,flash_ends_at,flash_discount,manual_stock_limited,customer_input_fields",
      )
      .eq("is_active", true)
      .or(`owner_reseller_id.is.null,owner_reseller_id.eq.${reseller.id}`)
      .order("sort_order"),
  ]);

  const categories = (cats ?? []).filter(channelFilter(channel));
  const allowed = new Set(categories.map((c: any) => c.id));

  // Exact counts from stock_counters (a raw stock_items read is capped at 1000 rows).
  // Only count stock for the active in-house products we are about to return —
  // keeps the lookup small and cheap even with thousands of stock items.
  const stockIds = (prods ?? []).filter((p: any) => !p.supplier_id).map((p: any) => p.id);
  const { data: stock, error: stockErr } = stockIds.length
    ? await db.rpc("stock_counts", { _product_ids: stockIds })
    : { data: [] as any[], error: null as any };
  if (stockErr) throw new Error("Product stock is temporarily unavailable");
  const counts: Record<string, number> = {};
  for (const s of (stock ?? []) as any[]) counts[String(s.product_id)] = Number(s.available ?? 0);

  const catName: Record<string, string> = {};
  for (const c of categories) catName[c.id] = c.name;

  const customPrices = await resellerCustomPrices(
    reseller.id,
    (prods ?? []).map((p: any) => String(p.id)),
  );

  const { guardVisibleProducts, onlyEnabledSupplierProducts } = await import("@/lib/suppliers/visibility-guard.server");
  const visibleProducts = await onlyEnabledSupplierProducts(db, guardVisibleProducts(prods ?? [], "api"));
  const products = visibleProducts
    .filter((p: any) => !p.category_id || allowed.has(p.category_id))
    .map((p: any) => publicProduct(p, reseller, counts, catName, customPrices[p.id]))
    // Same rule as the bot/website: out-of-stock products are hidden until restocked.
    .filter((p: any) => p.in_stock);

  return {
    categories: categories.map((c: any) => ({ id: c.id, name: c.name, emoji: c.emoji, sort_order: c.sort_order })),
    products,
  };
}

export function publicProduct(
  p: any,
  reseller: Reseller,
  counts: Record<string, number>,
  catName: Record<string, string> = {},
  custom?: ResellerCustomPrice,
) {
  const stock = p.supplier_id ? Number(p.supplier_stock ?? 0) : (counts[p.id] ?? 0);
  // A reseller's own uploaded product costs them nothing at Qorix — they own the stock.
  const own = Boolean(p.owner_reseller_id) && p.owner_reseller_id === reseller.id;
  // Custom price shows as the listing price only when a single item already
  // qualifies (min_qty 1); otherwise the normal price shows and the custom
  // deal is advertised via custom_price / custom_min_qty.
  const listed = custom && custom.min_qty <= 1 ? custom.price : apiUnitPrice(p, reseller);
  return {
    own,
    id: p.id,
    name: p.name,
    emoji: p.emoji,
    description: p.description,
    important_note: p.important_note ?? null,
    quick_guide: p.quick_guide ?? null,
    image_url: p.image_url ?? null,
    delivery_time: p.delivery_time ?? null,
    badge: p.badge ?? null,
    category_id: p.category_id,
    category_name: p.category_id ? (catName[p.category_id] ?? null) : null,
    retail_price: Number(p.price),
    price: own ? 0 : listed,
    custom_price: !own && custom ? custom.price : null,
    custom_min_qty: !own && custom ? custom.min_qty : null,
    flash_sale_ends_at: p.flash_ends_at && Date.parse(String(p.flash_ends_at)) > Date.now() ? p.flash_ends_at : null,
    old_price: p.old_price != null ? Number(p.old_price) : null,
    currency: "USD",
    delivery_type: p.delivery_type,
    instant: p.delivery_type === "auto" || Boolean(p.supplier_id),
    stock,
    in_stock: stock > 0 || (p.delivery_type !== "auto" && !p.manual_stock_limited),
    customer_input_fields: normalizeInputFields(p.customer_input_fields).fields,
    customer_input_configuration_valid: normalizeInputFields(p.customer_input_fields).valid,
    stock_known: true,
    stock_unlimited: p.delivery_type !== "auto" && !p.manual_stock_limited,
    min_qty: 1,
    max_qty: 50,
    units_per_item: 1,
    featured_rank: Number(p.featured_rank ?? 0),
    sort_order: Number(p.sort_order ?? 0),
  };
}

export async function singleProduct(reseller: Reseller, id: string) {
  const { data: p } = await db
    .from("products")
    .select(
      "id,name,emoji,description,important_note,quick_guide,price,old_price,delivery_type,category_id,sort_order,image_url,delivery_time,badge,featured_rank,supplier_id,supplier_stock,owner_reseller_id,api_price,flash_ends_at,flash_discount,manual_stock_limited,customer_input_fields",
    )
    .eq("id", id)
    .eq("is_active", true)
    .or(`owner_reseller_id.is.null,owner_reseller_id.eq.${reseller.id}`)
    .maybeSingle();
  if (!p) return null;
  const { supplierProductEnabled } = await import("@/lib/suppliers/visibility-guard.server");
  if (!(await supplierProductEnabled(db, p))) return null;
  // Stock from the exact stock_counters table (no stock_items scan); supplier
  // products use supplier_stock, so no count is needed for them. Category in parallel.
  const [stockRes, catRes, customMap] = await Promise.all([
    p.supplier_id
      ? Promise.resolve({ data: [] as any[], error: null as any })
      : db.rpc("stock_counts", { _product_ids: [id] }),
    p.category_id
      ? db.from("categories").select("name").eq("id", p.category_id).maybeSingle()
      : Promise.resolve({ data: null as any }),
    resellerCustomPrices(reseller.id, [id]),
  ]);
  if (stockRes.error) throw new Error("Product stock is temporarily unavailable");
  const count = Number(((stockRes.data ?? []) as any[])[0]?.available ?? 0);
  const cat = catRes.data;
  const out = publicProduct(p, reseller, { [id]: count }, cat ? { [p.category_id]: cat.name } : {}, customMap[id]);
  return out.in_stock ? out : null;
}

export function orderPayload(o: any) {
  return {
    id: o.id,
    order_no: o.order_no,
    external_ref: o.external_ref ?? null,
    product_id: o.product_id,
    product_name: o.product_name,
    quantity: o.quantity,
    unit_price: Number(o.unit_price),
    total: Number(o.total),
    status: o.status,
    delivery_type: o.delivery_type,
    items: o.delivered_content ? String(o.delivered_content).split("\n---\n") : [],
    idempotency_key: o.external_ref ?? null,
    qty: o.quantity,
    total_cents: Math.round(Number(o.total) * 100),
    delivered_item_count: o.delivered_content ? String(o.delivered_content).split("\n---\n").length : 0,
    created_at_unix: o.created_at ? Math.floor(Date.parse(String(o.created_at)) / 1000) : null,
    ...(o.meta?.reseller_owner_rule || o.meta?.refunded === true ? { refunded: o.meta?.refunded === true } : {}),
    customer_name: o.customer_name ?? null,
    customer_email: o.customer_email ?? null,
    created_at: o.created_at,
  };
}

/** Pre-check stock/balance; refund only a persisted debit plus confirmed QORIX
 * delivery failure. Refund is terminal failed: never retry/refund twice.
 * Cancel/expiry never refunds. Unknown delivery outcomes require readback. */
export async function purchase(
  reseller: Reseller,
  input: { product_id: string; quantity: number; external_ref?: string | null; customer_name?: string | null; customer_email?: string | null; customer_inputs?: unknown; channel: Channel },
) {
  const qty = Math.max(1, Math.min(50, Math.floor(Number(input.quantity) || 1)));

  if (input.external_ref) {
    const { data: dup } = await db
      .from("orders")
      .select("*")
      .eq("reseller_id", reseller.id)
      .eq("external_ref", input.external_ref)
      .maybeSingle();
    if (dup) return { ok: true as const, duplicate: true, order: orderPayload(dup) };
  }

  const { data: p } = await db
    .from("products")
    .select("id,name,price,delivery_type,is_active,supplier_id,supplier_external_id,supplier_stock,owner_reseller_id,api_price,flash_ends_at,flash_discount,manual_stock_limited,customer_input_fields")
    .eq("id", input.product_id)
    .maybeSingle();
  if (!p || !p.is_active) return { ok: false as const, status: 404, error: "Product not found" };
  const { supplierProductEnabled } = await import("@/lib/suppliers/visibility-guard.server");
  if (!(await supplierProductEnabled(db, p))) return { ok: false as const, status: 404, error: "Product not found" };
  // Buyer inputs are validated before any stock check, reservation or debit.
  const inputConfig = normalizeInputFields(p.customer_input_fields);
  if (!inputConfig.valid) return { ok: false as const, status: 409, code: "input_configuration_invalid", error: "Product temporarily unavailable" };
  let customerInputs: Record<string, string> = {};
  if (inputConfig.fields.length) {
    const checked = validateCustomerInputs(inputConfig.fields, input.customer_inputs, input.customer_email);
    if (!checked.ok) return { ok: false as const, status: 400, code: "invalid_customer_inputs", error: checked.error };
    customerInputs = checked.values;
    const emailField = inputConfig.fields.find((f) => f.type === "email");
    if (emailField && customerInputs[emailField.key]) input = { ...input, customer_email: customerInputs[emailField.key] ?? null };
  }
  if (p.owner_reseller_id && p.owner_reseller_id !== reseller.id)
    return { ok: false as const, status: 404, error: "Product not found" };

  const ownProduct = p.owner_reseller_id === reseller.id;
  // A custom price (qty >= min_qty) is final: no discount percent, no bulk tiers.
  const customMap = ownProduct ? {} : await resellerCustomPrices(reseller.id, [String(p.id)]);
  const custom = customMap[String(p.id)];
  const customApplies = custom !== undefined && qty >= custom.min_qty;
  let unit = ownProduct ? 0 : customApplies && custom ? custom.price : apiUnitPrice(p, reseller);
  if (!ownProduct && !customApplies) {
    const { bulkTiersFor, bulkUnit } = await import("@/lib/bulk-discount.server");
    const bulk = await bulkTiersFor([String(p.id)], "api");
    unit = bulkUnit(p, unit, qty, bulk[String(p.id)]);
  }
  const total = Math.round(unit * qty * 100) / 100;
  // No reservation, debit or refund on a pre-check rejection. Unlimited manual
  // products retain their existing availability; no channel/category allowlist.
  if (p.delivery_type === "auto" || p.manual_stock_limited) {
    const { data: stock, error: stockError } = p.supplier_id
      ? { data: [{ available: p.supplier_stock }], error: null }
      : await db.rpc("stock_counts", { _product_ids: [p.id] });
    if (stockError) return { ok: false as const, status: 503, error: "Product temporarily unavailable" };
    if (Number(stock?.[0]?.available ?? 0) < qty)
      return { ok: false as const, status: 409, code: "out_of_stock", error: "Product temporarily unavailable", refunded: false };
  }
  const { data: liveBalance, error: balanceError } = await db.from("resellers").select("balance").eq("id", reseller.id).maybeSingle();
  if (balanceError) return { ok: false as const, status: 503, error: "Balance temporarily unavailable" };
  const balanceBefore = Number(liveBalance?.balance ?? reseller.balance);
  if (balanceBefore + 1e-9 < total)
    return { ok: false as const, status: 402, error: "Insufficient balance", balance: balanceBefore, required: total };
  // Limited manual stock is taken only after the order is recorded and paid
  // (step 2b below), so a dropped/duplicate/unpaid order never consumes a unit.

  // 1) Reserve the order row first. A unique index on (reseller_id, external_ref)
  //    makes duplicate/replayed API calls impossible, even when they race.
  const ref = input.external_ref ?? `api-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const { data: reserved, error: reserveError } = await db
    .from("orders")
    .insert({
      telegram_id: 0,
      source: input.channel === "bot" ? "api_bot" : "api_website",
      reseller_id: reseller.id,
      external_ref: ref,
      product_id: p.id,
      product_name: p.name,
      quantity: qty,
      unit_price: unit,
      total,
      status: "pending",
      meta: { reseller_owner_rule: true, refunded: false, ...(Object.keys(customerInputs).length ? { customer_inputs: customerInputs } : {}) },
      delivery_type: p.delivery_type,
      customer_name: input.customer_name ?? reseller.name,
      customer_email: input.customer_email ?? null,
      payment_method: "reseller_balance",
    })
    .select("*")
    .maybeSingle();

  if (reserveError || !reserved) {
    if (input.external_ref) {
      const { data: dup2 } = await db
        .from("orders")
        .select("*")
        .eq("reseller_id", reseller.id)
        .eq("external_ref", input.external_ref)
        .maybeSingle();
      if (dup2) return { ok: true as const, duplicate: true, order: orderPayload(dup2) };
    }
    return { ok: false as const, status: 500, error: "Order could not be recorded" };
  }

  // 1b) Same reseller + customer + product + qty inside 60s = a double submit
  //     from the reseller's site (different external_ref). Keep the earliest
  //     order only; this one is dropped before any money or stock moves.
  //     Without an email we can only match on product + qty (+ name when sent),
  //     so the window is kept short (5s) to avoid blocking real repeat buys.
  {
    const hasEmail = !!input.customer_email;
    const since = new Date(Date.now() - (hasEmail ? 60_000 : 5_000)).toISOString();
    let q = db
      .from("orders")
      .select("*")
      .eq("reseller_id", reseller.id)
      .eq("product_id", p.id)
      .eq("quantity", qty)
      .neq("status", "cancelled")
      .neq("id", reserved.id)
      .gte("created_at", since);
    if (hasEmail && input.customer_email) q = q.ilike("customer_email", likeExact(input.customer_email));
    else {
      q = q.is("customer_email", null);
      q = input.customer_name ? q.eq("customer_name", input.customer_name) : q.eq("customer_name", reseller.name);
    }
    const { data: twins } = await q.order("created_at", { ascending: true }).limit(1);
    const first = (twins ?? [])[0];
    if (first && (first.created_at < reserved.created_at || (first.created_at === reserved.created_at && first.id < reserved.id))) {
      await db.from("orders").update({ status: "cancelled", delivered_content: null, meta: { ...reserved.meta, refunded: false, duplicate_of: first.id } }).eq("id", reserved.id);
      return { ok: true as const, duplicate: true, order: orderPayload(first) };
    }
  }

  // 2) Debit the wallet atomically (the DB rejects a negative balance).
  // Wrapper still uses reseller_adjust_balance for the successful debit, but
  // persists transfer success on the order and ledger in that same transaction.
  const { data: debit, error: debitError } = await db.rpc("debit_reseller_order", { _order_id: reserved.id });
  if (debitError) return { ok: false as const, status: 503, error: "Order payment could not be confirmed — check your existing order." };
  if (debit?.status !== "debited" && debit?.status !== "insufficient_balance")
    return { ok: false as const, status: 503, error: "Order payment could not be confirmed — check your existing order." };
  if (debit?.status !== "debited") {
    await db.from("orders").update({ status: "cancelled", delivered_content: null, meta: { ...(reserved.meta ?? {}), refunded: false, debit_failed: true } }).eq("id", reserved.id);
    const { data: current } = await db.from("resellers").select("balance").eq("id", reseller.id).maybeSingle();
    return { ok: false as const, status: 402, error: "Insufficient balance", balance: Number(current?.balance ?? reseller.balance), required: total };
  }
  const balanceAfter = debit.balance;

  // 2b) Limited manual stock: take the unit now. If none is left (or the
  //     check fails), refund the debit and void the order — nothing is lost.
  if (p.delivery_type === "manual" && p.manual_stock_limited) {
    const { data: took, error: takeError } = await db.rpc("take_manual_stock", { _pid: p.id, _qty: qty });
    if (takeError || took === false) {
      if (takeError) return { ok: false as const, status: 503, error: "Delivery status could not be confirmed — please contact support." };
      const { refundResellerDeliveryFailure } = await import("./failure-refund.server");
      return refundResellerDeliveryFailure(reserved.id, "out_of_stock");
    }
  }

  // Warn the reseller in Telegram when this order pushed them under their limit.
  void (async () => {
    try {
      const { checkResellerLowBalance } = await import("@/lib/bot/engine.server");
      await checkResellerLowBalance(reseller.id);
    } catch {
      /* alerting must never break an order */
    }
  })();

  let delivered: string | null = null;
  let status = "pending";
  let failReason: string | null = null;
  let confirmedFailure = false;
  // Paid and queued at the supplier (delivered later): never a failure, never bought again.
  let supplierWaiting: { supplierId: string; code: string } | null = null;

  try {
    if (p.delivery_type === "auto" && p.supplier_id && p.supplier_external_id) {
      const { data: sup } = await db.from("suppliers").select("*").eq("id", p.supplier_id).maybeSingle();
      if (!sup) { failReason = "Supplier record not found"; confirmedFailure = true; }
      else if (!sup.is_enabled) { failReason = "Supplier is temporarily unavailable"; confirmedFailure = true; }
      else {
        const { supplierOrder } = await import("@/lib/suppliers/api.server");
        const { supplierPreflight, supplierUnitCost } = await import("@/lib/suppliers/fulfil.server");
        // Advisory only — supplier balance endpoints can report 0 for funded
        // wallets, so let the supplier API itself accept or reject the order.
        const supplierCost = await supplierUnitCost(
          String(p.id),
          String(p.supplier_id),
          String(p.supplier_external_id),
        );
        if (supplierCost) await supplierPreflight(sup, supplierCost * qty);
        const res = await supplierOrder(sup as any, String(p.supplier_external_id), qty, `qorix-api-${reserved.id}`, {
          customerEmail: input.customer_email ?? null,
          ...(Object.keys(customerInputs).length
            ? { customerInputs: await (await import("@/lib/suppliers/fulfil.server")).supplierCustomerInputs(
                String(p.supplier_id), String(p.supplier_external_id), { customer_inputs: customerInputs }) }
            : {}),
        });
        if (res.code) await (db as any).rpc("set_order_supplier_ref", { p_order: reserved.id, p_ref: String(res.code) }).then(() => {}, () => {});
        if (res.items.length) {
          delivered = res.items.join("\n---\n");
          status = "completed";
        } else if (res.pending && res.code) {
          supplierWaiting = { supplierId: String(sup.id), code: String(res.code) };
          failReason = "Waiting for the supplier to deliver";
        } else failReason = "Supplier returned no items";

      }
    } else if (p.delivery_type === "auto") {
      const { fulfillChargedResellerStock } = await import("./charged-stock.server");
      const result = await fulfillChargedResellerStock(reserved.id);
      if (result.status === "completed") {
        const { data: saved, error } = await db.from("orders").select("delivered_content").eq("id", reserved.id).single();
        if (error || !saved?.delivered_content) throw new Error("Delivery readback unavailable");
        delivered = saved.delivered_content;
        status = "completed";
      } else if (result.status === "out_of_stock") {
        failReason = "Out of stock";
        confirmedFailure = true;
      } else {
        throw new Error("Stock delivery awaiting recovery");
      }
    }
  } catch (e) {
    // An interrupted RPC may already have committed. Never refund/delete it
    // or claim again outside the atomic function; GET/recovery reads it back.
    if (!p.supplier_id && p.delivery_type === "auto") {
      return {
        ok: true as const, submitted: true,
        message: "Order submitted — check GET /orders/{id} for delivery.",
        order: orderPayload(reserved),
        balance: Number(balanceAfter ?? reseller.balance - total),
      };
    }
    failReason = e instanceof Error ? e.message : "Fulfilment failed";
    confirmedFailure = (e as { deliveryOutcome?: string })?.deliveryOutcome === "rejected";
  }

  // Unknown supplier outcomes are NOT confirmed delivery failures. STOP this
  // case: preserve pending/readback and prohibit another supplier purchase.
  const fromSupplierLink = Boolean(p.supplier_id && p.supplier_external_id);
  if (status !== "completed" && fromSupplierLink && p.delivery_type === "auto" && !confirmedFailure) {
    console.error("reseller supplier fulfilment parked", p.id, failReason);
    const { saveResellerDelivery } = await import("./delivery-save.server");
    const parked = await saveResellerDelivery(reserved.id, null, String(failReason ?? "Unknown delivery outcome"));
    if (!parked) return { ok: false as const, status: 503, error: "Delivery status could not be confirmed — please contact support." };
    if (supplierWaiting) {
      const { markSupplierPending } = await import("@/lib/suppliers/pending.server");
      await markSupplierPending(reserved.id, supplierWaiting.supplierId, supplierWaiting.code).catch((e) => console.error("reseller pending mark failed", reserved.id, e));
    }
    {
      const { enqueueProcessingPost } = await import("@/lib/live-update.server");
      await enqueueProcessingPost(String(reserved.id));
    }
    const waitingNote = Boolean(supplierWaiting);
    const notify = waitingNote ? Promise.resolve() : (async () => {
      const { notifyAdmins } = await import("@/lib/bot/engine.server");
      const esc = (t: string) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      await notifyAdmins(
        `⚠️ <b>API order #${(reserved as any).order_no}</b> waiting — supplier purchase failed.\n` +
          `Reseller: ${esc(reseller.name)}\n${qty}× ${esc(p.name)}\n` +
          `Reason: ${esc(String(failReason ?? "unknown"))}\n` +
          `Reconcile the existing supplier order before any retry.`,
      );
    })().catch(() => {});
    const { backgroundWaitUntil } = await import("@/lib/bg.server");
    if (!backgroundWaitUntil(notify)) await notify;
    return {
      ok: true as const,
      submitted: true,
      message: "Order submitted — delivery is being processed. Check GET /orders/{id} for the items.",
      order: orderPayload(parked),
      balance: Number(balanceAfter ?? reseller.balance - total),
    };
  }

  // 3) Confirmed delivery rejection only: atomic refund and terminal failed row.
  if (status !== "completed" && p.delivery_type === "auto") {
    const { refundResellerDeliveryFailure } = await import("./failure-refund.server");
    if (fromSupplierLink) console.error("reseller supplier fulfilment failed", p.id, failReason);
    return refundResellerDeliveryFailure(reserved.id, fromSupplierLink ? "delivery_rejected" : "out_of_stock", fromSupplierLink ? failReason : null);
  }

  const { saveResellerDelivery } = await import("./delivery-save.server");
  const order = await saveResellerDelivery(reserved.id, delivered);
  if (!order) return { ok: false as const, status: 503, error: "Delivery status could not be confirmed — please contact support." };

  if (order.status === "completed") {
    // Must be awaited (or handed to waitUntil): the worker kills unawaited
    // work as soon as the API response is sent, so the group post was lost.
    const post = (async () => {
      const { announceOrderSale } = await import("@/lib/bot/engine.server");
      await announceOrderSale(String(reserved.id));
    })().catch(() => {});
    const { backgroundWaitUntil } = await import("@/lib/bg.server");
    if (!backgroundWaitUntil(post)) await post;
  } else if (order.status === "pending") {
    // Manual product: paid and waiting for delivery.
    const { enqueueProcessingPost } = await import("@/lib/live-update.server");
    await enqueueProcessingPost(String(reserved.id));
  }


  return {
    ok: true as const,
    order: orderPayload(order),
    balance: Number(balanceAfter ?? reseller.balance - total),
  };
}

