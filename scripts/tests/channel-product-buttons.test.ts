import { describe, expect, it } from "bun:test";
import { channelProductRow, productWebsiteUrl } from "../../src/lib/bot/channel-product-buttons";

describe("group/channel product alert buttons", () => {
  const botUrl = "https://t.me/QORIX3_bot?start=p_1b2c";
  const websiteUrl = "https://qorixlab.com/store/gemini-pro";

  it("puts the bot button left and the website button right in one row", () => {
    const kb = channelProductRow({ botUrl, websiteUrl, botEmojiId: "5204116184986844054", websiteGlyph: "🌐" });
    expect(kb).toHaveLength(1);
    expect(kb?.[0]?.map((b) => b.url)).toEqual([botUrl, websiteUrl]);
    expect(kb?.[0]?.[0]).toEqual({ text: "Buy in Bot", url: botUrl, style: "primary", icon_custom_emoji_id: "5204116184986844054" });
    expect(kb?.[0]?.[1]).toEqual({ text: "🌐 Buy on Website", url: websiteUrl, style: "success" });
  });

  it("opens the same product on the website by slug or id", () => {
    expect(productWebsiteUrl("https://qorixlab.com/", "gemini-pro")).toBe(websiteUrl);
    expect(productWebsiteUrl("https://qorixlab.com", "0d6f2a1e-1111-4222-8333-444455556666")).toBe("https://qorixlab.com/store/0d6f2a1e-1111-4222-8333-444455556666");
  });

  it("never builds an unsafe or non-https website link", () => {
    expect(productWebsiteUrl("http://qorixlab.com", "gemini-pro")).toBeNull();
    expect(productWebsiteUrl("", "gemini-pro")).toBeNull();
    expect(productWebsiteUrl("https://qorixlab.com", "../admin")).toBeNull();
    expect(productWebsiteUrl("https://qorixlab.com", "a?x=1")).toBeNull();
  });

  it("keeps the remaining button when one side is unavailable", () => {
    expect(channelProductRow({ botUrl, websiteUrl: null })?.[0]?.map((b) => b.url)).toEqual([botUrl]);
    expect(channelProductRow({ botUrl: null, websiteUrl })?.[0]?.map((b) => b.url)).toEqual([websiteUrl]);
    expect(channelProductRow({ botUrl: null, websiteUrl: "" })).toBeUndefined();
  });
});
