import { expect, test } from "bun:test";
import { messageToRich, renderRich } from "../../src/lib/bot/richtext";
test("premium emoji kept", () => {
  const r = messageToRich("Hi 🔥 there", [{ type: "custom_emoji", offset: 3, length: 2, custom_emoji_id: "5204116184986844054" }]);
  expect(r).toBe("Hi {ce:5204116184986844054:🔥} there");
  expect(renderRich(r)).toBe('Hi <tg-emoji emoji-id="5204116184986844054">🔥</tg-emoji> there');
});

import { applyPremiumGlyphs, premiumGlyphMap } from "../../src/lib/bot/premium-glyphs";

const saved = {
  ui_icon_shop_instock: "5215685881989442149|🟢",
  ui_icon_hist_in: "5215239398664186915|🟢",
  api_icon_status: "5215670591905869044",
  ui_icon_prod_stock: "5854908544712707500",
  alert_icon_warn: "6206174450765796040|❗️",
  "cat_icon_5d7e206d": "5899986043255395184|🟢",
  api_icon_media_status: "5215670591905869044|🟢",
  ui_icon_prod_buy: "🛒",
};
const map = premiumGlyphMap(
  saved,
  { api_icon_status: "🟢", ui_icon_prod_stock: "📦" },
  { ui_icon_shop_instock: "shop", ui_icon_hist_in: "wallet", ui_icon_prod_stock: "product" },
);

test("plain emoji in product text use the Premium version saved in Bot Admin", () => {
  expect(renderRich("📦 What You Will Receive\n🟢Ready-made account.", { map })).toBe(
    '<tg-emoji emoji-id="5854908544712707500">📦</tg-emoji> What You Will Receive\n<tg-emoji emoji-id="5215685881989442149">🟢</tg-emoji>Ready-made account.',
  );
});

test("one emoji saved in several places resolves the same way every time (shop icon before wallet/API)", () => {
  expect(map.get("🟢")).toBe("5215685881989442149");
});

test("variation selectors do not block a match and the original text is kept as fallback", () => {
  expect(renderRich("❗ By purchasing", { map })).toBe('<tg-emoji emoji-id="6206174450765796040">❗</tg-emoji> By purchasing');
});

test("emoji without a saved Premium version stay plain; plain-emoji settings are not a source", () => {
  expect(renderRich("🛒 Buy 🚀 now <b>", { map })).toBe("🛒 Buy 🚀 now &lt;b&gt;");
});

test("an explicit Premium emoji chosen for the text is never replaced", () => {
  expect(renderRich("{ce:5413879192267805083:🟢} Duration", { map })).toBe(
    '<tg-emoji emoji-id="5413879192267805083">🟢</tg-emoji> Duration',
  );
});

test("replacements stop at the per-message budget so Telegram's entity limit is never exceeded", () => {
  const budget = { left: 2 };
  const out = applyPremiumGlyphs("🟢🟢🟢🟢", map, budget);
  expect(out.match(/<tg-emoji/g)?.length).toBe(2);
  expect(out.endsWith("🟢🟢")).toBe(true);
});

test("stored text is not changed: without the lookup the output is identical to before", () => {
  expect(renderRich("🟢 Ready")).toBe("🟢 Ready");
});
