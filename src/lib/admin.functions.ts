import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { MANUAL_NOTE_PREFIX, parseStock, type StockFormat } from "@/lib/stock-format";
import { botUserRequest } from "@/lib/bot-users";
import { categorySaveSchema, categoryOrderSchema } from "@/lib/category-edit";
import { customerAlertSettingSchema } from "@/lib/customer-alerts";
import { paymentAttemptOpen } from "@/lib/payment-deadline";
import { supplierSyncHealth } from "@/lib/supplier-sync-health";
import { readEpsLastCheck } from "@/lib/eps-check";

async function assertAdmin(context: any) {
  const { data } = await context.supabase.rpc("has_role", {
    _user_id: context.userId,
    _role: "admin",
  });
  if (!data) throw new Error("Forbidden");
}

export const isAdminUser = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data } = await (context as any).supabase.rpc("has_role", {
      _user_id: (context as any).userId,
      _role: "admin",
    });
    return { isAdmin: Boolean(data) };
  });

export const getSupplierSyncStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const { data, error } = await context.supabase
      .from("suppliers")
      .select("last_synced_at")
      .eq("is_enabled", true)
      .order("last_synced_at", { ascending: false, nullsFirst: false })
      .limit(1)
      .maybeSingle();
    if (error) throw new Error("Unable to check supplier sync status");
    return supplierSyncHealth(data?.last_synced_at ?? null, Date.now());
  });

export const getOverview = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const sb = (context as any).supabase;
    await assertAdmin(context);
    // Business day = Bangladesh time (UTC+6); everything resets at 12:00 AM Dhaka.
    const DHAKA = 6 * 3600_000;
    const todayStart = Math.floor((Date.now() + DHAKA) / 86400_000) * 86400_000 - DHAKA;
    const yStart = todayStart - 86400_000;
    const since = new Date(todayStart);
    const ySince = new Date(yStart);

    // Page through all completed orders — a single query stops at 1000 rows.
    const loadCompleted = async () => {
      const all: any[] = [];
      for (let from = 0; ; from += 1000) {
        const { data } = await sb
          .from("orders")
          .select("total,quantity,product_id,created_at,meta")
          .eq("status", "completed")
          .order("created_at", { ascending: true })
          .range(from, from + 999);
        all.push(...(data ?? []));
        if (!data || data.length < 1000) break;
      }
      return all;
    };

    const [users, usersToday, usersYesterday, pendingPayments, ordersToday, ordersYesterday, doneOrders, recent, prods, supRows] = await Promise.all([
      sb.from("bot_users").select("telegram_id", { count: "exact", head: true }),
      sb.from("bot_users").select("telegram_id", { count: "exact", head: true }).gte("created_at", since.toISOString()),
      sb.from("bot_users").select("telegram_id", { count: "exact", head: true }).gte("created_at", ySince.toISOString()).lt("created_at", since.toISOString()),
      sb.from("payment_requests").select("id", { count: "exact", head: true }).eq("status", "pending"),
      sb.from("orders").select("id", { count: "exact", head: true }).gte("created_at", since.toISOString()),
      sb.from("orders").select("id", { count: "exact", head: true }).gte("created_at", ySince.toISOString()).lt("created_at", since.toISOString()),
      loadCompleted(),
      sb.from("orders").select("*").order("created_at", { ascending: false }).limit(10),
      sb.from("products").select("id,supplier_id,is_active,cost_price"),
      sb.from("supplier_products").select("product_id,cost_price").not("product_id", "is", null).limit(5000),
    ]);

    // Profit = order total − supplier cost (today's supplier price; in-house = full total).
    const costMap: Record<string, number> = {};
    for (const s of (supRows.data ?? []) as any[]) {
      if (s.product_id) costMap[s.product_id] = Number(s.cost_price ?? 0);
    }
    for (const p of (prods.data ?? []) as any[]) {
      if (!p.supplier_id && p.cost_price != null) costMap[p.id] = Number(p.cost_price);
    }
    let revenue = 0, profit = 0, todayProfit = 0, yesterdayProfit = 0, todayRevenue = 0, yesterdayRevenue = 0;
    let completedToday = 0, completedYesterday = 0;
    for (const o of doneOrders) {
      const t = Number(o.total ?? 0);
      const p = t - unitCostOf(o, costMap) * Number(o.quantity ?? 1);
      revenue += t;
      profit += p;
      const at = Date.parse(String(o.created_at));
      if (at >= todayStart) { todayProfit += p; todayRevenue += t; completedToday += 1; }
      else if (at >= yStart) { completedYesterday += 1; yesterdayProfit += p; yesterdayRevenue += t; }
    }
    const products = (prods.data ?? []) as any[];
    const inHouse = products.filter((p) => !p.supplier_id);
    const supplierProducts = products.filter((p) => p.supplier_id);
    return {
      totalUsers: users.count ?? 0,
      pendingPayments: pendingPayments.count ?? 0,
      ordersToday: ordersToday.count ?? 0,
      ordersYesterday: ordersYesterday.count ?? 0,
      completedToday,
      completedYesterday,
      newUsersToday: usersToday.count ?? 0,
      newUsersYesterday: usersYesterday.count ?? 0,
      revenue,
      todayRevenue,
      yesterdayRevenue,
      profit,
      todayProfit,
      yesterdayProfit,
      dayStartedAt: since.toISOString(),
      recentOrders: recent.data ?? [],
      productStats: {
        total: products.length,
        active: products.filter((p) => p.is_active).length,
        inactive: products.filter((p) => !p.is_active).length,
        inHouse: inHouse.length,
        inHouseActive: inHouse.filter((p) => p.is_active).length,
        supplier: supplierProducts.length,
        supplierActive: supplierProducts.filter((p) => p.is_active).length,
      },
    };
  });

/* --------------------------------------------------------------- analytics */

type AnalyticsRange = "day" | "week" | "month" | "quarter";

const DHAKA_MS = 6 * 3600 * 1000;
const dhakaDay = (ms: number) => new Date(ms + DHAKA_MS).toISOString().slice(0, 10);
const isDay = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);

export const getAnalytics = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { range?: AnalyticsRange; from?: string; to?: string }) => ({
    range: d?.range ?? "week",
    from: isDay(d?.from) ? d.from : undefined,
    to: isDay(d?.to) ? d.to : undefined,
  }))
  .handler(async ({ data, context }) => {
    const sb = (context as any).supabase;
    await assertAdmin(context);

    // All days are Bangladesh calendar days (UTC+6).
    const today = dhakaDay(Date.now());
    let fromDay: string;
    let toDay: string;
    if (data.from && data.to) {
      fromDay = data.from <= data.to ? data.from : data.to;
      toDay = data.from <= data.to ? data.to : data.from;
    } else {
      const n = data.range === "day" ? 1 : data.range === "week" ? 7 : data.range === "month" ? 30 : 90;
      toDay = today;
      fromDay = dhakaDay(Date.parse(`${today}T00:00:00Z`) - (n - 1) * 86400000);
    }
    let startMs = Date.parse(`${fromDay}T00:00:00+06:00`);
    const endMs = Date.parse(`${toDay}T00:00:00+06:00`) + 86400000;
    if (endMs - startMs > 366 * 86400000) startMs = endMs - 366 * 86400000;
    const days = Math.round((endMs - startMs) / 86400000);

    const fetchOrders = async () => {
      const all: any[] = [];
      for (let off = 0; off < 50000; off += 1000) {
        const { data: rows, error } = await sb
          .from("orders")
          .select("id,created_at,status,total,quantity,product_id,product_name,source,meta")
          .gte("created_at", new Date(startMs).toISOString())
          .lt("created_at", new Date(endMs).toISOString())
          .order("created_at", { ascending: true })
          .range(off, off + 999);
        if (error) throw new Error(error.message);
        all.push(...(rows ?? []));
        if (!rows || rows.length < 1000) break;
      }
      return all;
    };

    const [orders, supRes, inRes] = await Promise.all([
      fetchOrders(),
      sb.from("supplier_products").select("product_id,cost_price").not("product_id", "is", null).limit(5000),
      sb.from("products").select("id,cost_price").is("supplier_id", null).not("cost_price", "is", null),
    ]);

    const costMap: Record<string, number> = {};
    for (const s of (supRes.data ?? []) as any[]) {
      if (s.product_id) costMap[s.product_id] = Number(s.cost_price ?? 0);
    }
    for (const p of (inRes.data ?? []) as any[]) costMap[p.id] = Number(p.cost_price ?? 0);

    type Bucket = { date: string; total: number; orders: number; pending: number; revenue: number; profit: number; units: number };
    const buckets: Record<string, Bucket> = {};
    for (let i = 0; i < days; i++) {
      const key = dhakaDay(startMs + i * 86400000);
      buckets[key] = { date: key, total: 0, orders: 0, pending: 0, revenue: 0, profit: 0, units: 0 };
    }

    let totalOrders = 0;
    let completedOrders = 0;
    let pendingOrders = 0;
    let revenue = 0;
    let profit = 0;
    let units = 0;
    const bySource: Record<string, number> = {};
    const byProduct: Record<string, { name: string; units: number; revenue: number; profit: number }> = {};

    for (const o of orders) {
      totalOrders++;
      const src = o.source || "bot";
      bySource[src] = (bySource[src] ?? 0) + 1;
      const key = dhakaDay(Date.parse(o.created_at));
      const b = buckets[key];
      if (b) b.total++;
      if (o.status !== "completed") {
        if (o.status === "pending") {
          pendingOrders++;
          if (b) b.pending++;
        }
        continue;
      }
      completedOrders++;

      const total = Number(o.total ?? 0);
      const qty = Number(o.quantity ?? 1);
      const cost = unitCostOf(o, costMap) * qty;
      const p = total - cost;
      revenue += total;
      profit += p;
      units += qty;
      if (b) {
        b.orders++;
        b.revenue += total;
        b.profit += p;
        b.units += qty;
      }
      const pk = o.product_id ?? o.product_name ?? "unknown";
      const entry = byProduct[pk] ?? { name: o.product_name ?? "Unknown", units: 0, revenue: 0, profit: 0 };
      entry.units += qty;
      entry.revenue += total;
      entry.profit += p;
      byProduct[pk] = entry;
    }

    const series = Object.values(buckets).sort((a, b) => a.date.localeCompare(b.date));
    const topProducts = Object.values(byProduct)
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 5);

    return {
      range: data.range,
      days,
      series,
      totals: {
        orders: totalOrders,
        completedOrders,
        pendingOrders,
        revenue,
        profit,
        units,
        avgOrderValue: completedOrders ? revenue / completedOrders : 0,
        margin: revenue ? (profit / revenue) * 100 : 0,
      },
      bySource,
      topProducts,
    };
  });

/* --------------------------------------------------------------- catalogue */

export const getCatalogue = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const sb = (context as any).supabase;
    await assertAdmin(context);
    const [cats, prods, stock, sups, supProds] = await Promise.all([
      sb.from("categories").select("*").order("sort_order"),
      sb.from("products").select("*").order("sort_order"),
      // Counted in the database. Reading the rows and counting them here was
      // capped at 1000 rows by the API, so a product with 1100 items showed
      // a wrong, smaller number in admin while the bot showed the real one.
      sb.rpc("stock_counts"),
      sb.from("suppliers").select("id,name,key"),
      sb.from("supplier_products").select("product_id,price_override").not("product_id", "is", null),
    ]);
    const counts: Record<string, number> = {};
    for (const s of (stock.data ?? []) as any[]) counts[s.product_id] = Number(s.available ?? 0);
    const supMap: Record<string, string> = {};
    for (const s of sups.data ?? []) supMap[s.id] = s.name || s.key;
    // Per-product custom selling price (overrides the percentage markup).
    const overrideMap: Record<string, number | null> = {};
    for (const r of (supProds.data ?? []) as any[]) {
      if (r.product_id) overrideMap[r.product_id] = r.price_override ?? null;
    }
    return {
      categories: cats.data ?? [],
      suppliers: (sups.data ?? []).map((s: any) => ({ id: s.id, name: s.name || s.key })),
      products: (prods.data ?? []).map((p: any) => ({
        ...p,
        stock: p.supplier_id ? Number(p.supplier_stock ?? 0) : (counts[p.id] ?? 0),
        supplier_name: p.supplier_id ? (supMap[p.supplier_id] ?? "Supplier") : null,
        price_override: overrideMap[p.id] ?? null,
      })),
    };
  });

