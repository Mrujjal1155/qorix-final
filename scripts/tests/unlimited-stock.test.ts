import { expect, test } from "bun:test";
import { isUnlimitedStock, stockCountText } from "../../src/lib/stock-status";
import { simplePlanStock } from "../../src/lib/bot/simple-shop";
import { existingProductSyncPatch } from "../../src/lib/suppliers/sync-patch";

test("never-ending supplier stock reads Unlimited instead of the stored marker", () => {
  expect(isUnlimitedStock(9999)).toBe(true);
  expect(stockCountText(9999)).toBe("Unlimited");
  expect(stockCountText(14711)).toBe("14711");
  expect(stockCountText(0)).toBe("0");
});

test("bot product buttons show Unlimited for never-ending supplier stock", () => {
  expect(simplePlanStock({ id: "a", name: "A", price: 1, stock: 9999, delivery_type: "auto" })).toBe("Unlimited");
  expect(simplePlanStock({ id: "a", name: "A", price: 1, stock: 5, delivery_type: "auto" })).toBe("5 left");
});

test("a sync carries the supplier's required buyer details to the product", () => {
  const fields = [{ key: "muse_redeem_code", label: "Code", type: "text", required: true }];
  expect(existingProductSyncPatch({ price: 1, stock: 9999, supplierEnabled: true, supplierInputFields: fields })["customer_input_fields"]).toEqual(fields);
});
