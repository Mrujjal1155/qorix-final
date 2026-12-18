import { priceFixed, usdPrice } from "@/lib/price-format";
import { gatewayCheckoutSnapshot } from "@/lib/bot/checkout-snapshot";
import { notifyChatId, notifyRoute, type NotifyKind, legacySwitchOn, notifyMatrixActive } from "@/lib/telegram-notify-routes";
import { referralMode, referralCallbackAllowed } from "@/lib/referral-mode";
import { parseJoinChannels, requiredJoinChannels, type JoinChannel } from "@/lib/bot/join-gate";
import { cardToTable, saleTable } from "@/lib/bot/alert-table";
import { bulkDiscountCard } from "@/lib/bot/bulk-discount-card";
import { productBulkTable } from "@/lib/bot/product-bulk-table";
import { productDetailsMessage } from "@/lib/bot/product-details-message";
import { productsBannerUrl, buildProductsBannerCard, buildCategoryPlansCard, flashBannerUrl, buildFlashDealsCard, categoriesBannerUrl, sectionBannerUrl, bannerImg, productMediaTag } from "@/lib/bot/products-banner";
// Server-only Telegram shop bot engine.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { membershipContact } from "@/lib/bot/contact";
import { recordContact } from "@/lib/bot/contact.server";
import {
  answerCallback,
  deleteMessage,
  editMessage,
  getMe,
  tg,
  isCustomEmojiBlocked,

  sendDocument,
  sendDocumentUpload,
  sendMessage,
  sendAlertMessage,
  sendPhoto,
  sendAnimation,
  COMMAND_LIST,
  styleRows,
  styled,
  type Button,
  type ButtonStyle,
} from "@/lib/telegram.server";
import {
  UI_ELEMENTS,
  UI_GROUPS,
  uiBtn,
  uiIconHtml,
  uiKeysOf,
  uiTag,
  uiText,
  uiUrlBtn,
  parseIconValue,
  mfsBtn,
  mfsIconsHtml,
  cardBtn,
  cardIconsHtml,
  type UiKey,
} from "@/lib/bot/ui.server";
import { API_ICONS, type ApiIconKey } from "@/lib/bot/api-icons";

import { renderRich, plainRich, messageToRich } from "@/lib/bot/richtext";
import { PREMIUM_TEXT_BUDGET, premiumGlyphMap, type PremiumGlyphs } from "@/lib/bot/premium-glyphs";
import { telegramFavoritesPage, TELEGRAM_TOP_PRODUCTS_KEY, TELEGRAM_VAULT_PRODUCTS_KEY, parseTopProductIds, selectTopProducts } from "@/lib/telegram-top-products";
import { TELEGRAM_TOP_CATEGORIES_KEY, chunk, paginateRows, pickTopCategories } from "@/lib/bot/shop-layout";
import { availableCatalogue, availableFirst, browsableCatalogue, categoryCatalogue, categoryHasStock, isOutOfStock, stockRowStyle, stockedCategoriesFirst, telegramCategories } from "@/lib/bot/catalogue";
import { isUnlimitedStock } from "@/lib/stock-status";
import { SHOP_DESIGN_KEY, shopDesign, simpleShopEntries, simplePlanStock, categoryBannerKey, categoryDescriptionKey } from "@/lib/bot/simple-shop";
import {
  credentialItems,
  orderCode,
  orderFileName,
  orderFileText,
  orderPlainText,
  signOrderToken,
} from "@/lib/order-file.server";
import { LIVE_EMOJI_SLOTS } from "@/lib/live-update";
import { parseStock } from "@/lib/stock-format";
import { MANUAL_INPUT_PREFIX, parseManualInput, validateManualReply, type ManualInputConfig } from "@/lib/manual-input";
import { SITE_ORIGIN } from "@/lib/site-url";
import { websiteOrderRow } from "@/lib/bot/website-order-button";
import { BOT_FULL_GATEWAYS_KEY, botFullGatewaysEnabled } from "@/lib/bot/full-gateways";
import { issueTelegramWebsiteLogin } from "@/lib/telegram-website-login.server";
import { channelProductRow, productWebsiteUrl } from "@/lib/bot/channel-product-buttons";
import { telegramWebsiteDestination, telegramCheckoutDestination, websiteQuantity, type TelegramWebsiteDestination } from "@/lib/telegram-website-login";
import { currentSlugs } from "@/lib/product-slugs.server";
import { vendorInteraction } from "@/lib/bot/vendor.server";
import { backgroundWaitUntil } from "@/lib/bg.server";
import { enqueueAdminBroadcast } from "@/lib/bot/admin-broadcast.server";
import { binancePaymentAmount, exactBinanceAmount } from "@/lib/binance-payment";
import { epsWalletCredit } from "@/lib/eps-payment";
import { PAYMENT_WINDOW_MS, paymentAttemptOpen } from "@/lib/payment-deadline";
import { orderTimezone } from "@/lib/order-time";
import { reservedCheckout } from "@/lib/bot/paid-checkout";
import { buildStartMessage, buildProfileDetails, referralCopyButton, referralShareAnchor, communityJoinRow, startBannerUrl } from "@/lib/bot/home-message";
import { homeMenuColor, type HomeMenuKey } from "@/lib/bot/home-menu-colors";
import { buildWalletHistory, historyOwner, historyPage } from "@/lib/bot/wallet-history";
import { readWalletHistory } from "@/lib/bot/wallet-history.server";
import { buildReferralCommissionHistory } from "@/lib/referral-commission";
import { readReferralCommissions } from "@/lib/bot/referral-commission.server";
import { BYBIT_PAY_WARNING, bybitEnabled, bybitTransactionKey } from "@/lib/bybit-payment";
import { starsEnabled, starsPerUsd, usdToStars, starsPayload, parseStarsPayload } from "@/lib/stars-payment";
import { bybitSettings } from "@/lib/bybit.server";
import { confirmBybitBotDeposit, sweepBybitWebsiteOrders } from "@/lib/bybit-settle.server";
import { blockchainGateways } from "@/lib/blockchain.server";
import { chainSchema, chainTxid, chainTransactionKey } from "@/lib/blockchain-payment";
import { confirmBlockchainBotDeposit, sweepBlockchainWebsiteOrders } from "@/lib/blockchain-settle.server";
import { chainScanNeeded, checkChainTxid, fingerprintSwitchOn, reserveFingerprint, scanChainDeposits } from "@/lib/chain-scan.server";
import { fingerprintInstruction } from "@/lib/chain-fingerprint";
import { DEPOSIT_CONTROL_ICON_KEYS, changeGatewayButton, depositControls, depositNavigationButton, depositPaidButton, depositQrControls, depositQrUrl } from "@/lib/bot/deposit-controls";
import { WEBSITE_PREMIUM_ICONS, websiteIconMedia, websiteEmojiId } from "@/lib/website-premium-icons";


const db = supabaseAdmin as any;

/* ------------------------------------------------------------------ utils */

export function money(n: number | string | null | undefined) {
  return usdPrice(n);
}

export function maskUsername(u?: string | null, first?: string | null) {
  const base = (u || first || "User").replace(/^@/, "");
  return base.slice(0, 1).toUpperCase() + "*****";
}

function membershipFor(totalSpent: number) {
  if (totalSpent >= 500) return "Diamond";
  if (totalSpent >= 200) return "Platinum";
  if (totalSpent >= 50) return "Gold";
  if (totalSpent >= 10) return "Silver";
  return "Bronze";
}

function refCode() {
  return "REF" + Math.random().toString(36).slice(2, 10).toUpperCase();
}

const MENU_ICONS = {
  shop: ["🛒", "SHOP"], cart: ["🧺", "Cart"], orders: ["📦", "Orders"],
  wallet: ["💰", "Wallet"], freebies: ["🎁", "Freebies"], profile: ["👤", "Profile"],
  referral: ["🏪", "Referral Store"], support: ["🆘", "Support"], emails: ["📧", "Emails & Trials"],
  api: ["🔌", "Reseller API"], clear: ["🧹", "Clear Chat"], refresh: ["🔄", "Refresh Stock"],
  website: ["🌐", "Buy on Website"], vendor: ["🏪", "Become Our Vendor"],
  back: ["◀️", "Main Menu"],
  next: ["➡️", "Next"], prev: ["⬅️", "Previous"],
  bottom_products: ["🛍", "Products"], bottom_deposit: ["💳", "Deposit"], bottom_orders: ["📦", "My Orders"],
} as const;

type MenuIconKey = keyof typeof MENU_ICONS;

const DEFAULT_EMAILS_LINK = "https://mailreader.click/";

function menuButtonText(settings: Record<string, string>, key: MenuIconKey, label?: string) {
  const [fallback, defaultLabel] = MENU_ICONS[key];
  const { customId, glyph } = parseIconValue(settings[`menu_icon_${key}`] ?? "", fallback);
  return {
    text: `${glyph} ${label ?? defaultLabel}`.replace(/\s+/g, " ").trim(),
    customId,
    glyph,
  };
}

function iconUrlButton(settings: Record<string, string>, key: MenuIconKey, url: string, label?: string): Button {
  const { text, customId } = menuButtonText(settings, key, label);
  return {
    text: customId ? (label ?? MENU_ICONS[key][1]) : text,
    url,
    ...(customId ? { icon_custom_emoji_id: customId } : {}),
  };
}

function iconButton(settings: Record<string, string>, key: MenuIconKey, callback_data: string, label?: string): Button {
  const { text, customId } = menuButtonText(settings, key, label);
  return {
    text: customId ? (label ?? MENU_ICONS[key][1]) : text,
    callback_data,
    ...(customId ? { icon_custom_emoji_id: customId } : {}),
    ...(key === "back" ? { style: "danger" as const } : {}),
  };
}

/** Shop pagination button; admin can set a premium emoji via menu_icon_next / menu_icon_prev. */
function pageNavButton(settings: Record<string, string>, key: "next" | "prev", label: string, callback_data: string): Button {
  const { customId, glyph } = menuButtonText(settings, key, label);
  if (customId) return { text: label, callback_data, icon_custom_emoji_id: customId };
  return { text: key === "next" ? `${label.replace(/^Next/, `Next ${glyph}`)}` : `${glyph} ${label}`, callback_data };
}

/** Persistent Telegram menu shown below the message composer. */
function bottomMenuMarkup(settings: Record<string, string>) {
  const keyButton = (key: "bottom_products" | "bottom_deposit" | "bottom_orders") => {
    const { customId, glyph } = menuButtonText(settings, key);
    const label = MENU_ICONS[key][1];
    return {
      text: customId ? label : `${glyph} ${label}`.trim(),
      ...(customId ? { icon_custom_emoji_id: customId } : {}),
      style: "primary" as const,
    };
  };
  return {
    keyboard: [[keyButton("bottom_products"), keyButton("bottom_deposit"), keyButton("bottom_orders")]],
    resize_keyboard: true,
    is_persistent: true,
    input_field_placeholder: "Choose an option below",
  };
}

async function sayWithBottomMenu(chatId: number, text: string, settings: Record<string, string>, kb?: Button[][]) {
  // Like the reference bot: the menu buttons sit directly under the welcome
  // card as its own inline keyboard, so no extra filler message is needed
  // (Telegram rejects blank/invisible-only text). Without a menu the card
  // keeps the persistent bottom keyboard.
  const res = kb && kb.length
    ? await sendMessage(chatId, text, kb)
    : await sendMessage(chatId, text, undefined, { reply_markup: bottomMenuMarkup(settings) });
  defer(() => trackMessage(chatId, res?.result?.message_id));
  return res;
}


/** Page header icons — admin can replace each with a Premium custom emoji. */
const PAGE_ICONS = {
  home: ["🏠", "Home page"],
  shop: ["🛍", "Shop page"],
  product: ["📦", "Product page"],
  checkout: ["🧾", "Checkout page"],
  payment: ["💳", "Payment page"],
  wallet: ["💰", "Wallet page"],
  orders: ["📬", "Orders page"],
  cart: ["🧺", "Cart page"],
  profile: ["👤", "Profile page"],
} as const;

type PageIconKey = keyof typeof PAGE_ICONS;

/** HTML for a page header icon (Premium custom emoji when configured). */
export function pageIconHtml(settings: Record<string, string>, key: PageIconKey) {
  const [fallback] = PAGE_ICONS[key];
  const parsed = parseIconValue(settings[`page_icon_${key}`] ?? "", fallback);
  const glyph = escapeHtml(parsed.glyph);
  return parsed.customId ? `<tg-emoji emoji-id="${parsed.customId}">${glyph}</tg-emoji>` : glyph;
}

/**
 * Section headers — the big "P R O D U C T S" / "W A L L E T" style title on
 * top of every bot page. Admins can replace each one with a line built from
 * Telegram Premium custom emoji (letter emoji), sent straight from Bot Admin.
 * Stored under `page_head_<key>` as ready-to-send Telegram HTML.
 */
const SECTION_HEADS = {
  home: "Home / start page",
  shop: "Shop · categories",
  products: "Products list",
  cart: "Cart page",
  checkout: "Checkout page",
  wallet: "Wallet page",
  orders: "My orders page",
  profile: "Profile page",
  referral: "Referral page",
  refstore: "Refer & Earn (rewards) page",
  support: "Support page",
  api: "Reseller API page",
} as const;

type SectionHeadKey = keyof typeof SECTION_HEADS;

/** Admin header line when configured, otherwise the built-in header. */
function sectionHead(settings: Record<string, string>, key: SectionHeadKey, fallbackHtml: string) {
  const v = String(settings[`page_head_${key}`] ?? "").trim();
  return v || fallbackHtml;
}

/**
 * Turns an admin message into Telegram HTML, keeping every Premium custom
 * emoji it contains — that is how a whole "PRODUCTS" banner is captured.
 */
function headerHtmlFromMessage(msg: any, text: string): string {
  const raw = String(text ?? "");
  const entities: any[] = [...(msg?.entities ?? []), ...(msg?.caption_entities ?? [])]
    .filter((e: any) => e?.type === "custom_emoji" && e?.custom_emoji_id)
    .sort((a: any, b: any) => a.offset - b.offset);

  if (!raw.trim()) {
    const st = msg?.sticker;
    if (st?.custom_emoji_id) {
      return `<tg-emoji emoji-id="${st.custom_emoji_id}">${escapeHtml(String(st.emoji ?? "⭐"))}</tg-emoji>`;
    }
    return "";
  }

  let out = "";
  let pos = 0;
  for (const e of entities) {
    const offset = Number(e.offset ?? 0);
    const length = Number(e.length ?? 0);
    if (offset < pos) continue;
    out += escapeHtml(raw.slice(pos, offset));
    out += `<tg-emoji emoji-id="${e.custom_emoji_id}">${escapeHtml(raw.slice(offset, offset + length))}</tg-emoji>`;
    pos = offset + length;
  }
  out += escapeHtml(raw.slice(pos));
  return out.trim();
}

/**
 * Icons used inside the stock / price alert cards. Admin can replace every one
 * of them with a Telegram Premium custom emoji from /admin → Alert icons.
 */
const ALERT_ICONS = {
  restock: ["🔥", "Back in stock badge"],
  new: ["🆕", "New product badge"],
  low: ["🚨", "Almost gone badge"],
  out: ["⛔", "Sold out badge"],
  price_down: ["💸", "Price drop badge"],
  price_up: ["📈", "Price update badge"],
  price: ["🏷", "Price line"],
  stock: ["📦", "Stock line"],
  spark: ["⚡", "Highlight line"],
  delivery: ["⏱", "Delivery line"],
  bell: ["🔔", "Notify line"],
  save: ["💰", "You save line"],
  flash: ["⚡", "Flash sale badge"],
  flash_end: ["🏁", "Flash sale ended badge"],
  timer: ["⏳", "Flash sale timer line"],
  bulk: ["🎁", "Bulk discount badge"],
  bulk_end: ["🔥", "Bulk: title end icon"],
  bulk_base: ["💰", "Bulk: base price row"],
  bulk_row: ["🆙", "Bulk: discount tier row"],
  bulk_arrow: ["→", "Bulk: price arrow"],
  bulk_off: ["✨", "Bulk: discount % icon"],
  bulk_note: ["💥", "Bulk: footer (Buy more, save more)"],
  removed: ["🗑", "Product removed badge"],
  api_notice: ["🔔", "API user notice (DM)"],
  sale_bot: ["🤖", "Sale: bot order tag"],
  sale_web: ["🌐", "Sale: website order tag"],
  sale_api: ["🤝", "Sale: reseller order tag"],
  sale_user: ["👤", "Sale: buyer line"],
  sale_qty: ["📦", "Sale: quantity line"],
  sale_done: ["⚡", "Sale: delivered line"],
} as const;

type AlertIconKey = keyof typeof ALERT_ICONS;
const BULK_ICON_KEYS: AlertIconKey[] = ["bulk", "bulk_end", "bulk_base", "bulk_row", "bulk_arrow", "bulk_off", "bulk_note"];

/** HTML for an alert icon (Premium custom emoji when configured). */
function alertIcon(settings: Record<string, string>, key: AlertIconKey) {
  const [fallback] = ALERT_ICONS[key];
  const parsed = parseIconValue(settings[`alert_icon_${key}`] ?? "", fallback);
  const glyph = escapeHtml(parsed.glyph);
  return parsed.customId ? `<tg-emoji emoji-id="${parsed.customId}">${glyph}</tg-emoji>` : glyph;
}

/**
 * Icons used on the in-bot Reseller API panel. Every one of them can be
 * replaced with a Telegram Premium custom emoji from /admin → API icons.
 */
/** API panel icon registry lives in ./api-icons so the website renders the same artwork. */

/** HTML for an API panel icon (Premium custom emoji when configured). */
function apiIcon(settings: Record<string, string>, key: ApiIconKey) {
  const [fallback] = API_ICONS[key];
  const parsed = parseIconValue(settings[`api_icon_${key}`] ?? "", fallback);
  const glyph = escapeHtml(parsed.glyph);
  return parsed.customId ? `<tg-emoji emoji-id="${parsed.customId}">${glyph}</tg-emoji>` : glyph;
}

/** Button carrying an API panel icon (Premium custom emoji when configured). */
function apiBtn(
  settings: Record<string, string>,
  key: ApiIconKey,
  label: string,
  callback_data: string,
): Button {
  const [fallback] = API_ICONS[key];
  const parsed = parseIconValue(settings[`api_icon_${key}`] ?? "", fallback);
  return {
    text: parsed.customId ? label : `${parsed.glyph} ${label}`.trim(),
    callback_data,
    ...(parsed.customId ? { icon_custom_emoji_id: parsed.customId } : {}),
  };
}




const glyphMaps = new WeakMap<Record<string, string>, PremiumGlyphs>();

/**
 * Shared plain-emoji → Premium lookup built from every icon saved in Bot Admin,
 * so product texts follow the same source as the rest of the bot.
 */
function premiumTextGlyphs(settings: Record<string, string>) {
  let map = glyphMaps.get(settings);
  if (!map) {
    const defaults: Record<string, string> = {};
    const groups: Record<string, string> = {};
    for (const [key, entry] of Object.entries(UI_ELEMENTS)) {
      defaults[`ui_icon_${key}`] = entry.icon;
      groups[`ui_icon_${key}`] = entry.group;
    }
    for (const [key, entry] of Object.entries(ALERT_ICONS)) defaults[`alert_icon_${key}`] = entry[0];
    for (const [key, entry] of Object.entries(PAGE_ICONS)) defaults[`page_icon_${key}`] = entry[0];
    for (const [key, entry] of Object.entries(MENU_ICONS)) defaults[`menu_icon_${key}`] = entry[0];
    for (const [key, entry] of Object.entries(API_ICONS)) defaults[`api_icon_${key}`] = entry[0];
    for (const slot of LIVE_EMOJI_SLOTS) defaults[`live_emoji_${slot.slot}`] = slot.glyph;
    map = premiumGlyphMap(settings, defaults, groups);
    glyphMaps.set(settings, map);
  }
  return { map, budget: { left: PREMIUM_TEXT_BUDGET } };
}

/**
 * Fallback icon for products that have no icon of their own (e.g. products
 * auto-listed from a supplier API). Admin sets it from /admin → UI icons →
 * product → "Default product icon", or from the website admin.
 */
function defaultProductIcon() {
  const settings = settingsCache?.data ?? {};
  return parseIconValue(settings["ui_icon_prod_icon_default"] ?? "", "📦");
}

function productIcon(product: any) {
  const id = String(product?.telegram_custom_emoji_id ?? "").trim();
  const glyph = String(product?.emoji ?? "").trim();
  if (id) return { customId: id, glyph: glyph || "📦" };
  const fallback = defaultProductIcon();
  if (glyph && glyph !== "📦") return { customId: "", glyph };
  return { customId: fallback.customId, glyph: fallback.glyph || glyph || "📦" };
}

function productIconHtml(product: any) {
  const { customId, glyph } = productIcon(product);
  const safe = escapeHtml(glyph);
  return customId ? `<tg-emoji emoji-id="${customId}">${safe}</tg-emoji>` : safe;
}

function productIconButton(product: any, text: string, callback_data: string): Button {
  const { customId, glyph } = productIcon(product);
  return {
    text: customId ? text.trim() : `${glyph} ${text}`.trim(),
    callback_data,
    ...(customId ? { icon_custom_emoji_id: customId } : {}),
  };
}

function prodRowStyle(p: any, base: ButtonStyle): ButtonStyle {
  return stockRowStyle(p, base);
}


/** Keep the glyph the admin sent next to the Premium id, so buttons show it too. */
function iconValue(customEmojiId: string, raw: string) {
  const glyph = raw.trim().slice(0, 8);
  if (!customEmojiId) return glyph.slice(0, 16);
  return glyph ? `${customEmojiId}|${glyph}` : customEmojiId;
}

function customEmojiIdFromMessage(msg: any): string {
  const entity = [...(msg?.entities ?? []), ...(msg?.caption_entities ?? [])]
    .find((item: any) => item?.type === "custom_emoji" && item?.custom_emoji_id);
  const fromEntity = String(entity?.custom_emoji_id ?? "");
  if (fromEntity) return fromEntity;
  // A Premium emoji forwarded/sent as a sticker carries the id on the sticker.
  const sticker = msg?.sticker;
  if (sticker?.custom_emoji_id) return String(sticker.custom_emoji_id);
  return "";
}

/**
 * Normalizes any way an admin can send an icon:
 * - plain emoji text
 * - Premium custom emoji inside the text (entities)
 * - Premium emoji sent as a sticker (no text at all)
 * - a pasted numeric custom-emoji id
 */
function readIconInput(msg: any, text: string, fallbackGlyph: string) {
  const raw = (text ?? "").trim();
  if (raw === "-") return { reset: true, empty: false, value: "" };
  const customId = customEmojiIdFromMessage(msg);
  const stickerGlyph = String(msg?.sticker?.emoji ?? "").trim();
  // Admin pasted only the numeric id.
  if (!customId && /^\d{8,}$/.test(raw)) {
    return { reset: false, empty: false, value: iconValue(raw, fallbackGlyph) };
  }
  const glyph = raw || stickerGlyph || (customId ? fallbackGlyph : "");
  if (!customId && !glyph) return { reset: false, empty: true, value: "" };
  return { reset: false, empty: false, value: iconValue(customId, glyph) };
}

const ICON_INPUT_HELP =
  "❌ I could not read an icon there.\n\nSend a normal emoji, a Telegram Premium custom emoji (typing it or sending it as a sticker), or its numeric emoji id. Send <code>-</code> to reset.";


/* ------------------------------------------------- perf: caches & deferral */

const SETTINGS_TTL_MS = 30_000;
let settingsCache: { at: number; data: Record<string, string> } | null = null;
let settingsInflight: Promise<Record<string, string>> | null = null;
let settingsGeneration = 0;

/** Background work that must not block the Telegram reply. */
const background: Promise<unknown>[] = [];
function defer(work: Promise<unknown> | (() => Promise<unknown>)) {
  const p = Promise.resolve(typeof work === "function" ? work() : work).catch(() => {});
  // Attach it to the request that started it (Telegram, website or scheduler)
  // so it is never left waiting for some later Telegram update to flush it.
  if (backgroundWaitUntil(p)) return;
  background.push(p);
}
/**
 * Bookkeeping runs after the reply. On Cloudflare it is handed to
 * `ctx.waitUntil()` so the webhook answers instantly — Telegram then delivers
 * the user's next tap without waiting for our database writes.
 */
export async function flushBackground() {
  if (!background.length) return;
  const batch = background.splice(0, background.length);
  const work = (async () => {
    let pending = batch;
    while (pending.length) {
      await Promise.allSettled(pending);
      pending = background.splice(0, background.length);
    }
  })();
  if (backgroundWaitUntil(work)) return;
  await work;
}

export function invalidateSettings() {
  settingsGeneration += 1;
  settingsCache = null;
  // Do not let a read that started before an admin save feed the immediate
  // preview. Its generation guard already prevents it from repopulating cache.
  settingsInflight = null;
}

export async function getSettings(): Promise<Record<string, string>> {
  const now = Date.now();
  if (settingsCache && now - settingsCache.at < SETTINGS_TTL_MS) return settingsCache.data;
  if (settingsInflight) return settingsInflight;
  const generation = settingsGeneration;
  const request = (async () => {
    const out: Record<string, string> = {};
    // PostgREST caps a response at 1,000 rows. This table also stores dynamic
    // Premium icons, category labels, and button colours, so it can exceed
    // that limit. Read every page; otherwise later keys such as EPS credentials
    const pageSize = 1000;
    const page = async (from: number) => {
      const { data, error } = await db
        .from("bot_settings")
        .select("key,value")
        .order("key", { ascending: true })
        .range(from, from + pageSize - 1);
      if (error) throw new Error(`Could not load bot settings: ${error.message}`);
      return (data ?? []) as { key: string; value: string | null }[];
    };
    // First page alone, then any remaining pages together: two round trips
    // instead of one per page keeps every bot reply fast.
    let rows = await page(0);
    for (const row of rows) out[row.key] = row.value ?? "";
    let from = pageSize;
    while (rows.length === pageSize) {
      const batch = await Promise.all([page(from), page(from + pageSize)]);
      for (const part of batch) for (const row of part) out[row.key] = row.value ?? "";
      rows = batch[1] ?? [];
      from += pageSize * 2;
    }
    if (generation === settingsGeneration) settingsCache = { at: Date.now(), data: out };
    return out;
  })();
  settingsInflight = request;
  return request.finally(() => {
    if (settingsInflight === request) settingsInflight = null;
  });
}

/** Admin-written note describing how a manual product should be delivered. */
async function manualNoteFor(productId: string): Promise<string> {
  const s = await getSettings();
  const note = (s[`manual_note_${productId}`] ?? "").trim();
  return note ? `\n📝 <b>Delivery note</b>\n<pre>${escapeHtml(note)}</pre>\n\n` : "\n";
}

/** "Ask the customer" config for a manual product (kind "none" = ask nothing). */
async function manualInputFor(productId: string): Promise<ManualInputConfig> {
  const s = await getSettings();
  return parseManualInput(s[`${MANUAL_INPUT_PREFIX}${productId}`]);
}

async function askManualInput(chatId: number, state: any, productId: string, qty: number | null) {
  const cfg = await manualInputFor(productId);
  await setState(chatId, { ...(state ?? {}), awaiting: "manual_input", product_id: productId, mi_qty: qty });
  const fallback =
    cfg.kind === "email"
      ? "📧 Please enter the email(s) for this order (one email per line).\n\nExample:\nuser1@gmail.com\nuser2@gmail.com"
      : "✏️ Please send the information needed for this order.";
  const qtyHint = cfg.qty_per_line ? "\n💡 Quantity will be auto-calculated from the number of lines you send." : "";
  await say(chatId, escapeHtml(cfg.prompt.trim() || fallback) + qtyHint, [[{ text: "⬅️ Cancel", callback_data: `p:${productId}` }]]);
}

/** Buyer details a supplier-linked product needs with every order (empty = none). */
async function buyerInputFields(productId: string) {
  const { data } = await db.from("products").select("customer_input_fields,supplier_id,supplier_external_id,delivery_type").eq("id", productId).maybeSingle();
  if (!data?.supplier_id || !data.supplier_external_id || data.delivery_type === "manual") return [];
  const { normalizeInputFields } = await import("@/lib/reseller/customer-inputs");
  const config = normalizeInputFields(data.customer_input_fields);
  return config.valid ? config.fields : [];
}

/** Ask the buyer for one required detail; answers are collected one message at a time. */
async function askBuyerInput(chatId: number, state: any, productId: string, qty: number, idx: number, values: Record<string, string>) {
  const fields = await buyerInputFields(productId);
  const field = fields[idx];
  if (!field) return;
  await setState(chatId, { ...(state ?? {}), awaiting: "buyer_input", product_id: productId, bi_qty: qty, bi_idx: idx, bi_values: values });
  const hint = field.type === "email" ? "Send a valid email address." : field.type === "phone" ? "Send the phone number with country code."
    : field.type === "username" ? "Send the username." : "Send it as one message.";
  await say(
    chatId,
    `📝 <b>${escapeHtml(field.label)}</b>\n${hint}${field.required ? "" : "\n<i>Optional — send - to skip.</i>"}` +
      (fields.length > 1 ? `\n\nStep ${idx + 1} of ${fields.length}` : "") +
      `\n\n<i>This is needed to complete your order, so please check it carefully.</i>`,
    [[{ text: "⬅️ Cancel", callback_data: `p:${productId}` }]],
  );
}

/** Settings write that also busts the in-memory cache. Throws on failure. */
async function upsertSetting(rows: any, opts: any = { onConflict: "key" }) {
  invalidateSettings();
  const res = await db.from("bot_settings").upsert(rows, opts);
  if (res.error) {
    console.error("bot_settings upsert failed:", JSON.stringify(res.error));
    throw new Error(res.error.message || "Settings save failed");
  }
  invalidateSettings();
  return res;
}

/** Save one icon/text setting and verify it really landed in the database. */
async function saveIconSetting(key: string, value: string) {
  await upsertSetting({ key, value }, { onConflict: "key" });
  const { data, error } = await db
    .from("bot_settings")
    .select("value")
    .eq("key", key)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if ((data?.value ?? "") !== value) throw new Error("Value did not persist");
  invalidateSettings();
  return value;
}

/**
 * Telegram only lets bots that own a Fragment username render Premium custom
 * emoji. When that happens the icon is saved fine but shows as a plain emoji,
 * so tell the admin instead of leaving them guessing.
 */
async function premiumEmojiNote(chatId: number, value: string) {
  if (!parseIconValue(value, "").customId) return;
  if (!isCustomEmojiBlocked()) return;
  await sendMessage(
    chatId,
    "ℹ️ <b>Saved.</b> Telegram rejected this custom emoji in the last message, so it was shown as a normal emoji there. " +
      "Try another Premium emoji — the saved icon is used everywhere it is allowed.",
  );
}

function saveFailText(e: unknown) {

  const m = e instanceof Error ? e.message : String(e);
  return `❌ Could not save the icon.\n<code>${escapeHtml(m)}</code>`;
}

/** Preview of a stored icon value (Premium custom emoji aware). */
function iconPreviewHtml(value: string, fallback: string) {
  const { customId, glyph } = parseIconValue(value, fallback);
  return customId
    ? `<tg-emoji emoji-id="${customId}">${escapeHtml(glyph)}</tg-emoji>`
    : escapeHtml(glyph);
}

/**
 * Live list of stored icons rendered inside the message text. Inline buttons
 * cannot render Premium custom emoji, so the text block is the only place the
 * admin can actually see the Premium icon that was just saved.
 */
function iconPreviewLines(
  settings: Record<string, string>,
  prefix: string,
  entries: [string, string, string][],
) {
  return entries
    .map(([key, label, fallback]) => {
      const raw = settings[`${prefix}${key}`] ?? "";
      const { customId } = parseIconValue(raw, fallback);
      return `${iconPreviewHtml(raw, fallback)} ${escapeHtml(label)}${customId ? " · ✨" : ""}`;
    })
    .join("\n");
}




/** Locally tracked message ids per user, so tracking needs no extra SELECT. */
const msgsCache = new Map<number, number[]>();
/** Latest state we wrote in this isolate — protects against stale read-modify-write. */
const stateCache = new Map<number, Record<string, unknown>>();

async function setState(telegramId: number, state: Record<string, unknown> | null) {
  const next = (state ?? {}) as Record<string, unknown>;
  const { error } = await db.from("bot_users").update({ state: next }).eq("telegram_id", telegramId);
  if (error) throw new Error(`Could not save bot action: ${error.message}`);
  const msgs = (next as any)?.msgs;
  if (Array.isArray(msgs)) msgsCache.set(telegramId, msgs.slice(-40));
  stateCache.set(telegramId, next);
}

async function trackMessage(telegramId: number, messageId?: number) {
  if (!messageId) return;
  // Atomic append updates only msgs; another worker's pending action survives.
  const { error } = await db.rpc("track_bot_message", { _telegram_id: telegramId, _message_id: messageId });
  if (error) throw new Error("Bot message tracking failed");
  const msgs = [...(msgsCache.get(telegramId) ?? []), messageId].slice(-40);
  msgsCache.set(telegramId, msgs);
}


async function say(chatId: number, text: string, kb?: Button[][]) {
  const res = await sendMessage(chatId, text, kb);
  // Message-id bookkeeping is not user-visible → never block the reply on it.
  defer(() => trackMessage(chatId, res?.result?.message_id));
  return res;
}

function adminIds(s: Record<string, string>) {
  return `${s["admin_telegram_ids"] || ""},${s["admin_ids"] || ""}`
    .split(/[,\s]+/)
    .filter(Boolean);
}

/**
 * Admin identity is numeric-only on purpose: Telegram usernames can be
 * released and re-registered by anyone, so they are never a trust anchor.
 */
async function isAdmin(telegramId: number, settings?: Record<string, string>) {
  const s = settings ?? (await getSettings());
  return adminIds(s).includes(String(telegramId));
}


export async function notifyAdmins(text: string, kb?: Button[][]) {
  const s = await getSettings();
  for (const id of adminIds(s)) await sendMessage(id, text, kb);
}

const CAPTION_LIMIT = 1024;

const DEFAULT_SITE_URL = SITE_ORIGIN;

function siteUrl(settings: Record<string, string>) {
  const raw = (settings["site_url"] || process.env["SITE_URL"] || DEFAULT_SITE_URL).trim();
  return raw.replace(/\/+$/, "");
}

/**
 * Telegram accepts an https URL or a file_id, never a data: URL. Inline images
 * are served through our own public endpoint instead.
 */
function bannerFor(product: any, _settings: Record<string, string>): string | null {
  // Bot shows ONLY the admin-uploaded GIF/MP4. Website images and supplier
  // images are never sent to Telegram.
  const raw = String(product?.bot_media_url ?? "").trim();
  if (!raw || /\s/.test(raw)) return null;
  return raw;
}

/**
 * Replace a text message in place. Telegram refuses editMessageText on media
 * messages (photo banners), so those are deleted and re-sent as text — this is
 * what keeps buttons under a product banner responsive.
 */
export async function renderText(
  chatId: number,
  messageId: number | undefined,
  text: string,
  kb?: Button[][],
  fromMedia = false,
) {
  if (messageId && !fromMedia) {
    const res = await editMessage(chatId, messageId, text, kb);
    if (res?.ok !== false || /not modified/i.test(res.description ?? "")) {
      await dropCardMedia(chatId, messageId);
      return;
    }
  }
  // Send first, delete after: if the new message fails the user keeps the old
  // view instead of an empty chat.
  const sent = await say(chatId, text, kb);
  if (sent?.ok === false) {
    console.error("[bot] view rejected by Telegram:", sent.error_code, sent.description);
    return;
  }
  if (messageId) await deleteMessage(chatId, messageId).catch(() => undefined);
  await dropCardMedia(chatId, messageId);
}

/**
 * A product video / Telegram file cannot ride inside the details card, so it is
 * a separate message above it. Remember which card it belongs to and remove it
 * the moment that card is replaced, so an old product's media never sits above
 * the next view.
 */
const cardMedia = new Map<number, { card: number; media: number }>();
async function dropCardMedia(chatId: number, cardId: number | undefined) {
  const held = cardMedia.get(chatId);
  if (!held || !cardId || held.card !== cardId) return;
  cardMedia.delete(chatId);
  await deleteMessage(chatId, held.media).catch(() => undefined);
}
function rememberCardMedia(chatId: number, card: unknown, media: unknown) {
  if (typeof card !== "number" || typeof media !== "number") return;
  if (cardMedia.size >= 5000) cardMedia.delete(cardMedia.keys().next().value as number);
  cardMedia.set(chatId, { card, media });
}

/**
 * Render a view that may carry a banner image. Photo messages cannot be turned
 * into text messages (and vice-versa), so the old message is replaced.
 */
async function showView(
  chatId: number,
  messageId: number | undefined,
  view: { text: string; kb?: Button[][]; photo?: string | null },
  fromMedia = false,
) {
  if (!view.photo) {
    await renderText(chatId, messageId, view.text, view.kb, fromMedia);
    return;
  }

  // Image/GIF/MP4 rides on top of the details card as ONE rich message, so navigating replaces this single message and old media never stacks up.
  const mediaTag = /<table\b/i.test(view.text) ? productMediaTag(view.photo) : null;
  if (mediaTag) {
    await renderText(chatId, messageId, mediaTag + view.text, view.kb, fromMedia);
    return;
  }

  // Native tables must go through the rich text sender, never a media caption.
  const short = view.text.length <= CAPTION_LIMIT && !/<table\b/i.test(view.text);
  const res = await sendAnimation(
    chatId,
    view.photo,
    short ? view.text : undefined,
    short ? view.kb : undefined,
  );

  if (!res.ok) {
    // Telegram could not fetch the banner — never lose the product details.
    const sent = await say(chatId, view.text, view.kb);
    if (sent?.ok !== false && messageId) {
      await deleteMessage(chatId, messageId).catch(() => undefined);
      await dropCardMedia(chatId, messageId);
    }
    return;
  }
  if (messageId) await deleteMessage(chatId, messageId).catch(() => undefined);
  await dropCardMedia(chatId, messageId);
  defer(() => trackMessage(chatId, res?.result?.message_id));
  if (!short) {
    const card = await say(chatId, view.text, view.kb);
    rememberCardMedia(chatId, card?.result?.message_id, res?.result?.message_id);
  }
}


/* ------------------------------------------------------------------- user */

export async function upsertUser(from: any, startPayload?: string) {
  const telegram_id = from.id as number;
  const { data: existing } = await db
    .from("bot_users")
    .select("*")
    .eq("telegram_id", telegram_id)
    .maybeSingle();

  if (existing) {
    const changed =
      (from.username ?? null) !== (existing.username ?? null) ||
      (from.first_name ?? null) !== (existing.first_name ?? null) ||
      (from.last_name ?? null) !== (existing.last_name ?? null);
    // Profile refresh is invisible to the user → run it in the background.
    if (changed) {
      defer(() =>
        db
          .from("bot_users")
          .update({
            username: from.username ?? existing.username,
            first_name: from.first_name ?? existing.first_name,
            last_name: from.last_name ?? existing.last_name,
          })
          .eq("telegram_id", telegram_id),
      );
    }
    return { ...existing, username: from.username ?? existing.username };
  }

  let referred_by: number | null = null;
  if (startPayload && startPayload.startsWith("ref_") && await currentReferralMode() !== 'off') {
    const code = startPayload.slice(4);
    const { data: ref } = await db
      .from("bot_users")
      .select("telegram_id")
      .eq("ref_code", code)
      .maybeSingle();
    if (ref && ref.telegram_id !== telegram_id) referred_by = ref.telegram_id;
  }

  const { data: created, error: insertError } = await db
    .from("bot_users")
    .insert({
      telegram_id,
      username: from.username ?? null,
      first_name: from.first_name ?? null,
      last_name: from.last_name ?? null,
      ref_code: refCode(),
      referred_by,
    })
    .select("*")
    .maybeSingle();
  if (insertError) {
    console.error("User creation failed:", JSON.stringify(insertError));
    throw new Error(`User registration failed: ${insertError.message}`);
  }

  if (referred_by) {
    const { data: r } = await db
      .from("bot_users")
      .select("referral_count")
      .eq("telegram_id", referred_by)
      .maybeSingle();
    await db
      .from("bot_users")
      .update({ referral_count: Number(r?.referral_count ?? 0) + 1 })
      .eq("telegram_id", referred_by);
  }
  return created;
}

async function getUser(telegramId: number) {
  const { data } = await db.from("bot_users").select("*").eq("telegram_id", telegramId).maybeSingle();
  return data;
}

/* ------------------------------------------------------------------ views */

async function productWebsiteDestination(productId: string | undefined): Promise<TelegramWebsiteDestination> {
  if (!productId) return "/store";
  try {
    const slugs = await currentSlugs([productId]);
    return telegramWebsiteDestination(`/store/${slugs[productId] ?? productId}`);
  } catch {
    // Existing UUID product routes resolve to their canonical slug; never break bot checkout on a slug read failure.
    return telegramWebsiteDestination(`/store/${productId}`);
  }
}

async function websiteButtonRow(settings: Record<string, string>, websiteOwner: number | null, destination: TelegramWebsiteDestination = "/"): Promise<Button[]> {
  if (!websiteOwner) return [];
  try {
    const url = await issueTelegramWebsiteLogin(db, websiteOwner, siteUrl(settings), destination);
    return websiteOrderRow(iconUrlButton(settings, "website", url));
  } catch {
    // Never replace a failed private login link with an unauthenticated shop URL.
    return [];
  }
}

async function homeKeyboard(settings: Record<string, string>, websiteOwner: number | null, _user?: any): Promise<Button[][]> {
  const topColor = btnColor(settings, "menu");
  const btn = (key: HomeMenuKey, b: Button) => styled(b, homeMenuColor(key, topColor));
  return [
    await websiteButtonRow(settings, websiteOwner),
    [
      btn("shop", iconButton(settings, "shop", "shop:0")),
      btn("cart", iconButton(settings, "cart", "cart")),
      btn("orders", iconButton(settings, "orders", "orders")),
    ],


    [
      btn("wallet", iconButton(settings, "wallet", "wallet")),
      btn("freebies", iconButton(settings, "freebies", "freebies")),
      btn("profile", iconButton(settings, "profile", "profile")),
    ],
    [btn("referral", iconButton(settings, "referral", "refstore"))],
    [
      btn("support", iconButton(settings, "support", "support")),
      btn(
        "emails",
        iconUrlButton(
          settings,
          "emails",
          (settings["emails_trials_link"] || "").trim() || DEFAULT_EMAILS_LINK,
        ),
      ),
    ],
    [
      btn("api", iconButton(settings, "api", "api")),
      btn("clear", iconButton(settings, "clear", "clear")),
    ],
    [btn("vendor", iconButton(settings, "vendor", "ven:open"))],
  ].filter((row) => row.length > 0);
}

async function homeText(user: any) {
  const s = await getSettings();
  const { current } = tierInfo(user?.total_spent);
  return buildStartMessage({
    greeting: `${uiIconHtml(s, "home_greet")} ${escapeHtml(uiText(s, "home_greet"))}, <b>${escapeHtml(user?.first_name ?? "friend")}</b>`,
    rows: [
      [uiTag(s, "prof_username"), user?.username ? `<code>@${escapeHtml(user.username)}</code>` : "—"],
      [uiTag(s, "prof_userid"), `<code>${escapeHtml(String(user?.telegram_id ?? "—"))}</code>`],
      [uiTag(s, "prof_member"), `<b>${escapeHtml(current.name)}</b>${current.discount ? ` · ${current.discount}% off` : ""}`],
      [uiTag(s, "prof_balance"), `<code>${money(user?.balance)}</code>`],
      [uiTag(s, "prof_spent"), `<code>${money(user?.total_spent)}</code>`],
    ],
    choose: uiTag(s, "home_choose"),
    banner: startBannerUrl(s),
    inviteLink: user?.ref_code ? refLink(s, user) : null,
    community: communityJoinRow(s),
  });
}

/** Start screen: one card (banner, table, copy/join buttons) carrying the bottom menu, then the menu buttons. */
async function sendHome(chatId: number, user: any, settings: Record<string, string>, websiteOwner: number | null) {
  return sayWithBottomMenu(chatId, await homeText(user), settings, await homeKeyboard(settings, websiteOwner, user));
}

/* --------------------------------------------------- profile & referrals */

const TIERS = [
  { name: "Bronze", key: "tier_bronze" as UiKey, min: 0, discount: 0, priority: false, perk: "welcome tier" },
  { name: "Silver", key: "tier_silver" as UiKey, min: 10, discount: 1, priority: true, perk: "priority support" },
  { name: "Gold", key: "tier_gold" as UiKey, min: 50, discount: 2, priority: true, perk: "early access to flash deals" },
  { name: "Platinum", key: "tier_platinum" as UiKey, min: 200, discount: 4, priority: true, perk: "VIP support + bonus drops" },
  { name: "Diamond", key: "tier_diamond" as UiKey, min: 500, discount: 5, priority: true, perk: "highest tier" },
];


function tierInfo(totalSpent: number) {
  const spent = Number(totalSpent || 0);
  const idx = Math.max(0, TIERS.findIndex((t, i) => spent >= t.min && (!TIERS[i + 1] || spent < TIERS[i + 1]!.min)));
  const current = TIERS[idx]!;
  const next = TIERS[idx + 1];
  return { current, next, spent, remaining: next ? Math.max(0, next.min - spent) : 0 };
}

function refLink(settings: Record<string, string>, user: any) {
  return `https://t.me/${settings["bot_username"] || "your_bot"}?start=ref_${user.ref_code}`;
}

function fmtDate(v?: string | null) {
  if (!v) return "—";
  return new Date(v).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

async function profileView(chatId: number, user: any) {
  const s = await getSettings();
  const { count } = await db
    .from("orders")
    .select("id", { count: "exact", head: true })
    .eq("telegram_id", chatId);
  const { current, next, remaining } = tierInfo(user.total_spent);
  const link = refLink(s, user);

  const text =
    bannerImg(sectionBannerUrl(s, "profile_banner_url")) +
    `${sectionHead(s, "profile", `<b>${escapeHtml(uiText(s, "prof_title").toUpperCase().split("").join(" "))}</b>`)}\n` +
    buildProfileDetails({
      account: [
        [uiTag(s, "prof_username"), user.username ? "@" + escapeHtml(user.username) : "—"],
        [uiTag(s, "prof_userid"), `<code>${user.telegram_id}</code>`],
        [uiTag(s, "prof_member"), `<b>${escapeHtml(current.name)}</b> <i>(${escapeHtml(current.perk)})</i>`],
        [uiTag(s, "prof_orders_btn"), `<b>${count ?? 0}</b>`],
        [uiTag(s, "prof_since"), fmtDate(user.created_at)],
      ],
      wallet: [[uiTag(s, "prof_balance"), `<b>${money(user.balance)}</b>`], [uiTag(s, "prof_spent"), money(user.total_spent)]],
      referrals: [
        [uiTag(s, "prof_refs"), String(user.referral_count ?? 0)],
        [uiTag(s, "prof_earning"), money(user.referral_earnings)],
        [uiTag(s, "prof_link"), `<code>${escapeHtml(link)}</code>`],
      ],
    }) +
    `──────────────\n` +
    (next
      ? `${uiTag(s, "tier_next")}: <b>${escapeHtml(next.name)}</b> — spend ${money(remaining)} more\n`
      : `${uiTag(s, "tier_current")}: highest tier reached\n`);

  const kb: Button[][] = [
    [uiBtn(s, "prof_orders_btn", "orders"), uiBtn(s, "prof_refer_btn", "refstore")],
    ...(user.ref_code ? [[profileCopyButton(s, link)]] : []),
    [uiUrlBtn(s, "prof_share_btn", shareUrl(s, user))],
    [uiBtn(s, "prof_tiers_btn", "tiers")],
    [uiBtn(s, "prof_back_btn", "home")],
  ];
  return { text, kb };
}

function profileCopyButton(settings: Record<string, string>, link: string): Button {
  const { callback_data: _callback, ...icon } = uiBtn(settings, "ref_copy_btn", "refcopy");
  return { ...referralCopyButton(link), ...icon };
}

function shareUrl(settings: Record<string, string>, user: any) {
  const link = refLink(settings, user);
  const msg = settings["referral_share_text"] || `Join ${settings["bot_name"] || "our shop"} — AI & SaaS products with wallet checkout.`;
  return `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(msg)}`;
}

async function referralView(user: any) {
  const s = await getSettings();
  const pct = Number(s["referral_percent"] || 0);
  const link = refLink(s, user);
  const text =
    `${sectionHead(s, "referral", `<b>${escapeHtml(uiText(s, "ref_title").toUpperCase().split("").join(" "))}</b>`)}\n` +
    `──────────────\n` +
    `${uiTag(s, "ref_rate")}: you earn <b>${pct}%</b> of the profit each purchase your friends make brings the shop, added to your balance once the order is completed.\n\n` +
    `${uiTag(s, "prof_refs")}: <b>${user.referral_count ?? 0}</b>\n` +
    `${uiTag(s, "prof_earning")}: <b>${money(user.referral_earnings)}</b>\n\n` +
    `${uiTag(s, "prof_link")}\n<code>${escapeHtml(link)}</code>\n` +
    `<i>Tap the link to copy, or use the share button below.</i>`;
  const kb: Button[][] = [
    [uiUrlBtn(s, "ref_share_btn", shareUrl(s, user))],
    [uiBtn(s, "ref_list_btn", "ref:list"), uiBtn(s, "prof_tiers_btn", "tiers")],
    [uiBtn(s, "refcomm_btn", "refcomm:0")],
    [styled(uiBtn(s, "ref_profile_btn", "profile"), "danger")],
  ];
  return { text, kb };
}

async function referralListView(user: any) {
  const s = await getSettings();
  const { data: rows } = await db
    .from("bot_users")
    .select("username,first_name,total_spent,created_at")
    .eq("referred_by", user.telegram_id)
    .order("created_at", { ascending: false })
    .limit(20);
  const list = (rows ?? []).length
    ? (rows ?? [])
        .map(
          (r: any, i: number) =>
            `${i + 1}. <b>${escapeHtml(maskUsername(r.username, r.first_name))}</b> — spent ${money(
              r.total_spent,
            )} <i>(${fmtDate(r.created_at)})</i>`,
        )
        .join("\n")
    : "No referrals yet — share your link to start earning.";
  const text =
    `<b>M Y   R E F E R R A L S</b>\n──────────────\n${list}\n──────────────\n` +
    `${uiTag(s, "prof_earning")}: <b>${money(user.referral_earnings)}</b>\n` +
    `<i>Open Referral Commission History to see what each purchase paid you.</i>`;
  const kb: Button[][] = [
    [uiUrlBtn(s, "ref_share_btn", shareUrl(s, user))],
    [uiBtn(s, "refcomm_btn", "refcomm:0")],
    [styled(uiBtn(s, "ref_profile_btn", "profile"), "danger")],
  ];
  return { text, kb };
}

async function tiersView(user: any) {
  const s = await getSettings();
  const { current, next, remaining, spent } = tierInfo(user.total_spent);
  const ladder = TIERS.map((t) => {
    const you = t.name === current.name;
    const head = `${you ? uiIconHtml(s, "tier_you") + " " : ""}${uiIconHtml(s, t.key)} <b>${escapeHtml(
      uiText(s, t.key) || t.name,
    )}</b>${you ? ` <i>${escapeHtml(uiText(s, "tier_you"))}</i>` : ""}`;
    const rows = [
      `   ${uiTag(s, "tier_from")}   <b>${money(t.min)}</b>`,
      `   ${uiTag(s, "tier_discount")}   <b>${t.discount}%</b>`,
    ];
    if (t.priority) rows.push(`   ${uiIconHtml(s, "tier_priority")} <i>${escapeHtml(uiText(s, "tier_priority"))}</i>`);
    return `${head}\n${rows.join("\n")}`;
  }).join("\n\n");

  const text =
    `<b>${escapeHtml(uiText(s, "tier_title").toUpperCase().split("").join(" "))}</b>\n` +
    `──────────────\n` +
    `${uiTag(s, "tier_spend")}  <b>${money(spent)}</b>\n\n` +
    `${ladder}\n` +
    `──────────────\n` +
    (next
      ? `${uiIconHtml(s, "tier_progress")} ${escapeHtml(uiText(s, "tier_progress"))} <b>${money(
          remaining,
        )}</b> more to reach ${uiIconHtml(s, next.key)} <b>${escapeHtml(uiText(s, next.key) || next.name)}</b>`
      : `${uiIconHtml(s, "tier_progress")} You are at the highest tier 🎉`);

  const kb: Button[][] = [
    [uiBtn(s, "prof_refer_btn", "refstore")],
    [uiBtn(s, "tier_back", "profile")],
  ];
  return { text, kb };
}


/* -------------------------------------------------------------- support */

const DEFAULT_SUPPORT_LINK = "https://t.me/QORIXadmin";

function supportHandle(link: string) {
  const m = link.match(/t\.me\/([A-Za-z0-9_]+)/);
  return m ? `@${m[1]}` : link;
}

async function supportView() {
  const s = await getSettings();
  const link = (s["support_link"] || "").trim() || DEFAULT_SUPPORT_LINK;
  const handle = supportHandle(link);
  const body =
    (s["support_text"] || "").trim() ||
    "Need help? Tap <b>Create Ticket</b> below to chat with our team.";
  const rules =
    (s["support_rules"] || "").trim() ||
    "• Response time can vary from <b>24 to 72 hours</b>. Please be patient and do not create duplicate tickets.\n" +
      "• Refunds eligible <b>strictly as per product description</b> terms &amp; time.\n" +
      "• <b>Video Proof:</b> Uncut video of purchase &amp; issue is mandatory for refund/replacement <i>(if stated in product description)</i>. No video = no refund.\n" +
      "• Technical assistance is provided for all orders.";
  const text =
    `${sectionHead(s, "support", `<b>${escapeHtml(uiText(s, "sup_title"))}</b>`)}\n──────────────\n${body}\n\n` +
    `⚠️ <b>Support Rules:</b>\n${rules}\n──────────────\n` +
    `${uiTag(s, "sup_admin")} — <a href="${escapeHtml(link)}">${escapeHtml(handle)}</a>`;
  const kb: Button[][] = [
    [{ text: "🆘 Create Support Ticket", callback_data: "sup:new" }],
    [{ text: "🎫 My Tickets", callback_data: "sup:list" }],
    [uiBtn(s, "sup_back", "home")],
  ];

  return { text, kb };
}

/* ------------------------------------------------------- support tickets */

function ticketCode(no: number | string) {
  return `#T${String(no).padStart(4, "0")}`;
}

async function ticketListView(telegramId: number) {
  const { data } = await db
    .from("support_tickets")
    .select("id,ticket_no,subject,status,updated_at")
    .eq("telegram_id", telegramId)
    .order("created_at", { ascending: false })
    .limit(10);
  const rows = (data ?? []) as any[];
  const kb: Button[][] = rows.map((t) => [
    {
      text: `${t.status === "open" ? "🟢" : "⚪️"} ${ticketCode(t.ticket_no)} · ${String(t.subject || "Ticket").slice(0, 28)}`,
      callback_data: `sup:t:${t.id}`,
    },
  ]);
  kb.push([{ text: "🆘 Create Support Ticket", callback_data: "sup:new" }]);
  kb.push([styled({ text: "⬅️ Back", callback_data: "support" }, "danger")]);
  return {
    text: rows.length
      ? `🎫 <b>My Tickets</b>\n──────────────\nTap a ticket to read the conversation or reply.`
      : `🎫 <b>My Tickets</b>\n──────────────\nYou have no tickets yet.`,
    kb,
  };
}

async function ticketView(ticketId: string, viewer: "user" | "admin") {
  const { data: t } = await db.from("support_tickets").select("*").eq("id", ticketId).maybeSingle();
  // Customer opened the thread → admin replies count as "Seen" in the admin inbox.
  if (t && viewer === "user" && Number((t as any).unread_user ?? 0) > 0) {
    await db.from("support_tickets").update({ unread_user: 0 }).eq("id", ticketId);
  }
  if (!t) return { text: "❌ Ticket not found.", kb: [[styled({ text: "⬅️ Back", callback_data: "support" }, "danger")]] as Button[][] };
  const { data: msgs } = await db
    .from("support_messages")
    .select("sender,sender_name,body,created_at")
    .eq("ticket_id", ticketId)
    .order("created_at", { ascending: true })
    .limit(30);
  const lines = (msgs ?? []).map((m: any) => {
    const who = m.sender === "admin" ? "🛡 <b>Support</b>" : "👤 <b>You</b>";
    const whoAdmin = m.sender === "admin" ? "🛡 <b>Support</b>" : `👤 <b>${escapeHtml(m.sender_name || "User")}</b>`;
    return `${viewer === "admin" ? whoAdmin : who}\n${escapeHtml(String(m.body)).slice(0, 900)}`;
  });
  const head =
    `🎫 <b>Ticket ${ticketCode(t.ticket_no)}</b> · ${t.status === "open" ? "🟢 open" : "⚪️ closed"}\n` +
    (viewer === "admin"
      ? `👤 ${t.username ? "@" + escapeHtml(t.username) : "—"} · <code>${t.telegram_id}</code>\n`
      : "") +
    `──────────────\n`;
  const kb: Button[][] =
    viewer === "admin"
      ? [
          [{ text: "✍️ Reply", callback_data: `adm:tkr:${t.id}` }],
          t.status === "open"
            ? [{ text: "✅ Close ticket", callback_data: `adm:tkc:${t.id}` }]
            : [{ text: "♻️ Reopen ticket", callback_data: `adm:tko:${t.id}` }],
          [styled({ text: "⬅️ Tickets", callback_data: "adm:tk" }, "danger")],
        ]
      : [
          ...(t.status === "open"
            ? [
                [{ text: "✍️ Reply", callback_data: `sup:r:${t.id}` }],
                [{ text: "✅ Close ticket", callback_data: `sup:c:${t.id}` }],
              ]
            : []),
          [styled({ text: "⬅️ My Tickets", callback_data: "sup:list" }, "danger")],
        ];
  return { text: head + (lines.join("\n\n") || "<i>No messages yet.</i>"), kb };
}

async function createTicket(user: any, body: string) {
  const subject = body.replace(/\s+/g, " ").trim().slice(0, 60) || "Support request";
  const { data: t } = await db
    .from("support_tickets")
    .insert({
      telegram_id: user.telegram_id,
      username: user.username ?? null,
      subject,
      status: "open",
      last_message: body.slice(0, 500),
      unread_admin: 1,
    })
    .select("*")
    .maybeSingle();
  if (!t) return null;
  await db.from("support_messages").insert({
    ticket_id: t.id,
    sender: "user",
    sender_name: user.username || user.first_name || String(user.telegram_id),
    body,
  });
  await notifyAdmins(
    `🆘 <b>New support ticket ${ticketCode(t.ticket_no)}</b>\n` +
      `👤 ${user.username ? "@" + escapeHtml(user.username) : escapeHtml(user.first_name ?? "user")} · <code>${user.telegram_id}</code>\n` +
      `──────────────\n${escapeHtml(body).slice(0, 900)}`,
    [[{ text: "✍️ Open & reply", callback_data: `adm:tk:${t.id}` }]],
  );
  return t;
}

/** Post a reply into a ticket and push it to the other side. */
export async function postTicketReply(
  ticketId: string,
  sender: "user" | "admin",
  body: string,
  senderName?: string,
) {
  const { data: t } = await db.from("support_tickets").select("*").eq("id", ticketId).maybeSingle();
  if (!t) throw new Error("Ticket not found");
  await db.from("support_messages").insert({
    ticket_id: ticketId,
    sender,
    sender_name: senderName ?? (sender === "admin" ? "Support" : null),
    body,
  });
  await db
    .from("support_tickets")
    .update({
      last_message: body.slice(0, 500),
      status: t.status === "closed" ? "open" : t.status,
      unread_admin: sender === "user" ? Number(t.unread_admin ?? 0) + 1 : 0,
      unread_user: sender === "admin" ? Number(t.unread_user ?? 0) + 1 : 0,
      updated_at: new Date().toISOString(),
    })
    .eq("id", ticketId);

  if (sender === "admin" && t.telegram_id) {
    await sendMessage(
      Number(t.telegram_id),
      `🛡 <b>Support reply · ${ticketCode(t.ticket_no)}</b>\n──────────────\n${escapeHtml(body)}`,
      [
        [{ text: "✍️ Reply", callback_data: `sup:r:${t.id}` }],
        [{ text: "🎫 My Tickets", callback_data: "sup:list" }],
      ],
    );
  }
  if (sender === "user") {
    await notifyAdmins(
      `💬 <b>Ticket ${ticketCode(t.ticket_no)} · new reply</b>\n` +
        `👤 <code>${t.telegram_id}</code>\n──────────────\n${escapeHtml(body).slice(0, 900)}`,
      [[{ text: "✍️ Open & reply", callback_data: `adm:tk:${t.id}` }]],
    );
  }
  return true;
}

/** Close or reopen a ticket and tell the customer. */
export async function setTicketStatus(ticketId: string, status: "open" | "closed", by: "user" | "admin") {
  const { data: t } = await db.from("support_tickets").select("*").eq("id", ticketId).maybeSingle();
  if (!t) throw new Error("Ticket not found");
  await db.from("support_tickets").update({ status, updated_at: new Date().toISOString() }).eq("id", ticketId);
  if (by === "admin" && t.telegram_id) {
    await sendMessage(
      Number(t.telegram_id),
      status === "closed"
        ? `✅ <b>Ticket ${ticketCode(t.ticket_no)} closed.</b>\nThanks for contacting support — open a new ticket any time.`
        : `♻️ <b>Ticket ${ticketCode(t.ticket_no)} reopened.</b>`,
      [[{ text: "🎫 My Tickets", callback_data: "sup:list" }]],
    );
  }
  if (by === "user") {
    await notifyAdmins(`✅ Customer closed ticket ${ticketCode(t.ticket_no)} (<code>${t.telegram_id}</code>).`);
  }
  return true;
}

/** Bot-admin ticket list. */
async function admTicketsView() {
  const { data } = await db
    .from("support_tickets")
    .select("id,ticket_no,username,telegram_id,subject,status,unread_admin")
    .order("updated_at", { ascending: false })
    .limit(15);
  const rows = (data ?? []) as any[];
  const kb: Button[][] = rows.map((t) => [
    {
      text: `${t.status === "open" ? "🟢" : "⚪️"}${Number(t.unread_admin) > 0 ? "🔔" : ""} ${ticketCode(t.ticket_no)} · ${
        t.username ? "@" + t.username : t.telegram_id
      }`,
      callback_data: `adm:tk:${t.id}`,
    },
  ]);
  kb.push(ADM_BACK[0]!);
  return {
    text: rows.length
      ? `🎫 <b>Support tickets</b> (${rows.length})\nTap a ticket to read and reply.`
      : "🎫 <b>Support tickets</b>\n\nNo tickets yet.",
    kb,
  };
}

/** Support callbacks for customers. Returns true when handled. */
async function handleSupportCallback(
  chatId: number,
  data: string,
  user: any,
  edit: (text: string, kb?: Button[][]) => Promise<void>,
): Promise<boolean> {
  if (data === "sup:new") {
    await setState(chatId, { ...((user.state ?? {}) as any), awaiting: "sup_new" });
    await edit(
      "🎟 <b>Create Support Ticket</b>\n\nPlease type and send your support inquiry or issue message below:\n\n" +
        "⚠️ <b>Friendly Reminder:</b> Refunds follow product description terms &amp; time. Keep an uncut video " +
        "recording ready if the product description requires it (No video = no refund). Technical help is always available!",
      [[{ text: "⛔️ Cancel", callback_data: "support" }]],
    );
    return true;
  }
  if (data === "sup:list") {
    const v = await ticketListView(chatId);
    await edit(v.text, v.kb);
    return true;
  }
  if (data.startsWith("sup:t:")) {
    const v = await ticketView(data.slice(6), "user");
    await edit(v.text, v.kb);
    return true;
  }
  if (data.startsWith("sup:r:")) {
    await setState(chatId, { ...((user.state ?? {}) as any), awaiting: "sup_reply", sup_ticket: data.slice(6) });
    await edit("✍️ Send your reply message for this ticket.", [
      [{ text: "⛔️ Cancel", callback_data: `sup:t:${data.slice(6)}` }],
    ]);
    return true;
  }
  if (data.startsWith("sup:c:")) {
    await setTicketStatus(data.slice(6), "closed", "user");
    const v = await ticketView(data.slice(6), "user");
    await edit(v.text, v.kb);
    return true;
  }
  return false;
}


/* ------------------------------------------------- referral credit store */
// Credits live in dedicated tables (referral_credits / referral_credit_events /
// referral_credit_purchases) — never in the fragile user.state JSON blob.

async function refCredits(telegramId: number) {
  const { data } = await db
    .from("referral_credits")
    .select("earned,spent")
    .eq("telegram_id", telegramId)
    .maybeSingle();
  return Math.max(0, Number(data?.earned ?? 0) - Number(data?.spent ?? 0));
}

async function refPurchases(telegramId: number) {
  const { data } = await db
    .from("referral_credit_purchases")
    .select("name,credits,created_at")
    .eq("telegram_id", telegramId)
    .order("created_at", { ascending: false })
    .limit(50);
  return (data ?? []) as { name: string; credits: number; created_at: string }[];
}

async function currentReferralMode() {
  const { data, error } = await db.from("bot_settings").select("value").eq("key", "referral_mode").maybeSingle();
  return referralMode(error ? "off" : data?.value);
}
async function refRewards(): Promise<{ id: string; name: string; credits: number }[]> {
  const { data, error } = await db.from("referral_product_rewards")
    .select("id,credits,products(name,is_active,supplier_id,owner_reseller_id,delivery_type)")
    .eq("is_active", true).order("created_at").limit(30);
  if (error) return [];
  return (data ?? []).filter((r: any) => r.products?.is_active && !r.products.supplier_id && !r.products.owner_reseller_id && r.products.delivery_type === "auto")
    .map((r: any) => ({ id: r.id, name: r.products.name, credits: Number(r.credits) }));
}

/**
 * Credit the inviter once the invited friend actually views a product.
 * Over the daily cap the credit is queued (never lost) and lands the next day.
 */
async function awardReferralCredit(user: any) {
  if (!user?.referred_by || await currentReferralMode() !== "points") return;

  const s = await getSettings();
  const per = Math.max(1, Number(s["referral_credit_per_invite"] || 1));
  const cap = Math.max(1, Number(s["referral_daily_cap"] || 10));

  const { data: awarded } = await db.rpc("referral_credit_award", {
    _inviter: Number(user.referred_by),
    _invitee: Number(user.telegram_id),
    _credits: per,
    _cap: cap,
  });

  if (Number(awarded ?? 0) > 0) {
    await sendMessage(
      Number(user.referred_by),
      `🎯 <b>+${Number(awarded)} referral credit!</b>\nYour invite just viewed a product. Open the Referral Store to spend your credits.`,
      [[uiBtn(s, "prof_refer_btn", "refstore")]],
    ).catch(() => undefined);
  }
}

/** Release any invites that were queued once the daily cap frees up. */
async function flushReferralCredits(user: any) {
  const s = await getSettings();
  const cap = Math.max(1, Number(s["referral_daily_cap"] || 10));
  await db.rpc("referral_credit_flush", { _inviter: Number(user.telegram_id), _cap: cap }).then(
    () => undefined,
    () => undefined,
  );
}

async function refStoreView(user: any) {
  const s = await getSettings();
  await flushReferralCredits(user);
  const credits = await refCredits(Number(user.telegram_id));
  const purchases = await refPurchases(Number(user.telegram_id));
  const { count: queued } = await db
    .from("referral_credit_events")
    .select("id", { count: "exact", head: true })
    .eq("inviter_telegram_id", Number(user.telegram_id))
    .eq("status", "pending");
  const per = Math.max(1, Number(s["referral_credit_per_invite"] || 1));
  const cap = Math.max(1, Number(s["referral_daily_cap"] || 10));
  const rate = 0;
  const rewards = await refRewards();
  const link = refLink(s, user);

  const text =
    `${sectionHead(s, "refstore", `<b>${escapeHtml(uiText(s, "ref_title").toUpperCase().split("").join(" "))}</b>`)}\n──────────────\n` +
    `<b>How it works</b>\n` +
    `• Invite a brand-new member with <b>your link</b> — each one earns you <b>${per} credit${per > 1 ? "s" : ""}</b>.\n` +
    `• The credit lands once your friend opens the shop and <b>views a product</b>.\n` +
    `• Up to <b>${cap} invites per day</b> are counted — extra invites simply wait for the next day.\n` +
    (rate > 0
      ? `• Spend credits on the rewards below, or redeem them to your wallet (<b>${money(rate)} per credit</b>).\n\n`
      : `• Spend credits on the rewards below.\n\n`) +
    `${uiTag(s, "prof_link")}\n<code>${escapeHtml(link)}</code>\n` +
    `${uiTag(s, "ref_code")}  <code>${escapeHtml(String(user.ref_code ?? ""))}</code>\n\n` +
    `${uiTag(s, "prof_refs")}  <b>${user.referral_count ?? 0}</b>\n` +
    `${uiTag(s, "ref_credits")}  <b>${credits}</b>` +
    (Number(queued ?? 0) > 0 ? `  <i>(+${queued} waiting for tomorrow)</i>` : "") +
    `\n\n` +
    (rewards.some((r) => credits >= r.credits)
      ? `<i>Tap a reward below to request admin approval.</i>`
      : `<i>Not enough credits for any reward yet — invite more friends${rate > 0 ? " or redeem your credits to your wallet" : ""}.</i>`);

  const kb: Button[][] = rewards.map((r) => {
    const key = credits >= r.credits ? ("ref_reward" as const) : ("ref_locked" as const);
    const btn = uiBtn(s, key, `refbuy:${r.id}`);
    const suffix =
      credits >= r.credits
        ? `(${uiText(s, "ref_reward")})`
        : `(${uiText(s, "ref_locked")} ${r.credits - credits} more)`;
    const icon = btn.text.replace(uiText(s, key), "").trim();
    return [{ ...btn, text: `${icon} ${r.name} | ${r.credits} ${suffix}`.trim(), style: "primary" as const }];
  });

  kb.push([
    uiUrlBtn(s, "ref_share_btn", shareUrl(s, user)),
    ...(rate > 0 ? [uiBtn(s, "ref_cash_btn", "refcash")] : []),
  ]);
  kb.push([
    uiBtn(s, "ref_purch_btn", "refbought", `(${purchases.length})`),
  ]);
  kb.push([styled(uiBtn(s, "ref_profile_btn", "profile"), "danger")]);
  return { text, kb };
}

async function refPurchasesView(user: any) {
  const s = await getSettings();
  const purchases = await refPurchases(Number(user.telegram_id));
  const { data: requests } = await db.from("referral_reward_requests")
    .select("product_name,credits,status").eq("telegram_id", Number(user.telegram_id))
    .order("created_at", { ascending: false }).limit(10);
  const requestText = (requests ?? []).map((r: any) => `• <b>${escapeHtml(String(r.product_name).slice(0, 80))}</b> — ${r.credits} points · <b>${escapeHtml(r.status)}</b>`).join("\n");
  const list = purchases.length
    ? purchases.slice(0, 10)
        .map(
          (p, i) =>
            `${i + 1}. <b>${escapeHtml(p.name.slice(0, 80))}</b> — ${p.credits} ${uiIconHtml(s, "ref_credits")} <i>(${fmtDate(p.created_at)})</i>`,
        )
        .join("\n")
    : "No reward claimed yet.";
  const text = `<b>${escapeHtml(uiText(s, "ref_purch_title"))}</b>\n──────────────\n${requestText ? requestText + "\n──────────────\n" : ""}${list}\n──────────────\n${uiIconHtml(
    s,
    "ref_credits",
  )} Credits left: <b>${await refCredits(Number(user.telegram_id))}</b>`;
  return { text, kb: [[uiBtn(s, "prof_refer_btn", "refstore")], [styled(uiBtn(s, "ref_profile_btn", "profile"), "danger")]] };
}


/** Reserve points and create a persistent admin request, never deliver at claim time. */
async function claimRefReward(user: any, rewardId: string) {
  const s = await getSettings();
  const kb = [[uiBtn(s, "prof_refer_btn", "refstore")]];
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rewardId)) return { text: "Please reopen Referral to select a current reward.", kb };
  const { data: result, error } = await db.rpc("request_referral_reward", { _tid: Number(user.telegram_id), _reward: rewardId });
  if (error || !result?.ok) return { text: result?.reason === "points" ? "Not enough points for this reward." : "This reward is currently unavailable. Please reopen Referral.", kb };
  return { text: "✅ <b>Reward request submitted</b>\nYour points are reserved. The admin will review your request before delivery. If rejected, your points are returned.", kb };
}

/** Convert credits into wallet balance at the configured rate. */
async function redeemRefCredits(user: any) {
  const s = await getSettings();
  const rate = Number(s["referral_redeem_rate"] || 0);
  const credits = await refCredits(Number(user.telegram_id));
  if (rate <= 0 || credits <= 0) {
    return { text: "You have no credits to redeem right now.", kb: [[uiBtn(s, "prof_refer_btn", "refstore")]] };
  }
  const { data: ok } = await db.rpc("referral_credit_spend", {
    _tid: Number(user.telegram_id),
    _credits: credits,
    _name: null,
  });
  if (!ok) {
    return { text: "Your credit balance just changed — please open the store again.", kb: [[uiBtn(s, "prof_refer_btn", "refstore")]] };
  }
  const amount = credits * rate;
  // Atomic credit (row-locked) so two redeems at once cannot lose an amount.
  await db.rpc("bot_user_credit", {
    _telegram_id: Number(user.telegram_id),
    _amount: amount,
    _type: "referral",
    _method: "wallet",
    _reference: null,
    _note: `Redeemed ${credits} referral credits`,
  });
  return {
    text: `💱 Redeemed <b>${credits}</b> credits → <b>${money(amount)}</b> added to your wallet.`,
    kb: [[uiBtn(s, "prof_refer_btn", "refstore")], [styled(uiBtn(s, "ref_profile_btn", "profile"), "danger")]],
  };
}



// Menu-only stock cache: product lists reuse counts for a few seconds so every
// click doesn't recount. Checkout/cart always re-read exact stock.
const MENU_STOCK_TTL_MS = 5_000;
let menuStockCache: { at: number; counts: Record<string, number> } | null = null;

async function menuStockCounts(): Promise<Record<string, number>> {
  if (menuStockCache && Date.now() - menuStockCache.at < MENU_STOCK_TTL_MS) return menuStockCache.counts;
  const counts: Record<string, number> = {};
  const batchSize = 500;
  for (let from = 0; ; from += batchSize) {
    const { data: stock, error } = await db.rpc("stock_counts")
      .order("product_id", { ascending: true })
      .range(from, from + batchSize - 1);
    if (error) throw new Error("Could not load stock");
    for (const s of ((stock ?? []) as any[])) counts[String(s.product_id)] = Number(s.available ?? 0);
    if ((stock?.length ?? 0) < batchSize) break;
  }
  menuStockCache = { at: Date.now(), counts };
  return counts;
}

// Menu-only product list cache (same 5s window as stock). Checkout re-reads the product row.
let menuProductsCache: { at: number; rows: any[] } | null = null;
async function menuProducts(): Promise<any[]> {
  if (menuProductsCache && Date.now() - menuProductsCache.at < MENU_STOCK_TTL_MS) return menuProductsCache.rows;
  const rows: any[] = [];
  const batchSize = 500;
  for (let from = 0; ; from += batchSize) {
    const { data, error } = await db
      .from("products")
      .select("*")
      .eq("is_active", true)
      .is("owner_reseller_id", null)
      .order("sort_order", { ascending: true })
      .order("id", { ascending: true })
      .range(from, from + batchSize - 1);
    if (error) throw new Error("Could not load products");
    rows.push(...(data ?? []));
    if ((data?.length ?? 0) < batchSize) break;
  }
  menuProductsCache = { at: Date.now(), rows };
  return rows;
}

async function productsWithStock(includeOutOfStock = false) {
  const { enabledSupplierIds, filterEnabledSupplierProducts, guardVisibleProducts } = await import("@/lib/suppliers/visibility-guard.server");
  const [products, counts, supplierIds] = await Promise.all([menuProducts(), menuStockCounts(), enabledSupplierIds(db)]);
  // Safety net: switched-off products and disabled suppliers never reach the bot menu.
  const rows = filterEnabledSupplierProducts(guardVisibleProducts(products ?? [], "bot"), supplierIds)
    .map((p: any) => ({
      ...p,
      stock: p.supplier_id ? Number(p.supplier_stock ?? 0) : (counts[p.id] ?? 0),
    }))
    // Out-of-stock products stay hidden until restocked (unlimited manual items
    // always show); pre-order products stay visible so buyers can queue.
    .filter((p: any) => includeOutOfStock || !isOutOfStock(p) || p.preorder_enabled === true);
  // Admin-pinned products (featured_rank 1,2,3…) always come first, in that
  // exact serial; everything else keeps the normal sort_order.
  const ordered = rows.sort((a: any, b: any) => {
    const ra = Number(a.featured_rank ?? 0) || Number.MAX_SAFE_INTEGER;
    const rb = Number(b.featured_rank ?? 0) || Number.MAX_SAFE_INTEGER;
    if (ra !== rb) return ra - rb;
    return Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0);
  });
  // Stock is the outer priority in every bot list; admin serial stays intact inside each group.
  return availableFirst(ordered);
}

const PAGE = 30;

function isFlash(p: any) {
  return Number(p.old_price ?? 0) > Number(p.price) && ((p.delivery_type === "manual" && !p.manual_stock_limited) || (p.stock ?? 0) > 0);
}

/** Category → product links (a product can sit in several categories). */
let categoryLinksCache: { at: number; value: { categories: any[]; byCat: Record<string, Set<string>> } } | null = null;
async function categoryLinks() {
  if (categoryLinksCache && Date.now() - categoryLinksCache.at < 15_000) return categoryLinksCache.value;
  const [{ data: cats }, { data: links }] = await Promise.all([
    db.from("categories").select("id,name,emoji,sort_order,channel,is_active").eq("is_active", true).order("sort_order"),
    db.from("product_categories").select("product_id,category_id"),
  ]);
  const byCat: Record<string, Set<string>> = {};
  for (const l of links ?? []) (byCat[l.category_id] ??= new Set()).add(l.product_id);
  // Admin "Hide from Bot" list removes categories from every bot category surface.
  let hidden = new Set<string>();
  try {
    const raw = (await getSettings())["telegram_hidden_category_ids"];
    const parsed = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed)) hidden = new Set(parsed.map(String));
  } catch { /* malformed setting → hide nothing */ }
  const categories = telegramCategories((cats ?? []).filter((c: any) => !hidden.has(String(c.id))));
  if (cats) categoryLinksCache = { at: Date.now(), value: { categories, byCat } };
  return { categories, byCat };
}

function productsOfCategory(products: any[], catId: string, byCat: Record<string, Set<string>>) {
  return categoryCatalogue(products, catId, byCat);
}

/** Category icon (Premium custom emoji id lives in bot_settings, glyph on the row). */
function catIcon(settings: Record<string, string>, cat: any) {
  return parseIconValue(settings[`cat_icon_${cat.id}`] ?? "", String(cat?.emoji || "📁"));
}

/** "All products" button icon — Premium custom emoji supported (cat_icon_all). */
function allProductsIcon(settings: Record<string, string>) {
  return parseIconValue(settings["cat_icon_all"] ?? "", "🗂");
}

/* ---------------------------------------- configurable button colours */

type ColorSlot =
  | "category"
  | "product"
  | "quantity"
  | "orders"
  | "pagination"
  | "wallet"
  | "api"
  | "nav"
  | "flash"
  | "top_category"
  | "menu";

const COLOR_SLOTS: { key: ColorSlot; label: string; def: ButtonStyle }[] = [
  { key: "category", label: "Category cards", def: "primary" },
  { key: "product", label: "Product cards", def: "primary" },
  { key: "quantity", label: "Quantity buttons", def: "primary" },
  { key: "orders", label: "Order list cards", def: "primary" },
  { key: "pagination", label: "Pagination (Prev/Next)", def: "primary" },
  { key: "wallet", label: "Wallet & payment buttons", def: "primary" },
  { key: "api", label: "Reseller API buttons", def: "primary" },
  { key: "flash", label: "Flash Deals button", def: "success" },
  { key: "top_category", label: "Top category cards", def: "success" },
  { key: "nav", label: "Navigation & actions", def: "default" },
  { key: "menu", label: "Main menu", def: "primary" },
];


const COLOR_LABEL: Record<ButtonStyle, string> = {
  primary: "🔵 Blue",
  success: "🟢 Green",
  danger: "🔴 Red",
  default: "⚪ Default",
};

const COLOR_ORDER: ButtonStyle[] = ["primary", "success", "danger", "default"];

/** Colour for a button slot — admin configurable via bot_settings (btn_color_<slot>). */
function btnColor(settings: Record<string, string>, slot: ColorSlot): ButtonStyle {
  const def = COLOR_SLOTS.find((s) => s.key === slot)?.def ?? "success";
  const v = String(settings[`btn_color_${slot}`] ?? "").trim().toLowerCase();
  return (COLOR_ORDER as string[]).includes(v) ? (v as ButtonStyle) : def;
}

function categoryButton(settings: Record<string, string>, cat: any, text: string, callback_data: string): Button {
  const { customId } = catIcon(settings, cat);
  return {
    text,
    callback_data,
    ...(customId ? { icon_custom_emoji_id: customId } : {}),
  };
}


/** Category picker — blue category buttons, green navigation buttons. */
async function shopView(page: number, chatId?: number) {
  if (await simpleShopEnabled()) return simpleShopView(page, chatId);
  const settings = await getSettings();
  const catalogue = await productsWithStock(true);
  const products = availableCatalogue(catalogue);
  const inStock = products.length;
  const flash = products.filter(isFlash);
  const { categories, byCat } = await categoryLinks();

  if (categories.length || products.length) {
    const kb: Button[][] = [];
    const catStyle = btnColor(settings, "category");
    const navStyle = btnColor(settings, "nav");
    if (flash.length)
      kb.push([styled(uiBtn(settings, "shop_flash", "flash", `(${flash.length})`), btnColor(settings, "flash"))]);
    // Admin-chosen top categories: two big buttons per row. Unset → legacy Gemini/Lovable/Muse.
    const savedTop = settings[TELEGRAM_TOP_CATEGORIES_KEY];
    const featured: any[] = savedTop != null
      ? pickTopCategories(categories as any[], parseTopProductIds(savedTop))
      : [/gemini/i, /lovable/i, /muse/i]
          .map((re) => categories.find((c: any) => re.test(String(c.name ?? ""))))
          .filter((c: any, i: number, a: any[]) => c && a.indexOf(c) === i);
    const gridCats = categories.filter((c: any) => !featured.includes(c));
    // One global stock partition: a sold-out featured category cannot sit above an in-stock grid category.
    const orderedCategories = stockedCategoriesFirst([...featured, ...gridCats], catalogue, byCat);
    const featuredIds = new Set(featured.map((c: any) => String(c.id)));
    const rows: Button[][] = [];
    for (let index = 0; index < orderedCategories.length;) {
      const first = orderedCategories[index]!;
      const isFeatured = featuredIds.has(String(first.id));
      const size = isFeatured ? 2 : 3;
      const group = [first];
      index += 1;
      while (index < orderedCategories.length && group.length < size && featuredIds.has(String(orderedCategories[index]!.id)) === isFeatured) {
        group.push(orderedCategories[index]!);
        index += 1;
      }
      rows.push(group.map((c: any) => {
        const ic = catIcon(settings, c);
        const base = featuredIds.has(String(c.id)) ? btnColor(settings, "top_category") : catStyle;
        return styled(categoryButton(settings, c, ic.customId ? c.name : `${ic.glyph} ${c.name}`, `cat:${c.id}:0`), categoryHasStock(catalogue, c.id, byCat) ? base : "danger");
      }));
    }
    // Admin-chosen top products below the categories, also partitioned by stock.
    const prodStyle = btnColor(settings, "product");
    const topProducts = availableFirst(browsableCatalogue(selectTopProducts(
      (await applyUserPrices(chatId, catalogue)) as any[],
      parseTopProductIds(settings[TELEGRAM_TOP_PRODUCTS_KEY]),
    )));
    for (const p of topProducts) {
      rows.push([styled(productIconButton(p,
        `${p.name} | ${money(p.price)} | ${(p.delivery_type === "manual" && !p.manual_stock_limited) ? "manual" : `📦 ${p.stock}`}`,
        `p:${p.id}`), prodRowStyle(p, prodStyle))]);
    }
    // Reserved: flash 1 + next 1 + prev 1 + all 1 + refresh 1 + cart/back 2.
    const paged = paginateRows(rows, 7 + kb.length - (flash.length ? 1 : 0), page);
    kb.push(...paged.rows);
    const catPage = paged.page;
    const catPages = paged.pages;

    const curPage = catPage;
    const pagStyle = btnColor(settings, "pagination");
    if (catPage + 1 < catPages)
      kb.push([styled(pageNavButton(settings, "next", `Next (${catPage + 2}/${catPages})`, `shop:${catPage + 1}`), pagStyle)]);
    if (catPage > 0)
      kb.push([styled(pageNavButton(settings, "prev", `Previous (${catPage}/${catPages})`, `shop:${catPage - 1}`), pagStyle)]);

    const allIc = allProductsIcon(settings);
    kb.push([
      styled(
        {
          text: allIc.customId ? "All products" : `${allIc.glyph} All products`,
          callback_data: "cat:all:0",
          ...(allIc.customId ? { icon_custom_emoji_id: allIc.customId } : {}),
        },
        navStyle,
      ),
    ]);
    kb.push([styled(iconButton(settings, "refresh", `shop:${curPage}`), navStyle)]);
    kb.push([
      styled(iconButton(settings, "cart", "cart"), navStyle),
      styled(iconButton(settings, "back", "home"), "danger"),
    ]);
    const text =
      `${sectionHead(settings, "shop", `${pageIconHtml(settings, "shop")} <b>C A T E G O R I E S</b>`)}\n\n` +
      `${uiIconHtml(settings, "shop_instock")} <b>${inStock}</b> ${uiText(settings, "shop_instock")}\n` +
      `<i>Every product is neatly organised by category — just tap a category below to browse and buy instantly.</i>\n\n🛍 <b>Happy shopping with QORIX!</b>`;
    // Admin banner rides in the same rich message as the category buttons, with a bordered table.
    const catBanner = categoriesBannerUrl(settings);
    if (catBanner) {
      const rich = buildProductsBannerCard({
        banner: catBanner,
        title: `${pageIconHtml(settings, "shop")} <b>C A T E G O R I E S</b>`,
        rows: [[`${uiIconHtml(settings, "shop_instock")} ${uiText(settings, "shop_instock")}`, `<b>${inStock}</b>`]],
        note: "Every product is neatly organised by category — just tap a category below to browse and buy instantly. 🛍 Happy shopping with QORIX!",
      });
      return { text: rich, kb };
    }
    return { text, kb };
  }

  return allProductsView(page, "all", chatId);
}

/** Read this switch fresh on each navigation so Classic rollback is immediate. */
async function simpleShopEnabled() {
  const { data, error } = await db.from("bot_settings").select("value").eq("key", SHOP_DESIGN_KEY).maybeSingle();
  return !error && shopDesign(data?.value) === "simple";
}

async function simpleShopView(page: number, chatId?: number) {
  const settings = await getSettings();
  const { categories, byCat } = await categoryLinks();
  const products = await applyUserPrices(chatId, await productsWithStock(true));
  const entries = simpleShopEntries(categories, products, byCat);
  const rowEntries: { inStock: boolean; row: Button[] }[] = entries.map(entry => {
    const single = entry.plans.length === 1 ? entry.plans[0] : undefined;
    if (single) return { inStock: entry.inStock, row: [styled(productIconButton(single, `${String(single.name).slice(0, 72)} · ${money(single.price)} · ${simplePlanStock(single)}`, `p:${single.id}`), entry.style)] };
    const ic = catIcon(settings, entry.category);
    const price = entry.minPrice === entry.maxPrice ? money(entry.minPrice) : `${money(entry.minPrice)}–${money(entry.maxPrice)}`;
    const stock = entry.unlimited ? "Unlimited" : `${entry.stock} left`;
    const label = `${ic.customId ? "" : `${ic.glyph} `}${String(entry.category.name).slice(0, 64)} ▸ ${entry.plans.length} Plans · ${price} · ${stock}`;
    return { inStock: entry.inStock, row: [styled(categoryButton(settings, entry.category, label, `cat:${entry.category.id}:0`), entry.style)] };
  });
  // Uncategorized products follow the same stock rule, without exposing hidden categories.
  const linked = new Set(Object.values(byCat).flatMap(ids => [...ids]));
  for (const p of browsableCatalogue(products).filter((p: any) => !p.category_id && !linked.has(p.id))) {
    rowEntries.push({ inStock: !isOutOfStock(p), row: [styled(productIconButton(p, `${String(p.name).slice(0, 72)} · ${money(p.price)} · ${simplePlanStock(p)}`, `p:${p.id}`), prodRowStyle(p, "success"))] });
  }
  const rows = [...rowEntries.filter(entry => entry.inStock), ...rowEntries.filter(entry => !entry.inStock)].map(entry => entry.row);
  const paged = paginateRows(rows, 8, page);
  const kb: Button[][] = [...paged.rows];
  if (products.some(isFlash)) kb.push([styled(uiBtn(settings, "shop_flash", "flash"), btnColor(settings, "flash"))]);
  if (selectTopProducts(products, parseTopProductIds(settings[TELEGRAM_VAULT_PRODUCTS_KEY])).length) kb.push([styled(uiBtn(settings, "shop_vault", "vault"), btnColor(settings, "flash"))]);
  if (paged.page > 0) kb.push([pageNavButton(settings, "prev", "Previous", `shop:${paged.page - 1}`)]);
  if (paged.page + 1 < paged.pages) kb.push([pageNavButton(settings, "next", "Next", `shop:${paged.page + 1}`)]);
  const allIc = allProductsIcon(settings);
  kb.push([{ text: allIc.customId ? "All products" : `${allIc.glyph} All products`, callback_data: "cat:all:0", ...(allIc.customId ? { icon_custom_emoji_id: allIc.customId } : {}) }]);
  kb.push([iconButton(settings, "refresh", `shop:${paged.page}`)]);
  kb.push([iconButton(settings, "cart", "cart"), iconButton(settings, "back", "home")]);
  const text = bannerImg(categoriesBannerUrl(settings)) +
    `<table bordered compact><tr><th colspan="2">${pageIconHtml(settings, "shop")} S H O P</th></tr>` +
    `<tr><td>In stock</td><td>${availableCatalogue(products).length}</td></tr></table>`;
  return { text, kb };
}

async function simpleCategoryView(page: number, catId: string, chatId?: number) {
  const settings = await getSettings();
  const { categories, byCat } = await categoryLinks();
  const cat = categories.find((c: any) => c.id === catId);
  const catalogue = await applyUserPrices(chatId, await productsWithStock(true));
  const plans = cat ? productsOfCategory(catalogue, catId, byCat) : [];
  const pages = Math.max(1, Math.ceil(plans.length / 8));
  const current = Math.max(0, Math.min(Number.isFinite(page) ? Math.floor(page) : 0, pages - 1));
  const slice = plans.slice(current * 8, current * 8 + 8);
  const kb: Button[][] = slice.map((p: any) => [styled(productIconButton(p, `${String(p.name).slice(0, 72)} · ${money(p.price)} · ${simplePlanStock(p)}`, `p:${p.id}`), prodRowStyle(p, "success"))]);
  const nav: Button[] = [];
  if (current > 0) nav.push(pageNavButton(settings, "prev", "Previous", `cat:${catId}:${current - 1}`));
  if (current + 1 < pages) nav.push(pageNavButton(settings, "next", "Next", `cat:${catId}:${current + 1}`));
  if (nav.length) kb.push(nav);
  kb.push([iconButton(settings, "refresh", `cat:${catId}:${current}`)]);
  kb.push([{ text: "« Back to Shop", callback_data: "shop:0" }, iconButton(settings, "cart", "cart")]);
  const ic = cat ? catIcon(settings, cat) : null;
  const heading = ic ? (ic.customId ? `<tg-emoji emoji-id="${ic.customId}">${escapeHtml(ic.glyph)}</tg-emoji>` : escapeHtml(ic.glyph)) : "";
  const banner = cat ? sectionBannerUrl(settings, categoryBannerKey(catId)) : null;
  const description = cat ? String(settings[categoryDescriptionKey(catId)] ?? "").slice(0, 500) : "";
  const text = buildCategoryPlansCard({
    banner,
    title: `${heading} ${escapeHtml(String(cat?.name ?? "Category unavailable").slice(0, 150))}`,
    description: escapeHtml(description),
    rows: slice.map((p: any) => [
      `${productIconHtml(p)} ${escapeHtml(String(p.name).slice(0, 72))}`,
      money(p.price), simplePlanStock(p),
    ]),
  });
  return { text, kb };
}

/** Flat product list — original shop page, optionally scoped to one category. */
/** Show a bot user's admin-set custom price from the very first screen (single-unit prices only). */
async function applyUserPrices<T extends any>(chatId: number | undefined, products: T[]): Promise<T[]> {
  if (!chatId || !products.length) return products;
  const custom = await userPricesFor(chatId, products.map((p: any) => String(p.id)));
  if (!Object.keys(custom).length) return products;
  return products.map((p: any) => {
    const cp = custom[String(p.id)];
    if (!cp || cp.min_qty > 1 || !(cp.price < Number(p.price))) return p;
    return { ...p, _public_price: Number(p.price), price: cp.price, _custom: true };
  });
}

async function allProductsView(page: number, catId: "all" | string = "all", chatId?: number) {
  if (catId !== "all" && await simpleShopEnabled()) return simpleCategoryView(page, catId, chatId);
  const settings = await getSettings();
  const catalogue = await productsWithStock(catId !== "all");
  const all = await applyUserPrices(chatId, catId === "all" ? availableCatalogue(catalogue) : catalogue);
  let title = "P R O D U C T S";
  // All Products: in-house first, then supplier products (stable, keeps existing order inside each group).
  let products = catId === "all"
    ? [...all.filter((p: any) => !p.supplier_id), ...all.filter((p: any) => p.supplier_id)]
    : all;
  let hasCategories = false;
  let subtitle = "";
  let categoryBanner: string | null = null;
  let categoryDescription = "";
  if (catId !== "all") {
    const { categories, byCat } = await categoryLinks();
    const cat = categories.find((c: any) => c.id === catId);
    products = cat ? productsOfCategory(all, catId, byCat) : [];
    if (cat) {
      const ic = catIcon(settings, cat);
      const iconHtml = ic.customId
        ? `<tg-emoji emoji-id="${ic.customId}">${escapeHtml(ic.glyph)}</tg-emoji>`
        : escapeHtml(ic.glyph);
      title = `${iconHtml} ${escapeHtml(String(cat.name).slice(0, 150))}`;
      subtitle = `<blockquote><b>${escapeHtml(String(cat.name))}</b>'s all products ${iconHtml}</blockquote>\n`;
      categoryBanner = sectionBannerUrl(settings, categoryBannerKey(catId));
      categoryDescription = escapeHtml(String(settings[categoryDescriptionKey(catId)] ?? "").slice(0, 500));
    }

    hasCategories = true;
  } else {
    const { categories } = await categoryLinks();
    hasCategories = categories.length > 0;
  }
  const back = catId === "all" ? "cat:all" : `cat:${catId}`;
  const inStock = availableCatalogue(products).length;
  const flash = products.filter(isFlash);
  // Bound category tables to eight plans; All Products keeps its existing page size.
  const pageSize = catId === "all" ? PAGE : 8;
  if (catId !== "all") page = Math.max(0, Math.min(Number.isFinite(page) ? Math.floor(page) : 0, Math.max(0, Math.ceil(products.length / pageSize) - 1)));
  const slice = products.slice(page * pageSize, page * pageSize + pageSize);
  const kb: Button[][] = [];
  const prodStyle = btnColor(settings, "product");
  const pageStyle = btnColor(settings, "pagination");
  const navStyle = btnColor(settings, "nav");
  if (flash.length && page === 0)
    kb.push([styled(uiBtn(settings, "shop_flash", "flash", `(${flash.length})`), btnColor(settings, "flash"))]);
  for (const p of slice) {
    kb.push([
      styled(
        productIconButton(
          p,
          `${p.name} | ${money(p.price)} | ${(p.delivery_type === "manual" && !p.manual_stock_limited) ? "manual" : `📦 ${p.stock}`}`,
          `p:${p.id}`,
        ),
        prodRowStyle(p, prodStyle),
      ),
    ]);
  }
  const nav: Button[] = [];
  if (page > 0) nav.push(styled(uiBtn(settings, "shop_prev", `${back}:${page - 1}`), pageStyle));
  if (products.length > (page + 1) * pageSize)
    nav.push(styled(uiBtn(settings, "shop_next", `${back}:${page + 1}`), pageStyle));
  if (nav.length) kb.push(nav);
  kb.push([styled(iconButton(settings, "refresh", `${back}:${page}`), navStyle)]);
  if (hasCategories)
    kb.push([
      catId === "all"
        ? styled(uiBtn(settings, "shop_categories", "shop:0"), navStyle)
         : styled(uiBtn(settings, "shop_back_cat", "shop:0"), "default"),
    ]);
  kb.push([
    styled(iconButton(settings, "cart", "cart"), navStyle),
    styled(iconButton(settings, "back", "home"), "danger"),
  ]);

  if (catId !== "all") {
    return {
      text: buildCategoryPlansCard({
        banner: categoryBanner,
        title,
        description: categoryDescription,
        rows: slice.map((p: any) => [
          `${productIconHtml(p)} ${escapeHtml(String(p.name).slice(0, 72))}`,
          money(p.price), simplePlanStock(p),
        ]),
      }),
      kb,
    };
  }

  const text =
    `${sectionHead(settings, "products", `${pageIconHtml(settings, "shop")} <b>${title}</b>`)}\n` +
    (subtitle ? subtitle : "\n") +
    `${uiIconHtml(settings, "shop_instock")} <b>${inStock}</b> ${uiText(settings, "shop_instock")}\n` +
    (flash.length
      ? `${uiTag(settings, "shop_flash")} — <b>${flash.length}</b> discounted item(s) live now\n`
      : "") +
    `<i>Tap a product below to view details.</i>`;
  // Admin banner (All Products only) rides in the same rich message as the cart/buttons.
  const banner = catId === "all" ? productsBannerUrl(settings) : null;
  if (banner) {
    const rich = buildProductsBannerCard({
      banner,
      title: `${pageIconHtml(settings, "shop")} <b>${title}</b>`,
      rows: [
        [`${uiIconHtml(settings, "shop_instock")} ${uiText(settings, "shop_instock")}`, `<b>${inStock}</b>`],
        ...(flash.length ? [[uiTag(settings, "shop_flash"), `<b>${flash.length}</b> discounted item(s) live now`] as [string, string]] : []),
      ],
      note: "Tap a product below to view details.",
    });
    return { text: rich, kb };
  }
  return { text, kb };
}

/** Flash / sale section — every product that currently runs a discount. */
/** Freebies — every zero-priced product can be claimed free once per window. */
async function freebiesView() {
  const settings = await getSettings();
  const products = (await productsWithStock()).filter(
    (p: any) => Number(p.price) <= 0 && ((p.delivery_type === "manual" && !p.manual_stock_limited) || p.stock > 0),
  );
  const head = `${uiIconHtml(settings, "free_title")} <b>${escapeHtml(uiText(settings, "free_title"))}</b>\n─────────────\n`;
  const freeTag = `${uiText(settings, "free_tag")}`;
  const intro =
    (settings["freebies_text"] || "").trim() ||
    "Every product below can be claimed <b>FREE</b> once per its free window.\n\n" +
      "After you claim, your next free claim unlocks when that window resets — until then you can still buy more at the normal price.";

  const navRows = (): Button[][] => [
    [uiBtn(settings, "free_refresh", "freebies")],
    [uiBtn(settings, "free_shop", "shop:0"), uiBtn(settings, "free_back", "home")],
  ];

  if (!products.length) {
    return {
      text: `${head}\n${intro}\n\n<i>No offer found — no free offers are running right now.</i>`,
      kb: navRows(),
    };
  }

  const kb: Button[][] = products
    .slice(0, 20)
    .map((p: any) => [productIconButton(p, `${p.name} | ${freeTag}`, `p:${p.id}`)]);
  for (const row of navRows()) kb.push(row);
  return {
    text: `${head}\n${intro}\n\n<i>Tap a product to claim:</i>`,
    kb,
  };

}

/** Reseller Vault — admin-picked products in serial order; sold-out picks stay, marked. */
async function vaultView(chatId?: number) {
  const settings = await getSettings();
  const picked = availableFirst(selectTopProducts(await productsWithStock(true), parseTopProductIds(settings[TELEGRAM_VAULT_PRODUCTS_KEY])));
  const products = (await applyUserPrices(chatId, picked)) as any[];
  const head = `${uiTag(settings, "shop_vault")}\n──────────────\n`;
  const prodStyle = btnColor(settings, "product");
  const kb: Button[][] = products.slice(0, 40).map((p: any) => {
    const out = isOutOfStock(p) && p.preorder_enabled !== true;
    const tail = out ? `${uiText(settings, "prod_out")}` : (p.delivery_type === "manual" && !p.manual_stock_limited) ? "manual" : `📦 ${p.stock}`;
    return [styled(productIconButton(p, `${p.name} | ${money(p.price)} | ${tail}`, `p:${p.id}`), prodRowStyle(p, prodStyle))];
  });
  kb.push([iconButton(settings, "refresh", "vault")]);
  kb.push([iconButton(settings, "shop", "shop:0"), iconButton(settings, "back", "home")]);
  return {
    text: products.length
      ? `${head}<i>Hand-picked best resale products — tap one to view details.</i>`
      : `${head}\nNothing in the vault right now. Check back soon!`,
    kb,
  };
}

async function flashView(chatId?: number) {
  const settings = await getSettings();
  const products = await applyUserPrices(chatId, (await productsWithStock()).filter(isFlash));
  const head = `${uiTag(settings, "shop_flash")}\n──────────────\n`;
  if (!products.length) {
    return {
      text: `${head}\nNo active deals right now. Check back soon!`,
      kb: [
        [iconButton(settings, "shop", "shop:0")],
        [iconButton(settings, "back", "home")],
      ] as Button[][],
    };
  }
  const rowsData = products.slice(0, 20).map((p: any) => {
    const off = Math.round((1 - Number(p.price) / Number(p.old_price)) * 100);
    return [`${productIconHtml(p)} <b>${escapeHtml(p.name)}</b>`, `<s>${money(p.old_price)}</s>`, `<b>${money(p.price)}</b>`, `-${off}%`] as [string, string, string, string];
  });
  const kb: Button[][] = products
    .slice(0, 20)
    .map((p: any) => [styled(productIconButton(p, `${p.name} · ${money(p.price)}`, `p:${p.id}`), prodRowStyle(p, "primary"))]);
  kb.push([iconButton(settings, "refresh", "flash")]);
  kb.push([iconButton(settings, "shop", "shop:0"), iconButton(settings, "back", "home")]);
  return {
    text: buildFlashDealsCard({
      banner: flashBannerUrl(settings),
      title: uiTag(settings, "shop_flash"),
      rows: rowsData,
      footer: `${uiTag(settings, "flash_timer")}<br/><i>Tap a product to grab it before the deal ends:</i>`,
    }),
    kb,
  };
}


/** "2d 3h 18m" style countdown, or null when the deadline passed / is unset. */
function countdown(iso?: string | null) {
  if (!iso) return null;
  const ms = new Date(iso).getTime() - Date.now();
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const m = Math.floor(ms / 60000);
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  const parts = [d ? `${d}d` : "", h ? `${h}h` : "", `${m % 60}m`].filter(Boolean);
  return parts.join(" ");
}

async function productView(productId: string, chatId?: number, websiteOwner: number | null = null) {
  const { data: raw } = await db.from("products").select("*").eq("id", productId).maybeSingle();
  const p: any = raw ? (await applyUserPrices(chatId, [raw]))[0] : raw;
  // Products switched off directly or through their supplier are hidden everywhere.
  if (!p || p.is_active === false || p.owner_reseller_id) return null;
  const { supplierProductEnabled } = await import("@/lib/suppliers/visibility-guard.server");
  if (!(await supplierProductEnabled(db, p))) return null;
  const [{ count }, { count: soldCount }] = await Promise.all([
    db
      .from("stock_items")
      .select("id", { count: "exact", head: true })
      .eq("product_id", productId)
      .eq("is_sold", false),
    db
      .from("orders")
      .select("id", { count: "exact", head: true })
      .eq("product_id", productId),
  ]);
  // Supplier products show the supplier's *live* number, not the last sync
  // snapshot, and the id is re-linked on the fly if the supplier rotated it.
  let supplierStock = Number(p.supplier_stock ?? 0);
  if (p.supplier_id) {
    const { refreshLiveStock } = await import("@/lib/suppliers/live-stock.server");
    const live = await refreshLiveStock(String(p.id));
    if (live) {
      supplierStock = live.stock;
      p.supplier_stock = live.stock;
      p.supplier_external_id = live.external_id;
    }
  }
  const stock = p.supplier_id ? supplierStock : (count ?? 0);
  const sold = soldCount ?? 0;
  const hasDrop = p.old_price && Number(p.old_price) > Number(p.price);
  const off = hasDrop
    ? Math.round((1 - Number(p.price) / Number(p.old_price)) * 100)
    : 0;

  const settings = await getSettings();
  const ends =
    countdown(settings[`flash_ends_${p.id}`] ?? null) ?? countdown(settings["flash_ends_at"] ?? null);

  let price = `<b>${money(p.price)}</b>`;
  if (hasDrop) {
    price = `<s>${money(p.old_price)}</s> → <b>${money(p.price)}</b> (-${off}%)`;
  } else if (p._custom) {
    price = `<s>${money(p._public_price)}</s> → <b>${money(p.price)}</b> <i>(your special price)</i>`;
  }
  const { bulkTiersFor } = await import("@/lib/bulk-discount.server");
  const bulk = await bulkTiersFor([p.id], "bot");
  const rows: Array<[string, string]> = [[uiTag(settings, "prod_price"), price]];
  if (hasDrop && ends) rows.push([uiTag(settings, "prod_ends"), escapeHtml(ends)]);
  if (p.delivery_type !== "manual" || p.manual_stock_limited)
    rows.push([uiTag(settings, "prod_stock"), isUnlimitedStock(stock) ? "<b>Unlimited</b>" : `<b>${stock} available</b>`]);
  // Use the existing saved facts, without inventing warranty or account type.
  const detailRows = Array.isArray((p as any).details)
    ? ((p as any).details as any[])
        .map((d) => ({ label: String(d?.label ?? "").trim(), value: String(d?.value ?? "").trim() }))
        .filter((d) => d.label && d.value)
        .slice(0, 12)
    : [];
  rows.push(...detailRows.map((d): [string, string] => [escapeHtml(d.label), escapeHtml(d.value)]));
  if (String(p.delivery_time ?? "").trim())
    rows.push([uiTag(settings, "prod_delivery"), escapeHtml(String(p.delivery_time).trim())]);
  rows.push([uiIconHtml(settings, p.delivery_type === "manual" ? "prod_manual_note" : "prod_auto_note") + " Delivery",
    p.delivery_type === "manual" ? "Manual" : "Automatic"]);
  if (sold > 0) rows.push([uiTag(settings, "prod_sold"), `<b>${sold}</b>`]);
  // One budget for the whole message keeps it inside Telegram's entity limit.
  const premium = premiumTextGlyphs(settings);
  const descriptionHtml = renderRich(p.description, premium);
  const guideHtml = renderRich(p.quick_guide ?? settings[`guide_${p.id}`] ?? settings["quick_guide_text"] ?? "", premium);
  const important = renderRich(p.important_note ?? p.manual_note ?? "", premium);
  let text = productDetailsMessage({
    heading: `${productIconHtml(p)} <b>${escapeHtml(p.name)}</b>`,
    rows,
    bulk: productBulkTable(p, bulk[p.id] ?? [], alertIcon(settings, "bulk")),
    sections: [
      { heading: uiTag(settings, "prod_desc"), body: descriptionHtml },
      { heading: uiTag(settings, "prod_guide"), body: guideHtml },
      { heading: uiTag(settings, "prod_important"), body: important ? `${uiIconHtml(settings, "prod_important_line")} ${important}` : "" },
    ],
    deliveryNote: uiTag(settings, p.delivery_type === "manual" ? "prod_manual_note" : "prod_auto_note"),
  });
  const available = (p.delivery_type === "manual" && !p.manual_stock_limited) || stock > 0;
  const kb: Button[][] = [await websiteButtonRow(settings, websiteOwner, await productWebsiteDestination(p.id))];
  if (available)
    kb.push([
      uiBtn(settings, "prod_buy", `qty:${p.id}`),
      uiBtn(settings, "prod_addcart", `cadd:${p.id}:1`),
    ]);
  else {
    kb.push([uiBtn(settings, "prod_out", `p:${p.id}`)]);
    if (p.preorder_enabled) {
      const pct = Number(p.preorder_percent ?? 5);
      text +=
        `<p>🕒 <b>Pre-order available</b> (+${pct}%)<br/>` +
        `<i>Pay now and get it automatically when stock arrives. Earlier pre-orders are delivered first. You can cancel any time for a full wallet refund.</i></p>`;
      kb.push([{ text: `🕒 Pre-order (+${pct}%)`, callback_data: `po:${p.id}`, style: "default" }]);
    }
    kb.push([uiBtn(settings, "prod_notify", `notify:${p.id}`)]);
  }
  kb.push([
    uiBtn(settings, "prod_refresh", `p:${p.id}`),
    uiBtn(settings, "prod_back", "shop:0"),
  ]);
  kb.push([styled(uiBtn(settings, "prod_cart", "cart"), "primary"), styled(uiBtn(settings, "prod_home", "home"), "primary")]);
  return { text, kb, photo: bannerFor(p, settings), product: p };
}

/* ------------------------------------------------------------------- cart */

type CartLine = { product_id: string; qty: number };

function readCart(user: any): CartLine[] {
  const raw = (user?.state ?? {}).cart;
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((l: any) => l && typeof l.product_id === "string" && Number(l.qty) > 0)
    .map((l: any) => ({ product_id: l.product_id, qty: Math.min(999, Math.floor(Number(l.qty))) }));
}

async function writeCart(telegramId: number, cart: CartLine[]) {
  const { data } = await db
    .from("bot_users")
    .select("state")
    .eq("telegram_id", telegramId)
    .maybeSingle();
  const state = (data?.state ?? {}) as any;
  state.cart = cart;
  await db.from("bot_users").update({ state }).eq("telegram_id", telegramId);
}

async function cartDetails(user: any) {
  const cart = readCart(user);
  if (!cart.length) return { lines: [] as any[], total: 0 };
  const { data: rawProducts } = await db
    .from("products")
    .select("*")
    .eq("is_active", true)
    .in(
      "id",
      cart.map((l) => l.product_id),
    );
  const { onlyEnabledSupplierProducts } = await import("@/lib/suppliers/visibility-guard.server");
  const products = await onlyEnabledSupplierProducts(db, rawProducts ?? []);
  const { data: stock } = await db.rpc("stock_counts", {
    _product_ids: cart.map((l) => l.product_id),
  });
  const counts: Record<string, number> = {};
  for (const s of ((stock ?? []) as any[])) counts[String(s.product_id)] = Number(s.available ?? 0);

  const { bulkTiersFor, bulkUnit } = await import("@/lib/bulk-discount.server");
  const cartIds = cart.map((l) => l.product_id);
  const [bulk, custom] = await Promise.all([
    bulkTiersFor(cartIds, "bot"),
    userPricesFor(Number(user?.telegram_id) || undefined, cartIds),
  ]);
  const lines = cart
    .map((l) => {
      const p = (products ?? []).find((x: any) => x.id === l.product_id);
      if (!p) return null;
      const cp = custom[p.id];
      const normal = bulkUnit(p, Number(p.price), l.qty, bulk[p.id]);
      // A custom price only applies when it is cheaper than the current public price.
      const unit = cp && l.qty >= cp.min_qty && cp.price < normal ? cp.price : normal;
      return {
        product: p,
        qty: l.qty,
        unit,
        stock: p.supplier_id ? Number(p.supplier_stock ?? 0) : (counts[p.id] ?? 0),
        subtotal: Math.round(unit * l.qty * 100) / 100,
      };
    })
    .filter(Boolean) as any[];

  const total = lines.reduce((sum, l) => sum + l.subtotal, 0);
  return { lines, total };
}

async function cartView(user: any) {
  const settings = await getSettings();
  const { lines, total } = await cartDetails(user);
  if (!lines.length) {
    return {
      text: `${sectionHead(settings, "cart", `${pageIconHtml(settings, "cart")} <b>Y O U R   C A R T</b>`)}\n\nYour cart is empty.\n\n<i>Browse the shop and tap “Add to Cart”.</i>`,
      kb: [
        [iconButton(settings, "shop", "shop:0")],
        [uiBtn(settings, "cart_home", "home")],
      ] as Button[][],
    };
  }

  let text = `${sectionHead(settings, "cart", `${pageIconHtml(settings, "cart")} <b>Y O U R   C A R T</b>`)}\n──────────────\n`;
  const kb: Button[][] = [];
  let issues = 0;
  for (const l of lines) {
    const short = (l.product.delivery_type === "auto" || Boolean(l.product.manual_stock_limited)) && l.stock < l.qty;
    if (short) issues++;
    text +=
      `${productIconHtml(l.product)} <b>${l.product.name}</b>\n` +
      `   ${l.qty} × ${money(l.unit ?? l.product.price)} = <b>${money(l.subtotal)}</b>` +
      (short ? `  ⚠️ only ${l.stock} in stock` : "") +
      `\n`;
    kb.push([
      { text: "➖", callback_data: `cdec:${l.product.id}` },
      { text: `${l.qty}× ${l.product.name}`.slice(0, 30), callback_data: `p:${l.product.id}` },
      { text: "➕", callback_data: `cinc:${l.product.id}` },
      { text: "🗑", callback_data: `crm:${l.product.id}` },
    ]);
  }
  text +=
    `──────────────\n${uiTag(settings, "cart_total")}: <b>${money(total)}</b>\n` +
    `💰 Balance: ${money(user.balance)}\n`;
  if (issues) text += `\n⚠️ Some items exceed available stock.\n`;

  kb.push([uiBtn(settings, "cart_checkout", "cchk", `· ${money(total)}`)]);
  kb.push([
    uiBtn(settings, "cart_continue", "shop:0"),
    uiBtn(settings, "cart_clear", "cclear"),
  ]);
  kb.push([uiBtn(settings, "cart_wallet", "wallet"), uiBtn(settings, "cart_home", "home")]);
  return { text, kb };
}


/** Binance gateway configuration coming from the admin dashboard. */
export async function binanceConfig() {
  const s = await getSettings();
  const on = (k: string, def = true) => (s[k] === undefined || s[k] === "" ? def : s[k] === "1" || s[k] === "true");
  return {
    active: (s["binance_status"] ?? "active") !== "inactive",
    live: (s["binance_mode"] ?? "live") !== "personal",
    payid: on("binance_enable_payid"),
    crypto: on("binance_enable_crypto"),
    rate: Number(s["dollar_rate"] || 0) || 0,
    payAddress: s["binance_pay"] ?? "",
  };
}

/** Read only the menu switch live so admin saves work across bot isolates. */
async function fullBotGateways() {
  const { data, error } = await db.from("bot_settings").select("value").eq("key", BOT_FULL_GATEWAYS_KEY).maybeSingle();
  if (error) throw new Error("Could not load bot gateway visibility");
  return botFullGatewaysEnabled(data ? { [BOT_FULL_GATEWAYS_KEY]: data.value ?? "0" } : {});
}

async function walletView(user: any, websiteOwner: number | null = null) {
  const s = await getSettings();
  const text =
    bannerImg(sectionBannerUrl(s, "wallet_banner_url")) +
    `${sectionHead(s, "wallet", `${pageIconHtml(s, "wallet")} <b>W A L L E T</b>`)}\n\n` +
    `Your Balance and Spending Stats are:` +
    `<table bordered striped compact>` +
    `<tr><td>💰 Balance</td><td align="right"><b>${money(user.balance)}</b></td></tr>` +
    `<tr><td>💎 Total Spent</td><td align="right">${money(user.total_spent)}</td></tr>` +
    `<tr><td>🏅 Membership</td><td align="right">${escapeHtml(String(user.membership ?? ""))}</td></tr>` +
    `</table>` +
    `<i>Choose a payment method below to add funds to your wallet.</i>`;
  const walStyle: ButtonStyle = "primary";
  const wBtn = (b: Button) => styled(b, walStyle);
  const depositWebsiteRow = (await websiteButtonRow(s, websiteOwner, "/account?deposit=1")).map((button) => ({
    ...button,
    text: button.icon_custom_emoji_id ? "Deposit on Website" : "🌐 Deposit on Website",
  }));
  const kb: Button[][] = [depositWebsiteRow];
  if (starsEnabled(s)) kb.push([wBtn(uiBtn(s, "wal_stars", "dep:stars"))]);
  if (await fullBotGateways()) {
    const cfg = await binanceConfig();
    if (cfg.active && cfg.payid)
      kb.push([wBtn(uiBtn(s, "wal_binance", "dep:binance", cfg.live ? "(auto)" : "(manual)"))]);
    if (cfg.active && cfg.crypto && cfg.live) kb.push([wBtn(uiBtn(s, "wal_usdt", "dep:usdt"))]);
    const bybit = await bybitSettings();
    if (bybitEnabled(bybit)) kb.push([wBtn(uiBtn({ ...s, bybit_icon: bybit["bybit_icon"] ?? s["bybit_icon"] ?? "" }, "wal_bybit", "dep:bybit"))]);
    for (const gateway of await blockchainGateways().catch(() => [])) if (gateway.enabled && gateway.verified) kb.push([wBtn(uiBtn(s, gateway.network === "trc20" ? "wal_chain_trc20" : "wal_chain_bep20", `dep:chain_${gateway.network}`))]);
    {
      // Merged EPS rows: one for bKash/Nagad/Rocket, one for cards.
      const { epsConfig } = await import("@/lib/eps.server");
      const eps = epsConfig(s);
      if (eps.enabled) {
        kb.push([wBtn(mfsBtn(s, "wal_mfs", "dep:eps:mfs", "(auto)"))]);
        kb.push([wBtn(cardBtn(s, "wal_card", "dep:eps:card", "(auto)"))]);
      } else {
        kb.push([wBtn(uiBtn(s, "wal_bkash", "dep:bkash")), wBtn(uiBtn(s, "wal_nagad", "dep:nagad"))]);
      }
    }
    {
      const { oxapayEnabled } = await import("@/lib/oxapay.server");
      const { oxapaySettings } = await import("@/lib/oxapay-settle.server");
      // Gateway visibility must reflect admin saves even on another worker isolate.
      if (oxapayEnabled(await oxapaySettings())) kb.push([wBtn(uiBtn(s, "wal_oxapay", "dep:oxapay"))]);
    }
  }
  kb.push([wBtn(uiBtn(s, "wal_redeem", "redeem"))]);
  kb.push([wBtn(uiBtn(s, "wal_history", "hist:0"))]);
  kb.push([uiBtn(s, "wal_home", "home")]);
  return { text, kb };
}

const DEPOSIT_LABEL: Record<string, { name: string; key: string }> = {
  bkash: { name: "bKash", key: "bkash_number" },
  nagad: { name: "Nagad", key: "nagad_number" },
};

/* ---------------------------------------------------------------- binance */

const NETWORKS: Record<string, string> = {
  BSC: "USDT BEP-20 (BSC)",
  TRX: "USDT TRC-20 (Tron)",
};

async function txUsed(tx: string) {
  const { data } = await db.from("binance_used_txs").select("tx_id").eq("tx_id", tx).maybeSingle();
  return !!data;
}

async function startBinanceDeposit(
  chatId: number,
  kind: "payid" | "crypto" | "bybit" | "chain_trc20" | "chain_bep20",
  amount: number,
  network?: string,
  meta: Record<string, unknown> = {},
) {
  const s = await getSettings();
  const amountUsdt = binancePaymentAmount(amount);
  const personal = (s["binance_mode"] ?? "live") === "personal";
  let address = "";

  if (kind.startsWith("chain_")) {
    const gateway = (await blockchainGateways()).find(g => `chain_${g.network}` === kind);
    if (!gateway?.enabled || !gateway.verified || !gateway.address) return { error: "This blockchain payment is currently unavailable." };
    address = gateway.address;
  } else if (kind === "bybit") {
    const settings = await bybitSettings();
    if (!bybitEnabled(settings)) return { error: "Bybit Pay is currently unavailable." };
    address = settings["bybit_uid"] ?? "";
  } else if (kind === "payid") {
    address = (s["binance_pay"] || "").trim();
    if (!address)
      return { error: "Binance Pay is not set up yet. Please contact support or use another payment method." };
  } else {
    const fallbackKey = network === "TRX" ? "usdt_trc20" : "usdt_bep20";
    address = (s[fallbackKey] || "").trim();
    if (!address && !personal) {
      // Only ask Binance when the admin has not pinned a wallet address.
      try {
        const { getDepositAddress } = await import("@/lib/binance.server");
        const r = await getDepositAddress(network!);
        if (r.ok) address = r.address;
      } catch {
        /* Binance can block the server (403) — fall through to the manual address */
      }
    }
    if (!address) {
      const label = network === "TRX" ? "USDT TRC-20" : "USDT BEP-20";
      await notifyAdmins(
        `⚠️ <b>${label} deposit address missing</b>\nA user tried to deposit but no wallet address is configured.\nAdd it in Dashboard → Settings → Binance Setup.`,
      );
      return {
        error: `${label} deposits are temporarily unavailable. Please use another payment method or contact support.`,
      };
    }
  }


  const { data: row, error } = await db
    .from("binance_deposits")
    .insert({
      telegram_id: chatId,
      kind,
      network: kind === "crypto" ? network : null,
      address,
      amount_usdt: amountUsdt,
      meta,
      expires_at: new Date(Date.now() + PAYMENT_WINDOW_MS).toISOString(),
    })
    .select("*")
    .single();
  if (error || !row) return { error: "Could not create the deposit. Please try again." };
  // Amount fingerprint (admin switch): reserve a unique payable amount. If none can be
  // reserved the deposit simply keeps the TxHash flow.
  if (kind.startsWith("chain_") && !("reseller_id" in meta) && (await fingerprintSwitchOn())) {
    const isOrder = Array.isArray((meta as any).items) && (meta as any).items.length > 0;
    const fp = await reserveFingerprint({
      network: chainSchema.parse(kind.replace("chain_", "")), address, telegramId: chatId, depositId: row.id,
      base: Number(row.amount_usdt), kind: isOrder ? "order" : "wallet", expiresAt: row.expires_at,
    });
    if (fp) {
      const tagged = { ...((row.meta as any) ?? {}), fp_id: fp.id, fp_payable: fp.payable };
      const { error: tagError } = await db.from("binance_deposits").update({ meta: tagged }).eq("id", row.id);
      if (!tagError) row.meta = tagged;
    }
  }
  return { row };
}


/** Highlighted, admin-iconed notice shown when asking for a deposit amount. */
function depositAmountPrompt(settings: Record<string, string>) {
  const i = (k: any) => uiIconHtml(settings, k);
  return `${i("dep_note_amount")} <b>How much USDT do you want to add?</b>\n\n` +
    `<blockquote>${i("dep_note_example")} Reply with the amount only, e.g. <code>1</code> or <code>10.5</code> USDT.\n` +
    `${i("dep_note_exact")} Next you'll get the <b>exact amount</b> to send — pay that amount precisely.\n` +
    `${i("dep_note_time")} Each deposit stays open for <b>30 minutes</b>.</blockquote>`;
}

/** Highlighted notice for self-custody USDT deposits; wording only, rules unchanged. */
function chainDepositNotice(settings: Record<string, string>, network: string) {
  const i = (k: any) => uiIconHtml(settings, k);
  return `${i("dep_note_important")} <b>IMPORTANT — read before sending</b>\n` +
    `<blockquote>${i("dep_note_network")} Send <b>USDT only</b> on the <b>${escapeHtml(network)}</b> network. Other coins or networks can be lost.\n` +
    `${i("dep_note_exact")} The <b>exact amount</b> above must arrive — no more, no less.\n` +
    `${i("dep_note_fee")} Network fees are <b>separate</b>; add them on your side.\n` +
    `${i("dep_note_txid")} After sending, tap the green <b>I paid</b> button and submit your blockchain <b>TXID</b>.\n` +
    `${i("dep_note_time")} Complete payment within <b>30 minutes</b>, or it expires.\n` +
    `${i("dep_note_final")} Only <b>finalized, successful</b> transfers are credited.</blockquote>`;
}

/** Highlighted notice for Bybit internal-transfer deposits; wording only. */
function bybitDepositNotice(settings: Record<string, string>) {
  const i = (k: any) => uiIconHtml(settings, k);
  return `⚠️ <b>${escapeHtml(BYBIT_PAY_WARNING.title)}</b>\n` +
    `${escapeHtml(BYBIT_PAY_WARNING.why)}\n<b>${escapeHtml(BYBIT_PAY_WARNING.how)}</b>\n\n` +
    `${i("dep_note_important")} <b>IMPORTANT — read before sending</b>\n` +
    `<blockquote>${i("dep_note_network")} Send <b>USDT</b> via <b>Bybit internal transfer</b> to the UID above.\n` +
    `${i("dep_note_exact")} Send the <b>exact amount</b> shown — no more, no less.\n` +
    `${i("dep_note_txid")} Then tap the green <b>I paid</b> button and submit the <b>Internal Transfer Transaction ID</b>.\n` +
    `${i("dep_note_final")} Merchant Pay order IDs and blockchain TXIDs are <b>not accepted</b> here.\n` +
    `${i("dep_note_time")} Complete payment within <b>30 minutes</b>, or it expires.</blockquote>`;
}

/** The amount a customer must send: the fingerprinted amount when one is reserved. */
function depositAmountText(row: any): string {
  return typeof row?.meta?.fp_payable === "string" ? row.meta.fp_payable : String(Number(row.amount_usdt));
}

function fingerprintView(row: any, settings: Record<string, string>) {
  const network = String(row.kind).replace("chain_", "").toUpperCase();
  const payable = String(row.meta.fp_payable);
  const i = (k: any) => uiIconHtml(settings, k);
  const left = Math.max(0, Math.ceil((Date.parse(row.expires_at) - Date.now()) / 60_000));
  const until = new Date(Date.parse(row.expires_at)).toISOString().slice(11, 16);
  return {
    text: `<b>USDT · ${network}</b>\n\nReceiving address:\n<code>${escapeHtml(row.address)}</code>\n\nSend exactly:\n<code>${payable}</code> USDT\n\n` +
      `${i("dep_note_important")} <b>IMPORTANT — read before sending</b>\n` +
      `<blockquote>${i("dep_note_exact")} ${escapeHtml(fingerprintInstruction(payable))}\n` +
      `${i("dep_note_network")} Send <b>USDT only</b> on the <b>${network}</b> network. Other coins or networks can be lost.\n` +
      `${i("dep_note_txid")} <b>No TXID needed.</b> After sending, tap <b>Check deposit</b> — we also check automatically.\n` +
      `${i("dep_note_time")} Expires in <b>${left} min</b> (at ${until} UTC). Do not pay after that.</blockquote>`,
    kb: [
      ...depositControls(row, settings),
      [{ text: `Copy amount ${payable}`, copy_text: { text: payable } } as Button],
      [{ text: "🔄 Check deposit", callback_data: `bchk:${row.id}`, style: "success" } as Button],
      [{ text: "I have a TXID instead", callback_data: `btx:${row.id}` } as Button],
      [changeGatewayButton(settings), depositNavigationButton(settings, "dep_cancel", "wallet")],
    ] as Button[][],
  };
}

function binanceView(row: any, settings: Record<string, string> = {}) {
  if (String(row.kind).startsWith("chain_") && typeof row?.meta?.fp_payable === "string") return fingerprintView(row, settings);
  if (String(row.kind).startsWith("chain_")) return {
    text: `<b>USDT · ${String(row.kind).replace("chain_", "").toUpperCase()}</b>\n\nSelf-custody receiving address:\n<code>${escapeHtml(row.address)}</code>\n\nExact amount: <code>${Number(row.amount_usdt)}</code> USDT\n\n${chainDepositNotice(settings, String(row.kind).replace("chain_", "").toUpperCase())}`,
    kb: [...depositControls(row, settings), [depositPaidButton(row, settings)], [changeGatewayButton(settings), depositNavigationButton(settings, "dep_cancel", "wallet")]] as Button[][],
  };
  if (row.kind === "bybit") return {
    text: `<b>Bybit Pay · USDT internal transfer</b>\n\nReceiving Bybit UID:\n<code>${escapeHtml(row.address)}</code>\n\nExact amount:\n<code>${Number(row.amount_usdt)}</code> USDT\n\n${bybitDepositNotice(settings)}`,
    kb: [...depositControls(row, settings), [depositPaidButton(row, settings)], [changeGatewayButton(settings), depositNavigationButton(settings, "dep_cancel", "wallet")]] as Button[][],
  };
  const head =
    row.kind === "payid"
      ? `${uiIconHtml(settings, "dep_pay_title")} <b>${escapeHtml(uiText(settings, "dep_pay_title"))}</b>\n\nOpen Binance app → <b>Pay</b> → <b>Send</b> → paste this Pay ID:\n<code>${row.address}</code>`
      : `${uiIconHtml(settings, "dep_net_title")} <b>${NETWORKS[row.network] ?? row.network}</b>\n\nSend USDT to this address on the <b>${row.network}</b> network only:\n<code>${row.address}</code>`;
  const text =
    `${head}\n\n` +
    `${uiTag(settings, "dep_amount")}:\n<code>${Number(row.amount_usdt).toFixed(4)}</code>\n\n` +
    `${uiIconHtml(settings, "dep_note_important")} <b>IMPORTANT — read before sending</b>\n<blockquote>` +
    `${uiIconHtml(settings, "dep_warn")} ${escapeHtml(uiText(settings, "dep_warn"))} — send <b>exactly</b> this amount in USDT.\n` +
    `${uiIconHtml(settings, "dep_timer")} ${escapeHtml(uiText(settings, "dep_timer"))}. After paying, tap <b>${escapeHtml(uiText(settings, "dep_verify"))}</b> and send the ${
      row.kind === "payid"
        ? "<b>Binance Order ID</b> (Binance app → Pay → History → copy the Order ID)"
        : "<b>Transaction ID (TXID)</b> of your USDT network transfer"
    } — we confirm it directly with Binance.\n` +
    `${uiIconHtml(settings, "dep_note_time")} <b>Important:</b> you must tap <b>${escapeHtml(uiText(settings, "dep_verify"))}</b> after you pay. If it is not tapped within 30 minutes, the pending order can be cancelled automatically.</blockquote>`;
  const kb: Button[][] = [
    ...depositControls(row, settings),
    [depositPaidButton(row, settings)],
    [uiUrlBtn(settings, "dep_support", (settings["support_link"] || "").trim() || DEFAULT_SUPPORT_LINK)],
    [changeGatewayButton(settings), depositNavigationButton(settings, "dep_cancel", "wallet")],
  ];

  return { text, kb };
}

/** Friendly reply when a paid deposit is checked again: order payments show the order, not "wallet". */
async function alreadyPaidMessage(chatId: number, depositId: string, fallback: string): Promise<string> {
  try {
    const { data: rows } = await db
      .from("orders")
      .select("order_no,status")
      .eq("telegram_id", chatId)
      .eq("meta->>deposit_id", depositId)
      .order("order_no", { ascending: true });
    if (rows?.length) {
      const nos = rows.map((r: any) => `#${r.order_no}`).join(", ");
      const allDone = rows.every((r: any) => r.status === "completed");
      return allDone
        ? `✅ Payment received — order ${nos} is already delivered. Check My Orders to view it again.`
        : `✅ Payment received for order ${nos}. Your item(s) will be delivered automatically within a few minutes — no need to pay again.`;
    }
  } catch { /* fall back to the plain wallet text */ }
  return fallback;
}

/**
 * Confirm one deposit by the customer's Binance Pay Order ID / on-chain TXID.
 * Success requires: the ID exists in our Binance history, currency USDT,
 * amount exactly matching the expected amount, and the ID never used before.
 * On success the ID is claimed in binance_used_txs (unique) so it can never
 * credit twice.
 */
async function confirmByTxId(
  row: any,
  rawId: string,
  silent = false,
): Promise<{ ok: true; amount: number; txId: string } | { ok: false; message: string; notFound?: boolean }> {
  const txId = String(rawId || "").trim();
  if (String(row.kind).startsWith("chain_")) return confirmBlockchainBotDeposit(row, txId);
  if (row.kind === "bybit") return confirmBybitBotDeposit(row, txId);
  if (!paymentAttemptOpen(row)) return { ok: false, message: "Payment expired. Contact support if funds were sent." };
  if (txId.length < 6) return { ok: false, message: row.kind === "payid" ? "Please send the Binance Order ID of your payment." : "Please send the Transaction ID (TXID) of your USDT transfer." };
  if (await txUsed(txId)) return { ok: false, message: "❌ This Order ID / Transaction ID was already used." };
  const expected = Number(row.amount_usdt);
  const { findByTxId } = await import("@/lib/binance.server");
  let m: Awaited<ReturnType<typeof findByTxId>>;
  try {
    m = await findByTxId(txId, row.kind === "payid" ? "pay" : "crypto", Date.parse(row.created_at));
  } catch (e) {
    console.error("Binance verify failed", e);
    m = { ok: false, error: "network" };
  }
  if (!silent) console.log(`Binance verify dep=${row.id} id=${txId} ->`, m.ok ? `ok ${m.amount} ${m.currency}` : m.error ?? "not found");
  if (!m.ok) {
    return m.error
      ? { ok: false, message: "⏳ Could not reach Binance right now. Please try again in a minute." }
      : { ok: false, notFound: true, message: `⏳ Payment received for checking — Binance can take 1–5 minutes, we'll confirm automatically.\nID: <code>${escapeHtml(txId)}</code>` };
  }
  if (m.currency !== "USDT") return { ok: false, message: `❌ Payment must be sent in USDT. Received: ${escapeHtml(m.currency)}.` };
  if (!exactBinanceAmount(expected, m.amount)) {
    return { ok: false, message: `❌ Amount mismatch. Expected <b>${expected} USDT</b>, received <b>${m.amount} USDT</b>. Contact support.` };
  }
  return { ok: true, amount: m.amount, txId };
}

/** Rate limit: max 6 verification attempts per deposit per 10 minutes. */
async function verifyAttemptAllowed(row: any) {
  const meta = (row.meta ?? {}) as any;
  const now = Date.now();
  const tries: number[] = (Array.isArray(meta.verify_tries) ? meta.verify_tries : []).filter((t: number) => now - t < 10 * 60_000);
  if (tries.length >= 6) return false;
  tries.push(now);
  await db.from("binance_deposits").update({ meta: { ...meta, verify_tries: tries } }).eq("id", row.id);
  row.meta = { ...meta, verify_tries: tries };
  return true;
}

/** "I have paid" button: re-check the saved Order ID, or ask the customer for it. */
async function verifyBinanceDeposit(chatId: number, id: string) {
  const { data: row } = await db
    .from("binance_deposits")
    .select("*")
    .eq("id", id)
    .eq("telegram_id", chatId)
    .maybeSingle();
  if (!row) return { message: "❌ Deposit not found." };
  if (row.status === "credited") return { message: await alreadyPaidMessage(chatId, id, "✅ This deposit was already added to your wallet.") };
  if (!paymentAttemptOpen(row)) {
    await db.from("binance_deposits").update({ status: "expired" }).eq("id", id);
    return { message: "⌛ This deposit request expired. Please start a new one." };
  }
  if ((row.meta as any)?.fp_id && String(row.kind).startsWith("chain_")) return await checkFingerprintDeposit(chatId, row);
  if (!row.tx_id) return { message: "", needTxid: true, kind: row.kind };
  return await submitBinanceTxid(chatId, id, String(row.tx_id), null);
}

/**
 * Pay out a transfer the scanner bound to a reservation. The database settles exactly once;
 * a failure here leaves it bound and the next scan retries.
 */
export async function settleChainFingerprint(fingerprintId: string) {
  const { data: fp } = await (db as any).from("chain_fingerprints").select("*").eq("id", fingerprintId).maybeSingle();
  if (!fp || fp.status !== "matched") return;
  if (fp.target === "order") {
    const { data: settled, error } = await (db as any).rpc("settle_chain_fingerprint", { _fingerprint_id: fp.id, _deliverable: false });
    if (error) throw new Error("Blockchain settlement will retry.");
    if (settled?.changed) {
      const { data: order } = await db.from("orders").select("*").eq("id", fp.order_id).maybeSingle();
      const { autoDeliver } = await import("@/lib/eps-settle.server");
      if (order) await autoDeliver(order as any);
    }
    return;
  }
  const { data: row } = await db.from("binance_deposits").select("*").eq("id", fp.deposit_id).maybeSingle();
  if (!row) return;
  const chatId = Number(row.telegram_id);
  const meta = (row.meta ?? {}) as any;
  const late = "⚠️ Your USDT transfer arrived after this payment request closed. It was <b>not</b> added automatically — support will review it.";
  if (Array.isArray(meta.items) && meta.items.length) {
    const network = chainSchema.parse(String(row.kind).replace("chain_", ""));
    const result = await fulfillCheckout(chatId, meta, row.kind, chainTransactionKey(network, fp.matched_txid), row.id, Number(row.amount_usdt));
    await sendMessage(chatId, result.text, result.kb).catch(() => {});
    return;
  }
  const { data: settled, error } = await (db as any).rpc("settle_chain_fingerprint", { _fingerprint_id: fp.id, _deliverable: false });
  if (error) throw new Error("Blockchain settlement will retry.");
  if (settled?.changed) {
    await sendMessage(chatId, `✅ USDT received: <b>${Number(fp.received_amount)} USDT</b>.\nAdded ${money(settled.amount)} to your wallet.`, [[uiBtn(await getSettings(), "com_wallet", "wallet")]]).catch(() => {});
  } else if (settled?.status === "review") {
    await sendMessage(chatId, late).catch(() => {});
    await notifyAdmins(`⚠️ <b>USDT transfer needs review</b>\nUser: <code>${chatId}</code>\nReceived: <b>${Number(fp.received_amount)} USDT</b> (${escapeHtml(String(fp.network).toUpperCase())})\nReason: found after the payment request closed\nTXID: <code>${escapeHtml(String(fp.matched_txid))}</code>`).catch(() => {});
  }
}

/** A transfer the scanner could not give to exactly one customer: tell the admins, credit nobody. */
export async function reportChainReview(row: { network: string; txid: string; reason: string; amount?: string }) {
  await notifyAdmins(`⚠️ <b>USDT transfer held for review</b>\nNetwork: ${escapeHtml(row.network.toUpperCase())}${row.amount ? `\nReceived: <b>${escapeHtml(row.amount)} USDT</b>` : ""}\nReason: ${escapeHtml(row.reason.replace(/_/g, " "))}\nTXID: <code>${escapeHtml(row.txid)}</code>\nNothing was credited. Open Admin → Gateway payments → USDT review.`).catch(() => {});
}

/** "Check deposit": scan the address now and report what happened to this customer's request. */
async function checkFingerprintDeposit(chatId: number, row: any) {
  const settings = await getSettings();
  const wallet = [[uiBtn(settings, "com_wallet", "wallet")]] as Button[][];
  const view = binanceView(row, settings);
  if (!(await verifyAttemptAllowed(row))) return { message: "⏳ Too many checks. Please wait a few minutes — your payment is also checked automatically.", keyboard: view.kb };
  const network = chainSchema.parse(String(row.kind).replace("chain_", ""));
  await scanChainDeposits(settleChainFingerprint, network, reportChainReview).catch(() => {});
  const { data: fresh } = await db.from("binance_deposits").select("status").eq("id", row.id).maybeSingle();
  if (fresh?.status === "credited") return { message: "✅ Payment confirmed. See the confirmation message below.", keyboard: wallet };
  const { data: fp } = await (db as any).from("chain_fingerprints").select("status").eq("id", row.meta.fp_id).maybeSingle();
  if (fp?.status === "review") return { message: "⚠️ Your transfer was found but could not be confirmed automatically. Support will review it — nothing is lost.", keyboard: wallet };
  return {
    message: `⏳ <b>No matching transfer yet.</b>\n\nThe amount that arrives must be exactly <code>${escapeHtml(String(row.meta.fp_payable))}</code> USDT. A transfer can take 1–3 minutes to become final.\n\nTap <b>Check deposit</b> again in a moment — we also check automatically.`,
    keyboard: view.kb,
  };
}

/** Credit a wallet deposit, or fulfil a direct checkout attached to the deposit row. */
async function settlePayment(chatId: number, row: any, amount: number, txid: string, note: string) {
  if (!paymentAttemptOpen(row)) throw new Error("Payment expired. Contact support if funds were sent.");
  if (String(row.kind).startsWith("chain_")) {
    const network = chainSchema.parse(String(row.kind).replace("chain_", ""));
    if (Array.isArray(row.meta?.items) && row.meta.items.length) {
      const result = await fulfillCheckout(chatId, row.meta, row.kind, chainTransactionKey(network, txid), row.id, amount);
      return { message: result.text, keyboard: result.kb };
    }
    const { data: result, error } = await db.rpc("settle_blockchain_bot", { _deposit_id: row.id, _txid: txid, _amount: amount, _deliverable: false });
    if (error) throw new Error("Blockchain settlement will retry.");
    return { message: result && typeof result === "object" && "changed" in result && result.changed ? `✅ USDT confirmed. Added ${money(amount)} to your wallet.` : "✅ This payment was already processed.", keyboard: [[uiBtn(await getSettings(), "com_wallet", "wallet")]] as Button[][] };
  }
  if (row.kind === "bybit") {
    const meta = row.meta ?? {};
    if (Array.isArray(meta.items) && meta.items.length) {
      const result = await fulfillCheckout(chatId, meta, "bybit", bybitTransactionKey(txid), row.id, amount);
      return { message: result.text, keyboard: result.kb };
    }
    const { data: result, error } = await db.rpc("settle_bybit_bot", { _deposit_id: row.id, _txid: txid, _amount: amount, _deliverable: false });
    if (error) throw new Error("Bybit settlement will retry.");
    return { message: result?.changed ? `✅ Bybit Pay confirmed. Added ${money(amount)} to your wallet.` : "✅ This Bybit payment was already processed.", keyboard: [[uiBtn(await getSettings(), "com_wallet", "wallet")]] as Button[][] };
  }
  const methodLabel =
    row.kind === "oxapay"
      ? "Crypto (OxaPay)"
      : row.kind === "eps"
      ? row.network === "card"
        ? "Card (EPS)"
        : "Mobile banking (EPS)"
      : row.kind === "payid"
        ? "Binance Pay"
        : `USDT ${row.network}`;

  const methodKey =
    row.kind === "oxapay"
      ? "oxapay"
      : row.kind === "eps"
      ? `eps_${row.network}`
      : row.kind === "payid"
        ? "binance_pay"
        : `usdt_${row.network}`;


  const meta = (row.meta ?? {}) as any;

  if (!meta.reseller_id && Array.isArray(meta.items) && meta.items.length) {
    const res = await fulfillCheckout(chatId, meta, methodKey, txid, row.id, amount);
    return { message: res.text, keyboard: res.kb };
  }

  const { data: settlement, error: settlementError } = await db.rpc("settle_payment_wallet", {
    _deposit_id: row.id, _txid: txid, _amount: amount, _method: methodKey, _note: note,
  });
  if (settlementError) throw new Error("Payment could not be settled. Contact support; no automatic credit was added.");
  if (!settlement?.changed) return { message: "This payment was already processed.", keyboard: [] as Button[][] };
  if (meta.reseller_id) return { message: `🎉 Top-up confirmed: ${money(amount)} (${methodLabel})`, keyboard: [] as Button[][] };

  const after = await getUser(chatId);
  return {
    message:
      `🎉 <b>Deposit confirmed!</b>\n──────────────\n` +
      `Method: ${methodLabel}\nAmount: <b>${money(amount)}</b>\n` +
      `TXID: <code>${escapeHtml(String(txid))}</code>\n` +
      `New balance: <b>${money(after?.balance)}</b>\n\n` +
      `<i>You can now pay for any product instantly with your wallet.</i>`,
    keyboard: [
      [uiBtn(await getSettings(), "com_wallet", "wallet")],
      [uiBtn(await getSettings(), "com_home", "home")],
    ] as Button[][],
  };
}

/* ------------------------------------------------------------ EPS (BDT) */
/*
 * One hosted EPS checkout serves two merged rows:
 *   - "bKash · Nagad · Rocket"  (mobile financial services)
 *   - "Visa · Mastercard"       (cards)
 * Nothing is credited from a redirect. Every credit comes from a
 * server -> EPS `CheckMerchantTransactionStatus` call, the paid amount must
 * cover what we asked for, and each transaction id is single-use.
 */

type EpsChannel = "mfs" | "card";

const EPS_CHANNEL_LABEL: Record<EpsChannel, string> = {
  mfs: "bKash · Nagad · Rocket & more",
  card: "Visa · Mastercard",
};

async function epsCfg() {
  const s = await getSettings();
  const { epsConfig } = await import("@/lib/eps.server");
  return { s, cfg: epsConfig(s) };
}

async function startEpsDeposit(
  chatId: number,
  channel: EpsChannel,
  usd: number,
  meta: Record<string, unknown> = {},
) {
  const { s, cfg } = await epsCfg();
  const { initializePayment, newMerchantTransactionId, usdToBdt } = await import("@/lib/eps.server");
  if (!cfg.enabled) {
    return { error: "Card / mobile banking payments are currently unavailable. Please use another method." };
  }
  const amountUsd = Math.round(usd * 100) / 100;
  if (!(amountUsd > 0)) return { error: "Invalid amount." };
  const amountBdt = usdToBdt(amountUsd, cfg.rate);
  const mtid = newMerchantTransactionId();

  const { data: row, error } = await db
    .from("binance_deposits")
    .insert({
      telegram_id: chatId,
      kind: "eps",
      network: channel,
      address: null,
      amount_usdt: amountUsd,
      meta: { ...meta, gateway: "eps", channel, bdt: amountBdt, rate: cfg.rate, mtid },
      expires_at: new Date(Date.now() + PAYMENT_WINDOW_MS).toISOString(),
    })
    .select("*")
    .single();
  if (error || !row) return { error: "Could not create the payment. Please try again." };

  const base = siteUrl(s);
  const ret = `${base}/api/public/eps/bot-return?dep=${row.id}&mtid=${encodeURIComponent(mtid)}`;
  const user = await getUser(chatId);
  const created = await initializePayment(cfg, {
    merchantTransactionId: mtid,
    customerOrderId: String(row.id),
    amountBdt,
    successUrl: ret,
    failUrl: `${ret}&state=fail`,
    cancelUrl: `${ret}&state=cancel`,
    customerName: String(user?.first_name || user?.username || `Telegram ${chatId}`).slice(0, 40),
    customerEmail: `tg${chatId}@qorixlab.com`,
    customerPhone: "01700000000",
    productName: String((meta as any).summary || "Wallet top-up").slice(0, 60),
    noOfItem: 1,
  });
  if (!created.ok) {
    await db.from("binance_deposits").update({ status: "failed" }).eq("id", row.id);
    await notifyAdmins(`⚠️ <b>EPS create failed</b>\n${escapeHtml(String(created.error))}`);
    return { error: String(created.error) };
  }

  const newMeta = { ...(row.meta as any), eps_tid: created.transactionId ?? null, pay_url: created.url };
  await db.from("binance_deposits").update({ address: created.url, meta: newMeta }).eq("id", row.id);
  return { row: { ...row, address: created.url, meta: newMeta } };
}

function epsView(row: any, settings: Record<string, string>) {
  const meta = (row.meta ?? {}) as any;
  const channel: EpsChannel = row.network === "card" ? "card" : "mfs";
  const bdt = Number(meta.bdt ?? 0);
  const head =
    channel === "mfs"
      ? `${mfsIconsHtml(settings)} <b>${escapeHtml(EPS_CHANNEL_LABEL.mfs)}</b>`
      : `${cardIconsHtml(settings)} <b>${escapeHtml(EPS_CHANNEL_LABEL.card)}</b>`;
  const text =
    `${head}\n\n` +
    `Amount: <b>৳${bdt.toFixed(2)}</b>  (${money(row.amount_usdt)})\n` +
    `Rate: 1 USD = ${Number(meta.rate ?? 0)} BDT\n\n` +
    `Tap <b>Pay now</b> and finish the payment on the secure EPS page — your ${channel === "card" ? "card" : "wallet"} payment is confirmed automatically when it clears.\n` +
    `⏳ <b>Important:</b> after paying, tap <b>${escapeHtml(uiText(settings, "dep_verify"))}</b>. If it is not tapped within 30 minutes, the pending order can be cancelled automatically.`;
  const kb: Button[][] = [
    [{ text: `💳 Pay now — ৳${bdt.toFixed(2)}`, url: String(row.address) } as any],
    [uiBtn(settings, "dep_verify", `epschk:${row.id}`)],
    [uiUrlBtn(settings, "dep_support", (settings["support_link"] || "").trim() || DEFAULT_SUPPORT_LINK)],
    [uiBtn(settings, "dep_cancel", "wallet")],
  ];
  return { text, kb };
}

async function noteEpsCheck(row: any, reason: unknown) {
  try {
    const { withEpsLastCheck } = await import("@/lib/eps-check");
    const { data: current, error: readError } = await db.from("binance_deposits").select("id,meta")
      .eq("id", row.id).eq("kind", "eps").eq("status", "pending").maybeSingle();
    if (readError) {
      console.error("EPS verification note could not be read", readError);
      return;
    }
    if (!current) return;
    const { error } = await db.from("binance_deposits")
      .update({ meta: withEpsLastCheck(current.meta, reason) })
      .eq("id", row.id).eq("kind", "eps").eq("status", "pending");
    if (error) console.error("EPS verification note could not be saved", error);
  } catch (error) {
    console.error("EPS verification note could not be saved", error);
  }
}

async function creditEpsRow(row: any) {
  if (!paymentAttemptOpen(row)) return { credited: false as const, message: "Payment expired. Contact support if funds were sent." };
  const { cfg } = await epsCfg();
  const { verifyTransaction, isPaid } = await import("@/lib/eps.server");
  const meta = (row.meta ?? {}) as any;
  const mtid = String(meta.mtid || row.tx_id || "");
  const v = await verifyTransaction(cfg, { merchantTransactionId: mtid, epsTransactionId: meta.eps_tid ?? null });
  if (!v.ok) {
    await noteEpsCheck(row, `Could not verify yet: ${String(v.error)}`);
    return { credited: false as const, message: `⏳ Could not verify yet: ${escapeHtml(String(v.error))}` };
  }
  const info = v.info;
  if (!isPaid(info.status)) {
    await noteEpsCheck(row, `Payment is not confirmed yet (EPS status: ${info.status || "pending"}).`);
    return {
      credited: false as const,
      message: `⏳ Payment not confirmed yet (status: <b>${escapeHtml(info.status || "pending")}</b>). Complete the payment and try again in a minute.`,
    };
  }
  const expectedBdt = Number(meta.bdt ?? 0);
  if (expectedBdt <= 0 || info.amount < expectedBdt) {
    await notifyAdmins(
      `⚠️ <b>EPS underpayment</b>\nDeposit <code>${row.id}</code>\nExpected ৳${expectedBdt} · paid ৳${info.amount}`,
    );
    await noteEpsCheck(row, `Received ৳${info.amount}, but this payment needs ৳${expectedBdt.toFixed(2)}.`);
    return {
      credited: false as const,
      message: `❌ We received ৳${info.amount} but this order needs ৳${expectedBdt.toFixed(2)}. Please contact support.`,
    };
  }


  const usd = epsWalletCredit(Number(row.amount_usdt), info.amount, expectedBdt);
  try {
    const r = await settlePayment(
      Number(row.telegram_id),
      row,
      Math.round(usd * 100) / 100,
      String(info.epsTransactionId || info.merchantTransactionId || mtid),
      `Auto-verified via EPS (${info.financialEntity || row.network})`,
    );
    await noteEpsCheck(row, "EPS confirmed the payment; the existing settlement path finished.");
    return { credited: true as const, message: r.message, keyboard: r.keyboard };
  } catch (error) {
    await noteEpsCheck(row, "EPS confirmed the payment, but settlement could not finish. The existing verification path will retry.");
    throw error;
  }
}

async function verifyEpsDeposit(chatId: number, id: string) {
  const s = await getSettings();
  const back: Button[][] = [
    [uiBtn(s, "dep_verify", `epschk:${id}`)],
    [uiUrlBtn(s, "dep_support", (s["support_link"] || "").trim() || DEFAULT_SUPPORT_LINK)],
    [uiBtn(s, "dep_wallet", "wallet")],
  ];
  const { data: row } = await db
    .from("binance_deposits")
    .select("*")
    .eq("id", id)
    .eq("telegram_id", chatId)
    .eq("kind", "eps")
    .maybeSingle();
  if (!row) return { message: "❌ Payment not found.", keyboard: back };
  if (row.status === "credited") return { message: await alreadyPaidMessage(chatId, id, "✅ This payment was already added to your wallet."), keyboard: back };
  const r = await creditEpsRow(row);
  return { message: r.message, keyboard: r.credited ? (r as any).keyboard : back };
}

/* ------------------------------------------------------------ OxaPay (crypto) */
/* Wallet top-ups and direct checkout. Credit happens only after OxaPay's payment-info API reports
   paid/manual_accept for the exact invoice we created, amount covers the deposit,
   and the track id has never been used before. */

/** OxaPay rejects tiny invoices ("minimum required amount has not been met"). */
const OXAPAY_MIN_USD = 1;

async function startOxapayDeposit(chatId: number, usd: number, meta: Record<string, unknown> = {}) {
  const { oxapaySettings } = await import("@/lib/oxapay-settle.server");
  const s = { ...(await getSettings()), ...(await oxapaySettings()) };
  const { oxapayDepositMeta } = await import("@/lib/oxapay");
  const { oxapayEnabled, oxapayKey, oxapayCreateInvoice } = await import("@/lib/oxapay.server");
  if (!oxapayEnabled(s)) return { error: "Crypto (OxaPay) deposits are currently disabled." };
  if (!Number.isFinite(usd) || usd <= 0) return { error: "Invalid amount." };
  const OXAPAY_MIN_NOTICE =
    `ℹ️ <b>Amount too small for crypto payment</b>\n\n` +
    `Crypto networks cannot process very small payments, so a payment link could not be created for ${money(usd)}.\n\n` +
    `• The minimum for <b>Crypto (OxaPay)</b> is <b>$${OXAPAY_MIN_USD.toFixed(2)}</b>.\n` +
    `• For smaller amounts, please use <b>Binance Pay</b> or your <b>wallet balance</b>.\n` +
    `• Tip: top up your wallet with $${OXAPAY_MIN_USD.toFixed(2)} or more via OxaPay, then buy any product instantly.`;
  if (usd < OXAPAY_MIN_USD) return { error: OXAPAY_MIN_NOTICE };
  const directCheckout = Array.isArray(meta["items"]) && meta["items"].length > 0;
  const { data: row, error } = await db
    .from("binance_deposits")
    .insert({
      telegram_id: chatId,
      kind: "oxapay",
      network: "oxapay",
      address: null,
      amount_usdt: usd,
      meta: oxapayDepositMeta(meta),
      expires_at: new Date(Date.now() + PAYMENT_WINDOW_MS).toISOString(),
    })
    .select("*")
    .single();
  if (error || !row) return { error: "Could not create the payment. Please try again." };
  const base = siteUrl(s);
  const created = await oxapayCreateInvoice(oxapayKey(s), {
    amountUsd: usd,
    orderId: `D-${row.id}`,
    callbackUrl: `${base}/api/public/oxapay/webhook`,
    returnUrl: (s["bot_link"] || "https://t.me/QORIX3_bot").trim(),
    description: directCheckout ? String(meta["summary"] || "Product checkout") : `Wallet top-up ${chatId}`,
  });
  if (!created.ok) {
    await db.from("binance_deposits").update({ status: "failed" }).eq("id", row.id);
    if (/minimum/i.test(String(created.error))) return { error: OXAPAY_MIN_NOTICE };
    await notifyAdmins(`⚠️ <b>OxaPay create failed</b>\n${escapeHtml(String(created.error))}`);
    return { error: "Crypto payment is temporarily unavailable. Please use Binance Pay or try again shortly." };
  }
  const invoiceMeta = oxapayDepositMeta(meta, created.trackId, created.url);
  const { error: saveError } = await db
    .from("binance_deposits")
    .update({ address: created.url, tx_id: null, meta: invoiceMeta })
    .eq("id", row.id);
  if (saveError) return { error: "Could not save the payment. Please try again." };
  const text =
    `${uiIconHtml(s, "wal_oxapay")} <b>${escapeHtml(uiText(s, "wal_oxapay"))}</b>\n\nAmount: <b>${money(usd)}</b>\n\n` +
    `Tap <b>Pay now</b>, choose your coin and send the exact amount shown on the OxaPay page. ` +
    (directCheckout
      ? `Your order is processed automatically after payment confirmation. If stock is unavailable, the payment stays in your wallet.\n`
      : `Your wallet is credited automatically once the network confirms it.\n`) +
    `⏳ The payment link is valid for 30 minutes.`;
  const kb: Button[][] = [
    [{ text: `💳 Pay now — ${money(usd)}`, url: created.url } as any],
    [uiBtn(s, "dep_verify", `oxachk:${row.id}`)],
    [uiUrlBtn(s, "dep_support", (s["support_link"] || "").trim() || DEFAULT_SUPPORT_LINK)],
    [uiBtn(s, "dep_cancel", directCheckout ? "copay" : "wallet")],
  ];
  return { text, kb, row: { ...row, address: created.url, meta: invoiceMeta } };
}

async function creditOxapayRow(row: any, info: import("@/lib/oxapay.server").OxapayInfo) {
  if (!paymentAttemptOpen(row)) return { credited: false as const, message: "Payment expired. Contact support if funds were sent." };
  const { oxapayIsPaid, oxapayCovers } = await import("@/lib/oxapay");
  const meta = (row.meta ?? {}) as any;
  if (meta.track_id !== info.trackId || info.orderId !== `D-${row.id}`)
    return { credited: false as const, message: "❌ This payment does not belong to this deposit." };
  if (!oxapayIsPaid(info.status))
    return {
      credited: false as const,
      message: `⏳ Payment not confirmed yet (status: <b>${escapeHtml(info.status || "pending")}</b>). Network confirmation can take a few minutes.`,
    };
  if ((info.currency && info.currency !== "USD") || !oxapayCovers(info.amount, Number(row.amount_usdt))) {
    await notifyAdmins(`⚠️ <b>OxaPay amount mismatch</b>\nDeposit <code>${row.id}</code>\nExpected ${money(row.amount_usdt)} · invoice ${info.amount} ${escapeHtml(info.currency)}`);
    return { credited: false as const, message: "❌ The paid amount does not match. Please contact support." };
  }

  const r = await settlePayment(
    Number(row.telegram_id),
    row,
    Number(row.amount_usdt),
    `OXA-${info.trackId}`,
    `Auto-verified via OxaPay (${info.coin || "crypto"})`,
  );
  return { credited: true as const, message: r.message, keyboard: r.keyboard };
}

async function verifyOxapayDeposit(chatId: number, id: string) {
  const { oxapaySettings } = await import("@/lib/oxapay-settle.server");
  const s = { ...(await getSettings()), ...(await oxapaySettings()) };
  const back: Button[][] = [
    [uiBtn(s, "dep_verify", `oxachk:${id}`)],
    [uiUrlBtn(s, "dep_support", (s["support_link"] || "").trim() || DEFAULT_SUPPORT_LINK)],
    [uiBtn(s, "dep_wallet", "wallet")],
  ];
  const { data: row } = await db
    .from("binance_deposits")
    .select("*")
    .eq("id", id)
    .eq("telegram_id", chatId)
    .eq("kind", "oxapay")
    .maybeSingle();
  if (!row) return { message: "❌ Payment not found.", keyboard: back };
  if (row.status === "credited") return { message: "✅ This payment was already processed.", keyboard: back };
  const trackId = String((row.meta as any)?.track_id ?? "");
  const { oxapayKey, oxapayPaymentInfo } = await import("@/lib/oxapay.server");
  const v = await oxapayPaymentInfo(oxapayKey(s), trackId);
  if (!v.ok) return { message: `⏳ Could not verify yet: ${escapeHtml(v.error)}`, keyboard: back };
  const r = await creditOxapayRow(row, v.info);
  return { message: r.message, keyboard: r.credited ? (r as any).keyboard : back };
}

/** Called by the OxaPay webhook after the invoice was re-read from OxaPay. */
export async function settleOxapayBotDeposit(depId: string, info: import("@/lib/oxapay.server").OxapayInfo) {
  const { data: row } = await db.from("binance_deposits").select("*").eq("id", depId).eq("kind", "oxapay").maybeSingle();
  if (!row) return { ok: false as const, reason: "deposit not found" };
  if (row.status === "credited") return { ok: true as const };
  const r = await creditOxapayRow(row, info);
  if (r.credited) {
    if (Number(row.telegram_id) > 0) await sendMessage(Number(row.telegram_id), r.message, (r as any).keyboard);
    return { ok: true as const };
  }
  return { ok: false as const, reason: r.message.replace(/<[^>]+>/g, "") };
}

/** Entry point for the EPS redirect back into the bot flow. */
export async function settleEpsBotPayment(depId: string | null, mtid?: string | null, gatewayTid?: string | null) {
  let row: any = null;
  if (depId) {
    const { data } = await db.from("binance_deposits").select("*").eq("id", depId).eq("kind", "eps").maybeSingle();
    row = data;
  }
  if (!row && mtid) {
    const { data } = await db
      .from("binance_deposits")
      .select("*")
      .eq("kind", "eps")
      .eq("meta->>mtid", mtid)
      .maybeSingle();
    row = data;
  }
  if (!row && gatewayTid) {
    const { data } = await db.from("binance_deposits").select("*").eq("kind", "eps")
      .eq("meta->>eps_tid", gatewayTid).maybeSingle();
    row = data;
  }
  if (!row) return { ok: false as const, reason: "payment not found" };
  if (row.status === "credited") return { ok: true as const, already: true };
  if (gatewayTid && !(row.meta as any)?.eps_tid) {
    row.meta = { ...((row.meta as any) ?? {}), eps_tid: gatewayTid };
    await db.from("binance_deposits").update({ meta: row.meta }).eq("id", row.id);
  }
  const r = await creditEpsRow(row);
  if (r.credited) {
    if (Number(row.telegram_id) > 0) await sendMessage(Number(row.telegram_id), r.message, (r as any).keyboard);
    return { ok: true as const, credited: true };
  }
  return { ok: false as const, reason: r.message.replace(/<[^>]+>/g, "") };
}








/** Customer sends the Binance Order ID / TXID: confirm it against Binance. */
async function submitBinanceTxid(chatId: number, depId: string, txid: string, username: string | null) {
  const vs = await getSettings();
  const back: Button[][] = [[uiBtn(vs, "com_wallet", "wallet")], [uiBtn(vs, "com_home", "home")]];
  txid = String(txid || "").trim().slice(0, 128);
  if (txid.length < 6) {
    return { message: "❌ That does not look like a valid Order ID / Transaction ID. Please try again.", keyboard: back };
  }
  const { data: row } = await db
    .from("binance_deposits")
    .select("*")
    .eq("id", depId)
    .eq("telegram_id", chatId)
    .maybeSingle();
  if (!row) return { message: "❌ Deposit request not found. Please start again.", keyboard: back };
  if (row.status === "credited") return { message: await alreadyPaidMessage(chatId, depId, "✅ This deposit was already added to your wallet."), keyboard: back };
  if (!paymentAttemptOpen(row)) {
    await db.from("binance_deposits").update({ status: "expired" }).eq("id", depId);
    return { message: "⌛ This deposit request expired. Please start a new one.", keyboard: back };
  }
  if (!(await verifyAttemptAllowed(row))) {
    return { message: "⏳ Too many attempts. Please wait 10 minutes and try again, or contact support.", keyboard: back };
  }

  if ((row.meta as any)?.fp_id && String(row.kind).startsWith("chain_")) {
    // Fingerprinted request: the hash is only a pointer. The transfer is credited to the
    // reservation whose amount it carries, never to whoever pasted it.
    const network = chainSchema.parse(String(row.kind).replace("chain_", ""));
    try { txid = chainTxid(network, txid); }
    catch { return { message: "Enter a valid blockchain TXID.", keyboard: back }; }
    let seen: Awaited<ReturnType<typeof checkChainTxid>> = null;
    try { seen = await checkChainTxid(network, row.address, txid, settleChainFingerprint, reportChainReview); }
    catch { return { message: "⏳ Could not read the blockchain right now. Please try again in a minute.", keyboard: back }; }
    const { data: fresh } = await db.from("binance_deposits").select("status").eq("id", row.id).maybeSingle();
    if (fresh?.status === "credited") return { message: "✅ Payment confirmed. See the confirmation message below.", keyboard: back };
    if (!seen) return { message: "⏳ This transaction is not final yet, or it is not a USDT transfer to our address. Please try again in a minute.", keyboard: back };
    if (seen.fingerprint_id === row.meta.fp_id && seen.status === "review") return { message: "⚠️ Your transfer was found but could not be confirmed automatically. Support will review it — nothing is lost.", keyboard: back };
    return { message: `❌ This transaction does not match your payment request. The amount that arrives must be exactly <code>${escapeHtml(String(row.meta.fp_payable))}</code> USDT. If you sent a different amount, contact support with this TXID.`, keyboard: back };
  }

  if (row.kind === "bybit" || String(row.kind).startsWith("chain_")) {
    if (String(row.kind).startsWith("chain_")) {
      try { txid = chainTxid(chainSchema.parse(String(row.kind).replace("chain_", "")), txid); }
      catch { return { message: "Enter a valid blockchain TXID.", keyboard: back }; }
    }
    const { error } = await db.from("binance_deposits").update({ tx_id: txid }).eq("id", row.id).eq("status", "pending");
    if (error) throw new Error("Bybit verification will retry.");
    row.tx_id = txid;
  }

  const r = await confirmByTxId(row, txid);
  if (r.ok) {
    const s = await settlePayment(chatId, row, r.amount, r.txId, "Verified via Binance — Order ID / TXID matched");
    return { message: s.message, keyboard: s.keyboard };
  }

  const expected = Number(row.amount_usdt);
  const method = row.kind === "bybit" ? "Bybit Pay" : row.kind === "payid" ? "Binance Pay" : `USDT ${row.network}`;
  const meta = (row.meta ?? {}) as any;
  const isOrder = Array.isArray(meta.items) && meta.items.length;
  // Keep the ID so the background checker can retry it; tell the admin once per ID.
  if (row.tx_id !== txid && !r.message.includes("already used")) {
    // A submitted ID never extends the original 30-minute deadline.
    await db
      .from("binance_deposits")
      .update({ tx_id: txid })
      .eq("id", depId);
    await db.from("payment_requests").insert({
      telegram_id: chatId,
      method,
      amount: expected,
      txid,
      sender_info: username ? "@" + username : String(chatId),
      status: "pending",
    });
    await notifyAdmins(
      `💳 <b>${isOrder ? "Order payment" : "Binance deposit"} — not confirmed yet</b>\nUser: <code>${chatId}</code>\nMethod: ${method}\nAmount: <b>${expected.toFixed(4)} USDT</b>\nOrder ID / TXID: <code>${escapeHtml(txid)}</code>\nReason: ${r.message.replace(/<[^>]+>/g, "")}` +
        (isOrder ? `\nItems: ${escapeHtml(String(meta.summary ?? ""))}` : ""),
    ).catch(() => {});
  }
  return {
    message: r.notFound
      ? `${r.message}\n\nNo need to tap anything — you'll get a message here as soon as it's confirmed.`
      : `${r.message}\n\nWe keep checking automatically. You can also send a corrected Order ID, or tap verify again.`,
    keyboard: [
      [uiBtn(vs, "dep_reverify", `bchk:${depId}`)],
      [uiBtn(vs, "dep_txid_title", `btx:${depId}`)],
      [uiUrlBtn(vs, "dep_support", (vs["support_link"] || "").trim() || DEFAULT_SUPPORT_LINK)],
      [uiBtn(vs, "dep_wallet", "wallet")],
    ] as Button[][],
  };
}

/* --------------------------------------------- automatic payment verifier */

let lastSweep = 0;

/**
 * Scans every open Binance Pay / USDT deposit and settles the ones Binance has
 * already received — no admin action and no user tap needed.
 */
export async function sweepBinanceDeposits(force = false) {
  if (!force && Date.now() - lastSweep < 45_000) return { skipped: true, settled: 0 };
  lastSweep = Date.now();

  // Expire all attempt types before checking payments, never recover late credit.
  const { error: expiryError } = await db.rpc("expire_payment_attempts");
  if (expiryError) throw new Error("Payment expiry will retry.");
  await sweepEpsDeposits().catch((error) => console.error("EPS recheck will retry", error));
  await sweepBybitWebsiteOrders().catch(() => {});
  // Unpaid / underpaid checkouts stop hanging forever.
  await expireAwaitingOrders().catch((e) => console.error("Awaiting order expiry failed:", e));

  const nowIso = new Date().toISOString();
  const { data: rows } = await db
    .from("binance_deposits")
    .select("*")
    .eq("status", "pending")
    .in("kind", ["payid", "crypto", "bybit"])
    .not("tx_id", "is", null)
    .gt("expires_at", nowIso)
    .order("created_at", { ascending: true })
    .limit(25);

  if (!rows?.length) return { skipped: false, settled: 0 };

  let settled = 0;

  for (const row of rows) {
    // Only payments with a customer-supplied Order ID / TXID are confirmed —
    // matching by amount alone could credit someone else's transfer.
    if (!row.tx_id) continue;
    const r = await confirmByTxId(row, String(row.tx_id), true);
    if (!r.ok) continue;
    const txId = r.txId;
    const amount = r.amount;

    const res = await settlePayment(
      Number(row.telegram_id),
      row,
      amount,
      txId,
      "Auto-verified via Binance API (background check)",
    );
    settled++;
    await db
      .from("payment_requests")
      .update({ status: "approved", admin_note: "Auto-verified via Binance API" })
      .eq("telegram_id", row.telegram_id)
      .eq("txid", txId)
      .eq("status", "pending");
    try {
      if (Number(row.telegram_id) > 0) await sendMessage(Number(row.telegram_id), res.message, res.keyboard);
    } catch {
      /* user blocked the bot */
    }
  }

  return { skipped: false, settled };
}

/** Separate bounded Bybit sweep for the existing authenticated notification tick. */
export async function sweepBybitDeposits() {
  await sweepBybitWebsiteOrders();
  const { data: rows } = await db.from("binance_deposits").select("*").eq("kind", "bybit").eq("status", "pending")
    .not("tx_id", "is", null).gt("expires_at", new Date().toISOString()).order("created_at").limit(5);
  for (const row of rows ?? []) {
    const result = await confirmByTxId(row, String(row.tx_id), true);
    if (!result.ok) continue;
    const settled = await settlePayment(Number(row.telegram_id), row, result.amount, result.txId, "Verified via Bybit API");
    await sendMessage(Number(row.telegram_id), settled.message, settled.keyboard).catch(() => {});
  }
}

export async function sweepBlockchainDeposits() {
  // Fingerprinted requests: scan the receiving addresses; runs only while the switch is on
  // or earlier reservations are still open.
  if (await chainScanNeeded()) await scanChainDeposits(settleChainFingerprint, undefined, reportChainReview).catch(() => {});
  await sweepBlockchainWebsiteOrders();
  const { data: rows } = await db.from("binance_deposits").select("*").in("kind", ["chain_trc20", "chain_bep20"]).eq("status", "pending").not("tx_id", "is", null).gt("expires_at", new Date().toISOString()).order("created_at").limit(5);
  for (const row of rows ?? []) {
    const result = await confirmByTxId(row, String(row.tx_id), true);
    if (!result.ok) continue;
    const settled = await settlePayment(Number(row.telegram_id), row, result.amount, result.txId, "Verified blockchain USDT");
    await sendMessage(Number(row.telegram_id), settled.message, settled.keyboard).catch(() => {});
  }
}

/* --------------------------------------------------- live channel posting */

/**
 * The bot's @username. Read from settings, otherwise resolved once from
 * Telegram (getMe) and stored so channel deep links always work.
 */
async function botUsername(settings: Record<string, string>): Promise<string> {
  const saved = (settings["bot_username"] || "").replace(/^@/, "").trim();
  if (saved) return saved;
  try {
    const me = await getMe();
    const uname = String(me?.result?.username || "").trim();
    if (uname) {
      await upsertSetting({ key: "bot_username", value: uname }, { onConflict: "key" });
      settings["bot_username"] = uname;
      invalidateSettings();
      return uname;
    }
  } catch {
    /* fall through */
  }
  return "";
}

/** Deep link that opens this product straight inside the bot. */
async function productDeepLink(settings: Record<string, string>, productId: string) {
  const uname = await botUsername(settings);
  if (!uname) return null;
  return `https://t.me/${uname}?start=p_${productId}`;
}

/** Big blue "open product" button under every channel post. */
async function channelProductButton(
  settings: Record<string, string>,
  product: any,
): Promise<Button[][] | undefined> {
  const botUrl = await productDeepLink(settings, product.id);
  const { customId, glyph } = productIcon(product);
  const site = menuButtonText(settings, "website");
  let slug = String(product.id);
  try {
    slug = (await currentSlugs([slug]))[slug] ?? slug;
  } catch {
    // The id route redirects to the product page; a slug read failure never drops the button.
  }
  return channelProductRow({
    botUrl,
    websiteUrl: productWebsiteUrl(siteUrl(settings), slug),
    botGlyph: glyph,
    botEmojiId: customId,
    websiteGlyph: site.glyph,
    websiteEmojiId: site.customId,
  });
}

/** Send a post to the configured sales/stock channel (banner when available). */
async function postToChannel(
  settings: Record<string, string>,
  text: string,
  kb?: Button[][],
  photo?: string | null,
  product?: any,
  kind?: NotifyKind,
) {
  // Admin routing matrix (Telegram Notifications) overrides legacy targets.
  if (kind) {
    const route = notifyRoute(settings, kind);
    if (route.configured) {
      if (!route.groups.length) return { sent: true };
      const failures: string[] = [];
      for (const chat of route.groups) {
        const r = await sendAlertMessage(chat, text, kb);
        if (!r.ok) failures.push(`${chat}: ${r.description ?? "Unknown Telegram error"}`);
      }
      if (failures.length === route.groups.length) throw new Error(`Telegram channel post failed: ${failures.join(" | ")}`);
      return { sent: true };
    }
  }
  // Per-source recipient: supplier-specific first, then in-house, then default.
  const scoped = product
    ? product.supplier_id
      ? settings[`announce_chat_supplier:${product.supplier_id}`]
      : settings["announce_chat_inhouse"]
    : undefined;
  const chat = (scoped ?? "").trim() || settings["announce_chat_id"];
  if (!chat) return { sent: false, reason: "No announcement channel/group ID configured" };
  if (photo) {
    // A slow/broken banner must never block the alert — fall back to text.
    const photoResult = await sendAnimation(chat, photo, text, kb).catch(() => ({ ok: false }) as any);
    if (photoResult.ok) return { sent: true };
  }
  const messageResult = await sendAlertMessage(chat, text, kb);
  if (!messageResult.ok) {
    throw new Error(`Telegram channel post failed: ${messageResult.description ?? "Unknown Telegram error"}`);
  }
  return { sent: true };
}


/**
 * Stock cards go to exactly two places: the configured group/channel and one
 * bot chat (`announce_bot_chat_id`, falling back to the first admin id).
 * No per-user DM fan-out — that was the source of timeouts and duplicates.
 */
export type CardDelivery = {
  prepareMessage?: (text: string, keyboard: Button[][] | undefined) => Promise<void>;
  channelSent?: boolean;
  botSent?: boolean;
  markChannelSent?: () => Promise<void>;
  markBotSent?: () => Promise<void>;
  /** Recorded BEFORE the bot send so an interrupted worker never resends it. */
  markBotAttempt?: () => Promise<void>;
  /** Telegram definitely refused → clear the attempt so the next tick retries. */
  markBotFailed?: () => Promise<void>;
};

function botAlertChat(s: Record<string, string>) {
  const explicit = (s["announce_bot_chat_id"] ?? "").trim();
  if (explicit) return explicit;
  return adminIds(s)[0] ?? "";
}

/**
 * Deliver one card. Each destination is marked only AFTER Telegram accepted it,
 * so a retry never re-posts a place that already got the message and never
 * skips a place that failed.
 */
async function deliverCard(
  s: Record<string, string>,
  text: string,
  kb: Button[][] | undefined,
  banner: string | null,
  product: any,
  delivery?: CardDelivery,
  kind?: NotifyKind,
) {
  // Alerts are text-only: sending banners made every card wait on Telegram
  // fetching the image, which blocked the queue. Images stay on product view.
  // Every card goes out as a native table; captions cannot hold tables.
  text = cardToTable(text);
  banner = null;
  if (delivery?.prepareMessage) await delivery.prepareMessage(text, kb);
  let channelSent = Boolean(delivery?.channelSent);
  let botSent = Boolean(delivery?.botSent);
  const problems: string[] = [];

  if (!channelSent) {
    try {
      const res = await postToChannel(s, text, kb, banner, product, kind);
      if (res.sent) {
        channelSent = true;
        if (delivery?.markChannelSent) await delivery.markChannelSent();
      } else problems.push(res.reason ?? "group post skipped");
    } catch (error) {
      problems.push(error instanceof Error ? error.message : String(error));
    }
  }

  if (!botSent) {
    const target = botAlertChat(s);
    if (!target) {
      botSent = true;
    } else {
      if (delivery?.markBotAttempt) await delivery.markBotAttempt();
      let ok = false;
      if (banner) ok = (await sendAnimation(target, banner, text, kb).catch(() => ({ ok: false }) as any)).ok;
      if (!ok) ok = (await sendAlertMessage(target, text, kb)).ok;
      if (ok) {
        botSent = true;
        if (delivery?.markBotSent) await delivery.markBotSent();
      } else {
        if (delivery?.markBotFailed) await delivery.markBotFailed().catch(() => {});
        problems.push("bot chat post failed");
      }
    }
  }

  if (!channelSent || !botSent) throw new Error(problems.join(" | ") || "Stock card delivery failed");
  return { channel: channelSent, bot: botSent, complete: true };
}

function fillTokens(tpl: string, map: Record<string, string>) {
  return tpl.replace(/\{(\w+)\}/g, (m, k) => map[k] ?? m);
}

export type SaleSource = "bot" | "website" | "api_website" | "api_bot";

const SALE_TAGS: Record<SaleSource, [AlertIconKey, string]> = {
  bot: ["sale_bot", "BOT ORDER"],
  website: ["sale_web", "WEBSITE ORDER"],
  api_website: ["sale_api", "RESELLER · WEBSITE"],
  api_bot: ["sale_api", "RESELLER · BOT"],
};

/** Group "new sale" post — one design for every sales channel. */
export async function announcePurchase(user: any, product: any, qty: number, source: SaleSource = "bot", durableDelivery = false, processing = false) {
  const s = await getSettings();
  const routed = durableDelivery && notifyRoute(s, "live_purchase").configured;
  if (!routed && (!s["announce_chat_id"] || !legacySwitchOn(s, "announce_sales"))) return { ok: false, error_code: 400, description: "Sales announcements disabled or destination missing" };
  const [tagIcon, tagLabel] = SALE_TAGS[source] ?? SALE_TAGS.bot;
  const who = escapeHtml(maskUsername(user?.username, user?.first_name));
  const text = saleTable({
    tag: alertIcon(s, tagIcon), label: tagLabel, userIcon: alertIcon(s, "sale_user"), who,
    qtyIcon: alertIcon(s, "sale_qty"), qty, productIcon: productIconHtml(product),
    product: escapeHtml(String(product?.name ?? "")), doneIcon: alertIcon(s, "sale_done"), processing,
  });
  const keyboard = await channelProductButton(s, product);
  if (durableDelivery) {
    // Under the admin matrix the general slot always means the General Chat group.
    if (notifyRoute(s, "live_purchase").configured) return await sendAlertMessage(notifyChatId(s, "general"), text, keyboard);
    const scoped = product?.supplier_id ? s[`announce_chat_supplier:${product.supplier_id}`] : s["announce_chat_inhouse"];
    const chat = (scoped ?? "").trim() || s["announce_chat_id"] || "";
    return await sendAlertMessage(chat, text, keyboard);
  }
  await postToChannel(s, text, keyboard);
  return { ok: true };
}

/** Announce a completed order by id. Never throws. */
export async function announceOrderSale(orderId: string, queuedDelivery = false) {
  return orderSaleCard(orderId, queuedDelivery, false);
}

/** "Order received — processing" card for a paid order waiting at the supplier. Never throws. */
export async function announceOrderProcessing(orderId: string) {
  return orderSaleCard(orderId, true, true);
}

async function orderSaleCard(orderId: string, queuedDelivery: boolean, processing: boolean) {
  try {
    const { data: o } = await (supabaseAdmin as any)
      .from("orders")
      .select("id,product_id,quantity,source,customer_name,reseller_id,status,telegram_id")
      .eq("id", orderId)
      .maybeSingle();
    if (!o) return { ok: false };
    // A processing card is only true while the order still waits; skip it quietly afterwards.
    if (processing) { if (o.status !== "pending") return { ok: true, skipped: true }; }
    else if (o.status !== "completed") return { ok: false };
    // Website completions are delivered by the DB-triggered live event queue,
    // not by each fulfil/retry callback (which could repeat or miss a post).
    if (o.source === "website" && !queuedDelivery) {
      const { postOrderCardsNow } = await import("@/lib/live-update.server");
      await postOrderCardsNow(orderId);
      return { ok: true, queued: true };
    }
    // An order that posted a "processing" card gets its delivered card from the queue (both groups, once).
    if (!queuedDelivery) {
      const { hasProcessingPost, postOrderCardsNow } = await import("@/lib/live-update.server");
      if (await hasProcessingPost(orderId)) {
        await postOrderCardsNow(orderId);
        return { ok: true, queued: true };
      }
    }
    const src: SaleSource =
      o.source === "api_bot" ? "api_bot" : o.source === "api_website" ? "api_website"
        : o.source === "telegram" || o.source === "bot" ? "bot" : "website";
    const { data: p } = await (supabaseAdmin as any).from("products").select("*").eq("id", o.product_id).maybeSingle();
    if (!p) return { ok: false };
    let who: { username?: string; first_name?: string } = { first_name: o.customer_name || "Customer" };
    if (src === "bot" && Number(o.telegram_id) > 0) {
      const { data: u } = await (supabaseAdmin as any).from("bot_users").select("username,first_name").eq("telegram_id", o.telegram_id).maybeSingle();
      if (u) who = u;
    }
    return await announcePurchase(who, p, Number(o.quantity ?? 1), src, queuedDelivery, processing);
  } catch (e) {
    console.error("[sale-announce]", e);
    return { ok: false, description: e instanceof Error ? e.message : String(e) };
  }
}

/** "User X just claimed free …" post for freebies / gift drops. */
export async function announceClaim(user: any, product: any) {
  const s = await getSettings();
  if (!notifyMatrixActive(s) && (!s["announce_chat_id"] || !legacySwitchOn(s, "announce_sales"))) return;
  const tpl = s["announce_claim_text"] || "User {user} just claimed free {product}.";
  const text = fillTokens(escapeHtml(tpl), {
    user: escapeHtml(maskUsername(user?.username, user?.first_name)),
    product: `${productIconHtml(product)} <b>${escapeHtml(String(product?.name ?? ""))}</b>`,
  });
  await postToChannel(s, text, await channelProductButton(s, product), null, undefined, "free_claim");
}

/** "BACK IN STOCK" card — posted to the channel AND DM'd to every bot user. */
export async function announceRestock(
  product: any,
  addedQty: number,
  available: number,
  skipDm: Set<number> = new Set(),
  delivery?: CardDelivery,
) {
  const s = await getSettings();
  if (!legacySwitchOn(s, "announce_restock")) return;
  const title = s["announce_restock_title"] || "BACK IN STOCK";
  const footer =
    s["announce_restock_footer"] || "Restocked units go fast — lock yours in before they're gone again.";
  const line = "━━━━━━━━━━━━━━━━";
  const text =
    `${alertIcon(s, "restock")} <b>${escapeHtml(title)}</b>\n${line}\n\n` +
    `${productIconHtml(product)} <b>${escapeHtml(String(product?.name ?? ""))}</b>\n\n` +
    (addedQty > 0
      ? `${alertIcon(s, "spark")} <b>${addedQty}</b> fresh unit(s) just landed.\n`
      : `${alertIcon(s, "spark")} Available again right now.\n`) +
    `${alertIcon(s, "price")} <b>Price</b>  ${money(product?.price)}\n` +
    `${alertIcon(s, "stock")} <b>In stock</b>  ${available} ready\n` +
    `${alertIcon(s, "delivery")} <b>Delivery</b>  automatic for in-stock items; some products are delivered by our team\n\n` +
    `<i>${escapeHtml(footer)}</i>`;

  const banner = bannerFor(product, s);
  return await deliverCard(s, text, await channelProductButton(s, product), banner, product, delivery, "restock");
}

/**
 * "NEW PRODUCT" card posted to the channel the moment a product goes live
 * (admin flips a supplier product ON). Unlisted products never reach here —
 * they only surface in the admin bell so the admin can decide first.
 */
export async function announceNewProduct(
  product: any,
  delivery?: CardDelivery,
) {
  const s = await getSettings();
  // Never announce a product the admin has not switched on.
  if (!product || product.is_active === false) return;
  if (!legacySwitchOn(s, "announce_new")) return;
  const title = s["announce_new_title"] || "JUST ADDED";
  const footer = s["announce_new_footer"] || "Available while stock lasts.";
  const line = "━━━━━━━━━━━━━━━━";
  const stock = Number(product?.supplier_stock ?? product?.stock ?? 0);
  const text =
    `${alertIcon(s, "new")} <b>${escapeHtml(title)}</b>\n${line}\n\n` +
    `${productIconHtml(product)} <b>${escapeHtml(String(product?.name ?? ""))}</b>\n\n` +
    `${alertIcon(s, "spark")} Brand new in the store.\n` +
    `${alertIcon(s, "price")} <b>Price</b>  ${money(product?.price)}\n` +
    (stock > 0 ? `${alertIcon(s, "stock")} <b>In stock</b>  ${stock} ready\n` : "") +
    `${alertIcon(s, "delivery")} <b>Delivery</b>  automatic for in-stock items; some products are delivered by our team\n` +
    `\n<i>${escapeHtml(footer)}</i>`;

  const banner = bannerFor(product, s);
  return await deliverCard(s, text, await channelProductButton(s, product), banner, product, delivery, "new_product");
}

/**
 * "STILL AVAILABLE" card — sent only when an admin presses Alert on a product.
 * Same durable delivery as other cards (groups/channels + every bot customer).
 */
export async function announceStillAvailable(
  product: any,
  available: number,
  delivery?: CardDelivery,
) {
  const s = await getSettings();
  if (!product || product.is_active === false) return;
  if (available <= 0) return;
  const line = "━━━━━━━━━━━━━━━━";
  const note = String(product?.important_note ?? "").replace(/<[^>]*>/g, "").trim();
  const text =
    `${alertIcon(s, "bell")} <b>STILL AVAILABLE</b>\n${line}\n\n` +
    `${productIconHtml(product)} <b>${escapeHtml(String(product?.name ?? ""))}</b>\n\n` +
    `${alertIcon(s, "price")} <b>Price</b>  ${money(product?.price)}\n` +
    `${alertIcon(s, "stock")} <b>Stock</b>  ${available} items\n` +
    (note ? `\n<b>Note:</b> ${escapeHtml(note.slice(0, 600))}\n` : "") +
    `\n${alertIcon(s, "delivery")} <i>In stock now — instant automatic delivery.</i>`;
  return await deliverCard(s, text, await channelProductButton(s, product), null, product, delivery, "still_available");
}

/**
 * "LOW STOCK" / "OUT OF STOCK" card — posted when a supplier's stock for a
 * listed product falls to (or below) the alert threshold. Toggle with the
 * `announce_low` setting (default ON), threshold `announce_low_threshold`.
 */
export async function announceLowStock(
  product: any,
  available: number,
  delivery?: CardDelivery,
) {
  const s = await getSettings();
  if (!product || product.is_active === false) return;
  if (!legacySwitchOn(s, "announce_low")) return;
  const out = available <= 0;
  const title = out
    ? s["announce_out_title"] || "SOLD OUT"
    : s["announce_low_title"] || "ALMOST GONE";
  const footer = out
    ? s["announce_out_footer"] || "Sold out for now — you'll be the first to know the moment it returns."
    : s["announce_low_footer"] || "This is your final chance — secure it before it's gone for good.";
  const line = "━━━━━━━━━━━━━━━━";
  const text =
    `${alertIcon(s, out ? "out" : "low")} <b>${escapeHtml(title)}</b>\n${line}\n\n` +
    `${productIconHtml(product)} <b>${escapeHtml(String(product?.name ?? ""))}</b>\n\n` +
    (out
      ? `${alertIcon(s, "stock")} <b>Stock</b>  none left\n`
      : `${alertIcon(s, "stock")} <b>Only ${available} left</b> in stock\n`) +
    `${alertIcon(s, "price")} <b>Price</b>  ${money(product?.price)}\n` +
    (out
      ? `${alertIcon(s, "bell")} We'll post again the second it's restocked\n`
      : `${alertIcon(s, "delivery")} <b>Delivery</b>  automatic for in-stock items; some products are delivered by our team\n`) +
    `\n<i>${escapeHtml(footer)}</i>`;

  const banner = bannerFor(product, s);
  return await deliverCard(s, text, await channelProductButton(s, product), banner, product, delivery, out ? "sold_out" : "low_stock");
}

/**
 * "PRICE DROP" / "PRICE UPDATE" card — posted when a listed product's selling
 * price actually changes. Toggle with `announce_price` (default ON); price
 * rises can be silenced separately with `announce_price_up` (default OFF).
 */
export async function announcePriceChange(
  product: any,
  oldPrice: number,
  newPrice: number,
  delivery?: CardDelivery,
) {
  const s = await getSettings();
  if (!product || product.is_active === false) return { channel: true, bot: true, complete: true };
  const down = Number(newPrice) < Number(oldPrice);
  const legacyDisabled = !notifyMatrixActive(s) && ((s["announce_price"] ?? "on").toLowerCase() === "off" ||
    (!down && (s["announce_price_up"] ?? "on").toLowerCase() !== "on"));
  if (legacyDisabled) {
    if (!delivery?.prepareMessage || product.customer_alerts_enabled === false) return { channel: true, bot: true, complete: true };
    // Customer switch is independent of the pre-existing admin/group settings.
    delivery = { ...delivery, channelSent: true, botSent: true };
  }
  // Admin choice: "both" (group + bot) or "bot" (bot only, no group post).
  if (!notifyMatrixActive(s) && (s["announce_price_target"] ?? "both").toLowerCase() === "bot") {
    delivery = { ...(delivery ?? {}), channelSent: true } as CardDelivery;
  }
  const title = down
    ? s["announce_price_down_title"] || "PRICE DROP"
    : s["announce_price_up_title"] || "PRICE UPDATE";
  const footer = down
    ? s["announce_price_down_footer"] || "Limited-time pricing — it can go back up as soon as supply tightens."
    : s["announce_price_up_footer"] || "Pricing for this product has just been updated.";
  const line = "━━━━━━━━━━━━━━━━";
  const saved = Math.max(0, Number(oldPrice) - Number(newPrice));
  const percent = Number(oldPrice) > 0 ? Math.round((saved / Number(oldPrice)) * 100) : 0;
  const text =
    `${alertIcon(s, down ? "price_down" : "price_up")} <b>${escapeHtml(title)}</b>\n${line}\n\n` +
    `${productIconHtml(product)} <b>${escapeHtml(String(product?.name ?? ""))}</b>\n\n` +
    `${alertIcon(s, "price")} <b>Was</b>  <s>${money(oldPrice)}</s>\n` +
    `${alertIcon(s, "spark")} <b>Now</b>  ${money(newPrice)}\n` +
    (down && saved > 0 ? `${alertIcon(s, "save")} <b>You save</b>  ${money(saved)}${percent > 0 ? ` (${percent}% off)` : ""}\n` : "") +
    `${alertIcon(s, "delivery")} <b>Delivery</b>  automatic for in-stock items; some products are delivered by our team\n` +
    `\n<i>${escapeHtml(footer)}</i>`;

  const banner = bannerFor(product, s);
  return await deliverCard(s, text, await channelProductButton(s, product), banner, product, delivery, "price_change");
}

function flashLeft(endsAt: string | null | undefined) {
  const ms = Date.parse(String(endsAt ?? "")) - Date.now();
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  return h > 0 ? `${h}h ${m}m` : `${Math.max(1, m)}m`;
}

/**
 * FLASH SALE card (start) / "flash sale ended" card — group/channel once and
 * admin bot once, through the same durable delivery as the other cards.
 */
export async function announceFlashSale(
  product: any,
  started: boolean,
  oldPrice: number,
  newPrice: number,
  delivery?: CardDelivery,
) {
  const s = await getSettings();
  if (!product || product.is_active === false) return { channel: true, bot: true, complete: true };
  const line = "━━━━━━━━━━━━━━━━";
  let text: string;
  if (started) {
    const off = oldPrice > 0 ? Math.round(((oldPrice - newPrice) / oldPrice) * 100) : 0;
    const left = flashLeft(product.flash_ends_at);
    text =
      `${alertIcon(s, "flash")} <b>Limited-time sale</b>\n${line}\n\n` +
      `${productIconHtml(product)} <b>${escapeHtml(String(product?.name ?? ""))}</b>\n\n` +
      `${alertIcon(s, "price")} <b>Was</b>  <s>${money(oldPrice)}</s>\n` +
      `${alertIcon(s, "spark")} <b>Now</b>  ${money(newPrice)}${off > 0 ? ` (-${off}%)` : ""}\n` +
      (left ? `\n${alertIcon(s, "timer")} <b>Sale ends in ${left}</b>\n` : "\n") +
      `<i>Grab it before the timer runs out.</i>`;
  } else {
    text =
      `${alertIcon(s, "flash_end")} <b>FLASH SALE ENDED</b>\n${line}\n\n` +
      `${productIconHtml(product)} <b>${escapeHtml(String(product?.name ?? ""))}</b>\n\n` +
      `${alertIcon(s, "price")} <b>Price</b>  ${money(newPrice)}\n\n` +
      `<i>The limited-time price has ended. Regular pricing is back.</i>`;
  }
  const banner = bannerFor(product, s);
  return await deliverCard(s, text, await channelProductButton(s, product), banner, product, delivery, "flash_sale");
}

/** BULK DISCOUNT card — durable DM to every reachable user plus configured groups. */
export async function announceBulkDiscount(product: any, channel: string, tiers: { min_qty: number; type: string; value: number }[], adminId: string, requestId: string) {
  const s = await getSettings();
  if (!product || product.is_active === false || !tiers.length) return;
  const text = bulkDiscountCard({
    productName: String(product.name ?? ""), productIcon: productIconHtml(product),
    basePrice: Number(product.price), channel, tiers,
    icons: {
      badge: alertIcon(s, "bulk"), end: alertIcon(s, "bulk_end"), base: alertIcon(s, "bulk_base"),
      row: alertIcon(s, "bulk_row"), arrow: alertIcon(s, "bulk_arrow"),
      off: alertIcon(s, "bulk_off"), note: alertIcon(s, "bulk_note"),
    },
  });
  const { queueRichCatalogueNotice } = await import("@/lib/product-list.server");
  return queueRichCatalogueNotice({
    kind: "bulk_discount",
    text, keyboard: await channelProductButton(s, product), adminId,
    requestId: `bulk:${requestId}:${product.id}`, title: `Bulk Discount · ${String(product.name ?? "")}`,
  });
}

async function activeApiUsers() {
  const { data } = await db
    .from("resellers")
    .select("id,name,balance,discount_percent,is_active,allow_website,allow_bot,telegram_id")
    .eq("is_active", true)
    .not("telegram_id", "is", null);
  return (data ?? []) as any[];
}

/** Flash sale start/end notice for API users only (their own API price). */
export async function notifyApiUsersFlash(product: any, started: boolean) {
  if (!product || product.owner_reseller_id) return;
  const { apiUnitPrice } = await import("@/lib/reseller/core.server");
  const name = escapeHtml(String(product.name ?? ""));
  const left = flashLeft(product.flash_ends_at);
  const bell = alertIcon(await getSettings(), "api_notice");
  for (const r of await activeApiUsers()) {
    const now = apiUnitPrice(product, r);
    const text = started
      ? `${bell} Dear API user, <b>${name}</b> is on a flash sale — price is <b>down</b> to <b>${money(now)}</b>` +
        `${left ? ` for the next <b>${left}</b>` : ""}. This is a temporary sale price; you'll get another message when it ends.`
      : `${bell} Dear API user, the flash sale on <b>${name}</b> has ended. Your API price is back to <b>${money(now)}</b> per item.`;
    try {
      await sendMessage(Number(r.telegram_id), text);
    } catch (e) {
      console.error("API flash notice failed:", r.id, e);
    }
  }
}

/** API price changed by the admin → notice to API users only. */
export async function notifyApiUsersPriceChange(before: any, after: any) {
  if (!after || after.is_active === false || after.owner_reseller_id) return;
  const { apiUnitPrice } = await import("@/lib/reseller/core.server");
  const name = escapeHtml(String(after.name ?? ""));
  const bell = alertIcon(await getSettings(), "api_notice");
  for (const r of await activeApiUsers()) {
    const prev = apiUnitPrice(before, r);
    const next = apiUnitPrice(after, r);
    if (Math.abs(prev - next) < 0.01) continue;
    const down = next < prev;
    const text =
      `${bell} <b>QORIX API price ${down ? "decreased" : "increased"}</b>\n` +
      `<b>Product:</b> ${name}\n` +
      `<b>Previous:</b> ${money(prev)} per item\n` +
      `<b>Updated:</b> ${money(next)} per item\n\n` +
      (down
        ? "This lower cost is a positive sales opportunity for new API sales. Existing orders are unchanged."
        : "Please adjust your prices for new API sales. Existing orders are unchanged.");
    try {
      await sendMessage(Number(r.telegram_id), text);
    } catch (e) {
      console.error("API price notice failed:", r.id, e);
    }
  }
}

/**
 * "REMOVED" card — posted when an admin deletes a product that was live.
 * Uses the same channel + bot DM fan-out as the other stock cards.
 */
export async function announceProductRemoved(product: any, delivery?: CardDelivery) {
  const s = await getSettings();
  if (!legacySwitchOn(s, "announce_removed")) return;
  const title = s["announce_removed_title"] || "REMOVED";
  const footer = s["announce_removed_footer"] || "This product is no longer available in the store.";
  const line = "──────────────────────";
  const text =
    `${alertIcon(s, "removed")} <b>${escapeHtml(title)}</b>\n${line}\n\n` +
    `${productIconHtml(product)} <b>${escapeHtml(String(product?.name ?? ""))}</b>\n\n` +
    `<i>${escapeHtml(footer)}</i>`;
  return await deliverCard(s, text, undefined, null, product, delivery, "product_removed");
}









/* ------------------------------------------------------------- dispatchers */

/** Operational gate: never let the general settings cache delay maintenance changes. */
async function liveBotMaintenance(): Promise<Record<string, string>> {
  const { data, error } = await db
    .from("bot_settings")
    .select("key,value")
    .in("key", ["bot_maintenance", "bot_maintenance_message", "admin_telegram_ids", "admin_ids"]);
  if (error) throw new Error("Could not check bot maintenance");
  const settings: Record<string, string> = {};
  for (const row of data ?? []) settings[row.key] = row.value ?? "";
  return settings;
}

export async function handleUpdate(update: any) {
  if (update.pre_checkout_query) return await handleStarsPreCheckout(update.pre_checkout_query);
  if (update.message?.successful_payment) {
    try { return await handleStarsPaid(update.message); } finally { await flushBackground(); }
  }
  if (update.my_chat_member) {
    const evidence = membershipContact(update);
    if (evidence) await recordContact(evidence.id, evidence.status, evidence.at);
    return;
  }
  // A fresh worker must load every bot setting before it can reply. Stop the
  // button's loading spinner right away instead of after that load.
  const earlyAck = Boolean(
    update.callback_query?.id && !(settingsCache && Date.now() - settingsCache.at < SETTINGS_TTL_MS),
  );
  if (earlyAck) defer(() => answerCallback(update.callback_query.id));
  // Warm the settings cache while the rest of the handler starts.
  void getSettings();
  // Payment sweep + all bookkeeping run after the user already got a reply.
  defer(() => sweepBinanceDeposits().catch(() => {}));
  try {
    // Bot maintenance (separate from website maintenance): admins pass, everyone else gets a notice.
    {
      const ms = await liveBotMaintenance();
      if ((ms["bot_maintenance"] ?? "").trim().toLowerCase() === "on") {
        const cq = update.callback_query;
        const m = update.message ?? update.edited_message;
        const fromId = Number(cq?.from?.id ?? m?.from?.id ?? 0);
        if (fromId && !(await isAdmin(fromId, ms))) {
          const note =
            (ms["bot_maintenance_message"] ?? "").trim() ||
            "🛠 The bot is under maintenance right now. Please try again a little later.";
          if (cq && earlyAck) {
            // Already acknowledged, so show the notice as a chat message.
            if (cq.message?.chat?.id) await sendMessage(cq.message.chat.id, escapeHtml(note)).catch(() => {});
          } else if (cq) {
            await answerCallback(cq.id, note.slice(0, 190), true).catch(() => {});
          } else if (m && m.chat?.type === "private") {
            await sendMessage(m.chat.id, escapeHtml(note)).catch(() => {});
          }
          return;
        }
      }
    }
    if (update.callback_query) return await handleCallback(update.callback_query);
    const msg = update.message ?? update.edited_message;
    if (msg) return await handleMessage(msg);
  } finally {
    await flushBackground();
  }
}

async function handleMessage(msg: any) {
  if (!msg.from || msg.chat?.type !== "private") return;
  const chatId = msg.chat.id as number;
  const websiteOwner = msg.from.id === chatId ? chatId : null;
  const text: string = msg.text ?? msg.caption ?? "";
  const payload = text.startsWith("/start ") ? text.slice(7).trim() : undefined;
  // Load the user and settings together so the first reply is not delayed.
  const [user] = await Promise.all([upsertUser(msg.from, payload), getSettings()]);
  if (!user) return;
  defer(() => recordContact(chatId, "reachable", new Date(Number(msg.date ?? Date.now() / 1000) * 1000).toISOString()).catch(() => {}));
  if (user.is_banned) {
    await sendMessage(chatId, "🚫 Your account has been banned.");
    return;
  }
  defer(() => trackMessage(chatId, msg.message_id));

  // Community gate: nothing in the bot opens until every required chat is joined.
  {
    const gateSettings = await getSettings();
    if (joinGateOn(gateSettings) && !(await isAdmin(chatId, gateSettings))) {
      const missing = await missingJoins(chatId, gateSettings);
      if (missing.length) {
        if (text.startsWith("/start")) await setState(chatId, { msgs: (user.state as any)?.msgs ?? [] });
        const gv = joinGateView(gateSettings, missing);
        await say(chatId, gv.text, gv.kb);
        return;
      }
    }
  }

  // A pending admin broadcast owns the next message, even command-like text.
  // Persist before consuming the prompt; the scheduled sender resumes delivery.
  if (user.state?.awaiting === "broadcast") {
    if (!(await isAdmin(chatId))) return;
    try {
      const queued = await enqueueAdminBroadcast(chatId, msg);
      await setState(chatId, { ...user.state, awaiting: null });
      await say(chatId, `📢 Broadcast saved for ${queued.total} users. Delivery will continue automatically.`, ADM_BACK);
      defer(async () => {
        const { drainStockAudience } = await import("@/lib/bot/stock-audience.server");
        await drainStockAudience(db);
      });
    } catch (error) {
      await say(chatId, `❌ ${escapeHtml(error instanceof Error ? error.message : "Could not save broadcast")}`, ADM_BACK);
    }
    return;
  }

  if (text.startsWith("/start")) {
    await setState(chatId, { msgs: (user.state as any)?.msgs ?? [] });


    // Website "Connect Telegram" login: /start wlg_<code> confirms the browser's one-time login.
    if (payload?.startsWith("wlg_")) {
      const { data: res } = await db.rpc("confirm_web_login_code" as any, { _code: payload.slice(4).slice(0, 40), _telegram_id: chatId });
      const msgs: Record<string, string> = {
        ok: "✅ <b>Website login authorized</b>\n\nGo back to the website — you are now signed in with this same account, wallet and orders.",
        expired: "⌛ This login link expired. Tap Connect Telegram on the website again.",
        used: "ℹ️ This login link was already used.",
      };
      await say(chatId, msgs[String(res)] ?? "❌ This login link is not valid. Tap Connect Telegram on the website again.", [[{ text: "🏠 Home", callback_data: "home" }]]);
      return;
    }
    // Website Deposit page: /start wl_<code> connects the website account to this wallet.
    if (payload?.startsWith("wl_")) {
      const { data: res } = await db.rpc("consume_web_link_code" as any, { _code: payload.slice(3).slice(0, 40), _telegram_id: chatId });
      const msgs: Record<string, string> = {
        ok: "✅ <b>Website account connected</b>\n\nYour website Deposit page now uses this same wallet. Go back to the website and refresh.",
        taken: "⚠️ This Telegram account is already connected to another website account.",
        expired: "⌛ This link expired. Open the Deposit page on the website and tap Connect again.",
        used: "ℹ️ This link was already used.",
      };
      await say(chatId, msgs[String(res)] ?? "❌ This link is not valid. Open the Deposit page on the website and tap Connect again.", [[{ text: "🏠 Home", callback_data: "home" }]]);
      return;
    }
    // Deep link from a channel post: /start p_<product-id> opens that product.
    if (payload?.startsWith("p_")) {
      const view = await productView(payload.slice(2), chatId, websiteOwner);
      if (view) {
        await showView(chatId, undefined, view);
        return;
      }
    }
    const settings = await getSettings();
    await sendHome(chatId, user, settings, websiteOwner);
    return;
  }

  if (/^\/help\b/.test(text)) {
    await say(
      chatId,
      "ℹ️ <b>How this bot works</b>\n\n" +
        "Browse AI & SaaS products, pay from your wallet and receive your order in this chat.\n\n" +
        "<b>Commands</b>\n" +
        "/start – Main menu\n/products – Open the shop\n/wallet – Balance & deposit\n" +
        "/api – Developer API\n/support – Contact support\n/help – This guide",
      [[uiBtn(await getSettings(), "com_home", "home")]],
    );
    return;
  }

  // shortcut commands
  if (
    /^\/(menu|products|wallet|api|support)\b/.test(
      text,
    )
  ) {
    const cmd = text.slice(1).split(/[\s@]/)[0] ?? "";
    const fresh = user;
    if (cmd === "api") {
      const v = await apiPanelView(fresh);
      await say(chatId, v.text, v.kb);
    } else if (cmd === "menu") {
      const settings = await getSettings();
      await sendHome(chatId, fresh, settings, websiteOwner);
    } else if (cmd === "products") {
      const v = await shopView(0, chatId);
      await say(chatId, v.text, v.kb);
    } else if (cmd === "wallet") {
      const v = await walletView(fresh, websiteOwner);
      await say(chatId, v.text, v.kb);
    } else {
      const v = await supportView();
      await say(chatId, v.text, v.kb);
    }
    return;
  }

  // Persistent reply-keyboard shortcuts. Match the visible labels as well as
  // their plain names, because Telegram sends the button text back verbatim.
  const menuChoice = text.replace(/^[^\p{L}\p{N}]+/u, "").trim().toLowerCase();
  if (menuChoice === "products" || menuChoice === "deposit" || menuChoice === "my orders") {
    if (menuChoice === "products") {
      const v = await allProductsView(0, "all", chatId);
      await say(chatId, v.text, v.kb);
    } else if (menuChoice === "deposit") {
      const v = await walletView(user, websiteOwner);
      await say(chatId, v.text, v.kb);
    } else {
      const v = await ordersView(chatId, 0);
      await say(chatId, v.text, v.kb);
    }
    return;
  }


  if (text.startsWith("/admin")) {
    if (!(await isAdmin(chatId))) {
      await say(chatId, "⛔ You are not an admin.");
      return;
    }
    await say(chatId, await adminStatsText(), adminKeyboard());
    return;
  }

  // state machine
  const state = (user.state ?? {}) as any;
  if (state.vendor) {
    try {
      const v = await vendorInteraction(chatId, state, null, text);
      await setState(chatId, v.state);
      await say(chatId, v.text, v.kb);
    } catch (e) {
      await say(chatId, escapeHtml(e instanceof Error ? e.message : "Could not save answer. Please try again."), [[{text:"Resume Application",callback_data:"ven:custom",style:"primary"},{text:"Cancel",callback_data:"ven:cancel",style:"danger"}]]);
    }
    return;
  }
  if (state.awaiting === "sup_new" || state.awaiting === "sup_reply" || state.awaiting === "adm_tk_reply") {
    const kind = String(state.awaiting);
    state.awaiting = null;
    await setState(chatId, state);
    const body = text.trim();
    if (!body) {
      await say(chatId, "❌ Please send a text message.", [[{ text: "⬅️ Support", callback_data: "support" }]]);
      return;
    }
    if (kind === "sup_new") {
      const t = await createTicket(await getUser(chatId), body);
      await say(
        chatId,
        t
          ? `✅ <b>Ticket ${ticketCode(t.ticket_no)} created.</b>\nOur team will reply here in this chat.`
          : "❌ Could not create the ticket. Please try again.",
        [[{ text: "🎫 My Tickets", callback_data: "sup:list" }], [{ text: "🏠 Home", callback_data: "home" }]],
      );
      return;
    }
    if (kind === "sup_reply") {
      await postTicketReply(String(state.sup_ticket), "user", body, (await getUser(chatId))?.username ?? undefined);
      const v = await ticketView(String(state.sup_ticket), "user");
      await say(chatId, `✅ Reply sent.\n\n${v.text}`, v.kb);
      return;
    }
    if (!(await isAdmin(chatId))) return;
    await postTicketReply(String(state.adm_ticket), "admin", body, "Support");
    const v = await ticketView(String(state.adm_ticket), "admin");
    await say(chatId, `✅ Reply delivered to the customer.\n\n${v.text}`, v.kb);
    return;
  }
  if (state.awaiting === "api_topup" || state.awaiting === "api_alert") {
    await handleApiState(chatId, String(state.awaiting), text, state);
    return;
  }
  if (state.awaiting === "adm_pe_search" || state.awaiting === "adm_pe_field") {
    await handleProductEditState(chatId, msg, text, state);
    return;
  }
  if (state.awaiting === "adm_join_emoji") {
    await handleJoinEmojiState(chatId, msg, text, state);
    return;
  }
  if (state.awaiting === "adm_live_emoji") {
    await handleLiveEmojiState(chatId, msg, text, state);
    return;
  }
  if (state.awaiting === "adm_api_icon") {
    await handleApiIconState(chatId, msg, text, state);
    return;
  }
  switch (state.awaiting) {
    case "oxa_amount": {
      const amount = Math.round(Number(text.replace(/[^0-9.]/g, "")) * 100) / 100;
      if (!amount || amount < 1 || amount > 5000) {
        await say(chatId, "❌ Please send an amount in USD between 1 and 5000, e.g. <code>5</code>");
        return;
      }
      state.awaiting = null;
      await setState(chatId, state);
      const r = await startOxapayDeposit(chatId, amount);
      if ("error" in r) {
        await say(chatId, r.error.startsWith("ℹ️") ? r.error : `❌ ${escapeHtml(r.error)}`, [[{ text: "⬅️ Wallet", callback_data: "wallet" }]]);
        return;
      }
      await say(chatId, r.text, r.kb);
      return;
    }
    case "eps_amount": {
      const amount = Number(text.replace(/[^0-9.]/g, ""));
      if (!amount || amount <= 0) {
        await say(chatId, "❌ Please send a valid amount in USD, e.g. <code>5</code>");
        return;
      }
      const channel: EpsChannel = state.eps_channel === "card" ? "card" : "mfs";
      state.awaiting = null;
      await setState(chatId, state);
      const er = await startEpsDeposit(chatId, channel, amount);
      if ("error" in er && er.error) {
        await say(chatId, `❌ ${escapeHtml(er.error)}`, [[{ text: "⬅️ Wallet", callback_data: "wallet" }]]);
        return;
      }
      const ev = epsView((er as any).row, await getSettings());
      await say(chatId, ev.text, ev.kb);
      return;
    }
    case "stars_amount": {
      const amount = Math.round(Number(text.replace(/[^0-9.]/g, "")) * 100) / 100;
      if (!amount || amount < 0.01 || amount > 10000) { await say(chatId, "❌ Please send a valid amount, e.g. <code>1</code>"); return; }
      state.awaiting = null;
      await setState(chatId, state);
      const r = await startStarsPayment(chatId, amount, null);
      if ("error" in r) await say(chatId, `❌ ${escapeHtml(r.error)}`, [[{ text: "⬅️ Wallet", callback_data: "wallet" }]]);
      return;
    }
    case "bin_amount": {

      const amount = Number(text.replace(/[^0-9.]/g, ""));
      if (!amount || amount <= 0) {
        await say(chatId, "❌ Please send a valid amount, e.g. <code>10</code>");
        return;
      }
      const kind = state.bin_kind === "chain_trc20" ? "chain_trc20" : state.bin_kind === "chain_bep20" ? "chain_bep20" : state.bin_kind === "bybit" ? "bybit" : state.bin_kind === "crypto" ? "crypto" : "payid";
      state.awaiting = null;
      await setState(chatId, state);
      const r = await startBinanceDeposit(chatId, kind, amount, state.bin_network);
      if ("error" in r && r.error) {
        await say(chatId, `❌ ${escapeHtml(r.error)}`, [[{ text: "⬅️ Wallet", callback_data: "wallet" }]]);
        return;
      }
      const view = binanceView((r as any).row, await getSettings());
      await say(chatId, view.text, view.kb);
      return;
    }
    case "bin_txid": {
      const txid = text.trim();
      const progress = await say(chatId, "⏳ <b>Verifying your payment. Please wait.</b>");
      state.awaiting = null;
      await setState(chatId, state);
      try {
        const r = await submitBinanceTxid(chatId, state.bin_dep_id, txid, msg.from.username ?? null);
        if (progress.ok && progress.result?.message_id) {
          const updated = await editMessage(chatId, progress.result.message_id, r.message, r.keyboard);
          if (!updated.ok) await say(chatId, r.message, r.keyboard);
        } else {
          await say(chatId, r.message, r.keyboard);
        }
      } catch (error) {
        console.error("Binance payment submission interrupted", error);
        const message = "⏳ Payment verification is temporarily unavailable. Please try again shortly.";
        if (progress.ok && progress.result?.message_id) {
          const updated = await editMessage(chatId, progress.result.message_id, message);
          if (!updated.ok) await say(chatId, message);
        } else await say(chatId, message);
      }
      return;
    }
    case "deposit_amount": {

      const amount = Number(text.replace(/[^0-9.]/g, ""));
      if (!amount || amount <= 0) {
        await say(chatId, "❌ Please send a valid amount, e.g. <code>10</code>");
        return;
      }
      state.amount = amount;
      state.awaiting = "deposit_txid";
      await setState(chatId, state);
      await say(chatId, "🧾 Now send the <b>TXID / sender number</b> of your payment.");
      return;
    }
    case "deposit_txid": {
      await db.from("payment_requests").insert({
        telegram_id: chatId,
        method: state.method,
        amount: state.amount,
        txid: text.trim(),
        sender_info: msg.from.username ? "@" + msg.from.username : String(chatId),
      });
      state.awaiting = null;
      await setState(chatId, state);
      await say(chatId, "✅ Payment request submitted. An admin will verify it shortly.", [
        [uiBtn(await getSettings(), "com_home", "home")],
      ]);
      await notifyAdmins(
        `💳 <b>New deposit request</b>\nUser: <code>${chatId}</code>\nMethod: ${state.method}\nAmount: ${money(state.amount)}\nTXID: <code>${text.trim()}</code>`,
      );
      return;
    }
    case "redeem": {
      const code = text.trim().toUpperCase();
      state.awaiting = null;
      await setState(chatId, state);
      // Single atomic claim — the same code can never be redeemed twice.
      const { data: claim, error: claimError } = await db.rpc("redeem_code_claim", {
        _code: code,
        _telegram_id: chatId,
      });
      if (claimError || !claim || !(claim as any).ok) {
        await say(chatId, "❌ Invalid or already used code.", [[uiBtn(await getSettings(), "com_home", "home")]]);
        return;
      }
      const rc = { amount: Number((claim as any).amount ?? 0) };
      await say(chatId, `🎉 Code redeemed! ${money(rc.amount)} added to your balance.`, [

        [uiBtn(await getSettings(), "com_wallet", "wallet")],
        [uiBtn(await getSettings(), "com_home", "home")],
      ]);
      return;
    }
    case "manual_input": {
      const cfg = await manualInputFor(String(state.product_id));
      const res = validateManualReply(cfg, text);
      if ("error" in res) {
        await say(chatId, `❌ ${escapeHtml(res.error)}`, [[{ text: "⬅️ Cancel", callback_data: `p:${state.product_id}` }]]);
        return;
      }
      const qty = cfg.qty_per_line ? res.lines.length : Math.max(1, Number(state.mi_qty) || 1);
      const pid = String(state.product_id);
      state.awaiting = null;
      delete state.mi_qty;
      await setState(chatId, state);
      const view = await startCheckout(chatId, [{ product_id: pid, qty }], { [pid]: res.lines }, websiteOwner);
      if (view) await say(chatId, view.text, view.kb);
      return;
    }
    case "buyer_input": {
      const pid = String(state.product_id);
      const fields = await buyerInputFields(pid);
      const idx = Math.max(0, Number(state.bi_idx) || 0);
      const field = fields[idx];
      const values: Record<string, string> = { ...((state.bi_values as Record<string, string>) ?? {}) };
      const qty = Math.max(1, Number(state.bi_qty) || 1);
      if (!field) {
        state.awaiting = null;
        await setState(chatId, state);
        return;
      }
      const skipped = !field.required && text.trim() === "-";
      if (!skipped) {
        const { cleanInputValue } = await import("@/lib/reseller/customer-inputs");
        const clean = cleanInputValue(field.type, text);
        if (!clean) {
          await say(chatId, `❌ That does not look right for <b>${escapeHtml(field.label)}</b>. Please send it again.`, [[{ text: "⬅️ Cancel", callback_data: `p:${pid}` }]]);
          return;
        }
        values[field.key] = clean;
      }
      if (idx + 1 < fields.length) {
        await askBuyerInput(chatId, state, pid, qty, idx + 1, values);
        return;
      }
      state.awaiting = null;
      delete state.bi_qty;
      delete state.bi_idx;
      delete state.bi_values;
      await setState(chatId, state);
      const view = await startCheckout(chatId, [{ product_id: pid, qty }], undefined, websiteOwner, { [pid]: values });
      if (view) await say(chatId, view.text, view.kb);
      return;
    }
    case "custom_qty": {
      const qty = parseInt(text.replace(/\D/g, ""), 10);
      state.awaiting = null;
      await setState(chatId, state);
      if (!qty || qty < 1) {
        await say(chatId, "❌ Invalid quantity.");
        return;
      }
      const ccfg = await manualInputFor(String(state.product_id));
      if (ccfg.kind !== "none") {
        const { data: mp } = await db.from("products").select("delivery_type").eq("id", state.product_id).maybeSingle();
        if (mp?.delivery_type === "manual") {
          await askManualInput(chatId, state, String(state.product_id), qty);
          return;
        }
      }
      const view = await startCheckout(chatId, [{ product_id: state.product_id, qty }], undefined, websiteOwner);
      if (view) await say(chatId, view.text, view.kb);
      return;
    }
    case "coupon": {
      const code = text.trim().toUpperCase();
      state.awaiting = null;
      await setState(chatId, state);
      const meta = await readCo(chatId);
      if (!meta) {
        await say(chatId, "🧺 Nothing to check out.", [[uiBtn(await getSettings(), "com_shop", "shop:0")]]);
        return;
      }
      const { data: c } = await db
        .from("coupons")
        .select("*")
        .eq("code", code)
        .eq("is_active", true)
        .maybeSingle();
      const expired = c?.expires_at && new Date(c.expires_at).getTime() < Date.now();
      const exhausted = c && Number(c.max_uses) > 0 && Number(c.used_count) >= Number(c.max_uses);
      if (!c || expired || exhausted) {
        await say(chatId, "❌ Invalid, expired or already used coupon code.", [
          [{ text: "⬅️ Back to checkout", callback_data: "co" }],
        ]);
        return;
      }
      meta.coupon = { code: c.code, percent: Number(c.percent), amount_off: Number(c.amount_off) };
      await writeCo(chatId, meta);
      const view = await coView(chatId, websiteOwner);
      await say(chatId, `✅ Coupon <code>${escapeHtml(c.code)}</code> applied!\n\n${view.text}`, view.kb);
      return;
    }

    case "addbal": {
      state.awaiting = null;
      await setState(chatId, state);
      if (!(await isAdmin(chatId))) return;
      const [idPart, amountPart] = text.trim().split(/\s+/);
      const targetId = Number(idPart);
      const amount = Number(amountPart);
      if (!targetId || !amount) {
        await say(chatId, "❌ Format: <code>123456789 10</code>");
        return;
      }
      const target = await getUser(targetId);
      if (!target) {
        await say(chatId, "❌ User not found.");
        return;
      }
      const { data: adjRes } = await db.rpc("bot_user_admin_adjust", {
        _telegram_id: targetId,
        _amount: amount,
        _note: "Admin balance adjustment",
      });
      if (!(adjRes as any)?.ok) {
        await say(chatId, "❌ Could not update that balance.");
        return;
      }
      await say(chatId, `✅ Added ${money(amount)} to ${targetId}.`);
      await sendMessage(targetId, `💰 An admin added ${money(amount)} to your balance.`);
      return;
    }
    case "adm_ann_chat": {
      state.awaiting = null;
      await setState(chatId, state);
      if (!(await isAdmin(chatId))) return;
      const value = text.trim() === "-" ? "" : text.trim();
      await upsertSetting({ key: "announce_chat_id", value }, { onConflict: "key" });
      const v = await admAnnounceView();
      await say(chatId, `✅ Saved.\n\n${v.text}`, v.kb);
      return;
    }
    case "adm_jg_add": {
      state.awaiting = null;
      await setState(chatId, state);
      if (!(await isAdmin(chatId))) return;
      const line = text.trim();
      if (line && line !== "-") {
        const s = await getSettings();
        const current = (s["join_channels"] ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
        current.push(line);
        await upsertSetting({ key: "join_channels", value: current.join("\n") }, { onConflict: "key" });
      }
      const jv = await admJoinGateView();
      await say(chatId, `✅ Saved.\n\n${jv.text}`, jv.kb);
      return;
    }
    case "adm_ann_post": {
      state.awaiting = null;
      await setState(chatId, state);
      if (!(await isAdmin(chatId))) return;
      const s = await getSettings();
      if (!s["announce_chat_id"]) {
        await say(chatId, "⚠️ Set the channel/group ID first.", [[{ text: "⬅️ Back", callback_data: "adm:ann" }]]);
        return;
      }
      const photo = msg?.photo?.length ? msg.photo[msg.photo.length - 1].file_id : null;
      await postToChannel(s, text.trim() ? escapeHtml(text.trim()) : "", undefined, photo);
      await say(chatId, "✅ Announcement posted.", [[{ text: "⬅️ Back", callback_data: "adm:ann" }]]);
      return;
    }
    case "adm_pick_search": {
      const kind = (state.adm_pick_kind ?? "icon") as PickKind;
      const q = text.trim();
      state.awaiting = null;
      state.adm_pick_q = { ...(state.adm_pick_q ?? {}), [kind]: q };
      await setState(chatId, state);
      if (!(await isAdmin(chatId))) return;
      const v = await admPickView(kind, 0, q);
      await say(chatId, v.text, v.kb);
      return;
    }
    case "adm_find": {

      state.awaiting = null;
      await setState(chatId, state);
      if (!(await isAdmin(chatId))) return;
      const q = text.trim().replace(/^@/, "");
      let targetId = Number(q);
      if (!targetId) {
        const { data: found } = await db
          .from("bot_users")
          .select("telegram_id")
          .ilike("username", q)
          .maybeSingle();
        targetId = Number(found?.telegram_id ?? 0);
      }
      if (!targetId) {
        await say(chatId, "❌ User not found. Send a telegram ID or @username.", ADM_BACK);
        return;
      }
      const v = await admUserView(targetId);
      await say(chatId, v.text, v.kb);
      return;
    }
    case "adm_addbal_user": {
      state.awaiting = null;
      const targetId = Number(state.adm_target);
      await setState(chatId, state);
      if (!(await isAdmin(chatId))) return;
      const amount = Number(text.replace(/[^0-9.-]/g, ""));
      const target = await getUser(targetId);
      if (!amount || !target) {
        await say(chatId, "❌ Invalid amount or user.", ADM_BACK);
        return;
      }
      const { data: adjUser } = await db.rpc("bot_user_admin_adjust", {
        _telegram_id: targetId,
        _amount: amount,
        _note: "Admin balance adjustment",
      });
      if (!(adjUser as any)?.ok) {
        await say(chatId, "❌ Could not update that balance.", ADM_BACK);
        return;
      }
      await sendMessage(targetId, `💰 An admin updated your balance by ${money(amount)}.`);
      const v = await admUserView(targetId);
      await say(chatId, `✅ Done.\n\n${v.text}`, v.kb);
      return;
    }
    case "adm_msg_user": {
      state.awaiting = null;
      const targetId = Number(state.adm_target);
      await setState(chatId, state);
      if (!(await isAdmin(chatId))) return;
      await sendMessage(targetId, `📩 <b>Message from admin</b>\n\n${escapeHtml(text)}`);
      await say(chatId, "✅ Message sent.", ADM_BACK);
      return;
    }
    case "adm_deliver": {
      state.awaiting = null;
      const orderId = String(state.adm_order ?? "");
      await setState(chatId, state);
      if (!(await isAdmin(chatId))) return;
      const { data: o } = await db.from("orders").select("*").eq("id", orderId).maybeSingle();
      if (!o) {
        await say(chatId, "❌ Order not found.", ADM_BACK);
        return;
      }
      await db
        .from("orders")
        .update({ status: "completed", delivered_content: text })
        .eq("id", orderId);
      if (o.reseller_id) {
        const { pushResellerOrderEvent } = await import("@/lib/reseller/webhook.server");
        await pushResellerOrderEvent(String(o.reseller_id), { ...o, status: "completed", delivered_content: text });
      }
      if (!o.telegram_id) { await say(chatId, `✅ Order #${o.order_no} delivered.`, ADM_BACK); return; }
      const parts = parseStock(text, "auto");
      const items = parts.length ? parts : [text];
      const { deliverItemsToChat } = await import("@/lib/bot/deliver-items.server");
      await sendMessage(o.telegram_id, `📦 <b>Order #${o.order_no} delivered!</b>`);
      await deliverItemsToChat(o.telegram_id, o.product_name, items, { orderNo: o.order_no, orderId: o.id });
      await say(chatId, `✅ Order #${o.order_no} delivered.`, ADM_BACK);
      return;
    }
    case "adm_prod_block": {
      const field = String(state.adm_block ?? "description");
      const productId = String(state.adm_product ?? "");
      const spec = PROD_FIELDS[field] ?? { label: field, icon: "✏️", kind: "text" as const };
      if (!(await isAdmin(chatId))) return;
      const raw = text.trim();
      let value: any = raw === "-" ? null : text;
      if (spec.kind === "image") {
        const fileId =
          Array.isArray(msg.photo) && msg.photo.length
            ? msg.photo[msg.photo.length - 1]?.file_id
            : msg.document?.mime_type?.startsWith("image/")
              ? msg.document.file_id
              : null;
        if (fileId) value = fileId;
        else if (raw === "-") value = null;
        else if (/^https?:\/\//i.test(raw)) value = raw;
        else {
          await say(chatId, "❌ Send a photo, a valid https image URL, or <code>-</code> to clear.");
          return;
        }
      } else if (spec.kind === "number") {
        if (raw !== "-") {
          const n = Number(raw.replace(/[^0-9.]/g, ""));
          if (!Number.isFinite(n) || (!n && field === "price")) {
            await say(chatId, "❌ Send a valid number, e.g. <code>4.5</code>.");
            return;
          }
          value = n;
        }
      } else if (field === "name" && !raw) {
        await say(chatId, "❌ Name cannot be empty.");
        return;
      }
      state.awaiting = null;
      await setState(chatId, state);
      if (field === "sort_order") {
        if (raw === "-") {
          await normalizeSortOrder();
        } else {
          await setProductPosition(productId, Number(value));
        }
        const v = await admDetailView(productId);
        await say(chatId, `✅ ${spec.icon} ${spec.label} saved.\n\n${v.text}`, v.kb);
        return;
      }
      const { data: beforePrice } = field === "price"
        ? await db.from("products").select("price").eq("id", productId).maybeSingle()
        : { data: null };
      const { error } = await db.from("products").update({ [field]: value }).eq("id", productId);
      if (error) {
        await say(chatId, `❌ Could not save: ${escapeHtml(error.message)}`, ADM_BACK);
        return;
      }
      if (field === "price" && beforePrice && value != null) {
        const { enqueuePriceChange } = await import("@/lib/suppliers/sync.server");
        await enqueuePriceChange(db, productId, Number(beforePrice.price), Number(value), `bot:${chatId}:${msg?.message_id ?? Date.now()}`);
      }
      const v = await admDetailView(productId);
      await say(chatId, `✅ ${spec.icon} ${spec.label} saved.\n\n${v.text}`, v.kb);
      return;
    }

    case "adm_stock": {
      state.awaiting = null;
      const productId = String(state.adm_product ?? "");
      await setState(chatId, state);
      if (!(await isAdmin(chatId))) return;
      let lines: string[] = [];
      try {
        lines = parseStock(text, "auto");
      } catch (e) {
        await say(chatId, `❌ ${e instanceof Error ? e.message : "Could not read that format."}`, ADM_BACK);
        return;
      }
      if (!lines.length) {
        await say(chatId, "❌ No stock lines received.", ADM_BACK);
        return;
      }
      lines = [...new Set(lines.map((l) => l.trim()).filter(Boolean))];
      const { data: ins } = await db
        .from("stock_items")
        .insert(lines.map((content) => ({ product_id: productId, content })))
        .select("id");
      const added = (ins ?? []).length;
      const skipped = lines.length - added;
      if (added > 0) {
        const { enqueueManualRestock } = await import("@/lib/suppliers/sync.server");
        await enqueueManualRestock(db, productId, added, `bot:${chatId}:${msg?.message_id ?? Date.now()}`);
        defer(async () => {
          const { fulfillPreorders } = await import("@/lib/bot/preorder.server");
          await fulfillPreorders(productId).catch((e) => console.error("[preorder]", e));
          const { drainAllNotifications } = await import("@/lib/suppliers/sync.server");
          await drainAllNotifications(db);
        });
      }
      await say(
        chatId,
        `✅ Added <b>${added}</b> stock item(s).` +
          (skipped > 0 ? `\n⚠️ Skipped <b>${skipped}</b> duplicate(s) — already in stock or sold before.` : "") +
          `\n\n<b>Preview 1 of ${lines.length}</b>\n<pre>${escapeHtml(lines[0]!)}</pre>`,
        ADM_BACK,
      );
      return;
    }
    case "adm_website_icon": {
      if (!(await isAdmin(chatId))) return;
      const slot = WEBSITE_PREMIUM_ICONS.find(icon => icon.key === state.adm_website_icon);
      if (!slot) return;
      const input = readIconInput(msg, text, "🌐");
      const parsed = parseIconValue(input.value, "🌐");
      const emojiId = text.trim() === "-" ? "" : parsed.customId ?? "";
      if (input.empty || (text.trim() !== "-" && (!emojiId || !websiteEmojiId.safeParse(emojiId).success))) {
        await say(chatId, "Send a Telegram Premium emoji or its numeric ID. Send <code>-</code> to restore the default icon.", [[{ text: "Website Premium Icons", callback_data: "adm:webicons" }]]);
        return;
      }
      try {
        const { prepareWebsiteIconRows } = await import("@/lib/website-premium-icons.server");
        const rows = await prepareWebsiteIconRows({ [slot.key]: emojiId });
        const { error } = await db.from("bot_settings").upsert(rows, { onConflict: "key" });
        if (error) throw new Error("Could not save website icon.");
        invalidateSettings();
        state.awaiting = null;
        await setState(chatId, state);
        const view = await admWebsiteIconsView();
        await say(chatId, `✅ ${escapeHtml(slot.label)} saved.\n\n${view.text}`, view.kb);
      } catch {
        await say(chatId, "Could not save the website Premium icon. Check the ID and try again; the previous icon is unchanged.", [[{ text: "Website Premium Icons", callback_data: "adm:webicons" }]]);
      }
      return;
    }
    case "adm_ui_icon":
    case "adm_ui_text": {
      const mode = state.awaiting;
      state.awaiting = null;
      const uiKey = String(state.adm_ui_key ?? "") as UiKey;
      await setState(chatId, state);
      if (!(await isAdmin(chatId)) || !(uiKey in UI_ELEMENTS)) return;
      const raw = text.trim();
      try {
        if (mode === "adm_ui_icon") {
          const input = readIconInput(msg, text, UI_ELEMENTS[uiKey as keyof typeof UI_ELEMENTS].icon);
          if (input.empty) {
            await say(chatId, ICON_INPUT_HELP, ADM_BACK);
            return;
          }
          const value = input.value;

          await saveIconSetting(`ui_icon_${uiKey}`, value);
          const preview = iconPreviewHtml(value, UI_ELEMENTS[uiKey as keyof typeof UI_ELEMENTS].icon);
          const v = await admUiItemView(uiKey);
          await say(
            chatId,
            `✅ ${UI_ELEMENTS[uiKey as keyof typeof UI_ELEMENTS].label} icon updated → ${preview}\n\nSaved value: <code>${escapeHtml(value || "(empty)")}</code>\n\n${v.text}`,
            v.kb,
          );
          await premiumEmojiNote(chatId, value);
          return;
        } else {


          const value = raw === "-" ? "" : raw.slice(0, 40);
          await saveIconSetting(`ui_text_${uiKey}`, value);
          const v = await admUiItemView(uiKey);
          await say(chatId, `✅ Text updated.\n\n${v.text}`, v.kb);
          return;
        }
      } catch (e) {
        await say(chatId, saveFailText(e), ADM_BACK);
        return;
      }

    }
    case "adm_icon": {
      state.awaiting = null;
      const productId = String(state.adm_product ?? "");
      await setState(chatId, state);
      if (!(await isAdmin(chatId))) return;
      const input = readIconInput(msg, text, "📦");
      if (input.empty) {
        await say(chatId, ICON_INPUT_HELP, ADM_BACK);
        return;
      }
      const parsedIcon = parseIconValue(input.value, "📦");
      const customEmojiId = parsedIcon.customId;
      const icon = parsedIcon.glyph || "📦";

      const { data: p, error: pErr } = await db
        .from("products")
        .update({ emoji: icon, telegram_custom_emoji_id: customEmojiId || null })
        .eq("id", productId)
        .select("name")
        .maybeSingle();
      if (pErr) {
        await say(chatId, saveFailText(pErr), ADM_BACK);
        return;
      }
      if (p) {
        const { syncProductPremiumIcon } = await import("@/lib/product-premium-sync.server");
        await syncProductPremiumIcon(productId).catch(() => {});
      }
      await say(
        chatId,
        p ? `✅ Icon updated: ${customEmojiId ? `<tg-emoji emoji-id="${customEmojiId}">${escapeHtml(icon)}</tg-emoji>` : escapeHtml(icon)} <b>${escapeHtml(p.name)}</b>` : "❌ Product not found.",
        [[{ text: "🎨 More icons", callback_data: "adm:icons" }], ADM_BACK[0]!],
      );
      await premiumEmojiNote(chatId, input.value);
      return;
    }
    case "adm_menu_icon": {
      state.awaiting = null;
      const menuKey = String(state.adm_menu_icon ?? "") as MenuIconKey;
      await setState(chatId, state);
      if (!(await isAdmin(chatId)) || !(menuKey in MENU_ICONS)) return;
      const menuInput = readIconInput(msg, text, MENU_ICONS[menuKey][0]);
      if (menuInput.empty) {
        await say(chatId, ICON_INPUT_HELP, ADM_BACK);
        return;
      }
      const value = menuInput.value;

      try {
        await saveIconSetting(`menu_icon_${menuKey}`, value);
      } catch (e) {
        await say(chatId, saveFailText(e), ADM_BACK);
        return;
      }
      const mv = (BOTTOM_KEYS as readonly string[]).includes(menuKey)
        ? await admBottomMenuView()
        : await admMenuIconView();

      await say(
        chatId,
        `✅ ${MENU_ICONS[menuKey][1]} icon updated → ${iconPreviewHtml(value, MENU_ICONS[menuKey][0])}\n\n${mv.text}`,
        mv.kb,
      );

      await premiumEmojiNote(chatId, value);
      return;
    }
    case "adm_cat_icon": {
      state.awaiting = null;
      const catId = String(state.adm_cat_icon ?? "");
      await setState(chatId, state);
      if (!(await isAdmin(chatId)) || !catId) return;
      const isAllBtn = catId === "all";
      const catInput = readIconInput(msg, text, isAllBtn ? "🗂" : "📁");
      if (catInput.empty) {
        await say(chatId, ICON_INPUT_HELP, ADM_BACK);
        return;
      }
      const value = catInput.value;
      const parsedCat = parseIconValue(value, isAllBtn ? "🗂" : "📁");
      if (isAllBtn) {
        try {
          await saveIconSetting("cat_icon_all", value);
        } catch (e) {
          await say(chatId, saveFailText(e), ADM_BACK);
          return;
        }
        const av = await admCategoryIconView();
        await say(chatId, `✅ All products icon updated → ${iconPreviewHtml(value, "🗂")}\n\n${av.text}`, av.kb);
        await premiumEmojiNote(chatId, value);
        return;
      }
      try {
        const upd = await db
          .from("categories")
          .update({ emoji: parsedCat.glyph || "📁" })
          .eq("id", catId)
          .select("name")
          .maybeSingle();
        if (upd.error) throw upd.error;
        await saveIconSetting(`cat_icon_${catId}`, parsedCat.customId ? value : "");
      } catch (e) {
        await say(chatId, saveFailText(e), ADM_BACK);
        return;
      }
      const cv = await admCategoryIconView();
      await say(chatId, `✅ Category icon updated → ${iconPreviewHtml(value, "📁")}\n\n${cv.text}`, cv.kb);
      await premiumEmojiNote(chatId, value);
      return;
    }
    case "adm_page_icon": {

      state.awaiting = null;
      const pageKey = String(state.adm_page_icon ?? "") as PageIconKey;
      await setState(chatId, state);
      if (!(await isAdmin(chatId)) || !(pageKey in PAGE_ICONS)) return;
      const pageInput = readIconInput(msg, text, PAGE_ICONS[pageKey][0]);
      if (pageInput.empty) {
        await say(chatId, ICON_INPUT_HELP, ADM_BACK);
        return;
      }
      const value = pageInput.value;

      try {
        await saveIconSetting(`page_icon_${pageKey}`, value);
      } catch (e) {
        await say(chatId, saveFailText(e), ADM_BACK);
        return;
      }
      const pv = await admPageIconView();
      await say(
        chatId,
        `✅ ${PAGE_ICONS[pageKey][1]} icon updated → ${iconPreviewHtml(value, PAGE_ICONS[pageKey][0])}\n\n${pv.text}`,
        pv.kb,
      );

      await premiumEmojiNote(chatId, value);
      return;
    }
    case "adm_page_head": {
      state.awaiting = null;
      const headKey = String(state.adm_page_head ?? "") as SectionHeadKey;
      await setState(chatId, state);
      if (!(await isAdmin(chatId)) || !(headKey in SECTION_HEADS)) return;
      const rawHead = (text ?? "").trim();
      const value = rawHead === "-" ? "" : headerHtmlFromMessage(msg, text);
      if (rawHead !== "-" && !value) {
        await say(
          chatId,
          "❌ I could not read a header there.\n\nSend the title as one message (Premium emoji letters, normal emoji or text). Send <code>-</code> to reset.",
          ADM_BACK,
        );
        return;
      }
      try {
        await saveIconSetting(`page_head_${headKey}`, value);
      } catch (e) {
        await say(chatId, saveFailText(e), ADM_BACK);
        return;
      }
      const hv = await admSectionHeadView();
      await say(
        chatId,
        `✅ ${escapeHtml(SECTION_HEADS[headKey])} header ${value ? `updated →\n${value}` : "reset to default"}\n\n${hv.text}`,
        hv.kb,
      );
      await premiumEmojiNote(chatId, value ? "1|x" : "");
      return;
    }
    case "adm_alert_icon": {
      state.awaiting = null;
      const alertKey = String(state.adm_alert_icon ?? "") as AlertIconKey;
      await setState(chatId, state);
      if (!(await isAdmin(chatId)) || !(alertKey in ALERT_ICONS)) return;
      const alertInput = readIconInput(msg, text, ALERT_ICONS[alertKey][0]);
      if (alertInput.empty) {
        await say(chatId, ICON_INPUT_HELP, ADM_BACK);
        return;
      }
      const value = alertInput.value;

      try {
        await saveIconSetting(`alert_icon_${alertKey}`, value);
      } catch (e) {
        await say(chatId, saveFailText(e), ADM_BACK);
        return;
      }
      const av = await admAlertIconView(Boolean(state.adm_alert_bulk) && BULK_ICON_KEYS.includes(alertKey));
      await say(
        chatId,
        `✅ ${ALERT_ICONS[alertKey][1]} updated → ${iconPreviewHtml(value, ALERT_ICONS[alertKey][0])}\n\n${av.text}`,
        av.kb,
      );

      await premiumEmojiNote(chatId, value);
      return;
    }



    case "np_name": {
      if (!(await isAdmin(chatId))) return;
      const name = text.trim();
      if (!name) {
        await say(chatId, "❌ Send a valid product name.");
        return;
      }
      state.np = { ...(state.np ?? {}), name };
      state.awaiting = "np_price";
      await setState(chatId, state);
      await say(chatId, `🆕 <b>Step 2/6</b>\n\nSend the <b>price</b> in USD, e.g. <code>4.5</code>`, [
        [{ text: "✖️ Cancel", callback_data: "adm:stats" }],
      ]);
      return;
    }
    case "np_price": {
      if (!(await isAdmin(chatId))) return;
      const price = Number(text.replace(/[^0-9.]/g, ""));
      if (!price) {
        await say(chatId, "❌ Send a valid price, e.g. <code>4.5</code>");
        return;
      }
      state.np = { ...(state.np ?? {}), price };
      state.awaiting = "np_icon";
      await setState(chatId, state);
      await say(
        chatId,
        "🆕 <b>Step 3/6</b>\n\nSend the product <b>icon</b> — a normal emoji or a Telegram <b>Premium custom emoji</b>. Send <code>-</code> to use 📦.",
        [[{ text: "✖️ Cancel", callback_data: "adm:stats" }]],
      );
      return;
    }
    case "np_icon": {
      if (!(await isAdmin(chatId))) return;
      const npInput = readIconInput(msg, text, "📦");
      const npIcon = parseIconValue(npInput.value, "📦");
      state.np = {
        ...(state.np ?? {}),
        icon: npIcon.glyph || "📦",
        custom_emoji_id: npIcon.customId || "",
      };

      state.awaiting = "np_desc";
      await setState(chatId, state);
      await say(chatId, "🆕 <b>Step 4/6</b>\n\nSend a short <b>description</b>, or <code>-</code> to skip.", [
        [{ text: "✖️ Cancel", callback_data: "adm:stats" }],
      ]);
      return;
    }
    case "np_desc": {
      if (!(await isAdmin(chatId))) return;
      const raw = text.trim();
      const d = { ...(state.np ?? {}), description: raw === "-" ? "" : raw } as ProdDraft;
      state.np = d;
      state.awaiting = "np_banner";
      await setState(chatId, state);
      await say(
        chatId,
        "🆕 <b>Step 5/7</b>\n\nSend the <b>banner image</b> for this product — upload a photo or paste an image URL. Send <code>-</code> to skip.",
        [[{ text: "✖️ Cancel", callback_data: "adm:stats" }]],
      );
      return;
    }
    case "np_banner": {
      if (!(await isAdmin(chatId))) return;
      const raw = text.trim();
      const fileId =
        Array.isArray(msg.photo) && msg.photo.length
          ? msg.photo[msg.photo.length - 1]?.file_id
          : msg.document?.mime_type?.startsWith("image/")
            ? msg.document.file_id
            : null;
      const banner = fileId ?? (raw && raw !== "-" && /^https?:\/\//i.test(raw) ? raw : "");
      if (!fileId && raw && raw !== "-" && !banner) {
        await say(chatId, "❌ Send a photo, a valid https image URL, or <code>-</code> to skip.");
        return;
      }
      const d = { ...(state.np ?? {}), image_url: banner } as ProdDraft;
      state.np = d;
      state.awaiting = null;
      await setState(chatId, state);
      const v = await admWizardDeliveryView(d);
      await say(chatId, v.text, v.kb);
      return;
    }
    case "adm_newprod": {
      state.awaiting = null;
      await setState(chatId, state);
      if (!(await isAdmin(chatId))) return;
      const parts = text.split("|").map((s) => s.trim());
      const [icon, name, priceRaw, kind] = [parts[0] ?? "", parts[1] ?? "", parts[2] ?? "", parts[3] ?? "auto"];
      const customEmojiId = customEmojiIdFromMessage(msg);
      const price = Number(String(priceRaw).replace(/[^0-9.]/g, ""));
      if (!name || !price) {
        await say(chatId, "❌ Format: <code>icon | name | price | auto/manual</code>", ADM_BACK);
        return;
      }
      const { data: created, error } = await db.from("products").insert({
        name,
        emoji: icon || "📦",
        telegram_custom_emoji_id: customEmojiId || null,
        price,
        delivery_type: kind === "manual" ? "manual" : "auto",
        is_active: true,
      }).select("id").maybeSingle();
      if (!error && created) {
        const { syncProductPremiumIcon } = await import("@/lib/product-premium-sync.server");
        await syncProductPremiumIcon(created.id).catch(() => {});
      }
      await say(
        chatId,
        error ? `❌ ${escapeHtml(error.message)}` : `✅ Product created: ${icon || "📦"} <b>${escapeHtml(name)}</b> — ${money(price)}`,
        [[{ text: "📦 Add stock", callback_data: "adm:stock" }], ADM_BACK[0]!],
      );
      return;
    }
    case "adm_code": {

      state.awaiting = null;
      await setState(chatId, state);
      if (!(await isAdmin(chatId))) return;
      const amount = Number(text.replace(/[^0-9.]/g, ""));
      if (!amount) {
        await say(chatId, "❌ Send a valid amount, e.g. <code>10</code>", ADM_BACK);
        return;
      }
      const code = "GC" + (() => { const A = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; const b = crypto.getRandomValues(new Uint8Array(16)); return Array.from(b, (x) => A[x % 32]).join(""); })();
      await db.from("redeem_codes").insert({ code, amount });
      await say(chatId, `🎁 New code created:\n\n<code>${code}</code>\nValue: ${money(amount)}`, ADM_BACK);
      return;
    }
    default:
      await say(chatId, "Use /start to open the menu.", [[uiBtn(await getSettings(), "com_home", "home")]]);
  }
}

async function adminStatsText() {
  const [users, orders, pay] = await Promise.all([
    db.from("bot_users").select("telegram_id", { count: "exact", head: true }),
    db.from("orders").select("id", { count: "exact", head: true }).eq("status", "pending"),
    db.from("payment_requests").select("id", { count: "exact", head: true }).eq("status", "pending"),
  ]);
  const { data: totals } = await db.from("orders").select("total").eq("status", "completed");
  const revenue = (totals ?? []).reduce((a: number, r: any) => a + Number(r.total), 0);
  return (
    `<b>A D M I N</b>\n\n` +
    `👥 Users: ${users.count ?? 0}\n` +
    `💵 Revenue: ${money(revenue)}\n` +
    `⏳ Pending orders: ${orders.count ?? 0}\n` +
    `💳 Pending payments: ${pay.count ?? 0}`
  );
}

async function admWebsiteIconsView() {
  const settings = await getSettings();
  const text = "<b>🌐 Website Premium Icons</b>\n\n" + WEBSITE_PREMIUM_ICONS.map(icon => {
    const saved = websiteIconMedia(settings[icon.key] ?? "");
    return `${escapeHtml(icon.label)}: ${saved ? `<code>${saved.emojiId}</code>` : "Default"}`;
  }).join("\n");
  const kb: Button[][] = WEBSITE_PREMIUM_ICONS.map(icon => [{ text: icon.label, callback_data: `adm:wii:${icon.key}` }]);
  kb.push([{ text: "⬅️ Bot Admin", callback_data: "adm:stats" }]);
  return { text, kb };
}

export function adminKeyboard(): Button[][] {
  return [
    [
      { text: "🔄 Refresh", callback_data: "adm:stats" },
      { text: "⏳ Pending orders", callback_data: "adm:orders" },
    ],
    [
      { text: "💳 Payments", callback_data: "adm:pays" },
      { text: "👤 Find user", callback_data: "adm:user" },
    ],
    [
      { text: "📦 Add stock", callback_data: "adm:stock" },
      { text: "🎁 New code", callback_data: "adm:code" },
    ],
    [
      { text: "📢 Broadcast", callback_data: "adm:broadcast" },
      { text: "📣 Announcements", callback_data: "adm:ann" },
      { text: "➕ Add balance", callback_data: "adm:addbal" },
    ],
    [
      { text: "🎨 Active product icons", callback_data: "adm:icons" },
      { text: "🗂 Inactive product icons", callback_data: "adm:iconsoff" },
    ],
    [
      { text: "🚨 Alert emoji", callback_data: "adm:alerticons" },
      { text: "🎁 Bulk discount emoji", callback_data: "adm:bulkicons" },
      { text: "🧩 Menu icons", callback_data: "adm:menuicons" },

    ],
    [{ text: "⌨️ Bottom menu buttons", callback_data: "adm:bottommenu" }],
    [{ text: "👋 Start & welcome emojis", callback_data: "adm:starticons" }],
    [{ text: "🌐 Website Premium Icons", callback_data: "adm:webicons" }],
    [{ text: "🎁 Special price emojis", callback_data: "adm:specialicons" }],

    [
      { text: "💳 Payment icons", callback_data: "adm:paymenticons" },
      { text: "🖼 Page icons", callback_data: "adm:pageicons" },
    ],
    [{ text: "🔠 Section headers", callback_data: "adm:heads" }],
    [
      { text: "🔌 API icons", callback_data: "adm:apiicons" },
      { text: "🗂 Category icons", callback_data: "adm:caticons" },
    ],
    [{ text: "📡 Live Update Emojis", callback_data: "adm:liveemo" }],
    [{ text: "🔐 Join Gate Emojis", callback_data: "adm:joinemo" }],
    [{ text: "📝 Active Products", callback_data: "adm:pe:l:0" }],
    [{ text: "🎨 Button colors", callback_data: "adm:bcolors" }],


    [{ text: "🎫 Support tickets", callback_data: "adm:tk" }],
    [{ text: "🔐 Force join gate", callback_data: "adm:jg" }],

    [{ text: "🆕 Add product", callback_data: "adm:npw" }],
    [{ text: "📝 Product details", callback_data: "adm:pdetails" }],
    [{ text: "🔢 Product order / serial", callback_data: "adm:porder" }],
    [{ text: "🎛 UI icons & tags", callback_data: "adm:ui" }],
    [{ text: "⚡ Quick add (one line)", callback_data: "adm:newprod" }],
    [{ text: "🏠 Home", callback_data: "home" }],


  ];
}

const ADM_BACK: Button[][] = [[{ text: "⬅️ Admin panel", callback_data: "adm:stats" }]];

/* --------------------------------------------------- forced join gate ---- */

export type { JoinChannel } from "@/lib/bot/join-gate";

/** Shared optional/required parsing is also used by the website admin. */
function joinChannels(s: Record<string, string>): JoinChannel[] {
  return parseJoinChannels(s["join_channels"]);
}

function joinGateOn(s: Record<string, string>) {
  return (s["join_gate"] ?? "off").toLowerCase() === "on" && requiredJoinChannels(s).length > 0;
}

const JOINED_STATUSES = new Set(["member", "administrator", "creator", "restricted"]);

/** Channels the user still has to join. Unverifiable chats never block anyone. */
async function missingJoins(chatId: number, s: Record<string, string>): Promise<JoinChannel[]> {
  const list = requiredJoinChannels(s);
  const results = await Promise.all(
    list.map(async (c) => {
      try {
        const r = await tg("getChatMember", { chat_id: c.chat, user_id: chatId });
        if (!r?.ok) return null; // bot not admin / bad id → don't lock the user out
        return JOINED_STATUSES.has(String(r.result?.status ?? "")) ? null : c;
      } catch {
        return null;
      }
    }),
  );
  return results.filter(Boolean) as JoinChannel[];
}

/** Full checklist: joined chats get a ✅, the rest must be joined one by one. */
function joinGateView(s: Record<string, string>, missing: JoinChannel[]) {
  const all = joinChannels(s);
  const pending = new Set(missing.map((c) => c.chat));
  const kb: Button[][] = [];
  const lines: string[] = [];
  all.forEach((c, i) => {
    const done = c.required && !pending.has(c.chat);
    lines.push(`${done ? je(s, "joined") : je(s, "item")} <b>${i + 1}.</b> ${escapeHtml(c.label)}${c.required ? done ? " — joined" : " — required" : " — optional"}`);
    if (done) return;
    kb.push([
      c.url
        ? jeBtn(s, "join", `${i + 1}. Join ${c.label}`, { url: c.url })
        : jeBtn(s, "join", `${i + 1}. ${c.label}`, { callback_data: "jg:v" }),
    ]);
  });
  kb.push([jeBtn(s, "verify", "Verify & continue", { callback_data: "jg:v" })]);
  const title = (s["join_gate_title"] || `${je(s, "lock")} <b>Membership required</b>`).trim();
  const body =
    (s["join_gate_text"] || "").trim() ||
    "Join the required community below to unlock the bot. Optional channels are welcome but not required.\nThen tap <b>Verify &amp; continue</b> — membership is checked live.";
  return { text: `${title}\n──────────────\n${body}\n\n${lines.join("\n")}`, kb };
}

/** Shown once membership checks out. Admin-configurable. */
function joinSuccessText(s: Record<string, string>) {
  return (
    (s["join_gate_success"] || "").trim() ||
    `${je(s, "party")} <b>Verification successful!</b>\n──────────────\n` +
      `${je(s, "confirmed")} Your community membership is confirmed.\n` +
      `${je(s, "unlock")} Full access unlocked`+" — browse products, top up your wallet and place orders.\n\n" +
      "<i>Thanks for joining us. Happy shopping!</i>"
  );
}


async function admJoinGateView() {
  const s = await getSettings();
  const list = joinChannels(s);
  const on = (s["join_gate"] ?? "off").toLowerCase() === "on";
  const kb: Button[][] = [
    [{ text: `${on ? "✅ Join gate ON" : "🚫 Join gate OFF"}`, callback_data: "adm:jgt" }],
    [{ text: "➕ Add channel", callback_data: "adm:jgadd" }],
  ];
  list.forEach((c, i) => {
    kb.push([{ text: `🗑 Remove ${c.label}`, callback_data: `adm:jgdel:${i}` }]);
  });
  kb.push([{ text: "🧪 Test my membership", callback_data: "adm:jgtest" }]);
  kb.push([{ text: "🎨 Join Gate Emojis", callback_data: "adm:joinemo" }]);
  kb.push(ADM_BACK[0]!);
  return {
    text:
      "🔐 <b>Force join gate</b>\n──────────────\n" +
      `Status: <b>${on ? "ON" : "OFF"}</b>\n` +
      (list.length
        ? list.map((c) => `• <code>${escapeHtml(c.chat)}</code> — ${escapeHtml(c.label)} (${c.required ? "required" : "optional"})`).join("\n")
        : "⚠️ No channel added yet.") +
      "\n\nNew users must join required chats on <code>/start</code>, then tap Verify. Optional channels do not block access. " +
      "The bot must be an <b>admin</b> in every chat, otherwise membership cannot be checked.",
    kb,
  };
}

async function admOrdersView() {
  const { data } = await db
    .from("orders")
    .select("id,order_no,telegram_id,product_name,quantity,total,delivery_type")
    .eq("status", "pending")
    .order("created_at", { ascending: false })
    .limit(10);
  if (!data?.length) return { text: "✅ No pending orders.", kb: ADM_BACK };
  const kb: Button[][] = data.map((o: any) => [
    { text: `#${o.order_no} · ${o.product_name} x${o.quantity}`, callback_data: `adm:o:${o.id}` },
  ]);
  kb.push(ADM_BACK[0]!);
  return { text: `⏳ <b>Pending orders</b> (${data.length})\nTap one to deliver or cancel.`, kb };
}

async function admOrderView(id: string) {
  const { data: o } = await db.from("orders").select("*").eq("id", id).maybeSingle();
  if (!o) return { text: "Order not found.", kb: ADM_BACK };
  const { data: retryProduct } = await db.from("products").select("supplier_id").eq("id", o.product_id).maybeSingle();
  const text =
    `🧾 <b>Order #${o.order_no}</b>\n\n` +
    `Product: ${escapeHtml(o.product_name)} x${o.quantity}\n` +
    `Total: ${money(o.total)}\n` +
    `Buyer: <code>${o.telegram_id}</code>\n` +
    `Status: ${o.status} · ${o.delivery_type}`;
  return {
    text,
    kb: [
      [{ text: retryProduct?.supplier_id ? "🔁 Retry API delivery" : "🔁 Retry", callback_data: `adm:ar:${o.id}` }],
      [{ text: "🚚 Deliver now", callback_data: `adm:od:${o.id}` }],
      [{ text: "❌ Cancel & refund", callback_data: `adm:oc:${o.id}` }],
      [{ text: "⬅️ Back", callback_data: "adm:orders" }],
    ] as Button[][],
  };
}

async function admPaymentsView() {
  const { data } = await db
    .from("payment_requests")
    .select("id,telegram_id,method,amount")
    .eq("status", "pending")
    .order("created_at", { ascending: false })
    .limit(10);
  if (!data?.length) return { text: "✅ No pending payment requests.", kb: ADM_BACK };
  const kb: Button[][] = data.map((p: any) => [
    { text: `${money(p.amount)} · ${p.method} · ${p.telegram_id}`, callback_data: `adm:pay:${p.id}` },
  ]);
  kb.push(ADM_BACK[0]!);
  return { text: `💳 <b>Pending payments</b> (${data.length})`, kb };
}

async function admPaymentView(id: string) {
  const { data: p } = await db.from("payment_requests").select("*").eq("id", id).maybeSingle();
  if (!p) return { text: "Payment not found.", kb: ADM_BACK };
  return {
    text:
      `💳 <b>Deposit request</b>\n\n` +
      `User: <code>${p.telegram_id}</code>\n` +
      `Method: ${escapeHtml(p.method)}\n` +
      `Amount: ${money(p.amount)}\n` +
      `TXID: <code>${escapeHtml(p.txid ?? "-")}</code>\n` +
      `Status: ${p.status}`,
    kb: [
      [
        { text: "✅ Approve", callback_data: `adm:pa:${p.id}` },
        { text: "❌ Reject", callback_data: `adm:pr:${p.id}` },
      ],
      [{ text: "⬅️ Back", callback_data: "adm:pays" }],
    ] as Button[][],
  };
}

async function admDecidePayment(id: string, approve: boolean) {
  const { data: p } = await db.from("payment_requests").select("*").eq("id", id).maybeSingle();
  if (!p || p.status !== "pending") return "Already handled.";
  await db
    .from("payment_requests")
    .update({ status: approve ? "approved" : "rejected" })
    .eq("id", id);
  if (!approve) {
    await sendMessage(p.telegram_id, "❌ Your deposit request was rejected. Contact support if this is wrong.");
    return "Rejected.";
  }
  const { data: credited } = await db.rpc("bot_user_credit", {
    _telegram_id: p.telegram_id,
    _amount: Number(p.amount),
    _type: "deposit",
    _method: p.method,
    _reference: p.txid || `deposit-${p.id}`,
    _note: null,
  });
  const cr = (credited ?? {}) as { ok?: boolean; duplicate?: boolean };
  if (!cr.ok) return cr.duplicate ? "Already credited." : "Could not credit the balance.";
  await sendMessage(p.telegram_id, `✅ Deposit approved! ${money(p.amount)} added to your balance.`);
  return "Approved and balance credited.";
}

async function admUserView(targetId: number) {
  const u = await getUser(targetId);
  if (!u) return { text: "❌ User not found.", kb: ADM_BACK };
  const { count } = await db
    .from("orders")
    .select("id", { count: "exact", head: true })
    .eq("telegram_id", targetId);
  return {
    text:
      `👤 <b>${escapeHtml(u.username ? "@" + u.username : (u.first_name ?? "User"))}</b>\n\n` +
      `ID: <code>${u.telegram_id}</code>\n` +
      `Balance: ${money(u.balance)}\n` +
      `Spent: ${money(u.total_spent)}\n` +
      `Orders: ${count ?? 0}\n` +
      `Membership: ${u.membership}\n` +
      `Banned: ${u.is_banned ? "yes 🚫" : "no"}`,
    kb: [
      [{ text: "➕ Add balance", callback_data: `adm:ub:${targetId}` }],
      [{ text: "✉️ Message user", callback_data: `adm:um:${targetId}` }],
      [{ text: u.is_banned ? "✅ Unban" : "🚫 Ban", callback_data: `adm:ux:${targetId}` }],
      [{ text: "⬅️ Admin panel", callback_data: "adm:stats" }],
    ] as Button[][],
  };
}

/* ---------------------------------------------------------------------
 * Product pickers (icon / details / stock)
 * Supplier-imported catalogues can be hundreds of rows, so every picker is
 * paginated and searchable instead of showing only the first 20-30 rows.
 * ------------------------------------------------------------------- */
type PickKind = "icon" | "iconoff" | "detail" | "stock";
const PICK_PAGE_SIZE = 30;
function pickQuery(state: any, kind: PickKind): string {
  return String(state?.adm_pick_q?.[kind] ?? "");
}

const PICK_CFG: Record<
  PickKind,
  { pick: string; page: string; title: string; hint: string; activeOnly?: boolean; inactiveOnly?: boolean }
> = {
  icon: {
    pick: "adm:ip:",
    page: "adm:pgi:",
    title: "🎨 <b>Active product icons</b>",
    hint:
      "Only products that are <b>ON</b> (live on the site &amp; bot).\n" +
      "Pick a product, then send the icon — normal emoji or <b>Telegram Premium custom emoji</b>.",
    activeOnly: true,
  },
  iconoff: {
    pick: "adm:ip:",
    page: "adm:pgio:",
    title: "🗂 <b>Inactive product icons</b>",
    hint:
      "Only products that are <b>OFF</b> (hidden from the site &amp; bot).\n" +
      "Change these whenever you have time — normal emoji or <b>Premium custom emoji</b> both work.",
    inactiveOnly: true,
  },
  detail: {
    pick: "adm:pd:",
    page: "adm:pgd:",
    title: "📝 <b>Product details</b>",
    hint: "Showing 30 products per page. Pick a product to edit its price, description, note, guide, icon or serial.",
  },
  stock: {
    pick: "adm:sp:",
    page: "adm:pgs:",
    title: "📦 <b>Add stock</b>",
    hint: "Showing 30 products per page. Pick the product to add stock to.",
    activeOnly: true,
  },
};

async function admPickView(kind: PickKind, page = 0, q = "") {
  const cfg = PICK_CFG[kind];
  const from = Math.max(0, page) * PICK_PAGE_SIZE;
  let query = db
    .from("products")
    .select("id,name,emoji,telegram_custom_emoji_id,supplier_id", { count: "exact" })
    .is("owner_reseller_id", null);
  if (cfg.activeOnly) query = query.eq("is_active", true);
  if (cfg.inactiveOnly) query = query.eq("is_active", false);

  if (q) query = query.ilike("name", `%${q}%`);
  const { data, count } = await query.order("sort_order").order("name").range(from, from + PICK_PAGE_SIZE - 1);
  const total = Number(count ?? 0);
  const rows = data ?? [];
  const kb: Button[][] = rows.map((p: any) => [productIconButton(p, p.name, `${cfg.pick}${p.id}`)]);

  const nav: Button[] = [];
  if (page > 0) nav.push({ text: "« Prev", callback_data: `${cfg.page}${page - 1}` });
  if (from + PICK_PAGE_SIZE < total) nav.push({ text: "Next »", callback_data: `${cfg.page}${page + 1}` });
  if (nav.length) kb.push(nav);
  kb.push(
    q
      ? [
          { text: "🔎 Search again", callback_data: `adm:fnd:${kind}` },
          { text: "✖️ Clear search", callback_data: `adm:clr:${kind}` },
        ]
      : [{ text: "🔎 Search product", callback_data: `adm:fnd:${kind}` }],
  );
  kb.push(ADM_BACK[0]!);

  const shown = rows.length ? `${from + 1}–${from + rows.length}` : "0";
  return {
    text:
      `${cfg.title}\n\n${cfg.hint}\n\n` +
      (q ? `🔎 Search: <code>${escapeHtml(q)}</code>\n` : "") +
      (total ? `Showing <b>${shown}</b> of <b>${total}</b> products.` : "No products found."),
    kb,
  };
}


/** Every product field an admin can edit from Telegram. */
const PROD_FIELDS: Record<string, { label: string; icon: string; kind: "text" | "number" | "image" }> = {
  name: { label: "Name", icon: "🏷", kind: "text" },
  price: { label: "Price (USD)", icon: "💵", kind: "number" },
  old_price: { label: "Old price", icon: "🏷", kind: "number" },
  badge: { label: "Badge", icon: "🔖", kind: "text" },
  delivery_time: { label: "Delivery time", icon: "⏱", kind: "text" },
  image_url: { label: "Banner image", icon: "🖼", kind: "image" },
  description: { label: "Description", icon: "📖", kind: "text" },
  important_note: { label: "Important note", icon: "❗️", kind: "text" },
  quick_guide: { label: "Quick guide", icon: "💡", kind: "text" },
  sort_order: { label: "Serial / position", icon: "🔢", kind: "number" },
};

/* --------------------------------------------- product serial (sort order) */

const ORDER_PAGE_SIZE = 30;

/** Make sort_order a clean 1..N sequence so up/down/top always behave. */
async function normalizeSortOrder(): Promise<Array<{ id: string; name: string; sort_order: number }>> {
  const { data } = await db.from("products").select("id,name,sort_order").order("sort_order").order("name");
  const rows = (data ?? []) as any[];
  for (let i = 0; i < rows.length; i++) {
    if (Number(rows[i].sort_order ?? 0) !== i + 1) {
      await db.from("products").update({ sort_order: i + 1 }).eq("id", rows[i].id);
    }
  }
  return rows.map((r, i) => ({ id: String(r.id), name: String(r.name), sort_order: i + 1 }));
}

async function admProductOrderView(page = 0) {
  const rows = await normalizeSortOrder();
  const total = rows.length;
  const pages = Math.max(1, Math.ceil(total / ORDER_PAGE_SIZE));
  const current = Math.min(Math.max(0, page), pages - 1);
  const from = current * ORDER_PAGE_SIZE;
  const slice = rows.slice(from, from + ORDER_PAGE_SIZE);

  const kb: Button[][] = [];
  for (const p of slice) {
    kb.push([{ text: `${p.sort_order}. ${p.name}`.slice(0, 58), callback_data: `adm:sopos:${p.id}` }]);
    kb.push([
      { text: "⬆️", callback_data: `adm:soup:${p.id}:${current}` },
      { text: "⬇️", callback_data: `adm:sodn:${p.id}:${current}` },
      { text: "⏫ Top", callback_data: `adm:sotop:${p.id}:${current}` },
    ]);
  }
  const nav: Button[] = [];
  if (current > 0) nav.push({ text: "« Prev", callback_data: `adm:sopg:${current - 1}` });
  nav.push({ text: `${current + 1}/${pages}`, callback_data: `adm:sopg:${current}` });
  if (current < pages - 1) nav.push({ text: "Next »", callback_data: `adm:sopg:${current + 1}` });
  kb.push(nav);
  kb.push(ADM_BACK[0]!);

  return {
    text:
      "🔢 <b>Product order</b>\n\n" +
      "Products appear in the shop in this order (top one first).\n" +
      "Tap a name to set its position number directly, or move it with ⬆️ ⬇️ ⏫.\n\n" +
      (total ? `Total <b>${total}</b> products.` : "No products yet."),
    kb,
  };
}

async function moveProductOrder(productId: string, dir: "up" | "down" | "top") {
  const rows = await normalizeSortOrder();
  const idx = rows.findIndex((r) => r.id === productId);
  if (idx < 0) return;
  if (dir === "top") {
    await db.from("products").update({ sort_order: 0 }).eq("id", productId);
  } else {
    const swapWith = dir === "up" ? rows[idx - 1] : rows[idx + 1];
    const currentProduct = rows[idx];
    if (!swapWith || !currentProduct) return;
    await db.from("products").update({ sort_order: swapWith.sort_order }).eq("id", productId);
    await db.from("products").update({ sort_order: currentProduct.sort_order }).eq("id", swapWith.id);
  }
  await normalizeSortOrder();
}

async function setProductPosition(productId: string, requested: number) {
  const rows = await normalizeSortOrder();
  const current = rows.findIndex((r) => r.id === productId);
  if (current < 0) return;
  const target = Math.min(Math.max(1, Math.trunc(requested)), rows.length);
  if (target === current + 1) return;
  const [item] = rows.splice(current, 1);
  if (!item) return;
  rows.splice(target - 1, 0, item);
  for (const [i, product] of rows.entries()) {
    await db.from("products").update({ sort_order: i + 1 }).eq("id", product.id);
  }
}

async function admDetailView(productId: string) {
  const { data: p } = await db.from("products").select("*").eq("id", productId).maybeSingle();
  if (!p) return { text: "Product not found.", kb: ADM_BACK };
  const val = (v: any) => {
    const s = plainRich(v);
    if (!s) return "— empty";
    return s.length > 40 ? `${escapeHtml(s.slice(0, 40))}…` : escapeHtml(s);
  };

  const kb: Button[][] = Object.entries(PROD_FIELDS).map(([key, f]) => [
    { text: `${f.icon} ${f.label}`, callback_data: `adm:pdf:${key}:${productId}` },
  ]);
  kb.push([{ text: "🎨 Set icon (Premium emoji)", callback_data: `adm:ip:${productId}` }]);
  kb.push([{ text: "📦 Stock manager", callback_data: `adm:pdsc:${productId}` }]);
  kb.push([

    {
      text: p.delivery_type === "manual" ? "🔁 Delivery: manual" : "🔁 Delivery: automatic",
      callback_data: `adm:pdt:${productId}`,
    },
  ]);
  kb.push([
    { text: p.is_active === false ? "🚫 Hidden — tap to show" : "✅ Visible — tap to hide", callback_data: `adm:pda:${productId}` },
  ]);
  kb.push([{ text: "⬅️ Products", callback_data: "adm:pdetails" }]);
  kb.push(ADM_BACK[0]!);
  return {
    text:
      `📝 <b>${escapeHtml(p.name)}</b>\n\n` +
      `💵 Price: <b>${money(p.price)}</b>${p.old_price ? ` (was ${money(p.old_price)})` : ""}\n` +
      `🔖 Badge: ${val(p.badge)}\n` +
      `⏱ Delivery time: ${val(p.delivery_time)}\n` +
      `🖼 Banner: ${String(p.image_url ?? "").trim() ? "✅ set" : "— empty"}\n` +
      `📖 Description: ${val(p.description)}\n` +
      `❗️ Important: ${val(p.important_note)}\n` +
      `💡 Quick guide: ${val(p.quick_guide)}\n` +
      `🔢 Serial: <b>${Number(p.sort_order ?? 0) || "auto"}</b>\n\n` +
      `<i>Tap a field to edit. Send <code>-</code> while editing to clear it.</i>`,
    kb,
  };
}

/* ------------------------------------------------- per-product stock manager */

async function admStockView(productId: string) {
  const { data: p } = await db.from("products").select("*").eq("id", productId).maybeSingle();
  if (!p) return { text: "Product not found.", kb: ADM_BACK };
  const { count: free } = await db
    .from("stock_items")
    .select("id", { count: "exact", head: true })
    .eq("product_id", productId)
    .eq("is_sold", false);
  const { count: sold } = await db
    .from("stock_items")
    .select("id", { count: "exact", head: true })
    .eq("product_id", productId)
    .eq("is_sold", true);
  const supplier = !!p.supplier_id;
  const available = supplier ? Number(p.supplier_stock ?? 0) : (free ?? 0);
  const kb: Button[][] = [
    [{ text: "➕ Add stock (bulk)", callback_data: `adm:sp:${productId}` }],
    [{ text: "👀 Peek last 5 items", callback_data: `adm:pdsl:${productId}` }],
    [{ text: "🗑 Remove 1 unsold item", callback_data: `adm:pdsm:${productId}` }],
    [{ text: "🧹 Clear all unsold stock", callback_data: `adm:pdsx:${productId}` }],
    [{ text: "📣 Post restock to channel", callback_data: `adm:pdrs:${productId}` }],
    [
      {
        text: p.is_active === false ? "🚫 Hidden — tap to show" : "✅ Visible — tap to hide",
        callback_data: `adm:pda:${productId}`,
      },
    ],
    [{ text: "⬅️ Product details", callback_data: `adm:pd:${productId}` }],
    ADM_BACK[0]!,
  ];
  return {
    text:
      `📦 <b>Stock · ${escapeHtml(p.name)}</b>\n──────────────\n` +
      (supplier ? `🔌 Supplier product — stock comes from the supplier API.\n` : "") +
      `✅ Available: <b>${available}</b>\n` +
      `💤 Sold: <b>${sold ?? 0}</b>\n` +
      `💵 Price: <b>${money(p.price)}</b>\n` +
      `🚚 Delivery: <b>${p.delivery_type === "manual" ? "manual" : "automatic"}</b>\n\n` +
      (available === 0
        ? "⚠️ <b>Out of stock</b> — buyers see the “notify me” button.\n\n"
        : "") +
      "<i>Adding stock automatically alerts waiting users and posts BACK IN STOCK to your channel.</i>",
    kb,
  };
}

/* -------------------------------------------------------- announcement hub */

function annOn(s: Record<string, string>, key: string) {
  return (s[key] ?? "on").toLowerCase() !== "off";
}

async function admAnnounceView() {
  const s = await getSettings();
  const chat = (s["announce_chat_id"] ?? "").trim();
  const sales = annOn(s, "announce_sales");
  const restock = annOn(s, "announce_restock");
  const dm = annOn(s, "announce_dm");
  const kb: Button[][] = [
    [{ text: chat ? `🆔 Channel: ${chat}` : "🆔 Set channel / group ID", callback_data: "adm:anid" }],
    ...(notifyMatrixActive(s) ? [] : [
      [{ text: `${sales ? "✅" : "🚫"} Live sale posts`, callback_data: "adm:antg:sales" }],
      [{ text: `${restock ? "✅" : "🚫"} Restock posts`, callback_data: "adm:antg:restock" }],
      [{ text: `${dm ? "✅" : "🚫"} Also DM all bot users`, callback_data: "adm:antg:dm" }],
    ] as Button[][]),
    [{ text: "✍️ Send announcement now", callback_data: "adm:anmsg" }],
    [{ text: "🧪 Send test post", callback_data: "adm:antest" }],
    ADM_BACK[0]!,
  ];
  return {
    text:
      "📣 <b>Announcements</b>\n──────────────\n" +
      (chat ? `Channel: <code>${escapeHtml(chat)}</code>\n` : "⚠️ No channel/group ID set yet.\n") +
      `Live sales: <b>${sales ? "ON" : "OFF"}</b>\n` +
      `Restock alerts: <b>${restock ? "ON" : "OFF"}</b>\n` +
      `Bot DM copies: <b>${dm ? "ON" : "OFF"}</b>\n\n` +
      "How to get the ID: add <code>@userinfobot</code> to your channel/group, copy the ID " +
      "(looks like <code>-1001234567890</code>), then make this bot an <b>admin</b> there.",
    kb,
  };
}







const START_UI_ICONS = [
  ["home_greet", "Greeting"],
  ["home_description", "Description"],
  ["home_choose", "Continue prompt"],
  ["home_menu_title", "Menu heading"],
  ["home_menu_subtitle", "Menu subtitle"],
  ["home_community", "Join Community"],
  ["home_group", "Community Group"],
  ["home_channel", "Official Channel"],
  ["home_updates", "Store Updates Channel"],
] as const;

/** One Bot Admin entry point; reuses authorized, verified emoji editors. */
async function admStartIconView() {
  const s = await getSettings();
  const kb: Button[][] = [
    [{ text: "🏠 Welcome title icon", callback_data: "adm:pi:home" }],
    [{ text: "🔠 Welcome title / Premium letters", callback_data: "adm:hd:home" }],
    ...START_UI_ICONS.map(([key, label]) => [uiBtn(s, key, `adm:uii:${key}`, `· ${label}`)]),
    [{ text: "✏️ Welcome description text", callback_data: "adm:uit:home_description" }],
    [{ text: "🧩 Menu & explanation emojis", callback_data: "adm:menuicons" }],
    [{ text: "⌨️ Bottom menu emojis", callback_data: "adm:bottommenu" }],
    ...ADM_BACK,
  ];
  return {
    text: "👋 <b>Start &amp; welcome emojis</b>\n\n" +
      "Choose an element below, then send the Premium emoji itself, a custom emoji ID, or a normal emoji. Send <code>-</code> to reset.\n\n" +
      "Menu icons are shared by the menu buttons and their explanations in the welcome message. " +
      "Greeting, description, continue prompt and all three community links have separate emoji settings.",
    kb,
  };
}

async function admMenuIconView() {
  const settings = await getSettings();
  const kb = (Object.keys(MENU_ICONS) as MenuIconKey[]).map((key) => [
    iconButton(settings, key, `adm:mi:${key}`, MENU_ICONS[key][1]),
  ]);
  kb.push(ADM_BACK[0]!);
  const list = iconPreviewLines(
    settings,
    "menu_icon_",
    (Object.keys(MENU_ICONS) as MenuIconKey[]).map((k) => [k, MENU_ICONS[k][1], MENU_ICONS[k][0]]),
  );
  return {
    text:
      "🧩 <b>Menu icons</b>\n\nPick a button, then send a normal or Telegram Premium custom emoji. Send <code>-</code> to reset.\n\n" +
      `<b>Current icons</b>\n${list}`,
    kb,
  };
}

const BOTTOM_KEYS = ["bottom_products", "bottom_deposit", "bottom_orders"] as const;

/** The three persistent buttons below the composer (Products · Deposit · My Orders). */
async function admBottomMenuView() {
  const settings = await getSettings();
  const kb: Button[][] = BOTTOM_KEYS.map((key) => [iconButton(settings, key, `adm:mi:${key}`, MENU_ICONS[key][1])]);
  kb.push(ADM_BACK[0]!);
  const list = iconPreviewLines(
    settings,
    "menu_icon_",
    BOTTOM_KEYS.map((k) => [k, MENU_ICONS[k][1], MENU_ICONS[k][0]]),
  );
  return {
    text:
      "⌨️ <b>Bottom menu buttons</b>\n\nThese are the three buttons under the chat box.\n" +
      "Pick one, then send a normal emoji or a <b>Telegram Premium custom emoji</b> (just send the emoji itself). " +
      "Send <code>-</code> to reset.\n\n" +
      `<b>Current icons</b>\n${list}`,
    kb,
  };
}



async function admPageIconView() {
  const settings = await getSettings();
  const kb: Button[][] = (Object.keys(PAGE_ICONS) as PageIconKey[]).map((key) => {
    const parsed = parseIconValue(settings[`page_icon_${key}`] ?? "", PAGE_ICONS[key][0]);
    return [
      {
        text: `${parsed.customId ? "✨" : parsed.glyph} ${PAGE_ICONS[key][1]}`.trim(),
        callback_data: `adm:pi:${key}`,
        ...(parsed.customId ? { icon_custom_emoji_id: parsed.customId } : {}),
      },
    ];
  });
  kb.push(ADM_BACK[0]!);
  const list = iconPreviewLines(
    settings,
    "page_icon_",
    (Object.keys(PAGE_ICONS) as PageIconKey[]).map((k) => [k, PAGE_ICONS[k][1], PAGE_ICONS[k][0]]),
  );
  return {
    text:
      "🖼 <b>Page icons</b>\n\nEvery bot page (shop, product, checkout, payment, wallet, orders…) has a header icon.\n" +
      "Pick a page, then send a normal emoji or a <b>Telegram Premium custom emoji</b>. Send <code>-</code> to reset.\n\n" +
      `<b>Current icons</b>\n${list}`,
    kb,
  };
}


/** Section headers — a full Premium-emoji title line for every bot page. */
async function admSectionHeadView() {
  const settings = await getSettings();
  const keys = Object.keys(SECTION_HEADS) as SectionHeadKey[];
  const kb: Button[][] = keys.map((key) => [
    {
      text: `${String(settings[`page_head_${key}`] ?? "").trim() ? "✨" : "▫️"} ${SECTION_HEADS[key]}`,
      callback_data: `adm:hd:${key}`,
    },
  ]);
  kb.push(ADM_BACK[0]!);
  const list = keys
    .map((key) => {
      const v = String(settings[`page_head_${key}`] ?? "").trim();
      return `<b>${escapeHtml(SECTION_HEADS[key])}</b> — ${v || "<i>default</i>"}`;
    })
    .join("\n");
  return {
    text:
      "🔠 <b>Section headers</b>\n\n" +
      "Pick a page, then send the title exactly as you want it on top of that page — " +
      "a line of <b>Telegram Premium emoji letters</b> (like the P R O D U C T S banner), normal emoji or plain text.\n" +
      "Send <code>-</code> to restore the default header.\n\n" +
      `<b>Current headers</b>\n${list}`,
    kb,
  };
}

/** Button colors — pick the native Telegram colour for each group of buttons. */
async function admButtonColorView() {
  const settings = await getSettings();
  const kb: Button[][] = COLOR_SLOTS.map((s) => [
    styled(
      { text: `${COLOR_LABEL[btnColor(settings, s.key)]} · ${s.label}`, callback_data: `adm:bc:${s.key}` },
      btnColor(settings, s.key),
    ),
  ]);
  kb.push(ADM_BACK[0]!);
  const list = COLOR_SLOTS.map(
    (s) => `${COLOR_LABEL[btnColor(settings, s.key)]} <b>${escapeHtml(s.label)}</b>`,
  ).join("\n");
  return {
    text:
      "🎨 <b>Button colors</b>\n\nTap a group to switch its colour — 🔵 Blue → 🟢 Green → 🔴 Red → ⚪ Default.\n" +
      "New messages sent by the bot use the colour you pick here.\n\n" +
      `<b>Current colors</b>\n${list}`,
    kb,
  };
}

/** Category icons — Premium custom emoji supported, shared by bot + website glyph. */
async function admCategoryIconView() {
  const settings = await getSettings();
  const { data } = await db.from("categories").select("id,name,emoji,is_active").order("sort_order");
  const cats = (data ?? []) as any[];
  const allIc = allProductsIcon(settings);
  const kb: Button[][] = cats.map((c) => {
    const ic = catIcon(settings, c);
    return [
      {
        text: `${ic.customId ? "✨" : ic.glyph} ${c.name}${c.is_active ? "" : " (off)"}`.trim(),
        callback_data: `adm:ci:${c.id}`,
        ...(ic.customId ? { icon_custom_emoji_id: ic.customId } : {}),
      },
    ];
  });
  kb.unshift([
    {
      text: `${allIc.customId ? "✨" : allIc.glyph} All products`.trim(),
      callback_data: "adm:ci:all",
      ...(allIc.customId ? { icon_custom_emoji_id: allIc.customId } : {}),
    },
  ]);
  kb.push(ADM_BACK[0]!);
  const allPreview = allIc.customId
    ? `<tg-emoji emoji-id="${allIc.customId}">${escapeHtml(allIc.glyph)}</tg-emoji>`
    : escapeHtml(allIc.glyph);
  const list = cats.length
    ? cats
        .map((c) => {
          const ic = catIcon(settings, c);
          const preview = ic.customId
            ? `<tg-emoji emoji-id="${ic.customId}">${escapeHtml(ic.glyph)}</tg-emoji>`
            : escapeHtml(ic.glyph);
          return `${preview} <b>${escapeHtml(c.name)}</b>${ic.customId ? " · ✨ Premium" : ""}`;
        })
        .join("\n")
    : "No categories yet.";
  return {
    text:
      "🗂 <b>Category icons</b>\n\nPick a category, then send a normal emoji or a <b>Telegram Premium custom emoji</b> " +
      "(type it, send it as a sticker, or paste its numeric id). Send <code>-</code> to reset.\n\n" +
      `<b>Current icons</b>\n${allPreview} <b>All products</b>${allIc.customId ? " · ✨ Premium" : ""}\n${list}`,
    kb,
  };
}

/** Icons used inside stock / price alert cards — Premium emoji supported. */

async function admAlertIconView(bulkOnly = false) {
  const settings = await getSettings();
  const keys = bulkOnly ? BULK_ICON_KEYS : (Object.keys(ALERT_ICONS) as AlertIconKey[]);
  const kb: Button[][] = keys.map((key) => {
    const parsed = parseIconValue(settings[`alert_icon_${key}`] ?? "", ALERT_ICONS[key][0]);
    return [
      {
        text: `${parsed.customId ? "✨" : parsed.glyph} ${ALERT_ICONS[key][1]}`.trim(),
        callback_data: `adm:ai:${key}`,
        ...(parsed.customId ? { icon_custom_emoji_id: parsed.customId } : {}),
      },
    ];
  });
  kb.push(ADM_BACK[0]!);
  const list = iconPreviewLines(
    settings,
    "alert_icon_",
    keys.map((k) => [k, ALERT_ICONS[k][1], ALERT_ICONS[k][0]]),
  );
  if (bulkOnly) {
    return {
      text:
        "🎁 <b>Bulk discount emoji</b>\n\nThese icons are used in the BULK DISCOUNT card (badge, price rows, arrow and footer note).\n" +
        "Pick one, then send a normal emoji or a <b>Telegram Premium custom emoji</b>. Send <code>-</code> to reset.\n\n" +
        `<b>Current icons</b>\n${list}`,
      kb,
    };
  }
  return {
    text:
      "🚨 <b>Alert emoji</b>\n\nThese icons are used in every alert: stock, restock, sold-out, price, flash sale, bulk discount, removed and API-user notices " +
      "sent to the channel and to bot users.\n" +
      "Pick one, then send a normal emoji or a <b>Telegram Premium custom emoji</b>. Send <code>-</code> to reset.\n\n" +
      `<b>Current icons</b>\n${list}`,
    kb,
  };
}



/* ------------------------------- every button + tag of every page (UI kit) */

const UI_GROUP_LABEL: Record<string, string> = {
  shop: "🛍 Shop page",
  product: "📦 Product page",
  cart: "🧺 Cart page",
  checkout: "🧾 Checkout page",
  payment: "💳 Payment page",
  wallet: "💰 Wallet page",
  orders: "📬 Orders page",
  deposit: "🪙 Deposit / Binance Pay",
  quantity: "🔢 Quantity page",
  profile: "👤 Profile & Referral",
  refstore: "🎯 Referral store",
  freebies: "🎁 Freebies page",
  support: "🆘 Support page",
  history: "🧾 Transactions page",
  common: "🧩 Shared buttons",
  plist: "📋 Product list post",
  specialprice: "🎁 Special price notices",
};



async function admUiGroupView() {
  const kb: Button[][] = UI_GROUPS.map((g) => [
    { text: `${UI_GROUP_LABEL[g] ?? g} (${uiKeysOf(g).length})`, callback_data: `adm:uig:${g}` },
  ]);
  kb.push(ADM_BACK[0]!);
  return {
    text:
      "🎛 <b>UI icons &amp; tags</b>\n\nEvery button and tag of every page can be customized.\n" +
      "Pick a page → pick an element → set a <b>Premium custom emoji</b> / normal emoji, or rename its text.",
    kb,
  };
}

async function admPaymentIconsView() {
  const s = await getSettings();
  const bybit = await bybitSettings();
  const settings = { ...s, bybit_icon: bybit["bybit_icon"] ?? s["bybit_icon"] ?? "" };
  // Telegram supports one Premium icon per native button, so each merged EPS
  // option has one shared icon editor.
  const gateways = [
    ["mfs_bkash", "MFS"],
    ["card_visa", "Card"],
    ["wal_oxapay", "OxaPay"],
    ["wal_bybit", "Bybit Pay"],
    ["wal_stars", "Telegram Stars"],
    ["wal_chain_bep20", "USDT BEP20"],
    ["wal_chain_trc20", "USDT TRC20"],
  ] as const;
  const kb: Button[][] = gateways.map(([key]) => [uiBtn(settings, key, `adm:uii:${key}`)]);
  kb.push(...DEPOSIT_CONTROL_ICON_KEYS.map(key => [uiBtn(settings, key, `adm:uii:${key}`)]));
  kb.push([{ text: "— Row labels —", callback_data: "adm:pay" }]);
  kb.push([
    uiBtn(settings, "wal_mfs", "adm:uie:wal_mfs", "· Wallet"),
    uiBtn(settings, "pay_mfs", "adm:uie:pay_mfs", "· Checkout"),
  ]);
  kb.push([
    uiBtn(settings, "wal_card", "adm:uie:wal_card", "· Wallet"),
    uiBtn(settings, "pay_card", "adm:uie:pay_card", "· Checkout"),
  ]);
  kb.push([uiBtn(settings, "wal_oxapay", "adm:uie:wal_oxapay", "· Wallet / Checkout")]);
  kb.push([{ text: "🎛 All UI icons & tags", callback_data: "adm:ui" }]);
  kb.push(...ADM_BACK);
  return {
    text:
      `${uiTag(settings, "pay_title")}\n\n` +
      `Mobile row: ${mfsIconsHtml(settings)} <b>${escapeHtml(uiText(settings, "wal_mfs"))}</b>\n` +
      `Card row: ${cardIconsHtml(settings)} <b>${escapeHtml(uiText(settings, "wal_card"))}</b>\n\n` +
      `OxaPay: ${uiTag(settings, "wal_oxapay")} · shared by Wallet and Checkout\n\n` +
      `Bybit: ${uiTag(settings, "wal_bybit")}\n` +
      `Stars: ${uiTag(settings, "wal_stars")}\n` +
      `BEP20: ${uiTag(settings, "wal_chain_bep20")}\n` +
      `TRC20: ${uiTag(settings, "wal_chain_trc20")}\n` +
      "These gateway icons are shared by Wallet and Checkout.\n\n" +
      "Set one Premium custom emoji (or normal emoji) for each merged payment option. " +
      "Row labels rename the merged wallet / checkout buttons.",
    kb,
  };
}


async function admUiListView(group: string) {
  const settings = await getSettings();
  const keys = uiKeysOf(group);
  if (!keys.length) return await admUiGroupView();
  const kb: Button[][] = keys.map((k) => [uiBtn(settings, k, `adm:uie:${k}`)]);
  kb.push([{ text: "⬅️ Pages", callback_data: "adm:ui" }]);
  kb.push(ADM_BACK[0]!);
  return { text: `${UI_GROUP_LABEL[group] ?? group}\n\nTap the element you want to customize:`, kb };
}

async function admUiItemView(key: UiKey) {
  const settings = await getSettings();
  const entry = UI_ELEMENTS[key];
  const text =
    `🎛 <b>${escapeHtml(entry.label)}</b>\n──────────────\n` +
    `Preview: ${uiTag(settings, key)}\n` +
    `Current text: <b>${escapeHtml(uiText(settings, key))}</b>\n` +
    `Default: ${escapeHtml(entry.icon)} ${escapeHtml(entry.label)}\n\n` +
    `Choose what to change:`;
  return {
    text,
    kb: [
      [{ text: "🎨 Set icon", callback_data: `adm:uii:${key}` }],
      [{ text: "✏️ Set text (tag)", callback_data: `adm:uit:${key}` }],
      [{ text: "♻️ Reset to default", callback_data: `adm:uir:${key}` }],
      [{ text: "⬅️ Back", callback_data: `adm:uig:${entry.group}` }],
    ] as Button[][],
  };
}


/* ------------------------------------------- step-by-step product wizard */

type ProdDraft = {
  name?: string;
  price?: number;
  icon?: string;
  custom_emoji_id?: string;
  description?: string;
  image_url?: string;
  delivery_type?: "auto" | "manual";
  category_id?: string | null;
};

function draftSummary(d: ProdDraft) {
  const icon = d.custom_emoji_id
    ? `<tg-emoji emoji-id="${d.custom_emoji_id}">${escapeHtml(d.icon || "📦")}</tg-emoji>`
    : escapeHtml(d.icon || "📦");
  return (
    `${icon} <b>${escapeHtml(d.name ?? "-")}</b>\n` +
    `💎 Price: ${money(d.price ?? 0)}\n` +
    `📦 Delivery: ${d.delivery_type ?? "—"}\n` +
    (d.description ? `📝 ${escapeHtml(d.description)}\n` : "") +
    (d.image_url ? `🖼 Banner: attached\n` : "")
  );
}

async function admWizardDeliveryView(d: ProdDraft) {
  return {
    text: `🆕 <b>New product · step 6/7</b>\n\n${draftSummary(d)}\nChoose the delivery type:`,
    kb: [
      [{ text: "⚡ Auto (from stock)", callback_data: "adm:npd:auto" }],
      [{ text: "🙋 Manual (admin delivers)", callback_data: "adm:npd:manual" }],
      [{ text: "✖️ Cancel", callback_data: "adm:stats" }],
    ] as Button[][],
  };
}

async function admWizardCategoryView(d: ProdDraft) {
  const { data } = await db
    .from("categories")
    .select("id,name,emoji")
    .order("sort_order")
    .limit(20);
  const kb: Button[][] = (data ?? []).map((c: any) => [
    { text: `${c.emoji ?? "📁"} ${c.name}`, callback_data: `adm:npc:${c.id}` },
  ]);
  kb.push([{ text: "— No category —", callback_data: "adm:npc:none" }]);
  kb.push([{ text: "✖️ Cancel", callback_data: "adm:stats" }]);
  return { text: `🆕 <b>New product · step 7/7</b>\n\n${draftSummary(d)}\nPick a category:`, kb };
}

async function admCreateProduct(chatId: number, d: ProdDraft) {
  const { data: created, error } = await db
    .from("products")
    .insert({
      name: d.name,
      emoji: d.icon || "📦",
      telegram_custom_emoji_id: d.custom_emoji_id || null,
      description: d.description || null,
      image_url: d.image_url || null,
      price: d.price ?? 0,
      delivery_type: d.delivery_type === "manual" ? "manual" : "auto",
      category_id: d.category_id ?? null,
      is_active: true,
    })
    .select("id,name")
    .maybeSingle();

  if (error || !created) {
    await say(chatId, `❌ Could not create the product: ${escapeHtml(error?.message ?? "unknown error")}`, ADM_BACK);
    return;
  }

  const { syncProductPremiumIcon } = await import("@/lib/product-premium-sync.server");
  await syncProductPremiumIcon(created.id).catch(() => {});
  const kb: Button[][] = [];
  if (d.delivery_type !== "manual") kb.push([{ text: "📦 Add stock now", callback_data: `adm:sp:${created.id}` }]);
  kb.push([{ text: "🆕 Add another product", callback_data: "adm:npw" }]);
  kb.push([{ text: "🎨 Set product icon", callback_data: `adm:ip:${created.id}` }]);
  kb.push(ADM_BACK[0]!);
  await say(chatId, `✅ <b>Product created!</b>\n\n${draftSummary(d)}`, kb);
}







/* --------------------------------------------- direct checkout (pay per order) */

type Coupon = { code: string; percent: number; amount_off: number };
type CoMeta = {
  items: CartLine[]; coupon?: Coupon | null; summary?: string; total?: number; inputs?: Record<string, string[]>;
  /** Structured buyer details per product id, sent to the supplier with the order. */
  customer_inputs?: Record<string, Record<string, string>>;
};

/** Admin-set custom unit prices for one bot user: product_id -> { price, min_qty }. Never throws. */
async function userPricesFor(chatId: number | undefined, ids: string[]) {
  const out: Record<string, { price: number; min_qty: number }> = {};
  if (!chatId || !ids.length) return out;
  try {
    const { data } = await db
      .from("user_product_prices")
      .select("product_id,price,min_qty")
      .eq("telegram_id", chatId)
      .in("product_id", ids);
    for (const r of (data ?? []) as any[]) out[String(r.product_id)] = { price: Number(r.price), min_qty: Number(r.min_qty) || 1 };
  } catch (e) {
    console.error("user price lookup failed", e);
  }
  return out;
}

async function coTotals(meta: CoMeta, chatId?: number) {
  const ids = meta.items.map((i) => i.product_id);
  const { data: rawProducts } = await db.from("products").select("*").eq("is_active", true).in("id", ids);
  const { onlyEnabledSupplierProducts } = await import("@/lib/suppliers/visibility-guard.server");
  const products = await onlyEnabledSupplierProducts(db, rawProducts ?? []);
  const { bulkTiersFor, bulkUnit } = await import("@/lib/bulk-discount.server");
  const [bulk, custom] = await Promise.all([bulkTiersFor(ids, "bot"), userPricesFor(chatId, ids)]);
  const lines = meta.items
    .map((i) => {
      const p = (products ?? []).find((x: any) => x.id === i.product_id);
      if (!p) return null;
      // Custom price replaces bulk/membership discounts once the minimum quantity is met.
      const cp = custom[p.id];
      const normal = bulkUnit(p, Number(p.price), i.qty, bulk[p.id]);
      // A custom price only applies when it is cheaper than the current public price
      // (stale custom prices must never charge more than the shop shows).
      const isCustom = Boolean(cp && i.qty >= cp.min_qty && cp.price < normal);
      const unit = isCustom ? cp!.price : normal;
      return { product: p, qty: i.qty, unit, custom: isCustom, subtotal: Math.round(unit * i.qty * 100) / 100 };
    })
    .filter(Boolean) as any[];
  const subtotal = Math.round(lines.reduce((s, l) => s + l.subtotal, 0) * 100) / 100;
  const tierBase = Math.round(lines.filter((l) => !l.custom).reduce((s, l) => s + l.subtotal, 0) * 100) / 100;
  const c = meta.coupon;
  let tierPct = 0;
  if (chatId) {
    const u = await getUser(chatId);
    tierPct = tierInfo(u?.total_spent ?? 0).current.discount;
  }
  const tierOff = Math.round(((tierBase * tierPct) / 100) * 100) / 100;
  let discount = c ? (subtotal * Number(c.percent || 0)) / 100 + Number(c.amount_off || 0) : 0;
  discount = Math.max(0, Math.min(subtotal, Math.round((discount + tierOff) * 100) / 100));
  const total = Math.round((subtotal - discount) * 100) / 100;
  return { lines, subtotal, discount, total, tierPct, tierOff };
}

/**
 * Last-second stock guard for checkout.
 *
 * A product can be switched on while the supplier has nothing left (or the
 * in-house serial pool ran dry after the item was added to the cart). Before a
 * single cent is charged we re-read the real availability — live from the
 * supplier API for supplier-linked items, from `stock_counts` for in-house auto
 * items — and report every line that can no longer be delivered.
 */
async function checkoutStockIssues(lines: any[]): Promise<string[]> {
  const issues: string[] = [];
  const autoIds = lines.filter((l) => !l.product.supplier_id && l.product.delivery_type === "auto").map((l) => l.product.id);
  const counts: Record<string, number> = {};
  if (autoIds.length) {
    const { data: stock } = await db.rpc("stock_counts", { _product_ids: autoIds });
    for (const s of ((stock ?? []) as any[])) counts[String(s.product_id)] = Number(s.available ?? 0);
  }
  for (const l of lines) {
    const p = l.product;
    if (p.delivery_type === "manual") continue;
    let available: number;
    if (p.supplier_id) {
      available = Number(p.supplier_stock ?? 0);
      try {
        const { refreshLiveStock } = await import("@/lib/suppliers/live-stock.server");
        const live = await refreshLiveStock(String(p.id), 6000);
        if (live) available = live.stock;
      } catch {
        /* fall back to the stored snapshot */
      }
    } else {
      available = counts[p.id] ?? 0;
    }
    if (available < l.qty) {
      issues.push(
        available > 0
          ? `• ${escapeHtml(p.name)} — only <b>${available}</b> left (you asked for ${l.qty})`
          : `• ${escapeHtml(p.name)} — <b>out of stock</b>`,
      );
    }
  }
  return issues;
}



async function readCo(chatId: number): Promise<CoMeta | null> {
  const u = await getUser(chatId);
  const co = (u?.state ?? {}).co;
  return co && Array.isArray(co.items) && co.items.length ? (co as CoMeta) : null;
}

async function writeCo(chatId: number, meta: CoMeta | null) {
  const { data } = await db.from("bot_users").select("state").eq("telegram_id", chatId).maybeSingle();
  const state = (data?.state ?? {}) as any;
  if (meta) state.co = meta;
  else delete state.co;
  // Keep the in-memory copy in sync, otherwise a deferred background write
  // (message tracking) can restore the previous checkout (e.g. 10 instead of 20).
  stateCache.set(chatId, state);
  await db.from("bot_users").update({ state }).eq("telegram_id", chatId);
}

async function coView(chatId: number, websiteOwner: number | null = null) {
  const meta = await readCo(chatId);
  if (!meta) {
    return {
      text: "🧺 Nothing to check out.",
      kb: [[uiBtn(await getSettings(), "com_shop", "shop:0")], [uiBtn(await getSettings(), "com_home", "home")]] as Button[][],
    };
  }
  const { lines, subtotal, discount, total, tierPct, tierOff } = await coTotals(meta, chatId);
  const settings = await getSettings();
  let text = `${sectionHead(settings, "checkout", `${pageIconHtml(settings, "checkout")} <b>C H E C K O U T</b>`)}\n──────────────\n`;
  for (const l of lines) {
    text += `${productIconHtml(l.product)} <b>${l.product.name}</b>\n   ${l.qty} × ${money(l.unit ?? l.product.price)} = <b>${money(l.subtotal)}</b>\n`;
  }
  text += `──────────────\n${uiTag(settings, "co_subtotal")}: ${money(subtotal)}\n`;
  if (tierPct > 0) text += `${uiTag(settings, "co_tier_line")} (${tierPct}%): −${money(tierOff)}\n`;
  if (meta.coupon) text += `🏷 Coupon <code>${escapeHtml(meta.coupon.code)}</code>: −${money(Math.max(0, discount - tierOff))}\n`;
  text += `${uiTag(settings, "co_total")}: <b>${money(total)}</b>\n\n<i>No wallet deposit needed — pay directly and it will be verified automatically.</i>`;

  const kb: Button[][] = [await websiteButtonRow(settings, websiteOwner, telegramCheckoutDestination(meta.items, "details"))];
  kb.push([
    meta.coupon
      ? uiBtn(settings, "co_coupon_rm", "cocrm")
      : uiBtn(settings, "co_coupon", "cocpn"),
  ]);
  kb.push([uiBtn(settings, "co_pay", "copay", `· ${money(total)}`)]);
  // Single-product checkout: let the buyer go back and pick another quantity.
  if (meta.items.length === 1) {
    kb.push([
      styled(
        { text: "✏️ Change quantity", callback_data: `qty:${meta.items[0]!.product_id}` },
        "primary",
      ),
    ]);
  }

  kb.push([iconButton(settings, "shop", "shop:0"), iconButton(settings, "back", "home")]);
  return { text, kb };
}

async function coPayView(chatId: number, websiteOwner: number | null = null) {
  const meta = await readCo(chatId);
  if (!meta) return await coView(chatId, websiteOwner);
  const { total, lines } = await coTotals(meta, chatId);
  if (lines.length !== meta.items.length) {
    return {
      text: "⚠️ A product in this checkout is currently unavailable. Nothing was charged. Please start a new checkout.",
      kb: [[uiBtn(await getSettings(), "com_shop", "shop:0")], [uiBtn(await getSettings(), "com_home", "home")]] as Button[][],
    };
  }
  const cfg = await binanceConfig();
  const settings = await getSettings();
  const user = await getUser(chatId);
  // Verify real availability before any payment button is offered.
  const stockProblems = await checkoutStockIssues(lines);
  if (stockProblems.length) {
    return {
      text:
        `⚠️ <b>Out of stock</b>\n──────────────\n${stockProblems.join("\n")}\n\n` +
        `Please remove or reduce these items in your cart and try again. Nothing was charged.`,
      kb: [[{ text: "🧺 Cart", callback_data: "cart" }], [uiBtn(settings, "com_shop", "shop:0")], [uiBtn(settings, "com_home", "home")]] as Button[][],
    };
  }
  // Menu visibility never changes gateway availability or settlement handlers.
  const kb: Button[][] = [];
  const payStyle: ButtonStyle = "primary";
  if (Number(user.balance) >= total && total > 0)
    kb.push([styled(uiBtn(settings, "pay_balance", "copm:balance", `(${money(user.balance)})`), payStyle)]);
  const directRow = await websiteButtonRow(settings, websiteOwner, telegramCheckoutDestination(meta.items, "pay"));
  if (directRow.length) kb.push(directRow.map((b) => ({ ...b, text: "Direct Payment · Pay Another Method" })));
  if (starsEnabled(settings) && total > 0) kb.push([styled(uiBtn(settings, "wal_stars", "copm:stars", `· ${usdToStars(total, starsPerUsd(settings))} Stars`), payStyle)]);
  if (await fullBotGateways()) {
    if (cfg.active && cfg.payid) kb.push([styled(uiBtn(settings, "pay_payid", "copm:payid"), payStyle)]);
    const bybit = await bybitSettings();
    if (bybitEnabled(bybit)) kb.push([styled(uiBtn({ ...settings, bybit_icon: bybit["bybit_icon"] ?? settings["bybit_icon"] ?? "" }, "wal_bybit", "copm:bybit"), payStyle)]);
    for (const gateway of await blockchainGateways().catch(() => [])) if (gateway.enabled && gateway.verified) kb.push([styled(uiBtn(settings, gateway.network === "trc20" ? "wal_chain_trc20" : "wal_chain_bep20", `copm:chain_${gateway.network}`), payStyle)]);
    if (cfg.active && cfg.crypto) {
      kb.push([styled(uiBtn(settings, "pay_bep20", "copm:BSC"), payStyle)]);
      kb.push([styled(uiBtn(settings, "pay_trc20", "copm:TRX"), payStyle)]);
    }
    {
      const { oxapayEnabled } = await import("@/lib/oxapay.server");
      const { oxapaySettings } = await import("@/lib/oxapay-settle.server");
      if (oxapayEnabled(await oxapaySettings()))
        kb.push([styled(uiBtn(settings, "wal_oxapay", "copm:oxapay"), payStyle)]);
    }
    {
      const { epsConfig } = await import("@/lib/eps.server");
      const eps = epsConfig(settings);
      if (eps.enabled) {
        kb.push([styled(mfsBtn(settings, "pay_mfs", "copm:eps_mfs"), payStyle)]);
        kb.push([styled(cardBtn(settings, "pay_card", "copm:eps_card"), payStyle)]);
      }
    }
  }
  kb.push([uiBtn(settings, "pay_back", "co")]);


  const items = lines
    .map(
      (l: any) =>
        `${productIconHtml(l.product)} <b>${escapeHtml(l.product.name)}</b> x ${l.qty}`,
    )
    .join("\n");
  return {
    text:
      `${uiIconHtml(settings, "pay_title")} <b>${escapeHtml(uiText(settings, "pay_title"))}</b>\n\n` +
      `${items}\n` +
      `${escapeHtml(uiText(settings, "pay_item_total"))}: <b>${money(total)} USDT</b>`,
    kb,
  };
}

/** Minutes an unpaid gateway checkout stays open before it is failed automatically. */
const AWAITING_PAYMENT_MINUTES = 30;

export async function sweepEpsDeposits() {
  const now = new Date().toISOString();
  const since = new Date(Date.now() - 24 * 60 * 60_000).toISOString();
  const { data: rows } = await db.from("binance_deposits").select("*").eq("kind", "eps")
    .eq("status", "pending").gt("expires_at", now).gte("created_at", since)
    .or(`meta->>next_check_at.is.null,meta->>next_check_at.lt.${now}`)
    .order("created_at", { ascending: true }).limit(5);
  for (const row of rows ?? []) {
    await db.from("binance_deposits").update({ meta: { ...row.meta,
      next_check_at: new Date(Date.now() + 60_000).toISOString() } }).eq("id", row.id).neq("status", "credited");
    try { await settleEpsBotPayment(row.id); }
    catch (error) { console.error("EPS payment recheck interrupted", error); }
  }
}

/**
 * Create one "awaiting payment" order per line the moment a gateway link is
 * made, so the buyer always has an order id to quote in support — even when
 * they never pay, or pay a little less than asked.
 */
async function createAwaitingOrders(chatId: number, meta: CoMeta, depositId: string, gateway: string) {
  const { lines, discount } = await coTotals(meta, chatId);
  if (!lines.length) return [] as any[];
  const share = discount / lines.length;
  const rows = lines.map((l) => ({
    telegram_id: chatId,
    product_id: l.product.id,
    product_name: l.product.name,
    quantity: l.qty,
    unit_price: l.unit ?? l.product.price,
    total: Math.max(0, Math.round((l.subtotal - share) * 100) / 100),
    status: "awaiting_payment",
    delivery_type: l.product.delivery_type,
    coupon_code: meta.coupon?.code ?? null,
    discount: Math.round(share * 100) / 100,
    meta: {
      deposit_id: depositId, gateway, awaiting_payment: true,
      ...(meta.customer_inputs?.[l.product.id] ? { customer_inputs: meta.customer_inputs[l.product.id] } : {}),
    },
  }));
  const { data } = await db.from("orders").insert(rows).select("id,order_no");
  return (data ?? []) as any[];
}

/** Order ids shown on the payment screen so support can trace an underpayment. */
function awaitingOrderNote(rows: any[]) {
  if (!rows.length) return "";
  const ids = rows.map((r) => `#${r.order_no}`).join(", ");
  return (
    `\n\u{1F9FE} <b>Order ID:</b> <code>${escapeHtml(ids)}</code>\n<i>Keep this id — share it with support if anything goes wrong with the payment.</i>\n` +
    `\u{23F3} <i>This order stays open for ${AWAITING_PAYMENT_MINUTES} minutes. If the payment is not made and confirmed within that time, it can be cancelled automatically.</i>\n`
  );
}

/** Fail every checkout that stayed unpaid for 30 minutes (admin can still revive it). */
export async function expireAwaitingOrders() {
  const cutoff = new Date(Date.now() - AWAITING_PAYMENT_MINUTES * 60_000).toISOString();
  const { data, error } = await db.rpc("expire_bot_checkouts", { _cutoff: cutoff });
  if (error) throw new Error("Checkout expiry will retry.");
  return Number(data ?? 0);
}

/** Create the paid orders, deliver instantly or notify the admin for manual delivery. */
async function fulfillCheckout(
  chatId: number,
  meta: CoMeta,
  methodKey: string,
  reference: string,
  depositId?: string | null,
  verifiedAmount?: number,
) {
  let { lines, discount, total } = await coTotals(meta, chatId);
  let user = await getUser(chatId);
  if (!depositId && lines.length !== meta.items.length) {
    return {
      text: "⚠️ A product in this checkout is currently unavailable. Nothing was charged. Please start a new checkout.",
      kb: [[uiBtn(await getSettings(), "com_shop", "shop:0")], [uiBtn(await getSettings(), "com_home", "home")]] as Button[][],
    };
  }
  const awaitingRows: any[] = depositId
    ? ((
        await db
          .from("orders")
          .select("id,product_id,product_name,quantity,unit_price,total,discount,status,meta")
          .eq("telegram_id", chatId)
          .in("status", ["awaiting_payment", "cancelled"])
          .contains("meta", { deposit_id: depositId })
      ).data ?? [])
    : [];

  let snapshotBlocked = false;
  if (depositId && verifiedAmount !== undefined) {
    const { data: rawProducts, error } = await db.from("products").select("*")
      .in("id", meta.items.map((item) => item.product_id));
    if (error) throw new Error("Checkout verification will retry.");
    const { onlyEnabledSupplierProducts } = await import("@/lib/suppliers/visibility-guard.server");
    const products = await onlyEnabledSupplierProducts(db, rawProducts ?? []);
    const snapshot = reservedCheckout(awaitingRows, products, meta.items);
    lines = snapshot.lines;
    total = snapshot.total;
    discount = snapshot.discount;
    snapshotBlocked = snapshot.blocked;
  }

  // Final availability check. If anything cannot be delivered we stop before
  // the debit: for gateway payments the money stays in the wallet (usable for
  // any other order), so a buyer can never pay for something undeliverable.
  const blocked = snapshotBlocked ? ["• This checkout is currently unavailable."] : await checkoutStockIssues(lines);
  let prepaid = false;
  if (depositId && verifiedAmount !== undefined) {
    const boundFingerprint = methodKey.startsWith("chain_")
      ? (await (db as any).from("chain_fingerprints").select("id").eq("deposit_id", depositId).eq("status", "matched").maybeSingle()).data
      : null;
    const { data: settled, error } = boundFingerprint
      ? await (db as any).rpc("settle_chain_fingerprint", { _fingerprint_id: boundFingerprint.id, _deliverable: !blocked.length })
      : methodKey.startsWith("chain_")
      ? await db.rpc("settle_blockchain_bot", { _deposit_id: depositId, _txid: reference.split(":").slice(2).join(":"), _amount: verifiedAmount, _deliverable: !blocked.length })
      : methodKey === "bybit"
      ? await db.rpc("settle_bybit_bot", { _deposit_id: depositId, _txid: reference.replace(/^bybit:/, ""), _amount: verifiedAmount, _deliverable: !blocked.length })
      : await db.rpc("settle_bot_checkout", {
          _deposit_id: depositId, _txid: reference, _amount: verifiedAmount,
          _method: methodKey, _deliverable: !blocked.length,
        });
    if (error) throw new Error("Payment settlement will retry.");
    if (boundFingerprint && settled?.status === "review") return { text: "⚠️ Your USDT transfer arrived after this payment request closed. It was <b>not</b> used automatically — support will review it.", kb: [] as Button[][] };
    if (!settled?.changed) return { text: "✅ This payment was already processed. Check My Orders or your wallet.", kb: [] as Button[][] };
    if (settled.status !== "ready") {
      user = await getUser(chatId);
      return { text: `⚠️ This checkout is unavailable.\n✅ Your payment is in your wallet.\nBalance: <b>${money(user?.balance)}</b>`,
        kb: [[uiBtn(await getSettings(), "com_wallet", "wallet")]] as Button[][] };
    }
    prepaid = true;
  }
  if (blocked.length) {
    if (awaitingRows.length) {
      const now = new Date().toISOString();
      for (const row of awaitingRows) {
        // The gateway money arrived and was kept in the wallet: show it as
        // paid + refunded to wallet, never as an unpaid cancel.
        await db
          .from("orders")
          .update({
            status: "cancelled",
            payment_method: methodKey,
            txid: reference,
            meta: {
              ...((row.meta as any) ?? {}),
              awaiting_payment: false,
              paid: true,
              paid_at: now,
              refunded: true,
              refund_amount: Number(row.total ?? 0),
              refund_reason: "Out of stock at payment confirmation — credited to wallet",
            },
          })
          .eq("id", row.id);
      }
    }
    try {
      await notifyAdmins(
        `⚠️ <b>Checkout blocked — out of stock</b>\nBuyer: <code>${chatId}</code>\n${blocked.join("\n")}`,
      );
    } catch {
      /* admin notice is best effort */
    }
    const paidViaGateway = methodKey !== "balance";
    return {
      text:
        `⚠️ <b>Out of stock</b>\n──────────────\n${blocked.join("\n")}\n\n` +
        (paidViaGateway
          ? `This item sold out while your payment was being confirmed, so the order was not placed.\n\n` +
            `✅ <b>Your payment was added to your wallet balance.</b>\n` +
            `Balance: <b>${money(user?.balance)}</b> — use it for any other product, or when this item is back in stock.`
          : `Your order was not created and <b>no money was taken</b>.`),
      kb: [[uiBtn(await getSettings(), "com_wallet", "wallet")], [uiBtn(await getSettings(), "com_shop", "shop:0")]] as Button[][],
    };
  }


  // Charge the order total atomically. The DB refuses the debit when the
  // balance is too low, so double-tapping / racing callbacks can never get
  // two deliveries out of one payment.
  const { data: charged, error: chargeError } = prepaid
    ? { data: await getUser(chatId), error: null }
    : await db.rpc("bot_user_debit", {
    _telegram_id: chatId,
    _amount: Math.round(total * 100) / 100,
    _method: methodKey,
    _reference: reference,
    _note: meta.summary ?? lines.map((l) => `${l.qty}x ${l.product.name}`).join(", "),
  });
  if (chargeError || !charged) {
    return {
      text: `❌ We could not charge this order (${escapeHtml(chargeError?.message ?? "insufficient balance")}). Nothing was delivered — please check your balance and try again.`,
      kb: [[uiBtn(await getSettings(), "com_wallet", "wallet")], [uiBtn(await getSettings(), "com_home", "home")]] as Button[][],
    };
  }
  // Clear the checkout basket immediately so the same cart cannot be paid twice.
  await writeCo(chatId, null);
  // The money is now taken. Mark every reserved row as paid straight away so a
  // delivery problem later can never let the 30-minute expiry call it "unpaid".
  if (awaitingRows.length && !prepaid) {
    for (const row of awaitingRows) {
      const { data: cur } = await db.from("orders").select("meta").eq("id", row.id).maybeSingle();
      await db
        .from("orders")
        .update({
          status: "pending",
          payment_method: methodKey,
          meta: { ...((cur?.meta as any) ?? {}), awaiting_payment: false, paid: true, paid_at: new Date().toISOString() },
        })
        .eq("id", row.id);
    }
  }
  await db
    .from("bot_users")
    .update({ membership: membershipFor(Number((charged as any).total_spent ?? 0)) })
    .eq("telegram_id", chatId);




  const share = lines.length ? discount / lines.length : 0;
  let text = `<b>O R D E R   C O N F I R M E D</b>\n──────────────\n💳 Paid: <b>${money(total)}</b>\n`;
  const serialQueue: { name: string; orderNo?: number; items: string[] }[] = [];
  let pending = 0;
  let processing = 0;
  let etaText = "";

  for (const l of lines) {
    const p = l.product;
    let delivered: string | null = null;
    let deliveredItems: string[] = [];
    let status = "pending";
    let autoFailReason = "";
    let supplierRef: string | null = null;
    let insightReference: string | null = null;
    const miLines = meta.inputs?.[p.id] ?? null;
    const buyerInputs = meta.customer_inputs?.[p.id] ?? null;
    // Paid and queued at the supplier (delivered later): not a failure, never bought again.
    let supplierWaiting: { supplierId: string; code: string } | null = null;
    const miCfg = p.delivery_type === "manual" ? await manualInputFor(p.id) : null;
    if (p.delivery_type === "manual" && p.manual_stock_limited) {
      const { data: took } = await db.rpc("take_manual_stock", { _pid: p.id, _qty: l.qty });
      if (took === false) console.error(`[manual-stock] oversold ${p.name} x${l.qty} — admin must handle`);
    }
    if (p.delivery_type !== "manual" && p.supplier_id && p.supplier_external_id) {
      try {
        const { supplierOrder } = await import("@/lib/suppliers/api.server");
        const { supplierPreflight, supplierUnitCost } = await import("@/lib/suppliers/fulfil.server");
        const { data: sup } = await db.from("suppliers").select("*").eq("id", p.supplier_id).maybeSingle();
        if (!sup) autoFailReason = "Supplier record not found";
        else if (!sup.is_enabled) autoFailReason = `Supplier “${sup.name ?? sup.code}” is disabled in admin`;
        else {
          try {
            const { isInsightStore } = await import("@/lib/suppliers/insight.server");
            if (isInsightStore(sup)) {
              const reserved = awaitingRows.find((row: any) => row.product_id === p.id && Number(row.quantity) === Number(l.qty));
              if (reserved) {
                const { data: current, error: readError } = await db.from("orders").select("meta").eq("id", reserved.id).maybeSingle();
                if (readError || !current) throw new Error("Could not read the paid order; no purchase attempted");
                reserved.meta = current.meta ?? {};
                insightReference = reserved.meta.insight_reference ?? `qorix-insight-${reserved.id}`;
                const { error } = await db.from("orders").update({ meta: { ...reserved.meta, insight_reference: insightReference } }).eq("id", reserved.id);
                if (error) throw new Error("Could not save the purchase reference; no purchase attempted");
                reserved.meta = { ...reserved.meta, insight_reference: insightReference };
              } else insightReference = `qorix-${chatId}-${p.id}-${Date.now()}`;
            }
            // Save a fixed request ID on the paid order before buying, so an
            // interrupted purchase is read back later instead of bought twice.
            let botRequestId: string | null = null;
            if (!insightReference) {
              const reserved = awaitingRows.find((row: any) => row.product_id === p.id && Number(row.quantity) === Number(l.qty));
              if (reserved) {
                const { data: current, error: readError } = await db.from("orders").select("meta").eq("id", reserved.id).maybeSingle();
                if (readError || !current) throw new Error("Could not read the paid order; no purchase attempted");
                const currentMeta = (current.meta ?? {}) as Record<string, any>;
                const { botSupplierRequestId } = await import("@/lib/suppliers/bot-attempt");
                botRequestId = typeof currentMeta["supplier_request_id"] === "string" && currentMeta["supplier_request_id"]
                  ? String(currentMeta["supplier_request_id"])
                  : botSupplierRequestId(String(reserved.id));
                const nextMeta = { ...currentMeta, supplier_request_id: botRequestId, supplier_attempt_at: new Date().toISOString() };
                const { error } = await db.from("orders").update({ meta: nextMeta }).eq("id", reserved.id);
                if (error) throw new Error("Could not save the purchase reference; no purchase attempted");
                reserved.meta = nextMeta;
              }
            }
            // Buy against the supplier's live product id (it can rotate between
            // syncs) so a fresh order never hits a dead id.
            let externalId = String(p.supplier_external_id);
            let liveCost: number | undefined;
            try {
              const { refreshLiveStock } = await import("@/lib/suppliers/live-stock.server");
              const live = await refreshLiveStock(String(p.id), 8000);
              if (live) {
                externalId = live.external_id;
                liveCost = live.price;
              }
            } catch {
              /* keep the stored id */
            }
            const supplierCost = await supplierUnitCost(
              String(p.id),
              String(p.supplier_id),
              externalId,
              liveCost,
            );
            // Advisory only — use supplier cost, never the customer selling price.
            const pre = supplierCost ? await supplierPreflight(sup, supplierCost * l.qty) : { ok: true };
            const { supplierOrderWithRetry } = await import("@/lib/suppliers/fulfil.server");
            const res = await supplierOrderWithRetry(
              sup as any,
              externalId,
              l.qty,
              insightReference ?? botRequestId ?? `qorix-${chatId}-${p.id}-${Date.now()}`,
              buyerInputs
                ? { customerInputs: await (await import("@/lib/suppliers/fulfil.server")).supplierCustomerInputs(String(p.supplier_id), externalId, { customer_inputs: buyerInputs }) }
                : undefined,
            );
            supplierRef = res.code ? String(res.code) : null;
            if (res.items.length) {
              deliveredItems = res.items;
              delivered = deliveredItems.join("\n---\n");
              status = "completed";
            } else if (res.pending && res.code) {
              supplierWaiting = { supplierId: String(sup.id), code: String(res.code) };
            } else {
              autoFailReason = `Supplier accepted the order but returned no items${res.code ? ` (ref ${res.code})` : ""}`;
            }
            void pre;
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            autoFailReason = msg;
          }
        }

      } catch (error) {
        autoFailReason = error instanceof Error ? error.message : String(error);
        console.error("Supplier order failed:", error);
      }
    } else if (p.delivery_type === "auto") {
      // Atomic claim: two concurrent orders can never receive the same item.
      const { data: items } = await db.rpc("claim_stock_items", {
        _product_id: p.id,
        _qty: l.qty,
        _sold_to: chatId,
      });
      const claimed = (items ?? []) as any[];
      if (claimed.length >= l.qty) {
        deliveredItems = claimed.map((i: any) => String(i.content));
        delivered = deliveredItems.join("\n---\n");
        status = "completed";
      } else if (claimed.length) {
        // Not enough stock — release what we claimed so it stays sellable.
        await db
          .from("stock_items")
          .update({ is_sold: false, sold_to: null, sold_at: null })
          .in("id", claimed.map((i: any) => i.id));
      }
    }


    // Reuse the "awaiting payment" row created when the gateway link was made,
    // so the order id the buyer already has stays the same after payment.
    const claimIdx = awaitingRows.findIndex(
      (r: any) => r.product_id === p.id && Number(r.quantity) === Number(l.qty),
    );
    const claimRow = claimIdx >= 0 ? awaitingRows.splice(claimIdx, 1)[0] : null;
    const payload = {
      telegram_id: chatId,
      product_id: p.id,
      product_name: p.name,
      quantity: l.qty,
      unit_price: l.unit ?? p.price,
      total: prepaid ? Number(l.order.total) : Math.max(0, Math.round((l.subtotal - share) * 100) / 100),
      status,
      delivery_type: p.delivery_type,
      delivered_content: delivered,
      coupon_code: meta.coupon?.code ?? null,
      discount: prepaid ? Number(l.order.discount || 0) : Math.round(share * 100) / 100,
      ...(prepaid ? { meta: { ...claimRow?.meta, paid: true, awaiting_payment: false, paid_at: new Date().toISOString() } } : {}),
      ...(insightReference || miLines?.length || buyerInputs || p.delivery_type === "manual" || (status !== "completed" && autoFailReason)
        ? {
            meta: {
              ...((claimRow?.meta as any) ?? {}),
              ...(insightReference ? { insight_reference: insightReference } : {}),
              ...(prepaid ? { paid: true, awaiting_payment: false, paid_at: new Date().toISOString() } : {}),
              ...(miLines?.length || p.delivery_type === "manual" ? { manual: true } : {}),
              ...(miLines?.length ? { manual_input: miLines } : {}),
              ...(buyerInputs ? { customer_inputs: buyerInputs } : {}),
              ...(status !== "completed" && autoFailReason
                ? { supplier_error: String(autoFailReason).slice(0, 500), supplier_error_at: new Date().toISOString() }
                : {}),
            },
          }
        : {}),
    };
    const { data: order } = claimRow
      ? await db.from("orders").update(payload).eq("id", claimRow.id).select("*").maybeSingle()
      : await db.from("orders").insert(payload).select("*").maybeSingle();
    if (supplierRef && order?.id) await (db as any).rpc("set_order_supplier_ref", { p_order: order.id, p_ref: supplierRef }).then(() => {}, () => {});


    let waitingSaved = false;
    if (supplierWaiting && order?.id) {
      try {
        const { markSupplierPending } = await import("@/lib/suppliers/pending.server");
        await markSupplierPending(String(order.id), supplierWaiting.supplierId, supplierWaiting.code);
        waitingSaved = true;
      } catch (markError) {
        autoFailReason = markError instanceof Error ? markError.message : String(markError);
      }
    }

    text += `• #${order?.order_no} — ${l.qty}× ${p.name}${status === "completed" ? " ✅" : waitingSaved ? " ⏳ processing" : " ⏳ manual"}\n`;
    if (deliveredItems.length) {
      serialQueue.push({ name: p.name, orderNo: order?.order_no, items: deliveredItems });
    }
    if (waitingSaved) {
      processing++;
    } else if (status !== "completed") {
      pending++;
      if (miCfg?.eta) etaText = miCfg.eta;
      await notifyAdmins(
        `🕐 <b>Manual delivery needed — order #${order?.order_no}</b>\n` +
          `User: <code>${chatId}</code>${user?.username ? ` (@${user.username})` : ""}\n` +
          `${l.qty}× ${p.name}\nPaid: <b>${money(l.subtotal)}</b> via ${methodKey}\n` +
          `Ref: <code>${escapeHtml(reference)}</code>\n` +
          (autoFailReason ? `⚠️ Auto (API) delivery failed: <code>${escapeHtml(autoFailReason)}</code>\n` : "") +
          (miLines?.length ? `\n📋 <b>Customer info</b>\n<pre>${escapeHtml(miLines.join("\n"))}</pre>\n` : "") +
          `\n` +
          (await manualNoteFor(p.id)) +

          `<i>Tap “Deliver now”, then paste ${l.qty} item(s) — one per line, or blocks separated by ---. ` +
          `Each item is sent to this buyer only, numbered “1 of ${l.qty}”, “2 of ${l.qty}”…</i>`,
        order?.id
          ? [
              [{ text: "🔁 Retry API delivery", callback_data: `adm:ar:${order.id}` }],
              [{ text: "🚚 Deliver now", callback_data: `adm:od:${order.id}` }],
              [{ text: "❌ Cancel & refund", callback_data: `adm:oc:${order.id}` }],
              [{ text: "⏳ All pending orders", callback_data: "adm:orders" }],
            ]
          : undefined,
      );
    }
    // A paid order not delivered yet (supplier wait or manual) gets the queued "processing" card instead;
    // its delivered card follows when the supplier completes it.
    if (status === "completed") await announcePurchase(user, p, l.qty);
    else if (!waitingSaved && order?.id) {
      const { enqueueProcessingPost } = await import("@/lib/live-update.server");
      await enqueueProcessingPost(String(order.id));
    }
  }

  // Referral commission is awarded by the database (referral_award) the moment an
  // order row becomes `completed` — one ledger entry per order, with ban checks,
  // min-order / max-commission caps and automatic clawback on refund.
  user = await getUser(chatId);


  if (meta.coupon) {
    const { data: c } = await db.from("coupons").select("id,used_count").eq("code", meta.coupon.code).maybeSingle();
    if (c) await db.from("coupons").update({ used_count: Number(c.used_count) + 1 }).eq("id", c.id);
  }

  await writeCo(chatId, null);
  await writeCart(chatId, []);

  if (serialQueue.length) {
    const totalItems = serialQueue.reduce((a, q) => a + q.items.length, 0);
    text += `\n🎁 <b>${totalItems} item(s) are being sent one by one below.</b>\n`;
    // Register the send as tracked background work: the confirmation is shown
    // first, then flushBackground keeps Cloudflare alive until every credential
    // reaches Telegram. A detached promise was cancelled after the first item.
    defer(async () => {
      const { deliverItemsToChat } = await import("@/lib/bot/deliver-items.server");
      for (const q of serialQueue) {
        await deliverItemsToChat(chatId, q.name, q.items, { orderNo: q.orderNo ?? null });
      }
    });
  }
  if (processing)
    text +=
      `\n⏳ <b>${processing} item(s) are being processed.</b>\n` +
      `You will receive the result here automatically as soon as it is ready. You can check progress with /orders.\n`;
  if (pending)
    text +=
      `\n⏳ <b>${pending} item(s) need manual delivery.</b>\n` +
      `🛠 Admin is processing it manually. You will be notified here when it is done.\n` +
      (etaText ? `⏱ Estimated time: <b>${escapeHtml(etaText)}</b>\n` : "") +
      `You can check progress with /orders.\n`;

  const settingsK = await getSettings();
  const kb: Button[][] = [
    [uiBtn(settingsK, "ord_my", "orders")],
    [uiBtn(settingsK, "ord_shop", "shop:0"), uiBtn(settingsK, "ord_home", "home")],
  ];
  return { text, kb };
}

/** Start a checkout for a single product or the whole cart. */
async function startCheckout(
  chatId: number, items: CartLine[], inputs?: Record<string, string[]>, websiteOwner: number | null = null,
  customerInputs?: Record<string, Record<string, string>>,
) {
  if (!items.length) return null;
  // A product that needs buyer details is never checked out without them:
  // collect them first, then this function runs again with the answers.
  for (const item of items) {
    if (customerInputs?.[item.product_id]) continue;
    if (!(await buyerInputFields(item.product_id)).length) continue;
    const buyer = await getUser(chatId);
    await askBuyerInput(chatId, buyer?.state, item.product_id, Math.max(1, Number(item.qty) || 1), 0, {});
    return null;
  }
  const meta: CoMeta = { items, coupon: null, ...(inputs ? { inputs } : {}), ...(customerInputs ? { customer_inputs: customerInputs } : {}) };
  const { lines, total } = await coTotals(meta, chatId);
  if (!lines.length) return null;
  meta.summary = lines.map((l) => `${l.qty}x ${l.product.name}`).join(", ");
  meta.total = total;
  await writeCo(chatId, meta);
  return await coView(chatId, websiteOwner);
}

const ORDERS_PER_PAGE = 7;
const ORDER_TEXT_LIMIT = 3200;

function orderTimeText(iso: string | null | undefined, settings: Record<string, string>) {
  if (!iso) return "-";
  const tz = orderTimezone(settings["order_timezone"]);
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
      timeZoneName: "short",
    })
      .format(new Date(iso))
      .replace(/,\s(\d)/, " • $1");
  } catch {
    return new Date(iso).toUTCString();
  }
}

/** Every order of this user, newest first (used by the history + detail views). */
async function userOrders(chatId: number) {
  const { data } = await db
    .from("orders")
    .select("*")
    .eq("telegram_id", chatId)
    .order("created_at", { ascending: false })
    .limit(200);
  return (data ?? []) as any[];
}

async function findUserOrder(chatId: number, code: string) {
  const wanted = code.toUpperCase();
  const rows = await userOrders(chatId);
  return rows.find((o) => orderCode(o.id).endsWith(wanted)) ?? null;
}

async function ordersView(chatId: number, page = 0) {
  const settings = await getSettings();
  const rows = await userOrders(chatId);
  const pages = Math.max(1, Math.ceil(rows.length / ORDERS_PER_PAGE));
  const current = Math.min(Math.max(0, page), pages - 1);
  const slice = rows.slice(current * ORDERS_PER_PAGE, current * ORDERS_PER_PAGE + ORDERS_PER_PAGE);

  const head = sectionHead(settings, "orders", `${pageIconHtml(settings, "orders")} <b>M Y   O R D E R S</b>`);
  const banner = bannerImg(sectionBannerUrl(settings, "orders_banner_url"));
  if (!rows.length) {
    return {
      text: `${banner}${head}\n\nYou have no orders yet.`,
      kb: [
        [uiBtn(settings, "ord_refresh", "orders")],
        [uiBtn(settings, "ord_shop", "shop:0"), uiBtn(settings, "ord_home", "home")],
      ] as Button[][],
    };
  }

  const rowsHtml = slice
    .map((o: any) => {
      const status = uiIconHtml(
        settings,
        o.status === "completed" ? "ord_status_done" : o.status === "cancelled" ? "ord_status_cancelled" : "ord_status_pending",
      );
      return (
        `<tr><td><b>#${o.order_no ?? ""}</b> <code>${orderCode(o.id)}</code></td>` +
        `<td>${uiIconHtml(settings, "ord_item")} <b>${escapeHtml(String(o.product_name ?? "-"))}</b> <i>${escapeHtml(orderTimeText(o.created_at, settings))}</i></td>` +
        `<td align="right">${money(o.total)} ×${o.quantity ?? 1}</td>` +
        `<td align="center">${status}</td></tr>`
      );
    })
    .join("");
  const body = `<table bordered striped compact><tr><th>Order</th><th>Product</th><th>Total</th><th>Status</th></tr>${rowsHtml}</table>`;

  const ordStyle = btnColor(settings, "orders");
  const ordPage = btnColor(settings, "pagination");
  const ordNav = btnColor(settings, "nav");
  const kb: Button[][] = slice.map((o: any) => [
    styled(
      {
        text: `${parseIconValue(settings["ui_icon_ord_view"] ?? "", "🔎").glyph} ${uiText(settings, "ord_view")} ${orderCode(o.id)}`.trim(),
        callback_data: `ord:v:${orderCode(o.id).replace("ORD-", "")}`,
      },
      ordStyle,
    ),
  ]);
  const nav: Button[] = [];
  if (current > 0) nav.push(styled(uiBtn(settings, "ord_prev", `ord:p:${current - 1}`), ordPage));
  nav.push(styled({ text: `${current + 1}/${pages}`, callback_data: `ord:p:${current}` }, ordPage));
  if (current < pages - 1) nav.push(styled(uiBtn(settings, "ord_next", `ord:p:${current + 1}`), ordPage));
  kb.push(nav);
  kb.push([
    styled(uiBtn(settings, "ord_refresh", `ord:p:${current}`), ordNav),
    styled(uiBtn(settings, "ord_home", "home"), ordNav),
  ]);

  return {
    text:
      banner + `${head}\n${body}` +
      `<i>${escapeHtml(uiText(settings, "ord_tap_hint"))}</i>`,
    kb,
  };
}

/** One order with its credentials + download buttons. */
async function orderDetailView(chatId: number, code: string) {
  const settings = await getSettings();
  const o = await findUserOrder(chatId, code);
  if (!o) {
    return {
      text: `${uiIconHtml(settings, "ord_notfound")} ${escapeHtml(uiText(settings, "ord_notfound"))}`,
      kb: [[uiBtn(settings, "ord_back_list", "orders")]] as Button[][],
    };
  }
  const items = credentialItems(o.delivered_content);
  const shortCode = orderCode(o.id).replace("ORD-", "");

  let text =
    `${uiIconHtml(settings, "ord_detail_title")} <b>${escapeHtml(uiText(settings, "ord_detail_title"))}</b>\n\n` +
    (o.status === "completed"
      ? `<i>${escapeHtml(uiText(settings, "ord_done"))}</i>\n`
      : o.status === "cancelled"
        ? `${uiIconHtml(settings, "ord_cancelled")} <i>${escapeHtml(uiText(settings, "ord_cancelled"))}</i>\n`
        : `<i>${escapeHtml(uiText(settings, "ord_pending"))}</i>\n`) +
    `──────────────\n` +
    `${uiIconHtml(settings, "ord_id")} <b>${escapeHtml(uiText(settings, "ord_id"))}:</b> <code>${orderCode(o.id)}</code>\n` +
    `${uiIconHtml(settings, "ord_time")} <b>${escapeHtml(uiText(settings, "ord_time"))}:</b> ${escapeHtml(orderTimeText(o.created_at, settings))}\n` +
    `${uiIconHtml(settings, "ord_product")} <b>${escapeHtml(uiText(settings, "ord_product"))}:</b> ${escapeHtml(String(o.product_name ?? "-"))}\n` +
    `${uiIconHtml(settings, "ord_price")} <b>${escapeHtml(uiText(settings, "ord_price"))}:</b> ${money(o.total)} • Qty ×${o.quantity ?? 1}\n` +
    `──────────────\n`;

  if (!items.length) {
    text += `\n${uiIconHtml(settings, "ord_nocreds")} <i>${escapeHtml(uiText(settings, "ord_nocreds"))}</i>`;
  } else {
    const full =
      "\n" +
      items
        .map(
          (it, i) =>
            `${uiIconHtml(settings, "ord_cred")} <b>${escapeHtml(uiText(settings, "ord_cred"))} ${i + 1}</b>\n<code>${escapeHtml(it)}</code>`,
        )
        .join("\n\n") +
      `\n\n${uiIconHtml(settings, "ord_copy_hint")} <i>${escapeHtml(uiText(settings, "ord_copy_hint"))}</i>`;
    text +=
      text.length + full.length <= ORDER_TEXT_LIMIT
        ? full
        : `\n${uiIconHtml(settings, "ord_creds_count")} <b>${items.length}</b> ${escapeHtml(uiText(settings, "ord_creds_count"))}\n──────────────\n` +
          `${uiIconHtml(settings, "ord_dl_hint")} <i>${escapeHtml(uiText(settings, "ord_dl_hint"))}</i>`;
  }

  const kb: Button[][] = [];
  if (o.status === "preorder") {
    text +=
      `\n🕒 <b>Pre-order in queue</b>\n<i>You will receive it automatically as soon as stock arrives — earlier pre-orders are delivered first.</i>\n` +
      `<i>Changed your mind? Cancel any time and the full amount returns to your wallet.</i>`;
    kb.push([{ text: "❌ Cancel pre-order & refund", callback_data: `pox:${shortCode}`, style: "danger" }]);
  }
  if (items.length) {
    kb.push([uiBtn(settings, "ord_download", `ord:dl:${shortCode}:full`)]);
    kb.push([uiBtn(settings, "ord_plain", `ord:dl:${shortCode}:plain`)]);
  }
  if (o.product_id) kb.push([uiBtn(settings, "ord_reorder", `p:${o.product_id}`)]);
  kb.push([uiBtn(settings, "ord_back_list", "orders")]);
  return { text, kb };
}

/** Send the order credentials as a downloadable .txt document. */
async function sendOrderFile(chatId: number, code: string, kind: "full" | "plain") {
  const settings = await getSettings();
  const o = await findUserOrder(chatId, code);
  if (!o) return;
  if (!credentialItems(o.delivered_content).length) {
    await say(chatId, "⚠️ This order has no credentials to download yet.", [
      [uiBtn(settings, "ord_back_list", "orders")],
    ]);
    return;
  }
  const brand = String(settings["bot_name"] || "QORIX").trim() || "QORIX";
  const body = kind === "plain" ? orderPlainText(o) : orderFileText(o, brand);
  const filename = orderFileName(o, kind);
  const caption = `<code>${orderCode(o.id)}</code> \u00b7 ${
    kind === "plain" ? "plain credentials" : `${credentialItems(o.delivered_content).length} items`
  }`;
  const back: Button[][] = [[uiBtn(settings, "ord_back_list", "orders")]];

  // Upload the file itself so no download URL is ever shown to the user.
  let res = await sendDocumentUpload(chatId, filename, body, caption, back);
  if (res?.ok === false) {
    const token = signOrderToken(o.id, kind);
    if (token) {
      const url = `${siteUrl(settings)}/api/public/order-file/${token}/${filename}`;
      res = await sendDocument(chatId, url, caption, back);
    }
  }
  if (res?.ok === false) {
    await say(chatId, "\u26a0\ufe0f Could not build your file right now. Please try again in a moment.", back);
  }
}


/** Subscribe / unsubscribe the user to a product restock alert. */
async function toggleStockAlert(chatId: number, productId: string) {
  const settings = await getSettings();
  const existing = await db
    .from("stock_alerts")
    .select("id")
    .eq("product_id", productId)
    .eq("telegram_id", chatId)
    .is("notified_at", null)
    .maybeSingle();
  if (existing.data) {
    await db.from("stock_alerts").delete().eq("id", existing.data.id);
    return `${uiIconHtml(settings, "prod_notify_off_msg")} ${escapeHtml(uiText(settings, "prod_notify_off_msg"))}`;
  }
  const { error } = await db
    .from("stock_alerts")
    .upsert({ product_id: productId, telegram_id: chatId, notified_at: null }, { onConflict: "product_id,telegram_id" });
  if (error) return `\u26a0\ufe0f ${escapeHtml(error.message)}`;
  return `${uiIconHtml(settings, "prod_notify_on_msg")} ${escapeHtml(uiText(settings, "prod_notify_on_msg"))}`;
}

/** Tell every waiting user that a product is back in stock. */
export async function notifyRestock(
  productId: string,
  addedQty = 0,
  delivery?: CardDelivery,
) {
    const { data: p } = await db.from("products").select("*").eq("id", productId).maybeSingle();
    if (!p) throw new Error("Linked product no longer exists");
    // Products disabled directly or through their supplier never send customer alerts.
    if (p.is_active === false) return;
    const { supplierProductEnabled } = await import("@/lib/suppliers/visibility-guard.server");
    if (!(await supplierProductEnabled(db, p))) return;
    const settings = await getSettings();

    // Public channel post — runs even when nobody subscribed to the alert.
    const { count: freeCount } = await db
      .from("stock_items")
      .select("id", { count: "exact", head: true })
      .eq("product_id", productId)
      .eq("is_sold", false);
    const available = p.supplier_id ? Number(p.supplier_stock ?? 0) : (freeCount ?? 0);
    const { data: subs } = await db
      .from("stock_alerts")
      .select("id,telegram_id")
      .eq("product_id", productId)
      .is("notified_at", null);

    // Channel post + DM to every bot user (subscribers get their own card below).
    const skipDm = delivery ? new Set<number>() : new Set<number>((subs ?? []).map((s: any) => Number(s.telegram_id)));
    const broadcast = await announceRestock(p, addedQty, available, skipDm, delivery);

    if (delivery) {
      // The per-customer sender marks subscriptions only after actual delivery.
      return broadcast;
    }

    if (!subs?.length) return 0;

    const text =
      `${uiIconHtml(settings, "prod_restock")} <b>${escapeHtml(uiText(settings, "prod_restock"))}</b>\n\n` +
      `${productIconHtml(p)} <b>${escapeHtml(p.name)}</b>\n${escapeHtml(uiText(settings, "prod_price"))}: <b>${money(p.price)}</b>`;
    const kb: Button[][] = [[uiBtn(settings, "prod_restock_view", `p:${p.id}`)]];
    for (const s of subs) {
      try {
        await sendMessage(s.telegram_id, text, kb);
      } catch {
        /* ignore blocked users */
      }
    }
    await db
      .from("stock_alerts")
      .update({ notified_at: new Date().toISOString() })
      .in("id", subs.map((s: any) => s.id));
    return subs.length;
}

function escapeHtml(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

async function handleCallback(cq: any) {
  const chatId = cq.message?.chat?.id as number;
  const messageId = cq.message?.message_id as number;
  let data: string = cq.data ?? "";
  // Fire the spinner-stopping ack without waiting for Telegram's round trip.
  defer(() => answerCallback(cq.id));
  if (!chatId) return;
  const websiteOwner = cq.message?.chat?.type === "private" && cq.from?.id === chatId ? chatId : null;
  const user = await upsertUser(cq.from);
  if (!user || user.is_banned) return;

  // Banner (photo) messages can't be edited into text — renderText replaces them.
  const fromMedia = Boolean(
    cq.message?.photo || cq.message?.video || cq.message?.animation || cq.message?.document,
  );
  const edit = async (text: string, kb?: Button[][]) => {
    await renderText(chatId, messageId, text, kb, fromMedia);
  };

  if (data.startsWith("ven:")) {
    if (websiteOwner !== chatId) return;
    try {
      const v = await vendorInteraction(chatId, (user.state ?? {}) as Record<string, unknown>, data.slice(4));
      await setState(chatId, v.state);
      await edit(v.text, v.kb);
    } catch (e) {
      await edit(escapeHtml(e instanceof Error ? e.message : "Could not save application. Please try again."), [[{text:"Vendor Application",callback_data:"ven:open",style:"primary"},{text:"Cancel",callback_data:"ven:cancel",style:"danger"}]]);
    }
    return;
  }

  if (data === "jg:v") {
    const s = await getSettings();
    const missing = joinGateOn(s) ? await missingJoins(chatId, s) : [];
    if (missing.length) {
      const gv = joinGateView(s, missing);
      await edit(
        `❌ <b>Not verified yet.</b>\nStill to join: ${missing.map((c) => escapeHtml(c.label)).join(", ")}\n\n${gv.text}`,
        gv.kb,
      );
      return;
    }
    const okUser = await getUser(chatId);
    await edit(`${joinSuccessText(s)}\n\n${await homeText(okUser)}`, await homeKeyboard(s, websiteOwner, okUser));
    return;
  }

  // Every other action stays locked until the community gate is satisfied.
  {
    const s = await getSettings();
    if (joinGateOn(s) && !(await isAdmin(chatId, s))) {
      const missing = await missingJoins(chatId, s);
      if (missing.length) {
        const gv = joinGateView(s, missing);
        await edit(gv.text, gv.kb);
        return;
      }
    }
  }


  if (data === "home") {
    // `user` was just loaded by upsertUser — no second read needed.
    const s = await getSettings();
    await edit(await homeText(user), await homeKeyboard(s, websiteOwner, user));
    return;
  }

  if (data === "api" || data.startsWith("api:")) {
    await handleApiCallback(chatId, data, user, edit);
    return;
  }

  if (data.startsWith("adm:pe:")) {
    await handleProductEditCallback(chatId, data, user.state ?? {}, edit);
    return;
  }

  if (data === "adm:joinemo" || data.startsWith("adm:je:")) {
    await handleJoinEmojiCallback(chatId, data, user.state ?? {}, edit);
    return;
  }

  if (data === "adm:liveemo" || data.startsWith("adm:le:")) {
    await handleLiveEmojiCallback(chatId, data, user.state ?? {}, edit);
    return;
  }

  if (data === "adm:apiicons" || data.startsWith("adm:qi:")) {
    await handleApiIconCallback(chatId, data, user.state ?? {}, edit);
    return;
  }

  if (data === "freebies") {
    const view = await freebiesView();
    await edit(view.text, view.kb);
    return;
  }

  if (data === "vault") {
    const view = await vaultView(chatId);
    await edit(view.text, view.kb);
    return;
  }

  if (data === "flash") {
    const view = await flashView(chatId);
    await edit(view.text, view.kb);
    return;
  }

  if (data.startsWith("shop:")) {
    const page = Number(data.split(":")[1] || 0);
    const view = await shopView(page, chatId);
    await edit(view.text, view.kb);
    return;
  }

  if (data.startsWith("cat:")) {
    const [, id, pg] = data.split(":");
    const view = await allProductsView(Number(pg || 0), id || "all", chatId);
    await edit(view.text, view.kb);
    return;
  }

  if (data.startsWith("p:")) {
    defer(() => awardReferralCredit(user));
    const view = await productView(data.slice(2), chatId, websiteOwner);
    if (!view) return;
    await showView(chatId, messageId, view, fromMedia);
    return;
  }


  if (data.startsWith("notify:")) {
    const productId = data.slice("notify:".length);
    const view = await productView(productId, chatId, websiteOwner);
    if (!view) return;
    const msg = await toggleStockAlert(chatId, productId);
    await say(chatId, msg);
    await showView(chatId, messageId, view, fromMedia);
    return;
  }

  if (data.startsWith("qty:")) {
    const productId = data.split(":")[1]!;
    const pv = await productView(productId, chatId);
    if (!pv) return;
    const miCfg = await manualInputFor(productId);
    if (miCfg.kind !== "none" && miCfg.qty_per_line) {
      const { data: mp } = await db.from("products").select("delivery_type").eq("id", productId).maybeSingle();
      if (mp?.delivery_type === "manual") {
        await askManualInput(chatId, user.state, productId, null);
        return;
      }
    }
    const qs = await getSettings();
    const qtyStyle: ButtonStyle = "primary";
    const selectedQuantity = websiteQuantity((await readCo(chatId))?.items.find(item => item.product_id === productId)?.qty);
    const quantityDestination = telegramWebsiteDestination(`${await productWebsiteDestination(productId)}?stage=quantity&qty=${selectedQuantity}`);
    const kb: Button[][] = [
      await websiteButtonRow(qs, websiteOwner, quantityDestination),
      [1, 2, 3].map((n) => styled({ text: `${n}×`, callback_data: `buy:${productId}:${n}` }, qtyStyle)),
      [5, 10].map((n) => styled({ text: `${n}×`, callback_data: `buy:${productId}:${n}` }, qtyStyle)),
      [styled(uiBtn(qs, "qty_custom", `cq:${productId}`), qtyStyle)],
      [
        styled(uiBtn(qs, "qty_add1", `cadd:${productId}:1`), qtyStyle),
        styled(uiBtn(qs, "qty_add5", `cadd:${productId}:5`), qtyStyle),
      ],
      [uiBtn(qs, "qty_back", `p:${productId}`)],
    ];

    const qtyHead = `${uiIconHtml(qs, "qty_title")} <b>${escapeHtml(uiText(qs, "qty_title"))}</b>`;
    const head = `${qtyHead}\n──────────────\n${pv.product.name}\nPrice: <b>${money(pv.product.price)}</b>\n\n<i>Choose how many you want — payment options come next.</i>`;
    await edit(head, kb);
    return;
  }

  if (data === "cart") {
    const fresh = await getUser(chatId);
    const view = await cartView(fresh);
    await edit(view.text, view.kb);
    return;
  }

  if (
    data.startsWith("cadd:") ||
    data.startsWith("cinc:") ||
    data.startsWith("cdec:") ||
    data.startsWith("crm:")
  ) {
    const [op, productId, n] = data.split(":");
    const fresh = await getUser(chatId);
    const cart = readCart(fresh);
    const idx = cart.findIndex((l) => l.product_id === productId);
    if (op === "crm") {
      if (idx >= 0) cart.splice(idx, 1);
    } else if (op === "cdec") {
      if (idx >= 0) {
        cart[idx]!.qty -= 1;
        if (cart[idx]!.qty < 1) cart.splice(idx, 1);
      }
    } else {
      // Products that need buyer details (email etc.) must go through Buy, not the cart.
      const cartMi = await manualInputFor(productId!);
      if (cartMi.kind !== "none" || (await buyerInputFields(productId!)).length) {
        await edit(
          "ℹ️ This product needs your details (for example an email) before payment, so it can't be added to the cart. Please open the product and tap <b>Buy</b>.",
          [[{ text: "⬅️ Back", callback_data: `p:${productId}` }]],
        );
        return;
      }
      const add = op === "cadd" ? Math.max(1, Number(n) || 1) : 1;
      if (idx >= 0) cart[idx]!.qty = Math.min(999, cart[idx]!.qty + add);
      else cart.push({ product_id: productId!, qty: add });
    }
    await writeCart(chatId, cart);
    const updated = await getUser(chatId);
    const view = await cartView(updated);
    await edit(view.text, view.kb);
    return;
  }

  if (data === "cclear") {
    await writeCart(chatId, []);
    const updated = await getUser(chatId);
    const view = await cartView(updated);
    await edit(view.text, view.kb);
    return;
  }

  if (data === "cchk" || data === "cgo") {
    const fresh = await getUser(chatId);
    const cart = readCart(fresh);
    const view = (await startCheckout(chatId, cart, undefined, websiteOwner)) ?? (await cartView(fresh));
    await edit(view.text, view.kb);
    return;
  }

  if (data === "co") {
    const view = await coView(chatId, websiteOwner);
    await edit(view.text, view.kb);
    return;
  }

  if (data === "cocpn") {
    await setState(chatId, { ...(user.state ?? {}), awaiting: "coupon" });
    await edit(uiTag(await getSettings(), "com_coupon_ask"), [[uiBtn(await getSettings(), "com_back", "co")]]);
    return;
  }

  if (data === "cocrm") {
    const meta = await readCo(chatId);
    if (meta) {
      meta.coupon = null;
      await writeCo(chatId, meta);
    }
    const view = await coView(chatId, websiteOwner);
    await edit(view.text, view.kb);
    return;
  }

  if (data === "copay") {
    const view = await coPayView(chatId, websiteOwner);
    await edit(view.text, view.kb);
    return;
  }

  if (data.startsWith("copm:")) {
    const method = data.slice(5);
    const meta = await readCo(chatId);
    if (!meta) {
      const view = await coView(chatId, websiteOwner);
      await edit(view.text, view.kb);
      return;
    }
    const { total, lines: currentLines } = await coTotals(meta, chatId);
    if (currentLines.length !== meta.items.length) {
      await edit("⚠️ A product in this checkout is currently unavailable. Nothing was charged. Please start a new checkout.", [[uiBtn(await getSettings(), "com_shop", "shop:0")]]);
      return;
    }

    if (method === "balance") {
      const fresh = await getUser(chatId);
      if (Number(fresh.balance) < total) {
        await edit(`❌ Not enough balance (${money(fresh.balance)}). Choose another payment method.`, [
          [{ text: "⬅️ Back", callback_data: "copay" }],
        ]);
        return;
      }
      const res = await fulfillCheckout(chatId, meta, "balance", "wallet");
      await edit(res.text, res.kb);
      return;
    }

    if (method === "stars") {
      const { lines } = await coTotals(meta, chatId);
      const stockProblems = await checkoutStockIssues(lines);
      if (stockProblems.length) {
        await edit(`⚠️ <b>Out of stock</b>\n${stockProblems.join("\n")}\nNothing was charged.`, [[{ text: "⬅️ Back", callback_data: "copay" }]]);
        return;
      }
      const r = await startStarsPayment(chatId, total, gatewayCheckoutSnapshot(meta, total));
      if ("error" in r) { await edit(`❌ ${escapeHtml(r.error)}`, [[{ text: "⬅️ Back", callback_data: "copay" }]]); return; }
      const orders = await createAwaitingOrders(chatId, meta, String(r.row.id), "stars");
      await edit(awaitingOrderNote(orders) + `\n⭐ Pay <b>${r.stars} Stars</b> with the invoice below. Delivery is automatic after payment.`, [[{ text: "⬅️ Back", callback_data: "copay" }]]);
      return;
    }

    if (method === "oxapay") {
      const { lines } = await coTotals(meta, chatId);
      const stockProblems = await checkoutStockIssues(lines);
      if (stockProblems.length) {
        await edit(`⚠️ <b>Out of stock</b>\n${stockProblems.join("\n")}\nNothing was charged.`, [
          [{ text: "⬅️ Back", callback_data: "copay" }],
        ]);
        return;
      }
      const r = await startOxapayDeposit(chatId, total, { ...meta, total });
      if ("error" in r) {
        await edit(r.error.startsWith("ℹ️") ? r.error : `❌ ${escapeHtml(r.error)}`, [[{ text: "⬅️ Back", callback_data: "copay" }]]);
        return;
      }
      const orders = await createAwaitingOrders(chatId, meta, String(r.row.id), "oxapay");
      await edit(awaitingOrderNote(orders) + r.text, r.kb);
      return;
    }

    if (method === "eps_mfs" || method === "eps_card") {
      const channel: EpsChannel = method === "eps_card" ? "card" : "mfs";
      const er = await startEpsDeposit(chatId, channel, total, gatewayCheckoutSnapshot(meta, total));
      if ("error" in er && er.error) {
        await edit(`❌ ${escapeHtml(er.error)}`, [[{ text: "⬅️ Back", callback_data: "copay" }]]);
        return;
      }
      const es = await getSettings();
      const ev = epsView((er as any).row, es);
      const epsOrders = await createAwaitingOrders(chatId, meta, String((er as any).row.id), `eps_${channel}`);
      await edit(
        `${uiIconHtml(es, "dep_order_tag")} <b>${escapeHtml(uiText(es, "dep_order_tag"))}:</b> ${escapeHtml(meta.summary ?? "")}\n` +
          awaitingOrderNote(epsOrders) +
          `\n${ev.text}`,
        ev.kb,
      );
      return;
    }

    const kind = method === "chain_trc20" || method === "chain_bep20" ? method : method === "bybit" ? "bybit" : method === "payid" ? "payid" : "crypto";

    const network = method === "payid" ? undefined : method;
    const r = await startBinanceDeposit(chatId, kind as any, total, network, gatewayCheckoutSnapshot(meta, total));
    if ("error" in r && r.error) {
      await edit(`❌ ${escapeHtml(r.error)}`, [[{ text: "⬅️ Back", callback_data: "copay" }]]);
      return;
    }
    const s2 = await getSettings();
    const view = binanceView((r as any).row, s2);
    const binOrders = await createAwaitingOrders(chatId, meta, String((r as any).row.id), kind);
    await edit(
      `${uiIconHtml(s2, "dep_order_tag")} <b>${escapeHtml(uiText(s2, "dep_order_tag"))}:</b> ${escapeHtml(meta.summary ?? "")}\n` +
        awaitingOrderNote(binOrders) +
        `\n${view.text}`,
      view.kb,
    );

    return;
  }

  if (data === "orders" || data.startsWith("ord:p:")) {
    const page = data.startsWith("ord:p:") ? Number(data.split(":")[2] || 0) : 0;
    const view = await ordersView(chatId, page);
    await edit(view.text, view.kb);
    return;
  }

  if (data.startsWith("ord:v:")) {
    const view = await orderDetailView(chatId, data.slice(6));
    await edit(view.text, view.kb);
    return;
  }

  if (data.startsWith("ord:dl:")) {
    const [, , code, kind] = data.split(":");
    await sendOrderFile(chatId, String(code), kind === "plain" ? "plain" : "full");
    return;
  }

  if (data.startsWith("cq:")) {
    await setState(chatId, { ...(user.state ?? {}), awaiting: "custom_qty", product_id: data.slice(3) });
    await say(chatId, "✏️ Send the quantity you want to buy.");
    return;
  }

  if (data.startsWith("po:") || data.startsWith("pob:") || data.startsWith("poc:")) {
    const [kind, productId, n] = data.split(":");
    const { data: p } = await db.from("products").select("*").eq("id", productId!).maybeSingle();
    const s = await getSettings();
    if (!p || p.is_active === false || p.owner_reseller_id || !p.preorder_enabled) {
      await edit("⚠️ Pre-order is not available for this product right now.", [[uiBtn(s, "com_shop", "shop:0")]]);
      return;
    }
    const { supplierProductEnabled } = await import("@/lib/suppliers/visibility-guard.server");
    if (!(await supplierProductEnabled(db, p))) {
      await edit("⚠️ Pre-order is not available for this product right now.", [[uiBtn(s, "com_shop", "shop:0")]]);
      return;
    }
    const { preorderUnitPrice, PREORDER_STATUS } = await import("@/lib/bot/preorder.server");
    const pct = Number(p.preorder_percent ?? 5);
    const unit = preorderUnitPrice(Number(p.price), pct);
    if (kind === "po") {
      await edit(
        `🕒 <b>Pre-order — ${escapeHtml(p.name)}</b>\n──────────────\n` +
          `Price: <s>${money(p.price)}</s> → <b>${money(unit)}</b> each (+${pct}% pre-order)\n\n` +
          `<i>Paid from your wallet now. When stock arrives you get it automatically — earlier pre-orders are delivered first. Cancel any time for a full wallet refund.</i>\n\nHow many?`,
        [
          [1, 2, 3].map((q) => ({ text: `${q}×`, callback_data: `pob:${p.id}:${q}` })),
          [5, 10].map((q) => ({ text: `${q}×`, callback_data: `pob:${p.id}:${q}` })),
          [uiBtn(s, "com_back", `p:${p.id}`)],
        ],
      );
      return;
    }
    const qty = Math.min(100, Math.max(1, Number(n) || 1));
    const total = Math.round(unit * qty * 100) / 100;
    if (kind === "pob") {
      const fresh = await getUser(chatId);
      const bal = Number(fresh?.balance ?? 0);
      const enough = bal >= total;
      await edit(
        `🕒 <b>Confirm pre-order</b>\n──────────────\n${qty}× ${escapeHtml(p.name)}\nTotal: <b>${money(total)}</b>\nWallet balance: <b>${money(bal)}</b>\n\n` +
          (enough ? `<i>Tap confirm to pay from your wallet.</i>` : `⚠️ Not enough balance. Please add funds first.`),
        [
          enough
            ? [{ text: `✅ Confirm & pay ${money(total)}`, callback_data: `poc:${p.id}:${qty}`, style: "success" }]
            : [uiBtn(s, "com_wallet", "wallet")],
          [uiBtn(s, "com_back", `po:${p.id}`)],
        ],
      );
      return;
    }
    const reference = `preorder:${chatId}:${p.id}:${Date.now()}`;
    const { data: charged, error: chargeError } = await db.rpc("bot_user_debit", {
      _telegram_id: chatId,
      _amount: total,
      _method: "wallet",
      _reference: reference,
      _note: `Pre-order ${qty}x ${p.name}`,
    });
    if (chargeError || !charged || (charged as any).ok === false) {
      await edit(`❌ We could not charge this pre-order (insufficient balance). Nothing was taken.`, [[uiBtn(s, "com_wallet", "wallet")]]);
      return;
    }
    const { data: order } = await db
      .from("orders")
      .insert({
        telegram_id: chatId,
        product_id: p.id,
        product_name: p.name,
        quantity: qty,
        unit_price: unit,
        total,
        status: PREORDER_STATUS,
        delivery_type: p.delivery_type,
        payment_method: "wallet",
        meta: { preorder: true, preorder_percent: pct, base_price: Number(p.price), reference },
      })
      .select("*")
      .maybeSingle();
    const { count: ahead } = await db
      .from("orders")
      .select("id", { count: "exact", head: true })
      .eq("product_id", p.id)
      .eq("status", PREORDER_STATUS)
      .lt("created_at", order?.created_at ?? new Date().toISOString());
    await notifyAdmins(`🕒 <b>New pre-order #${order?.order_no}</b>\nUser: <code>${chatId}</code>\n${qty}× ${escapeHtml(p.name)} — ${money(total)}`).catch(() => {});
    await edit(
      `✅ <b>Pre-order placed — #${order?.order_no}</b>\n──────────────\n${qty}× ${escapeHtml(p.name)}\nPaid: <b>${money(total)}</b>\nQueue position: <b>${Number(ahead ?? 0) + 1}</b>\n\n` +
        `<i>You will receive it here automatically as soon as stock arrives. You can cancel from My Orders for a full wallet refund.</i>`,
      [[uiBtn(s, "ord_my", "orders")], [uiBtn(s, "ord_home", "home")]],
    );
    // Stock may already be back (e.g. a supplier refill) — try right away.
    defer(async () => {
      const { fulfillPreorders } = await import("@/lib/bot/preorder.server");
      await fulfillPreorders(p.id);
    });
    return;
  }

  if (data.startsWith("pox:")) {
    const s = await getSettings();
    const o = await findUserOrder(chatId, data.slice(4));
    const { cancelPreorder } = await import("@/lib/bot/preorder.server");
    const r = o ? await cancelPreorder(chatId, o.id) : { ok: false as const };
    await edit(
      r.ok
        ? `✅ Pre-order cancelled. <b>${money((r as any).amount)}</b> has been returned to your wallet.`
        : `⚠️ This pre-order can no longer be cancelled (it may already be delivered).`,
      [[uiBtn(s, "ord_my", "orders")], [uiBtn(s, "com_wallet", "wallet")]],
    );
    return;
  }

  if (data.startsWith("buy:")) {
    const [, productId, n] = data.split(":");
    if (!productId) return;
    const bq = Math.max(1, Number(n) || 1);
    const bCfg = await manualInputFor(productId);
    if (bCfg.kind !== "none") {
      const { data: mp } = await db.from("products").select("delivery_type").eq("id", productId).maybeSingle();
      if (mp?.delivery_type === "manual") {
        await askManualInput(chatId, user.state, productId, bq);
        return;
      }
    }
    const view = await startCheckout(chatId, [{ product_id: productId, qty: bq }], undefined, websiteOwner);
    if (view) await edit(view.text, view.kb);
    return;
  }


  if (data === "wallet") {
    const fresh = await getUser(chatId);
    const view = await walletView(fresh, websiteOwner);
    await edit(view.text, view.kb);
    return;
  }

  if (data === "dep:eps:mfs" || data === "dep:eps:card") {
    const channel: EpsChannel = data.endsWith("card") ? "card" : "mfs";
    const { s, cfg } = await epsCfg();
    if (!cfg.enabled) {
      await edit("⚠️ Card / mobile banking deposits are currently disabled. Please use another method.", [
        [{ text: "⬅️ Wallet", callback_data: "wallet" }],
      ]);
      return;
    }
    await setState(chatId, { ...(user.state ?? {}), awaiting: "eps_amount", eps_channel: channel });
    const head =
      channel === "mfs"
        ? `${mfsIconsHtml(s)} <b>${escapeHtml(EPS_CHANNEL_LABEL.mfs)}</b>`
        : `${cardIconsHtml(s)} <b>${escapeHtml(EPS_CHANNEL_LABEL.card)}</b>`;
    await edit(
      `${head}\n\nHow much do you want to add? Reply with the amount in <b>USD</b>, e.g. <code>5</code>.\n` +
        `<i>Rate: 1 USD = ${cfg.rate} BDT</i>`,
      [[uiBtn(s, "com_back", "wallet")]],
    );
    return;
  }

  if (data === "dep:oxapay") {
    const { oxapaySettings } = await import("@/lib/oxapay-settle.server");
    const s = { ...(await getSettings()), ...(await oxapaySettings()) };
    const { oxapayEnabled } = await import("@/lib/oxapay.server");
    if (!oxapayEnabled(s)) {
      await edit("⚠️ Crypto (OxaPay) deposits are currently disabled. Please use another method.", [
        [{ text: "⬅️ Wallet", callback_data: "wallet" }],
      ]);
      return;
    }
    await setState(chatId, { ...(user.state ?? {}), awaiting: "oxa_amount" });
    await edit(
      `${uiIconHtml(s, "wal_oxapay")} <b>${escapeHtml(uiText(s, "wal_oxapay"))}</b>\n\nPay with USDT, BTC, LTC, TRX and other coins on the secure OxaPay page.\n\nHow much do you want to add? Reply with the amount in <b>USD</b>, e.g. <code>5</code>.`,
      [[uiBtn(s, "com_back", "wallet")]],
    );
    return;
  }

  if (data.startsWith("oxachk:")) {
    const r = await verifyOxapayDeposit(chatId, data.slice(7));
    await edit(r.message, r.keyboard);
    return;
  }

  if (data.startsWith("epschk:")) {
    const r = await verifyEpsDeposit(chatId, data.slice(7));
    await edit(r.message, r.keyboard);
    return;
  }

  if (data === "dep:stars") {
    const ss = await getSettings();
    if (!starsEnabled(ss)) { await edit("Telegram Stars is currently unavailable.", [[uiBtn(ss, "com_wallet", "wallet")]]); return; }
    await setState(chatId, { ...(user.state ?? {}), awaiting: "stars_amount" });
    await edit(`<b>⭐ Telegram Stars</b>\n\nHow many <b>USD</b> do you want to add? Reply with the amount, e.g. <code>1</code> or <code>0.5</code>.\n<i>Rate: $1 = ${starsPerUsd(ss)} Stars (rounded up, minimum 1 Star).</i>`, [[changeGatewayButton(ss), uiBtn(ss, "com_wallet", "wallet")]]);
    return;
  }

  if (data === "dep:bybit") {
    if (!bybitEnabled(await bybitSettings())) {
      await edit("Bybit Pay is currently unavailable.", [[uiBtn(await getSettings(), "com_wallet", "wallet")]]);
      return;
    }
    await setState(chatId, { ...(user.state ?? {}), awaiting: "bin_amount", bin_kind: "bybit" });
    await edit(`<b>Bybit Pay</b>\n\n${depositAmountPrompt(await getSettings())}`, [[changeGatewayButton(await getSettings()), uiBtn(await getSettings(), "com_wallet", "wallet")]]);
    return;
  }

  if (data === "dep:chain_trc20" || data === "dep:chain_bep20") {
    const kind = data.slice(4);
    const gateway = (await blockchainGateways()).find(g => `chain_${g.network}` === kind);
    if (!gateway?.enabled || !gateway.verified) { await edit("This blockchain payment is unavailable.", [[uiBtn(await getSettings(), "com_wallet", "wallet")]]); return; }
    await setState(chatId, { ...(user.state ?? {}), awaiting: "bin_amount", bin_kind: kind });
    await edit(`<b>USDT · ${gateway.network.toUpperCase()}</b>\n\n${depositAmountPrompt(await getSettings())}`, [[changeGatewayButton(await getSettings()), uiBtn(await getSettings(), "com_wallet", "wallet")]]);
    return;
  }

  if (data === "dep:binance") {

    const cfg = await binanceConfig();
    if (!cfg.active || !cfg.payid) {
      await edit("⚠️ Binance deposits are currently disabled. Please use another method.", [
        [{ text: "⬅️ Wallet", callback_data: "wallet" }],
      ]);
      return;
    }
    if (!cfg.live) {
      await setState(chatId, { ...(user.state ?? {}), awaiting: "deposit_amount", method: "Binance Pay" });
      await edit(
        `🪙 <b>Binance Pay (manual)</b>\n\nSend your payment to Pay ID:\n<code>${cfg.payAddress || "Not configured — contact support."}</code>\n\nThen reply with the <b>amount</b> you sent.`,
        [[{ text: "⬅️ Back", callback_data: "wallet" }]],
      );
      return;
    }
    await setState(chatId, { ...(user.state ?? {}), awaiting: "bin_amount", bin_kind: "payid" });
    await edit(
      `${uiIconHtml(await getSettings(), "dep_binance_title")} <b>${escapeHtml(uiText(await getSettings(), "dep_binance_title"))}</b>\n\n${depositAmountPrompt(await getSettings())}`,
      [[changeGatewayButton(await getSettings()), uiBtn(await getSettings(), "com_back", "wallet")]],
    );
    return;
  }

  if (data === "dep:usdt") {
    const cfg = await binanceConfig();
    if (!cfg.active || !cfg.crypto || !cfg.live) {
      await edit("⚠️ Crypto deposits are currently disabled. Please use another method.", [
        [{ text: "⬅️ Wallet", callback_data: "wallet" }],
      ]);
      return;
    }
    const us = await getSettings();
    await edit(
      `${uiIconHtml(us, "dep_usdt_title")} <b>${escapeHtml(uiText(us, "dep_usdt_title"))}</b>\n\nChoose the network you will send from:`,
      [
        [uiBtn(us, "dep_bep20", "bnet:BSC")],
        [uiBtn(us, "dep_trc20", "bnet:TRX")],
        [uiBtn(us, "com_back", "wallet")],
      ],
    );
    return;
  }

  if (data.startsWith("bnet:")) {
    const network = data.slice(5);
    if (!NETWORKS[network]) return;
    await setState(chatId, { ...(user.state ?? {}), awaiting: "bin_amount", bin_kind: "crypto", bin_network: network });
    await edit(
      `${uiIconHtml(await getSettings(), "dep_net_title")} <b>${NETWORKS[network]}</b>\n\n${depositAmountPrompt(await getSettings())}`,
      [[changeGatewayButton(await getSettings()), uiBtn(await getSettings(), "com_back", "dep:usdt")]],
    );
    return;
  }

  if (data === "depchange") {
    if (cq.message?.chat?.type !== "private" || cq.from?.id !== chatId) return;
    await setState(chatId, { ...(user.state ?? {}), awaiting: null, bin_kind: null, bin_network: null, bin_dep_id: null });
    const view = await walletView(user, websiteOwner);
    await edit(view.text, view.kb);
    return;
  }

  if (data.startsWith("bqr:") || data.startsWith("bview:")) {
    if (cq.message?.chat?.type !== "private" || cq.from?.id !== chatId) return;
    const id = data.slice(data.indexOf(":") + 1);
    const { data: row } = await db.from("binance_deposits").select("*").eq("id", id).eq("telegram_id", chatId).maybeSingle();
    if (!row || Number(row.telegram_id) !== chatId) return;
    const settings = await getSettings();
    if (!paymentAttemptOpen(row)) {
      await say(chatId, "This payment is closed. Please choose a payment method to start again.", [[changeGatewayButton(settings)]]);
      return;
    }
    if (data.startsWith("bview:")) {
      const view = binanceView(row, settings);
      await edit(view.text, view.kb);
      return;
    }
    const qr = depositQrUrl(row, settings);
    if (!qr) {
      await say(chatId, "QR is not available for this receiving address yet. Please copy the address / ID from the payment message.");
      return;
    }
    const result = await sendPhoto(chatId, qr, `<b>Payment QR</b>\n\nReceiving address / ID:\n<code>${escapeHtml(row.address)}</code>\n\nExact amount: <code>${escapeHtml(depositAmountText(row))}</code> USDT\nUse the selected payment method only.`, depositQrControls(row, settings));
    if (!result.ok) await say(chatId, "QR could not be displayed. Please copy the address / ID from the payment message.");
    return;
  }

  if (data.startsWith("btx:")) {
    const id = data.slice(4);
    await setState(chatId, { ...(user.state ?? {}), awaiting: "bin_txid", bin_dep_id: id });
    const { data: depRow } = await db.from("binance_deposits").select("kind").eq("id", id).maybeSingle();
    await edit(
      depRow?.kind === "bybit" ? "Send the <b>Bybit Internal Transfer Transaction ID</b> from your transfer history." : depRow?.kind === "payid"
        ? `${uiIconHtml(await getSettings(), "dep_txid_title")} Send the <b>Binance Order ID</b> of your payment.\n\nBinance app → Pay → History → open the payment → copy the <b>Order ID</b>.`
        : `${uiIconHtml(await getSettings(), "dep_txid_title")} Send the <b>Transaction ID (TXID)</b> of your USDT network transfer.`,
      [[uiBtn(await getSettings(), "dep_wallet", "wallet")]],
    );
    return;
  }

  if (data.startsWith("bchk:")) {
    const id = data.slice(5);
    await edit("⏳ <b>Verifying your payment. Please wait.</b>");
    const r: any = await verifyBinanceDeposit(chatId, id);
    if (r.needTxid) {
      await setState(chatId, { ...(user.state ?? {}), awaiting: "bin_txid", bin_dep_id: id });
      await edit(
        `${uiIconHtml(await getSettings(), "dep_txid_title")} Send the ${
          r.kind === "bybit" ? "<b>Bybit Internal Transfer Transaction ID</b> from your transfer history." : r.kind === "payid"
            ? "<b>Binance Order ID</b> of your payment.\n\nBinance app → Pay → History → open the payment → copy the <b>Order ID</b>."
            : "<b>Transaction ID (TXID)</b> of your USDT network transfer.\n\nCopy the TXID from the sending wallet or exchange."
        }\n\nYour payment is confirmed only when this ID matches the receiving account history.`,
        [[uiBtn(await getSettings(), "dep_wallet", "wallet")]],
      );
      return;
    }
    await edit(r.message, r.keyboard ?? [[uiBtn(await getSettings(), "dep_wallet", "wallet")]]);
    return;
  }

  if (data.startsWith("dep:")) {
    const method = data.slice(4);
    const info = DEPOSIT_LABEL[method];
    if (!info) return;
    const s = await getSettings();
    const address = s[info.key] || "Not configured — contact support.";
    await setState(chatId, { ...(user.state ?? {}), awaiting: "deposit_amount", method: info.name });
    await edit(
      `<b>${info.name}</b>\n\nSend your payment to:\n<code>${address}</code>\n\nThen reply with the <b>amount</b> you sent.`,
      [[{ text: "⬅️ Back", callback_data: "wallet" }]],
    );
    return;
  }


  if (data === "redeem") {
    await setState(chatId, { ...(user.state ?? {}), awaiting: "redeem" });
    await edit(uiTag(await getSettings(), "dep_redeem"), [[uiBtn(await getSettings(), "com_back", "wallet")]]);
    return;
  }

  if (data.startsWith("hist:") || data.startsWith("histpay:")) {
    const ownerId = historyOwner(cq.message?.chat ?? {}, cq.from?.id);
    if (ownerId === null) {
      await answerCallback(cq.id, "Open your wallet in a private chat with the bot.", true);
      return;
    }
    const page = historyPage(data.split(":")[1] ?? "0");
    if (page === null || page > 200) {
      await answerCallback(cq.id, "Invalid history page.", true);
      return;
    }
    const tab = data.startsWith("histpay:") ? "payments" : "transactions";
    const prefix = tab === "payments" ? "histpay" : "hist";
    const result = await readWalletHistory(db, ownerId, tab, page);
    const hs = await getSettings();
    const nav: Button[] = [];
    if (page > 0) nav.push(uiBtn(hs, "hist_prev", `${prefix}:${page - 1}`));
    if (result.hasNext && page < 200) nav.push(uiBtn(hs, "hist_next", `${prefix}:${page + 1}`));
    const kb: Button[][] = [[
      uiBtn(hs, "wal_history", "hist:0"),
      { text: "💳 Deposits & payments", callback_data: "histpay:0" },
    ]];
    if (nav.length) kb.push(nav);
    kb.push([uiBtn(hs, "com_refresh", `${prefix}:${page}`)]);
    kb.push([uiBtn(hs, "hist_wallet", "wallet")]);
    const titleKey = tab === "payments" ? "hist_pay_title" : "hist_title";
    const title = `${uiIconHtml(hs, titleKey)} ${escapeHtml(uiText(hs, titleKey))}`;
    const hi = (k: Parameters<typeof uiIconHtml>[1]) => uiIconHtml(hs, k);
    const icons = { in: hi("hist_row_in"), out: hi("hist_row_out"), pay: hi("hist_row_pay"), completed: hi("hist_st_completed"), pending: hi("hist_st_pending"), processing: hi("hist_st_processing"), failed: hi("hist_st_failed"), rejected: hi("hist_st_rejected"), expired: hi("hist_st_expired"), cancelled: hi("hist_st_cancelled"), refunded: hi("hist_st_refunded") };
    await edit(result.error ? "History is temporarily unavailable. Please try Refresh." : buildWalletHistory(result.rows, tab, title, hs["order_timezone"], icons), kb);

    return;
  }

  if (data === "profile") {
    const fresh = await getUser(chatId);
    const v = await profileView(chatId, fresh);
    await edit(v.text, v.kb);
    return;
  }

  if (data === "refstore" || data === "refearn" || data === "refbought" || data === "refcash" || data.startsWith("refbuy:") || data === "ref:list" || data.startsWith("refcomm:")) {
    const mode = await currentReferralMode();
    if (!referralCallbackAllowed(mode, data)) {
      await edit("Referral is temporarily unavailable.", [[{ text: "Back", callback_data: "home", style: "primary" }]]);
      return;
    }
    if (data === "refearn" && mode === "points") data = "refstore";
  }

  if (data === "refstore") {
    const fresh = await getUser(chatId);
    const v = await currentReferralMode() === "commission" ? await referralView(fresh) : await refStoreView(fresh);
    await edit(v.text, v.kb);
    return;
  }

  if (data === "refearn") {
    const fresh = await getUser(chatId);
    const v = await referralView(fresh);
    await edit(v.text, v.kb);
    return;
  }

  if (data === "refbought") {
    const fresh = await getUser(chatId);
    const v = await refPurchasesView(fresh);
    await edit(v.text, v.kb);
    return;
  }

  if (data === "refcash") {
    const fresh = await getUser(chatId);
    const v = await redeemRefCredits(fresh);
    await edit(v.text, v.kb);
    return;
  }

  if (data.startsWith("refbuy:")) {
    const fresh = await getUser(chatId);
    const v = await claimRefReward(fresh, data.slice(7));
    await edit(v.text, v.kb);
    return;
  }

  if (data.startsWith("sup:")) {
    if (await handleSupportCallback(chatId, data, user, edit)) return;
  }

  if (data === "support") {
    const v = await supportView();
    await edit(v.text, v.kb);
    return;
  }

  if (data === "ref:list") {
    const fresh = await getUser(chatId);
    const v = await referralListView(fresh);
    await edit(v.text, v.kb);
    return;
  }

  if (data.startsWith("refcomm:")) {
    const ownerId = historyOwner(cq.message?.chat ?? {}, cq.from?.id);
    if (ownerId === null) {
      await answerCallback(cq.id, "Open your referral page in a private chat with the bot.", true);
      return;
    }
    const page = historyPage(data.split(":")[1] ?? "0");
    if (page === null || page > 200) {
      await answerCallback(cq.id, "Invalid commission page.", true);
      return;
    }
    const result = await readReferralCommissions(db, ownerId, page);
    const s = await getSettings();
    const nav: Button[] = [];
    if (page > 0) nav.push(uiBtn(s, "refcomm_prev", `refcomm:${page - 1}`));
    if (result.hasNext && page < 200) nav.push(uiBtn(s, "refcomm_next", `refcomm:${page + 1}`));
    const kb: Button[][] = [];
    if (nav.length) kb.push(nav);
    kb.push([uiBtn(s, "refcomm_refresh", `refcomm:${page}`)]);
    kb.push([uiBtn(s, "refcomm_back", "refearn")]);
    const title = `${uiIconHtml(s, "refcomm_title")} ${escapeHtml(uiText(s, "refcomm_title"))}`;
    const pageLine = result.total
      ? `\n${uiIconHtml(s, "refcomm_page")} Page <b>${page + 1}</b> of ${Math.max(1, Math.ceil(result.total / 10))} · ${result.total} commission${result.total === 1 ? "" : "s"}`
      : "";
    const icons = {
      product: uiIconHtml(s, "refcomm_product"),
      earned: uiIconHtml(s, "refcomm_earned"),
      profit: uiIconHtml(s, "refcomm_profit"),
      customer: uiIconHtml(s, "refcomm_customer"),
      date: uiIconHtml(s, "refcomm_date"),
      credited: uiIconHtml(s, "refcomm_credited"),
      reversed: uiIconHtml(s, "refcomm_reversed"),
    };
    await edit(
      result.error
        ? "Commission history is temporarily unavailable. Please try Refresh."
        : buildReferralCommissionHistory(result.rows, title, s["order_timezone"], icons) + pageLine,
      kb,
    );
    return;
  }

  if (data === "tiers") {
    const fresh = await getUser(chatId);
    const v = await tiersView(fresh);
    await edit(v.text, v.kb);
    return;
  }

  if (data.startsWith("page:")) {
    const key = data.slice(5);
    const s = await getSettings();
    await edit(s[key] || "Coming soon.", [[uiBtn(await getSettings(), "com_home", "home")]]);
    return;
  }

  if (data === "clear") {
    const state = (user.state ?? {}) as any;
    const tracked: number[] = Array.isArray(state.msgs) ? state.msgs : [];

    // Wipe every message we can reach: tracked bot messages + a full sweep of
    // recent IDs in this chat (covers the user's own messages too).
    const ids = new Set<number>(tracked);
    for (let i = 0; i <= 200; i++) ids.add(messageId - i);

    const list = [...ids].filter((id) => id > 0).sort((a, b) => b - a);
    for (let i = 0; i < list.length; i += 20) {
      await Promise.all(
        list.slice(i, i + 20).map((id) => deleteMessage(chatId, id).catch(() => undefined)),
      );
    }

    msgsCache.set(chatId, []);
    await setState(chatId, { ...state, msgs: [] });
    const fresh = await getUser(chatId);
    await sendHome(chatId, fresh, await getSettings(), websiteOwner);
    return;
  }

  if (data.startsWith("adm:")) {
    if (!(await isAdmin(chatId))) return;
    const action = data.slice(4);
    const arg = action.split(":")[1] ?? "";
    const st = (user.state ?? {}) as any;

    if (action === "tk") {
      const v = await admTicketsView();
      await edit(v.text, v.kb);
    } else if (action.startsWith("tk:")) {
      const id = action.slice(3);
      await db.from("support_tickets").update({ unread_admin: 0 }).eq("id", id);
      const v = await ticketView(id, "admin");
      await edit(v.text, v.kb);
    } else if (action.startsWith("tkr:")) {
      const id = action.slice(4);
      await setState(chatId, { ...st, awaiting: "adm_tk_reply", adm_ticket: id });
      await edit("✍️ Send your reply — it goes straight to the customer's inbox.", [
        [{ text: "⛔️ Cancel", callback_data: `adm:tk:${id}` }],
      ]);
    } else if (action.startsWith("tkc:") || action.startsWith("tko:")) {
      const id = action.slice(4);
      await setTicketStatus(id, action.startsWith("tkc:") ? "closed" : "open", "admin");
      const v = await ticketView(id, "admin");
      await edit(v.text, v.kb);
    } else if (action === "stats") {
      await edit(await adminStatsText(), adminKeyboard());
    } else if (action === "orders") {
      const v = await admOrdersView();
      await edit(v.text, v.kb);
    } else if (action === "porder") {
      const v = await admProductOrderView(0);
      await edit(v.text, v.kb);
    } else if (action.startsWith("sopg:")) {
      const v = await admProductOrderView(Number(action.split(":")[1]) || 0);
      await edit(v.text, v.kb);
    } else if (action.startsWith("soup:") || action.startsWith("sodn:") || action.startsWith("sotop:")) {
      const parts = action.split(":");
      const productId = parts[1] ?? "";
      const page = Number(parts[2]) || 0;
      const direction = action.startsWith("soup:") ? "up" : action.startsWith("sodn:") ? "down" : "top";
      await moveProductOrder(productId, direction);
      const v = await admProductOrderView(page);
      await edit(v.text, v.kb);
    } else if (action.startsWith("sopos:")) {
      await setState(chatId, { ...st, awaiting: "adm_prod_block", adm_product: arg, adm_block: "sort_order" });
      await say(chatId, "🔢 Send the new product serial number. Smaller numbers appear first. Send <code>-</code> for automatic ordering.");
    } else if (action.startsWith("o:")) {
      const v = await admOrderView(arg);
      await edit(v.text, v.kb);
    } else if (action.startsWith("ar:")) {
      await say(chatId, "🔁 Retrying automatic delivery…");
      const { retrySupplierDelivery } = await import("@/lib/suppliers/fulfil.server");
      const r = await retrySupplierDelivery(arg);
      await say(
        chatId,
        r.ok
          ? `✅ Auto delivery succeeded — ${r.items?.length ?? 0} item(s) sent to the buyer.`
          : `❌ Auto delivery still failing:\n<code>${escapeHtml(r.reason ?? "Unknown error")}</code>`,
      );
      const v = await admOrderView(arg);
      await edit(v.text, v.kb);
    } else if (action.startsWith("od:")) {
      await setState(chatId, { ...st, awaiting: "adm_deliver", adm_order: arg });
      await say(chatId, "🚚 Send the content to deliver to the buyer.");
    } else if (action.startsWith("oc:")) {
      const { data: o } = await db.from("orders").select("*").eq("id", arg).maybeSingle();
      if (o && o.status === "pending") {
        // Only one of two racing cancels wins the status change.
        const { data: cancelled } = await db
          .from("orders")
          .update({ status: "cancelled" })
          .eq("id", arg)
          .eq("status", "pending")
          .select("id")
          .maybeSingle();
        if (cancelled) {
          const { data: refunded } = await db.rpc("bot_user_credit", {
            _telegram_id: o.telegram_id,
            _amount: Number(o.total),
            _type: "refund",
            _method: "wallet",
            _reference: `order-${o.order_no}-cancel`,
            _note: `Order #${o.order_no} cancelled`,
          });
          if ((refunded as any)?.ok) {
            await sendMessage(
              o.telegram_id,
              `❌ Order #${o.order_no} was cancelled. ${money(o.total)} refunded to your balance.`,
            );
          }
        }
      }
      const v = await admOrdersView();
      await edit(v.text, v.kb);
    } else if (action === "pays") {
      const v = await admPaymentsView();
      await edit(v.text, v.kb);
    } else if (action.startsWith("pay:")) {
      const v = await admPaymentView(arg);
      await edit(v.text, v.kb);
    } else if (action.startsWith("pa:") || action.startsWith("pr:")) {
      const msgTxt = await admDecidePayment(arg, action.startsWith("pa:"));
      const v = await admPaymentsView();
      await edit(`${msgTxt}\n\n${v.text}`, v.kb);
    } else if (action === "user") {
      await setState(chatId, { ...st, awaiting: "adm_find" });
      await say(chatId, "👤 Send the telegram ID or @username.");
    } else if (action.startsWith("ub:")) {
      await setState(chatId, { ...st, awaiting: "adm_addbal_user", adm_target: Number(arg) });
      await say(chatId, "➕ Send the amount (negative to deduct).");
    } else if (action.startsWith("um:")) {
      await setState(chatId, { ...st, awaiting: "adm_msg_user", adm_target: Number(arg) });
      await say(chatId, "✉️ Send the message text.");
    } else if (action.startsWith("ux:")) {
      const target = await getUser(Number(arg));
      if (target) {
        await db
          .from("bot_users")
          .update({ is_banned: !target.is_banned })
          .eq("telegram_id", target.telegram_id);
      }
      const v = await admUserView(Number(arg));
      await edit(v.text, v.kb);
    } else if (action === "jg") {
      const v = await admJoinGateView();
      await edit(v.text, v.kb);
    } else if (action === "jgt") {
      const s = await getSettings();
      const on = (s["join_gate"] ?? "off").toLowerCase() === "on";
      await upsertSetting({ key: "join_gate", value: on ? "off" : "on" }, { onConflict: "key" });
      const v = await admJoinGateView();
      await edit(v.text, v.kb);
    } else if (action === "jgadd") {
      await setState(chatId, { ...st, awaiting: "adm_jg_add" });
      await say(
        chatId,
        "➕ Send the channel like <code>@mychannel</code>, or for private chats " +
          "<code>-1001234567890|My Channel|https://t.me/+invitelink</code>.\n\n" +
          "Make this bot an <b>admin</b> in that chat first. Send <code>-</code> to cancel.",
        [[{ text: "✖️ Cancel", callback_data: "adm:jg" }]],
      );
    } else if (action.startsWith("jgdel:")) {
      const s = await getSettings();
      const lines = (s["join_channels"] ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
      lines.splice(Number(action.split(":")[1]) || 0, 1);
      await upsertSetting({ key: "join_channels", value: lines.join("\n") }, { onConflict: "key" });
      const v = await admJoinGateView();
      await edit(v.text, v.kb);
    } else if (action === "jgtest") {
      const s = await getSettings();
      const lines: string[] = [];
      for (const c of joinChannels(s)) {
        const r = await tg("getChatMember", { chat_id: c.chat, user_id: chatId });
        lines.push(
          r?.ok
            ? `✅ <code>${escapeHtml(c.chat)}</code> → ${escapeHtml(String(r.result?.status ?? "?"))}`
            : `⚠️ <code>${escapeHtml(c.chat)}</code> → ${escapeHtml(r?.description ?? "cannot check (make the bot admin)")}`,
        );
      }
      const v = await admJoinGateView();
      await edit(`${lines.join("\n") || "No channels."}\n\n${v.text}`, v.kb);
    } else if (action === "ann") {
      const v = await admAnnounceView();
      await edit(v.text, v.kb);
    } else if (action === "anid") {
      await setState(chatId, { ...st, awaiting: "adm_ann_chat" });
      await say(
        chatId,
        "🆔 Send the channel/group <b>ID</b> now (e.g. <code>-1001234567890</code>).\n\n" +
          "Add <code>@userinfobot</code> to that chat to read the ID, and make this bot an admin there. Send <code>-</code> to clear.",
      );
    } else if (action.startsWith("antg:")) {
      const key =
        arg === "restock"
          ? "announce_restock"
          : arg === "dm"
            ? "announce_dm"
            : "announce_sales";
      const s = await getSettings();
      await upsertSetting({ key, value: annOn(s, key) ? "off" : "on" }, { onConflict: "key" });
      const v = await admAnnounceView();
      await edit(v.text, v.kb);
    } else if (action === "anmsg") {
      await setState(chatId, { ...st, awaiting: "adm_ann_post" });
      await say(
        chatId,
        "✍️ Send the announcement text (or a photo with caption). It will be posted to your channel/group as-is.",
        [[{ text: "✖️ Cancel", callback_data: "adm:ann" }]],
      );
    } else if (action === "antest") {
      const s = await getSettings();
      if (!s["announce_chat_id"]) {
        await say(chatId, "⚠️ Set the channel/group ID first.", [[{ text: "⬅️ Back", callback_data: "adm:ann" }]]);
      } else {
        await postToChannel(s, "🧪 <b>Test post</b>\nAnnouncements are wired up correctly.");
        await say(chatId, "✅ Test post sent. Check your channel/group.", [
          [{ text: "⬅️ Back", callback_data: "adm:ann" }],
        ]);
      }
    } else if (action.startsWith("pdsc:")) {
      const v = await admStockView(arg);
      await edit(v.text, v.kb);
    } else if (action.startsWith("pdsl:")) {
      const { data: rows } = await db
        .from("stock_items")
        .select("content,is_sold,created_at")
        .eq("product_id", arg)
        .order("created_at", { ascending: false })
        .limit(5);
      const body = (rows ?? [])
        .map((r: any, i: number) => `${i + 1}. ${r.is_sold ? "💤" : "✅"} <pre>${escapeHtml(String(r.content).slice(0, 120))}</pre>`)
        .join("\n");
      await say(chatId, body || "No stock items yet.", [
        [{ text: "⬅️ Stock manager", callback_data: `adm:pdsc:${arg}` }],
      ]);
    } else if (action.startsWith("pdsm:")) {
      const { data: one } = await db
        .from("stock_items")
        .select("id")
        .eq("product_id", arg)
        .eq("is_sold", false)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (one) await db.from("stock_items").delete().eq("id", one.id);
      const v = await admStockView(arg);
      await edit(v.text, v.kb);
    } else if (action.startsWith("pdsx:")) {
      await db.from("stock_items").delete().eq("product_id", arg).eq("is_sold", false);
      const v = await admStockView(arg);
      await edit(v.text, v.kb);
    } else if (action.startsWith("pdrs:")) {
      await db.rpc("retry_latest_stock_notification", { _product_id: arg });
      const { drainAllNotifications } = await import("@/lib/suppliers/sync.server");
      await drainAllNotifications(db);
      const v = await admStockView(arg);
      await edit(`✅ Pending restock alert checked.\n\n${v.text}`, v.kb);
    } else if (action === "stock") {
      const v = await admPickView("stock", 0, pickQuery(st, "stock"));
      await edit(v.text, v.kb);
    } else if (action === "icons") {
      const v = await admPickView("icon", 0, pickQuery(st, "icon"));
      await edit(v.text, v.kb);
    } else if (action === "iconsoff") {
      const v = await admPickView("iconoff", 0, pickQuery(st, "iconoff"));
      await edit(v.text, v.kb);
    } else if (action === "alerticons") {
      await setState(chatId, { ...st, adm_alert_bulk: false });
      const v = await admAlertIconView();
      await edit(v.text, v.kb);
    } else if (action === "bulkicons") {
      await setState(chatId, { ...st, adm_alert_bulk: true });
      const v = await admAlertIconView(true);
      await edit(v.text, v.kb);
    } else if (action.startsWith("ai:")) {
      const alertKey = arg as AlertIconKey;
      if (!(alertKey in ALERT_ICONS)) return;
      await setState(chatId, { ...st, awaiting: "adm_alert_icon", adm_alert_icon: alertKey });
      await say(
        chatId,
        `🚨 Send the new icon for <b>${ALERT_ICONS[alertKey][1]}</b>.\n\nNormal emoji or Telegram Premium custom emoji both work. Send <code>-</code> to reset.`,
      );
    } else if (
      action.startsWith("pgi:") ||
      action.startsWith("pgio:") ||
      action.startsWith("pgd:") ||
      action.startsWith("pgs:")
    ) {
      const kind: PickKind = action.startsWith("pgio:")
        ? "iconoff"
        : action.startsWith("pgi:")
          ? "icon"
          : action.startsWith("pgd:")
            ? "detail"
            : "stock";
      const v = await admPickView(kind, Number(arg) || 0, pickQuery(st, kind));
      await edit(v.text, v.kb);

    } else if (action.startsWith("fnd:")) {
      const kind = arg as PickKind;
      if (!(kind in PICK_CFG)) return;
      await setState(chatId, { ...st, awaiting: "adm_pick_search", adm_pick_kind: kind });
      await say(chatId, "🔎 Send part of the product name to search.");
    } else if (action.startsWith("clr:")) {
      const kind = arg as PickKind;
      if (!(kind in PICK_CFG)) return;
      await setState(chatId, { ...st, adm_pick_q: { ...(st.adm_pick_q ?? {}), [kind]: "" } });
      const v = await admPickView(kind, 0, "");
      await edit(v.text, v.kb);

    } else if (action === "webicons") {
      await setState(chatId, { ...st, awaiting: null });
      const view = await admWebsiteIconsView();
      await edit(view.text, view.kb);
    } else if (action.startsWith("wii:")) {
      const slot = WEBSITE_PREMIUM_ICONS.find(icon => icon.key === arg);
      if (!slot) return;
      await setState(chatId, { ...st, awaiting: "adm_website_icon", adm_website_icon: slot.key });
      await say(chatId, `🌐 Send the Premium emoji for <b>${escapeHtml(slot.label)}</b>.\n\nSend a Telegram Premium emoji or its numeric ID. Send <code>-</code> to restore the default.`, [[{ text: "Website Premium Icons", callback_data: "adm:webicons" }]]);
    } else if (action === "pageicons") {
      const v = await admPageIconView();
      await edit(v.text, v.kb);
    } else if (action === "caticons") {
      const v = await admCategoryIconView();
      await edit(v.text, v.kb);
    } else if (action === "bcolors") {
      const v = await admButtonColorView();
      await edit(v.text, v.kb);
    } else if (action.startsWith("bc:")) {
      const slot = arg as ColorSlot;
      if (!COLOR_SLOTS.some((s) => s.key === slot)) return;
      const settings = await getSettings();
      const next = COLOR_ORDER[(COLOR_ORDER.indexOf(btnColor(settings, slot)) + 1) % COLOR_ORDER.length]!;
      await saveIconSetting(`btn_color_${slot}`, next);
      const v = await admButtonColorView();
      await edit(v.text, v.kb);
    } else if (action.startsWith("ci:")) {
      const catId = arg;
      if (!catId) return;
      await setState(chatId, { ...st, awaiting: "adm_cat_icon", adm_cat_icon: catId });
      await say(
        chatId,
        "🗂 Send the new icon for this category.\n\nNormal emoji or <b>Telegram Premium custom emoji</b> both work (sticker or numeric id too). Send <code>-</code> to reset.",
      );

    } else if (action === "ui") {
      const v = await admUiGroupView();
      await edit(v.text, v.kb);
    } else if (action === "starticons") {
      const v = await admStartIconView();
      await edit(v.text, v.kb);
    } else if (action === "specialicons") {
      const v = await admUiListView("specialprice");
      await edit(v.text, v.kb);
    } else if (action === "paymenticons") {
      const v = await admPaymentIconsView();
      await edit(v.text, v.kb);
    } else if (action.startsWith("uig:")) {
      const v = await admUiListView(arg);
      await edit(v.text, v.kb);
    } else if (action.startsWith("uie:")) {
      if (!(arg in UI_ELEMENTS)) return;
      const v = await admUiItemView(arg as UiKey);
      await edit(v.text, v.kb);
    } else if (action.startsWith("uii:") || action.startsWith("uit:")) {
      if (!(arg in UI_ELEMENTS)) return;
      const wantIcon = action.startsWith("uii:");
      await setState(chatId, {
        ...st,
        awaiting: wantIcon ? "adm_ui_icon" : "adm_ui_text",
        adm_ui_key: arg,
      });
      await say(
        chatId,
        wantIcon
          ? `🎨 Send the new icon for <b>${escapeHtml(UI_ELEMENTS[arg as UiKey].label)}</b>.\n\nNormal emoji or Telegram Premium custom emoji both work. Send <code>-</code> to reset.`
          : `✏️ Send the new text for <b>${escapeHtml(UI_ELEMENTS[arg as UiKey].label)}</b>.\n\nSend <code>-</code> to restore the default text.`,
      );
    } else if (action.startsWith("uir:")) {
      if (!(arg in UI_ELEMENTS)) return;
      await upsertSetting({ key: `ui_icon_${arg}`, value: "" }, { onConflict: "key" });
      await upsertSetting({ key: `ui_text_${arg}`, value: "" }, { onConflict: "key" });
      const v = await admUiItemView(arg as UiKey);
      await edit(v.text, v.kb);
    } else if (action === "heads") {
      const v = await admSectionHeadView();
      await edit(v.text, v.kb);
    } else if (action.startsWith("hd:")) {
      const headKey = arg as SectionHeadKey;
      if (!(headKey in SECTION_HEADS)) return;
      await setState(chatId, { ...st, awaiting: "adm_page_head", adm_page_head: headKey });
      await say(
        chatId,
        `🔠 Send the new header for <b>${escapeHtml(SECTION_HEADS[headKey])}</b>.\n\n` +
          "Type the Premium emoji letters (or any emoji / text) in one message — it is stored exactly as sent. " +
          "Send <code>-</code> to restore the default header.",
      );
    } else if (action.startsWith("pi:")) {
      const pageKey = arg as PageIconKey;
      if (!(pageKey in PAGE_ICONS)) return;
      await setState(chatId, { ...st, awaiting: "adm_page_icon", adm_page_icon: pageKey });
      await say(
        chatId,
        `🖼 Send the new header icon for <b>${PAGE_ICONS[pageKey][1]}</b>.\n\nNormal emoji or Telegram Premium custom emoji both work. Send <code>-</code> to reset.`,
      );
    } else if (action === "npw") {
      await setState(chatId, { ...st, awaiting: "np_name", np: {} });
      await say(chatId, "🆕 <b>New product · step 1/6</b>\n\nSend the product <b>name</b>.", [
        [{ text: "✖️ Cancel", callback_data: "adm:stats" }],
      ]);
    } else if (action.startsWith("npd:")) {
      const d = { ...(st.np ?? {}), delivery_type: arg === "manual" ? "manual" : "auto" } as ProdDraft;
      await setState(chatId, { ...st, awaiting: null, np: d });
      const v = await admWizardCategoryView(d);
      await edit(v.text, v.kb);
    } else if (action.startsWith("npc:")) {
      const d = { ...(st.np ?? {}), category_id: arg === "none" ? null : arg } as ProdDraft;
      await setState(chatId, { ...st, awaiting: null, np: null });
      await admCreateProduct(chatId, d);
    } else if (action === "menuicons") {
      const v = await admMenuIconView();
      await edit(v.text, v.kb);
    } else if (action === "bottommenu") {
      const v = await admBottomMenuView();
      await edit(v.text, v.kb);

    } else if (action.startsWith("mi:")) {
      const menuKey = arg as MenuIconKey;
      if (!(menuKey in MENU_ICONS)) return;
      await setState(chatId, { ...st, awaiting: "adm_menu_icon", adm_menu_icon: menuKey });
      await say(chatId, `🧩 Send the new icon for <b>${MENU_ICONS[menuKey][1]}</b>.\n\nPremium custom emoji and normal emoji both work. Send <code>-</code> to reset.`);
    } else if (action.startsWith("ip:")) {
      await setState(chatId, { ...st, awaiting: "adm_icon", adm_product: arg });
      await say(
        chatId,
        "🎨 Send the icon for this product now.\n\nA normal emoji or a <b>Premium custom emoji</b> both work. Send <code>-</code> to reset to 📦.",
      );

    } else if (action === "pdetails") {
      const v = await admPickView("detail", 0, pickQuery(st, "detail"));
      await edit(v.text, v.kb);

    } else if (action.startsWith("pd:")) {
      const v = await admDetailView(arg);
      await edit(v.text, v.kb);
    } else if (action.startsWith("pdf:")) {
      const [, key = "", pid = ""] = action.split(":");
      const f = PROD_FIELDS[key];
      if (!f) return;
      await setState(chatId, { ...st, awaiting: "adm_prod_block", adm_product: pid, adm_block: key });
      await say(
        chatId,
        f.kind === "image"
          ? `${f.icon} Send the new <b>banner image</b> — upload a photo or paste an https image URL. Send <code>-</code> to clear.`
          : f.kind === "number"
            ? `${f.icon} Send the new <b>${f.label}</b> as a number, e.g. <code>4.5</code>. Send <code>-</code> to clear.`
            : `${f.icon} Send the new <b>${f.label}</b> text now.\n\nEmojis and multiple lines are supported. Send <code>-</code> to clear it.`,
      );
    } else if (action.startsWith("pdt:")) {
      const { data: p } = await db.from("products").select("delivery_type").eq("id", arg).maybeSingle();
      const next = p?.delivery_type === "manual" ? "auto" : "manual";
      await db.from("products").update({ delivery_type: next }).eq("id", arg);
      const v = await admDetailView(arg);
      await edit(v.text, v.kb);
    } else if (action.startsWith("pda:")) {
      const { data: p } = await db.from("products").select("is_active").eq("id", arg).maybeSingle();
      const isActive = p?.is_active === false;
      await Promise.all([
        db.from("products").update({ is_active: isActive }).eq("id", arg),
        db.from("supplier_products").update({ is_listed: isActive }).eq("product_id", arg),
      ]);
      const v = await admDetailView(arg);
      await edit(v.text, v.kb);
    } else if (action.startsWith("pdd:") || action.startsWith("pdi:") || action.startsWith("pdg:")) {
      const field = action.startsWith("pdd:")
        ? "description"
        : action.startsWith("pdi:")
          ? "important_note"
          : "quick_guide";
      await setState(chatId, { ...st, awaiting: "adm_prod_block", adm_product: arg, adm_block: field });
      await say(
        chatId,
        `✍️ Send the new <b>${field === "description" ? "description" : field === "important_note" ? "important note" : "quick guide"}</b> text now.\n\n` +
          "Emojis and multiple lines are supported. Send <code>-</code> to clear it.",
      );

    } else if (action.startsWith("sp:")) {
      await setState(chatId, { ...st, awaiting: "adm_stock", adm_product: arg });
      await say(
        chatId,
        "📦 <b>Bulk stock upload</b> — paste in any of these formats:\n\n" +
          "1️⃣ One item per line: <code>PROMO-A1B2</code>\n" +
          "2️⃣ <code>email:password</code>\n" +
          "3️⃣ <code>email | password | note</code>\n" +
          "4️⃣ CSV: <code>email,password,note</code>\n" +
          "5️⃣ Multi-line blocks separated by <code>---</code>\n" +
          "6️⃣ JSON array\n\n" +
          "<i>Buyers get each item as its own message — “1 of 2”, “2 of 2”…</i>",
      );
    } else if (action === "code") {
      await setState(chatId, { ...st, awaiting: "adm_code" });
      await say(chatId, "🎁 Send the code value, e.g. <code>10</code>");
    } else if (action === "broadcast") {
      await setState(chatId, { ...st, awaiting: "broadcast" });
      await say(
        chatId,
        "📢 Send the broadcast now — text or a <b>photo with caption</b>. Telegram formatting and Premium emoji are supported.",
      );
    } else if (action === "addbal") {
      await setState(chatId, { ...st, awaiting: "addbal" });
      await say(chatId, "➕ Send: <code>telegram_id amount</code>");
    } else if (action === "newprod") {
      await setState(chatId, { ...st, awaiting: "adm_newprod" });
      await say(
        chatId,
        "🆕 <b>New product</b>\n\nSend one line:\n<code>icon | name | price | auto/manual</code>\n\n" +
          "Example:\n<code>🤖 | Gemini AI Pro 18m | 4.5 | auto</code>\n\n" +
          "The icon can be a Premium custom emoji too.",
      );
    }

    return;
  }
}

/* ------------------------------------------------- reseller auto top-up */
/*
 * Resellers top their wallet up through the exact same gateways as bot users
 * (Binance Pay, on-chain USDT). The deposit rows
 * live in `binance_deposits` with `meta.reseller_id`, and `settlePayment()`
 * routes the credit to the reseller wallet instead of a bot wallet.
 */

export type ResellerTopupMethod = { id: string; label: string; kind: "payid" | "crypto" | "oxapay" | "eps"; note?: string };

export async function resellerTopupMethods(): Promise<ResellerTopupMethod[]> {
  const s = await getSettings();
  const cfg = await binanceConfig();
  const out: ResellerTopupMethod[] = [];
  if (cfg.active && cfg.payid && (s["binance_pay"] || "").trim())
    out.push({ id: "payid", label: "Binance Pay", kind: "payid", note: "Instant, auto-verified" });
  if (cfg.active && cfg.crypto && cfg.live) {
    out.push({ id: "BSC", label: "USDT BEP-20 (BSC)", kind: "crypto", note: "On-chain, auto-verified" });
    out.push({ id: "TRX", label: "USDT TRC-20 (Tron)", kind: "crypto", note: "On-chain, auto-verified" });
  }
  try {
    const { oxapaySettings } = await import("@/lib/oxapay-settle.server");
    const { oxapayEnabled } = await import("@/lib/oxapay.server");
    if (oxapayEnabled({ ...s, ...(await oxapaySettings()) }))
      out.push({ id: "oxapay", label: "Any Crypto · BTC, LTC, USDT (OxaPay)", kind: "oxapay", note: `Min $${OXAPAY_MIN_USD}` });
  } catch {}
  try {
    const { epsConfig } = await import("@/lib/eps.server");
    if (epsConfig(s).enabled) {
      out.push({ id: "eps_mfs", label: "bKash · Nagad · Rocket (EPS)", kind: "eps", note: "Auto-verified" });
      out.push({ id: "eps_card", label: "Visa · Mastercard (EPS)", kind: "eps", note: "Auto-verified" });
    }
  } catch {}
  return out;
}

export async function startResellerTopup(resellerId: string, method: string, usd: number) {
  const amount = Math.round(Number(usd) * 100) / 100;
  if (!(amount > 0)) return { error: "Enter a valid amount." };
  const methods = await resellerTopupMethods();
  const picked = methods.find((m) => m.id === method);
  if (!picked) return { error: "This payment method is not available right now." };

  const meta = { reseller_id: resellerId, purpose: "reseller_topup", summary: "Reseller balance top-up" };

  if (picked.kind === "oxapay" || picked.kind === "eps") {
    const r: any =
      picked.kind === "oxapay"
        ? await startOxapayDeposit(0, amount, meta)
        : await startEpsDeposit(0, picked.id === "eps_card" ? "card" : "mfs", amount, meta);
    if (r.error) return { error: plain(String(r.error)) };
    const row: any = r.row;
    return {
      deposit: {
        id: row.id,
        kind: row.kind,
        method: picked.label,
        amount_usdt: Number(row.amount_usdt),
        bdt: Number((row.meta as any)?.bdt ?? 0),
        pay_url: String(row.address || ""),
        address: null,
        network: row.network,
        expires_at: row.expires_at,
      },
    };
  }

  const r = await startBinanceDeposit(0, picked.kind, amount, picked.kind === "crypto" ? picked.id : undefined, meta);
  if ((r as any).error) return { error: (r as any).error };
  const row: any = (r as any).row;
  return {
    deposit: {
      id: row.id,
      kind: row.kind,
      method: picked.label,
      amount_usdt: Number(row.amount_usdt),
      bdt: 0,
      pay_url: null,
      address: String(row.address),
      network: row.network,
      expires_at: row.expires_at,
    },
  };
}

function plain(msg: string) {
  return String(msg || "").replace(/<[^>]+>/g, "");
}

export async function verifyResellerTopup(resellerId: string, depositId: string, txId = "") {
  const { data: row } = await db
    .from("binance_deposits")
    .select("*")
    .eq("id", depositId)
    .eq("meta->>reseller_id", resellerId)
    .maybeSingle();
  if (!row) return { ok: false as const, message: "Payment request not found." };
  if (row.status === "credited") return { ok: true as const, message: "This payment was already credited." };
  if (!paymentAttemptOpen(row)) {
    await db.from("binance_deposits").update({ status: "expired" }).eq("id", row.id);
    return { ok: false as const, message: "This payment request expired. Please start a new one." };
  }

  if (row.kind === "oxapay") {
    const { oxapaySettings } = await import("@/lib/oxapay-settle.server");
    const { oxapayKey, oxapayPaymentInfo } = await import("@/lib/oxapay.server");
    const v = await oxapayPaymentInfo(oxapayKey({ ...(await getSettings()), ...(await oxapaySettings()) }), String((row.meta as any)?.track_id ?? ""));
    if (!v.ok) return { ok: false as const, message: "Could not verify yet: " + plain(v.error) };
    const c = await creditOxapayRow(row, v.info);
    return { ok: c.credited, message: plain(c.message) };
  }
  if (row.kind === "eps") {
    const c = await creditEpsRow(row);
    return { ok: c.credited, message: plain(c.message) };
  }

  const r = await confirmByTxId(row, txId);
  if (!r.ok) return { ok: false as const, message: plain(r.message) };
  const s = await settlePayment(0, row, r.amount, r.txId, "Verified via Binance — Order ID / TXID matched");
  return { ok: true as const, message: plain(s.message) };
}

export async function listResellerDeposits(resellerId: string) {
  const { data } = await db
    .from("binance_deposits")
    .select("id,kind,network,amount_usdt,status,tx_id,created_at,expires_at,address,meta")
    .eq("meta->>reseller_id", resellerId)
    .order("created_at", { ascending: false })
    .limit(20);
  return data ?? [];
}

/* ------------------------------------------------ in-bot Reseller API panel */
/*
 * A bot user can open a full reseller API account straight from the bot:
 * balance, live key, API orders, docs and a low-balance alert. Every icon on
 * this panel is admin-configurable (normal or Telegram Premium custom emoji)
 * from /admin → API icons.
 */

function newApiKey() {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return "qxr_" + Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function maskKey(key: string) {
  const k = String(key || "");
  return k.length > 12 ? `${k.slice(0, 8)}…${k.slice(-4)}` : k;
}

async function resellerForTelegram(telegramId: number) {
  const { data } = await db.from("resellers").select("*").eq("telegram_id", telegramId).maybeSingle();
  return data;
}

async function apiPanelView(user: any) {
  const s = await getSettings();
  const r = await resellerForTelegram(Number(user.telegram_id));

  if (!r) {
    return {
      text:
        `${sectionHead(s, "api", `${apiIcon(s, "panel")} <b>R E S E L L E R   A P I</b>`)}\n` +
        `──────────────\n` +
        `Sell our whole catalogue from <b>your own website or bot</b>.\n\n` +
        `${apiIcon(s, "balance")} Your API balance pays the wholesale price\n` +
        `${apiIcon(s, "orders")} Orders are delivered through the API (manual products are fulfilled by our team)\n` +
        `${apiIcon(s, "key")} You get a private API key in one tap\n\n` +
        `<i>Open your free API account below.</i>`,
      kb: [
        [styled(apiBtn(s, "key", "Create API Account", "api:new"), btnColor(s, "api"))],
        [styled({ text: "📖 API Docs", url: `${siteUrl(s)}/reseller/docs` }, btnColor(s, "api"))],
        [styled({ text: "🔗 Quick start guide", callback_data: "api:guide" }, btnColor(s, "api"))],
        [uiBtn(s, "com_home", "home")],
      ] as Button[][],
    };
  }

  const { count: orderCount } = await db
    .from("orders")
    .select("id", { count: "exact", head: true })
    .eq("reseller_id", r.id);
  const { data: spentRows } = await db.from("orders").select("total").eq("reseller_id", r.id);
  const spent = (spentRows ?? []).reduce((sum: number, o: any) => sum + Number(o.total ?? 0), 0);
  const alert = Number(r.low_bal_alert ?? 0);

  const { buildApiPanelCard, apiBannerUrl } = await import("./api-panel-card");
  const text = buildApiPanelCard({
    banner: apiBannerUrl(s),
    title: `${apiIcon(s, "panel")} <b>RESELLER API</b>`,
    rows: [
      [[`${apiIcon(s, "account")} Account`, `<b>${escapeHtml(r.name)}</b> <code>#${r.account_no ?? "—"}</code>`], [`${apiIcon(s, "status")} Status`, `<b>${r.is_active ? "Active" : "Revoked"}</b>`]],
      [[`${apiIcon(s, "balance")} API Balance`, `<b>${money(r.balance)}</b>`], [`${apiIcon(s, "discount")} Discount`, Number(r.discount_percent ?? 0) > 0 ? `<b>${Number(r.discount_percent)}%</b> off retail` : "custom pricing"]],
      [[`${apiIcon(s, "orders")} API Orders`, `<b>${orderCount ?? 0}</b> (${money(spent)} total)`]],
      [[`${apiIcon(s, "key")} API Key`, `<code>${escapeHtml(maskKey(r.api_key))}</code>`], [`${apiIcon(s, "alert")} Low-Bal Alert`, alert > 0 ? `<b>${money(alert)}</b>` : "off"]],
    ],
    note: "One balance for everything: bot orders and API orders use the same wallet. Manage your API account below.",
  });

  const apiStyle = btnColor(s, "api");
  const aBtn = (b: Button) => styled(b, apiStyle);
  const kb: Button[][] = [
    [aBtn(apiBtn(s, "topup", "Top Up Balance", "wallet"))],
    [aBtn(apiBtn(s, "prices", "My Prices", "api:prices")), aBtn(apiBtn(s, "orders", "API Orders", "api:orders"))],
    [aBtn({ text: "📖 API Docs", url: `${siteUrl(s)}/reseller/docs` })],
    [aBtn({ text: "🔗 Quick start guide", callback_data: "api:guide" })],
    [aBtn(apiBtn(s, "regen", "Regenerate Key", "api:regen")), aBtn(apiBtn(s, "revoke", r.is_active ? "Revoke Key" : "Re-activate Key", "api:revoke"))],
    [aBtn(apiBtn(s, "alert", `Low Balance Alert (${alert > 0 ? money(alert) : "off"})`, "api:alert"))],
    [aBtn(apiBtn(s, "key", "Show Full Key", "api:key"))],
    [uiBtn(s, "com_home", "home")],
  ];
  return { text, kb };
}

async function createBotReseller(user: any) {
  const existing = await resellerForTelegram(Number(user.telegram_id));
  if (existing) return existing;
  const s = await getSettings();
  const name =
    `${user.first_name ?? ""} ${user.last_name ?? ""}`.trim() ||
    (user.username ? `@${user.username}` : `TG ${user.telegram_id}`);
  const { data, error } = await db
    .from("resellers")
    .insert({
      name,
      telegram_id: Number(user.telegram_id),
      api_key: newApiKey(),
      discount_percent: Math.max(0, Math.min(90, Number(s["reseller_default_discount"] ?? 0) || 0)),
      allow_bot: true,
      allow_website: true,
      is_active: true,
      notes: "Created from the Telegram bot",
    })
    .select("*")
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

/** Move money from the bot wallet into the reseller API balance. */
async function apiTopupFromWallet(user: any, usd: number) {
  // Bot wallet and API balance are one balance now; transfers are no longer needed.
  if (Number.isFinite(usd)) return { error: "ℹ️ Your bot wallet and API balance are now the same balance — no transfer needed." };
  const amount = Math.round(Number(usd) * 100) / 100;
  if (!(amount > 0)) return { error: "Enter a valid amount, e.g. 5" };
  const r = await resellerForTelegram(Number(user.telegram_id));
  if (!r) return { error: "No API account yet." };
  if (Number(user.balance ?? 0) + 1e-9 < amount)
    return { error: `Your bot wallet has only ${money(user.balance)}. Top the wallet up first.` };

  const { data: debit, error: debitError } = await db.rpc("bot_user_debit", {
    _telegram_id: Number(user.telegram_id),
    _amount: amount,
    _method: "wallet",
    _reference: `api-topup-${r.id}`,
    _note: "Transfer to reseller API balance",
  });
  if (debitError || (debit && (debit as any).ok === false))
    return { error: (debitError?.message ?? (debit as any)?.error) || "Wallet debit failed." };

  const { error: creditError } = await db.rpc("reseller_adjust_balance", {
    _reseller_id: r.id,
    _amount: amount,
    _type: "topup",
    _reference: `tg-${user.telegram_id}`,
    _note: "Transferred from bot wallet",
  });
  if (creditError) {
    // Put the money back so nothing is lost.
    await db.rpc("bot_user_debit", {
      _telegram_id: Number(user.telegram_id),
      _amount: -amount,
      _method: "wallet",
      _reference: `api-topup-refund-${r.id}`,
      _note: "API top-up failed — refunded",
    });
    return { error: creditError.message || "Top-up failed. Nothing was charged." };
  }
  return { ok: true as const, amount };
}

async function apiPricesView(user: any) {
  const s = await getSettings();
  const r = await resellerForTelegram(Number(user.telegram_id));
  if (!r) return { text: "No API account yet.", kb: [[apiBtn(s, "panel", "Reseller API", "api")]] as Button[][] };
  const { data: prods } = await db
    .from("products")
    .select("id,name,price,supplier_stock,supplier_id,delivery_type,api_price,flash_ends_at,flash_discount")
    .eq("is_active", true)
    .is("owner_reseller_id", null)
    .order("sort_order")
    .limit(20);
  const discount = Number(r.discount_percent ?? 0);
  const { apiUnitPrice } = await import("@/lib/reseller/core.server");
  const lines = (prods ?? []).map((p: any) => {
    const yours = apiUnitPrice(p, r);
    return `• <b>${escapeHtml(p.name)}</b>\n   retail ${money(p.price)} → <b>you pay ${money(yours)}</b>`;
  });
  return {
    text:
      `${apiIcon(s, "prices")} <b>M Y   P R I C E S</b>\n──────────────\n` +
      (discount > 0 ? `Your discount: <b>${discount}%</b> off retail\n\n` : `Custom pricing applies.\n\n`) +
      (lines.length ? lines.join("\n") : "No products available right now.") +
      `\n\n<i>Live prices and full catalogue come from the API.</i>`,
    kb: [[apiBtn(s, "panel", "Reseller API", "api")], [uiBtn(s, "com_home", "home")]] as Button[][],
  };
}

async function apiOrdersView(user: any) {
  const s = await getSettings();
  const r = await resellerForTelegram(Number(user.telegram_id));
  if (!r) return { text: "No API account yet.", kb: [[apiBtn(s, "panel", "Reseller API", "api")]] as Button[][] };
  const { data: orders } = await db
    .from("orders")
    .select("order_no,product_name,quantity,total,status,created_at")
    .eq("reseller_id", r.id)
    .order("created_at", { ascending: false })
    .limit(10);
  const lines = (orders ?? []).map(
    (o: any) =>
      `• <code>#${o.order_no}</code> ${escapeHtml(o.product_name)} ×${o.quantity}\n   ${money(o.total)} · ${escapeHtml(String(o.status))} · ${fmtDate(o.created_at)}`,
  );
  return {
    text:
      `${apiIcon(s, "orders")} <b>A P I   O R D E R S</b>\n──────────────\n` +
      (lines.length ? lines.join("\n") : "No API orders yet."),
    kb: [[apiBtn(s, "panel", "Reseller API", "api")], [uiBtn(s, "com_home", "home")]] as Button[][],
  };
}

/** Warn the reseller in Telegram when their API balance drops below their limit. */
export async function checkResellerLowBalance(resellerId: string) {
  const { data: r } = await db
    .from("resellers")
    .select("id,name,balance,low_bal_alert,telegram_id")
    .eq("id", resellerId)
    .maybeSingle();
  if (!r?.telegram_id) return;
  const limit = Number(r.low_bal_alert ?? 0);
  if (!(limit > 0) || Number(r.balance ?? 0) > limit) return;
  const s = await getSettings();
  await sendMessage(
    Number(r.telegram_id),
    `${apiIcon(s, "alert")} <b>Low API balance</b>\n\nYour API balance is <b>${money(r.balance)}</b> — below your ${money(limit)} alert.\nTop up to keep orders flowing.`,
    [[apiBtn(s, "topup", "Top Up Balance", "wallet")]],
  );
}

/** Reseller API panel callbacks (`api`, `api:*`). Returns true when handled. */
export async function handleApiCallback(
  chatId: number,
  data: string,
  user: any,
  edit: (text: string, kb?: Button[][]) => Promise<void>,
): Promise<boolean> {
  if (data !== "api" && !data.startsWith("api:")) return false;
  const s = await getSettings();
  const back: Button[][] = [[apiBtn(s, "panel", "Reseller API", "api")]];
  const action = data === "api" ? "" : data.slice(4);

  if (action === "new") {
    try {
      await createBotReseller(user);
    } catch (e) {
      await edit(`❌ ${escapeHtml(e instanceof Error ? e.message : "Could not create the account")}`, back);
      return true;
    }
  }

  if (action === "guide") {
    const { apiQuickGuideText } = await import("./api-quick-guide");
    await edit(apiQuickGuideText(), [
      [{ text: "📖 Full documentation", url: "https://qorixlab.com/reseller/docs" }],
      ...back,
    ]);
    return true;
  }

  if (action === "key") {
    const r = await resellerForTelegram(chatId);
    if (r) {
      await edit(
        `${apiIcon(s, "key")} <b>Your API key</b>\n\n<code>${escapeHtml(r.api_key)}</code>\n\n<i>Keep it secret. Tap to copy.</i>`,
        back,
      );
      return true;
    }
  }

  if (action === "regen") {
    const r = await resellerForTelegram(chatId);
    if (r) {
      const key = newApiKey();
      await db.from("resellers").update({ api_key: key }).eq("id", r.id);
      await edit(
        `${apiIcon(s, "regen")} <b>New API key generated</b>\n\n<code>${escapeHtml(key)}</code>\n\n⚠️ The old key stopped working right now.`,
        back,
      );
      return true;
    }
  }

  if (action === "revoke") {
    const r = await resellerForTelegram(chatId);
    if (r) await db.from("resellers").update({ is_active: !r.is_active }).eq("id", r.id);
  }

  if (action === "topup") {
    const r = await resellerForTelegram(chatId);
    if (!r) {
      await edit("Open your API account first.", back);
      return true;
    }
    await edit(
      `${apiIcon(s, "topup")} <b>One balance</b>\n\nYour bot wallet and API balance are the same: <b>${money(r.balance)}</b>.\nTop up from Wallet — it works for both bot and API orders.`,
      [[{ text: "💳 Wallet", callback_data: "wallet" }], ...back],
    );
    return true;
  }

  if (action === "alert") {
    await setState(chatId, { ...(user.state ?? {}), awaiting: "api_alert" });
    await edit(
      `${apiIcon(s, "alert")} <b>Low balance alert</b>\n\nReply with the amount that should trigger the alert, e.g. <code>2</code>.\nSend <code>0</code> to switch it off.`,
      back,
    );
    return true;
  }

  if (action === "prices") {
    const v = await apiPricesView(user);
    await edit(v.text, v.kb);
    return true;
  }

  if (action === "orders") {
    const v = await apiOrdersView(user);
    await edit(v.text, v.kb);
    return true;
  }

  const fresh = (await getUser(chatId)) ?? user;
  const view = await apiPanelView(fresh);
  await edit(view.text, view.kb);
  return true;
}

/** Text replies for the API panel prompts. Returns true when handled. */
export async function handleApiState(
  chatId: number,
  awaiting: string,
  text: string,
  state: any,
): Promise<boolean> {
  const s = await getSettings();
  const back: Button[][] = [[apiBtn(s, "panel", "Reseller API", "api")]];

  if (awaiting === "api_topup") {
    state.awaiting = null;
    await setState(chatId, state);
    const fresh = await getUser(chatId);
    const amount = Number(text.replace(/[^0-9.]/g, ""));
    const r = await apiTopupFromWallet(fresh, amount);
    if ("error" in r && r.error) {
      await say(chatId, `❌ ${escapeHtml(r.error)}`, back);
      return true;
    }
    const after = await getUser(chatId);
    const view = await apiPanelView(after);
    await say(chatId, `<p>✅ ${money(amount)} moved to your API balance.</p>${view.text}`, view.kb);
    return true;
  }

  if (awaiting === "api_alert") {
    state.awaiting = null;
    await setState(chatId, state);
    const limit = Math.max(0, Math.round(Number(text.replace(/[^0-9.]/g, "")) * 100) / 100 || 0);
    const r = await resellerForTelegram(chatId);
    if (r) await db.from("resellers").update({ low_bal_alert: limit }).eq("id", r.id);
    const fresh = await getUser(chatId);
    const view = await apiPanelView(fresh);
    await say(
      chatId,
      `<p>${limit > 0 ? `✅ Alert set at ${money(limit)}.` : "✅ Low balance alert switched off."}</p>${view.text}`,
      view.kb,
    );
    return true;
  }

  return false;
}

/** Admin view: pick an API panel icon to replace. */
async function admApiIconView() {
  const settings = await getSettings();
  const kb: Button[][] = (Object.keys(API_ICONS) as ApiIconKey[]).map((key) => {
    const parsed = parseIconValue(settings[`api_icon_${key}`] ?? "", API_ICONS[key][0]);
    return [
      {
        text: `${parsed.customId ? "✨" : parsed.glyph} ${API_ICONS[key][1]}`.trim(),
        callback_data: `adm:qi:${key}`,
        ...(parsed.customId ? { icon_custom_emoji_id: parsed.customId } : {}),
      },
    ];
  });
  kb.push(ADM_BACK[0]!);
  const list = iconPreviewLines(
    settings,
    "api_icon_",
    (Object.keys(API_ICONS) as ApiIconKey[]).map((k) => [k, API_ICONS[k][1], API_ICONS[k][0]]),
  );
  return {
    text:
      "🔌 <b>API icons</b>\n\nThese icons are used on the in-bot Reseller API panel " +
      "(account, balance, key, orders, buttons…).\n" +
      "Pick one, then send a normal emoji or a <b>Telegram Premium custom emoji</b>. Send <code>-</code> to reset.\n\n" +
      `<b>Current icons</b>\n${list}`,
    kb,
  };
}


/** Admin callbacks for API icons. Returns true when handled. */
export async function handleApiIconCallback(
  chatId: number,
  data: string,
  state: any,
  edit: (text: string, kb?: Button[][]) => Promise<void>,
): Promise<boolean> {
  if (data === "adm:apiicons") {
    if (!(await isAdmin(chatId))) return true;
    const v = await admApiIconView();
    await edit(v.text, v.kb);
    return true;
  }
  if (data.startsWith("adm:qi:")) {
    if (!(await isAdmin(chatId))) return true;
    const key = data.slice(7) as ApiIconKey;
    if (!(key in API_ICONS)) return true;
    await setState(chatId, { ...(state ?? {}), awaiting: "adm_api_icon", adm_api_icon: key });
    await edit(
      `🔌 Send the new icon for <b>${API_ICONS[key][1]}</b>.\n\nNormal emoji or Telegram Premium custom emoji both work. Send <code>-</code> to reset.`,
      [[{ text: "⬅️ API icons", callback_data: "adm:apiicons" }], ADM_BACK[0]!],
    );
    return true;
  }
  return false;
}

/** Admin text reply that carries a new API icon. Returns true when handled. */
export async function handleApiIconState(chatId: number, msg: any, text: string, state: any): Promise<boolean> {
  if (state?.awaiting !== "adm_api_icon") return false;
  state.awaiting = null;
  const key = String(state.adm_api_icon ?? "") as ApiIconKey;
  await setState(chatId, state);
  if (!(await isAdmin(chatId)) || !(key in API_ICONS)) return true;
  const input = readIconInput(msg, text, API_ICONS[key][0]);
  if (input.empty) {
    await say(chatId, ICON_INPUT_HELP, ADM_BACK);
    return true;
  }
  try {
    await saveIconSetting(`api_icon_${key}`, input.value);
  } catch (e) {
    await say(chatId, saveFailText(e), ADM_BACK);
    return true;
  }
  const v = await admApiIconView();
  await say(
    chatId,
    `✅ ${API_ICONS[key][1]} updated → ${iconPreviewHtml(input.value, API_ICONS[key][0])}\n\n${v.text}`,
    v.kb,
  );

  await premiumEmojiNote(chatId, input.value);
  return true;
}

/**
 * Internal operations notice (supplier id change, removed product, blocked
 * disabled product). DASHBOARD ONLY — these are recorded as visibility alerts
 * and deliberately never sent to Telegram (bot chat or channel).
 */
export async function notifyAdminNotice(source: string, title: string, body: string) {
  console.log(`[admin notice · dashboard only] ${source}: ${title}${body ? ` — ${body}` : ""}`);
  return { sent: false };
}


/** Admin view: premium emojis used in Live Update channel posts. */
async function admLiveEmojiView() {
  const { data } = await db.from("bot_settings").select("key,value").like("key", "live_emoji_%");
  const map = new Map<string, string>((data ?? []).map((r: any) => [String(r.key), String(r.value ?? "").trim()] as [string, string]));
  const kb: Button[][] = LIVE_EMOJI_SLOTS.map((s) => {
    const id = map.get(`live_emoji_${s.slot}`) ?? "";
    return [{
      text: `${id ? "" : s.glyph} ${s.label}${id ? " ✓" : ""}`.trim(),
      callback_data: `adm:le:${s.slot}`,
      ...(id ? { icon_custom_emoji_id: id } : {}),
    }];
  });
  kb.push(ADM_BACK[0]!);
  const list = LIVE_EMOJI_SLOTS.map((s) => {
    const id = map.get(`live_emoji_${s.slot}`) ?? "";
    return `${id ? `<tg-emoji emoji-id="${id}">${s.glyph}</tg-emoji>` : s.glyph} ${s.label}${id ? "" : " (default)"}`;
  }).join("\n");
  return {
    text:
      "📡 <b>Live Update Emojis</b>\n\nThese emojis appear in Live Update channel posts.\n" +
      "Pick one, then send a <b>Telegram Premium custom emoji</b>. Send <code>-</code> to reset.\n\n" +
      `<b>Current</b>\n${list}`,
    kb,
  };
}

export async function handleLiveEmojiCallback(
  chatId: number,
  data: string,
  state: any,
  edit: (text: string, kb?: Button[][]) => Promise<void>,
): Promise<boolean> {
  if (!(await isAdmin(chatId))) return true;
  if (data === "adm:liveemo") {
    const v = await admLiveEmojiView();
    await edit(v.text, v.kb);
    return true;
  }
  const slot = LIVE_EMOJI_SLOTS.find((s) => `adm:le:${s.slot}` === data);
  if (!slot) return true;
  await setState(chatId, { ...(state ?? {}), awaiting: "adm_live_emoji", adm_live_emoji: slot.slot });
  await edit(
    `📡 Send the new premium emoji for <b>${slot.label}</b> (default ${slot.glyph}).\n\nSend <code>-</code> to reset.`,
    [[{ text: "⬅️ Live Update Emojis", callback_data: "adm:liveemo" }], ADM_BACK[0]!],
  );
  return true;
}

export async function handleLiveEmojiState(chatId: number, msg: any, text: string, state: any): Promise<boolean> {
  if (state?.awaiting !== "adm_live_emoji") return false;
  state.awaiting = null;
  const slot = LIVE_EMOJI_SLOTS.find((s) => s.slot === String(state.adm_live_emoji ?? ""));
  await setState(chatId, state);
  if (!(await isAdmin(chatId)) || !slot) return true;
  const reset = String(text ?? "").trim() === "-";
  const id = reset ? "" : customEmojiIdFromMessage(msg);
  if (!reset && !id) {
    await say(chatId, "⚠️ Please send a <b>Telegram Premium custom emoji</b> (or <code>-</code> to reset).", [
      [{ text: "⬅️ Live Update Emojis", callback_data: "adm:liveemo" }],
    ]);
    return true;
  }
  try {
    await saveIconSetting(`live_emoji_${slot.slot}`, id);
  } catch (e) {
    await say(chatId, saveFailText(e), ADM_BACK);
    return true;
  }
  const v = await admLiveEmojiView();
  await say(chatId, `✅ ${slot.label} ${reset ? "reset" : "updated"}.\n\n${v.text}`, v.kb);
  return true;
}


/* ---------- Join gate Premium emojis (admin-editable, default glyph fallback) ---------- */

const JOIN_EMOJI_SLOTS = [
  { slot: "lock", glyph: "🔒", label: "Membership required title" },
  { slot: "item", glyph: "🔸", label: "List item (not joined)" },
  { slot: "joined", glyph: "✅", label: "List item (joined)" },
  { slot: "join", glyph: "📢", label: "Join button" },
  { slot: "verify", glyph: "✅", label: "Verify & continue button" },
  { slot: "party", glyph: "🎉", label: "Verification successful title" },
  { slot: "confirmed", glyph: "✅", label: "Membership confirmed line" },
  { slot: "unlock", glyph: "🔓", label: "Full access unlocked line" },
] as const;

function joinEmojiId(s: Record<string, string>, slot: string) {
  return String(s[`join_emoji_${slot}`] ?? "").trim();
}

/** Inline HTML for a join-gate emoji (Premium when configured). */
function je(s: Record<string, string>, slot: string) {
  const def = JOIN_EMOJI_SLOTS.find((x) => x.slot === slot)?.glyph ?? "";
  const id = joinEmojiId(s, slot);
  return id ? `<tg-emoji emoji-id="${id}">${def}</tg-emoji>` : def;
}

/** Join-gate button: Premium icon via icon_custom_emoji_id, else glyph prefix. */
function jeBtn(s: Record<string, string>, slot: string, label: string, extra: Record<string, string>): Button {
  const def = JOIN_EMOJI_SLOTS.find((x) => x.slot === slot)?.glyph ?? "";
  const id = joinEmojiId(s, slot);
  return (id
    ? { text: label, ...extra, icon_custom_emoji_id: id }
    : { text: `${def} ${label}`, ...extra }) as Button;
}

async function admJoinEmojiView() {
  const { data } = await db.from("bot_settings").select("key,value").like("key", "join_emoji_%");
  const map: Record<string, string> = {};
  for (const r of (data ?? []) as any[]) map[String(r.key)] = String(r.value ?? "").trim();
  const kb: Button[][] = JOIN_EMOJI_SLOTS.map((x) => {
    const id = map[`join_emoji_${x.slot}`] ?? "";
    return [{
      text: `${id ? "" : x.glyph} ${x.label}${id ? " ✓" : ""}`.trim(),
      callback_data: `adm:je:${x.slot}`,
      ...(id ? { icon_custom_emoji_id: id } : {}),
    }];
  });
  kb.push([{ text: "🔐 Force join gate", callback_data: "adm:jg" }]);
  kb.push(ADM_BACK[0]!);
  return {
    text:
      "🔐 <b>Join Gate Emojis</b>\n\nThese emojis appear in the Membership required and Verification successful messages.\n" +
      "Tap one, then send a <b>Telegram Premium custom emoji</b>. Send <code>-</code> to reset.\n\n" +
      `<b>Current</b>\n${JOIN_EMOJI_SLOTS.map((x) => `${je(map, x.slot)} ${x.label}${map[`join_emoji_${x.slot}`] ? "" : " (default)"}`).join("\n")}`,
    kb,
  };
}

export async function handleJoinEmojiCallback(
  chatId: number,
  data: string,
  state: any,
  edit: (text: string, kb?: Button[][]) => Promise<void>,
): Promise<boolean> {
  if (!(await isAdmin(chatId))) return true;
  if (data === "adm:joinemo") {
    const v = await admJoinEmojiView();
    await edit(v.text, v.kb);
    return true;
  }
  const slot = JOIN_EMOJI_SLOTS.find((x) => `adm:je:${x.slot}` === data);
  if (!slot) return true;
  await setState(chatId, { ...(state ?? {}), awaiting: "adm_join_emoji", adm_join_emoji: slot.slot });
  await edit(
    `🔐 Send the new premium emoji for <b>${slot.label}</b> (default ${slot.glyph}).\n\nSend <code>-</code> to reset.`,
    [[{ text: "⬅️ Join Gate Emojis", callback_data: "adm:joinemo" }], ADM_BACK[0]!],
  );
  return true;
}

export async function handleJoinEmojiState(chatId: number, msg: any, text: string, state: any): Promise<boolean> {
  if (state?.awaiting !== "adm_join_emoji") return false;
  state.awaiting = null;
  const slot = JOIN_EMOJI_SLOTS.find((x) => x.slot === String(state.adm_join_emoji ?? ""));
  await setState(chatId, state);
  if (!(await isAdmin(chatId)) || !slot) return true;
  const reset = String(text ?? "").trim() === "-";
  const id = reset ? "" : customEmojiIdFromMessage(msg);
  if (!reset && !id) {
    await say(chatId, "⚠️ Please send a <b>Telegram Premium custom emoji</b> (or <code>-</code> to reset).", [
      [{ text: "⬅️ Join Gate Emojis", callback_data: "adm:joinemo" }],
    ]);
    return true;
  }
  try {
    await saveIconSetting(`join_emoji_${slot.slot}`, id);
  } catch (e) {
    await say(chatId, saveFailText(e), ADM_BACK);
    return true;
  }
  const v = await admJoinEmojiView();
  await say(chatId, `✅ ${slot.label} ${reset ? "reset" : "updated"}.\n\n${v.text}`, v.kb);
  return true;
}


/* ---------- Admin: edit product texts (description / note / guide) with Premium emoji ---------- */

const PE_FIELDS = {
  d: { col: "description", label: "Description" },
  i: { col: "important_note", label: "Important Note" },
  g: { col: "quick_guide", label: "Quick Guide" },
} as const;
type PeField = keyof typeof PE_FIELDS;
const PE_PAGE = 10;
const PE_BACK: Button = { text: "⬅️ Active Products", callback_data: "adm:pe:l:0" };

async function admProductListView(page: number, query = "") {
  let q = db
    .from("products")
    .select("id,name", { count: "exact" })
    .eq("is_active", true)
    .order("sort_order", { ascending: true })
    .order("name", { ascending: true });
  if (query) q = q.ilike("name", `%${query.replace(/[%_\\]/g, (c: string) => `\\${c}`)}%`);
  const { data, count } = await q.range(page * PE_PAGE, page * PE_PAGE + PE_PAGE - 1);
  const rows = (data ?? []) as Array<{ id: string; name: string }>;
  const total = Number(count ?? 0);
  const kb: Button[][] = rows.map((r) => [{ text: String(r.name).slice(0, 60), callback_data: `adm:pe:p:${r.id}` }]);
  const nav: Button[] = [];
  if (!query && page > 0) nav.push({ text: "⬅️ Prev", callback_data: `adm:pe:l:${page - 1}` });
  if (!query && (page + 1) * PE_PAGE < total) nav.push({ text: "Next ➡️", callback_data: `adm:pe:l:${page + 1}` });
  if (nav.length) kb.push(nav);
  kb.push([{ text: "🔍 Search", callback_data: "adm:pe:s" }]);
  if (query) kb.push([PE_BACK]);
  kb.push(ADM_BACK[0]!);
  const pages = Math.max(1, Math.ceil(total / PE_PAGE));
  const head = query
    ? `🔍 <b>Search:</b> ${escapeHtml(query)} — ${total} found`
    : `📝 <b>Active Products</b> — ${total} total (page ${page + 1}/${pages})`;
  return { text: `${head}\n\nPick a product to edit its description, note or guide.${rows.length ? "" : "\n\nNo products found."}`, kb };
}

async function admProductDetailView(id: string) {
  const { data: p } = await db
    .from("products")
    .select("id,name,description,important_note,quick_guide,manual_note")
    .eq("id", id)
    .maybeSingle();
  if (!p) return { text: "Product not found.", kb: [[PE_BACK], ADM_BACK[0]!] as Button[][] };
  const sec = (label: string, v: string | null) => `<b>${label}</b>\n${renderRich(v) || "<i>(empty)</i>"}`;
  let text = `📦 <b>${escapeHtml(String(p.name))}</b>\n\n${sec("📝 Description", p.description)}\n\n${sec(
    "⚠️ Important Note",
    p.important_note,
  )}\n\n${sec("📘 Quick Guide", p.quick_guide)}`;
  if (text.length > 3800) text = text.slice(0, 3800) + "…";
  const kb: Button[][] = [
    [{ text: "✏️ Edit Description", callback_data: `adm:pe:f:d:${id}` }],
    [{ text: "✏️ Edit Important Note", callback_data: `adm:pe:f:i:${id}` }],
    [{ text: "✏️ Edit Quick Guide", callback_data: `adm:pe:f:g:${id}` }],
    [PE_BACK],
    ADM_BACK[0]!,
  ];
  return { text, kb };
}

export async function handleProductEditCallback(
  chatId: number,
  data: string,
  state: any,
  edit: (text: string, kb?: Button[][]) => Promise<void>,
): Promise<boolean> {
  if (!(await isAdmin(chatId))) return true;
  const parts = data.split(":");
  const op = parts[2];
  if (op === "l") {
    const v = await admProductListView(Math.max(0, Number(parts[3]) || 0));
    await edit(v.text, v.kb);
  } else if (op === "s") {
    await setState(chatId, { ...(state ?? {}), awaiting: "adm_pe_search" });
    await edit("🔍 Send part of the product name to search.", [[PE_BACK], ADM_BACK[0]!]);
  } else if (op === "p") {
    const v = await admProductDetailView(String(parts[3] ?? ""));
    await edit(v.text, v.kb);
  } else if (op === "f") {
    const field = parts[3] as PeField;
    const id = String(parts[4] ?? "");
    if (!(field in PE_FIELDS) || !id) return true;
    await setState(chatId, { ...(state ?? {}), awaiting: "adm_pe_field", adm_pe_field: field, adm_pe_id: id });
    await edit(
      `✏️ Send the new <b>${PE_FIELDS[field].label}</b>.\n\nNormal text and Telegram Premium emoji both work. Send <code>-</code> to clear it.`,
      [[{ text: "⬅️ Back to product", callback_data: `adm:pe:p:${id}` }], ADM_BACK[0]!],
    );
  }
  return true;
}

export async function handleProductEditState(chatId: number, msg: any, text: string, state: any): Promise<boolean> {
  const mode = state?.awaiting;
  if (mode !== "adm_pe_search" && mode !== "adm_pe_field") return false;
  state.awaiting = null;
  await setState(chatId, state);
  if (!(await isAdmin(chatId))) return true;
  if (mode === "adm_pe_search") {
    const v = await admProductListView(0, String(text ?? "").trim().slice(0, 60));
    await say(chatId, v.text, v.kb);
    return true;
  }
  const field = String(state.adm_pe_field ?? "") as PeField;
  const id = String(state.adm_pe_id ?? "");
  if (!(field in PE_FIELDS) || !id) return true;
  const rawText = String(msg?.text ?? msg?.caption ?? text ?? "");
  const value = rawText.trim() === "-" ? null : messageToRich(rawText, [...(msg?.entities ?? []), ...(msg?.caption_entities ?? [])]);
  if (value !== null && !value) {
    await say(chatId, "⚠️ Please send some text (or <code>-</code> to clear).", [[{ text: "⬅️ Back to product", callback_data: `adm:pe:p:${id}` }]]);
    return true;
  }
  const { error } = await db.from("products").update({ [PE_FIELDS[field].col]: value }).eq("id", id);
  if (error) {
    await say(chatId, saveFailText(error), [[{ text: "⬅️ Back to product", callback_data: `adm:pe:p:${id}` }]]);
    return true;
  }
  const v = await admProductDetailView(id);
  await say(chatId, `✅ ${PE_FIELDS[field].label} saved.\n\n${v.text}`.slice(0, 4000), v.kb);
  return true;
}


/* ------------------------------------------------ website Deposit page bridge */
/** Website gateways reuse the bot's own deposit rows, verification and settlement. */
export type WebGateway = "payid" | "bybit" | "chain_trc20" | "chain_bep20" | "usdt_trc20" | "usdt_bep20" | "eps_mfs" | "eps_card" | "oxapay";
const stripTags = (t: string) => String(t ?? "").replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").trim();

export async function webStartDeposit(chatId: number, gw: WebGateway, amount: number) {
  if (!Number.isFinite(amount) || amount <= 0 || amount > 10000) return { error: "Enter a valid amount." };
  let r: any;
  if (gw === "eps_mfs" || gw === "eps_card") r = await startEpsDeposit(chatId, gw === "eps_card" ? "card" : "mfs", amount);
  else if (gw === "oxapay") r = await startOxapayDeposit(chatId, amount);
  else if (gw === "usdt_trc20" || gw === "usdt_bep20") r = await startBinanceDeposit(chatId, "crypto", amount, gw === "usdt_trc20" ? "TRX" : "BSC");
  else r = await startBinanceDeposit(chatId, gw, amount);
  if (r?.error) return { error: stripTags(r.error) };
  const row = r?.row;
  if (!row) return { error: "Could not create the deposit. Please try again." };
  const settings = await getSettings();
  return { row: { id: String(row.id), kind: String(row.kind), network: row.network ?? null, address: String(row.address ?? ""), amount_usdt: Number(row.amount_usdt), expires_at: String(row.expires_at), qr: depositQrUrl(row, settings) || "", payable: typeof row.meta?.fp_payable === "string" ? String(row.meta.fp_payable) : null } };
}

/** Website "Check deposit" for a fingerprinted USDT request (same scan as the bot button). */
export async function webCheckDeposit(chatId: number, depId: string) {
  const r: any = await verifyBinanceDeposit(chatId, depId);
  const { data: row } = await db.from("binance_deposits").select("status").eq("id", depId).eq("telegram_id", chatId).maybeSingle();
  return { message: stripTags(r?.message || (r?.needTxid ? "Submit your transaction ID to verify this payment." : "")), credited: row?.status === "credited" };
}

export async function webSubmitDepositTxid(chatId: number, depId: string, txid: string) {
  const r = await submitBinanceTxid(chatId, depId, txid, null);
  const { data: row } = await db.from("binance_deposits").select("status").eq("id", depId).eq("telegram_id", chatId).maybeSingle();
  return { message: stripTags(r.message), credited: row?.status === "credited" };
}

/* ---------- Website Mobile View: Support / Referral Store / Freebies for the connected bot user ---------- */
const plainText = (h: string) => h.replace(/<tg-emoji[^>]*>.*?<\/tg-emoji>/g, "").replace(/<br\s*\/?>/g, "\n").replace(/<[^>]+>/g, "")
  .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').trim();

export async function webSupportInfo() {
  const s = await getSettings();
  const link = (s["support_link"] || "").trim() || DEFAULT_SUPPORT_LINK;
  return {
    body: plainText((s["support_text"] || "").trim() || "Contact our support team."),
    rules: (s["support_rules"] || "").trim() ? plainText(s["support_rules"]!).split("\n").map((l) => l.replace(/^•\s*/, "")).filter(Boolean) : null,
    link, handle: supportHandle(link),
    emails: (s["emails_trials_link"] || "").trim() || DEFAULT_EMAILS_LINK,
    startBanner: startBannerUrl(s),
    startCommunity: communityJoinRow(s),
  };
}

export async function webTickets(tid: number) {
  const { data } = await db.from("support_tickets").select("id,ticket_no,subject,status,updated_at,unread_user").eq("telegram_id", tid).order("updated_at", { ascending: false }).limit(20);
  return ((data ?? []) as any[]).map((t) => ({ id: String(t.id), code: ticketCode(t.ticket_no), subject: String(t.subject), status: String(t.status), updated_at: String(t.updated_at), unread: Number(t.unread_user ?? 0) }));
}

export async function webTicketMessages(tid: number, ticketId: string) {
  const { data: t } = await db.from("support_tickets").select("id,ticket_no,subject,status").eq("id", ticketId).eq("telegram_id", tid).maybeSingle();
  if (!t) return null;
  const { data: m } = await db.from("support_messages").select("sender,body,created_at").eq("ticket_id", ticketId).order("created_at", { ascending: true }).limit(100);
  await db.from("support_tickets").update({ unread_user: 0 }).eq("id", ticketId);
  return { code: ticketCode((t as any).ticket_no), subject: String((t as any).subject), status: String((t as any).status), messages: ((m ?? []) as any[]).map((x) => ({ sender: String(x.sender), body: String(x.body), at: String(x.created_at) })) };
}

export async function webCreateTicket(tid: number, body: string) {
  const user = await getUser(tid);
  if (!user || (user as any).is_banned) return null;
  const t = await createTicket(user, body);
  return t ? { id: String((t as any).id), code: ticketCode((t as any).ticket_no) } : null;
}

export async function webReplyTicket(tid: number, ticketId: string, body: string) {
  const user = await getUser(tid);
  const { data: t } = await db.from("support_tickets").select("id,status").eq("id", ticketId).eq("telegram_id", tid).maybeSingle();
  if (!user || !t || (t as any).status === "closed") return false;
  await postTicketReply(ticketId, "user", body, (user as any).username || (user as any).first_name || String(tid));
  return true;
}

export async function webReferralStore(tid: number) {
  const user = await getUser(tid);
  if (!user) return null;
  const s = await getSettings();
  await flushReferralCredits(user);
  const [credits, purchases, rewards] = await Promise.all([refCredits(tid), refPurchases(tid), refRewards()]);
  const { count: queued } = await db.from("referral_credit_events").select("id", { count: "exact", head: true }).eq("inviter_telegram_id", tid).eq("status", "pending");
  const { data: requests } = await db.from("referral_reward_requests").select("product_name,credits,status,created_at").eq("telegram_id", tid).order("created_at", { ascending: false }).limit(10);
  return {
    per: Math.max(1, Number(s["referral_credit_per_invite"] || 1)),
    cap: Math.max(1, Number(s["referral_daily_cap"] || 10)),
    link: refLink(s, user), code: String((user as any).ref_code ?? ""), share: shareUrl(s, user),
    referrals: Number((user as any).referral_count ?? 0), credits, queued: Number(queued ?? 0),
    rewards: rewards.map((r) => ({ id: r.id, name: plainText(r.name), credits: r.credits })),
    purchases: purchases.slice(0, 10).map((p) => ({ name: plainText(p.name), credits: p.credits, at: p.created_at })),
    requests: ((requests ?? []) as any[]).map((r) => ({ name: String(r.product_name), credits: Number(r.credits), status: String(r.status) })),
  };
}

export async function webClaimReward(tid: number, rewardId: string) {
  const user = await getUser(tid);
  if (!user || (user as any).is_banned) return { ok: false, message: "This account is not available." };
  const r = await claimRefReward(user, rewardId);
  return { ok: r.text.startsWith("✅"), message: plainText(r.text) };
}

export async function webFreebiesText() {
  const s = await getSettings();
  return plainText((s["freebies_text"] || "").trim() || "No freebies right now. Check back later!");
}


// ───────── Telegram Stars (bot only) ─────────
async function startStarsPayment(chatId: number, usd: number, checkout: Record<string, unknown> | null): Promise<{ error: string } | { row: any; stars: number }> {
  const settings = await getSettings();
  if (!starsEnabled(settings)) return { error: "Telegram Stars is currently unavailable." };
  const amount = Math.round(usd * 100) / 100;
  const stars = usdToStars(amount, starsPerUsd(settings));
  if (stars < 1) return { error: "Invalid amount." };
  const { data: row, error } = await db.from("binance_deposits").insert({
    telegram_id: chatId, kind: "stars", amount_usdt: amount, status: "pending",
    expires_at: new Date(Date.now() + 30 * 60_000).toISOString(),
    meta: { ...(checkout ?? {}), stars, stars_rate: starsPerUsd(settings) },
  } as any).select("*").single();
  if (error || !row) return { error: "Could not create the payment. Please try again." };
  const title = checkout ? "QORIX order" : "QORIX wallet top-up";
  const description = checkout ? String((checkout as any).summary || "Digital order").slice(0, 250) : `Add ${money(amount)} to your wallet`;
  const res = await tg("sendInvoice", {
    chat_id: chatId, title, description, payload: starsPayload(row.id), currency: "XTR",
    prices: [{ label: title, amount: stars }],
  });
  if (!res.ok) {
    await db.from("binance_deposits").update({ status: "failed" }).eq("id", row.id).eq("status", "pending");
    return { error: "Could not create the Stars invoice. Please try again." };
  }
  return { row, stars };
}

async function handleStarsPreCheckout(q: any) {
  const answer = (ok: boolean, error_message?: string) => tg("answerPreCheckoutQuery", { pre_checkout_query_id: q.id, ok, ...(ok ? {} : { error_message }) });
  const id = parseStarsPayload(q.invoice_payload);
  if (!id || q.currency !== "XTR") return void (await answer(false, "Invalid payment."));
  const { data: row } = await db.from("binance_deposits").select("*").eq("id", id).maybeSingle();
  const fresh = row && row.kind === "stars" && row.status === "pending" && Number(row.telegram_id) === Number(q.from?.id)
    && Number((row.meta as any)?.stars) === Number(q.total_amount) && new Date(row.expires_at).getTime() - Date.now() > 60_000;
  if (!fresh) return void (await answer(false, "This payment has expired. Please start again."));
  if (Array.isArray((row.meta as any)?.items)) {
    const { data: orders } = await db.from("orders").select("status").contains("meta", { deposit_id: id });
    if (!orders?.length || orders.some((o: any) => o.status !== "awaiting_payment")) return void (await answer(false, "This order is no longer open."));
  }
  await answer(true);
}

async function handleStarsPaid(msg: any) {
  const p = msg.successful_payment;
  const chatId = Number(msg.chat?.id);
  const charge = String(p?.telegram_payment_charge_id ?? "");
  const id = parseStarsPayload(p?.invoice_payload);
  const refund = async (why: string) => {
    if (charge) await tg("refundStarPayment", { user_id: Number(msg.from?.id), telegram_payment_charge_id: charge }).catch(() => {});
    await sendMessage(chatId, `⚠️ ${why}\nYour Stars were refunded.`).catch(() => {});
  };
  if (!id || !charge || p.currency !== "XTR") return await refund("Payment could not be matched.");
  const { data: row } = await db.from("binance_deposits").select("*").eq("id", id).maybeSingle();
  if (!row || row.kind !== "stars" || Number(row.telegram_id) !== chatId || Number((row.meta as any)?.stars) !== Number(p.total_amount)) return await refund("Payment could not be matched.");
  if (row.status === "credited") return;
  const s = await getSettings();
  try {
    const meta = row.meta as any;
    if (Array.isArray(meta?.items)) {
      const res = await fulfillCheckout(chatId, meta, "stars", `stars:${charge}`, row.id, Number(row.amount_usdt));
      await sendMessage(chatId, res.text, res.kb);
    } else {
      const { data, error } = await db.rpc("settle_stars_deposit" as any, { _deposit_id: row.id, _charge_id: charge, _stars: Number(p.total_amount) });
      if (error) throw error;
      if ((data as any)?.changed) await sendMessage(chatId, `✅ Telegram Stars payment received. Added <b>${money(row.amount_usdt)}</b> to your wallet.`, [[uiBtn(s, "com_wallet", "wallet")]]);
    }
  } catch (error) {
    console.error("Stars settlement failed", error);
    const { data: again } = await db.from("binance_deposits").select("status").eq("id", row.id).maybeSingle();
    if (again?.status !== "credited") await refund("We could not complete this payment.");
  }
}
