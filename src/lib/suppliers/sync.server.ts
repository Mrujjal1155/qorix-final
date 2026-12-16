/**
 * Supplier catalogue sync core.
 *
 * Shared by the admin "Sync catalogue" button and the automatic background
 * sync. It records every new supplier product / restock into an alert feed
 * (bot_settings key `supplier_alerts`) so the admin bell can show them, and
 * posts BACK IN STOCK cards to the Telegram channel for listed products.
 */
import { shouldSyncSupplierItem } from "./sync-scope";
import {
  supplierProducts,
  sellPrice,
  supplierFlash,
  supplierDeliveryType,
  type SupplierRow,
} from "./api.server";
import { existingProductSyncPatch } from "./sync-patch";
import { missingStockPlan, parseMissingLedger } from "./missing-grace";
import { supplierInputFields } from "./customer-inputs";
import type { ReviewInput } from "./review.server";

export type SupplierAlert = {
  id: string;
  at: string;
  kind: "new" | "restock";
  supplier: string;
  supplier_id: string;
  product: string;
  qty: number;
  listed: boolean;
};

const ALERTS_KEY = "supplier_alerts";
const MAX_ALERTS = 60;

async function adminDb() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as any;
}

async function readAllSupplierRows(sb: any, table: "supplier_products" | "products", supplierId: string) {
  const rows: any[] = [];
  const pageSize = 1000;
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await sb
      .from(table)
      .select("*")
      .eq("supplier_id", supplierId)
      .range(from, from + pageSize - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if ((data ?? []).length < pageSize) return rows;
  }
}

export async function readAlerts(): Promise<SupplierAlert[]> {
  const db = await adminDb();
  const { data } = await db.from("bot_settings").select("value").eq("key", ALERTS_KEY).maybeSingle();
  try {
    const parsed = JSON.parse(data?.value || "[]");
    return Array.isArray(parsed) ? (parsed as SupplierAlert[]) : [];
  } catch {
    return [];
  }
}

async function writeAlerts(alerts: SupplierAlert[], client?: any) {
  const db = client ?? (await adminDb());
  await db
    .from("bot_settings")
    .upsert({ key: ALERTS_KEY, value: JSON.stringify(alerts.slice(0, MAX_ALERTS)) }, { onConflict: "key" });
}

export async function pushAlerts(items: SupplierAlert[], client?: any) {
  if (!items.length) return;
  const db = client ?? (await adminDb());
  const { data } = await db.from("bot_settings").select("value").eq("key", ALERTS_KEY).maybeSingle();
  let current: SupplierAlert[] = [];
  try {
    const parsed = JSON.parse(data?.value || "[]");
    if (Array.isArray(parsed)) current = parsed as SupplierAlert[];
  } catch {
    current = [];
  }
  const merged = new Map<string, SupplierAlert>();
  for (const item of [...items, ...current]) if (!merged.has(item.id)) merged.set(item.id, item);
  await writeAlerts(Array.from(merged.values()), db);
}

export async function clearAlerts() {
  await writeAlerts([]);
}

/* ----------------------------------------------- notification queue + log */

type NotifyBase = {
  event_id: string;
  product_id: string;
  channel_sent?: boolean;
  dm_cursor?: number;
  /** Failed attempts so far — drives the backoff below. */
  tries?: number;
  /** Epoch ms before which this card must not be retried. */
  next_at?: number;
  /** Epoch ms the event was detected — anything older than STALE_MS is dropped. */
  at?: number;
};

type NotifyItem =
  | ({ t: "restock"; qty: number } & NotifyBase)
  | ({ t: "low"; stock: number } & NotifyBase)
  | ({ t: "new" } & NotifyBase)
  | ({ t: "still"; stock: number } & NotifyBase)
  | ({ t: "price"; old_price: number; new_price: number } & NotifyBase)
  | ({ t: "flash" | "flash_end"; old_price: number; new_price: number } & NotifyBase);

const QUEUE_PREFIX = "supplier_notify_queue:";
const NOTIFY_LOG_KEY = "supplier_notify_log";
const STATS_KEY = "supplier_sync_stats";
const CUTOVER_KEY = "supplier_alert_cutover_at";
/** Per product+kind announcement cooldown, kills the 0→N→0 catalogue churn. */
const RECENT_KEY = "supplier_notify_recent";
/**
 * A queued card older than this is no longer "live" — drop it silently.
 * Kept generous: a card that is still waiting for its turn (budget, backoff,
 * partial DM fan-out) must never be thrown away as "history" while it is
 * actively being delivered. Only genuinely abandoned cards expire.
 */
const STALE_MS = 30 * 60_000;
/** Absolute ceiling — nothing is ever announced later than this, in any state. */
const HARD_STALE_MS = 2 * 60 * 60_000;
/**
 * Telegram work is bounded per run so a single invocation can never exceed the
 * Cloudflare subrequest/CPU budget — that is what used to kill the whole run
 * (queues stayed full for hours and no card was ever delivered).
 * Worst case per run: CARDS_PER_RUN * (1 channel post + DM_PER_RUN DMs).
 */
const CARDS_PER_RUN = 8;
/** Hard cap for one card's channel post + bot chat post. 25s because large
 * product banners need longer than 9s to upload; the photo path falls back to
 * text-only well before this anyway. */
const CARD_TIMEOUT_MS = 18_000;
/** Wall-clock budget for one delivery run (scheduler cuts us off at ~28s). */
const DRAIN_BUDGET_MS = 22_000;
/** Hard cap for one tick's Telegram drain so stock polling always gets its turn. */

/** Give up (and log) after this many failed attempts for one event. */
const MAX_TRIES = 8;

/**
 * How much catalogue work one worker invocation may take on. Reading every
 * supplier in a single run exceeded the platform budget and the run died before
 * writing anything; a slice per tick keeps each run small and every supplier
 * still refreshes within a few ticks.
 */
const SUPPLIERS_PER_RUN = 2;
/** A supplier that does not answer in this time is skipped for this run. */
const SUPPLIER_TIMEOUT_MS = 12_000;
/** Push-webhook registration is verified this often, not on every tick. */
const WEBHOOK_CHECK_MS = 10 * 60_000;
/** Supplier announcements are polled this often. */


