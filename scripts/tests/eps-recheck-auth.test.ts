import { beforeEach, expect, mock, test } from "bun:test";

let rechecks = 0;
let keptAlive = 0;
mock.module("@tanstack/react-start", () => ({ createServerFn: () => {
  const chain = { middleware: () => chain, inputValidator: () => chain, handler: (handler: unknown) => handler };
  return chain;
} }));
mock.module("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
mock.module("@/lib/eps-recheck.server", () => ({ recheckPendingEpsPayment: async (key: string) => {
  rechecks++;
  return { ok: false, reason: `Checked ${key}` };
} }));
mock.module("@/lib/bg.server", () => ({ keepAlive: async (work: Promise<unknown>) => {
  keptAlive++;
  return await work;
} }));

const { recheckEpsPayment } = await import("../../src/lib/eps-recheck.functions");
type Handler = (input: { context: { userId: string; supabase: { rpc: () => Promise<{ data: boolean }> } }; data: { key: string } }) => Promise<{ ok: boolean; reason: string }>;
const run = recheckEpsPayment as unknown as Handler;
const context = (admin: boolean) => ({ userId: "admin-1", supabase: { rpc: async () => ({ data: admin }) } });
const key = "d-11111111-1111-4111-8111-111111111111";

beforeEach(() => { rechecks = 0; keptAlive = 0; });

test("non-admin cannot trigger an EPS provider recheck", async () => {
  await expect(run({ context: context(false), data: { key } })).rejects.toThrow("Forbidden");
  expect(rechecks).toBe(0);
  expect(keptAlive).toBe(0);
});

test("verified admin recheck stays alive until existing settlement finishes", async () => {
  await expect(run({ context: context(true), data: { key } })).resolves.toEqual({ ok: false, reason: `Checked ${key}` });
  expect(rechecks).toBe(1);
  expect(keptAlive).toBe(1);
});
