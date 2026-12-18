import { expect, test } from "bun:test";
import { cleanEpsCheckReason, readEpsLastCheck, withEpsLastCheck } from "../../src/lib/eps-check";

test("EPS diagnostics preserve payment metadata and never become payment flags", () => {
  const checkedAt = "2026-12-18T09:00:00.000Z";
  const meta = withEpsLastCheck({ mtid: "merchant-1", awaiting_payment: true }, "<b>Pending</b> at EPS", checkedAt);
  expect(meta).toEqual({
    mtid: "merchant-1",
    awaiting_payment: true,
    eps_last_check: { checked_at: checkedAt, reason: "Pending at EPS" },
  });
  expect(readEpsLastCheck(meta)).toEqual({ checkedAt, reason: "Pending at EPS" });
});

test("missing and malformed EPS diagnostics stay unreadable instead of inventing a reason", () => {
  expect(readEpsLastCheck(null)).toBeNull();
  expect(readEpsLastCheck({ eps_last_check: { checked_at: "not-a-date", reason: "Pending" } })).toBeNull();
  expect(readEpsLastCheck({ eps_last_check: { checked_at: new Date().toISOString(), reason: "" } })).toBeNull();
});

test("EPS provider errors are plain bounded admin text", () => {
  expect(cleanEpsCheckReason("<b>Gateway</b>   unavailable")).toBe("Gateway unavailable");
  expect(cleanEpsCheckReason("")).toBe("EPS returned no verification reason.");
  expect(cleanEpsCheckReason("x".repeat(600))).toHaveLength(500);
});
