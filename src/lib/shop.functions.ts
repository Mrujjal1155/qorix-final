import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { likeExact } from "@/lib/ilike-escape";
import { createServerFn } from "@tanstack/react-start";
import { cleanInputsPayload } from "@/lib/suppliers/customer-inputs";
import { resolveSiteOrigin } from "@/lib/site-url";
import { bybitTxidSchema } from "@/lib/bybit-payment";
import { chainSchema, chainTxid } from "@/lib/blockchain-payment";
import { trackingInput, trackingQuery, trackingProjection } from "@/lib/order-tracking";

/* Public storefront server functions — no auth required.
   Reads use the publishable key (anon RLS), writes are validated then
   performed with the admin client loaded inside the handler. */

function publicClient() {
  const key = process.env["SB_PUBLISHABLE_KEY"] ?? process.env["SUPABASE_PUBLISHABLE_KEY"] ?? process.env["SUPABASE_ANON_KEY"]!;
  const url = process.env["SB_URL"] ?? process.env["SUPABASE_URL"]!;
  return { url, key };
}

async function anonSupabase() {
  const { createClient } = await import("@supabase/supabase-js");
  const { url, key } = publicClient();
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (input: any, init: any) => {
        const h = new Headers(init?.headers);
        if (key.startsWith("sb_") && h.get("Authorization") === `Bearer ${key}`) h.delete("Authorization");
        h.set("apikey", key);
        return fetch(input, { ...init, headers: h });
      },
    },
  });
}

export const listStorefront = createServerFn({ method: "GET" }).handler(async () => {
  // Keep supplier catalogues fresh, but NEVER inside this request: the sync is
  // pinged as a separate worker invocation so a storefront visit can never hit
  // Cloudflare's per-request CPU limit (Error 1102).
  const { kickSupplierSync } = await import("@/lib/suppliers/kick.server");
  kickSupplierSync();

  const sb = await anonSupabase();
  const { publicProducts } = await import("@/lib/public-products.server");
  const [cats, prods, hero] = await Promise.all([
    sb
      .from("categories")
      .select("id,name,emoji,image_url,sort_order,channel")
      .eq("is_active", true)
      .order("sort_order"),
    publicProducts()
      .select(
        "id,name,emoji,description,price,old_price,delivery_type,category_id,sort_order,featured_rank,image_url,delivery_time,badge,stock,instant,is_active,created_at",
      )
      .eq("is_active", true)
      .order("sort_order"),
    sb.from("hero_items").select("id,name,image_url,accent,sort_order").eq("is_active", true).order("sort_order"),
  ]);
  const categories = (cats.data ?? []).filter((c: any) => c.channel !== "telegram");
  const allowed = new Set(categories.map((c: any) => c.id));
  // Extra category links (a product can be assigned to several categories).
  const { data: links } = await sb.from("product_categories").select("product_id,category_id");
  const linkMap: Record<string, string[]> = {};
  for (const l of links ?? []) (linkMap[l.product_id as string] ??= []).push(l.category_id as string);
  const { guardVisibleProducts } = await import("@/lib/suppliers/visibility-guard.server");
  const base = guardVisibleProducts((prods.data ?? []).map((p) => ({
    ...p, id: String(p.id ?? ""), name: String(p.name ?? ""), is_active: p.is_active === true,
  })), "web")
    .map((p: any) => ({
      ...p,
      category_ids: Array.from(new Set([...(linkMap[p.id] ?? []), ...(p.category_id ? [p.category_id] : [])])),
    }))
    .filter((p: any) => p.category_ids.length === 0 || p.category_ids.some((id: string) => allowed.has(id)));

  const products = base
    // Same serial as the Telegram bot: admin-pinned (featured_rank 1,2,3…)
    // first in that exact order, then the normal sort_order.
    .sort((a: any, b: any) => {
      const ra = Number(a.featured_rank ?? 0) || Number.MAX_SAFE_INTEGER;
      const rb = Number(b.featured_rank ?? 0) || Number.MAX_SAFE_INTEGER;
      if (ra !== rb) return ra - rb;
      return Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0);
    });
  const { currentSlugs } = await import("@/lib/product-slugs.server");
  const slugs = await currentSlugs(products.map((p: any) => p.id)).catch(() => ({}) as Record<string, string>);
  const { productInStock } = await import("@/lib/stock-status");
  return {
    categories,
    products: products.map((p: any) => ({ ...p, slug: slugs[p.id] ?? null, in_stock: productInStock(p) })),
    heroItems: hero.data ?? [],
  };
});

/** Real, aggregate-only homepage numbers. Delivered = orders with status "completed". */
export const getPublicStats = createServerFn({ method: "GET" }).handler(async () => {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { count, error } = await supabaseAdmin
    .from("orders")
    .select("id", { count: "exact", head: true })
    .eq("status", "completed");
  // Lifetime bot members (only the number leaves the server).
  const users = await supabaseAdmin.from("bot_users").select("telegram_id", { count: "exact", head: true });
  return { delivered: error ? null : (count ?? null), users: users.error ? null : (users.count ?? null) };
});

