/** All Products banner card for the bot: admin banner + bordered table, sent as one rich message with the buttons. Cells arrive escaped. */
const attr = (v: string) => v.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/** Only an https image URL may be used as the All Products banner. */
export function productsBannerUrl(settings: Record<string, string>): string | null {
  const v = (settings["products_banner_url"] || "").trim();
  return /^https:\/\/\S+$/.test(v) ? v : null;
}

export function buildProductsBannerCard(opts: {
  banner: string;
  title: string;
  rows: Array<[string, string]>;
  note: string;
}): string {
  const rows = opts.rows.map(([l, v]) => `<tr><td>${l}</td><td>${v}</td></tr>`).join("");
  return `<img src="${attr(opts.banner)}"/>` +
    `<table bordered compact><tr><th colspan="2">${opts.title}</th></tr>${rows}</table>` +
    `<p><i>${opts.note}</i></p>`;
}

/** Only an https image URL may be used as the Flash Deals banner. */
export function flashBannerUrl(settings: Record<string, string>): string | null {
  const v = (settings["flash_banner_url"] || "").trim();
  return /^https:\/\/\S+$/.test(v) ? v : null;
}

/** Flash Deals table: optional banner, then one row per product (icon+name, old, new, off). Cells arrive escaped. */
export function buildFlashDealsCard(opts: {
  banner: string | null;
  title: string;
  rows: Array<[string, string, string, string]>;
  footer: string;
}): string {
  const rows = opts.rows.map((c) => `<tr>${c.map((v) => `<td>${v}</td>`).join("")}</tr>`).join("");
  return (opts.banner ? `<img src="${attr(opts.banner)}"/>` : "") +
    `<table bordered compact><tr><th colspan="4">${opts.title}</th></tr>` +
    `<tr><th>Product</th><th>Was</th><th>Now</th><th>Off</th></tr>${rows}</table>` +
    `<p>${opts.footer}</p>`;
}

/** Only an https image URL may be used as the Categories banner. */
export function categoriesBannerUrl(settings: Record<string, string>): string | null {
  const v = (settings["categories_banner_url"] || "").trim();
  return /^https:\/\/\S+$/.test(v) ? v : null;
}

/** Only an https image URL may be used as a section banner (e.g. profile_banner_url, wallet_banner_url). */
export function sectionBannerUrl(settings: Record<string, string>, key: string): string | null {
  const v = (settings[key] || "").trim();
  return /^https:\/\/\S+$/.test(v) ? v : null;
}

/** Banner image tag (or empty) for the top of a rich message. */
export function bannerImg(url: string | null): string {
  return url ? `<img src="${attr(url)}"/>` : "";
}

/** Shared Classic/Simple category card; callers escape text and resolve product Premium icons. */
export function buildCategoryPlansCard(opts: {
  banner: string | null;
  title: string;
  description: string;
  rows: Array<[string, string, string]>;
}): string {
  const rows = opts.rows.map(cells => `<tr>${cells.map(cell => `<td>${cell}</td>`).join("")}</tr>`).join("");
  return bannerImg(opts.banner) + `<b>${opts.title}</b>` +
    (opts.description ? `<p>${opts.description}</p>` : "") +
    `<table bordered compact><tr><th>Plan</th><th>Price</th><th>Stock</th></tr>` +
    (rows || `<tr><td colspan="3">No plans available</td></tr>`) + `</table>`;
}

/**
 * A product's https image, GIF or MP4 rides on top of its details card in the
 * same rich message: stills/GIFs as <img>, MP4/WebM/MOV as <video> (Telegram
 * rich messages support both as media blocks). Only Telegram file ids still
 * use the separate native media message.
 */
export function productMediaTag(media: string | null | undefined): string | null {
  const v = (media ?? "").trim();
  if (!/^https:\/\/\S+$/.test(v)) return null;
  const path = (v.split(/[?#]/)[0] ?? "").toLowerCase();
  return /\.(mp4|webm|mov|m4v)$/.test(path)
    ? "<video src=\"" + attr(v) + "\"/>"
    : "<img src=\"" + attr(v) + "\"/>";
}