export const saveCategory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (d: {
      id?: string;
      name: string;
      emoji?: string;
      sort_order?: number;
      channel?: string;
      image_url?: string | null;
    }) => categorySaveSchema.parse(d),
  )
  .handler(async ({ data, context }) => {
    const sb = (context as any).supabase;
    await assertAdmin(context);
    const row: Record<string, unknown> = {
      name: data.name,
    };
    if (data.emoji !== undefined || !data.id) row["emoji"] = data.emoji ?? "📁";
    if (data.sort_order !== undefined || !data.id) row["sort_order"] = data.sort_order ?? 0;
    if (data.channel !== undefined || !data.id) row["channel"] = data.channel ?? "both";
    if (data.image_url !== undefined) row["image_url"] = data.image_url?.trim() ? data.image_url.trim() : null;
    const { error } = data.id
      ? await sb.from("categories").update(row).eq("id", data.id)
      : await sb.from("categories").insert(row);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/** Admin drag-free reordering: ids arrive in the exact serial the admin wants. */
export const reorderCategories = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { ids: string[] }) => categoryOrderSchema.parse(d))
  .handler(async ({ data, context }) => {
    const sb = (context as any).supabase;
    await assertAdmin(context);
    for (let i = 0; i < data.ids.length; i++) {
      const { error } = await sb
        .from("categories")
        .update({ sort_order: i + 1 })
        .eq("id", data.ids[i]);
      if (error) throw new Error(error.message);
    }
    return { ok: true, count: data.ids.length };
  });

export const deleteCategory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => d)
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { error } = await (context as any).supabase.from("categories").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/* ------------------------------- category ⇄ product assignment (link only) */

export const getCategoryProducts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { category_id: string }) => d)
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { data: rows, error } = await (context as any).supabase
      .from("product_categories")
      .select("product_id")
      .eq("category_id", data.category_id);
    if (error) throw new Error(error.message);
    return { product_ids: (rows ?? []).map((r: any) => r.product_id as string) };
  });

export const saveCategoryProducts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { category_id: string; product_ids: string[] }) => ({
    category_id: String(d.category_id),
    product_ids: Array.from(new Set((d.product_ids ?? []).map(String))),
  }))
  .handler(async ({ data, context }) => {
    const sb = (context as any).supabase;
    await assertAdmin(context);
    const del = await sb.from("product_categories").delete().eq("category_id", data.category_id);
    if (del.error) throw new Error(del.error.message);
    if (data.product_ids.length) {
      const ins = await sb
        .from("product_categories")
        .insert(data.product_ids.map((id) => ({ product_id: id, category_id: data.category_id })));
      if (ins.error) throw new Error(ins.error.message);
    }
    return { ok: true, count: data.product_ids.length };
  });

export const setProductCustomerAlerts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => customerAlertSettingSchema.parse(data))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { error } = await context.supabase.from("products")
      .update({ customer_alerts_enabled: data.enabled }).eq("id", data.id);
    if (error) throw new Error("Could not save customer alerts");
    return { enabled: data.enabled };
  });

export const saveProduct = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (d: {
      id?: string;
      category_id?: string | null;
      name: string;
      emoji?: string;
      telegram_custom_emoji_id?: string | null;
      description?: string;
      price: number;
      old_price?: number | null;
      delivery_type: "auto" | "manual";
      manual_note?: string;
      important_note?: string | null;
      quick_guide?: string | null;
      details?: { label: string; value: string }[] | null;
      image_url?: string | null;
      bot_media_url?: string | null;
      delivery_time?: string | null;
      badge?: string | null;
      is_active?: boolean;
      customer_alerts_enabled?: boolean;
      sort_order?: number;
      /** Custom selling price for a supplier product. null clears it. */
      price_override?: number | null;
      /** Fixed price for API users (no reseller discount). null = default. */
      api_price?: number | null;
      /** Admin-entered unit cost for in-house products (profit calc). */
      cost_price?: number | null;
      /** Telegram-bot pre-order when out of stock, with extra percent. */
      preorder_enabled?: boolean;
      preorder_percent?: number;
      /** Buyer fields the reseller API asks for (email/username/phone/text). */
      customer_input_fields?: unknown;
    }) => d,
  )
  .handler(async ({ data, context }) => {
    const sb = (context as any).supabase;
    await assertAdmin(context);
    const { id, price_override, customer_input_fields, ...rest } = data;
    let inputFields: unknown[] | undefined;
    if (customer_input_fields !== undefined) {
      const { normalizeInputFields } = await import("@/lib/reseller/customer-inputs");
      const norm = normalizeInputFields(customer_input_fields);
      if (!norm.valid) throw new Error("Buyer fields: each needs a unique key (lowercase letters, digits, _), a label and a type.");
      inputFields = norm.fields;
    }
    const row = {
      ...rest,
      ...(inputFields !== undefined ? { customer_input_fields: inputFields } : {}),
      category_id: rest.category_id || null,
      old_price: rest.old_price ?? null,
      image_url: rest.image_url || null,
      ...(rest.bot_media_url !== undefined ? { bot_media_url: rest.bot_media_url?.trim() || null } : {}),
      delivery_time: rest.delivery_time || null,
      badge: rest.badge || null,
      important_note: rest.important_note || null,
      quick_guide: rest.quick_guide || null,
      details: (rest.details ?? []).filter((d) => d && (d.label?.trim() || d.value?.trim())),
      telegram_custom_emoji_id: rest.telegram_custom_emoji_id || null,
      ...(rest.cost_price !== undefined
        ? { cost_price: rest.cost_price != null && Number(rest.cost_price) >= 0 ? Math.round(Number(rest.cost_price) * 10000) / 10000 : null }
        : {}),
      ...(rest.preorder_percent !== undefined
        ? { preorder_percent: Math.min(100, Math.max(0, Math.round(Number(rest.preorder_percent) * 100) / 100 || 0)) }
        : {}),
      ...(rest.api_price !== undefined
        ? { api_price: rest.api_price != null && Number(rest.api_price) > 0 ? Math.round(Number(rest.api_price) * 100) / 100 : null }
        : {}),
    };
    if (id) {
      const { data: before } = await sb.from("products").select("*").eq("id", id).maybeSingle();
      const { data: updated, error } = await sb.from("products").update(row).eq("id", id).select("*").maybeSingle();
      if (error) throw new Error(error.message);
      if ((before as any)?.supplier_id && rest.is_active !== undefined) {
        await sb
          .from("supplier_products")
          .update({ is_listed: Boolean(rest.is_active) })
          .eq("product_id", id);
      }

      // Custom selling price for supplier products. Stored on the supplier row
      // so the 15s catalogue sync keeps it instead of recomputing the markup.
      // A plain edit of the Price field on a supplier product counts as a
      // custom price too — otherwise the next sync would overwrite it.
      const priceEdited =
        rest.price !== undefined && Number(rest.price) !== Number((before as any)?.price ?? NaN);
      // An empty "Custom price" box must not wipe a Price the admin just typed:
      // an explicit custom price wins, otherwise an edited Price becomes the override.
      const hasExplicitOverride = price_override != null && Number(price_override) > 0;
      const effectiveOverride = hasExplicitOverride
        ? price_override
        : priceEdited
          ? Number(rest.price)
          : price_override;

      if (effectiveOverride !== undefined && (updated as any)?.supplier_id) {
        const value =
          effectiveOverride != null && Number(effectiveOverride) > 0 ? Number(effectiveOverride) : null;
        let link: any = null;
        const byProduct = await sb
          .from("supplier_products")
          .select("id,cost_price,markup_percent,markup_fixed,supplier_id,raw")
          .eq("product_id", id)
          .limit(1);
        link = (byProduct.data ?? [])[0] ?? null;
        if (!link && (updated as any).supplier_external_id) {
          // Link lost (id rotation / earlier failed save): find the catalogue
          // row by supplier + external id and re-attach it to this product.
          const byExternal = await sb
            .from("supplier_products")
            .select("id,cost_price,markup_percent,markup_fixed,supplier_id,raw")
            .eq("supplier_id", (updated as any).supplier_id)
            .eq("external_id", (updated as any).supplier_external_id)
            .limit(1);
          link = (byExternal.data ?? [])[0] ?? null;
          if (link) await sb.from("supplier_products").update({ product_id: id }).eq("id", link.id);
        }
        if (link) {
          const { error: ovErr } = await sb
            .from("supplier_products")
            // Remember the supplier cost this custom price was based on, so a
            // later supplier price increase lifts the custom price by the same
            // amount (a supplier price drop never lowers it).
            .update({
              price_override: value,
              override_cost_base:
                value == null
                  ? null
                  : (await import("@/lib/suppliers/api.server")).regularSupplierCost(Number(link.cost_price ?? 0), link.raw),
            })
            .eq("id", link.id);

          if (ovErr) throw new Error(ovErr.message);
          if (value == null) {
            // Cleared → fall back to the percentage-based default price.
            const { data: sup } = await sb
              .from("suppliers")
              .select("markup_percent,markup_fixed")
              .eq("id", link.supplier_id)
              .maybeSingle();
            const { sellPrice } = await import("@/lib/suppliers/api.server");
            const price = sellPrice(Number(link.cost_price ?? 0), {
              markup_percent: link.markup_percent,
              markup_fixed: link.markup_fixed,
              supplier_percent: (sup as any)?.markup_percent ?? null,
              supplier_fixed: (sup as any)?.markup_fixed ?? null,
            });
            await sb.from("products").update({ price }).eq("id", id);
          } else {
            await sb.from("products").update({ price: value }).eq("id", id);
          }
        }
      }

      // Customer price changed by the admin → price up/down card (group and/or bot).
      if (rest.price !== undefined || price_override !== undefined) {
        try {
          const { data: cur } = await sb.from("products").select("price,updated_at").eq("id", id).maybeSingle();
          const oldP = Number((before as any)?.price ?? 0);
          const newP = Number((cur as any)?.price ?? 0);
          if (Math.abs(oldP - newP) >= 0.0001) {
            const { enqueuePriceChange } = await import("@/lib/suppliers/sync.server");
            await enqueuePriceChange(sb, id, oldP, newP, `${oldP}->${newP}:${String((cur as any)?.updated_at ?? Date.now())}`);
          }
        } catch (e) {
          console.error("Price change notice failed:", e);
        }
      }

      // API user price changed → tell API users in the bot (never public users).
      if (
        rest.api_price !== undefined &&
        Number((before as any)?.api_price ?? 0) !== Number((row as any).api_price ?? 0)
      ) {
        try {
          const { data: fresh } = await sb.from("products").select("*").eq("id", id).maybeSingle();
          const { notifyApiUsersPriceChange } = await import("@/lib/bot/engine.server");
          await notifyApiUsersPriceChange(before, fresh ?? updated);
        } catch (e) {
          console.error("API price notice failed:", e);
        }
      }

      // Turning a product ON/OFF is pushed to reseller webhooks immediately so
      // their sites and bots only ever show what is live here.
      const was = (before as any)?.is_active !== false;
      const now = (updated as any)?.is_active !== false;
      if (updated && was !== now) {
        const { pushResellerEvent } = await import("@/lib/reseller/webhook.server");
        await pushResellerEvent(now ? "new" : "removed", updated);
        if (now) {
          const { enqueueNewProduct } = await import("@/lib/suppliers/sync.server");
          await enqueueNewProduct(sb, id, "admin_reenable", `admin:${id}:${String((updated as any).updated_at ?? Date.now())}`);
        }
      }
      const { syncProductPremiumIcon } = await import("@/lib/product-premium-sync.server");
      await syncProductPremiumIcon(id).catch(() => { /* Scheduled artwork reconciliation retries without affecting saves. */ });
      return { ok: true };
    }

    const { data: created, error } = await sb.from("products").insert(row).select("*").maybeSingle();
    if (error) throw new Error(error.message);
    // A brand-new live product gets the NEW PRODUCT card in the channel and in
    // every bot chat, exactly like an auto-listed supplier product.
    if (created && (created as any).is_active !== false) {
      const { enqueueNewProduct } = await import("@/lib/suppliers/sync.server");
      await enqueueNewProduct(sb, created.id, "admin_create", `admin:${created.id}`);
    }
    if (created) {
      const { pushResellerEvent } = await import("@/lib/reseller/webhook.server");
      await pushResellerEvent((created as any).is_active === false ? "removed" : "new", created);
      const { syncProductPremiumIcon } = await import("@/lib/product-premium-sync.server");
      await syncProductPremiumIcon(created.id).catch(() => {});
    }
    return { ok: true, id: (created as any)?.id as string | undefined };
  });

/** Quick on/off switch for a product (in-house or supplier) from the catalogue list. */
export const setProductActive = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; is_active: boolean }) => d)
  .handler(async ({ data, context }) => {
    const sb = (context as any).supabase;
    await assertAdmin(context);
    const { data: updated, error } = await sb
      .from("products")
      .update({ is_active: data.is_active })
      .eq("id", data.id)
      .select("*")
      .maybeSingle();
    if (error) throw new Error(error.message);
    if ((updated as any)?.supplier_id) {
      // One switch everywhere: Products On/Off == Supplier catalogue Listed.
      await sb
        .from("supplier_products")
        .update({ is_listed: data.is_active })
        .eq("product_id", data.id);
      if ((updated as any)?.supplier_external_id) {
        await sb
          .from("supplier_products")
          .update({ is_listed: data.is_active, product_id: data.id })
          .eq("supplier_id", (updated as any).supplier_id)
          .eq("external_id", (updated as any).supplier_external_id);
      }
      // A switch decision also clears the item from the new-item alert list.
      await sb
        .from("supplier_review_queue")
        .update({ status: "approved", decided_at: new Date().toISOString() })
        .eq("supplier_id", (updated as any).supplier_id)
        .eq("external_id", String((updated as any).supplier_external_id ?? ""))
        .eq("status", "pending");
    }
    if (updated) {
      const { pushResellerEvent } = await import("@/lib/reseller/webhook.server");
      await pushResellerEvent(data.is_active ? "new" : "removed", updated);
      if (data.is_active) {
        const { enqueueNewProduct } = await import("@/lib/suppliers/sync.server");
        await enqueueNewProduct(sb, data.id, "admin_toggle", `admin:${data.id}:${String((updated as any).updated_at ?? Date.now())}`);
      }
    }
    return { ok: true, is_active: data.is_active };
  });