/** Resolve /store/<param> (slug, old slug or UUID) to the product id and its current slug. */
export const resolveStoreProduct = createServerFn({ method: "GET" })
  .inputValidator((d: { param: string }) => ({ param: String(d.param ?? "").slice(0, 200) }))
  .handler(async ({ data }) => {
    const { resolveProductParam } = await import("@/lib/product-slugs.server");
    return resolveProductParam(data.param);
  });

export const getStoreProduct = createServerFn({ method: "GET" })
  .inputValidator((d: { id: string }) => d)
  .handler(async ({ data }) => {
    const { publicProducts } = await import("@/lib/public-products.server");
    const { data: row } = await publicProducts()
      .select(
        "id,name,emoji,description,important_note,quick_guide,details,price,old_price,delivery_type,category_id,image_url,delivery_time,badge,stock,instant,manual_stock_limited,updated_at",
      )
      .eq("id", data.id)
      .eq("is_active", true)
      .maybeSingle();
    if (!row) return null;
    let stock = Number(row.stock ?? 0);
    if (row.instant) {
      try {
        const { refreshLiveStock } = await import("@/lib/suppliers/live-stock.server");
        const live = await refreshLiveStock(String((row as any).id));
        if (live) stock = live.stock;
      } catch (e) {
        console.error("[storefront] live stock unavailable:", e);
      }
    }
    const { productInStock, isStockCounted } = await import("@/lib/stock-status");
    const { websiteInputFields } = await import("@/lib/website-customer-inputs.server");
    const customer_input_fields = await websiteInputFields(String(row.id ?? "")).catch(() => []);
    const shaped = { ...row, id: String(row.id ?? ""), name: String(row.name ?? ""), stock, customer_input_fields };
    return { ...shaped, in_stock: productInStock(shaped as any), stock_counted: isStockCounted(shaped as any) };
  });

/** Public bulk-discount tiers for one product, with per-piece prices computed server-side. Never throws. */
export const getProductBulkTiers = createServerFn({ method: "GET" })
  .inputValidator((d: { id: string }) => ({ id: String(d?.id ?? "").slice(0, 64) }))
  .handler(async ({ data }) => {
    try {
      const { publicProducts } = await import("@/lib/public-products.server");
      const { data: row } = await publicProducts().select("id,price,flash_ends_at").eq("id", data.id).eq("is_active", true).maybeSingle();
      if (!row) return { rows: [] as any[] };
      const { flashActive } = await import("@/lib/bulk-discount");
      // Same rule as bot/API: no bulk discount while a flash sale is running.
      if (flashActive(row)) return { rows: [] as any[] };
      const { bulkTiersFor } = await import("@/lib/bulk-discount.server");
      // Display-only: show every active rule for this product, whatever its channel.
      const [bot, api] = await Promise.all([bulkTiersFor([data.id], "bot"), bulkTiersFor([data.id], "api")]);
      const tiers = [...(bot[data.id] ?? []), ...(api[data.id] ?? [])];
      const { bulkTierRows } = await import("@/lib/bulk-discount");
      return { rows: bulkTierRows(tiers, Number((row as any).price ?? 0)) };
    } catch (e) {
      console.error("[storefront] bulk tiers unavailable:", e);
      return { rows: [] as any[] };
    }
  });

/**
 * Lightweight product fields for SSR head metadata / structured data.
 * Intentionally does NOT touch supplier live-stock (kept cheap for crawlers).
 */
export const getProductSeo = createServerFn({ method: "GET" })
  .inputValidator((d: { id: string }) => d)
  .handler(async ({ data }) => {
    const { publicProducts } = await import("@/lib/public-products.server");
    const { data: row } = await publicProducts()
      .select("id,name,description,price,image_url,delivery_type,stock,instant,manual_stock_limited")
      .eq("id", data.id)
      .eq("is_active", true)
      .maybeSingle();
    if (!row) return null;
    const anyRow = row as any;
    const { productInStock } = await import("@/lib/stock-status");
    return {
      id: String(anyRow.id),
      name: String(anyRow.name ?? ""),
      description: String(anyRow.description ?? ""),
      price: Number(anyRow.price ?? 0),
      image_url: (anyRow.image_url ?? null) as string | null,
      in_stock: productInStock(anyRow),
    };
  });



function binanceSwitches(raw: Record<string, string | null | undefined>) {
  const on = (k: string) => {
    const v = (raw[k] ?? "").trim();
    return v === "" || v === "1" || v === "true";
  };
  const active = (raw["binance_status"] ?? "active") !== "inactive";
  return { payid: active && on("binance_enable_payid"), crypto: active && on("binance_enable_crypto") };
}

