// Server-only client for reseller supplier APIs (Qamify-compatible).
// Never expose supplier names/branding to end users — this is internal only.
import { isInsightStore, insightBalance, insightProducts, insightOrder } from "./insight.server";
import { isDanteHub, danteBalance, danteProducts, danteOrder, danteOrderStatus } from "./dantehub.server";
import { isToolverio, toolverioBalance, toolverioProducts, toolverioOrder, toolverioOrderStatus } from "./toolverio.server";
import { isResellCore, resellCoreBalance, resellCoreProducts, resellCoreOrder, resellCoreOrderStatus } from "./resellcore.server";
import { isPremiumBhai, premiumBhaiBalance, premiumBhaiProducts, premiumBhaiOrder } from "./premiumbhai.server";
import { supplierOrderState, supplierOrderWaiting } from "./customer-inputs";

export type SupplierRow = {
  id: string;
  key: string;
  name: string;
  base_url: string;
  api_key?: string | null;
  markup_percent?: number | null;
  markup_fixed?: number | null;
  /** Supplier currency units per 1 USD; required for non-USD catalogues. */
  cost_conversion_rate?: number | null;
};

export type SupplierProduct = {
  external_id: string;
  name: string;
  description: string | null;
  cost_price: number;
  stock: number;
  currency: string;
  min_qty: number;
  raw: any;
};

/** Extra product details pulled out of the complete supplier payload. */
export type SupplierDetails = {
  image_url: string | null;
  delivery_time: string | null;
  important_note: string | null;
  quick_guide: string | null;
  description: string | null;
};

const DETAIL_KEYS = {
  description: [
    "description",
    "description_text",
    "description_html",
    "details",
    "product_details",
    "product_detail",
    "long_description",
    "short_description",
    "about",
    "overview",
    "content",
    "body",
    "info",
  ],
  image: [
    "delivery_media",
    "image_url",
    "imageUrl",
    "image",
    "images",
    "thumbnail",
    "thumb",
    "thumbnail_url",
    "icon_url",
    "banner",
    "banner_url",
    "photo",
    "photo_url",
    "picture",
    "cover",
    "cover_url",
    "media",
    "preview",
    "preview_url",
  ],

  delivery: ["expiration", "expiry", "warranty", "warranty_text", "warranty_period", "duration", "validity", "delivery_time", "delivery_speed"],
  important: [
    "important_note",
    "important_notes",
    "important",
    "note",
    "notes",
    "terms",
    "terms_of_use",
    "warning",
    "policy",
    "rules",
  ],
  guide: [
    "quick_guide",
    "quick_setup",
    "setup",
    "setup_guide",
    "guide",
    "instructions",
    "instruction",
    "how_to_use",
    "how_to_setup",
    "how_to_activate",
    "usage",
    "usage_instructions",
    "manual",
    "tutorial",
    "redeem_instructions",
    "redeem_guide",
    // Vexoran Shoppie sends the activation walkthrough here.
    "delivery_instructions",
    "delivery_instruction",
    "activation_instructions",
    "activation_guide",
  ],
} as const;

function keyName(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function cleanSupplierText(value: string) {
  return value
    // Keep the supplier's Premium emoji: turn their markup into the same
    // `{ce:id:glyph}` token the rest of the pipeline understands, so the bot can
    // re-emit a real <tg-emoji> instead of dropping the icon.
    .replace(
      /<tg-emoji[^>]*emoji-id=["']?(\d+)["']?[^>]*>(.*?)<\/tg-emoji>/gis,
      (_m, id: string, glyph: string) => `{ce:${id}:${glyph.replace(/<[^>]+>/g, "").trim()}}`,
    )
    .replace(/<tg-emoji[^>]*>(.*?)<\/tg-emoji>/gis, "$1")

    .replace(/<br\s*\/?>(?=.)/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6]|blockquote|tr)>/gi, "\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\r/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function textValue(value: any): string | null {
  if (typeof value === "string") {
    const text = cleanSupplierText(value);
    return text || null;
  }
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) {
    const values = value.map(textValue).filter((item): item is string => Boolean(item));
    return values.length ? values.join("\n") : null;
  }
  return null;
}

function valuesForKeys(raw: any, keys: readonly string[], depth = 0): string[] {
  if (!raw || depth > 4 || typeof raw !== "object") return [];
  const wanted = new Set(keys.map(keyName));
  const values: string[] = [];
  for (const [key, value] of Object.entries(raw)) {
    if (wanted.has(keyName(key))) {
      const text = textValue(value);
      if (text) values.push(text);
    }
  }
  for (const value of Object.values(raw)) {
    if (value && typeof value === "object") values.push(...valuesForKeys(value, keys, depth + 1));
  }
  return values;
}

function firstValue(raw: any, keys: readonly string[]) {
  return valuesForKeys(raw, keys)[0] ?? null;
}

function longestValue(raw: any, keys: readonly string[]) {
  return valuesForKeys(raw, keys).sort((a, b) => b.length - a.length)[0] ?? null;
}

const ALL_HEADINGS = [
  "important note",
  "important notes",
  "important",
  "note",
  "notes",
  "warning",
  "terms",
  "policy",
  "quick guide",
  "quick setup",
  "setup",
  "instruction",
  "instructions",
  "how to use",
  "how to fix errors",
  "usage",
  "guide",
  "redeem instructions",
  "redeem link",
  "login link",
  "product details",
  "details",
  "description",
  "duration",
  "expiration",
  "expiry",
  "validity",
  "warranty",
  // FatBunny Hub writes these as plain uppercase lines with no colon.
  "how to place an order",
  "how to place order",
  "how to order",
  "how to buy",
  "order steps",
  "requirements",
  "requirement",
  "benefits",
  "benefit",
];

const escapeRe = (item: string) => item.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Optional leading bullet / emoji decoration before a heading word. */
const LEAD = "(?:[^\\p{L}\\p{N}\\n]{0,6})";

function headingRe(headings: string[], anchored: boolean) {
  // The colon is optional when the heading sits alone on its own line
  // ("🛒 HOW TO PLACE AN ORDER"), which is how FatBunny Hub formats them.
  return new RegExp(
    `${anchored ? "(?:^|\\n)" : "\\n"}[ \\t]*${LEAD}[ \\t]*(?:${headings.map(escapeRe).join("|")})[ \\t]*(?::[ \\t]*\\n?|[ \\t]*\\n)`,
    "iu",
  );
}


/**
 * Pull a labelled section ("🔗 Instructions: …") out of the supplier's
 * description and return the section plus the description without it, so the
 * bot never prints the same block twice.
 */
function splitSection(
  text: string | null,
  headings: string[],
  singleLine = false,
): { value: string | null; rest: string | null } {
  if (!text) return { value: null, rest: text };
  const match = headingRe(headings, true).exec(text);
  if (!match || match.index < 0) return { value: null, rest: text };
  const start = match.index + match[0].length;
  const remainder = text.slice(start);

  if (singleLine) {
    // "⏳ Expiration: 24 hours" — the value is the rest of that one line only.
    const line = remainder.split("\n")[0]?.trim() ?? "";
    if (!line) return { value: null, rest: text };
    const rest = (text.slice(0, match.index) + remainder.slice(line.length))
      .replace(/\n{3,}/g, "\n\n")
      .trim();
    return { value: line, rest: rest || null };
  }

  const next = headingRe(
    ALL_HEADINGS.filter((item, index, all) => all.indexOf(item) === index),
    false,
  ).exec(remainder);
  const body = (next ? remainder.slice(0, next.index) : remainder).trim();
  if (!body) return { value: null, rest: text };
  const rest = (text.slice(0, match.index) + (next ? remainder.slice(next.index) : ""))
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { value: body, rest: rest || null };
}




/** Pull the first usable image URL out of strings, arrays or `{ url }` objects. */
function imageValue(raw: any, depth = 0): string | null {
  if (!raw || depth > 4 || typeof raw !== "object") return null;
  const wanted = new Set(DETAIL_KEYS.image.map(keyName));
  const pick = (value: any): string | null => {
    if (typeof value === "string") {
      const url = value.trim();
      return /^(https?:\/\/|data:image\/)/i.test(url) ? url : null;
    }
    if (Array.isArray(value)) {
      for (const item of value) {
        const found = pick(item);
        if (found) return found;
      }
      return null;
    }
    if (value && typeof value === "object") {
      for (const k of ["url", "src", "href", "large", "original", "full", "path"]) {
        const found = pick((value as any)[k]);
        if (found) return found;
      }
    }
    return null;
  };
  for (const [key, value] of Object.entries(raw)) {
    if (wanted.has(keyName(key))) {
      const found = pick(value);
      if (found) return found;
    }
  }
  for (const value of Object.values(raw)) {
    if (value && typeof value === "object") {
      const found = imageValue(value, depth + 1);
      if (found) return found;
    }
  }
  return null;
}

