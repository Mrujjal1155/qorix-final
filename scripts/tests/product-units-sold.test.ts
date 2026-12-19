import { expect, test } from "bun:test";
import { productUnitsSold, sumSoldUnits } from "../../src/lib/bot/units-sold";

test("sold units add order quantities instead of counting order rows", () => {
  expect(sumSoldUnits([{ quantity: 50 }, { quantity: 1 }, { quantity: 200 }])).toBe(251);
  expect(sumSoldUnits([{ quantity: null }, { quantity: -3 }, { quantity: "4" }])).toBe(4);
  expect(sumSoldUnits(null)).toBe(0);
});

test("the database total is used when available", async () => {
  const db = { rpc: async (name: string, args: any) => ({ data: name === "product_units_sold" && args._product_id === "p1" ? 12741 : 0, error: null }) };
  expect(await productUnitsSold(db, "p1")).toBe(12741);
});

test("without the database total, only completed orders are summed across pages", async () => {
  const filters: Array<[string, string]> = [];
  const rows = Array.from({ length: 1500 }, () => ({ quantity: 2 }));
  const db = {
    rpc: async () => ({ data: null, error: { message: "function not found" } }),
    from: () => {
      const q: any = {
        select: () => q,
        eq: (c: string, v: string) => { filters.push([c, v]); return q; },
        order: () => q,
        range: async (a: number, b: number) => ({ data: rows.slice(a, b + 1), error: null }),
      };
      return q;
    },
  };
  expect(await productUnitsSold(db, "p1")).toBe(3000);
  expect(filters).toContainEqual(["status", "completed"]);
  expect(filters).toContainEqual(["product_id", "p1"]);
});
