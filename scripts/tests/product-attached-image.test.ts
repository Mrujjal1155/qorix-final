import { describe, expect, it } from "bun:test";
import { attachableProductImage, bannerImg } from "@/lib/bot/products-banner";

describe("product image attached to the details card", () => {
  it("attaches an https still image to the card", () => {
    const url = "https://cdn.example.com/p/muse.png?v=2";
    expect(attachableProductImage(url)).toBe(url);
    expect(bannerImg(attachableProductImage(url))).toBe(`<img src="${url}"/>`);
  });

  it("attaches an https GIF to the same card", () => {
    const url = "https://cdn.example.com/p/muse.GIF?x=1";
    expect(attachableProductImage(url)).toBe(url);
    expect(bannerImg(attachableProductImage(url))).toBe(`<img src="${url}"/>`);
  });

  it("keeps video links and Telegram file ids as a separate media message", () => {
    expect(attachableProductImage("https://cdn.example.com/p/muse.mp4")).toBeNull();
    expect(attachableProductImage("AgACAgUAAxkBAAIBQ2")).toBeNull();
    expect(attachableProductImage("http://cdn.example.com/p/muse.png")).toBeNull();
    expect(attachableProductImage("")).toBeNull();
    expect(attachableProductImage(null)).toBeNull();
  });
});