export const deleteProduct = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => d)
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const sb = (context as any).supabase;
    const { data: existing } = await sb.from("products").select("*").eq("id", data.id).maybeSingle();
    const { error } = await sb.from("products").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    // The database preserves a removal snapshot and queues durable delivery.
    if (existing) {
      const { pushResellerEvent } = await import("@/lib/reseller/webhook.server");
      await pushResellerEvent("removed", existing);
    }
    return { ok: true };
  });

export const addStock = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { product_id: string; lines: string; format?: StockFormat }) => d)
  .handler(async ({ data, context }) => {
    const sb = (context as any).supabase;
    await assertAdmin(context);
    const items = [...new Set(parseStock(data.lines, data.format ?? "auto").map((s) => s.trim()).filter(Boolean))];
    const rows = items.map((content) => ({ product_id: data.product_id, content }));
    if (!rows.length) return { added: 0, skipped: 0 };
    // Insert in chunks: one huge insert can exceed the request budget and
    // silently drop part of a big upload. The DB skips accounts already stocked.
    let added = 0;
    for (let i = 0; i < rows.length; i += 500) {
      const { data: ins, error } = await sb.from("stock_items").insert(rows.slice(i, i + 500)).select("id");
      if (error) throw new Error(error.message);
      added += (ins ?? []).length;
    }
    if (added > 0) {
      const { enqueueManualRestock, drainAllNotifications } = await import("@/lib/suppliers/sync.server");
      await enqueueManualRestock(sb, data.product_id, added);
      // The scheduled notify request may be delayed or unavailable. Try the
      // durable queue immediately with the service client; the admin session
      // cannot claim service-role-only events. A failed send stays queued.
      try {
        const delivery = await drainAllNotifications();
        if (delivery.failed > 0) console.error("Admin stock alert delivery failed; queued for retry", delivery);
      } catch (error) {
        console.error("Admin stock alert delivery deferred to scheduled retry:", error);
      }
    }
    let preordersDelivered = 0;
    if (added > 0) {
      try {
        const { fulfillPreorders } = await import("@/lib/bot/preorder.server");
        preordersDelivered = await fulfillPreorders(data.product_id);
      } catch (error) {
        console.error("Pre-order delivery deferred to scheduled retry:", error);
      }
    }
    const { data: totals } = await sb.rpc("stock_counts", { _product_ids: [data.product_id] });
    return { added, preordersDelivered, skipped: rows.length - added, available: Number((totals ?? [])[0]?.available ?? 0) };
  });

export const listStock = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { product_id: string }) => d)
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const sb = (context as any).supabase;
    // The list itself stays paged (a worker cannot ship 1000+ rows), but the
    // numbers next to it are counted in the database, so they are exact.
    const [list, total, available] = await Promise.all([
      sb
        .from("stock_items")
        .select("id,content,is_sold,sold_to,created_at")
        .eq("product_id", data.product_id)
        .order("created_at", { ascending: true })
        .limit(200),
      sb.from("stock_items").select("id", { count: "exact", head: true }).eq("product_id", data.product_id),
      sb
        .from("stock_items")
        .select("id", { count: "exact", head: true })
        .eq("product_id", data.product_id)
        .eq("is_sold", false),
    ]);
    return {
      items: list.data ?? [],
      total: Number(total.count ?? 0),
      available: Number(available.count ?? 0),
    };
  });

export const deleteStockItem = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => d)
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { error } = await (context as any).supabase
      .from("stock_items")
      .delete()
      .eq("id", data.id)
      .eq("is_sold", false);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/* per-product manual delivery note (shown to admins in Telegram + website) */

export const getManualNote = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { product_id: string }) => d)
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { data: row } = await (context as any).supabase
      .from("bot_settings")
      .select("value")
      .eq("key", `${MANUAL_NOTE_PREFIX}${data.product_id}`)
      .maybeSingle();
    return { note: (row?.value as string) ?? "" };
  });

export const saveManualNote = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { product_id: string; note: string }) => ({
    product_id: String(d.product_id),
    note: String(d.note ?? "").slice(0, 2000),
  }))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { error } = await (context as any).supabase
      .from("bot_settings")
      .upsert({ key: `${MANUAL_NOTE_PREFIX}${data.product_id}`, value: data.note }, { onConflict: "key" });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/* per-product "ask the customer" config for manual delivery */

export const getManualInput = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { product_id: string }) => ({ product_id: String(d.product_id) }))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { parseManualInput, MANUAL_INPUT_PREFIX } = await import("@/lib/manual-input");
    const { data: row } = await (context as any).supabase
      .from("bot_settings")
      .select("value")
      .eq("key", `${MANUAL_INPUT_PREFIX}${data.product_id}`)
      .maybeSingle();
    return parseManualInput(row?.value as string);
  });

export const saveManualInput = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { product_id: string; config: any }) => ({ product_id: String(d.product_id), config: d.config }))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { parseManualInput, MANUAL_INPUT_PREFIX } = await import("@/lib/manual-input");
    const cfg = parseManualInput(JSON.stringify(data.config ?? {}));
    const { error } = await (context as any).supabase
      .from("bot_settings")
      .upsert({ key: `${MANUAL_INPUT_PREFIX}${data.product_id}`, value: JSON.stringify(cfg) }, { onConflict: "key" });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/** Finish a manual order with an admin note; the buyer gets the note in Telegram. */
export const completeManualOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; note: string }) => ({
    id: String(d.id),
    note: String(d.note ?? "").trim().slice(0, 3000),
  }))
  .handler(async ({ data, context }) => {
    const sb = (context as any).supabase;
    await assertAdmin(context);
    if (!data.note) throw new Error("Write a short completion note first.");
    const { data: cur } = await sb.from("orders").select("meta").eq("id", data.id).maybeSingle();
    const { data: order, error } = await sb
      .from("orders")
      .update({
        status: "completed",
        delivered_content: data.note,
        meta: { ...((cur?.meta as any) ?? {}), manual_note: data.note, manual_completed_at: new Date().toISOString() },
      })
      .eq("id", data.id)
      .in("status", ["pending", "processing"])
      .select("*")
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!order) throw new Error("This order is no longer pending (already completed or cancelled).");
    if (order?.reseller_id) {
      const { pushResellerOrderEvent } = await import("@/lib/reseller/webhook.server");
      await pushResellerOrderEvent(String(order.reseller_id), order);
    }
    try {
      const { announceOrderSale } = await import("@/lib/bot/engine.server");
      await announceOrderSale(String(order.id));
    } catch (e) {
      console.error("sale announce failed", e);
    }
    if (order.source === "website") {
      const { sendWebsiteOrderDelivery } = await import("@/lib/website-order-delivery.server");
      await sendWebsiteOrderDelivery(String(order.id)).catch(() => false);
      return { ok: true };
    }
    if (!order.telegram_id) return { ok: true };
    const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const { sendMessage } = await import("@/lib/telegram.server");
    const res: any = await sendMessage(
      order.telegram_id,
      `✅ <b>Order #${order.order_no} completed</b>\n${order.quantity}× ${esc(order.product_name)}\n\n${esc(data.note)}`,
    ).catch((e: any) => ({ ok: false, description: e?.message }));
    if (!res?.ok) {
      throw new Error(`Order completed, but Telegram did not accept the message: ${res?.description ?? "unknown error"}`);
    }
    return { ok: true };
  });

/* ------------------------------------------------------------------ orders */

export const listOrders = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { status?: string; source?: string; search?: string }) => ({
    status: d?.status,
    source: d?.source,
    search: typeof d?.search === "string" ? d.search.slice(0, 40) : undefined,
  }))
  .handler(async ({ data, context }) => {
    const sb = (context as any).supabase;
    await assertAdmin(context);
    // Unpaid gateway checkouts older than 30 minutes fail automatically.
    const upkeep = async () => {
    await expireStaleAwaitingOrders(sb).catch((e: unknown) => console.error("expire failed", e));
    // Re-check unverified website TXIDs against Binance (max 5, once a minute each).
    try {
      const { data: unv } = await sb
        .from("orders")
        .select("id,meta")
        .eq("source", "website")
        .eq("status", "pending")
        .not("txid", "is", null)
        .order("created_at", { ascending: false })
        .limit(20);
      const due = ((unv ?? []) as any[])
        .filter((o) => {
          const b = o.meta?.binance;
          if (b?.status === "verified" || b?.status === "used") return false;
          return !b?.checked_at || Date.now() - Date.parse(b.checked_at) > 60_000;
        })
        .slice(0, 5);
      if (due.length) {
        const { verifyWebsiteOrderTxid } = await import("@/lib/website-binance-verify.server");
        await Promise.all(due.map((o) => verifyWebsiteOrderTxid(o.id).catch(() => null)));
      }
    } catch (e) {
      console.error("Website TXID recheck failed", e);
    }
    };
    // Run upkeep (expiry + Binance recheck) at most every 20s per isolate so opening the page stays fast.
    const g = globalThis as any;
    if (!g.__ordersUpkeepAt || Date.now() - g.__ordersUpkeepAt > 20_000) {
      g.__ordersUpkeepAt = Date.now();
      // Upkeep calls Binance — never make the admin wait for it. Run in the background.
      const job = upkeep().catch(() => {});
      const { backgroundWaitUntil } = await import("@/lib/bg.server");
      if (!backgroundWaitUntil(job)) void job;
    }
    let q = sb.from("orders").select("*").order("created_at", { ascending: false }).limit(200);
    if (data?.status && data.status !== "all") q = q.eq("status", data.status);
    if (data?.source && data.source !== "all") q = q.eq("source", data.source);
    const { data: rows, error } = await q;
    if (error) throw new Error(error.message);
    const orders: any[] = rows ?? [];
    // Search beyond the latest 200: bot order number (#2880) or order code (ORD-B14849C1).
    const term = String(data?.search ?? "").trim().replace(/^#/, "").replace(/^ORD-/i, "");
    if (term) {
      const extraIds = new Set<string>();
      if (/^\d{1,12}$/.test(term)) {
        const { data: byNo } = await sb.from("orders").select("id").eq("order_no", Number(term)).limit(5);
        for (const r of (byNo ?? []) as any[]) extraIds.add(r.id);
      }
      if (/^[0-9a-f-]{4,36}$/i.test(term)) {
        const { data: byCode } = await sb.rpc("admin_find_order_ids", { _code: term });
        for (const r of (byCode ?? []) as any[]) extraIds.add(typeof r === "string" ? r : r.admin_find_order_ids ?? r.id);
      }
      const have = new Set(orders.map((o: any) => o.id));
      const missing = [...extraIds].filter((id) => id && !have.has(id));
      if (missing.length) {
        const { data: more } = await sb.from("orders").select("*").in("id", missing);
        orders.unshift(...((more ?? []) as any[]));
      }
    }
    if (!orders.length) return orders;

    const tgIds = [...new Set(orders.map((o: any) => o.telegram_id).filter((t: any) => Number.isFinite(Number(t))))];
    const productIds = [...new Set(orders.map((o: any) => o.product_id).filter(Boolean))];
    const resellerIds = [...new Set(orders.map((o: any) => o.reseller_id).filter(Boolean))];
    const empty = Promise.resolve({ data: [] as any[] });
    // Lifetime order counts per buyer (Telegram ID or website email), resellers excluded.
    const custTg = [...new Set(orders.filter((o: any) => !o.reseller_id && o.source !== "website" && Number(o.telegram_id) > 0).map((o: any) => o.telegram_id))];
    const custEmails = [...new Set(orders.filter((o: any) => !o.reseller_id && o.source === "website" && o.customer_email).map((o: any) => String(o.customer_email)))];
    const [{ data: tgCountRows }, { data: emailCountRows }] = await Promise.all([
      custTg.length ? sb.from("orders").select("telegram_id").is("reseller_id", null).neq("source", "website").in("telegram_id", custTg).range(0, 19999) : empty,
      custEmails.length ? sb.from("orders").select("customer_email").is("reseller_id", null).eq("source", "website").in("customer_email", custEmails).range(0, 19999) : empty,
    ]);
    const buyerCount = new Map<string, number>();
    for (const r of (tgCountRows ?? []) as any[]) buyerCount.set(`t:${r.telegram_id}`, (buyerCount.get(`t:${r.telegram_id}`) ?? 0) + 1);
    for (const r of (emailCountRows ?? []) as any[]) buyerCount.set(`e:${r.customer_email}`, (buyerCount.get(`e:${r.customer_email}`) ?? 0) + 1);
    // Independent lookups run in parallel so the Orders page loads faster.
    const [{ data: bots }, { data: prods }, { data: supProds }, { data: rsellers }] = await Promise.all([
      tgIds.length ? sb.from("bot_users").select("telegram_id,username,first_name,last_name").in("telegram_id", tgIds) : empty,
      productIds.length ? sb.from("products").select("id,supplier_id,supplier_external_id,cost_price").in("id", productIds) : empty,
      productIds.length ? sb.from("supplier_products").select("product_id,cost_price").in("product_id", productIds) : empty,
      resellerIds.length ? sb.from("resellers").select("id,name").in("id", resellerIds) : empty,
    ]);
    const botById = new Map((bots ?? []).map((b: any) => [String(b.telegram_id), b]));
    const supplierIds = [...new Set((prods ?? []).map((p: any) => p.supplier_id).filter(Boolean))];
    const { data: sups } = supplierIds.length
      ? await sb.from("suppliers").select("id,key,name").in("id", supplierIds)
      : { data: [] as any[] };
    const costByProduct = new Map<string, number>(
      ((supProds ?? []) as any[]).map((r: any) => [String(r.product_id), Number(r.cost_price ?? 0)]),
    );
    for (const p of (prods ?? []) as any[]) {
      if (!p.supplier_id && p.cost_price != null) costByProduct.set(String(p.id), Number(p.cost_price));
    }
    const supById = new Map((sups ?? []).map((s: any) => [s.id, s]));
    const prodById = new Map((prods ?? []).map((p: any) => [p.id, p]));
    const resellerById = new Map((rsellers ?? []).map((r: any) => [r.id, r.name]));
    return orders.map((o: any) => {
      const p: any = prodById.get(o.product_id);
      const s: any = p?.supplier_id ? supById.get(p.supplier_id) : null;
      const b: any = botById.get(String(o.telegram_id));
      const cost = unitCostOf(o, Object.fromEntries(costByProduct)) * Number(o.quantity ?? 1);
      return {
        ...o,
        supplier_name: s?.name ?? null,
        supplier_key: s?.key ?? null,
        supplier_external_id: p?.supplier_external_id ?? null,
        reseller_name: o.reseller_id ? resellerById.get(o.reseller_id) ?? null : null,
        profit: Math.round((Number(o.total ?? 0) - cost) * 100) / 100,
        fulfilment: s ? "api" : "manual",
        buyer_username: b?.username ?? null,
        buyer_order_count: o.reseller_id
          ? null
          : buyerCount.get(o.source === "website" ? `e:${o.customer_email}` : `t:${o.telegram_id}`) ?? null,
        buyer_name: [b?.first_name, b?.last_name].filter(Boolean).join(" ") || null,
      };
    });
  });


export const deliverOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; content: string }) => d)
  .handler(async ({ data, context }) => {
    const sb = (context as any).supabase;
    await assertAdmin(context);
    const { data: order, error } = await sb
      .from("orders")
      .update({ status: "completed", delivered_content: data.content })
      .eq("id", data.id)
      .select("*")
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (order?.reseller_id) {
      const { pushResellerOrderEvent } = await import("@/lib/reseller/webhook.server");
      await pushResellerOrderEvent(String(order.reseller_id), order);
    }
    if (order?.source === "website") {
      const { announceOrderSale } = await import("@/lib/bot/engine.server");
      await announceOrderSale(String(order.id));
      const { sendWebsiteOrderDelivery } = await import("@/lib/website-order-delivery.server");
      await sendWebsiteOrderDelivery(String(order.id)).catch(() => false);
    }
    if (order?.source === "website" || !order?.telegram_id) return { ok: true };
    const { sendMessage } = await import("@/lib/telegram.server");
    const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const items = parseStock(data.content, "auto");
    const parts = items.length ? items : [data.content];
    // A silent Telegram failure used to look like a successful delivery in the
    // admin panel while the buyer got nothing. Surface the real reason instead.
    const failures: string[] = [];
    const send = async (text: string) => {
      try {
        const res = await sendMessage(order.telegram_id, text);
        if (!res?.ok) failures.push(String(res?.description ?? "unknown Telegram error"));
      } catch (e) {
        failures.push(e instanceof Error ? e.message : String(e));
      }
    };
    await send(
      `✅ <b>Order #${order.order_no}</b> delivered!\n${order.quantity}× ${esc(order.product_name)}\n` +
        `Sending <b>${parts.length}</b> item(s) below 👇`,
    );
    const { deliverItemsToChat } = await import("@/lib/bot/deliver-items.server");
    const out = await deliverItemsToChat(order.telegram_id, order.product_name, parts, {
      orderNo: order.order_no,
      orderId: order.id,
    });
    if (out.failed && !out.fallbackFile) failures.push(`${out.failed} item(s) were not accepted by Telegram`);
    if (failures.length) {
      throw new Error(
        `Saved to the order, but Telegram did not accept the message: ${failures[0]}. ` +
          `The buyer (${order.telegram_id}) may have blocked or never started the bot.`,
      );
    }
    return { ok: true };
  });