export const getStorePayInfo = createServerFn({ method: "GET" }).handler(async () => {
  const map: Record<string, string> = {};
  const raw: Record<string, string> = {};
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await supabaseAdmin
      .from("bot_settings")
      .select("key,value")
      .in("key", [
        // website-style keys
        "binance_pay_id",
        "usdt_bep20_address",
        "usdt_trc20_address",
        // the keys the Telegram bot admin panel actually saves
        "binance_pay",
        "usdt_bep20",
        "usdt_trc20",
        "bot_username",
        "support_contact",
        "binance_status",
        "binance_enable_payid",
        "binance_enable_crypto",
      ]);
    for (const r of data ?? []) raw[r.key] = (r.value ?? "").trim();
  } catch (e) {
    console.error("[storefront] pay info unavailable:", e);
  }
  const sw = binanceSwitches(raw);
  // Website + bot share one payment configuration: prefer the website key,
  // fall back to the bot panel key so resellers/users see the same address.
  // A method switched off in Admin → Binance Setup is hidden (blank).
  map["binance_pay_id"] = sw.payid ? raw["binance_pay_id"] || raw["binance_pay"] || "" : "";
  map["usdt_bep20_address"] = sw.crypto ? raw["usdt_bep20_address"] || raw["usdt_bep20"] || "" : "";
  map["usdt_trc20_address"] = sw.crypto ? raw["usdt_trc20_address"] || raw["usdt_trc20"] || "" : "";
  map["enable_payid"] = sw.payid ? "1" : "0";
  map["enable_crypto"] = sw.crypto ? "1" : "0";
  map["bot_username"] = (raw["bot_username"] || "").replace(/^@/, "");
  map["support_contact"] = raw["support_contact"] || "";
  try {
    const { bybitSettings } = await import("@/lib/bybit.server");
    const { bybitEnabled } = await import("@/lib/bybit-payment");
    const settings = await bybitSettings();
    map["bybit_uid"] = bybitEnabled(settings) ? settings["bybit_uid"] ?? "" : "";
  } catch { map["bybit_uid"] = ""; }
  try {
    const { blockchainGateways } = await import("@/lib/blockchain.server");
    for (const gateway of await blockchainGateways()) map[`chain_${gateway.network}_address`] = gateway.enabled && gateway.verified ? gateway.address : "";
  } catch { /* Disabled until configuration is readable. */ }
  try {
    const { fingerprintSwitchOn } = await import("@/lib/chain-scan.server");
    map["chain_fingerprint"] = (await fingerprintSwitchOn()) ? "1" : "";
  } catch { map["chain_fingerprint"] = ""; }
  return map;
});



/** Website orders have no fixed quantity cap (like the bot); stock checks still apply. */
const MAX_WEB_QTY = 100000;
/** Accounts created by Telegram login use this placeholder email domain; never email it. */
const TELEGRAM_EMAIL_DOMAIN = "@telegram.qorixlab.com";

const parseWebsiteOrderInput = (d: {
      product_id: string;
      quantity: number;
      customer_name: string;
      customer_email: string;
      payment_method: string;
      txid: string;
      customer_inputs?: Record<string, string>;
    }) => {
      const qty = Math.max(1, Math.min(MAX_WEB_QTY, Math.floor(Number(d.quantity) || 1)));
      const email = String(d.customer_email ?? "").trim();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error("Valid email is required");
      const name = String(d.customer_name ?? "").trim().slice(0, 80);
      if (name.length < 2) throw new Error("Name is required");
      let txid = String(d.txid ?? "").trim().slice(0, 200);
      const method = ["binance", "bybit", "usdt_bep20", "usdt_trc20", "chain_trc20", "chain_bep20"].includes(d.payment_method) ? d.payment_method : "binance";
      // A blockchain order may arrive without a TXID: it is then paid by its unique amount
      // (only while the admin switch is on — checked again when the order is created).
      const byAmount = method.startsWith("chain_") && txid === "";
      if (!byAmount && txid.length < 4) throw new Error("Transaction ID / payment reference is required");
      if (method.startsWith("chain_") && !byAmount) txid = chainTxid(chainSchema.parse(method.replace("chain_", "")), txid);
      if (method === "bybit") {
        bybitTxidSchema.parse(txid);
      }
      return { product_id: String(d.product_id), quantity: qty, customer_name: name, customer_email: email, payment_method: method, txid, customer_inputs: cleanInputsPayload(d.customer_inputs) };
    };

type WebsiteOrderInput = ReturnType<typeof parseWebsiteOrderInput>;

/** Same gateway switches as product checkout; returns the chain address snapshot when relevant. */
async function assertWebsiteMethod(method: string): Promise<string> {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    let chainSnapshot = "";
      const { data: rows } = await supabaseAdmin
        .from("bot_settings")
        .select("key,value")
        .in("key", ["binance_status", "binance_enable_payid", "binance_enable_crypto"]);
      const raw: Record<string, string> = {};
      for (const r of rows ?? []) raw[r.key] = r.value ?? "";
      const sw = binanceSwitches(raw);
      let allowed = method === "binance" ? sw.payid : sw.crypto;
      if (method === "bybit") {
        const { bybitSettings } = await import("@/lib/bybit.server");
        const { bybitEnabled } = await import("@/lib/bybit-payment");
        allowed = bybitEnabled(await bybitSettings());
      }
      if (method.startsWith("chain_")) {
        const { blockchainGateways } = await import("@/lib/blockchain.server");
        const gateway = (await blockchainGateways()).find(g => `chain_${g.network}` === method);
        allowed = Boolean(gateway?.enabled && gateway.verified && gateway.address);
        chainSnapshot = gateway?.address ?? "";
      }
      if (!allowed) throw new Error("This payment method is currently unavailable");
    return chainSnapshot;
}

