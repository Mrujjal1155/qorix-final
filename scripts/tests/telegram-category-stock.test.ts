import { describe, expect, test } from "bun:test";
import { availableCatalogue, availableFirst, categoryCatalogue, stockRowStyle, stockedCategoriesFirst, telegramCategories } from "../../src/lib/bot/catalogue";

describe("Telegram category stock visibility", () => {
  const products = [
    { id: "ready", category_id: "canva", stock: 3, delivery_type: "auto", price: 2 },
    { id: "sold-out", category_id: "canva", stock: 0, delivery_type: "auto", price: 1 },
    { id: "preorder", category_id: "canva", stock: 0, delivery_type: "auto", preorder_enabled: true },
    { id: "linked", category_id: "other", stock: 0, delivery_type: "auto" },
    { id: "unlimited", category_id: "canva", stock: 0, delivery_type: "manual" },
    { id: "limited", category_id: "canva", stock: 0, delivery_type: "manual", manual_stock_limited: true },
  ];
  test("the channel filter never caps categories at 16", () => {
    const categories = Array.from({ length: 24 }, (_, i) => ({ id: String(i), is_active: true, channel: "both" }));
    expect(telegramCategories(categories).map((c) => c.id)).toEqual(categories.map((c) => c.id));
    expect(telegramCategories(categories)).toHaveLength(24);
  });
  test("disabled and website-only categories stay hidden", () => {
    expect(telegramCategories([
      { id: "off", is_active: false, channel: "both" },
      { id: "web", is_active: true, channel: "website" },
      { id: "bot", is_active: true, channel: "telegram" },
    ]).map((c) => c.id)).toEqual(["bot"]);
  });
  test("category click hides sold-out products, keeps pre-order rows, and never duplicates linked rows", () => {
    const list = categoryCatalogue(products, "canva", { canva: new Set(["linked", "ready"]) });
    expect(list.map((p) => p.id)).toEqual(["ready", "preorder", "unlimited"]);
    expect(list[0]).toBe(products[0]);
    expect(categoryCatalogue(products, "other", {})).toEqual([]);
    expect(categoryCatalogue(products, "empty", {})).toEqual([]);
  });
  test("favorites and All Products exclude sold-out rows including preorders", () => {
    expect(availableCatalogue(products).map((p) => p.id)).toEqual(["ready", "unlimited"]);
    expect(availableCatalogue([products[1], products[2], products[5]].filter((p) => p !== undefined))).toEqual([]);
  });
  test("sold-out automatic and limited manual rows are red; unlimited manual retains the chosen colour", () => {
    expect(products.map((p) => stockRowStyle(p, "primary"))).toEqual(["primary", "danger", "danger", "danger", "primary", "danger"]);
    expect(stockRowStyle({ stock: 2, delivery_type: "auto" }, "success")).toBe("success");
  });
  test("products keep their original serial inside available and sold-out groups", () => {
    expect(availableFirst(products).map((p) => p.id)).toEqual(["ready", "unlimited", "sold-out", "preorder", "linked", "limited"]);
  });
  test("categories with no in-stock product are hidden; they return as soon as stock does", () => {
    const categories = [{ id: "empty" }, { id: "other" }, { id: "canva" }];
    expect(stockedCategoriesFirst(categories, products, { canva: new Set(["ready"]) }).map((c) => c.id)).toEqual(["canva"]);
    const restocked = products.map((p) => (p.id === "linked" ? { ...p, stock: 4 } : p));
    expect(stockedCategoriesFirst(categories, restocked, {}).map((c) => c.id)).toEqual(["other", "canva"]);
  });
  test("a pre-order-only category stays, after the in-stock ones", () => {
    const rows = [{ id: "a", category_id: "pre", stock: 0, preorder_enabled: true }, { id: "b", category_id: "in", stock: 1 }];
    expect(stockedCategoriesFirst([{ id: "pre" }, { id: "in" }], rows, {}).map((c) => c.id)).toEqual(["in", "pre"]);
  });
});