export const retryAutoDelivery = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => ({ id: String(d.id) }))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { retrySupplierDelivery } = await import("@/lib/suppliers/fulfil.server");
    const { keepAlive } = await import("@/lib/bg.server");
    return await keepAlive(retrySupplierDelivery(data.id));
  });

export const checkSupplierBalances = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const { data: sups } = await (context as any).supabase
      .from("suppliers")
      .select("id,key,name,is_enabled")
      .eq("is_enabled", true);
    const { supplierBalance } = await import("@/lib/suppliers/api.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const out: { id: string; name: string; balance: number | null; currency: string; error?: string }[] = [];
    for (const s of sups ?? []) {
      const { data: full } = await (supabaseAdmin as any).from("suppliers").select("*").eq("id", s.id).maybeSingle();
      try {
        const b = await supplierBalance(full as any);
        out.push({ id: s.id, name: s.name ?? s.key, balance: Number(b.balance), currency: b.currency });
      } catch (e) {
        out.push({
          id: s.id,
          name: s.name ?? s.key,
          balance: null,
          currency: "",
          error: e instanceof Error ? e.message : String(e),
        });
      }
    }
    return out;
  });

export const setOrderStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (d: { id: string; status: "pending" | "completed" | "cancelled" | "failed" | "refunded"; refund?: boolean }) => d,
  )
  .handler(async ({ data, context }) => {
    const sb = (context as any).supabase;
    await assertAdmin(context);
    const { data: before } = await sb.from("orders").select("*").eq("id", data.id).maybeSingle();
    if (!before) throw new Error("Order not found");
    if (before.status === data.status) return { ok: true, skipped: true };
    // Guard against double clicks: the update only applies while the order is
    // still in the status we read. A second, racing call matches no row.
    const { data: order, error } = await sb
      .from("orders")
      .update({ status: data.status })
      .eq("id", data.id)
      .eq("status", before.status)
      .select("*")
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!order) return { ok: true, skipped: true };
    // Let the buyer know on Telegram when an admin cancels their order.
    if (order?.telegram_id && data.status === "cancelled") {
      // Paid orders (pending) get an automatic wallet refund on cancel.
      let refundNote = "If you already paid, please open a support ticket — we will refund your wallet.";
      if (data.refund === false) refundNote = "";
      if (data.refund !== false && before.status === "pending" && Number(before.total) > 0) {
        const amount = Math.round(Number(before.total) * 100) / 100;
        const reference = `order-${before.order_no}-cancel`;
        // Atomic + idempotent: the same reference can never be credited twice.
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data: credit } = await (supabaseAdmin as any).rpc("bot_user_credit", {
          _telegram_id: before.telegram_id,
          _amount: amount,
          _type: "refund",
          _method: "wallet",
          _reference: reference,
          _note: `Auto refund — order #${before.order_no} cancelled`,
        });
        const res = (credit ?? {}) as { ok?: boolean; duplicate?: boolean; balance?: number };
        if (res.ok) {
          // Keep the payment history on the order: it stays "paid", plus refunded.
          await sb
            .from("orders")
            .update({
              meta: { ...((before.meta as any) ?? {}), paid: true, refunded: true, refund_amount: amount },
            })
            .eq("id", data.id);
          refundNote = `\u{1F4B0} <b>$${amount.toFixed(2)}</b> refunded to your wallet.\nNew balance: <b>$${Number(res.balance ?? 0).toFixed(2)}</b>`;
        } else if (res.duplicate) {
          refundNote = "Your payment was already refunded to your wallet.";
        }
      }
      const { sendMessage } = await import("@/lib/telegram.server");
      await sendMessage(
        Number(order.telegram_id),
        `\u{1F6AB} <b>Order #${order.order_no}</b> has been cancelled.\n` +
          `Product: ${order.product_name}\n` +
          refundNote,
      ).catch(() => {});
    }
    return { ok: true };
  });


/* ------------------------------------------------- unpaid / failed orders */

const AWAITING_PAYMENT_MINUTES = 30;

/** Mark every checkout that stayed unpaid for 30 minutes as failed. */
async function expireStaleAwaitingOrders(sb: any) {
  const cutoff = new Date(Date.now() - AWAITING_PAYMENT_MINUTES * 60_000).toISOString();
  const { data: rows } = await sb
    .from("orders")
    .select("id,meta")
    .eq("status", "awaiting_payment")
    .lt("created_at", cutoff)
    .limit(200);
  // A row that already took the buyer's money must never be marked unpaid.
  const data = (rows ?? []).filter((o: any) => !(o.meta ?? {}).paid);
  if (!data?.length) return 0;
  await sb
    .from("orders")
    .update({ status: "cancelled" })
    .in("id", data.map((o: any) => o.id));
  const deposits = [...new Set(data.map((o: any) => (o.meta ?? {}).deposit_id).filter(Boolean))];
  if (deposits.length) {
    await sb
      .from("binance_deposits")
      .update({ status: "expired" })
      .in("id", deposits)
      .neq("status", "credited");
  }
  return data.length + (await expireUnpaidWebsiteOrders(sb));
}

/**
 * Website checkouts (Binance/USDT/EPS/OxaPay) that sit in "pending" without any
 * verified payment for 30 minutes are cancelled — no refund, since no money
 * arrived. Admin can still reopen/mark paid later.
 */
async function expireUnpaidWebsiteOrders(sb: any) {
  const cutoff = new Date(Date.now() - AWAITING_PAYMENT_MINUTES * 60_000).toISOString();
  const { data: rows } = await sb
    .from("orders")
    .select("id,meta,payment_method")
    .eq("status", "pending")
    .eq("source", "website")
    .lt("created_at", cutoff)
    .limit(200);
  const ids = (rows ?? [])
    .filter((o: any) => {
      const m = o.meta ?? {};
      if (m.paid || m.eps_paid || m.paid_at) return false;
      const pm = String(o.payment_method ?? "").toLowerCase();
      return pm !== "" && !pm.includes("wallet") && !pm.includes("balance");
    })
    .map((o: any) => o.id);
  if (!ids.length) return 0;
  await sb.from("orders").update({ status: "cancelled" }).in("id", ids).eq("status", "pending");
  return ids.length;
}

/**
 * Payment arrived (often a little short) — reopen the order so the normal
 * "Deliver" / "Retry API" buttons can finish it against the same order id.
 */
export const markOrderPaid = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; note?: string }) => ({ id: String(d.id), note: d.note ?? "" }))
  .handler(async ({ data, context }) => {
    const sb = (context as any).supabase;
    await assertAdmin(context);
    const { data: order } = await sb.from("orders").select("*").eq("id", data.id).maybeSingle();
    if (!order) throw new Error("Order not found");
    if (order.status === "refunded" || (order.meta as any)?.refunded) throw new Error("Refunded orders cannot be reopened for delivery");
    const meta = { ...(order.meta ?? {}), paid: true, paid_at: new Date().toISOString(), awaiting_payment: false, admin_paid_note: data.note || null, reopened_at: new Date().toISOString() };
    const { error } = await sb.from("orders").update({ status: "pending", meta }).eq("id", data.id);
    if (error) throw new Error(error.message);
    if (order.telegram_id) {
      const { sendMessage } = await import("@/lib/telegram.server");
      await sendMessage(
        Number(order.telegram_id),
        `\u2705 <b>Order #${order.order_no}</b> payment accepted.\nWe are processing your delivery now.`,
      ).catch(() => {});
    }
    return { ok: true };
  });

