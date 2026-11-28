import { notifyRoute } from "@/lib/telegram-notify-routes";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Button } from "@/lib/telegram.server";


import {
  PRODUCT_LIST_EMOJI_KEYS,
  buildProductListMarkdown,
  buildProductListHtml,
  defaultProductListCopy,
  selectListProducts,
  type ProductListMode,
  type ProductListCopy,
  productListSettingKey,
  productListBatch,
  PRODUCT_LIST_BATCH_SIZE,
  type ListProduct,
  type ProductListSnapshot,
  buildProductListButton,
} from "@/lib/product-list";

async function allRows(table: string, columns: string, configure: (q: any) => any = q => q) {
  const rows: any[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await configure((supabaseAdmin as any).from(table).select(columns)).range(offset,offset+999);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if ((data ?? []).length < 1000) return rows;
  }
}
async function loadSettings() {
  const data = await allRows("bot_settings","key,value",q=>q.order("key"));
  const s: Record<string, string> = {};
  for (const r of (data ?? []) as any[]) s[r.key] = r.value ?? "";
  return s;
}

export async function buildProductList(requestedOffset = 0, mode: ProductListMode = "all", categoryId?: string, ids: string[] = [], copy?: ProductListCopy) {
  const db = supabaseAdmin as any;
  const [s, prods] = await Promise.all([
    loadSettings(),
    allRows("products", "id,name,price,emoji,telegram_custom_emoji_id,featured_rank,sort_order,supplier_id,supplier_stock,category_id", q => q.eq("is_active",true).is("owner_reseller_id",null).order("sort_order").order("id")),
  ]);
  const { onlyEnabledSupplierProducts } = await import("@/lib/suppliers/visibility-guard.server");
  const visibleProducts = await onlyEnabledSupplierProducts(db, prods);
  const memberships = await allRows("product_categories","product_id,category_id",q=>q.order("product_id").order("category_id"));
  const catalogueRows = visibleProducts.map((p: any) => ({ ...p, categoryIds: (memberships ?? []).filter((m: any) => m.product_id === p.id).map((m: any) => m.category_id) }));
  const rows = selectListProducts<any>(catalogueRows, mode, categoryId, ids);
  const inhouseIds = rows.filter((p) => !p.supplier_id).map((p) => p.id);
  const inhouseStock = new Map<string, number>();
  if (inhouseIds.length) {
    const { data: counts } = await db.rpc("stock_counts", { _product_ids: inhouseIds });
    for (const c of (counts ?? []) as any[]) inhouseStock.set(c.product_id, Number(c.available ?? 0));
  }
  // Only products that are actually in stock: supplier rows by supplier_stock, in-house by stock_counters.
  const products: ListProduct[] = rows
    .filter((p) => mode !== "all" || (p.supplier_id ? Number(p.supplier_stock ?? 0) > 0 : (inhouseStock.get(p.id) ?? 0) > 0))
    .map((p) => ({
      name: p.name,
      price: Number(p.price ?? 0),
      emoji: p.emoji,
      custom_emoji_id: p.telegram_custom_emoji_id,
    }));
  const emojis: Record<string, string> = {};
  for (const k of PRODUCT_LIST_EMOJI_KEYS) emojis[k.key] = s[productListSettingKey(k.key)] ?? "";
  const modeTitle = String(s[productListSettingKey(`title_${mode}`)] ?? "").trim();
  if (modeTitle) emojis["title"] = modeTitle;
  const botUsername = s["bot_username"] ?? "";
  const storeName = s["store_name"] || s["shop_name"] || "QORIX";
  const batch = productListBatch(products, requestedOffset);
  const finalCopy = copy ?? defaultProductListCopy(mode, storeName);
  const markdown = buildProductListMarkdown({ storeName, botUsername, products: batch.products, emojis, copy: finalCopy });
  const groups = productListGroups(s);
  return { markdown, ...batch, botUsername, storeName, emojis, groups, copy: finalCopy };
}