async function createWebsiteOrder(data: WebsiteOrderInput, owner: { telegram_id: number; user_id: string } | null) {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: product } = await supabaseAdmin
      .from("products")
      .select("id,name,price,delivery_type,is_active,supplier_id,supplier_external_id,supplier_stock,manual_stock_limited")
      .eq("id", data.product_id)
      .maybeSingle();
    if (!product || !product.is_active) throw new Error("Product is not available");
    const { supplierProductEnabled } = await import("@/lib/suppliers/visibility-guard.server");
    if (!(await supplierProductEnabled(supabaseAdmin, product))) throw new Error("Product is not available");
    const chainSnapshot = await assertWebsiteMethod(data.payment_method);
    const byAmount = data.payment_method.startsWith("chain_") && !data.txid;
    if (byAmount) {
      const { fingerprintSwitchOn } = await import("@/lib/chain-scan.server");
      if (!(await fingerprintSwitchOn())) throw new Error("Transaction ID / payment reference is required");
    }
    // Details the product needs from the buyer are checked before the order exists.
    const { websiteCustomerInputs } = await import("@/lib/website-customer-inputs.server");
    const buyerInputs = await websiteCustomerInputs(String(product.id), data.customer_inputs);

    // Never accept a supplier order against a stale catalogue snapshot. Read
    // the supplier API immediately before submission and fail closed if its
    // current stock cannot be verified.
    if (product.supplier_id && product.supplier_external_id) {
      const { data: supplier } = await supabaseAdmin
        .from("suppliers")
        .select("*")
        .eq("id", product.supplier_id)
        .eq("is_enabled", true)
        .maybeSingle();
      if (!supplier) throw new Error("Product is temporarily unavailable");
      let liveStock: number;
      try {
        const { supplierProducts } = await import("@/lib/suppliers/api.server");
        const catalogue = await supplierProducts(supplier as any);
        const live = catalogue.find((item) => String(item.external_id) === String(product.supplier_external_id));
        liveStock = Math.max(0, Number(live?.stock ?? 0));
      } catch (error) {
        console.error("[storefront] live supplier stock check failed:", error);
        throw new Error("Live stock could not be verified. Please try again shortly.");
      }
      await Promise.all([
        supabaseAdmin.from("products").update({ supplier_stock: liveStock }).eq("id", product.id),
        supabaseAdmin
          .from("supplier_products")
          .update({ stock: liveStock, last_synced_at: new Date().toISOString() })
          .eq("supplier_id", product.supplier_id)
          .eq("external_id", String(product.supplier_external_id)),
      ]);
      if (liveStock < data.quantity) throw new Error(liveStock > 0 ? `Only ${liveStock} item(s) are available` : "Product is out of stock");
    }

    // In-house stock: no fixed quantity cap any more, so never accept more than is in stock.
    if (!product.supplier_id && (product.delivery_type === "auto" || (product as any).manual_stock_limited)) {
      const { data: c } = await (supabaseAdmin as any).rpc("stock_counts", { _product_ids: [product.id] });
      const left = Number((c ?? [])[0]?.available ?? 0);
      if (left < data.quantity) throw new Error(left > 0 ? `Only ${left} item(s) are available` : "Product is out of stock");
    }

    if (!byAmount) {
      let duplicateQuery = supabaseAdmin.from("orders").select("id").eq("txid", data.txid);
      duplicateQuery = data.payment_method.startsWith("chain_") ? duplicateQuery.eq("payment_method", data.payment_method) : data.payment_method === "bybit" ? duplicateQuery.eq("payment_method", "bybit") : duplicateQuery.neq("payment_method", "bybit");
      const dup = await duplicateQuery.maybeSingle();
      if (dup.data) throw new Error("This transaction ID has already been used");
    }

    // Anti-spam: a buyer cannot pile up unverified orders while none are confirmed.
    const { count: openCount } = await supabaseAdmin
      .from("orders")
      .select("id", { count: "exact", head: true })
      .eq("source", "website")
      .eq("status", "pending")
      .ilike("customer_email", likeExact(data.customer_email));
    if ((openCount ?? 0) >= 5)
      throw new Error("You already have several orders awaiting payment confirmation. Please wait until they are reviewed.");



    // Website orders get the same bulk discount as the bot (channel bot/both); flash sales skip it.
    let unit = Number(product.price);
    try {
      const { bulkTiersFor, bulkUnit } = await import("@/lib/bulk-discount.server");
      const tiers = await bulkTiersFor([String(product.id)], "bot");
      unit = bulkUnit(product, unit, data.quantity, tiers[String(product.id)]);
    } catch (e) {
      console.error("[storefront] bulk discount lookup failed; using base price:", e);
    }
    let paymentMeta = {};
    if (data.payment_method.startsWith("chain_")) paymentMeta = { chain_address: chainSnapshot };
    if (data.payment_method === "bybit") {
      const { bybitSettings } = await import("@/lib/bybit.server");
      paymentMeta = { bybit_uid: (await bybitSettings())["bybit_uid"] };
    }
    const { data: order, error } = await supabaseAdmin
      .from("orders")
      .insert({
        telegram_id: owner?.telegram_id ?? 0,
        user_id: owner?.user_id ?? null,
        source: "website",
        product_id: product.id,
        product_name: product.name,
        quantity: data.quantity,
        unit_price: unit,
        total: unit * data.quantity,
        status: "pending",
        delivery_type: product.delivery_type,
        customer_name: data.customer_name,
        customer_email: data.customer_email,
        payment_method: data.payment_method,
        txid: byAmount ? null : data.txid,
        meta: { ...paymentMeta, ...(buyerInputs ? { customer_inputs: buyerInputs } : {}) },
      })
      .select("id,order_no,created_at")
      .maybeSingle();
    if (error) throw new Error(error.message);

    if (byAmount && order?.id) {
      // Reserve the unique payable amount for this order. Without one the order cannot be
      // paid by amount, so it is closed instead of leaving the buyer with nothing to pay.
      const { reserveFingerprint } = await import("@/lib/chain-scan.server");
      const expiresAt = new Date(Date.parse(String(order.created_at)) + 30 * 60_000).toISOString();
      const fp = await reserveFingerprint({
        network: chainSchema.parse(data.payment_method.replace("chain_", "")), address: chainSnapshot,
        telegramId: owner?.telegram_id ?? 0, orderId: String(order.id), base: unit * data.quantity, kind: "order", expiresAt,
      });
      const tagged = fp ? await supabaseAdmin.rpc("order_meta_merge", { p_order: order.id, p_patch: { chain_payable: fp.payable, chain_expires_at: expiresAt } }) : null;
      if (!fp || tagged?.error) {
        await supabaseAdmin.from("orders").update({ status: "cancelled" }).eq("id", order.id).eq("status", "pending");
        throw new Error("USDT payment could not be prepared right now. Please try again in a minute.");
      }
      const { orderAccessToken } = await import("@/lib/order-access.server");
      return { order_no: order.order_no as number, token: orderAccessToken(order.order_no as number, data.customer_email) };
    }

    // Check the typed ID against real Binance history right away; the admin
    // panel shows the result (found / not found) before anyone delivers.
    if (order?.id) {
      try {
        // A match settles the order and starts delivery; keep that running even
        // if the buyer closes the page or the connection drops.
        const { keepAlive } = await import("@/lib/bg.server");
        await keepAlive(verifyWebsitePayment(data.payment_method, String(order.id)));
      } catch (e) {
        console.error("[storefront] Binance TXID check failed:", e);
      }
    }

    // Best-effort service emails: order receipt to the buyer + a new-order
    // notification to the admin email stored in bot_settings. Email failures
    // never block order placement.
    try {
      const origin = resolveSiteOrigin();
      const orderNo = order?.order_no as number;
      const { data: cfgRows } = await supabaseAdmin
        .from("bot_settings")
        .select("key,value")
        .in("key", ["notify_email", "bot_name"]);
      const cfg: Record<string, string> = {};
      for (const r of cfgRows ?? []) cfg[r.key] = r.value ?? "";
      const siteName = cfg["bot_name"] || "Qorix Store";
      const notifyEmail = (cfg["notify_email"] || "").trim();

      const { sendResendEmail, getEmailBrand } = await import("@/lib/email/resend.server");
      const { logoUrl } = await getEmailBrand();
      const { orderReceiptEmail, adminNewOrderEmail } = await import("@/lib/email/templates");

      const total = unit * data.quantity;
      const { orderAccessToken } = await import("@/lib/order-access.server");
      const trackUrl = `${origin}/track?order=${orderNo}&email=${encodeURIComponent(data.customer_email)}&t=${orderAccessToken(orderNo, data.customer_email)}`;
      const adminUrl = `${origin}/admin/orders`;

      await Promise.allSettled([
        data.customer_email.endsWith(TELEGRAM_EMAIL_DOMAIN) ? Promise.resolve() : sendResendEmail({
          to: data.customer_email,
          kind: "order_receipt",
          ...orderReceiptEmail({
            siteName,
            logoUrl,
            customerName: data.customer_name,
            orderNo,
            productName: product.name,
            quantity: data.quantity,
            total,
            paymentMethod: data.payment_method,
            txid: data.txid,
            trackUrl,
          }),
        }),
        notifyEmail
          ? sendResendEmail({
              to: notifyEmail,
              kind: "admin_notify",
              ...adminNewOrderEmail({
                siteName,
                logoUrl,
                orderNo,
                productName: product.name,
                quantity: data.quantity,
                total,
                customerName: data.customer_name,
                customerEmail: data.customer_email,
                paymentMethod: data.payment_method,
                txid: data.txid,
                adminUrl,
              }),
            })
          : Promise.resolve(),
      ]);
    } catch (e) {
      console.error("[email] website order email side-effect failed:", e);
    }

    const { orderAccessToken } = await import("@/lib/order-access.server");
    return {
      order_no: order?.order_no as number,
      token: orderAccessToken(order?.order_no as number, data.customer_email),
    };
  }