/** Refund exactly what the buyer actually paid into their wallet. */
export const refundOrderToWallet = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; amount: number; note?: string }) => ({
    id: String(d.id),
    amount: Math.round(Number(d.amount) * 100) / 100,
    note: d.note ?? "",
  }))
  .handler(async ({ data, context }) => {
    const sb = (context as any).supabase;
    await assertAdmin(context);
    if (!(data.amount > 0)) throw new Error("Refund amount must be greater than 0");
    const { data: order } = await sb.from("orders").select("*").eq("id", data.id).maybeSingle();
    if (!order) throw new Error("Order not found");
    if (order.status === "refunded") throw new Error("This order was already refunded");
    const reference = `order-${order.order_no}`;
    const note = data.note || `Refund for order #${order.order_no}`;

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    if (order.telegram_id) {
      const { data: credit } = await (supabaseAdmin as any).rpc("bot_user_credit", {
        _telegram_id: order.telegram_id,
        _amount: data.amount,
        _type: "refund",
        _method: "wallet",
        _reference: reference,
        _note: note,
      });
      const res = (credit ?? {}) as { ok?: boolean; duplicate?: boolean; balance?: number; reason?: string };
      if (!res.ok && res.duplicate) throw new Error("This order was already refunded");
      if (!res.ok) throw new Error(res.reason === "no_user" ? "Bot user not found" : "Refund failed");
      const { sendMessage } = await import("@/lib/telegram.server");
      await sendMessage(
        Number(order.telegram_id),
        `\u{1F4B0} <b>Refund added to your wallet</b>\nOrder: <b>#${order.order_no}</b>\nAmount: <b>$${data.amount.toFixed(2)}</b>\nNew balance: <b>$${Number(res.balance ?? 0).toFixed(2)}</b>`,
      ).catch(() => {});
    } else if (order.user_id) {
      const { data: credit } = await (supabaseAdmin as any).rpc("profile_wallet_credit", {
        _user_id: order.user_id,
        _amount: data.amount,
        _type: "refund",
        _reference: reference,
        _note: note,
      });
      const res = (credit ?? {}) as { ok?: boolean; duplicate?: boolean; reason?: string };
      if (!res.ok && res.duplicate) throw new Error("This order was already refunded");
      if (!res.ok) throw new Error(res.reason === "no_user" ? "Customer profile not found" : "Refund failed");
    } else {
      throw new Error("This order has no wallet to refund into");
    }

    const meta = { ...(order.meta ?? {}), refund_amount: data.amount, refund_note: note };
    await sb.from("orders").update({ status: "refunded", meta }).eq("id", data.id);
    return { ok: true, amount: data.amount };
  });

/* ---------------------------------------------------------------- payments */

export const listPayments = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { q?: string } | undefined) => ({ q: String(d?.q ?? "").trim().slice(0, 120) }))
  .handler(async ({ data: input, context }) => {
    await assertAdmin(context);
    let query = (context as any).supabase
      .from("payment_requests")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(200);
    const q = input.q.replace(/[%,()*\\]/g, "");
    if (q) {
      query = /^\d{1,18}$/.test(q)
        ? query.or(`telegram_id.eq.${q},txid.ilike.%${q}%`)
        : query.ilike("txid", `%${q}%`);
    }
    const { data } = await query;
    return data ?? [];
  });

export const decidePayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; approve: boolean; note?: string }) => d)
  .handler(async ({ data, context }) => {
    const sb = (context as any).supabase;
    await assertAdmin(context);
    const { data: req } = await sb.from("payment_requests").select("*").eq("id", data.id).maybeSingle();
    if (!req) throw new Error("Request not found");
    if (req.status === "manual_reconciled") throw new Error("This payment was already reconciled manually. No additional credit is allowed.");
    if (data.approve && req.txid) {
      const { data: reserved, error: receiptError } = await sb.rpc("manual_payment_reserved", { _txid: String(req.txid) });
      if (receiptError) throw new Error("Could not check manual payment reconciliation.");
      if (reserved) {
        throw new Error("This transaction was already reconciled manually. No additional credit is allowed.");
      }
    }

    const { canAdminDecide, lateApprovalGateway, lateApprovalReference } = await import("@/lib/admin-late-approval");
    if (!canAdminDecide(req.status)) throw new Error("This request was already decided.");
    const { sendMessage } = await import("@/lib/telegram.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as any;

    if (!data.approve) {
      const { data: rows } = await sb.from("payment_requests")
        .update({ status: "rejected", admin_note: data.note ?? null })
        .eq("id", data.id).in("status", ["pending", "expired"]).select("id");
      if (!rows?.length) throw new Error("This request was already decided.");
      await sendMessage(req.telegram_id, `❌ Your deposit request was rejected.${data.note ? `\nReason: ${data.note}` : ""}`);
      return { ok: true };
    }

    const gateway = lateApprovalGateway(req.method);
    const txid = req.txid ? String(req.txid).trim() : "";
    let closed = req.status === "expired";
    if (!closed && txid && gateway) {
      const { data: blk } = await admin.from("historical_payment_txid_blocks")
        .select("transaction_key").ilike("transaction_key", txid).limit(1);
      closed = !!blk?.length;
    }
    if (closed && !gateway) throw new Error("Late approval is only available for Binance Pay, Bybit, BEP20 and TRC20.");

    const amount = Number(req.amount);
    let res: { ok?: boolean; duplicate?: boolean; reason?: string };
    if (closed && gateway) {
      // Admin-added credit (like a profile balance add); TXID stays permanently booked.
      const { data: credit } = await admin.rpc("bot_user_credit", {
        _telegram_id: req.telegram_id,
        _amount: amount,
        _type: "admin",
        _method: "wallet",
        _reference: lateApprovalReference(gateway, txid, req.id),
        _note: `Late deposit approved by admin (${req.method}${txid ? `, TXID ${txid}` : ""})`,
      });
      res = (credit ?? {}) as typeof res;
      if (res.duplicate) throw new Error("This transaction was already credited by an admin. No additional credit is allowed.");
      if (!res.ok) throw new Error("Could not add the balance to the user's wallet.");
      if (txid) {
        await admin.from("historical_payment_txid_blocks").upsert({
          transaction_key: gateway === "payid" ? txid.toLowerCase() : txid,
          gateway, cutoff_at: new Date().toISOString(),
          reason: "Late deposit approved by admin; transaction permanently used",
        }, { onConflict: "transaction_key", ignoreDuplicates: true });
      }
      await sb.from("payment_requests")
        .update({ status: "approved", admin_note: data.note ?? "Expired deposit approved by admin; added as admin credit" })
        .eq("id", data.id);
      await sendMessage(
        req.telegram_id,
        `✅ An admin verified your payment and added $${amount.toFixed(2)} to your balance.`,
      );
      return { ok: true, late: true };
    }

    const { data: credit } = await admin.rpc("bot_user_credit", {
      _telegram_id: req.telegram_id,
      _amount: amount,
      _type: "deposit",
      _method: req.method,
      _reference: req.txid || `deposit-${req.id}`,
      _note: null,
    });
    res = (credit ?? {}) as typeof res;
    if (!res.ok && !res.duplicate) throw new Error("Could not add the deposit to the user's balance");
    await sb.from("payment_requests")
      .update({ status: "approved", admin_note: data.note ?? null })
      .eq("id", data.id);
    if (res.ok) {
      await sendMessage(req.telegram_id, `✅ Your deposit of $${amount.toFixed(2)} has been approved and added to your balance.`);
    }
    return { ok: true };
  });

/* ------------------------------------------------------------------- users */

export const listBotUsers = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => botUserRequest.parse(d ?? {}))
  .handler(async ({ data, context }) => {
    const sb = (context as any).supabase;
    await assertAdmin(context);
    const { readBotUserPage } = await import("@/lib/bot-users.server");
    return readBotUserPage(sb, data);
  });

export const getBotUserStats = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const { data, error } = await context.supabase.rpc("admin_bot_user_stats");
    if (error) throw new Error("Could not load bot user statistics");
    return data;
  });

export const getBotUserHistory = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { telegram_id: number }) => ({ telegram_id: Number(d.telegram_id) }))
  .handler(async ({ data, context }) => {
    const sb = (context as any).supabase;
    await assertAdmin(context);
    const tid = data.telegram_id;
    const [tx, orders, pays, dep] = await Promise.all([
      sb.from("transactions").select("id,type,amount,method,status,reference,note,created_at")
        .eq("telegram_id", tid).order("created_at", { ascending: false }).limit(1000),
      sb.from("orders").select("id,order_no,product_name,quantity,unit_price,total,status,delivery_type,payment_method,source,created_at")
        .eq("telegram_id", tid).order("created_at", { ascending: false }).limit(1000),
      sb.from("payment_requests").select("id,method,amount,txid,status,admin_note,created_at")
        .eq("telegram_id", tid).order("created_at", { ascending: false }).limit(500),
      sb.from("binance_deposits").select("id,kind,network,amount_usdt,status,tx_id,created_at")
        .eq("telegram_id", tid).order("created_at", { ascending: false }).limit(500),
    ]);
    for (const r of [tx, orders, pays, dep]) if (r.error) throw new Error(r.error.message);
    return {
      transactions: tx.data ?? [],
      orders: orders.data ?? [],
      payments: pays.data ?? [],
      deposits: dep.data ?? [],
    };
  });


export const adjustBalance = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { telegram_id: number; amount: number; note?: string }) => d)
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const amount = Number(data.amount);
    const note = data.note ?? "Dashboard adjustment";
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: adj } = await (supabaseAdmin as any).rpc("bot_user_admin_adjust", {
      _telegram_id: data.telegram_id,
      _amount: amount,
      _note: note,
    });
    const res = (adj ?? {}) as { ok?: boolean; reason?: string };
    if (!res.ok) {
      throw new Error(
        res.reason === "no_user"
          ? "User not found"
          : res.reason === "insufficient"
            ? "Balance is too low"
            : "Amount must not be zero",
      );
    }
    const { sendMessage } = await import("@/lib/telegram.server");
    await sendMessage(
      data.telegram_id,
      `💰 Your balance was adjusted by $${Number(data.amount).toFixed(2)}.`,
    );
    return { ok: true };
  });

export const setBanned = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { telegram_id: number; banned: boolean }) => d)
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { error } = await (context as any).supabase
      .from("bot_users")
      .update({ is_banned: data.banned })
      .eq("telegram_id", data.telegram_id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const messageUser = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { telegram_id: number; text: string }) => d)
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { sendMessage } = await import("@/lib/telegram.server");
    const res = await sendMessage(data.telegram_id, data.text);
    if (!res.ok) throw new Error(res.description ?? "Telegram could not deliver the message");
    return { ok: res.ok };
  });

export const broadcastMessage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { text: string; image_url?: string }) => {
    const text = String(d.text ?? "").trim();
    const image_url = String(d.image_url ?? "").trim();
    if (!text && !image_url) throw new Error("Write a message or add an image URL");
    // Accept a public https image URL or a Telegram file_id.
    if (image_url && /\s/.test(image_url)) throw new Error("Image must be one URL or one Telegram file_id");
    if (image_url && /^https?:\/\//i.test(image_url) === false && image_url.length < 20)
      throw new Error("Image URL must start with http(s):// (or paste a Telegram file_id)");
    return { text, image_url };
  })
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { runBroadcast } = await import("@/lib/bot/broadcast.server");
    return runBroadcast({
      text: data.text,
      ...(data.image_url ? { photo: data.image_url } : {}),
    });
  });


/* ------------------------------------------------------------ redeem codes */

export const listCodes = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const { data } = await (context as any).supabase
      .from("redeem_codes")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(300);
    return data ?? [];
  });

export const generateCodes = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { count: number; amount: number }) => d)
  .handler(async ({ data, context }) => {
    const sb = (context as any).supabase;
    await assertAdmin(context);
    const count = Math.min(Math.max(1, Math.floor(data.count)), 200);
    const rows = Array.from({ length: count }, () => ({
      code: "GIFT" + (() => { const A = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; const b = crypto.getRandomValues(new Uint8Array(16)); return Array.from(b, (x) => A[x % 32]).join(""); })(),
      amount: data.amount,
    }));
    const { error } = await sb.from("redeem_codes").insert(rows);
    if (error) throw new Error(error.message);
    return { codes: rows.map((r) => r.code) };
  });

/* ---------------------------------------------------------------- settings */

export const getBotSettings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const sb = (context as any).supabase;
    const out: Record<string, string> = {};
    const pageSize = 500;
    for (let from = 0; ; from += pageSize) {
      const { data, error } = await sb
        .from("bot_settings")
        .select("key,value")
        .order("key", { ascending: true })
        .range(from, from + pageSize - 1);
      if (error) throw new Error(error.message);
      for (const row of data ?? []) out[row.key] = row.value ?? "";
      if (!data || data.length < pageSize) break;
    }
    return out;
  });