/** Normalise Qamify/Vexoran/Canboso fields while retaining the supplier's full text. */
/**
 * Some supplier items are flagged as manual delivery / not API-orderable.
 * They are still imported, but must never be sold as auto-delivery.
 */
export function supplierDeliveryType(raw: any): "auto" | "manual" {
  const r = raw ?? {};
  return r.api_orderable === false || r.manual_delivery === true ? "manual" : "auto";
}

export function detailsFromRaw(raw: any): SupplierDetails {
  const r = raw ?? {};
  let description = longestValue(r, DETAIL_KEYS.description);

  // Sections that live inside the description are moved out of it, so the bot
  // shows "Description / Important / Quick guide" once each instead of a wall
  // of duplicated text.
  const take = (
    keys: readonly string[],
    headings: string[],
    singleLine = false,
    allowEmptyRest = false,
  ) => {
    const direct = firstValue(r, keys);
    if (direct) return direct;
    const split = splitSection(description, headings, singleLine);
    // Never empty the description entirely — a supplier whose whole text is one
    // labelled block should keep showing that text as the description, unless
    // that block is clearly a step-by-step guide (FatBunny Hub) which reads far
    // better under its own "Quick Guide" card.
    if (!split.value || (!split.rest && !allowEmptyRest)) return null;
    description = split.rest;
    return split.value;
  };

  let important = take(DETAIL_KEYS.important, ["important note", "important notes", "important", "note", "notes", "warning"]);
  const guide = take(
    DETAIL_KEYS.guide,
    [
      "quick guide",
      "quick setup",
      "setup",
      "instruction",
      "instructions",
      "how to use",
      "redeem instructions",
      "guide",
      // FatBunny Hub puts the ordering walkthrough under these headings.
      "how to place an order",
      "how to place order",
      "how to order",
      "how to buy",
      "order steps",
      "requirements",
      "requirement",
    ],
    false,
    true,
  );

  const duration = take(DETAIL_KEYS.delivery, ["duration", "warranty", "validity", "expiration", "expiry"], true);

  // Newer supplier APIs (Vexoran 2026) send a machine-readable warranty flag
  // ("none" | "full") instead of free text. Turn it into a readable line.
  const warrantyRaw = String(firstValue(r, ["warranty_type", "warrantyType"]) ?? "").trim().toLowerCase();
  let warrantyLabel =
    warrantyRaw === "full" ? "Full warranty" : warrantyRaw === "none" ? "No warranty" : null;

  // FatBunny Hub carries the warranty only inside the product title
  // ("… 3 months full warranty", "… warranty not included").
  if (!warrantyLabel) {
    const title = String(firstValue(r, ["name", "title", "product_name"]) ?? "");
    if (/warranty\s*(?:is\s*)?not\s*included|no\s*warranty|without\s*warranty/i.test(title)) {
      warrantyLabel = "No warranty";
    } else if (/full\s*warranty/i.test(title)) {
      warrantyLabel = "Full warranty";
    } else {
      const span = /(\d+)\s*(day|week|month|year)s?\s*warranty/i.exec(title);
      if (span) warrantyLabel = `${span[1]} ${span[2]!.toLowerCase()}${Number(span[1]) > 1 ? "s" : ""} warranty`;
    }
  }




  // Suppliers often write the warning as a bare "⚠️ …" paragraph with no label.
  if (!important && description) {
    const blocks = description.split(/\n{2,}/);
    const index = blocks.findIndex((b) => /^\s*(⚠️?|❗️?|🚨)/u.test(b));
    if (index >= 0) {
      important = (blocks[index] ?? "").replace(/^\s*(⚠️?|❗️?|🚨)\s*/u, "").trim() || null;
      const rest = blocks.filter((_, i) => i !== index).join("\n\n").trim();
      if (important && rest) description = rest;
      else important = null;
    }
  }

  return {
    description: description?.trim() || null,
    image_url: imageValue(r),
    delivery_time: duration || warrantyLabel,
    important_note: important,
    quick_guide: guide,
  };


}


function apiKeyFor(s: SupplierRow): string {
  const envName = `${s.key.toUpperCase().replace(/[^A-Z0-9]/g, "_")}_API_KEY`;
  // A key explicitly saved for this supplier is the admin's newest choice.
  // Fall back to the deployment secret only when no panel key is stored.
  const key = s.api_key?.trim() || process.env[envName]?.trim() || "";
  if (!key) throw new Error(`Missing API key for supplier "${s.key}" (secret ${envName})`);
  return key;
}

function supplierLog(event: string, data: Record<string, unknown>) {
  try {
    console.log(`[supplier-api] ${event} ${JSON.stringify(data)}`);
  } catch {
    console.log(`[supplier-api] ${event}`);
  }
}

