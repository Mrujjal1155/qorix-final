/**
 * One shared "plain emoji → Premium custom emoji" lookup, derived from the
 * icons the admin already saved in Bot Admin (UI icons, alert/page/menu/API
 * icons, live-update and join-gate emoji). Product texts are stored untouched;
 * the lookup is applied only while rendering, so supplier syncs and text edits
 * can never overwrite it, and a Bot Admin icon change shows up immediately.
 */
import { parseIconValue } from "@/lib/bot/icon-value";

export type PremiumGlyphs = Map<string, string>;

/** Generic icon settings only; per-category/per-product artwork and cached media are not a glyph source. */
const SOURCE_KEY = /^(ui_icon_|alert_icon_|page_icon_|menu_icon_|api_icon_(?!media_)|live_emoji_|join_emoji_)/;
const EMOJI =
  /\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic}|[\u{1F3FB}-\u{1F3FF}])*|[\u{1F1E6}-\u{1F1FF}]{2}|[0-9#*]\uFE0F?\u20E3/gu;
/** Telegram keeps at most 100 entities per message; leave room for page chrome icons. */
export const PREMIUM_TEXT_BUDGET = 70;

const norm = (glyph: string) => glyph.replace(/\uFE0F/g, "").trim();

/** Product-page icons win, then shop icons, then the other UI icons, then every other saved icon. */
function rank(key: string, uiGroups: Record<string, string>) {
  if (key.startsWith("ui_icon_")) {
    const group = uiGroups[key] ?? "";
    return group === "product" ? 0 : group === "shop" ? 1 : 2;
  }
  return 3;
}

/**
 * @param defaults  default glyph per settings key (used when only an id was saved)
 * @param uiGroups  UI-element group per `ui_icon_*` settings key
 */
export function premiumGlyphMap(
  settings: Record<string, string>,
  defaults: Record<string, string> = {},
  uiGroups: Record<string, string> = {},
): PremiumGlyphs {
  const keys = Object.keys(settings)
    .filter((key) => SOURCE_KEY.test(key))
    .sort((a, b) => rank(a, uiGroups) - rank(b, uiGroups) || (a < b ? -1 : a > b ? 1 : 0));
  const map: PremiumGlyphs = new Map();
  for (const key of keys) {
    const { customId, glyph } = parseIconValue(settings[key] ?? "", defaults[key] ?? "");
    if (!/^\d{8,25}$/.test(customId)) continue;
    const found = glyph.match(EMOJI);
    // Only a single-emoji icon is an unambiguous replacement.
    if (found?.length !== 1 || norm(found[0]) !== norm(glyph)) continue;
    const id = norm(glyph);
    if (id && !map.has(id)) map.set(id, customId);
  }
  return map;
}

/**
 * Upgrade plain emoji in already-escaped Telegram HTML. Existing tags (and
 * explicit `<tg-emoji>` the admin or supplier chose) are left exactly as-is.
 */
export function applyPremiumGlyphs(html: string, map: PremiumGlyphs, budget: { left: number } = { left: PREMIUM_TEXT_BUDGET }): string {
  if (!map.size || !html) return html;
  return html
    .split(/(<tg-emoji[^>]*>.*?<\/tg-emoji>|<[^>]+>)/gis)
    .map((part, index) => {
      if (index % 2 === 1) return part;
      return part.replace(EMOJI, (glyph) => {
        const id = map.get(norm(glyph));
        if (!id || budget.left <= 0) return glyph;
        budget.left--;
        return `<tg-emoji emoji-id="${id}">${glyph}</tg-emoji>`;
      });
    })
    .join("");
}