export const saveBotSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { values: Record<string, string> }) => d)
  .handler(async ({ data, context }) => {
    const sb = (context as any).supabase;
    await assertAdmin(context);
    if (data.values["bot_full_gateways_enabled"] !== undefined && !["0", "1"].includes(data.values["bot_full_gateways_enabled"])) throw new Error("Invalid bot gateway switch");
    if (data.values["telegram_shop_design"] !== undefined && !["classic", "simple"].includes(data.values["telegram_shop_design"])) throw new Error("Invalid shop design");
    for (const [key, value] of Object.entries(data.values)) {
      if (key.startsWith("category_banner_") && value && !/^https:\/\/\S+$/.test(value)) throw new Error("Category banner must use HTTPS");
      if (key.startsWith("category_description_") && value.length > 500) throw new Error("Category description must be 500 characters or fewer");
    }
    // Verification flags are written only after a trusted Bybit account/API check.
    if (data.values['referral_mode'] && !['off', 'points', 'commission'].includes(data.values['referral_mode'])) throw new Error('Invalid referral mode');
    const rows = Object.entries(data.values).filter(([key]) => !["bybit_api_verified", "bybit_api_key", "bybit_api_secret", "referral_mode", "referral_enabled", "web_referral_enabled"].includes(key)).map(([key, value]) => ({ key, value }));
    const { error } = await sb.from("bot_settings").upsert(rows, { onConflict: "key" });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const registerWebhook = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { origin: string }) => d)
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const key = process.env["TELEGRAM_BOT_TOKEN"] || process.env["TELEGRAM_API_KEY"];
    if (!key)
      return {
        ok: false,
        message:
          "TELEGRAM_BOT_TOKEN is not configured yet. Add the bot token from @BotFather before connecting the webhook.",
      };
    const { setWebhook, getWebhookInfo, setMyCommands } = await import("@/lib/telegram.server");
    const { createHash } = await import("crypto");
    const deriveTelegramWebhookSecret = (k: string) =>
      createHash("sha256").update(`telegram-webhook:${k}`).digest("base64url");
    // The id-preview host redirects through auth; use the stable public dev host instead.
    const origin = data.origin
      .replace(/\/$/, "")
      .replace(/^https:\/\/id-preview--([0-9a-f-]{36})\.(.+)$/, "https://project--$1-dev.$2")
      // sandbox/preview iframe host -> stable public dev host
      .replace(/^https:\/\/([0-9a-f-]{36})\.lovableproject\.com$/, "https://project--$1-dev.lovable.app")
      .replace(/^https:\/\/([0-9a-f-]{36})\.(?:sandbox\.)?lovable\.app$/, "https://project--$1-dev.lovable.app");
    const url = `${origin}/api/public/telegram/webhook`;
    const res = await setWebhook(url, process.env["TELEGRAM_WEBHOOK_SECRET"] || deriveTelegramWebhookSecret(key));
    // Admin commands (/admin) are registered only in admin private chats.
    const { data: settingRows } = await context.supabase
      .from("bot_settings")
      .select("key,value")
      .in("key", ["admin_telegram_ids", "admin_ids"]);
    const adminChatIds = (settingRows ?? [])
      .map((r: any) => String(r.value ?? ""))
      .join(",")
      .split(/[,\s]+/)
      .filter(Boolean);
    await setMyCommands(adminChatIds);

    const info = await getWebhookInfo();
    return {
      ok: Boolean(res.ok),
      message: res.ok
        ? `Webhook registered: ${url}`
        : res.description?.toLowerCase().includes("unauthorized")
          ? "Telegram rejected the bot token (Unauthorized). Update TELEGRAM_BOT_TOKEN with a fresh token from @BotFather and try again."
          : (res.description ?? "Webhook registration failed. Please try again."),
      info: info.result ?? null,
    };
  });

export const checkBotToken = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    // The connector is only usable together with a Lovable gateway key; on a
    // self-hosted deploy the direct bot token is the only working path.
    const connKey = process.env["LOVABLE_API_KEY"] ? process.env["TELEGRAM_API_KEY"] : undefined;
    const token = process.env["TELEGRAM_BOT_TOKEN"];
    if (!token && !connKey) {
      return {
        status: "missing" as const,
        message:
          "Telegram is not connected yet. Connect Telegram from connectors or add TELEGRAM_BOT_TOKEN, then reload this page.",
      };
    }
    if (!connKey && token && !/^\d{6,}:[A-Za-z0-9_-]{30,}$/.test(token.trim())) {
      return {
        status: "malformed" as const,
        message:
          "The saved TELEGRAM_BOT_TOKEN does not look like a valid token. It should look like 123456789:AA... — copy it again from @BotFather.",
      };
    }
    try {
      const { getMe } = await import("@/lib/telegram.server");
      const me = await getMe();
      if (!me.ok) {
        return {
          status: "invalid" as const,
          message:
            me.description?.includes("Unauthorized") || me.description?.includes("401")
              ? "Telegram rejected this token (Unauthorized). The token is wrong or was revoked — generate a new one with /token in @BotFather and update the secret."
              : `Telegram could not verify the bot: ${me.description ?? "unknown error"}`,
        };
      }
      return {
        status: "ok" as const,
        username: me.result?.username as string | undefined,
        message: `Connected as @${me.result?.username ?? "unknown"}`,
      };
    } catch (e) {
      return {
        status: "error" as const,
        message: e instanceof Error ? e.message : "Could not reach Telegram right now. Try again.",
      };
    }
  });

export const getWebhookStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { origin: string }) => d)
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const key = process.env["TELEGRAM_BOT_TOKEN"] || process.env["TELEGRAM_API_KEY"];
    const origin = data.origin
      .replace(/\/$/, "")
      .replace(/^https:\/\/id-preview--([0-9a-f-]{36})\.(.+)$/, "https://project--$1-dev.$2")
      .replace(/^https:\/\/([0-9a-f-]{36})\.lovableproject\.com$/, "https://project--$1-dev.lovable.app")
      .replace(/^https:\/\/([0-9a-f-]{36})\.(?:sandbox\.)?lovable\.app$/, "https://project--$1-dev.lovable.app");
    const expectedUrl = `${origin}/api/public/telegram/webhook`;

    if (!key) {
      return {
        configured: false as const,
        expectedUrl,
        error: null as string | null,
        info: null,
        matches: false,
        lastUpdate: null as null | { at: string; kind: string; from: string },
        botId: null as number | null,
        botUsername: null as string | null,
      };
    }

    const { getWebhookInfo, getMe } = await import("@/lib/telegram.server");
    let info: any = null;
    let me: any = null;
    let error: string | null = null;
    try {
      [info, me] = await Promise.all([getWebhookInfo(), getMe()]);
    } catch (e) {
      error = e instanceof Error ? e.message : "Telegram API call failed";
    }
    // This is already an authenticated admin request. Use its RLS-scoped
    // client so status rendering does not depend on the service-role secret.
    const { data: rows } = await (context.supabase as any)
      .from("bot_settings")
      .select("key,value")
      .in("key", ["webhook_last_update_at", "webhook_last_update_kind", "webhook_last_update_from"]);
    const map: Record<string, string> = {};
    for (const r of rows ?? []) map[r.key] = r.value ?? "";

    const current = (info?.result?.url ?? "") as string;
    return {
      configured: true as const,
      expectedUrl,
      error,
      info: info?.result ?? null,
      matches: current === expectedUrl,
      lastUpdate: map["webhook_last_update_at"]
        ? {
            at: map["webhook_last_update_at"]!,
            kind: map["webhook_last_update_kind"] ?? "unknown",
            from: map["webhook_last_update_from"] ?? "unknown",
          }
        : null,
      botId: typeof me?.result?.id === "number" ? me.result.id : null,
      botUsername: (me?.result?.username as string | undefined) ?? null,
    };
  });


export const checkBinanceStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    try {
      const { checkBinanceKeys } = await import("@/lib/binance.server");
      return await checkBinanceKeys();
    } catch (e) {
      return {
        ok: false as const,
        saved: false as const,
        message: e instanceof Error ? e.message : "Could not reach Binance.",
      };
    }
  });

export const saveBinanceKeys = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { apiKey: string; secretKey: string }) => d)
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const apiKey = data.apiKey.trim();
    const secretKey = data.secretKey.trim();
    if (apiKey.length < 10 || secretKey.length < 10) {
      return { ok: false as const, message: "Please enter both API Key and Secret Key correctly." };
    }
    const { validateCreds } = await import("@/lib/binance.server");
    const check = await validateCreds({ apiKey, secretKey });
    if (!check.ok) return { ok: false as const, message: check.message };

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin
      .from("binance_credentials")
      .upsert({ id: 1, api_key: apiKey, api_secret: secretKey }, { onConflict: "id" });
    if (error) return { ok: false as const, message: error.message };
    return { ok: true as const, message: "Binance API keys saved and verified." };
  });

export const listCoupons = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const { data } = await (context as any).supabase
      .from("coupons")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(200);
    return data ?? [];
  });

export const saveCoupon = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { code: string; percent: number; amount_off: number; max_uses: number }) => d)
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const code = data.code.trim().toUpperCase();
    if (!code) throw new Error("Coupon code is required");
    const { error } = await (context as any).supabase.from("coupons").upsert(
      {
        code,
        percent: Number(data.percent) || 0,
        amount_off: Number(data.amount_off) || 0,
        max_uses: Number(data.max_uses) || 0,
        is_active: true,
      },
      { onConflict: "code" },
    );
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const toggleCoupon = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; is_active: boolean }) => d)
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { error } = await (context as any).supabase
      .from("coupons")
      .update({ is_active: data.is_active })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/* ------------------------------------------------------- hero showcase items */

export const listHeroItems = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const { data } = await (context as any).supabase
      .from("hero_items")
      .select("*")
      .order("sort_order");
    return data ?? [];
  });

export const saveHeroItem = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (d: { id?: string; name: string; image_url?: string; accent?: string; sort_order?: number; is_active?: boolean }) => {
      const name = String(d.name ?? "").trim().slice(0, 60);
      if (!name) throw new Error("Name is required");
      return { ...d, name };
    },
  )
  .handler(async ({ data, context }) => {
    const sb = (context as any).supabase;
    await assertAdmin(context);
    const row = {
      name: data.name,
      image_url: data.image_url?.trim() || null,
      accent: data.accent || "primary",
      sort_order: data.sort_order ?? 0,
      is_active: data.is_active ?? true,
    };
    const { error } = data.id
      ? await sb.from("hero_items").update(row).eq("id", data.id)
      : await sb.from("hero_items").insert(row);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const deleteHeroItem = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => d)
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { error } = await (context as any).supabase.from("hero_items").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/* ------------------------------------------------------- image upload (storage) */

const UPLOAD_BUCKET = "public-images";
export const MAX_UPLOAD_BYTES = 3 * 1024 * 1024; // 3MB

export const uploadImage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { filename: string; dataUrl: string }) => {
    const m = /^data:(image\/(png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(d.dataUrl ?? "");
    if (!m) throw new Error("Only PNG / JPG / WEBP / GIF images can be uploaded");
    const base64 = m[3]!;
    const bytes = Math.floor((base64.length * 3) / 4);
    if (bytes > MAX_UPLOAD_BYTES) throw new Error("Image size must not exceed 3MB");
    return { contentType: m[1]!, base64, filename: String(d.filename ?? "image").slice(-60) };
  })
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const buckets = await supabaseAdmin.storage.listBuckets();
    if (!(buckets.data ?? []).some((b: any) => b.name === UPLOAD_BUCKET)) {
      await supabaseAdmin.storage.createBucket(UPLOAD_BUCKET, {
        public: true,
        fileSizeLimit: MAX_UPLOAD_BYTES,
      });
    }

    const ext = (data.filename.split(".").pop() ?? "").toLowerCase().replace(/[^a-z0-9]/g, "") || "png";
    const path = `${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}.${ext}`;
    const { publicImageUrl } = await import("@/lib/public-storage-url.server");
    const url = publicImageUrl(UPLOAD_BUCKET, path);
    const binary = Uint8Array.from(atob(data.base64), (c) => c.charCodeAt(0));

    const { error } = await supabaseAdmin.storage
      .from(UPLOAD_BUCKET)
      .upload(path, binary, { contentType: data.contentType, upsert: false });
    if (error) throw new Error(error.message);

    return { url };
  });

/* ------------------------------------------------- product icon utilities */

/**
 * Set the default product icon (plain emoji or Telegram Premium custom emoji)
 * and optionally push it onto products that have no icon of their own —
 * e.g. everything auto-listed from a supplier API.
 */
export const applyProductIcon = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (d: {
      emoji: string;
      custom_emoji_id?: string | null;
      scope: "default_only" | "missing" | "supplier" | "all";
    }) => d,
  )
  .handler(async ({ data, context }) => {
    const sb = (context as any).supabase;
    await assertAdmin(context);

    const glyph = (data.emoji || "📦").trim().slice(0, 8) || "📦";
    const customId = String(data.custom_emoji_id ?? "").trim();
    if (customId && !/^\d{8,}$/.test(customId)) throw new Error("Premium emoji ID must be numeric");

    const stored = customId ? `${customId}|${glyph}` : glyph;
    const { error: setErr } = await sb
      .from("bot_settings")
      .upsert({ key: "ui_icon_prod_icon_default", value: stored }, { onConflict: "key" });
    if (setErr) throw new Error(setErr.message);

    let updated = 0;
    if (data.scope !== "default_only") {
      let q = sb
        .from("products")
        .update({ emoji: glyph, telegram_custom_emoji_id: customId || null })
        .select("id");
      if (data.scope === "missing") q = q.is("telegram_custom_emoji_id", null);
      if (data.scope === "supplier") q = q.not("supplier_id", "is", null);
      const { data: rows, error } = await q;
      if (error) throw new Error(error.message);
      updated = rows?.length ?? 0;
      if (rows?.length) {
        // Clear old captures immediately, even for bulk removal; preparation is retryable.
        await sb.from("bot_settings").upsert(rows.map((row: { id: string }) => ({
          key: `site_product_icon_${row.id}`, value: customId ? JSON.stringify({ emojiId: customId }) : "",
        })), { onConflict: "key" });
        if (customId) {
          const { syncProductPremiumIcon } = await import("@/lib/product-premium-sync.server");
          for (const row of rows.slice(0, 8)) await syncProductPremiumIcon(row.id).catch(() => {});
        }
      }
    }

    return { ok: true, updated, value: stored };
  });

