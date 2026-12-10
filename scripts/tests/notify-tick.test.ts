import { expect, test } from "bun:test";
import { notifyTickDue } from "../../src/lib/notify-tick";

const T = 1_800_000_000_000;

test("the delivery tick runs once a minute from the 15-second sync call", () => {
  expect(notifyTickDue(0, false, T)).toBe(true); // first call after a restart
  expect(notifyTickDue(T, false, T + 15_000)).toBe(false);
  expect(notifyTickDue(T, false, T + 45_000)).toBe(false);
  expect(notifyTickDue(T, false, T + 60_000)).toBe(true);
});

test("a tick still running is never started twice, unless it is stuck", () => {
  expect(notifyTickDue(T, true, T + 60_000)).toBe(false);
  expect(notifyTickDue(T, true, T + 4 * 60_000)).toBe(false);
  expect(notifyTickDue(T, true, T + 5 * 60_000)).toBe(true);
});
