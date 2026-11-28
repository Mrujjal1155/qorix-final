import { describe, expect, test } from "bun:test";
import { filterEnabledSupplierProducts } from "../../src/lib/suppliers/visibility-guard.server";

const rows = [
  { id: "in-house", supplier_id: null },
  { id: "enabled", supplier_id: "supplier-on" },
  { id: "disabled", supplier_id: "supplier-off" },
  { id: "missing", supplier_id: "supplier-deleted" },
];

describe("Supplier product visibility", () => {
  test("products from a disabled supplier are hidden", () => {
    expect(filterEnabledSupplierProducts(rows, new Set(["supplier-on"])).map((row) => row.id)).toEqual(["in-house", "enabled"]);
  });

  test("turning the supplier back on restores its products without changing product state", () => {
    expect(filterEnabledSupplierProducts(rows, new Set(["supplier-on", "supplier-off"])).map((row) => row.id)).toEqual([
      "in-house",
      "enabled",
      "disabled",
    ]);
  });

  test("in-house products never depend on the supplier list", () => {
    expect(filterEnabledSupplierProducts(rows, new Set()).map((row) => row.id)).toEqual(["in-house"]);
  });
});