/* ------------------------------------------------- bot front-page ordering */

/** Every product the bot can sell — in-house + all supplier ones — with source. */
export const listBotProducts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const sb = (context as any).supabase;
    await assertAdmin(context);
    const [prods, sups, stock] = await Promise.all([
      sb
        .from("products")
        .select(
          "id,name,emoji,price,is_active,sort_order,featured_rank,supplier_id,supplier_external_id,supplier_stock,delivery_type,category_id",
        )
        .order("name"),
      sb.from("suppliers").select("id,name"),
      sb.rpc("stock_counts"),
    ]);
    const supplierNames: Record<string, string> = {};
    for (const s of sups.data ?? []) supplierNames[s.id] = s.name;
    const counts: Record<string, number> = {};
    for (const s of (stock.data ?? []) as any[]) counts[s.product_id] = Number(s.available ?? 0);

    const rows = (prods.data ?? []).map((p: any) => ({
      ...p,
      source: p.supplier_id ? (supplierNames[p.supplier_id] ?? "Supplier") : "In-house",
      is_supplier: Boolean(p.supplier_id),
      stock: p.supplier_id ? Number(p.supplier_stock ?? 0) : (counts[p.id] ?? 0),
    }));
    rows.sort((a: any, b: any) => {
      const ra = Number(a.featured_rank ?? 0) || Number.MAX_SAFE_INTEGER;
      const rb = Number(b.featured_rank ?? 0) || Number.MAX_SAFE_INTEGER;
      if (ra !== rb) return ra - rb;
      return String(a.name).localeCompare(String(b.name));
    });
    return rows;
  });

/** 0 = not pinned. 1,2,3… = position on the bot's first page. */
export const setFeaturedRank = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; featured_rank: number }) => d)
  .handler(async ({ data, context }) => {
    const sb = (context as any).supabase;
    await assertAdmin(context);
    const rank = Math.max(0, Math.min(999, Math.round(Number(data.featured_rank) || 0)));
    const { error } = await sb.from("products").update({ featured_rank: rank }).eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true, featured_rank: rank };
  });

/** Renumber pinned products to a clean 1..N sequence. */
export const normalizeFeatured = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const sb = (context as any).supabase;
    await assertAdmin(context);
    const { data: rows } = await sb
      .from("products")
      .select("id,name,featured_rank")
      .gt("featured_rank", 0)
      .order("featured_rank")
      .order("name");
    let i = 1;
    for (const r of rows ?? []) {
      if (Number(r.featured_rank) !== i) await sb.from("products").update({ featured_rank: i }).eq("id", r.id);
      i++;
    }
    return { ok: true, count: (rows ?? []).length };
  });

export const sendTestEmail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { to: string }) => d)
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const to = (data.to ?? "").trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
      return { ok: false, message: "Enter a valid email address" };
    }

    const sb = (context as any).supabase;
    const { data: rows } = await sb.from("bot_settings").select("key,value").in("key", ["bot_name"]);
    const siteName =
      (rows ?? []).find((r: any) => r.key === "bot_name")?.value?.trim() || "Qorix Store";

    const { sendResendEmail, getEmailBrand } = await import("@/lib/email/resend.server");
    const { logoUrl } = await getEmailBrand();
    const { testEmail } = await import("@/lib/email/templates");
    const tpl = testEmail({ siteName, logoUrl });

    const res = await sendResendEmail({
      to,
      subject: tpl.subject,
      html: tpl.html,
      text: tpl.text,
      tags: [{ name: "type", value: "test" }],
    });

    if (!res.ok) return { ok: false, message: res.error ?? "Send failed" };
    return { ok: true, message: `Test email sent to ${to}`, id: res.id ?? null };
  });

/* ------------------------------------------------------------ email config */

/** Render one email template with realistic sample data, for admin preview. */
export const previewEmailTemplate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => d)
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { getEmailBrand, siteBaseUrl } = await import("@/lib/email/resend.server");
    const { siteName, logoUrl } = await getEmailBrand();
    const origin = siteBaseUrl();
    const tpls = await import("@/lib/email/templates");

    let built: { subject: string; html: string; text: string };
    switch (data.id) {
      case "order_receipt":
        built = tpls.orderReceiptEmail({
          siteName,
          logoUrl,
          customerName: "Rahim Ahmed",
          orderNo: 1042,
          productName: "Netflix Premium — 1 Month (Private)",
          quantity: 2,
          total: 9.98,
          paymentMethod: "binance",
          txid: "9f31c4ab72e5",
          trackUrl: `${origin}/track?order=1042&email=rahim%40example.com`,
        });
        break;
      case "admin_new_order":
        built = tpls.adminNewOrderEmail({
          siteName,
          logoUrl,
          orderNo: 1042,
          productName: "Netflix Premium — 1 Month (Private)",
          quantity: 2,
          total: 9.98,
          customerName: "Rahim Ahmed",
          customerEmail: "rahim@example.com",
          paymentMethod: "usdt_bep20",
          txid: "9f31c4ab72e5",
          adminUrl: `${origin}/admin/orders`,
        });
        break;
      case "account_verify":
        built = tpls.accountVerifyEmail({
          siteName,
          logoUrl,
          name: "Rahim Ahmed",
          verifyUrl: `${origin}/auth?token=sample-confirmation-link`,
          reseller: true,
        });
        break;
      case "reseller_application":
        built = tpls.resellerApplicationReceivedEmail({
          siteName,
          logoUrl,
          name: "Rahim Ahmed",
          email: "rahim@example.com",
          channel: "website",
          docsUrl: `${origin}/reseller/docs`,
        });
        break;
      case "admin_reseller_application":
        built = tpls.adminNewResellerApplicationEmail({
          siteName,
          logoUrl,
          name: "Rahim Ahmed",
          email: "rahim@example.com",
          telegram: "@rahim",
          website: "https://rahimshop.com",
          channel: "both",
          monthlyVolume: "200-500 orders",
          message: "I run a Telegram shop and want to resell your catalogue.",
          adminUrl: `${origin}/admin/resellers`,
        });
        break;
      case "reseller_approved":
        built = tpls.resellerApprovedEmail({
          siteName,
          logoUrl,
          name: "Rahim Ahmed",
          panelUrl: `${origin}/reseller/panel`,
          apiDocsUrl: `${origin}/reseller/docs`,
          signInUrl: `${origin}/auth?token=sample-sign-in-link`,
          tempPassword: "Qx7-tempPass-42",
        });
        break;
      case "test":
        built = tpls.testEmail({ siteName, logoUrl });
        break;
      default:
        throw new Error("Unknown email template");
    }

    // The real emails attach the logo as an inline cid image; browsers cannot
    // load cid:, so the preview swaps in the same logo as a data URI.
    const { EMAIL_LOGO_BASE64 } = await import("@/lib/email/logo-data");
    const { EMAIL_LOGO_SRC } = await import("@/lib/email/resend.server");
    const html = built.html.split(EMAIL_LOGO_SRC).join(`data:image/png;base64,${EMAIL_LOGO_BASE64}`);

    return { id: data.id, subject: built.subject, html, text: built.text };

  });


export const getEmailStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const { getEmailConfig } = await import("@/lib/email/resend.server");
    const cfg = await getEmailConfig();
    return {
      apiKeyConfigured: cfg.apiKeyConfigured,
      from: cfg.from,
      fromName: cfg.fromName,
      fromAddress: cfg.fromAddress,
      replyTo: cfg.replyTo,
      notifyEmail: cfg.notifyEmail,
      toggles: cfg.toggles,
    };
  });

/* --------------------------------------------------------- support tickets */

export const listSupportTickets = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const sb = (context as any).supabase;
    const { data, error } = await sb
      .from("support_tickets")
      .select("*")
      .order("updated_at", { ascending: false })
      .limit(100);
    if (error) throw new Error(error.message);
    return data ?? [];
  });

export const getSupportThread = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => d)
  .handler(async ({ context, data }) => {
    await assertAdmin(context);
    const sb = (context as any).supabase;
    await sb.from("support_tickets").update({ unread_admin: 0 }).eq("id", data.id);
    const [{ data: ticket }, { data: messages }] = await Promise.all([
      sb.from("support_tickets").select("*").eq("id", data.id).maybeSingle(),
      sb.from("support_messages").select("*").eq("ticket_id", data.id).order("created_at", { ascending: true }),
    ]);
    return { ticket, messages: messages ?? [] };
  });

export const replySupportTicket = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; body: string }) => d)
  .handler(async ({ context, data }) => {
    await assertAdmin(context);
    const body = String(data.body ?? "").trim();
    if (!body) throw new Error("Message is empty");
    const { postTicketReply } = await import("@/lib/bot/engine.server");
    await postTicketReply(data.id, "admin", body, "Support");
    return { ok: true };
  });

export const closeSupportTicket = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; status: "open" | "closed" }) => d)
  .handler(async ({ context, data }) => {
    await assertAdmin(context);
    const { setTicketStatus } = await import("@/lib/bot/engine.server");
    await setTicketStatus(data.id, data.status, "admin");
    return { ok: true };
  });

/** Number of orders still waiting on admin action (used for the sidebar alert dot). */
export const countPendingOrders = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const { count, error } = await (context as any).supabase
      .from("orders")
      .select("id", { count: "exact", head: true })
      .in("status", ["pending", "awaiting_payment"]);
    if (error) throw new Error(error.message);
    return { count: count ?? 0 };
  });

/** Support tickets waiting on an admin reply (sidebar badge + dashboard alert). */
export const countUnreadTickets = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const sb = (context as any).supabase;
    const [unread, open] = await Promise.all([
      // Badge counts only OPEN tickets with unread messages; closed tickets never nag.
      sb.from("support_tickets").select("id", { count: "exact", head: true }).gt("unread_admin", 0).eq("status", "open"),
      sb.from("support_tickets").select("id", { count: "exact", head: true }).eq("status", "open"),
    ]);
    if (unread.error) throw new Error(unread.error.message);
    if (open.error) throw new Error(open.error.message);
    return { count: unread.count ?? 0, open: open.count ?? 0 };
  });


// ── Supplier review queue (quarantine) ───────────────────────────────────────

/** Items waiting for an admin decision: brand-new or supplier-id-rotated. */
export const listReviewQueue = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { status?: string } | undefined) => d ?? {})
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const sb = (context as any).supabase;
    const { data: rows, error } = await sb
      .from("supplier_review_queue")
      .select("*")
      .eq("status", data.status || "pending")
      .order("created_at", { ascending: false })
      .limit(500);
    if (error) {
      if (/schema cache|does not exist/i.test(error.message ?? "")) return [] as any[];
      throw new Error(error.message);
    }
    const { data: sups } = await sb.from("suppliers").select("id,name");
    const names = new Map<string, string>((sups ?? []).map((s: any) => [s.id, s.name]));
    // Attach the live supplier item so the admin can view it and see its On/Off state.
    const extIds = Array.from(new Set((rows ?? []).map((r: any) => String(r.external_id))));
    const spMap = new Map<string, any>();
    for (let i = 0; i < extIds.length; i += 200) {
      const { data: sp } = await sb
        .from("supplier_products")
        .select("supplier_id,external_id,is_listed,description,raw,cost_price,stock")
        .in("external_id", extIds.slice(i, i + 200));
      for (const s of sp ?? []) spMap.set(`${s.supplier_id}:${s.external_id}`, s);
    }
    const { detailsFromRaw } = await import("@/lib/suppliers/api.server");
    return (rows ?? []).map((r: any) => {
      const sp = spMap.get(`${r.supplier_id}:${r.external_id}`);
      let d: any = {};
      try {
        d = sp ? detailsFromRaw(sp.raw) : {};
      } catch {
        d = {};
      }
      return {
        ...r,
        snapshot: undefined,
        supplier_name: names.get(r.supplier_id) ?? "—",
        is_listed: Boolean(sp?.is_listed),
        available: Boolean(sp),
        description: d.description ?? sp?.description ?? null,
        image_url: d.image_url ?? null,
        delivery_time: d.delivery_time ?? null,
        stock: sp ? Number(sp.stock ?? 0) : r.stock,
      };
    });
  });

/**
 * New-item alerts: turn items on / off (same switch as Products + Supplier
 * catalogue) or just mark them as seen. Legacy approve/reject still accepted.
 */
