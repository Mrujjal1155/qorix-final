import { describe, expect, it } from "bun:test";
import { productMediaTag } from "@/lib/bot/products-banner";

describe("product media attached to the details card", () => {
  it("attaches an https still image and GIF as img", () => {
    expect(productMediaTag("https://cdn.example.com/p/muse.png?v=2")).toBe('<img src="https://cdn.example.com/p/muse.png?v=2"/>');
    expect(productMediaTag("https://cdn.example.com/p/muse.GIF?x=1")).toBe('<img src="https://cdn.example.com/p/muse.GIF?x=1"/>');
  });
  it("attaches an https MP4 as video in the same card", () => {
    expect(productMediaTag("https://cdn.example.com/p/muse.mp4")).toBe('<video src="https://cdn.example.com/p/muse.mp4"/>');
  });
  it("keeps file ids and non-https as separate media", () => {
    expect(productMediaTag("AgACAgUAAxkBAAIBQ2")).toBeNull();
    expect(productMediaTag("http://cdn.example.com/p/muse.png")).toBeNull();
    expect(productMediaTag("")).toBeNull();
    expect(productMediaTag(null)).toBeNull();
  });
});
