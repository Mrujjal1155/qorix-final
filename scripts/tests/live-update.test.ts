import { describe, expect, test } from "bun:test";
import { buildLivePost, livePostKeyboard, maskId, maskName, paymentLabel } from "../../src/lib/live-update";

describe("live update channel posts", () => {
  test("purchase posts open the same product in bot and website in one row", () => {
    const id = "11111111-1111-4111-8111-111111111111";
    const kb = livePostKeyboard("purchase", "@QORIX3_bot", "5204116184986844054", id, `https://qorixlab.com/store/${id}`);
    expect(kb).toHaveLength(1);
    expect(kb?.[0]).toHaveLength(2);
    expect(kb?.[0]?.[0]?.url).toBe(`https://t.me/QORIX3_bot?start=p_${id}`);
    expect(kb?.[0]?.[0]?.style).toBe("primary");
    expect(kb?.[0]?.[0]?.icon_custom_emoji_id).toBe("5204116184986844054");
    expect(kb?.[0]?.[1]?.url).toBe(`https://qorixlab.com/store/${id}`);
    expect(kb?.[0]?.[1]?.style).toBe("success");
  });
  test("topup and member never receive purchase buttons even with product links", () => {
    for (const kind of ["topup", "member"] as const) {
      expect(livePostKeyboard(kind, "QORIX3_bot", null, "product-1", "https://qorixlab.com/store/product-1")).toBeUndefined();
    }
  });
  test("purchase posts get a Buy Now button that opens the bot", () => {
    const kb = livePostKeyboard("purchase", "QORIX3_bot");
    expect(kb?.[0]?.[0]?.url).toBe("https://t.me/QORIX3_bot");
    expect(kb?.[0]?.[0]?.style).toBe("primary");
    expect(kb?.[0]?.[0]?.icon_custom_emoji_id).toBeUndefined();
    expect(livePostKeyboard("purchase", "@QORIX3_bot")).toEqual(kb);
  });
  test("purchase button uses the exact product premium emoji", () => {
    expect(livePostKeyboard("purchase", "QORIX3_bot", "5204116184986844054")?.[0]?.[0]?.icon_custom_emoji_id).toBe("5204116184986844054");
    expect(livePostKeyboard("purchase", "QORIX3_bot", "5304116184986844055")?.[0]?.[0]?.icon_custom_emoji_id).toBe("5304116184986844055");
  });
  test("missing or invalid product premium emoji produces no button icon", () => {
    for (const icon of [undefined, null, "", "📦", "invalid", "123"]) {
      expect(livePostKeyboard("purchase", "QORIX3_bot", icon)?.[0]?.[0]?.icon_custom_emoji_id).toBeUndefined();
    }
  });
  test("top-up, member posts and missing username stay plain", () => {
    expect(livePostKeyboard("topup", "QORIX3_bot")).toBeUndefined();
    expect(livePostKeyboard("member", "QORIX3_bot")).toBeUndefined();
    expect(livePostKeyboard("purchase", "")).toBeUndefined();
    expect(livePostKeyboard("purchase", undefined)).toBeUndefined();
  });
  test("ID is partly hidden like 2808***968", () => {
    expect(maskId("2808123968")).toBe("2808***968");
  });
  test("customer name is hidden like A****", () => {
    expect(maskName("ahmed")).toBe("A****");
  });
  test("wallet purchases show Wallet, binance shows Binance Pay, reseller shows Reseller Balance", () => {
    expect(paymentLabel("balance")).toBe("Wallet");
    expect(paymentLabel("binance_pay")).toBe("Binance Pay");
    expect(paymentLabel("reseller_balance")).toBe("Reseller Balance");
  });
  test("reseller API sale renders like any other purchase, identity masked", () => {
    const t = buildLivePost("purchase", { uid: "7f3c9d21-55ab-4c88-90e1-2b6f4a77c3d4", name: "Rahim", product: "Netflix 1M", qty: 2, method: "reseller_balance" }, new Date("2026-10-24T17:32:00Z"));
    expect(t).not.toContain("7f3c9d21");
    expect(t).not.toContain("Rahim");
    expect(t).toContain("<td>🛒 Product</td><td align=\"right\"><b>Netflix 1M</b>");
    expect(t).toContain("Reseller Balance");
    expect(t).toContain("Successfully delivered");
  });
  test("purchase post never contains the full id or name", () => {
    const t = buildLivePost("purchase", { uid: "2808123968", name: "Ahmed", product: "Gemini", qty: 3, method: "balance" }, new Date("2026-10-24T17:32:00Z"));
    expect(t).not.toContain("2808123968");
    expect(t).not.toContain("Ahmed");
    expect(t).toContain("<td>⭐ Quantity</td><td align=\"right\"><b>3</b>");
    expect(t).toContain("24-Oct-2026 05:32 PM UTC");
  });
  test("premium emoji id becomes a tg-emoji tag", () => {
    const t = buildLivePost("topup", { uid: "1", method: "oxapay" }, new Date(), { title: "5204116184986844054" });
    expect(t).toContain('<tg-emoji emoji-id="5204116184986844054">💰</tg-emoji>');
  });
  test("each card has its own heading", () => {
    const d = new Date();
    expect(buildLivePost("purchase", { uid: "1" }, d)).toContain("Thank You for Your Purchase!");
    expect(buildLivePost("topup", { uid: "1" }, d)).toContain("Balance Top-up Confirmed");
    expect(buildLivePost("member", { uid: "1" }, d)).toContain("Welcome to the Family!");
  });
});

test("a processing purchase post never claims delivery and keeps the buyer masked", () => {
  const waiting = buildLivePost("purchase", { uid: "2808123968", name: "Ahmed", product: "Muse AI 30B", qty: 1, method: "wallet", processing: true }, new Date());
  expect(waiting).toContain("Order Received!");
  expect(waiting).toContain("Processing");
  expect(waiting).not.toContain("delivered");
  expect(waiting).not.toContain("2808123968");
  expect(waiting).not.toContain("Ahmed");
  const done = buildLivePost("purchase", { uid: "2808123968", name: "Ahmed", product: "Muse AI 30B", qty: 1, method: "wallet" }, new Date());
  expect(done).toContain("Successfully delivered");
});