export const decideReviewItems = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (d: {
      ids: string[];
      action: "on" | "off" | "seen" | "approve" | "reject";
      category_id?: string | null;
    }) => d,
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const sb = (context as any).supabase;
    const ids = (data.ids ?? []).filter(Boolean);
    const empty = { ok: true, approved: 0, rejected: 0, turnedOff: 0, seen: 0, failed: [] as string[] };
    if (!ids.length) return empty;
    const { approveReviewItems, rejectReviewItems, turnOffReviewItems, markReviewSeen } = await import(
      "@/lib/suppliers/review.server"
    );
    if (data.action === "on" || data.action === "approve") {
      const res = await approveReviewItems(sb, ids, data.category_id);
      return { ...empty, approved: res.approved, failed: res.failed };
    }
    if (data.action === "off") {
      const res = await turnOffReviewItems(sb, ids);
      return { ...empty, turnedOff: res.turnedOff };
    }
    if (data.action === "seen") {
      const res = await markReviewSeen(sb, ids);
      return { ...empty, seen: res.seen };
    }
    const res = await rejectReviewItems(sb, ids);
    return { ...empty, rejected: res.rejected };
  });

/** Pending review count for the admin badge. */
export const countReviewQueue = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const { count, error } = await (context as any).supabase
      .from("supplier_review_queue")
      .select("id", { count: "exact", head: true })
      .eq("status", "pending");
    if (error) return { count: 0 };
    return { count: count ?? 0 };
  });

// ── Visibility alerts (an Off product reached a customer surface) ────────────

export const listVisibilityAlerts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const { data, error } = await (context as any).supabase
      .from("visibility_alerts")
      .select("*")
      .eq("resolved", false)
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) return [] as any[];
    return data ?? [];
  });

export const dismissVisibilityAlerts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { ids?: string[] } | undefined) => d ?? {})
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const sb = (context as any).supabase;
    let q = sb.from("visibility_alerts").update({ resolved: true }).eq("resolved", false);
    if (data.ids?.length) q = q.in("id", data.ids);
    const { error } = await q;
    if (error) throw new Error(error.message);
    return { ok: true };
  });


/** Manual product stock: qty=null => unlimited, number => exact count that each order reduces. */
export const setManualStock = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { product_id: string; qty: number | null }) => d)
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as any;
    const limited = data.qty != null && Number.isFinite(Number(data.qty));
    const { error } = await db.from("products").update({ manual_stock_limited: limited }).eq("id", data.product_id);
    if (error) throw new Error(error.message);
    if (limited) {
      const { error: e2 } = await db.rpc("set_manual_stock", { _pid: data.product_id, _qty: Math.max(0, Math.floor(Number(data.qty))) });
      if (e2) throw new Error(e2.message);
    }
    return { ok: true };
  });


/** Admin: check an OxaPay merchant key (typed or saved). Never returns the key. */
export const testOxapay = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { apiKey?: string }) => ({ apiKey: String(d?.apiKey ?? "").trim().slice(0, 300) }))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    let key = data.apiKey;
    if (!key) {
      const { data: row } = await (context as any).supabase
        .from("bot_settings").select("value").eq("key", "oxapay_api_key").maybeSingle();
      key = String(row?.value ?? process.env["OXAPAY_MERCHANT_KEY"] ?? "").trim();
    }
    const { oxapayTest } = await import("@/lib/oxapay.server");
    return oxapayTest(key);
  });

/** Admin: check a PayKori API key (typed or saved) by creating a ৳10 test link. */
export const testPaykori = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { apiKey?: string }) => ({ apiKey: String(d?.apiKey ?? "").trim().slice(0, 300) }))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    let key = data.apiKey;
    if (!key) {
      const { data: row } = await (context as any).supabase
        .from("bot_settings").select("value").eq("key", "paykori_api_key").maybeSingle();
      key = String(row?.value ?? process.env["PAYKORI_API_KEY"] ?? "").trim();
    }
    const { paykoriTest } = await import("@/lib/paykori.server");
    const { resolveSiteOrigin } = await import("@/lib/site-url");
    return paykoriTest(key, resolveSiteOrigin());
  });

/* ---------- Binance: live transactions + website TXID verification ---------- */
export const listBinanceTransactions = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { days?: number }) => ({ days: Number(d?.days ?? 7) || 7 }))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    // Short per-isolate cache so repeated opens/refreshes don't wait on Binance each time.
    const g = globalThis as any;
    g.__binanceTxCache ??= new Map<number, { at: number; value: any }>();
    const { listBinanceActivity } = await import("@/lib/binance.server");
    const hit = g.__binanceTxCache.get(data.days);
    if (hit && Date.now() - hit.at < 15_000) return hit.value as Awaited<ReturnType<typeof listBinanceActivity>>;
    const value = await listBinanceActivity(data.days);
    if (value?.ok) g.__binanceTxCache.set(data.days, { at: Date.now(), value });
    return value;
  });

/** Bybit / EPS / OxaPay payments recorded by the shop: bot deposits/checkouts + website orders. Read-only. */
export const listGatewayPayments = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { gateway: "bybit" | "eps" | "oxapay"; days?: number }) => ({
    gateway: d?.gateway === "eps" ? ("eps" as const) : d?.gateway === "oxapay" ? ("oxapay" as const) : ("bybit" as const),
    days: Math.min(90, Math.max(1, Number(d?.days ?? 7) || 7)),
  }))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const since = new Date(Date.now() - data.days * 86400_000).toISOString();
    const sb = supabaseAdmin as any;
    const [dep, ord] = await Promise.all([
      sb.from("binance_deposits").select("id,telegram_id,kind,network,amount_usdt,status,tx_id,created_at,expires_at,meta")
        .eq("kind", data.gateway).gte("created_at", since).order("created_at", { ascending: false }).limit(1000),
      sb.from("orders").select("id,order_no,source,customer_email,customer_name,telegram_id,product_name,quantity,total,status,txid,payment_method,created_at,expires_at,meta")
        .ilike("payment_method", data.gateway === "eps" ? "eps%" : data.gateway === "oxapay" ? "oxapay%" : "bybit%").neq("source", "telegram")
        .gte("created_at", since).order("created_at", { ascending: false }).limit(1000),
    ]);
    if (dep.error || ord.error) return { ok: false as const, error: "Could not load payments." };
    const rows = [
      ...(dep.data ?? []).map((d: any) => ({
        key: `d-${d.id}`, source: "Telegram bot", ref: `D-${d.id}`,
        who: d.telegram_id ? String(d.telegram_id) : "—",
        what: d.meta?.order_id ? "Order checkout" : "Wallet deposit",
        method: d.network ? String(d.network).toUpperCase() : null,
        amount: Number(d.amount_usdt ?? 0), status: d.status === "pending" && !paymentAttemptOpen(d) ? "expired" : String(d.status), tx: d.tx_id ?? null, time: d.created_at,
        lastCheck: data.gateway === "eps" ? readEpsLastCheck(d.meta) : null,
        canRecheck: data.gateway === "eps" && paymentAttemptOpen(d),
      })),
      ...(ord.data ?? []).map((o: any) => ({
        key: `o-${o.id}`, source: o.source === "reseller" ? "Reseller" : "Website", ref: `#${o.order_no ?? o.id}`,
        who: o.customer_email || o.customer_name || "—",
        what: `${o.product_name ?? "Order"} ×${o.quantity ?? 1}`,
        method: String(o.payment_method).replace(/^(eps|oxapay)_?/, "").toUpperCase() || null,
        amount: Number(o.total ?? 0), status: String(o.status), tx: o.txid ?? null, time: o.created_at,
        lastCheck: data.gateway === "eps" ? readEpsLastCheck(o.meta) : null,
        canRecheck: data.gateway === "eps" && paymentAttemptOpen(o),
      })),
    ].sort((a, b) => String(b.time).localeCompare(String(a.time)));
    return { ok: true as const, rows };
  });

export const recheckOrderBinance = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => ({ id: String(d.id) }))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { verifyWebsiteOrderTxid } = await import("@/lib/website-binance-verify.server");
    const { keepAlive } = await import("@/lib/bg.server");
    return keepAlive(verifyWebsiteOrderTxid(data.id));
  });

/** Cost per unit saved on the order at purchase time; falls back to the current cost for older orders. Unknown cost = 0. */
function unitCostOf(o: any, costMap: Record<string, number>): number {
  const saved = o?.meta?.unit_cost;
  if (saved != null && Number.isFinite(Number(saved))) return Number(saved);
  return o?.product_id ? (costMap[o.product_id] ?? 0) : 0;
}

/* ------------------------------------------------------- live update channel */

export const sendLiveUpdateTest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { kind: "purchase" | "topup" | "member" }) => d)
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { sendLiveTestPost } = await import("@/lib/live-update.server");
    return sendLiveTestPost(data.kind);
  });

/** Sidebar badges: reseller applications awaiting approval, pending manual payments, open gateway deposits. */
export const countPendingApprovals = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const sb = (context as any).supabase;
    const since = new Date(Date.now() - 30 * 60 * 1000).toISOString();
    const [apps, pays, deps, refs] = await Promise.all([
      sb.from("reseller_applications").select("id", { count: "exact", head: true }).eq("status", "pending"),
      sb.from("payment_requests").select("id", { count: "exact", head: true }).eq("status", "pending"),
      sb.from("binance_deposits").select("id", { count: "exact", head: true }).eq("status", "pending").gte("created_at", since),
      sb.from("referral_reward_requests").select("id", { count: "exact", head: true }).eq("status", "pending"),
    ]);
    return { resellers: apps.count ?? 0, payments: pays.count ?? 0, gateways: deps.count ?? 0, referralRequests: refs.count ?? 0 };
  });

/* --------------------------------------------------- referral commissions */

const REFCOMM_PAGE = 25;

/** Admin view of every referral commission: who referred whom, the profit it came from and what was paid. */
export const listReferralCommissions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { q?: string; status?: string; page?: number }) => ({
    q: String(d.q ?? "").trim().slice(0, 60),
    status: ["all", "credited", "reversed", "skipped"].includes(String(d.status ?? "all"))
      ? String(d.status ?? "all")
      : "all",
    page: Math.max(0, Math.min(200, Math.floor(Number(d.page ?? 0)) || 0)),
  }))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const sb = (context as any).supabase;
    const from = data.page * REFCOMM_PAGE;

    let query = sb
      .from("referral_commissions")
      .select(
        "id, order_id, order_no, channel, referrer_user_id, referrer_telegram_id, buyer_user_id, buyer_telegram_id, percent, amount, wallet_amount, admin_profit, product_name, status, reason, reversed_amount, created_at, reversed_at, orders(product_name)",
        { count: "exact" },
      )
      .order("created_at", { ascending: false })
      .order("id", { ascending: false });

    if (data.status !== "all") query = query.eq("status", data.status);
    if (data.q) {
      const term = data.q.replace(/[,()]/g, "");
      query = /^\d+$/.test(term)
        ? query.or(`referrer_telegram_id.eq.${term},buyer_telegram_id.eq.${term},order_no.eq.${term}`)
        : query.ilike("product_name", `%${term}%`);
    }

    const [pageRes, credited, reversed, skipped] = await Promise.all([
      query.range(from, from + REFCOMM_PAGE - 1),
      sb.from("referral_commissions").select("id", { count: "exact", head: true }).eq("status", "credited"),
      sb.from("referral_commissions").select("id", { count: "exact", head: true }).eq("status", "reversed"),
      sb.from("referral_commissions").select("id", { count: "exact", head: true }).eq("status", "skipped"),
    ]);
    if (pageRes.error) throw new Error("Could not load referral commissions.");

    const rows = (pageRes.data ?? []) as any[];
    const telegramIds = Array.from(
      new Set(rows.flatMap((r) => [r.referrer_telegram_id, r.buyer_telegram_id]).filter((v: any) => v != null && Number(v) > 0)),
    );
    const profileIds = Array.from(
      new Set(rows.flatMap((r) => [r.referrer_user_id, r.buyer_user_id]).filter(Boolean)),
    );

    const [bots, people] = await Promise.all([
      telegramIds.length
        ? sb.from("bot_users").select("telegram_id, username, first_name").in("telegram_id", telegramIds.slice(0, 100))
        : Promise.resolve({ data: [] as any[] }),
      profileIds.length
        ? sb.from("profiles").select("id, full_name, email").in("id", profileIds.slice(0, 100))
        : Promise.resolve({ data: [] as any[] }),
    ]);

    const botMap: Record<string, string> = {};
    for (const b of (bots.data ?? []) as any[]) {
      botMap[String(b.telegram_id)] = b.username ? `@${b.username}` : String(b.first_name || b.telegram_id);
    }
    const personMap: Record<string, string> = {};
    for (const p of (people.data ?? []) as any[]) {
      personMap[String(p.id)] = p.full_name || p.email || String(p.id).slice(0, 8);
    }
    const label = (userId: any, telegramId: any) =>
      (userId && personMap[String(userId)]) ||
      (telegramId != null && botMap[String(telegramId)]) ||
      "—";

    return {
      rows: rows.map((r) => ({
        ...r,
        product_name: r.product_name ?? r.orders?.product_name ?? null,
        referrer_label: label(r.referrer_user_id, r.referrer_telegram_id),
        buyer_label: label(r.buyer_user_id, r.buyer_telegram_id),
      })),
      total: pageRes.count ?? rows.length,
      page: data.page,
      pageSize: REFCOMM_PAGE,
      stats: { credited: credited.count ?? 0, reversed: reversed.count ?? 0, skipped: skipped.count ?? 0 },
    };
  });