/** Gateway check for a typed TXID/Order ID; a match settles the order and starts delivery. */
async function verifyWebsitePayment(paymentMethod: string, orderId: string): Promise<unknown> {
  if (paymentMethod.startsWith("chain_")) {
    const { verifyBlockchainWebsiteOrder } = await import("@/lib/blockchain-settle.server");
    return verifyBlockchainWebsiteOrder(orderId);
  }
  if (paymentMethod === "bybit") {
    const { verifyBybitWebsiteOrder } = await import("@/lib/bybit-settle.server");
    return verifyBybitWebsiteOrder(orderId);
  }
  const { verifyWebsiteOrderTxid } = await import("@/lib/website-binance-verify.server");
  return verifyWebsiteOrderTxid(orderId);
}

export const placeWebsiteOrder = createServerFn({ method: "POST" })
  .inputValidator(parseWebsiteOrderInput)
  .handler(async ({ data }) => createWebsiteOrder(data, null));

/** Telegram-connected website buyer: no name/email form; the order is saved under their bot account. */
export const placeConnectedWebsiteOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { product_id: string; quantity: number; payment_method: string; txid: string; customer_inputs?: Record<string, string> }) =>
    parseWebsiteOrderInput({ ...d, customer_name: "Telegram user", customer_email: "placeholder@example.com" }),
  )
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: prof } = await supabaseAdmin.from("profiles").select("telegram_id,email").eq("id", context.userId).maybeSingle();
    const tid = Number((prof as any)?.telegram_id ?? 0);
    if (!tid) throw new Error("Connect your Telegram account first.");
    const email = String((prof as any)?.email ?? (context.claims as any)?.email ?? "").trim().toLowerCase() || `tg${tid}${TELEGRAM_EMAIL_DOMAIN}`;
    const { data: bu } = await supabaseAdmin.from("bot_users").select("username,first_name,is_banned").eq("telegram_id", tid).maybeSingle();
    if ((bu as any)?.is_banned) throw new Error("This account cannot place orders.");
    const name = String((bu as any)?.first_name || ((bu as any)?.username ? `@${(bu as any).username}` : `Telegram ${tid}`)).slice(0, 80);
    const r = await createWebsiteOrder({ ...data, customer_name: name.length >= 2 ? name : `Telegram ${tid}`, customer_email: email }, { telegram_id: tid, user_id: context.userId });
    return { ...r, email };
  });

