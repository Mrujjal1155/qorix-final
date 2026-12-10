import { expect, test } from "bun:test";
import { changeAdminPassword, needsTwoStepCode, normalizeTwoStepCode, validatePasswordChange } from "../../src/lib/admin-security";

test("a code is asked only when 2-step verification is enabled and not yet passed", () => {
  expect(needsTwoStepCode({ currentLevel: "aal1", nextLevel: "aal2" })).toBe(true);
  expect(needsTwoStepCode({ currentLevel: "aal2", nextLevel: "aal2" })).toBe(false);
  expect(needsTwoStepCode({ currentLevel: "aal1", nextLevel: "aal1" })).toBe(false);
  expect(needsTwoStepCode(null)).toBe(false);
});

test("only six-digit codes are accepted", () => {
  expect(normalizeTwoStepCode("123 456")).toBe("123456");
  expect(normalizeTwoStepCode("12345")).toBeNull();
  expect(normalizeTwoStepCode("12345a")).toBeNull();
});

test("a wrong current password never changes the password", async () => {
  const updates: string[] = [];
  const auth = (ok: boolean) => ({
    verifyCurrent: async () => ok,
    updatePassword: async (p: string) => { updates.push(p); return { error: null }; },
  });
  await expect(changeAdminPassword(auth(false), "old-pass-1", "new-pass-22", "new-pass-22")).rejects.toThrow("Current password is incorrect.");
  expect(updates).toHaveLength(0);
  await changeAdminPassword(auth(true), "old-pass-1", "new-pass-22", "new-pass-22");
  expect(updates).toEqual(["new-pass-22"]);
});

test("the new password must be confirmed, long enough and different", () => {
  expect(validatePasswordChange("", "new-pass-22", "new-pass-22")).toContain("current");
  expect(validatePasswordChange("old-pass-1", "short", "short")).toContain("8 characters");
  expect(validatePasswordChange("old-pass-1", "new-pass-22", "new-pass-23")).toContain("do not match");
  expect(validatePasswordChange("same-pass-1", "same-pass-1", "same-pass-1")).toContain("different");
  expect(validatePasswordChange("old-pass-1", "new-pass-22", "new-pass-22")).toBeNull();
});
