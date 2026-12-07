import { describe, expect, it } from "bun:test";
import { gatewayCheckoutSnapshot } from "../../src/lib/bot/checkout-snapshot";

describe("gateway checkout snapshot", () => {
  it("keeps the buyer details a supplier needs on a gateway-paid checkout", () => {
    const snap = gatewayCheckoutSnapshot(
      { items: [{ product_id: "p1", qty: 1 }], coupon: null, summary: "1x Muse", customer_inputs: { p1: { muse_redeem_code: "JHPLR8" } }, inputs: { p2: ["a@b.co"] } },
      4.95,
    );
    expect(snap.customer_inputs).toEqual({ p1: { muse_redeem_code: "JHPLR8" } });
    expect(snap.inputs).toEqual({ p2: ["a@b.co"] });
    expect(snap.total).toBe(4.95);
  });
  it("adds nothing when the buyer typed nothing", () => {
    expect(gatewayCheckoutSnapshot({ items: [] }, 1)).toEqual({ items: [], coupon: null, summary: "", total: 1 });
  });
});