export const trackWebsiteOrder = createServerFn({ method: "POST" })
  .inputValidator((d: { order_no: number | string; email: string; token?: string }) => ({
    order_no: Number(d.order_no),
    email: String(d.email ?? "").trim().toLowerCase().slice(0, 160),
    token: String(d.token ?? "").slice(0, 64),
  }))
  .handler(async ({ data }) => {
    if (!data.order_no || !data.email) throw new Error("Order number and email are required");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: row } = await supabaseAdmin
      .from("orders")
      .select("order_no,product_name,quantity,total,status,delivery_type,delivered_content,created_at,customer_email")
      .eq("order_no", data.order_no)
      .eq("source", "website")
      .maybeSingle();
    if (!row || String(row.customer_email ?? "").toLowerCase() !== data.email) throw new Error("Order not found");
    const { verifyOrderAccessToken, callerEmail } = await import("@/lib/order-access.server");
    const owner = verifyOrderAccessToken(data.order_no, data.email, data.token) || (await callerEmail()) === data.email;
    const { customer_email, delivered_content, ...safe } = row as any;
    return { ...safe, delivered_content: owner ? delivered_content : null, locked: !owner && Boolean(delivered_content) };
  });

export const searchTrackingOrders = createServerFn({ method: "POST" })
  .inputValidator((input: { query: string; token?: string }) => trackingInput.parse(input))
  .handler(async ({ data }) => {
    const { setResponseHeader } = await import("@tanstack/react-start/server");
    setResponseHeader("Cache-Control", "no-store");
    const search = trackingQuery(data.query);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: rows, error } = await supabaseAdmin.rpc("find_tracking_orders", { _kind: search.kind, _value: search.value });
    if (error) throw new Error("Could not check order status. Please try again.");
    const { verifyOrderAccessToken, callerEmail } = await import("@/lib/order-access.server");
    const signedInEmail = await callerEmail();
    return (rows ?? []).map(row => {
      const email = String(row.customer_email ?? "").trim().toLowerCase();
      const owner = Boolean(email) && (signedInEmail === email || verifyOrderAccessToken(row.order_no, email, data.token));
      return trackingProjection(row, owner);
    });
  });

/* ------------------------------------------------- editable site content */