async function call(
  s: SupplierRow,
  path: string,
  init: { method?: string; body?: any; headers?: Record<string, string>; oneShot?: boolean } = {},
) {
  const canbosoCall = isCanboso(s);
  const techSellCall = isTechSellPro(s);
  const vexoranCall = isActionDialect(s);
  if (techSellCall) assertTechSellProBase(s);
  const legacyBase = (s.base_url || "https://api.qamify.site").replace(/\/$/, "");
  const bases: string[] = canbosoCall
    ? ["https://canboso.com"]
    : vexoranCall && !isMailReader(s)
      // Respect the endpoint saved for this supplier first. Some Vexoran
      // reseller keys are scoped to a dedicated deployment and return 401
      // when sent to the generic host.
      ? Array.from(new Set([legacyBase, "https://api.vexoran.app"]))
      : [legacyBase];

  const key = apiKeyFor(s);
  // Canboso's public buyer API authenticates with a `key` query/body param only.
  // TechSell Pro instead requires X-API-KEY on every request.
  const auth: Record<string, string> = canbosoCall
    ? {}
    : techSellCall
      ? { "X-API-KEY": key }
      : { Authorization: `Bearer ${key}` };
  if (canbosoCall && init.body) init = { ...init, body: { key, ...init.body } };

  // Vexoran runs on a Supabase edge function; different reseller deployments
  // read the key from a different header (or a query param). Try each style
  // and keep the first one that is not rejected with 401/403.
  const authVariants: Array<{ headers: Record<string, string>; query?: string }> = vexoranCall
    ? [
        { headers: { Authorization: `Bearer ${key}`, apikey: key } },
        { headers: { "x-api-key": key } },
        { headers: { apikey: key } },
        { headers: {}, query: `api_key=${encodeURIComponent(key)}` },
      ]
    : [{ headers: auth }];

  // Canboso rate-limits by server IP. Retrying the same request extends its
  // nginx penalty window, so make only one attempt for that supplier.
  const writeRequest = (init.method ?? "GET").toUpperCase() !== "GET";
  const maxAttempts = canbosoCall || techSellCall || writeRequest || init.oneShot ? 1 : 3;

  let lastErr: unknown = null;
  for (let b = 0; b < bases.length; b++) {
    const base = bases[b];
    if (!base) continue;
    const baseUrl = canbosoCall
      ? `${base}${path}${path.includes("?") ? "&" : "?"}key=${encodeURIComponent(key)}`
      : `${base}${path}`;
    const startedAt = Date.now();
    try {
      let res: Response | null = null;
      let text = "";
      for (let v = 0; v < authVariants.length; v++) {
        const variant = authVariants[v];
        if (!variant) continue;
        const url = variant.query
          ? `${baseUrl}${baseUrl.includes("?") ? "&" : "?"}${variant.query}`
          : baseUrl;
        for (let attempt = 0; attempt < maxAttempts; attempt++) {
          res = await fetch(url, {
            method: init.method ?? "GET",
            ...(init.oneShot || techSellCall ? { redirect: 'manual' as const, signal: AbortSignal.timeout(12000) } : {}),
            headers: {
              ...variant.headers,
              "Content-Type": "application/json",
              Accept: "application/json",
              ...(init.headers ?? {}),
            },
            ...(init.body ? { body: JSON.stringify(init.body) } : {}),
          });
          text = await res.text();
          if (res.status !== 429) break;
          let retryAfter = Number(res.headers.get("retry-after") ?? 0);
          try {
            const j = JSON.parse(text);
            retryAfter = retryAfter || Number(j?.rateLimit?.retryAfter ?? 0);
          } catch {}
          if (attempt === maxAttempts - 1) break;
          await new Promise((r) =>
            setTimeout(r, Math.min(8000, Math.max(1500, retryAfter * 1000)) + attempt * 1000),
          );
        }
        if (init.oneShot || !res || (res.status !== 401 && res.status !== 403)) break;
      }


      if (!res) throw new Error(`Supplier request failed (${path})`);

      let json: any = null;
      try {
        json = text ? JSON.parse(text) : null;
      } catch {
        json = null;
      }

      if (json == null) {
        const snippet = text.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
        throw new Error(`HTTP ${res.status} at ${path}${snippet ? ` — ${snippet}` : " — non-JSON response"}`);
      }
      const techSellFailed = techSellCall && String(json?.status ?? "").toLowerCase() === "error";
      if (!res.ok || json?.ok === false || json?.success === false || techSellFailed) {
        const msg =
          (typeof json?.error === "string" ? json.error : json?.error?.message) ||
          json?.message ||
          json?.error_description ||
          json?.code ||
          (techSellFailed ? json?.status : null) ||
          `HTTP ${res.status}`;
        const rateLimited = res.status === 429 || json?.code === "RATE_LIMITED";
        const err = new Error(
          rateLimited && canbosoCall
            ? `Canboso blocked the request with their server-IP rate limit. This is not an API endpoint or database error. Ask Canboso support to fix the API server IP limit/whitelist. (${path})`
            : `${msg} (${path})`,
        );
        // Rate-limit means the endpoint exists — don't let callAny fall through to wrong paths.
        if (rateLimited) (err as any).rateLimited = true;
        (err as any).rateLimitedFlag = rateLimited;
        // Explicit rejection only; transport errors/5xx/empty delivery remain unknown.
        (err as any).deliveryOutcome = ((res.status >= 400 && res.status < 500 && res.status !== 408) || (res.ok && (json?.ok === false || json?.success === false))) ? "rejected" : "unknown";
        throw err;
      }
      supplierLog("ok", {
        supplier: s.key,
        base,
        path,
        status: res.status,
        ms: Date.now() - startedAt,
        fallback: b > 0,
      });
      return json;
    } catch (e: any) {
      lastErr = e;
      const isLast = b === bases.length - 1;
      supplierLog("fail", {
        supplier: s.key,
        base,
        path,
        ms: Date.now() - startedAt,
        error: String(e?.message ?? e).slice(0, 200),
        willFallback: !init.oneShot && !isLast && !e?.rateLimited && (!writeRequest || e?.deliveryOutcome === "rejected"),
      });
      // Rate limits mean the host answered — don't switch hosts for those.
      if (init.oneShot || isLast || e?.rateLimited || (writeRequest && e?.deliveryOutcome !== "rejected")) throw e;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(`Supplier request failed (${path})`);
}


/** Supplier B (Vexoran / MailReader) uses one endpoint with ?action=... instead of REST paths. */
function isActionDialect(s: SupplierRow) {
  return /vexoran/i.test(s.key) || /reseller-api/i.test(s.base_url || "") || isMailReader(s);
}

/** MailReader reseller API: /api/reseller?action=products|balance|order, Bearer key. */
function isMailReader(s: SupplierRow) {
  return /mailreader/i.test(s.key) || /mailreader\.tech/i.test(s.base_url || "") || /\/api\/reseller$/i.test((s.base_url || "").replace(/\/$/, ""));
}

/** TechSell Pro: one api_v1.php endpoint, X-API-KEY auth and ?action=... reads. */
function isTechSellPro(s: SupplierRow) {
  if (/techsellpro/i.test(s.key)) return true;
  try {
    return /(^|\.)techsellpro\.com$/i.test(new URL(s.base_url || "https://bot.techsellpro.com/api_v1.php").hostname);
  } catch {
    return false;
  }
}

/** True when the supplier documents that a repeated request ID returns the original order and never charges again. */
export function supplierReplaysRequestId(s: SupplierRow): boolean {
  // Dantehub returns the original order for a repeated `ref` (duplicate: true).
  // Toolverio returns the same order for a repeated Idempotency-Key with the same body.
  // PremiumBhai documents its idempotency key as preventing duplicate charges on retry.
  // ResellCore returns the same order (replayed: true) for a repeated Idempotency-Key and body.
  return isTechSellPro(s) || isDanteHub(s) || isToolverio(s) || isPremiumBhai(s) || isResellCore(s);
}

/** Routeis documents GET /orders?externalOrderId=... for lost responses. */
export function supplierSupportsOrderLookup(s: SupplierRow): boolean {
  return isRouteis(s);
}

/** Read an existing Routeis purchase only. Missing/processing orders never create a new one. */
export async function supplierRecoverOrder(
  s: SupplierRow, requestId: string, qty: number,
): Promise<{ code: string | null; items: string[] }> {
  if (!supplierSupportsOrderLookup(s)) throw new Error("Supplier order lookup is unavailable; manual review required");
  const base = new URL(s.base_url);
  if (base.protocol !== "https:" || base.hostname !== "api.cmpdr.dev" ||
    base.username || base.password || base.search || base.hash || base.port ||
    !["", "/"].includes(base.pathname)) throw new Error("Unsupported supplier lookup address");
  // Initial Routeis purchases use the same sanitized 64-character reference.
  const externalOrderId = requestId.replace(/[^A-Za-z0-9._:-]/g, "").slice(0, 128).padEnd(8, "0").slice(0, 64);
  const list = await call(s, `/v1/orders?externalOrderId=${encodeURIComponent(externalOrderId)}&page=1&limit=20`, { oneShot: true });
  const rows = Array.isArray(list?.data) ? list.data : Array.isArray(list?.orders) ? list.orders : [];
  const matches = rows.filter((row: any) => row?.externalOrderId === externalOrderId);
  if (matches.length !== 1 || !matches[0]?.orderCode) throw new Error("Original supplier order not uniquely found; manual review required — no new purchase made");
  const code = String(matches[0].orderCode);
  const detail = await call(s, `/v1/orders/${encodeURIComponent(code)}`, { oneShot: true });
  if (detail?.externalOrderId !== externalOrderId || detail?.orderCode !== code || Number(detail?.quantity) !== qty)
    throw new Error("Supplier order reference or quantity mismatch; manual review required");
  if (String(detail?.status ?? "").toUpperCase() !== "COMPLETED")
    throw new Error("Original supplier order is not completed yet; no new purchase made");
  const raw = firstDeliveryItems(detail?.lines, detail?.delivery?.lines, detail?.delivery?.content);
  const items = splitBulkDelivery(raw.map(formatDeliveryItem).filter(Boolean), qty);
  if (items.length !== qty) throw new Error("Original supplier delivery is incomplete; manual review required");
  return { code, items };
}

function assertTechSellProBase(s: SupplierRow) {
  try {
    const url = new URL(s.base_url);
    if (
      url.protocol !== "https:" ||
      url.hostname !== "bot.techsellpro.com" ||
      url.pathname.replace(/\/+$/, "") !== "/api_v1.php" ||
      url.username || url.password || url.search || url.hash || url.port
    ) throw new Error("invalid");
  } catch {
    throw new Error("Unsupported TechSell Pro API address");
  }
}

/** Supplier C (Canboso) uses REST paths but its own envelope/field names. */
// Documented public buyer API (https://canboso.com/api/swagger).
const CANBOSO_ME_PATHS = ["/api/v2/telegram-buyer/balance"];
const CANBOSO_PRODUCT_PATHS = ["/api/v2/telegram-buyer/products"];
const CANBOSO_ORDER_PATHS = ["/api/v2/telegram-buyer/purchase"];

function isCanboso(s: SupplierRow) {
  return /canboso/i.test(s.key) || /canboso\.com/i.test(s.base_url || "");
}

/** DigitalCore (digitalcore.top): REST /api/user/*, Api-Key/Bearer auth, bare JSON arrays. */
function isDigitalCore(s: SupplierRow) {
  return /digitalcore/i.test(s.key) || /digitalcore\.top/i.test(s.base_url || "");
}

/** VEXORIX: REST /api/reseller/*, X-Reseller-Key or Bearer auth, idempotent orders. */
function isVexorix(s: SupplierRow) {
  return /vexorix/i.test(s.key) || /207-148-64-141\.sslip\.io/i.test(s.base_url || "");
}

/** Prime Labs API v1 (prime-labs.tech/api/v1): Bearer key, Idempotency-Key on orders. */
function isPrimeLabs(s: SupplierRow) {
  return /primelabs|prime-labs/i.test(s.key) || /prime-labs\.tech|mylabsstore\.com/i.test(s.base_url || "");
}

function primeBase(s: SupplierRow) {
  const b = (s.base_url || "https://prime-labs.tech/api/v1").replace(/\/+$/, "");
  return /\/api\/v1$/.test(b) ? "" : "/api/v1";
}

/** Partner API v1 at api.cmpdr.dev: Bearer auth, idempotent POST /v1/orders. */
function isRouteis(s: SupplierRow) {
  return /routeis/i.test(s.key) || /cmpdr\.dev/i.test(s.base_url || "");
}

function vexorixList(j: any): any[] {
  if (Array.isArray(j)) return j;
  return j?.products ?? j?.data?.products ?? j?.data?.items ?? (Array.isArray(j?.data) ? j.data : null) ?? j?.items ?? [];
}

function vexorixProduct(p: any): SupplierProduct | null {
  const id = p?.id ?? p?.product_id ?? p?.slug;
  if (id == null || String(id).trim() === "") return null;
  const price = p.price?.amount ?? p.price ?? p.unit_price ?? p.price_usdt ?? 0;
  // `available` is a true/false flag in Vexorix replies — never read it as a count.
  const num = (v: unknown) => (typeof v === "number" || (typeof v === "string" && v.trim() !== "" && !isNaN(Number(v))) ? Number(v) : null);
  const stock =
    num(p.stock?.available) ?? num(p.stock) ?? num(p.in_stock_count) ?? num(p.available) ?? 0;
  return {
    external_id: String(id),
    name: String(p.name ?? p.title ?? id),
    description: p.description ? String(p.description) : null,
    cost_price: Number(price) || 0,
    stock: Math.max(0, Number(stock) || 0),
    currency: "USD",
    min_qty: Math.max(1, Number(p.min_qty ?? p.min_quantity ?? 1) || 1),
    raw: p,
  };
}

function digitalCoreProduct(p: any): SupplierProduct | null {
  const id = p?.id ?? p?.slug;
  if (id == null || String(id).trim() === "") return null;
  const tiers = Array.isArray(p.tiers) ? p.tiers : [];
  // Cost = the single-unit price (first tier), never the bulk "priceFrom".
  const first = tiers.find((t: any) => Number(t?.minQty) <= 1) ?? tiers[0];
  return {
    external_id: String(id),
    name: String(p.name ?? id),
    description: p.description ? String(p.description) : null,
    cost_price: Number(p.price ?? first?.price ?? 0),
    stock: Math.max(0, Number(p.stock) || 0),
    currency: "USD",
    min_qty: 1,
    raw: p,
  };
}

function techSellProProduct(p: any, inrPerUsd: number): SupplierProduct | null {
  const id = p?.code ?? p?.product_code;
  if (id == null || String(id).trim() === "") return null;
  const inrCost = Number(p.price);
  if (!Number.isFinite(inrCost) || inrCost < 0) throw new Error(`Invalid TechSell Pro price for ${String(id)}`);
  const requiresInput = String(p?.type ?? "").toLowerCase() === "activation" || Boolean(String(p?.needs ?? "").trim());
  return {
    external_id: String(id),
    name: String(p.name ?? p.title ?? id),
    description: p.description ? String(p.description) : null,
    // Store costs in the shop's USD unit; raw keeps the untouched INR payload.
    cost_price: inrCost / inrPerUsd,
    stock: Math.max(0, Number(p.stock) || 0),
    currency: "USD",
    min_qty: Math.max(1, Number(p.min_qty ?? 1) || 1),
    raw: requiresInput ? { ...p, api_orderable: false, manual_delivery: true, delivery_mode: "manual" } : p,
  };
}

function actionPath(action: string, extra = "") {
  return `?action=${action}${extra}`;
}

/** Try a list of candidate REST paths (docs vary per deployment) and use the first that answers. */
async function callAny(
  s: SupplierRow,
  paths: string[],
  init: { method?: string; body?: any; headers?: Record<string, string> } = {},
) {
  let lastErr: unknown = null;
  let first = true;
  for (const p of paths) {
    // Space out candidate-path attempts so strict per-IP limiters don't trip.
    if (!first) await new Promise((r) => setTimeout(r, 2000));
    first = false;
    try {
      return await call(s, p, init);
    } catch (e) {
      lastErr = e;
      if ((e as any)?.rateLimited) throw e;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error("Supplier request failed");
}

export async function supplierPing(s: SupplierRow) {
  if (isPremiumBhai(s)) {
    await premiumBhaiBalance(s);
    return { ok: true as const, status: "active" };
  }
  if (isResellCore(s)) {
    await resellCoreBalance(s);
    return { ok: true as const, status: "active" };
  }
  if (isToolverio(s)) {
    await toolverioBalance(s);
    return { ok: true as const, status: "active" };
  }
  if (isDanteHub(s)) {
    await danteBalance(s);
    return { ok: true as const, status: "active" };
  }
  if (isInsightStore(s)) {
    await insightBalance(s);
    return { ok: true as const, status: "active" };
  }
  if (isTechSellPro(s)) {
    const j = await call(s, actionPath("balance"));
    return { ok: true as const, status: String(j?.status ?? "active") };
  }
  if (isPrimeLabs(s)) {
    await call(s, `${primeBase(s)}/me`);
    return { ok: true as const, status: "active" };
  }
  if (isRouteis(s)) {
    await call(s, "/v1/balance");
    return { ok: true as const, status: "active" };
  }
  if (isVexorix(s)) {
    await call(s, "/api/reseller/me");
    return { ok: true as const, status: "active" };
  }
  if (isDigitalCore(s)) {
    await call(s, "/api/user/me");
    return { ok: true as const, status: "active" };
  }
  if (isActionDialect(s)) {
    // No dedicated ping action: a successful balance read proves the key works.
    const j = await call(s, actionPath("balance"));
    return { ok: true as const, status: String(j?.status ?? "active") };
  }
  if (isCanboso(s)) {
    // No ping route documented: a profile/balance read proves the key works.
    const j = await callAny(s, CANBOSO_ME_PATHS);
    const d = j.data ?? j;
    return { ok: true as const, status: String(d.status ?? "active") };
  }
  const j = await call(s, "/v1/ping");
  return { ok: true as const, status: String(j.status ?? "active") };
}

/** Does this supplier expose the push-webhook API (Vexoran-style ?action=webhooks)? */
export function supplierSupportsWebhooks(s: SupplierRow) {
  return isActionDialect(s) && !isMailReader(s);
}

/** Registered push endpoints at the supplier (secret masked). */
export async function supplierWebhooks(s: SupplierRow) {
  const j = await call(s, actionPath("webhooks"));
  return {
    webhooks: (j.webhooks ?? []) as any[],
    max_endpoints: Number(j.max_endpoints ?? 3),
    events_available: (j.events_available ?? []) as string[],
  };
}

/** Register a push endpoint. The signing secret is only returned once. */
export async function supplierRegisterWebhook(s: SupplierRow, url: string, events: string[], name = "qorix") {
  const j = await call(s, actionPath("webhooks"), { method: "POST", body: { url, events, name } });
  const hook = j.webhook ?? j.endpoint ?? j;
  return {
    id: String(hook.id ?? hook.endpoint_id ?? ""),
    secret: String(hook.secret ?? j.secret ?? ""),
    url: String(hook.url ?? url),
  };
}

/** Remove a push endpoint (used before re-registering with a new URL). */
export async function supplierDeleteWebhook(s: SupplierRow, endpointId: string) {
  return await call(s, actionPath("webhooks", "&op=delete"), { method: "POST", body: { endpoint_id: endpointId } });
}



export async function supplierBalance(s: SupplierRow) {
  if (isInsightStore(s)) return insightBalance(s);
  if (isDanteHub(s)) return danteBalance(s);
  if (isToolverio(s)) return toolverioBalance(s);
  if (isResellCore(s)) return resellCoreBalance(s);
  if (isPremiumBhai(s)) return premiumBhaiBalance(s);
  if (isTechSellPro(s)) {
    const j = await call(s, actionPath("balance"));
    return { balance: Number(j?.balance ?? 0) || 0, currency: String(j?.currency ?? "INR") };
  }
  if (isPrimeLabs(s)) {
    const j = await call(s, `${primeBase(s)}/me`);
    return { balance: Number(j?.user?.balance ?? j?.balance ?? 0) || 0, currency: "USD" };
  }
  if (isRouteis(s)) {
    const j = await call(s, "/v1/balance");
    return { balance: Number(j?.balance ?? 0) || 0, currency: String(j?.currency ?? "USD") };
  }
  if (isVexorix(s)) {
    const j = await call(s, "/api/reseller/me");
    const b = j?.balance ?? j?.wallet?.balance ?? j?.data?.balance ?? j?.account?.balance ?? 0;
    return { balance: Number(typeof b === "object" && b ? (b.amount ?? 0) : b) || 0, currency: "USDT" };
  }
  if (isDigitalCore(s)) {
    const j = await call(s, "/api/user/me");
    return { balance: Number(j?.balance ?? 0), currency: "USD" };
  }
  const j = isCanboso(s)
    ? await callAny(s, CANBOSO_ME_PATHS)
    : await call(s, isActionDialect(s) ? actionPath("balance") : "/v1/balance");
  const b = j.balance ?? j.reseller?.balance ?? j.data?.balance ?? j.wallet?.balance ?? j.data?.wallet?.balance;
  return {
    balance: Number(typeof b === "object" && b ? (b.amount ?? 0) : (b ?? Number(j.balance_cents ?? 0) / 100)),
    currency: String(
      j.walletCurrency ?? j.currency ?? j.data?.currency ?? (isActionDialect(s) ? "USDT" : "USD"),
    ),
  };
}

export async function supplierProducts(s: SupplierRow): Promise<SupplierProduct[]> {
  if (isInsightStore(s)) return insightProducts(s);
  if (isDanteHub(s)) return danteProducts(s);
  if (isToolverio(s)) return toolverioProducts(s);
  if (isResellCore(s)) return resellCoreProducts(s);
  if (isPremiumBhai(s)) return premiumBhaiProducts(s);
  if (isTechSellPro(s)) {
    const inrPerUsd = Number(s.cost_conversion_rate);
    if (!Number.isFinite(inrPerUsd) || inrPerUsd <= 0) {
      throw new Error("Set a positive INR-per-USD cost conversion rate before importing TechSell Pro products");
    }
    const j = await call(s, actionPath("products"));
    if (!Array.isArray(j?.products)) throw new Error("Invalid TechSell Pro catalogue response");
    return j.products.map((p: any) => techSellProProduct(p, inrPerUsd)).filter((p: SupplierProduct | null): p is SupplierProduct => p !== null);
  }
  if (isPrimeLabs(s)) {
    const all: any[] = [];
    for (let offset = 0; offset < 5000; offset += 200) {
      const j = await call(s, `${primeBase(s)}/products?limit=200&offset=${offset}`);
      const page: any[] = Array.isArray(j) ? j : (j?.products ?? j?.data ?? j?.items ?? []);
      all.push(...page);
      if (page.length < 200) break;
    }
    return all
      .filter((p) => p?.id != null)
      // Activation/manual products need extra buyer steps, so only instant-delivery types are listed.
      .filter((p) => {
        const t = String(p.stock?.type ?? p.delivery_mode ?? "limited");
        return t === "limited" || t === "unlimited";
      })
      .map((p) => {
        const t = String(p.stock?.type ?? p.delivery_mode ?? "limited");
        const unit = typeof p.price === "object" && p.price ? p.price.unit : p.price;
        const avail = Number(p.stock?.available ?? 0) || 0;
        const inStock = p.stock?.in_stock !== false;
        return {
          external_id: String(p.id),
          name: String(p.name ?? p.id),
          description: p.description ? String(p.description) : null,
          cost_price: Number(unit ?? p.list_price) || 0,
          stock: t === "unlimited" ? (inStock ? 999 : 0) : Math.max(0, avail),
          currency: "USD",
          min_qty: 1,
          raw: { ...p, duration: p.terms?.duration, warranty: p.terms?.warranty },
        };
      });
  }
  if (isRouteis(s)) {
    const j = await call(s, "/v1/catalog/products?description=true");
    const list: any[] = Array.isArray(j?.data) ? j.data : [];
    return list
      .filter((p) => p?.id != null)
      .map((p) => ({
        external_id: String(p.id),
        name: String(p.name ?? p.productRef ?? p.id),
        description: p.description ? String(p.description) : null,
        cost_price: Number(p.price) || 0,
        stock: Math.max(0, Number(p.stock?.count ?? 0) || 0),
        currency: "USD",
        min_qty: 1,
        raw: p,
      }));
  }
  if (isVexorix(s)) {
    const j = await call(s, "/api/reseller/products");
    return vexorixList(j).map(vexorixProduct).filter((x): x is SupplierProduct => x !== null);
  }
  if (isDigitalCore(s)) {
    const j = await call(s, "/api/user/products");
    const list: any[] = Array.isArray(j) ? j : (j?.products ?? j?.data ?? []);
    return list.map(digitalCoreProduct).filter((x): x is SupplierProduct => x !== null);
  }
  const action = isActionDialect(s);
  const j = action
    ? await call(s, actionPath("products"))
    : isCanboso(s)
      ? await callAny(s, CANBOSO_PRODUCT_PATHS)
      : await call(s, "/v1/products");
  const list: any[] = j.products ?? j.data?.products ?? j.data?.items ?? j.data ?? j.items ?? [];

  if (isCanboso(s)) {
    // Buyer API shape: productId / price{amount,currency} / availability{available}
    const walletCurrency = String(j.walletCurrency ?? "USD");
    return list.flatMap((p) => {
      const rawId = p.productId ?? p.product_id ?? p.id ?? p.uuid ?? p.sku ?? p.code;
      if (rawId == null || String(rawId).trim() === "") {
        supplierLog("skip-product-without-id", { supplier: s.key, name: String(p.name ?? "Product") });
        return [];
      }
      const img = typeof p.image === "string" && p.image ? p.image : null;
      const stockValue =
        p.availability?.available ??
        p.availability?.quantity ??
        p.availability?.qty ??
        p.available_stock ??
        p.stock_quantity ??
        p.quantity ??
        p.stock ??
        0;
      return [{
        external_id: String(rawId),
        name: String(p.name ?? "Product"),
        description: p.description ? String(p.description) : null,
        cost_price: Number(p.price?.amount ?? p.price ?? 0),
        stock: Math.max(0, Number(stockValue) || 0),
        currency: String(p.price?.currency ?? walletCurrency),
        min_qty: Number(p.purchaseRequirements?.minQuantity ?? p.min_qty ?? 1),
        raw: {
          ...p,
          image_url: img ? (img.startsWith("http") ? img : `https://canboso.com${img}`) : null,
        },
      }];
    });
  }

  return list
    // Items the API cannot fulfil automatically (manual delivery on the
    // supplier side) are still imported so the admin sees the full catalogue —
    // they are listed as manual-delivery products instead of being dropped.
    .filter((p) => (isCanboso(s) ? p.status !== "inactive" && p.is_active !== false : true))
    .flatMap((p) => {
      // Some action-style APIs expose `available` as the live numeric count,
      // while others expose it as a boolean. Preserve both dialects.
      const availableCount = typeof p.available === "number" ? p.available : undefined;
      const soldOut = (action && typeof p.available === "boolean" && !p.available) || p.in_stock === false;
      // Service products (Vexoran `requires_stock: false`) carry `stock: null`
      // and are always sellable — treating that null as 0 wrongly showed them
      // as sold out on the site and in the bot.
      const unlimited = (p.requires_stock === false && p.available !== false) || p.stock_unlimited === true;
      const bulkMin = Array.isArray(p.bulk_discounts) && p.bulk_discounts.length
        ? Number(p.bulk_discounts[0]?.min_qty) || undefined
        : undefined;
      const rawId = p.id ?? p.product_id ?? p.productId ?? p.item_id ?? p.uuid ?? p.external_product_id ?? p.sku ?? p.code;
      if (rawId == null || String(rawId).trim() === "") {
        supplierLog("skip-product-without-id", { supplier: s.key, name: String(p.name ?? p.title ?? "Product") });
        return [];
      }
      return [{
        external_id: String(rawId),
        name: String(p.name ?? p.title ?? p.product_name ?? "Product"),
        description: p.description_text ? String(p.description_text) : p.description ? String(p.description) : null,
        cost_price:
          p.unit_price_cents != null
            ? Number(p.unit_price_cents) / 100
            : Number(p.price ?? p.unit_price ?? p.base_price ?? p.wholesale_price ?? p.reseller_price ?? p.cost ?? p.cost_price ?? 0),
        stock: soldOut
          ? 0
          : unlimited
            ? 9999
            : Math.max(
                0,
                Number(
                  p.stock ??
                    p.available_stock ??
                    p.stock_count ??
                    p.inventory ??
                    p.inventory_count ??
                    p.qty ??
                    availableCount ??
                    p.quantity ??
                    p.stock_quantity ??
                    0,
                ) || 0,
              ),
        currency: String(p.currency ?? p.currency_code ?? (action ? "USDT" : "USD")),
        min_qty: Number(p.min_qty ?? p.minimum_quantity ?? p.min_quantity ?? bulkMin ?? 1),
        raw: p,
      }];
    });

}

const ITEM_LABELS: Record<string, string> = {
  user: "Account",
  account: "Account",
  username: "Username",
  email: "Email",
  login: "Login",
  password: "Password",
  pass: "Password",
  verifyemail: "Recovery email",
  verify_email: "Recovery email",
  recovery: "Recovery email",
  recoveryemail: "Recovery email",
  expirytext: "Expiry",
  expiry: "Expiry",
  expires_at: "Expiry",
  warranty: "Warranty",
  duration: "Duration",
  note: "Note",
  otherinfo: "Other info",
  other_info: "Other info",
  code: "Code",
  key: "Key",
  link: "Link",
  redeemlink: "Redeem link",
  url: "Link",
};

function deliveryLabel(key: string) {
  return ITEM_LABELS[key] ?? ITEM_LABELS[key.toLowerCase()] ?? key.replace(/[_-]/g, " ").replace(/^\w/, (c) => c.toUpperCase());
}

function deliveryObjectLines(value: Record<string, any>, depth = 0): string[] {
  const lines: string[] = [];
  for (const [key, child] of Object.entries(value)) {
    if (child == null || child === "") continue;
    const label = deliveryLabel(key);
    if (typeof child === "object") {
      const nested = Array.isArray(child)
        ? child.flatMap((item) => (item && typeof item === "object" ? deliveryObjectLines(item, depth + 1) : [String(item)]))
        : deliveryObjectLines(child as Record<string, any>, depth + 1);
      if (nested.length) lines.push(`${label}:\n${nested.map((line) => `${"  ".repeat(depth + 1)}${line}`).join("\n")}`);
      continue;
    }
    lines.push(`${label}: ${String(child)}`);
  }
  return lines;
}

/** Turn any supplier delivery payload into readable text without losing nested details. */
export function formatDeliveryItem(input: any): string {
  let value = input;
  if (typeof value === "string") {
    const text = value.trim();
    if ((text.startsWith("{") && text.endsWith("}")) || (text.startsWith("[") && text.endsWith("]"))) {
      try {
        value = JSON.parse(text);
      } catch {
        return text;
      }
    } else {
      return text;
    }
  }
  if (value == null) return "";
  if (Array.isArray(value)) return value.map(formatDeliveryItem).filter(Boolean).join("\n");
  if (typeof value !== "object") return String(value);

  // Common response wrappers should not appear as technical labels to buyers.
  for (const key of ["content", "credential", "text", "value", "data"]) {
    const child = value[key];
    if (typeof child === "string" && child.trim()) return formatDeliveryItem(child);
    if (child && typeof child === "object") {
      const nested = formatDeliveryItem(child);
      if (nested) return nested;
    }
  }

  const lines = deliveryObjectLines(value);
  if (lines.length === 1) return lines[0]!.replace(/^[^:]+:\s*/, "");
  return lines.join("\n");
}

/**
 * Pick the first non-empty delivery shape without letting an empty `items: []`
 * hide a populated `delivery` field. Supplier APIs variously return one item,
 * an array, or nested arrays; flatten only arrays so credential objects remain
 * intact as one delivered item.
 */
function firstDeliveryItems(...candidates: any[]): any[] {
  for (const candidate of candidates) {
    if (candidate == null || candidate === "") continue;
    const values = Array.isArray(candidate) ? candidate.flat(Infinity) : [candidate];
    const usable = values.filter((value) => value != null && (typeof value !== "string" || value.trim()));
    if (usable.length) return usable;
  }
  return [];
}

/**
 * Some suppliers (Vexoran `data`) return every purchased unit inside ONE
 * newline-joined string. Split it back into one entry per unit so the buyer
 * receives exactly as many items as they paid for, in the supplier's own
 * order and formatting.
 */
export function splitBulkDelivery(items: string[], qty: number): string[] {
  if (qty <= 1 || items.length !== 1) return items;
  const text = items[0] ?? "";
  const blocks = text
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter(Boolean);
  if (blocks.length === qty) return blocks;
  const lines = text
    .split(/\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === qty) return lines;
  return items;
}



/** Place an order at the supplier. Returns delivered item strings. */
export async function supplierOrder(
  s: SupplierRow,
  externalId: string,
  qty: number,
  idempotencyKey: string,
  opts: { customerEmail?: string | null; customerInputs?: Record<string, string> | null; oneShot?: boolean } = {},
): Promise<{ code: string | null; items: string[]; pending?: boolean }> {
  if (isInsightStore(s)) return insightOrder(s, externalId, qty, idempotencyKey, opts.oneShot === true);
  if (isToolverio(s))
    return toolverioOrder(s, externalId, qty, idempotencyKey, { customerInputs: opts.customerInputs ?? null, oneShot: opts.oneShot === true });
  if (isResellCore(s))
    return resellCoreOrder(s, externalId, qty, idempotencyKey, { customerInputs: opts.customerInputs ?? null, oneShot: opts.oneShot === true });
  if (isPremiumBhai(s)) {
    const placed = await premiumBhaiOrder(s, externalId, qty, idempotencyKey);
    return { code: placed.code, items: splitBulkDelivery(placed.items.map(formatDeliveryItem).filter(Boolean), qty) };
  }
  if (isDanteHub(s)) {
    const placed = await danteOrder(s, externalId, qty, idempotencyKey, opts.oneShot === true);
    return { ...placed, items: splitBulkDelivery(placed.items, qty) };
  }
  // Buy watches never probe alternate hosts/auth or submit replacement purchases.
  const orderCall = (supplier: SupplierRow, path: string, init: { method?: string; body?: any; headers?: Record<string, string> } = {}) =>
    call(supplier, path, { ...init, ...(opts.oneShot ? { oneShot: true } : {}) });
  const canboso = isCanboso(s);
  // Canboso requires an Idempotency-Key header of 8-128 chars.
  const idemKey = (idempotencyKey || "")
    .replace(/[^A-Za-z0-9._:-]/g, "")
    .slice(0, 128)
    .padEnd(8, "0") || `ord${Date.now()}`;
  if (isTechSellPro(s)) {
    const requestId = (idempotencyKey || idemKey).trim().slice(0, 128) || idemKey;
    const parseOrder = (payload: any) => {
      const order = (payload?.order ?? payload?.data?.order ?? payload?.data ?? payload) as any;
      const raw = firstDeliveryItems(
        order?.accounts,
        order?.items,
        order?.delivery,
        order?.delivery_items,
        order?.credentials,
        payload?.accounts,
        payload?.items,
      );
      const code = order?.order_code ?? order?.code ?? order?.order_id ?? order?.id ?? null;
      return {
        code: code != null ? String(code) : null,
        items: splitBulkDelivery(raw.map(formatDeliveryItem).filter(Boolean), qty),
        status: String(order?.status ?? "").toLowerCase(),
      };
    };
    let placed: any = null;
    try {
      placed = await orderCall(s, actionPath("order"), {
        method: "POST",
        body: { action: "order", product_code: externalId, quantity: qty, request_id: requestId },
      });
    } catch (error) {
      // The documented 409 in_progress response means this request_id already
      // exists. Recover it with GET; never turn it into a replacement purchase.
      if (!/in_progress/i.test(error instanceof Error ? error.message : String(error))) throw error;
    }
    const first = parseOrder(placed);
    if (first.items.length) return { code: first.code, items: first.items };

    // A processing acknowledgement is not a failed purchase. Read the same
    // request_id back and never submit a replacement order while it is pending.
    const lookups = opts.oneShot ? 1 : 3;
    let latest = first;
    for (let attempt = 0; attempt < lookups; attempt++) {
      if (attempt > 0) await new Promise((r) => setTimeout(r, attempt === 1 ? 1500 : 3000));
      const detail = await orderCall(s, actionPath("order_status", `&request_id=${encodeURIComponent(requestId)}`));
      latest = parseOrder(detail);
      if (latest.items.length) return { code: latest.code ?? first.code, items: latest.items };
      if (["failed", "cancelled", "refunded"].includes(latest.status)) break;
    }
    return { code: latest.code ?? first.code, items: latest.items };
  }
  if (isPrimeLabs(s)) {
    // Unlimited products are sold one per call, so buy them unit by unit with
    // a stable per-unit Idempotency-Key: a retry replays, never charges twice.
    const one = async (q: number, key: string) => {
      const idNum = Number(externalId);
      const j = await orderCall(s, `${primeBase(s)}/orders`, {
        method: "POST",
        headers: { "Idempotency-Key": key.slice(0, 128) },
        body: { product_id: Number.isFinite(idNum) ? idNum : externalId, quantity: q },
      });
      const order = j?.order ?? j;
      const items = (Array.isArray(order?.items) ? order.items : []).map(formatDeliveryItem).filter(Boolean);
      return { code: order?.id != null ? String(order.id) : null, items, mode: String(order?.delivery_mode ?? "") };
    };
    const first = await one(qty, idemKey);
    if (opts.oneShot || first.items.length >= qty || first.mode !== "unlimited" || qty <= 1) {
      return { code: first.code, items: splitBulkDelivery(first.items, qty) };
    }
    const items = [...first.items];
    for (let i = 1; items.length < qty && i < qty; i++) {
      const r = await one(1, `${idemKey}-${i}`);
      items.push(...r.items);
    }
    return { code: first.code, items };
  }
  if (isRouteis(s)) {
    // externalOrderId is idempotent: a retry returns the same order, never charged twice.
    const ext = idemKey.slice(0, 64);
    const idNum = Number(externalId);
    const j = await orderCall(s, "/v1/orders", {
      method: "POST",
      body: {
        ...(Number.isFinite(idNum) && String(idNum) === externalId ? { productId: idNum } : { productName: externalId }),
        quantity: qty,
        externalOrderId: ext,
      },
    });
    const lines: string[] = [];
    if (Array.isArray(j?.lines)) for (const l of j.lines) { const c = l?.content ?? l; if (c != null && String(c).trim()) lines.push(String(c)); }
    else if (Array.isArray(j?.delivery?.lines)) for (const l of j.delivery.lines) { const c = l?.content ?? l; if (c != null && String(c).trim()) lines.push(String(c)); }
    else if (j?.delivery?.content != null) lines.push(String(j.delivery.content));
    return { code: j?.orderCode ? String(j.orderCode) : null, items: splitBulkDelivery(lines, qty) };
  }
  if (isVexorix(s)) {
    // Same external_order_id always returns the same order and is charged once.
    const j = await orderCall(s, "/api/reseller/orders", {
      method: "POST",
      headers: { "Idempotency-Key": idemKey.slice(0, 64) },
      body: { product_id: externalId, quantity: qty, external_order_id: idemKey.slice(0, 64) },
    });
    const order = (j?.order ?? j?.data?.order ?? j?.data ?? j) as any;
    const raw = firstDeliveryItems(order?.items, j?.items, order?.codes, order?.delivery);
    const lines = raw
      .map((it: any) => (it && typeof it === "object" && it.content != null ? String(it.content) : formatDeliveryItem(it)))
      .filter(Boolean);
    const oid = order?.order_id ?? order?.id ?? j?.order_id;
    return { code: oid != null ? String(oid) : null, items: splitBulkDelivery(lines, qty) };
  }
  if (isDigitalCore(s)) {
    // No idempotency support on their side: one POST only, never retried.
    const d = await orderCall(s, "/api/user/buy", { method: "POST", body: { id: externalId, count: qty } });
    const raw = Array.isArray(d?.items) ? d.items : [];
    return {
      code: d?.order_id ? String(d.order_id) : null,
      items: splitBulkDelivery(raw.map(formatDeliveryItem).filter(Boolean), qty),
    };
  }
  const j = canboso
    ? await orderCall(s, "/api/v2/telegram-buyer/purchase", {
        method: "POST",
        headers: { "Idempotency-Key": idemKey },
        // Documented body: { key, product_id, quantity, customer_email?, slot_months? }.
        // Slot products (purchaseRequirements.customerEmail) are rejected
        // without the buyer's email, so forward it whenever the caller has one.
        body: {
          product_id: externalId,
          quantity: qty,
          ...(opts.customerEmail ? { customer_email: opts.customerEmail } : {}),
        },
      })
    : await orderCall(s, isActionDialect(s) ? actionPath("order") : "/v1/orders", {
        method: "POST",
        headers: isActionDialect(s) ? {} : { "Idempotency-Key": idemKey },
        body: isActionDialect(s)
          ? { product_id: externalId, quantity: qty, external_order_id: idempotencyKey }
          : {
              product_id: Number(externalId), qty, idempotency_key: idempotencyKey,
              // Buyer details the product asks for travel with the order (one flat key → text object).
              ...(opts.customerInputs && Object.keys(opts.customerInputs).length ? { customer_inputs: opts.customerInputs } : {}),
            },
      });
  const action = isActionDialect(s);
  const order = (j.order ?? j.result ?? j.data?.order ?? (typeof j.data === "object" ? j.data : null) ?? j) as any;
  const del = canboso ? (j.delivery ?? {}) : null;
  const rawItems: any[] = canboso
    ? firstDeliveryItems(del.items, del.accounts, del.keys, del.credentials, del.content, del.text)
    : firstDeliveryItems(
        order.items,
        // MailReader uses both of these shapes across API versions.
        order.delivery_items,
        j.delivery_items,
        order.delivery,
        j.delivery,
        order.keys,
        order.credentials,
        order.delivered_items,
        order.delivered,
        order.accounts,
        j.items,
        j.keys,
        // Vexoran returns the delivered payload as a plain string in `data`.
        typeof order.data === "string" ? order.data : null,
        typeof j.data === "string" ? j.data : null,
        order.content,
      );

  const items = splitBulkDelivery(rawItems.map(formatDeliveryItem).filter(Boolean), qty);
  const code = order.code ?? order.order_code ?? order.reference ?? order.order_id ?? order.id ?? j.code ?? null;


  // Action-dialect (Vexoran): the POST may only acknowledge the order, so read
  // the delivered payload back from ?action=orders using our external_order_id.
  if (!items.length && action) {
    for (let attempt = 0; attempt < 3; attempt++) {
      await new Promise((r) => setTimeout(r, attempt === 0 ? 1500 : 3000));
      try {
        const list = await orderCall(s, actionPath("orders"));
        const rows: any[] = list.orders ?? list.data ?? [];
        const mine = rows.find(
          (o) =>
            String(o.external_order_id ?? "") === idempotencyKey ||
            (code && String(o.order_id ?? o.id ?? "") === String(code)),
        );
        const payload = mine?.data ?? mine?.content ?? mine?.delivery ?? mine?.delivery_items ?? mine?.items;
        const found: string[] = Array.isArray(payload)
          ? payload.map(formatDeliveryItem).filter(Boolean)
          : typeof payload === "string" && payload.trim()
            ? [formatDeliveryItem(payload)]
            : [];
        if (found.length) {
          return {
            code: mine?.order_id ? String(mine.order_id) : code ? String(code) : null,
            items: splitBulkDelivery(found, qty),
          };
        }

        if (mine && ["failed", "cancelled", "refunded"].includes(String(mine.status ?? ""))) break;
      } catch {
        /* keep retrying; a lookup failure must not lose the order reference */
      }
    }
  }

  if (!items.length && code && !action && !canboso) {
    let detail: any;
    try { detail = await orderCall(s, `/v1/orders/${encodeURIComponent(String(code))}`); }
    catch (error) { if (opts.oneShot) return { code: String(code), items, ...(supplierOrderWaiting(order) ? { pending: true } : {}) }; throw error; }
    const detailOrder = detail.order ?? detail.result ?? detail.data?.order ?? detail.data ?? detail;
    const detailItems = firstDeliveryItems(
      detailOrder.items,
      detailOrder.delivery_items,
      detailOrder.delivery,
      detailOrder.keys,
      detailOrder.credentials,
      detailOrder.delivered_items,
      detailOrder.delivered,
      detailOrder.accounts,
      detailOrder.content,
      detailOrder.data,
    );
    const found = detailItems.map(formatDeliveryItem).filter(Boolean);
    return {
      code: String(code),
      items: found,
      // Paid and queued on the supplier side: the caller waits, never buys again.
      ...(!found.length && supplierOrderWaiting(detailOrder) ? { pending: true } : {}),
    };
  }
  return { code: code ? String(code) : null, items };
}

/**
 * Read a delivered-later order back from a Qamify-style supplier (GET only, never buys).
 * Used to finish orders that were paid and queued for delivery on the supplier side.
 */
export async function supplierOrderStatus(s: SupplierRow, code: string) {
  if (isToolverio(s)) return toolverioOrderStatus(s, code);
  if (isResellCore(s)) return resellCoreOrderStatus(s, code);
  if (isDanteHub(s)) {
    const { qty, ...read } = await danteOrderStatus(s, code);
    return { ...read, items: qty > 0 ? splitBulkDelivery(read.items, qty) : read.items, instructions: null };
  }
  if (isActionDialect(s) || isCanboso(s) || isTechSellPro(s) || isInsightStore(s) || isPremiumBhai(s)) throw new Error("Order status lookup is unavailable for this supplier");
  const detail = await call(s, `/v1/orders/${encodeURIComponent(code)}`, { oneShot: true });
  const order = (detail?.order ?? detail?.data?.order ?? detail?.data ?? detail) as any;
  if (String(order?.code ?? "") !== code) throw new Error("Supplier order reference mismatch");
  const items = firstDeliveryItems(order?.items).map(formatDeliveryItem).filter(Boolean);
  const qty = Number(order?.qty ?? order?.quantity ?? 0) || 0;
  return {
    ...supplierOrderState(order),
    items: qty > 0 ? splitBulkDelivery(items, qty) : items,
    instructions: typeof order?.instructions === "string" ? order.instructions.slice(0, 2000) : null,
  };
}


/**
 * Live supplier flash sale read from the catalogue row (Vexoran sends
 * `flash_sale` / `campaign` / `offer` with `active`, `price`, `ends_at` and the
 * normal `base_price`). Returns null when no valid, still-running sale exists.
 */
export function supplierFlash(raw: any, nowMs: number = Date.now()) {
  if (!raw || typeof raw !== "object") return null;
  const f = [raw.flash_sale, raw.campaign, raw.offer].find(
    (x: any) => x && typeof x === "object" && x.active === true && x.price != null && x.ends_at,
  );
  if (!f) return null;
  const base = Number(raw.base_price);
  const sale = Number(f.price);
  const ends = Date.parse(String(f.ends_at));
  if (!Number.isFinite(base) || !Number.isFinite(sale) || !Number.isFinite(ends)) return null;
  if (!(base > sale) || sale <= 0 || ends <= nowMs) return null;
  const discount = Math.round((base - sale) * 100) / 100;
  if (discount < 0.01) return null;
  return { base, sale, discount, endsAt: new Date(ends).toISOString() };
}

/** Supplier cost WITHOUT a running flash sale (the normal price). */
export function regularSupplierCost(cost: number, raw: any) {
  const f = supplierFlash(raw);
  return f ? f.base : Number(cost ?? 0);
}

/** Final customer price from cost + markup rules. */
export function sellPrice(
  cost: number,
  opts: {
    price_override?: number | null;
    markup_percent?: number | null;
    markup_fixed?: number | null;
    supplier_percent?: number | null;
    supplier_fixed?: number | null;
  },
) {
  if (opts.price_override != null && Number(opts.price_override) > 0) {
    return Math.round(Number(opts.price_override) * 100) / 100;
  }
  const pct = Number(opts.markup_percent ?? opts.supplier_percent ?? 0);
  const fixed = Number(opts.markup_fixed ?? opts.supplier_fixed ?? 0);
  return Math.round((Number(cost) * (1 + pct / 100) + fixed) * 100) / 100;
}

/** A free-form label/value row shown verbatim on the product page. */
export type ProductDetailRow = { label: string; value: string };

/** Keys already mapped into dedicated product columns or internal plumbing. */
const SKIP_DETAIL_KEYS = new Set(
  [
    ...DETAIL_KEYS.description,
    ...DETAIL_KEYS.image,
    ...DETAIL_KEYS.delivery,
    ...DETAIL_KEYS.important,
    ...DETAIL_KEYS.guide,
    "id",
    "uuid",
    "product_id",
    "external_id",
    "sku",
    "slug",
    "name",
    "title",
    "product_name",
    "price",
    "cost",
    "cost_price",
    "sell_price",
    "amount",
    "currency",
    "stock",
    "quantity",
    "available",
    "in_stock",
    "min_qty",
    "min_quantity",
    "max_qty",
    "category_id",
    "created_at",
    "updated_at",
    "status",
    "raw",
    // Internal supplier plumbing — never useful to a buyer.
    "warranty_type",
    "api_orderable",
    "price_locked",
    "custom_price",
    "requires_stock",
    "manual_delivery",
    "external_source",
    "discount_source",
    "base_price",
    "offer",
    "campaign",
    "flash_sale",
    "discount_ends_at",
    "ends_at",
    "active",
    "source",
    "bulk_pricing",
    "bulk_pricing_text",
    "bulk_discounts",
    "bulk_discount_text",
    "bulk_discount_style",
    "bulk_discount_active",
    "bulk_discount_percent",
    "unit_price",
    "discount_percent",
    // Reseller-private accounting from the Qamify-style API — never public.
    "unit_price_cents",
    "your_sold_qty",
    "your_sold_spent",
    "your_sold_spent_cents",
    "reseller_price_cents",
    "your_price_cents",
    // Presented through the curated rows below instead of the raw key name.
    "sold_total",
    "units_per_item",
  ].map(keyName),
);


function humanLabel(key: string) {
  return key
    .replace(/[_\-]+/g, " ")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * Every remaining supplier field, kept exactly as the API sent it, so the
 * website can show the supplier's full product information verbatim.
 */
export function extraDetailsFromRaw(raw: any, depth = 0): ProductDetailRow[] {
  if (!raw || typeof raw !== "object" || depth > 3) return [];
  const rows: ProductDetailRow[] = [];
  const seen = new Set<string>();
  const push = (label: string, value: string | null) => {
    if (!value) return;
    const key = `${keyName(label)}|${value}`;
    if (seen.has(key)) return;
    seen.add(key);
    rows.push({ label, value });
  };

  if (depth === 0) {
    // Buyer-facing versions of the numeric fields the supplier bot also shows.
    const num = (key: string) => {
      const value = Number((raw as any)[key]);
      return Number.isFinite(value) ? value : null;
    };
    const sold = num("sold_total");
    if (sold != null && sold > 0) push("Total sold", String(sold));
    const units = num("units_per_item");
    if (units != null && units > 1) push("Units per item", String(units));
    const maxQty = num("max_qty") ?? num("maximum_quantity") ?? num("max_quantity");
    if (maxQty != null && maxQty > 0) push("Max per order", String(maxQty));
    const minQty = num("min_qty") ?? num("minimum_quantity") ?? num("min_quantity");
    if (minQty != null && minQty > 1) push("Min per order", String(minQty));
  }

  for (const [key, value] of Object.entries(raw)) {

    if (SKIP_DETAIL_KEYS.has(keyName(key))) continue;
    if (value == null || value === "") continue;
    if (value && typeof value === "object" && !Array.isArray(value)) {
      for (const nested of extraDetailsFromRaw(value, depth + 1)) push(nested.label, nested.value);
      continue;
    }
    push(humanLabel(key), textValue(value));
  }
  return rows.slice(0, 40);
}

/** One supplier announcement/notice, normalised across the different APIs. */
export type SupplierAnnouncement = {
  id: string;
  title: string;
  body: string;
  at: string | null;
};

/** Candidate announcement endpoints per API dialect. */
function announcementPaths(s: SupplierRow): string[] {
  if (isCanboso(s)) return ["/api/v2/telegram-buyer/announcements"];
  if (isRouteis(s) || isTechSellPro(s) || isDanteHub(s) || isToolverio(s) || isPremiumBhai(s) || isResellCore(s)) return [];
  if (isPrimeLabs(s)) return [];
  if (isActionDialect(s)) return [actionPath("announcements"), actionPath("notices")];
  return ["/v1/announcements", "/api/announcements"];
}

/**
 * Read a supplier's announcements. Returns `null` when the supplier has no
 * announcement endpoint at all, so the caller can stop probing it.
 */
export async function supplierAnnouncements(s: SupplierRow): Promise<SupplierAnnouncement[] | null> {
  for (const path of announcementPaths(s)) {
    let json: any;
    try {
      json = await call(s, path);
    } catch {
      continue; // endpoint missing / not supported — try the next candidate
    }
    const list =
      (Array.isArray(json) && json) ||
      (Array.isArray(json?.announcements) && json.announcements) ||
      (Array.isArray(json?.data) && json.data) ||
      (Array.isArray(json?.notices) && json.notices) ||
      (Array.isArray(json?.items) && json.items) ||
      null;
    if (!list) continue;
    return list
      .map((row: any, index: number): SupplierAnnouncement => {
        const title = String(row?.title ?? row?.subject ?? row?.heading ?? "").trim();
        const body = String(row?.body ?? row?.message ?? row?.content ?? row?.text ?? "").trim();
        const at = row?.created_at ?? row?.published_at ?? row?.date ?? row?.at ?? null;
        const id = String(row?.id ?? row?.uuid ?? (`${title}|${body}`.slice(0, 120) || index));
        return { id, title, body, at: at ? String(at) : null };
      })
      .filter((a: SupplierAnnouncement) => a.title || a.body);
  }
  return null;
}
