import { describe, expect, it } from "vitest";
import { isUnlimitedStock, stockCountText } from "@/lib/stock-status";
import { simplePlanStock } from "@/lib/bot/simple-shop";
import { existingProductSyncPatch } from "@/lib/suppliers/sync-patch";

describe("supplier products that never run out", () => {
  it("shows Unlimited instead of the stored marker", () => {
    expect(isUnlimitedStock(9999)).toBe(true);
    expect(stockCountText(9999)).toBe("Unlimited");
    expect(stockCountText(14711)).toBe("14711");
    expect(stockCountText(0)).toBe("0");
  });
  it("shows Unlimited on bot product buttons", () => {
    expect(simplePlanStock({ id: "a", name: "A", price: 1, stock: 9999, delivery_type: "auto" })).toBe("Unlimited");
    expect(simplePlanStock({ id: "a", name: "A", price: 1, stock: 5, delivery_type: "auto" })).toBe("5 left");
  });
  it("carries the supplier's required buyer details into the product patch", () => {
    const fields = [{ key: "muse_redeem_code", label: "Code", type: "text", required: true }];
    expect(existingProductSyncPatch({ price: 1, stock: 9999, supplierEnabled: true, supplierInputFields: fields })["customer_input_fields"]).toEqual(fields);
  });
});
