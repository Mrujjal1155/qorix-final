import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { MISSING_GRACE_MS, missingStockPlan, parseMissingLedger } from "../../src/lib/suppliers/missing-grace";


const T0 = Date.parse("2026-12-16T08:00:00Z");

describe("grace wait for items missing from a supplier reply", () => {
  test("a first miss only starts the wait", () => {
    expect(missingStockPlan({ ledger: [], stockedMissingIds: ["a"], nowMs: T0 })).toEqual({ ledger: [["a", T0]], zero: [] });
  });
  test("still missing before the grace ends → nothing; after it → stock 0", () => {
    const ledger = parseMissingLedger([["a", T0]]);
    expect(missingStockPlan({ ledger, stockedMissingIds: ["a"], nowMs: T0 + MISSING_GRACE_MS - 1 }).zero).toEqual([]);
    expect(missingStockPlan({ ledger, stockedMissingIds: ["a"], nowMs: T0 + MISSING_GRACE_MS }).zero).toEqual([["a", T0]]);
  });
  test("an item that came back restarts the wait the next time it goes missing", () => {
    const back = missingStockPlan({ ledger: [["a", T0]], stockedMissingIds: [], nowMs: T0 + 30_000 });
    expect(back.ledger).toEqual([]);
    const again = missingStockPlan({ ledger: back.ledger, stockedMissingIds: ["a"], nowMs: T0 + MISSING_GRACE_MS + 5 });
    expect(again.zero).toEqual([]);
  });
  test("malformed stored values are ignored", () => {
    expect(parseMissingLedger("x")).toEqual([]);
    expect(parseMissingLedger([["a", "nope"], ["", 1], 7, ["b", 5]])).toEqual([["b", 5]]);
  });
});

/** Minimal in-memory stand-in for the three tables the step touches. */
function fakeDb(state: { settings: Record<string, string>; rows: any[]; products: any[]; events: any[] }) {
  return {
    rpc: async (name: string, args: any) => { state.events.push({ name, ...args }); return { error: null }; },
    from(table: string) {
      if (table === "bot_settings") return {
        select: () => ({ eq: (_c: string, key: string) => ({ maybeSingle: async () => ({ data: key in state.settings ? { value: state.settings[key] } : null }) }) }),
        upsert: async (row: any) => { state.settings[row.key] = row.value; return { error: null }; },
      };
      const list = table === "supplier_products" ? state.rows : state.products;
      return {
        select: () => ({ in: async (_c: string, ids: string[]) => ({ data: list.filter((r) => ids.includes(String(r.id))) }) }),
        update: (patch: any) => ({ in: async (_c: string, ids: string[]) => { for (const r of list) if (ids.includes(String(r.id))) Object.assign(r, patch); return { error: null }; } }),
      };
    },
  };
}

describe("a product missing from the supplier reply", () => {
  const supplier = { id: "sup", name: "Supplier", is_enabled: true } as any;
  const build = () => ({
    settings: {} as Record<string, string>,
    events: [] as any[],
    rows: [
      { id: "r1", external_id: "x1", stock: 5, is_listed: true, product_id: "p1", name: "Listed" },
      { id: "r2", external_id: "x2", stock: 9, is_listed: false, product_id: null, name: "Catalogue only" },
      { id: "r3", external_id: "x3", stock: 4, is_listed: true, product_id: "p3", name: "Owner switched off" },
      { id: "r4", external_id: "x4", stock: 2, is_listed: true, product_id: "p4", name: "Still there" },
    ],
    products: [
      { id: "p1", name: "Listed", is_active: true, supplier_stock: 5 },
      { id: "p3", name: "Owner switched off", is_active: false, supplier_stock: 4 },
      { id: "p4", name: "Still there", is_active: true, supplier_stock: 2 },
    ],
  });
  const run = async (state: ReturnType<typeof build>, live: string[], at: number) => {
    const { markMissingSupplierItems } = await import("../../src/lib/suppliers/sync.server");
    return markMissingSupplierItems(fakeDb(state), supplier, new Set(live), state.rows, new Map(state.products.map((p) => [p.id, p])), at);
  };

  test("stays untouched during the grace wait", async () => {
    const state = build();
    await run(state, ["x4"], T0);
    expect(state.rows.map((r) => r.stock)).toEqual([5, 9, 4, 2]);
    expect(state.products.map((p) => p.supplier_stock)).toEqual([5, 4, 2]);
    expect(state.events).toEqual([]);
  });

  test("after the wait: stock 0 only — still active, still listed and linked, one sold-out alert, no removal", async () => {
    const state = build();
    await run(state, ["x4"], T0);
    await run(state, ["x4"], T0 + MISSING_GRACE_MS);
    expect(state.rows.find((r) => r.id === "r1")).toMatchObject({ stock: 0, is_listed: true, product_id: "p1" });
    expect(state.products.find((p) => p.id === "p1")).toMatchObject({ is_active: true, supplier_stock: 0 });
    // Catalogue-only rows are zeroed quietly; an owner-deactivated product keeps its numbers.
    expect(state.rows.find((r) => r.id === "r2")?.stock).toBe(0);
    expect(state.products.find((p) => p.id === "p3")).toMatchObject({ is_active: false, supplier_stock: 4 });
    expect(state.products.find((p) => p.id === "p4")).toMatchObject({ is_active: true, supplier_stock: 2 });
    expect(state.events).toHaveLength(1);
    expect(state.events[0]).toMatchObject({ name: "enqueue_stock_notification", _product_id: "p1", _kind: "out", _stock: 0 });
    // Running again does nothing more: the row already sits at 0.
    await run(state, ["x4"], T0 + MISSING_GRACE_MS + 60_000);
    expect(state.events).toHaveLength(1);
  });

  test("coming back inside the wait cancels it; an empty reply is never treated as sold out", async () => {
    const state = build();
    await run(state, ["x4"], T0);
    await run(state, ["x1", "x2", "x3", "x4"], T0 + 30_000);
    await run(state, ["x4"], T0 + MISSING_GRACE_MS + 1);
    expect(state.products.find((p) => p.id === "p1")?.supplier_stock).toBe(5);
    const empty = build();
    await run(empty, [], T0);
    await run(empty, [], T0 + 10 * MISSING_GRACE_MS);
    expect(empty.rows.map((r) => r.stock)).toEqual([5, 9, 4, 2]);
    expect(empty.events).toEqual([]);
  });

  test("the sync source never switches a product off or unlists it on its own", () => {
    const source = readFileSync(new URL("../../src/lib/suppliers/sync.server.ts", import.meta.url), "utf8");
    expect(source).not.toMatch(/is_active:\s*false/);
    expect(source).not.toMatch(/stock:\s*0,\s*is_listed:\s*false/);
    expect(source).not.toContain("retireMissingSupplierItems");
  });
});
