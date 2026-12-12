import { expect, test } from "bun:test";
import { publicStorageObjectUrl, publicStorageOrigin, trustedArtworkOrigin } from "../../src/lib/public-storage-url";

test("public upload URLs use the external API, preserving storage paths and escaping file names", () => {
  expect(publicStorageObjectUrl("https://api.qorixlab.com/", "public-images", "2026-12-12/product image.png"))
    .toBe("https://api.qorixlab.com/storage/v1/object/public/public-images/2026-12-12/product%20image.png");
});
test("internal Docker and insecure or credential-bearing origins cannot produce public URLs", () => {
  for (const origin of [undefined, "http://kong:8000", "https://kong", "https://127.0.0.1", "https://api.local", "https://user:secret@api.qorixlab.com", "https://api.qorixlab.com?token=x"]) {
    expect(() => publicStorageOrigin(origin)).toThrow();
  }
});
test("legacy Supabase public URLs keep their original origin and path", () => {
  const origin = "https://old-project.supabase.co";
  expect(publicStorageObjectUrl(origin, "public-images", "old.png")).toBe(`${origin}/storage/v1/object/public/public-images/old.png`);
  expect(trustedArtworkOrigin(new URL(`${origin}/storage/v1/object/public/public-images/old.webp`))).toBe(true);
});
test("configured public artwork origin is allowed without accepting unrelated hosts", () => {
  expect(trustedArtworkOrigin(new URL("https://media.shop.test/file.webp"), "https://media.shop.test")).toBe(true);
  expect(trustedArtworkOrigin(new URL("https://other.shop.test/file.webp"), "https://media.shop.test")).toBe(false);
});