function productListGroups(s: Record<string, string>) {
  return [
    ...new Set(
      Object.entries(s)
        .filter(([k]) => k === "announce_chat_id" || k === "announce_chat_inhouse" || k.startsWith("announce_chat_supplier:"))
        .map(([, v]) => String(v ?? "").trim())
        .filter(Boolean),
    ),
  ];
}

export async function sendProductList(snapshot: ProductListSnapshot, adminId: string, requestId: string) {
  if (snapshot.products.length > PRODUCT_LIST_BATCH_SIZE) throw new Error("Product list batch is too large");
  if (!snapshot.products.length) throw new Error("No active products to list");
  const text = buildProductListHtml(snapshot);
  const button = buildProductListButton(snapshot);
  const keyboard: Button[][] | undefined = button ? [[button]] : undefined;
  return queueRichCatalogueNotice({ text, keyboard, adminId, requestId, title: snapshot.copy?.title ?? "Product list" });
}

/** The existing service-only RPC snapshots ALL reachable users and configured groups atomically. */
export async function queueRichCatalogueNotice(input: {
  text: string; keyboard: Button[][] | undefined; adminId: string; requestId: string; title: string;
  kind?: "product_list" | "bulk_discount";
}) {
  if (new TextEncoder().encode(input.text).length > 32768) throw new Error("This notice is too long. Shorten the text or select fewer products.");
  const settings = await loadSettings();
  const route = notifyRoute(settings, input.kind ?? "product_list");
  const groups = (route.configured ? route.groups : productListGroups(settings)).filter(g => /^-\d+$/.test(g));
  // Same notice content within a 2-minute window maps to one event key, so a
  // repeated Send (new tab / regenerate) never posts the list twice.
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${input.kind ?? "product_list"}|${input.text}`));
  const hash = Array.from(new Uint8Array(digest).slice(0, 12), b => b.toString(16).padStart(2, "0")).join("");
  const bucket = Math.floor(Date.now() / 120_000);
  const { data, error } = await (supabaseAdmin as any).rpc("enqueue_product_list_routed", {
    _event_key: `broadcast:product-list:${input.adminId}:${hash}:${bucket}`,
    _message: { kind: "product_list", text: input.text, keyboard: input.keyboard, admin_id: input.adminId, title: input.title },
    _groups: groups.map(Number),
    _include_users: route.configured ? route.dm : true,
  });
  if (error || !data?.id) throw new Error(error?.message ?? "Could not queue catalogue notice");
  return data as { id: string; total: number };
}

export async function productListOptions() {
  const db = supabaseAdmin as any;
  const [categories, products, suppliers, memberships, settings] = await Promise.all([
    db.from("categories").select("id,name").eq("is_active",true).order("sort_order").limit(1000),
    allRows("products","id,name,price,emoji,supplier_id,category_id",q=>q.eq("is_active",true).is("owner_reseller_id",null).order("sort_order").order("id")),
    db.from("suppliers").select("id,name").order("name").limit(1000),
    allRows("product_categories","product_id,category_id",q=>q.order("product_id").order("category_id")), loadSettings(),
  ]);
  for (const r of [categories,suppliers]) if (r.error) throw new Error(r.error.message);
  const { onlyEnabledSupplierProducts } = await import("@/lib/suppliers/visibility-guard.server");
  const visibleProducts = await onlyEnabledSupplierProducts(db, products);
  let savedCopy = null;
  try { savedCopy = Object.fromEntries(["all","category","selected","new"].map(mode => [mode, JSON.parse(settings[`product_list_copy_${mode}`] || "null")])); } catch {}
  const emojis = Object.fromEntries(PRODUCT_LIST_EMOJI_KEYS.map(k => [k.key, settings[productListSettingKey(k.key)] ?? ""]));
  return { categories: categories.data ?? [], products: visibleProducts.map((p: any) => ({...p,categoryIds: memberships.filter((m: any) => m.product_id === p.id).map((m: any) => m.category_id)})), suppliers: suppliers.data ?? [], emojis, savedCopy };
}