export const getSiteContent = createServerFn({ method: "GET" }).handler(async () => {
  const map: Record<string, string> = {};
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    for (let offset = 0; ; offset += 500) {
      const { data, error } = await supabaseAdmin.from("bot_settings").select("key,value").like("key", "site_%")
        .order("key").range(offset, offset + 499);
      if (error) throw error;
      for (const r of data ?? []) map[r.key as string] = (r.value as string) ?? "";
      if ((data?.length ?? 0) < 500) break;
    }
  } catch (e) {
    console.error("[storefront] site content via admin unavailable:", e);
  }
  // Fallback: public (anon) read of site_* rows, so logo/menu/footer never disappear
  // when the service-role key is missing on the host.
  if (Object.keys(map).length === 0) {
    try {
      const { supabase } = await import("@/integrations/supabase/client");
      const { data } = await supabase.from("bot_settings").select("key,value").like("key", "site_%");
      for (const r of data ?? []) map[(r as any).key as string] = ((r as any).value as string) ?? "";
    } catch (e) {
      console.error("[storefront] site content public read failed:", e);
    }
  }
  return map;
});



/* ------------------------------------------------- order confirmation page */

export const getOrderConfirmation = createServerFn({ method: "POST" })
  .inputValidator((d: { order_no: number | string; email: string; token?: string }) => ({
    order_no: Number(d.order_no),
    email: String(d.email ?? "").trim().toLowerCase().slice(0, 160),
    token: String(d.token ?? "").slice(0, 64),
  }))
  .handler(async ({ data }) => {
    if (!data.order_no || !data.email) throw new Error("Order number and email are required");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: row } = await supabaseAdmin
      .from("orders")
      .select(
        "order_no,product_name,quantity,unit_price,total,discount,status,delivery_type,delivered_content,payment_method,txid,created_at,customer_name,customer_email,meta",
      )
      .eq("order_no", data.order_no)
      .eq("source", "website")
      .maybeSingle();
    if (!row || String((row as any).customer_email ?? "").toLowerCase() !== data.email) throw new Error("Order not found");
    const { verifyOrderAccessToken, callerEmail } = await import("@/lib/order-access.server");
    const signedInAs = await callerEmail();
    const owner = verifyOrderAccessToken(data.order_no, data.email, data.token) || signedInAs === data.email;
    if (!owner) throw new Error("Order not found");

    // Wallet snapshot for the buyer account (if one exists for this email).
    let wallet: { balance: number; earnings: number; recent: any[] } | null = null;
    const { data: profile } = await supabaseAdmin
      .from("profiles")
      .select("id,wallet_balance,referral_earnings")
      .ilike("email", likeExact(data.email))
      .maybeSingle();
    if (profile && signedInAs === data.email) {
      const { data: txs } = await supabaseAdmin
        .from("wallet_transactions")
        .select("id,type,amount,balance_after,note,created_at")
        .eq("user_id", (profile as any).id)
        .order("created_at", { ascending: false })
        .limit(5);
      wallet = {
        balance: Number((profile as any).wallet_balance ?? 0),
        earnings: Number((profile as any).referral_earnings ?? 0),
        recent: txs ?? [],
      };
    }

    // Raw meta never reaches the buyer; only the amount they must send for a by-amount USDT order.
    const { customer_email, meta: rawMeta, ...safe } = row as any;
    const meta = (rawMeta ?? {}) as Record<string, any>;
    const paid = meta["paid"] === true || Boolean(meta["paid_at"]);
    const chain_payment = String(safe.payment_method ?? "").startsWith("chain_") && typeof meta["chain_payable"] === "string" && safe.status === "pending" && !paid
      ? { payable: String(meta["chain_payable"]), address: String(meta["chain_address"] ?? ""), network: String(safe.payment_method).replace("chain_", "").toUpperCase(), expires_at: String(meta["chain_expires_at"] ?? "") }
      : null;
    return { order: { ...safe, paid, by_amount: typeof meta["chain_payable"] === "string" }, wallet, chain_payment };
  });

/** "Check payment" on the order page: scan the receiving address now for this by-amount USDT order. */
export const checkOrderChainPayment = createServerFn({ method: "POST" })
  .inputValidator((d: { order_no: number | string; email: string; token?: string }) => ({
    order_no: Number(d.order_no),
    email: String(d.email ?? "").trim().toLowerCase().slice(0, 160),
    token: String(d.token ?? "").slice(0, 64),
  }))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: row } = await supabaseAdmin.from("orders").select("id,status,payment_method,customer_email,meta").eq("order_no", data.order_no).eq("source", "website").maybeSingle();
    if (!row || String(row.customer_email ?? "").toLowerCase() !== data.email) throw new Error("Order not found");
    const { verifyOrderAccessToken, callerEmail } = await import("@/lib/order-access.server");
    if (!(verifyOrderAccessToken(data.order_no, data.email, data.token) || (await callerEmail()) === data.email)) throw new Error("Order not found");
    const meta = (row.meta ?? {}) as Record<string, any>;
    const method = String(row.payment_method ?? "");
    if (meta["paid"] === true) return { paid: true, message: "Payment confirmed." };
    if (!method.startsWith("chain_") || typeof meta["chain_payable"] !== "string" || row.status !== "pending") return { paid: false, message: "This order is not waiting for a USDT payment." };
    // One scan per order every 10 seconds is plenty; the background check runs anyway.
    const last = Date.parse(String(meta["chain_check_at"] ?? ""));
    if (Number.isFinite(last) && Date.now() - last < 10_000) return { paid: false, message: "Checked a moment ago — please try again in a few seconds." };
    await supabaseAdmin.rpc("order_meta_merge", { p_order: row.id, p_patch: { chain_check_at: new Date().toISOString() } });
    const { scanChainDeposits } = await import("@/lib/chain-scan.server");
    const { settleChainFingerprint, reportChainReview } = await import("@/lib/bot/engine.server");
    const { keepAlive } = await import("@/lib/bg.server");
    await keepAlive(scanChainDeposits(settleChainFingerprint, chainSchema.parse(method.replace("chain_", "")), reportChainReview).catch(() => {}));
    const { data: fresh } = await supabaseAdmin.from("orders").select("meta").eq("id", row.id).maybeSingle();
    const now = ((fresh?.meta ?? {}) as Record<string, any>)["paid"] === true;
    return { paid: now, message: now ? "Payment confirmed." : "No matching transfer yet. A transfer can take 1–3 minutes to become final — try again shortly." };
  });

