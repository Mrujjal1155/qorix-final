import { expect, test } from "bun:test";
import { redeemCodeWasSent } from "../../src/lib/admin-redeem-status";

const inputs = { muse_redeem_code: "AB12CD" };
const accepted = {
  customer_inputs: inputs,
  supplier_order_id: "RA-1",
  supplier_pending: { code: "RA-1", supplier_id: "provider-fixture" },
};

test("redeem code is marked only after confirmed supplier acceptance while delivery waits", () => {
  expect(redeemCodeWasSent({ status: "pending", meta: accepted })).toBe(true);
  expect(redeemCodeWasSent({ status: "pending", meta: { customer_inputs: inputs } })).toBe(false);
  expect(redeemCodeWasSent({ status: "pending", meta: { ...accepted, supplier_pending: null } })).toBe(false);
  expect(redeemCodeWasSent({ status: "pending", meta: { ...accepted, supplier_pending: { code: "RA-OTHER", supplier_id: "provider-fixture" } } })).toBe(false);
});

test("completed accepted orders retain the marker without equating sent with delivered", () => {
  expect(redeemCodeWasSent({ status: "completed", meta: { customer_inputs: inputs, supplier_order_id: "RA-1" } })).toBe(true);
  expect(redeemCodeWasSent({ status: "completed", meta: { customer_inputs: inputs } })).toBe(false);
});

test("failed, refunded, unpaid and uncertain attempts are not marked", () => {
  for (const status of ["failed", "refunded", "cancelled", "awaiting_payment"]) {
    expect(redeemCodeWasSent({ status, meta: accepted })).toBe(false);
  }
  expect(redeemCodeWasSent({ status: "pending", meta: { customer_inputs: inputs, supplier_request_id: "attempt-1" } })).toBe(false);
});

test("only a nonempty redeem or invite code is marked, not email or other buyer information", () => {
  for (const customer_inputs of [{ email: "fixture@example.test" }, { coupon_code: "AB12CD" }, { muse_redeem_code: " " }]) {
    expect(redeemCodeWasSent({ status: "pending", meta: { ...accepted, customer_inputs } })).toBe(false);
  }
  expect(redeemCodeWasSent({ status: "pending", meta: { ...accepted, customer_inputs: { invite_code: "AB12CD" } } })).toBe(true);
  expect(redeemCodeWasSent({ status: "pending", meta: { ...accepted, customer_inputs: { redeemCode: "AB12CD" } } })).toBe(true);
  expect(redeemCodeWasSent({ status: "pending", meta: null })).toBe(false);
});