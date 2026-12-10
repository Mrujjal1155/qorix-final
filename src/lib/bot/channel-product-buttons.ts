/**
 * Buttons under a group/channel product alert: one row, bot on the left,
 * website on the right. Both are plain public https links — a shared post can
 * never carry a personal login link. A side that has no usable link is left
 * out, and no usable link at all means no keyboard.
 */

export type ChannelProductButton = {
  text: string;
  url: string;
  style: "primary" | "success";
  icon_custom_emoji_id?: string;
};

const EMOJI_ID = /^\d{5,25}$/;

function icon(id: string | null | undefined) {
  const value = String(id ?? "").trim();
  return EMOJI_ID.test(value) ? { icon_custom_emoji_id: value } : {};
}

/** Public product page; only https origins and one bounded slug/UUID segment. */
export function productWebsiteUrl(site: string | null | undefined, slugOrId: string | null | undefined): string | null {
  const segment = String(slugOrId ?? "").trim();
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(segment) || segment.length > 200) return null;
  try {
    const base = new URL(String(site ?? "").trim());
    if (base.protocol !== "https:") return null;
    return `${base.origin}/store/${segment}`;
  } catch {
    return null;
  }
}

export function channelProductRow(input: {
  botUrl: string | null | undefined;
  websiteUrl: string | null | undefined;
  /** Fallback glyph shown only when the product has no Premium emoji. */
  botGlyph?: string;
  botEmojiId?: string | null;
  websiteGlyph?: string;
  websiteEmojiId?: string | null;
}): ChannelProductButton[][] | undefined {
  const row: ChannelProductButton[] = [];
  const botUrl = String(input.botUrl ?? "").trim();
  if (/^https:\/\/t\.me\//.test(botUrl)) {
    const premium = icon(input.botEmojiId);
    const glyph = "icon_custom_emoji_id" in premium ? "" : String(input.botGlyph ?? "").trim();
    row.push({ text: `${glyph} Buy in Bot`.trim(), url: botUrl, style: "primary", ...premium });
  }
  const websiteUrl = String(input.websiteUrl ?? "").trim();
  if (/^https:\/\//.test(websiteUrl)) {
    const premium = icon(input.websiteEmojiId);
    const glyph = "icon_custom_emoji_id" in premium ? "" : String(input.websiteGlyph ?? "").trim();
    row.push({ text: `${glyph} Buy on Website`.trim(), url: websiteUrl, style: "success", ...premium });
  }
  return row.length ? [row] : undefined;
}