/** Email-only website account: add funds to the website wallet. Same gateways, TXID rules and verification as product checkout. */
export const placeWebsiteTopup = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { amount: number; payment_method: string; txid: string }) => {
    const amount = Math.round(Number(d.amount) * 100) / 100;
    if (!(amount >= 1 && amount <= 10000)) throw new Error("Enter an amount between 1 and 10000.");
    const base = parseWebsiteOrderInput({ product_id: "topup", quantity: 1, customer_name: "Customer", customer_email: "placeholder@example.com", payment_method: d.payment_method, txid: d.txid });
    return { amount, payment_method: base.payment_method, txid: base.txid };
  })
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: prof } = await supabaseAdmin.from("profiles").select("telegram_id,email,full_name,is_banned").eq("id", context.userId).maybeSingle();
    if (!prof || prof.is_banned) throw new Error("This account cannot add funds.");
    if (prof.telegram_id) throw new Error("Your Telegram wallet is connected — use the Deposit page for the bot wallet.");
    const email = String(prof.email ?? "").trim().toLowerCase();
    if (!email) throw new Error("Your account has no email.");
    if (!data.txid) throw new Error("Transaction ID / payment reference is required");
    const chainSnapshot = await assertWebsiteMethod(data.payment_method);

    let dupQ = supabaseAdmin.from("orders").select("id").eq("txid", data.txid);
    dupQ = data.payment_method.startsWith("chain_") ? dupQ.eq("payment_method", data.payment_method) : data.payment_method === "bybit" ? dupQ.eq("payment_method", "bybit") : dupQ.neq("payment_method", "bybit");
    if ((await dupQ.maybeSingle()).data) throw new Error("This transaction ID has already been used");
    const { count: openCount } = await supabaseAdmin.from("orders").select("id", { count: "exact", head: true })
      .eq("source", "website").eq("status", "pending").eq("user_id", context.userId);
    if ((openCount ?? 0) >= 5) throw new Error("You already have several payments awaiting confirmation. Please wait until they are reviewed.");

    let meta: Record<string, unknown> = { wallet_topup: true };
    if (data.payment_method.startsWith("chain_")) meta = { ...meta, chain_address: chainSnapshot };
    if (data.payment_method === "bybit") {
      const { bybitSettings } = await import("@/lib/bybit.server");
      meta = { ...meta, bybit_uid: (await bybitSettings())["bybit_uid"] };
    }
    const { data: order, error } = await supabaseAdmin.from("orders").insert({
      telegram_id: 0, user_id: context.userId, source: "website", product_id: null, product_name: "Wallet top-up",
      quantity: 1, unit_price: data.amount, total: data.amount, status: "pending", delivery_type: "auto",
      customer_name: String(prof.full_name || "Customer").slice(0, 80), customer_email: email,
      payment_method: data.payment_method, txid: data.txid, meta: meta as any,
    }).select("id,order_no").maybeSingle();
    if (error || !order) throw new Error(error?.message?.includes("txid") ? "This transaction ID has already been used" : "Could not save the payment. Please try again.");
    try {
      // Crediting continues even if the page is closed mid-check.
      const { keepAlive } = await import("@/lib/bg.server");
      await keepAlive(verifyWebsitePayment(data.payment_method, String(order.id)));
    } catch (e) { console.error("[topup] verification failed:", e); }
    const { data: after } = await supabaseAdmin.from("orders").select("status").eq("id", order.id).maybeSingle();
    return { id: String(order.id), order_no: Number(order.order_no), credited: after?.status === "credited" };
  });

export const getWebsiteTopup = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => { const id = String(d.id ?? ""); if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error("Invalid id"); return { id }; })
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: o } = await supabaseAdmin.from("orders").select("status").eq("id", data.id).eq("user_id", context.userId).eq("meta->>wallet_topup", "true").maybeSingle();
    return { status: String(o?.status ?? "unknown") };
  });