async function readJsonSetting(sb: any, key: string): Promise<any[]> {
  const { data } = await sb.from("bot_settings").select("value").eq("key", key).maybeSingle();
  try {
    const parsed = JSON.parse((data as any)?.value || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeJsonSetting(sb: any, key: string, value: any[]) {
  const { error } = await sb.from("bot_settings").upsert({ key, value: JSON.stringify(value) }, { onConflict: "key" });
  if (error) throw new Error(`Could not save notification queue: ${error.message}`);
}

async function writeJsonValue(sb: any, key: string, value: unknown) {
  await sb.from("bot_settings").upsert({ key, value: JSON.stringify(value) }, { onConflict: "key" });
}

/**
 * Simple time gate stored in the database, so it survives worker restarts and
 * deployments: returns true (and stamps "now") only when `everyMs` has passed
 * since the last time this key was due.
 */
async function dueEvery(sb: any, key: string, everyMs: number): Promise<boolean> {
  const { data } = await sb.from("bot_settings").select("value").eq("key", key).maybeSingle();
  const last = Date.parse(String((data as any)?.value ?? ""));
  if (Number.isFinite(last) && Date.now() - last < everyMs) return false;
  await sb.from("bot_settings").upsert({ key, value: new Date().toISOString() }, { onConflict: "key" });
  return true;
}

async function appendLog(sb: any, entries: any[]) {
  if (!entries.length) return;
  const prev = await readJsonSetting(sb, NOTIFY_LOG_KEY);
  await writeJsonSetting(sb, NOTIFY_LOG_KEY, [...entries.reverse(), ...prev].slice(0, 60));
}

/**
 * Append pending alerts for one supplier, de-duplicated per event id AND
 * against the delivery ledger. Every supplier goes through this same path, so
 * an event that was already announced (channel + bot) can never be queued a
 * second time — even when a later run still sees the old snapshot because the
 * catalogue write was cut short.
 */
async function enqueueNotifications(sb: any, supplierId: string, items: NotifyItem[]) {
  if (!items.length) return;
  const productIds = Array.from(new Set(items.map((it) => it.product_id)));
  const active = new Set<string>();
  for (let i = 0; i < productIds.length; i += 200) {
    const { data } = await sb
      .from("products")
      .select("id,is_active")
      .in("id", productIds.slice(i, i + 200));
    for (const row of data ?? []) if ((row as any).is_active !== false) active.add(String((row as any).id));
  }
  items = items.filter((it) => active.has(it.product_id));
  for (const item of items) {
    const hasPrice = item.t === "price" || item.t === "flash" || item.t === "flash_end";
    const { error } = await sb.rpc("enqueue_stock_notification", {
      _event_key: item.event_id,
      _product_id: item.product_id,
      _kind: item.t === "low" && Number((item as any).stock ?? 0) <= 0 ? "out" : item.t,
      _source: supplierId === MANUAL_QUEUE_ID ? "manual" : `supplier:${supplierId}`,
      _added_qty: item.t === "restock" ? item.qty : 0,
      _stock: item.t === "low" || item.t === "still" ? item.stock : 0,
      _old_price: hasPrice ? (item as any).old_price : null,
      _new_price: hasPrice ? (item as any).new_price : null,
    });
    if (error) throw new Error(`Could not enqueue stock notification: ${error.message}`);
  }
}

/** Queue id used for in-house (manually uploaded) stock alerts. */
const MANUAL_QUEUE_ID = "manual";

/**
 * Admin uploaded stock by hand → announce it through the exact same durable
 * queue the supplier sync uses, so the restock card (added qty + new total)
 * is retried until Telegram accepts it instead of dying with the request.
 */
export async function enqueueManualRestock(sb: any, productId: string, qty: number, actionId: string = crypto.randomUUID()) {
  if (!productId || qty <= 0) return;
  await enqueueNotifications(sb, MANUAL_QUEUE_ID, [
    {
      t: "restock",
      qty,
      product_id: productId,
      event_id: `restock:manual:${productId}:${actionId}`,
      at: Date.now(),
    } as NotifyItem,
  ]);
  // Queue is durable. Dedicated scheduled delivery runs every 15 seconds;
  // never hold the stock upload request hostage to a slow Telegram response.
}

/** A product becoming customer-visible uses the same durable, deduplicated sender. */
export async function enqueueNewProduct(sb: any, productId: string, source: string, actionId: string = crypto.randomUUID()) {
  if (!productId) return;
  await enqueueNotifications(sb, source, [
    {
      t: "new",
      product_id: productId,
      event_id: `new:${source}:${productId}:${actionId}`,
      at: Date.now(),
    } as NotifyItem,
  ]);
}

/** Admin pressed Alert → one "STILL AVAILABLE" card through the same durable queue. */
export async function enqueueStillAvailable(sb: any, productId: string, stock: number, actionId: string = crypto.randomUUID()) {
  if (!productId || !(stock > 0)) return;
  await enqueueNotifications(sb, MANUAL_QUEUE_ID, [
    { t: "still", stock, product_id: productId, event_id: `still:admin:${productId}:${actionId}`, at: Date.now() } as NotifyItem,
  ]);
}

/** Admin changed a product's customer price → one durable price card (up or down). */
export async function enqueuePriceChange(sb: any, productId: string, oldPrice: number, newPrice: number, actionId: string = crypto.randomUUID()) {
  if (!productId || !Number.isFinite(oldPrice) || !Number.isFinite(newPrice)) return;
  if (Math.abs(oldPrice - newPrice) < 0.0001 || oldPrice <= 0) return;
  await enqueueNotifications(sb, MANUAL_QUEUE_ID, [
    {
      t: "price",
      old_price: oldPrice,
      new_price: newPrice,
      product_id: productId,
      event_id: `price:admin:${productId}:${actionId}`,
      at: Date.now(),
    } as NotifyItem,
  ]);
}



async function drainNotificationEvents(sb: any, budget: { cards: number; until?: number }) {
  const { notifyRestock, announceLowStock, announceNewProduct, announcePriceChange, announceProductRemoved, announceStillAvailable } = await import(
    "@/lib/bot/engine.server"
  );
  const log: any[] = [];
  let sent = 0;
  let failed = 0;

  while (budget.cards > 0) {
    if (budget.until && Date.now() > budget.until) break;
    budget.cards -= 1;
    const { data: claimed, error: claimError } = await sb.rpc("claim_stock_notification");
    if (claimError) throw new Error(`Could not claim stock notification: ${claimError.message}`);
    const item = (claimed ?? [])[0] as any;
    if (!item) break;
    try {
      // Two destinations only: the group/channel and one bot chat. Each is
      // marked the moment Telegram accepts it, so a retry never duplicates a
      // post and never skips one that failed.
      const channelSent = Boolean(item.channel_sent);
      let botSent = Number(item.dm_cursor ?? 0) > 0;
      let channelDone = channelSent;
      const progress = {
        prepareMessage: async (text: string, keyboard: any) => {
          const { error } = await sb.from("stock_notification_events").update({
            audience_message: { text, keyboard, product_id: item.product_id, kind: item.kind },
          }).eq("id", item.id).is("audience_message", null);
          if (error) throw new Error(`Could not save customer notification: ${error.message}`);
        },
        channelSent,
        botSent,
        markChannelSent: async () => {
          channelDone = true;
          const { error } = await sb.rpc("update_stock_notification_progress", {
            _id: item.id,
            _channel_sent: true,
            _dm_cursor: botSent ? 1 : 0,
          });
          if (error) throw new Error(`Could not record group delivery: ${error.message}`);
        },
        markBotSent: async () => {
          botSent = true;
          const { error } = await sb.rpc("update_stock_notification_progress", {
            _id: item.id,
            _channel_sent: channelDone,
            _dm_cursor: 1,
          });
          if (error) throw new Error(`Could not record bot delivery: ${error.message}`);
        },
        // dm_cursor 2 = "send in progress". If the worker is cut off after
        // Telegram accepted the message, the retry sees >0 and skips the bot
        // chat instead of posting the same card again.
        markBotAttempt: async () => {
          const { error } = await sb.rpc("update_stock_notification_progress", {
            _id: item.id,
            _channel_sent: channelDone,
            _dm_cursor: 2,
          });
          if (error) throw new Error(`Could not record bot attempt: ${error.message}`);
        },
        markBotFailed: async () => {
          await sb.rpc("update_stock_notification_progress", {
            _id: item.id,
            _channel_sent: channelDone,
            _dm_cursor: 0,
          });
        },
      };
      const { data: currentProduct } = item.product_id
        ? await sb.from("products").select("*").eq("id", item.product_id).maybeSingle()
        : { data: null };
      const prod = item.kind === "removed" ? item.product_snapshot : currentProduct;
      if (!prod || (item.kind !== "removed" && (prod as any).is_active === false)) {
        await sb.rpc("finish_stock_notification", { _id: item.id, _delivered: true, _error: null });
        continue;
      }
      // A supplier can be switched off after an alert was queued. Do not send
      // that product card or reseller event while its supplier remains disabled.
      const { supplierProductEnabled } = await import("@/lib/suppliers/visibility-guard.server");
      if (!(await supplierProductEnabled(sb, prod))) {
        await sb.rpc("finish_stock_notification", { _id: item.id, _delivered: true, _error: null });
        continue;
      }
      const isFlashKind = item.kind === "flash" || item.kind === "flash_end";
      const send = async () => {
        if (item.kind === "removed") return await announceProductRemoved(prod, progress);
        if (item.kind === "restock") return await notifyRestock(item.product_id, item.added_qty, progress);
        if (item.kind === "still") return await announceStillAvailable(prod, Number(item.stock ?? 0), progress);
        if (item.kind === "low" || item.kind === "out") return await announceLowStock(prod, item.stock, progress);
        if (item.kind === "price") return await announcePriceChange(prod, item.old_price, item.new_price, progress);
        if (isFlashKind) {
          const { announceFlashSale } = await import("@/lib/bot/engine.server");
          return await announceFlashSale(prod, item.kind === "flash", Number(item.old_price), Number(item.new_price), progress);
        }
        return await announceNewProduct(prod, progress);
      };
      // A previous run may have been interrupted after marking one destination.
      // Never resend that destination; mark complete only after both are done.
      await withTimeout(send(), CARD_TIMEOUT_MS, `${item.kind} card`);

      const { error: finishError } = await sb.rpc("finish_stock_notification", { _id: item.id, _delivered: true, _error: null });
      if (finishError) throw new Error(`Could not finish stock alert: ${finishError.message}`);
      sent += 1;
      if (isFlashKind) {
        // API users get their own price notice in the bot (never public users).
        try {
          const { notifyApiUsersFlash } = await import("@/lib/bot/engine.server");
          await notifyApiUsersFlash(prod, item.kind === "flash");
        } catch (e) {
          console.error("API user flash notice failed:", e);
        }
      } else if (item.kind !== "removed" && item.kind !== "still" && prod && (prod as any).is_active !== false) {
        const { pushResellerEvent } = await import("@/lib/reseller/webhook.server");
        await pushResellerEvent(
          item.kind === "out" ? "out" : (item.kind as any),
          prod,
          item.kind === "restock"
            ? { added: item.added_qty }
            : item.kind === "low" || item.kind === "out"
              ? { stock: item.stock }
              : item.kind === "price"
                ? { old_retail_price: item.old_price, new_retail_price: item.new_price }
                : {},
        );
      }
      log.push({ at: new Date().toISOString(), kind: item.kind, product_id: item.product_id, ok: true });

    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      console.error("Stock alert failed:", item.event_key, message);
      failed += 1;
      try {
        await sb.rpc("finish_stock_notification", { _id: item.id, _delivered: false, _error: message });
      } catch (finishError) {
        console.error("Could not record stock alert failure:", finishError);
      }
      log.push({ at: new Date().toISOString(), kind: item.kind, product_id: item.product_id, ok: false, error: message });
    }
  }

  await appendLog(sb, log);
  return { sent, failed };
}

/**
 * Deliver pending cards for every supplier. Runs sequentially with a shared
 * budget so the whole invocation stays far below the platform request limit.
 */
export async function drainAllNotifications(sb?: any) {
  const db = sb ?? (await adminDb());
  const budget = { cards: CARDS_PER_RUN, until: Date.now() + DRAIN_BUDGET_MS };
  return await drainNotificationEvents(db, budget);
}



/**
 * Pull one supplier's catalogue, update listed products and return what changed.
 * `sb` may be the admin client or an authenticated admin session client.
 */
async function claimSupplierSync(sb: any, supplierId: string) {
  const key = `supplier_sync_lock:${supplierId}`;
  const { data: row } = await sb.from("bot_settings").select("value").eq("key", key).maybeSingle();
  const oldValue = String(row?.value ?? "");
  const oldAt = Date.parse(oldValue);
  // Short lease: a run the platform kills leaves the lock behind, and the next
  // tick must be able to take it over instead of waiting a whole minute.
  if (Number.isFinite(oldAt) && Date.now() - oldAt < SUPPLIER_TIMEOUT_MS + 5_000) return false;
  const value = new Date().toISOString();
  if (!row) {
    const { error } = await sb.from("bot_settings").insert({ key, value });
    return !error;
  }
  const { data: claimed } = await sb
    .from("bot_settings")
    .update({ value })
    .eq("key", key)
    .eq("value", oldValue)
    .select("key")
    .maybeSingle();
  return Boolean(claimed);
}

async function releaseSupplierSync(sb: any, supplierId: string) {
  await sb.from("bot_settings").update({ value: "" }).eq("key", `supplier_sync_lock:${supplierId}`);
}

/**
 * Durable per-supplier sync history: when it ran, how long it took, whether it
 * worked and the real error text. Without this a run that the platform kills
 * mid-way leaves no trace at all and the admin panel keeps showing "healthy".
 */
async function recordSyncRun(
  sb: any,
  supplierId: string,
  startedAtMs: number,
  ok: boolean,
  checked: number,
  changed: number,
  error: string | null,
  source = "auto",
) {
  try {
    await sb.from("supplier_sync_runs").insert({
      supplier_id: supplierId,
      started_at: new Date(startedAtMs).toISOString(),
      finished_at: new Date().toISOString(),
      duration_ms: Math.max(0, Date.now() - startedAtMs),
      ok,
      source,
      checked,
      changed,
      error: error ? error.slice(0, 500) : null,
    });
  } catch (e) {
    console.error("Could not record supplier sync run:", e);
  }
}

/** Reject a promise that outlives `ms` so one dead supplier can't eat the run. */
async function withTimeout<T>(work: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: any;
  try {
    return await Promise.race([
      work,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s`)), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/** Force a full run at least this often even if the supplier reply is identical. */
const FULL_SYNC_MAX_AGE_MS = 2 * 60_000;

async function fingerprintRemote(remote: unknown[]): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(remote));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function readFingerprint(sb: any, supplierId: string): Promise<{ h: string; at: number } | null> {
  const { data } = await sb.from("bot_settings").select("value").eq("key", `supplier_fp:${supplierId}`).maybeSingle();
  try {
    const v = JSON.parse((data as any)?.value || "null");
    return v && typeof v.h === "string" && Number.isFinite(v.at) ? v : null;
  } catch {
    return null;
  }
}

async function writeFingerprint(sb: any, supplierId: string, h: string) {
  const { error } = await sb
    .from("bot_settings")
    .upsert({ key: `supplier_fp:${supplierId}`, value: JSON.stringify({ h, at: Date.now() }) }, { onConflict: "key" });
  if (error) console.warn("[supplier-sync] fingerprint write failed:", error.message);
}

export async function syncSupplierCore(
  sb: any,
  s: SupplierRow & Record<string, any>,
  opts: { wait?: boolean; force?: boolean } = {},
) {
  let claimed = await claimSupplierSync(sb, String(s.id));
  // The admin "Sync catalogue" button used to give up instantly whenever the
  // 15s background poll happened to hold the lock — which is most of the time.
  // A manual run now waits for its turn instead of reporting "already running".
  if (!claimed && opts.wait) {
    const deadline = Date.now() + 20_000;
    while (!claimed && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 1500));
      claimed = await claimSupplierSync(sb, String(s.id));
    }
    if (!claimed) {
      // Stale lock left behind by an invocation Cloudflare cut short.
      await releaseSupplierSync(sb, String(s.id));
      claimed = await claimSupplierSync(sb, String(s.id));
    }
  }
  if (!claimed) return { ok: true, message: "Sync already running", added: 0, restocked: 0, checked: 0, priceChanges: 0, lowOrOut: 0 };
  try {
    // Manual admin runs and webhook-triggered runs always do the full pipeline.
    return await syncSupplierCoreUnlocked(sb, s, Boolean(opts.force || opts.wait), Boolean(opts.wait));
  } finally {
    await releaseSupplierSync(sb, String(s.id));
  }
}

function normalizeName(v: unknown): string {
  return String(v ?? "").toLowerCase().replace(/\s+/g, " ").trim();
}

/**
 * Suppliers such as Canboso/FatBunny and Qamify hand out a fresh product id for
 * every new batch. Matching only on the stored id then leaves the store product
 * pointing at an id the supplier no longer knows, and each purchase comes back
 * "Product not found". Here we re-point those products at the live id using the
 * product name, and retire the ones that truly disappeared.
 */
/**
 * Dashboard record for supplier-side catalogue events (id rotation, removal).
 * Written to the same `visibility_alerts` table the admin banner already reads.
 */
async function recordSupplierAlerts(
  sb: any,
  rows: Array<{ product_id: string | null; product_name: string; surface: string; detail: string }>,
) {
  if (!rows.length) return;
  try {
    await sb.from("visibility_alerts").insert(rows.slice(0, 50));
  } catch (error) {
    console.error("Supplier alert insert failed:", error);
  }
}

async function relinkRotatedIds(
  sb: any,
  s: SupplierRow & Record<string, any>,
  uniqueRemote: any[],
  linkedProducts: any[],
  byExt: Map<string, any>,
  productsById: Map<string, any>,
  reviewRows: ReviewInput[],
): Promise<{ relinked: number; retired: number }> {
  const liveIds = new Set(uniqueRemote.map((p) => String(p.external_id)));
  const stale = linkedProducts.filter(
    (p: any) => p.supplier_external_id && !liveIds.has(String(p.supplier_external_id)),
  );
  if (!stale.length) return { relinked: 0, retired: 0 };

  const remoteByName = new Map<string, any>();
  for (const p of uniqueRemote) {
    const k = normalizeName(p.name);
    if (k && !remoteByName.has(k)) remoteByName.set(k, p);
  }
  // Never hand a live id to two different store products.
  const takenIds = new Set(linkedProducts.map((p: any) => String(p.supplier_external_id ?? "")));

  let relinked = 0;
  // Kept in the result shape; a sync no longer switches products off.
  const retired = 0;
  const now = new Date().toISOString();
  // Supplier-side id rotations, surfaced to the admin dashboard + Telegram.
  const idAlerts: Array<{ product_id: string | null; product_name: string; surface: string; detail: string }> = [];
  const idLines: string[] = [];
  // One notice per rotation. A rotation that waits in the review queue is seen
  // again on every 15s sync — without this ledger the admin gets the same card
  // over and over.
  const seenKey = `supplier_idchange_seen:${s.id}`;
  const seenRotations = new Set<string>((await readJsonSetting(sb, seenKey)).map((v: any) => String(v)));
  const newRotations: string[] = [];

  for (const prod of stale) {
    const oldId = String(prod.supplier_external_id);
    const oldRow = byExt.get(oldId);
    const match = remoteByName.get(normalizeName(prod.name));
    // ID rotation may carry an existing listing forward only when the exact
    // previous supplier row was explicitly listed by an admin. A name match
    // alone must never promote an unreviewed supplier catalogue item.
    if (oldRow?.is_listed === true && match && !takenIds.has(String(match.external_id))) {
      const newId = String(match.external_id);
      takenIds.add(newId);
      const stock = Number(match.stock ?? 0);
      await sb
        .from("products")
        .update({ supplier_external_id: newId, supplier_stock: stock })
        .eq("id", prod.id);
      prod.supplier_external_id = newId;
      prod.supplier_stock = stock;
      productsById.set(String(prod.id), prod);

      if (oldRow?.id) {
        await sb.from("supplier_products").update({ is_listed: false, product_id: null }).eq("id", oldRow.id);
        oldRow.is_listed = false;
        oldRow.product_id = null;
      }
      const newRow = byExt.get(newId);
      const wasListed = oldRow.is_listed === true && prod.is_active === true;
      if (newRow?.id) {
        await sb
          .from("supplier_products")
          .update({ is_listed: wasListed, product_id: prod.id })
          .eq("id", newRow.id);
        newRow.is_listed = wasListed;
        newRow.product_id = prod.id;
        // Same stock as the live feed → the diff below stays quiet, so a
        // re-link never fakes a restock alert.
        newRow.stock = stock;
      } else {
        const { data: ins } = await sb
          .from("supplier_products")
          .insert({
            supplier_id: s.id,
            external_id: newId,
            name: match.name,
            description: match.description ?? null,
            cost_price: match.cost_price ?? 0,
            stock,
            currency: match.currency ?? "USD",
            min_qty: match.min_qty ?? 1,
            raw: match.raw ?? null,
            is_listed: wasListed,
            product_id: prod.id,
            last_synced_at: now,
          })
          .select("*")
          .maybeSingle();
        if (ins) byExt.set(newId, ins);
      }
      relinked++;
      const rotKey = `${oldId}>${newId}`;
      if (!seenRotations.has(rotKey)) {
        seenRotations.add(rotKey);
        newRotations.push(rotKey);
        idAlerts.push({
          product_id: String(prod.id),
          product_name: String(prod.name ?? ""),
          surface: "supplier_id",
          detail: `${s.name}: supplier id changed ${oldId} → ${newId}. The product was re-linked automatically — please verify.`,
        });
        idLines.push(`${prod.name} · ${oldId} → ${newId} (re-linked)`);
      }
    } else {
      // A name match exists but the previous supplier row was not an approved
      // listing → quarantine it for admin review instead of guessing.
      if (match) {
        reviewRows.push({
          supplier_id: String(s.id),
          external_id: String(match.external_id),
          reason: "rotated",
          name: String(match.name ?? prod.name ?? ""),
          cost_price: Number(match.cost_price ?? 0),
          stock: Number(match.stock ?? 0),
          product_id: String(prod.id),
          snapshot: { previous_external_id: oldId, previous_product: prod.name },
        });
        const rotKey = `${oldId}>${match.external_id}`;
        if (!seenRotations.has(rotKey)) {
          seenRotations.add(rotKey);
          newRotations.push(rotKey);
          idAlerts.push({
            product_id: String(prod.id),
            product_name: String(prod.name ?? ""),
            surface: "supplier_id",
            detail: `${s.name}: supplier id changed ${oldId} → ${match.external_id}. Waiting in the review queue for your approval.`,
          });
          idLines.push(`${prod.name} · ${oldId} → ${match.external_id} (needs approval)`);
        }
      }
      // Absent from the supplier reply: the product stays active and linked.
      // `markMissingSupplierItems` sets its stock to 0 after the grace wait.
    }
  }

  if (relinked || retired) {
    console.log(`Supplier ${s.name}: relinked ${relinked} rotated product id(s), retired ${retired}`);
  }
  if (idAlerts.length) {
    // Remember first: a repeat notice is worse than a missed one here, the
    // change is also waiting in the dashboard review queue.
    if (newRotations.length) await writeJsonSetting(sb, seenKey, Array.from(seenRotations).slice(-500));
    await recordSupplierAlerts(sb, idAlerts);
    try {
      const { notifyAdminNotice } = await import("@/lib/bot/engine.server");
      await notifyAdminNotice(
        s.name,
        `${idAlerts.length} product id${idAlerts.length > 1 ? "s" : ""} changed by supplier`,
        idLines.slice(0, 20).join("\n") + (idLines.length > 20 ? `\n… +${idLines.length - 20} more` : ""),
      );
    } catch (error) {
      console.error("Supplier id-change notice failed:", error);
    }
  }
  return { relinked, retired };
}


/**
 * Items absent from the supplier reply. After the grace wait their stock is
 * set to 0 — nothing else. The product stays active and listed, so it is shown
 * as sold out, gets the normal sold-out alert, and the next sync that carries
 * it again restocks it automatically. "Product removed" is reserved for the
 * owner switching a product or a whole supplier off.
 */
export async function markMissingSupplierItems(
  sb: any,
  s: SupplierRow & Record<string, any>,
  liveIds: Set<string>,
  existingRows: any[],
  productsById: Map<string, any>,
  nowMs: number,
) {
  // A completely empty reply is a failed read, not "everything sold out".
  if (!liveIds.size) return { zeroed: 0, names: [] as string[] };
  const key = `supplier_missing_since:${s.id}`;
  const stored = parseMissingLedger(await readJsonSetting(sb, key));
  const rowProduct = (r: any) => (r.product_id ? productsById.get(String(r.product_id)) : null);
  const liveProduct = (r: any) => {
    const prod = rowProduct(r);
    return prod && prod.is_active === true ? prod : null;
  };
  const stocked = (existingRows ?? []).filter(
    (r: any) =>
      !liveIds.has(String(r.external_id)) &&
      (Number(r.stock ?? 0) > 0 || Number(liveProduct(r)?.supplier_stock ?? 0) > 0),
  );
  const byId = new Map<string, any>(stocked.map((r: any) => [String(r.external_id), r]));
  const plan = missingStockPlan({ ledger: stored, stockedMissingIds: Array.from(byId.keys()), nowMs });
  if (JSON.stringify(plan.ledger) !== JSON.stringify(stored)) await writeJsonSetting(sb, key, plan.ledger);
  if (!plan.zero.length) return { zeroed: 0, names: [] as string[] };

  const rowIds: string[] = [];
  const productIds: string[] = [];
  const names: string[] = [];
  const outPosts: NotifyItem[] = [];
  for (const [externalId, since] of plan.zero) {
    const row = byId.get(externalId);
    if (!row) continue;
    rowIds.push(row.id);
    // Only products on sale follow the feed; a product the owner switched off
    // keeps its numbers, exactly like the normal sync scope.
    const prod = liveProduct(row);
    if (!prod) continue;
    productIds.push(String(prod.id));
    if (row.is_listed === true) {
      names.push(String(prod.name ?? row.name ?? ""));
      outPosts.push({
        t: "low",
        stock: 0,
        product_id: String(prod.id),
        event_id: `low:${s.id}:${externalId}:missing:${since}`,
        at: nowMs,
      } as NotifyItem);
    }
    productsById.set(String(prod.id), { ...prod, supplier_stock: 0 });
  }
  const stamp = new Date(nowMs).toISOString();
  for (let i = 0; i < rowIds.length; i += 200) {
    const { error } = await sb
      .from("supplier_products")
      .update({ stock: 0, last_synced_at: stamp })
      .in("id", rowIds.slice(i, i + 200));
    if (error) throw new Error(error.message);
  }
  for (let i = 0; i < productIds.length; i += 200) {
    const { error } = await sb.from("products").update({ supplier_stock: 0 }).in("id", productIds.slice(i, i + 200));
    if (error) throw new Error(error.message);
  }
  await enqueueNotifications(sb, s.id, outPosts);
  if (names.length) console.log(`Supplier ${s.name}: ${names.length} missing product(s) marked sold out`);
  return { zeroed: productIds.length, names };
}


async function syncSupplierCoreUnlocked(sb: any, s: SupplierRow & Record<string, any>, force = false, fullCatalogue = false) {
  const startedAtMs = Date.now();
  // Automatic runs skip suppliers with nothing on sale:
  // no catalogue download, no database work. Admin manual sync always runs.
  if (!fullCatalogue) {
    const { count: liveCount } = await sb
      .from("products").select("id", { count: "exact", head: true }).eq("supplier_id", s.id).eq("is_active", true);
    if ((liveCount ?? 1) === 0) {
      return { ok: true, message: "No active products", added: 0, restocked: 0, checked: 0, priceChanges: 0, lowOrOut: 0 };
    }
  }
  // Stamped BEFORE the API call: the database refuses to apply a response that
  // was read earlier than the snapshot it already holds, so a slow/late reply
  // can never overwrite fresher data.
  const fetchedAt = new Date().toISOString();
  let remote;
  try {
    remote = await supplierProducts(s);
  } catch (e) {
    const message = e instanceof Error ? e.message : "Sync failed";
    await sb.from("suppliers").update({ last_status: message }).eq("id", s.id);
    await recordSyncRun(sb, s.id, startedAtMs, false, 0, 0, message);
    return { ok: false, message, added: 0, restocked: 0 };
  }

  // Unchanged-response shortcut. Identical supplier reply + a recent full run
  // → skip parsing/matching/RPC. Any doubt (hash error, forced run, old full
  // run) falls through to the normal pipeline.
  let fingerprint: string | null = null;
  try {
    fingerprint = await fingerprintRemote(remote);
    if (!force && fingerprint) {
      const prev = await readFingerprint(sb, s.id);
      if (prev && prev.h === fingerprint && Date.now() - prev.at < FULL_SYNC_MAX_AGE_MS) {
        await sb.from("suppliers").update({ last_synced_at: fetchedAt }).eq("id", s.id);
        await recordSyncRun(sb, s.id, startedAtMs, true, remote.length, 0, null, "auto-unchanged");
        console.log(`[supplier-sync] ${s.name}: response unchanged, heavy processing skipped`);
        return { ok: true, message: "Unchanged", added: 0, restocked: 0, checked: remote.length, priceChanges: 0, lowOrOut: 0 };
      }
    }
  } catch (e) {
    console.warn(`[supplier-sync] ${s.name}: fingerprint fallback to full sync`, e);
    fingerprint = null;
  }

  // Supabase returns at most 1,000 rows per request. Read every page so a large
  // catalogue never treats row 1,001+ as a brand-new product on every sync.
  const [existing, linkedProducts] = await Promise.all([
    readAllSupplierRows(sb, "supplier_products", s.id),
    readAllSupplierRows(sb, "products", s.id),
  ]);
  const byExt = new Map<string, any>((existing ?? []).map((r: any) => [String(r.external_id), r]));
  const productsById = new Map<string, any>((linkedProducts ?? []).map((r: any) => [String(r.id), r]));
  const now = fetchedAt;
  const alerts: SupplierAlert[] = [];
  const restockPosts: Array<{ product_id: string; qty: number; stock: number; event_id: string }> = [];
  const lowPosts: Array<{ product_id: string; stock: number; event_id: string }> = [];
  const pricePosts: Array<{ product_id: string; old_price: number; new_price: number; event_id: string }> = [];
  const flashPosts: Array<{ kind: "flash" | "flash_end"; product_id: string; old_price: number; new_price: number; event_id: string }> = [];
  const flashUpdates: Array<{ product_id: string; patch: Record<string, unknown> }> = [];
  const productUpdates: Array<{ id: string; patch: Record<string, unknown> }> = [];

  // Settings that control supplier alerts. Supplier products are never put on
  // sale automatically; only an explicit admin action may list them.
  const { data: cfgRows } = await sb
    .from("bot_settings")
    .select("key,value")
    .in("key", ["announce_low_threshold"]);
  const cfg: Record<string, string> = {};
  for (const r of cfgRows ?? []) cfg[(r as any).key] = (r as any).value ?? "";
  const lowThresholdRaw = Number(cfg["announce_low_threshold"]);
  const lowThreshold = Number.isFinite(lowThresholdRaw) && lowThresholdRaw > 0 ? lowThresholdRaw : 5;


  // Some supplier APIs repeat the same item in one response (paging overlap,
  // variants sharing an id). Keep only the last occurrence per external_id so
  // one sync never processes — or imports — the same product twice.
  const uniqueRemote = Array.from(
    new Map(remote.filter((p) => p.external_id != null).map((p) => [String(p.external_id), p])).values(),
  );

  // Some suppliers (Canboso/FatBunny, Qamify) rotate a product's id whenever a
  // new batch lands. The stored id then points at nothing and every purchase
  // fails with "Product not found". Re-point the store product at the live id
  // by matching the product name; if the product is really gone from the
  // supplier, take it off sale instead of letting customers buy a dead link.
  // Quarantine queue rows collected during this sync (new + rotated items).
  const reviewRows: ReviewInput[] = [];
  const relinked = await relinkRotatedIds(sb, s, uniqueRemote, linkedProducts ?? [], byExt, productsById, reviewRows);

  // Every supplier row is written in a few batched upserts instead of one
  // request per product — a 250-item catalogue used to need 250 round trips,
  // which made a single sync run longer than the 15s schedule interval.
  const rowsToWrite: any[] = [];
  // Custom prices lifted because the supplier raised its cost (see below).
  const overrideBumps: { id: string; price_override: number; override_cost_base: number }[] = [];



  // Only sold (active, listed) items are synced.
  const activeProductIds = new Set<string>(
    (linkedProducts ?? []).filter((r: any) => r.is_active === true).map((r: any) => String(r.id)),
  );

  for (const p of uniqueRemote) {
    const prev = byExt.get(String(p.external_id));
    if (!fullCatalogue && !shouldSyncSupplierItem(prev, activeProductIds)) continue;
    const row = {
      supplier_id: s.id,
      external_id: p.external_id,
      name: p.name,
      description: p.description,
      cost_price: p.cost_price,
      stock: p.stock,
      currency: p.currency,
      min_qty: p.min_qty,
      raw: p.raw,
      last_synced_at: now,
    };
    rowsToWrite.push(row);

    if (!prev) {
      alerts.push({
        id: `${s.id}:${p.external_id}:new`,
        at: now,
        kind: "new",
        supplier: s.name,
        supplier_id: s.id,
        product: p.name,
        qty: p.stock,
        listed: false,
      });
      // Brand-new supplier item → admin review queue (quarantined, invisible
      // everywhere until an admin approves it).
      reviewRows.push({
        supplier_id: String(s.id),
        external_id: String(p.external_id),
        reason: "new",
        name: String(p.name ?? ""),
        cost_price: Number(p.cost_price ?? 0),
        price: Number(
          sellPrice(Number(p.cost_price ?? 0), {
            supplier_percent: s.markup_percent ?? null,
            supplier_fixed: s.markup_fixed ?? null,
          }),
        ),
        stock: Number(p.stock ?? 0),
        snapshot: { currency: p.currency ?? "USD", min_qty: p.min_qty ?? 1 },
      });
      continue;
    }


    // --- Custom price protection ---------------------------------------
    // A custom (override) price never follows the supplier down, but it always
    // follows the supplier UP by exactly the same amount, so a supplier cost
    // increase can never turn a sale into a loss. `override_cost_base` is the
    // supplier cost recorded when the custom price was set/last bumped.
    // A running supplier flash sale lowers `cost_price` only temporarily; all
    // pricing rules work on the normal (non-sale) cost.
    const flash = supplierFlash(p.raw);
    const regularCost = flash ? flash.base : Number(p.cost_price ?? 0);
    let overrideNow = prev.price_override;
    if (Number(prev.price_override ?? 0) > 0) {
      const newCost = regularCost;
      const base = prev.override_cost_base == null ? null : Number(prev.override_cost_base);
      if (base == null || !Number.isFinite(base)) {
        // First sync after the column landed — remember today's cost as the base.
        overrideBumps.push({
          id: prev.id,
          price_override: Number(prev.price_override),
          override_cost_base: newCost,
        });
        prev.override_cost_base = newCost;
      } else if (newCost - base >= 0.01) {
        overrideNow = Math.round((Number(prev.price_override) + (newCost - base)) * 100) / 100;
        overrideBumps.push({ id: prev.id, price_override: overrideNow, override_cost_base: newCost });
        prev.price_override = overrideNow;
        prev.override_cost_base = newCost;
      } else if (base - newCost >= 0.01 && newCost > 0) {
        // Supplier dropped the price: lower the custom price by the same
        // amount, but never below the minimum profit (20% over supplier cost).
        const current = Number(prev.price_override);
        // Minimum profit = the admin's markup for this item (product-level %
        // if set, otherwise the supplier's %), same rule as normal pricing.
        const floor = sellPrice(newCost, {
          markup_percent: prev.markup_percent,
          markup_fixed: prev.markup_fixed,
          supplier_percent: s.markup_percent ?? null,
          supplier_fixed: s.markup_fixed ?? null,
        });
        const target = Math.round((current - (base - newCost)) * 100) / 100;
        const next = Math.max(target, floor);
        if (next < current - 0.005) {
          overrideNow = next;
          prev.price_override = next;
        }
        overrideBumps.push({ id: prev.id, price_override: Number(prev.price_override), override_cost_base: newCost });
        prev.override_cost_base = newCost;
      }
    }

    const wasOut = Number(prev.stock ?? 0) <= 0;

    const nowIn = Number(p.stock ?? 0) > 0;
    const grew = Number(p.stock ?? 0) > Number(prev.stock ?? 0);
    // Stable for overlapping cron/webhook runs that read the same snapshot.
    // The delivery claim then guarantees exactly one Telegram announcement.
    const transitionId = `${s.id}:${p.external_id}:${prev.last_synced_at ?? "initial"}:${Number(prev.stock ?? 0)}:${Number(p.stock ?? 0)}`;

    if (prev.is_listed && prev.product_id) {
      const regularPrice = sellPrice(regularCost, {
        price_override: overrideNow,
        markup_percent: prev.markup_percent,
        markup_fixed: prev.markup_fixed,
        supplier_percent: s.markup_percent ?? null,
        supplier_fixed: s.markup_fixed ?? null,
      });
      // Flash sale: our profit stays the same — the exact supplier discount
      // comes off our normal selling price, nothing more.
      const price = flash ? Math.max(0.01, Math.round((regularPrice - flash.discount) * 100) / 100) : regularPrice;

      // Stock-only sync for an existing supplier product: the admin's texts
      // (name, description, important note, quick guide, image, detail rows)
      // are never overwritten by a sync, so edits made in the bot admin
      // survive every supplier run. Only stock, price and flash state
      // follow the supplier feed.
      const productPatch = existingProductSyncPatch({
        price,
        stock: p.stock,
        supplierEnabled: Boolean(s["is_enabled"]),
        supplierInputFields: supplierInputFields(p.raw),
      });

      productUpdates.push({ id: prev.product_id, patch: productPatch });

      const liveRow = productsById.get(String(prev.product_id));
      const livePrice = Number(liveRow?.price ?? NaN);
      const wasFlash = Boolean(liveRow?.flash_ends_at);
      const pid = String(prev.product_id);

      if (flash && !wasFlash) {
        // Sale started → mark it, show the normal price struck through.
        flashUpdates.push({
          product_id: pid,
          patch: {
            flash_ends_at: flash.endsAt,
            flash_regular_price: regularPrice,
            flash_discount: flash.discount,
            flash_saved_old_price: liveRow?.old_price ?? null,
            old_price: regularPrice,
          },
        });
        flashPosts.push({
          kind: "flash",
          product_id: pid,
          old_price: regularPrice,
          new_price: price,
          event_id: `flash:${pid}:${flash.endsAt}`,
        });
      } else if (flash && wasFlash) {
        // Running sale: keep end time / normal price / discount in step.
        const changed =
          String(liveRow?.flash_ends_at ?? "") !== flash.endsAt &&
            Date.parse(String(liveRow?.flash_ends_at)) !== Date.parse(flash.endsAt)
            ? true
            : Math.abs(Number(liveRow?.flash_regular_price ?? 0) - regularPrice) >= 0.01 ||
              Math.abs(Number(liveRow?.flash_discount ?? 0) - flash.discount) >= 0.01;
        if (changed) {
          flashUpdates.push({
            product_id: pid,
            patch: {
              flash_ends_at: flash.endsAt,
              flash_regular_price: regularPrice,
              flash_discount: flash.discount,
              old_price: regularPrice,
            },
          });
        }
      } else if (!flash && wasFlash) {
        // Sale over → normal price is back (written above), restore old price.
        flashUpdates.push({
          product_id: pid,
          patch: {
            flash_ends_at: null,
            flash_regular_price: null,
            flash_discount: null,
            flash_saved_old_price: null,
            old_price: liveRow?.flash_saved_old_price ?? null,
          },
        });
        flashPosts.push({
          kind: "flash_end",
          product_id: pid,
          old_price: Number.isFinite(livePrice) ? livePrice : price,
          new_price: price,
          event_id: `flash_end:${pid}:${liveRow?.flash_ends_at}`,
        });
      } else if (Number.isFinite(livePrice) && Math.abs(livePrice - Number(price)) >= 0.0001) {
        // Real selling-price change on a live product → its own card. Compared
        // against the stored product price, so repeating the same catalogue
        // response never re-announces the same price.
        pricePosts.push({
          product_id: prev.product_id,
          old_price: livePrice,
          new_price: Number(price),
          event_id: `price:${s.id}:${p.external_id}:${livePrice}:${Number(price)}`,
        });
      }


      // Announce only when the product comes back from zero; small supplier
      // top-ups on an in-stock product would flood groups with repeat cards.
      if (wasOut && nowIn) {
        restockPosts.push({
          product_id: prev.product_id,
          qty: Math.max(1, Number(p.stock) - Number(prev.stock ?? 0)),
          stock: Number(p.stock),
          event_id: `restock:${transitionId}`,
        });
      }

      // Stock dropping inside the alert zone (or hitting zero) gets its own card.
      // "Almost gone" fires once, only when stock crosses from above the
      // threshold to at/below it; it re-arms after stock rises above again.
      const prevStock = Number(prev.stock ?? 0);
      const nowStock = Number(p.stock ?? 0);
      if (nowStock <= 0 && prevStock > 0) {
        lowPosts.push({ product_id: prev.product_id, stock: 0, event_id: `low:${transitionId}` });
      } else if (nowStock > 0 && prevStock > lowThreshold && nowStock <= lowThreshold) {
        lowPosts.push({ product_id: prev.product_id, stock: nowStock, event_id: `low:${transitionId}` });
      }

    }


    if ((wasOut && nowIn) || (grew && Number(prev.stock ?? 0) > 0 && Number(p.stock) - Number(prev.stock ?? 0) >= 1)) {
      alerts.push({
        id: `restock:${transitionId}`,
        at: now,
        kind: "restock",
        supplier: s.name,
        supplier_id: s.id,
        product: p.name,
        qty: Math.max(0, Number(p.stock) - Number(prev.stock ?? 0)),
        listed: Boolean(prev.is_listed),
      });
    }
  }

  // An omitted catalogue row is not sold out straight away: supplier APIs can
  // return partial pages. `markMissingSupplierItems` below waits out the grace
  // window first, so one bad reply cannot fake a sold-out / restock pair.

  // ONE ATOMIC WRITE. Catalogue rows, the customer-visible product stock/price
  // and the supplier's sync stamp all land in a single transaction, so a run
  // that the platform cuts short can never leave half the data written. The
  // function also refuses stale responses (see `fetchedAt` above).
  const productPayload = productUpdates.map(({ id, patch }) => ({
    id,
    name: (patch["name"] as string | undefined) ?? null,
    description: (patch["description"] as string | null | undefined) ?? null,
    has_description: Object.prototype.hasOwnProperty.call(patch, "description"),
    price: (patch["price"] as number | undefined) ?? null,
    supplier_stock: (patch["supplier_stock"] as number | undefined) ?? null,
    is_active: (patch["is_active"] as boolean | undefined) ?? null,
    image_url: (patch["image_url"] as string | undefined) ?? null,
    delivery_time: (patch["delivery_time"] as string | undefined) ?? null,
    important_note: (patch["important_note"] as string | undefined) ?? null,
    quick_guide: (patch["quick_guide"] as string | undefined) ?? null,
    details: (patch["details"] as unknown) ?? null,
  }));
  // Persist lifted custom prices first: the snapshot below writes the new
  // product price that was computed from them.
  for (const b of overrideBumps) {
    await sb
      .from("supplier_products")
      .update({ price_override: b.price_override, override_cost_base: b.override_cost_base })
      .eq("id", b.id);
  }
  const status = `Synced ${uniqueRemote.length} products${relinked.relinked ? ` · ${relinked.relinked} id relinked` : ""}${relinked.retired ? ` · ${relinked.retired} delisted` : ""}`;

  const { data: applied, error: applyError } = await sb.rpc("apply_supplier_snapshot", {
    _supplier_id: s.id,
    _fetched_at: fetchedAt,
    _rows: rowsToWrite.map((r) => ({
      external_id: String(r.external_id),
      name: r.name ?? null,
      description: r.description ?? null,
      cost_price: Number(r.cost_price ?? 0),
      stock: Number(r.stock ?? 0),
      currency: r.currency ?? "USD",
      min_qty: Number(r.min_qty ?? 1),
      raw: r.raw ?? null,
    })),
    _product_updates: productPayload,
    _status: status,
  });
  if (applyError) {
    await recordSyncRun(sb, s.id, startedAtMs, false, uniqueRemote.length, 0, applyError.message);
    throw new Error(`Could not save ${s.name} catalogue: ${applyError.message}`);
  }
  if ((applied as any)?.stale) {
    // A newer sync already wrote fresher numbers — drop this response silently.
    await recordSyncRun(sb, s.id, startedAtMs, true, uniqueRemote.length, 0, "stale response discarded");
    return {
      ok: true,
      message: "Newer data already applied",
      added: 0,
      restocked: 0,
      checked: uniqueRemote.length,
      priceChanges: 0,
      lowOrOut: 0,
    };
  }
  // Buyer details the supplier requires are not part of the snapshot write,
  // so they are saved here — only when they differ from the stored product.
  for (const { id, patch } of productUpdates) {
    const fields = patch["customer_input_fields"];
    if (!Array.isArray(fields) || !fields.length) continue;
    if (JSON.stringify(productsById.get(id)?.customer_input_fields ?? null) === JSON.stringify(fields)) continue;
    const { error: fieldsErr } = await sb.from("products").update({ customer_input_fields: fields }).eq("id", id);
    if (fieldsErr) console.error("Buyer detail fields write failed:", id, fieldsErr.message);
  }
  // Only committed, non-stale snapshots may create alerts. The unique event
  // key makes webhook/poll overlap harmless even when both observed the change.
  // Flash-sale state lives on the product row (price already written above).
  // Written only on start / change / end, so a steady sale costs no writes.
  for (const f of flashUpdates) {
    const { error: flashErr } = await sb.from("products").update(f.patch).eq("id", f.product_id);
    if (flashErr) console.error("Flash sale state write failed:", f.product_id, flashErr.message);
  }
  await enqueueNotifications(sb, s.id, [
    ...restockPosts.map((r) => ({ t: "restock" as const, product_id: r.product_id, qty: r.qty, event_id: r.event_id })),
    ...lowPosts.map((l) => ({ t: "low" as const, product_id: l.product_id, stock: l.stock, event_id: l.event_id })),
    ...pricePosts.map((pp) => ({
      t: "price" as const,
      product_id: pp.product_id,
      old_price: pp.old_price,
      new_price: pp.new_price,
      event_id: pp.event_id,
    })),
    ...flashPosts.map((fp) => ({
      t: fp.kind,
      product_id: fp.product_id,
      old_price: fp.old_price,
      new_price: fp.new_price,
      event_id: fp.event_id,
    })),
  ]);
  // Keep the in-memory copies in step with what the database now holds.
  for (const { id, patch } of productUpdates) {
    const current = productsById.get(id);
    if (current) productsById.set(id, { ...current, ...patch });
  }
  await recordSyncRun(
    sb,
    s.id,
    startedAtMs,
    true,
    uniqueRemote.length,
    productUpdates.length + restockPosts.length + lowPosts.length + pricePosts.length,
    null,
  );



  // The manual admin sync already has an authenticated admin client. Reuse it
  // instead of requiring the separately configured service-role secret.
  await pushAlerts(alerts, sb);

  // Items absent from this reply → sold out after the grace wait, never off.
  await markMissingSupplierItems(
    sb,
    s,
    new Set(uniqueRemote.map((p) => String(p.external_id))),
    existing ?? [],
    productsById,
    Date.parse(fetchedAt),
  ).catch((error) => {
    console.error("Mark missing supplier items failed:", error);
    return { zeroed: 0, names: [] as string[] };
  });


  // Quarantine: new / rotated supplier items wait for an admin decision.
  if (reviewRows.length) {
    const { enqueueReview } = await import("./review.server");
    await enqueueReview(reviewRows, sb);
  }

  // Every step committed: remember this response so identical replies can be
  // skipped. Never written on fetch/apply failure or stale discard.
  if (fingerprint) await writeFingerprint(sb, s.id, fingerprint);

  const added = alerts.filter((a) => a.kind === "new").length;
  const restocked = restockPosts.length;



  return {
    ok: true,
    message: `Synced ${uniqueRemote.length} products${added ? ` · ${added} new` : ""}${restocked ? ` · ${restocked} restocked` : ""}`,
    added,
    restocked,
    checked: uniqueRemote.length,
    priceChanges: pricePosts.length,
    lowOrOut: lowPosts.length,
  };
}

/** Sync every enabled supplier. Used by the background/auto sync. */
export async function syncAllSuppliers() {
  const db = await adminDb();
  const { data: sups } = await db
    .from("suppliers")
    .select("*")
    .eq("is_enabled", true)
    // Longest-waiting supplier first: every supplier gets its turn even when a
    // single invocation only has room for a couple of them.
    .order("last_synced_at", { ascending: true, nullsFirst: true });

  // The independent notify request drains alerts; supplier polling never
  // waits for Telegram, even if the group is temporarily unreachable.
  const delivery = { sent: 0, failed: 0 };

  // Keep push webhooks registered on their own — no admin button needed, but
  // only every few minutes: re-checking on every 15s tick used to spend the
  // whole invocation budget before a single catalogue was read.
  if (await dueEvery(db, "supplier_webhook_check_at", WEBHOOK_CHECK_MS)) {
    const { ensureSupplierWebhook } = await import("./webhook.server");
    await Promise.allSettled(
      (sups ?? []).map((s: any) =>
        withTimeout(ensureSupplierWebhook(db, s), 6_000, `${s.name} webhook check`).catch((error) => {
          console.error(`Webhook registration failed for ${s.name}:`, error);
        }),
      ),
    );
  }


  let added = 0;
  let restocked = 0;
  let checked = 0;
  let priceChanges = 0;
  let lowOrOut = 0;
  let failedSuppliers = 0;
  let lastError = "";
  // Only a slice of the suppliers per invocation, each with its own timeout:
  // reading four full catalogues (hundreds of products) in one worker run is
  // what used to blow the platform's CPU/subrequest budget, killing the run
  // before anything was written. One supplier going down never stops the rest.
  // Only suppliers with at least one active store product take a slot. A
  // skipped supplier keeps its old last_synced_at, so leaving it in the
  // oldest-first queue would starve every supplier that actually sells.
  const { data: liveRows } = await db.from("products").select("supplier_id").eq("is_active", true).not("supplier_id", "is", null);
  const liveSupplierIds = new Set((liveRows ?? []).map((r: any) => String(r.supplier_id)));
  const batch = (sups ?? []).filter((s: any) => liveSupplierIds.has(String(s.id))).slice(0, SUPPLIERS_PER_RUN);
  const results = await Promise.allSettled(
    batch.map((s: any) => withTimeout(syncSupplierCore(db, s), SUPPLIER_TIMEOUT_MS, `${s.name} sync`)),
  );


  for (const r of results) {
    if (r.status === "fulfilled" && r.value.ok) {
      added += r.value.added;
      restocked += r.value.restocked;
      checked += (r.value as any).checked ?? 0;
      priceChanges += (r.value as any).priceChanges ?? 0;
      lowOrOut += (r.value as any).lowOrOut ?? 0;
    } else {
      failedSuppliers += 1;
      lastError =
        r.status === "fulfilled"
          ? String((r.value as any).message ?? "Sync failed")
          : r.reason instanceof Error
            ? r.reason.message
            : String(r.reason);
      console.error("Supplier sync crashed:", lastError);
    }
  }

  const finishedAt = new Date().toISOString();
  await writeJsonValue(db, STATS_KEY, {
    at: finishedAt,
    suppliers: (sups ?? []).length,
    failed_suppliers: failedSuppliers,
    checked,
    new_products: added,
    restocks: restocked,
    price_changes: priceChanges,
    low_or_out: lowOrOut,
    telegram_sent: delivery.sent,
    telegram_failed: delivery.failed,
    last_error: lastError || null,
  });

  await db.from("bot_settings").upsert({ key: "supplier_last_autosync", value: finishedAt }, { onConflict: "key" });
  if (!failedSuppliers) {
    await db
      .from("bot_settings")
      .upsert({ key: "supplier_last_successful_sync", value: finishedAt }, { onConflict: "key" });
  }
  return { ok: true, suppliers: (sups ?? []).length, added, restocked, ...delivery };
}

/**
 * Run the auto sync at most once every `minutes` (admin can override with the
 * `supplier_sync_minutes` setting). Safe to call very often — it claims the
 * timestamp before syncing so parallel callers never double-run.
 */
/** Minimum gap between two fast polls of the same push-less supplier. */
const FAST_POLL_MS = 15_000;

/**
 * MailReader and the FatBunny/Canboso buyer API expose no webhook endpoint
 * (verified against both live APIs), so they can never push a stock change to
 * us. To make them behave like the webhook suppliers we poll them on every
 * scheduler tick and deliver whatever they produce right away.
 */
async function fastPollPushlessSuppliers(db: any) {
  const { data: sups } = await db
    .from("suppliers")
    .select("*")
    .eq("is_enabled", true)
    .order("last_synced_at", { ascending: true, nullsFirst: true });
  const api = await import("./api.server");
  const pushless = (sups ?? []).filter((s: any) => !api.supplierSupportsWebhooks(s)); // push covers the rest
  if (!pushless.length) return { polled: 0 };
  // One read for every supplier's last-poll stamp (was one read per supplier).
  const keyOf = (s: any) => `supplier_fastpoll_at:${String(s.id)}`;
  const { data: stampRows } = await db
    .from("bot_settings")
    .select("key,value")
    .in("key", pushless.map(keyOf));
  const stamps = new Map<string, string>((stampRows ?? []).map((r: any) => [r.key, String(r.value ?? "")]));
  const nowMs = Date.now();
  const due: any[] = [];
  for (const s of pushless) {
    if (due.length >= SUPPLIERS_PER_RUN) break; // keep each invocation small
    const at = Date.parse(stamps.get(keyOf(s)) ?? "");
    if (Number.isFinite(at) && nowMs - at < FAST_POLL_MS) continue;
    due.push(s);
  }
  if (due.length) {
    // One write for all claimed stamps (was one write per supplier).
    const stampAt = new Date().toISOString();
    await db
      .from("bot_settings")
      .upsert(due.map((s) => ({ key: keyOf(s), value: stampAt })), { onConflict: "key" });
  }
  if (!due.length) return { polled: 0 };

  await Promise.allSettled(
    due.map((s) => withTimeout(syncSupplierCore(db, s), SUPPLIER_TIMEOUT_MS, `${s.name} sync`)),
  );
  // Alerts produced here are delivered by the caller right after (capped).
  return { polled: due.length };
}

export async function maybeAutoSyncSuppliers(minutes = 2) {

  const db = await adminDb();
  const { data } = await db
    .from("bot_settings")
    .select("key,value")
    .in("key", ["supplier_autosync", "supplier_last_autosync", "supplier_sync_minutes"]);
  const map: Record<string, string> = {};
  for (const r of data ?? []) map[(r as any).key] = (r as any).value ?? "";
  // `supplier_autosync` defaults to on.
  if ((map["supplier_autosync"] || "on").toLowerCase() === "off") return { skipped: true };

  const configured = Number(map["supplier_sync_minutes"]);
  const every = Number.isFinite(configured) && configured > 0 ? configured : minutes;

  const last = Date.parse(map["supplier_last_autosync"] || "");
  if (Number.isFinite(last) && Date.now() - last < every * 60_000) {
    // Stock correctness FIRST: poll push-less suppliers, then deliver alerts
    // with a capped budget. When Telegram hung, delivery used to eat the whole
    // request and the stock poll was killed mid-way, freezing stock for hours.
    const fast = await fastPollPushlessSuppliers(db).catch((error) => {
      console.error("Fast poll failed:", error);
      return { polled: 0 };
    });
    return { skipped: true, ...fast };
  }


  // Claim the slot immediately (acts as a lock for concurrent requests).
  await db
    .from("bot_settings")
    .upsert({ key: "supplier_last_autosync", value: new Date().toISOString() }, { onConflict: "key" });

  return await syncAllSuppliers();
}

/**
 * Discard every pre-cutover alert and take a clean supplier snapshot. This is
 * intentionally separate from normal sync so operational cleanup never sends
 * historical cards while rebuilding the baseline.
 */
export async function resetSupplierAlertBaseline(sb?: any) {
  const db = sb ?? (await adminDb());
  const cutover = new Date().toISOString();
  const { data: suppliers } = await db.from("suppliers").select("*").eq("is_enabled", true);

  const queueKeys = (suppliers ?? []).map((supplier: any) => QUEUE_PREFIX + String(supplier.id));
  const settings = [
    { key: ALERTS_KEY, value: "[]" },
    { key: NOTIFY_LOG_KEY, value: "[]" },
    { key: RECENT_KEY, value: "[]" },
    { key: CUTOVER_KEY, value: cutover },
    ...queueKeys.map((key: string) => ({ key, value: "[]" })),
  ];
  const { error: clearError } = await db.from("bot_settings").upsert(settings, { onConflict: "key" });
  if (clearError) throw new Error(`Could not clear old supplier alerts: ${clearError.message}`);

  // Snapshot silently: refresh catalogue rows and linked product stock without
  // producing admin-feed or Telegram events from pre-cutover differences.
  for (const supplier of suppliers ?? []) {
    const remote = await supplierProducts(supplier as any);
    const uniqueRemote = Array.from(
      new Map(remote.filter((p) => p.external_id != null).map((p) => [String(p.external_id), p])).values(),
    );
    const rows = uniqueRemote.map((p) => ({
      supplier_id: (supplier as any).id,
      external_id: p.external_id,
      name: p.name,
      description: p.description,
      cost_price: p.cost_price,
      stock: p.stock,
      currency: p.currency,
      min_qty: p.min_qty,
      raw: p.raw,
      last_synced_at: cutover,
    }));
    for (let i = 0; i < rows.length; i += 200) {
      const { error } = await db.from("supplier_products").upsert(rows.slice(i, i + 200), {
        onConflict: "supplier_id,external_id",
      });
      if (error) throw new Error(`Could not reset ${String((supplier as any).name)} baseline: ${error.message}`);
    }

    const { data: links } = await db
      .from("supplier_products")
      .select("product_id,external_id")
      .eq("supplier_id", (supplier as any).id)
      .not("product_id", "is", null);
    const stockByExternal = new Map(uniqueRemote.map((p) => [String(p.external_id), Number(p.stock)]));
    for (const link of links ?? []) {
      const stock = stockByExternal.get(String((link as any).external_id));
      if (stock == null) continue;
      await db.from("products").update({ supplier_stock: stock }).eq("id", (link as any).product_id);
    }
  }

  return { ok: true, cutover, suppliers: (suppliers ?? []).length };
}
