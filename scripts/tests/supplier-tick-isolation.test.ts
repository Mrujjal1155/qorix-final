import { beforeEach, expect, mock, test } from "bun:test";

type Handler = (input: { request: Request }) => Promise<Response>;
type Config = { server: { handlers: { GET: Handler; POST: Handler } } };
const handlers = new Map<string, Config>();
let authorized = true;
let syncs = 0;
let watches = 0;
let ticks = 0;
let throttledTicks = 0;

mock.module("@tanstack/react-router", () => ({
  createFileRoute: (path: string) => (config: Config) => {
    handlers.set(path, config);
    return config;
  },
}));
mock.module("@/lib/cron-auth.server", () => ({ isCronAuthorized: async () => authorized }));
mock.module("@/integrations/supabase/client.server", () => ({ supabaseAdmin: {} }));
mock.module("@/lib/suppliers/buy-watch.server", () => ({
  BUY_WATCH_TICK_WINDOW_MS: 10_000,
  runBuyWatchWindow: async () => { watches++; },
}));
mock.module("@/lib/bg.server", () => ({ backgroundWaitUntil: () => false }));
mock.module("@/lib/suppliers/sync.server", () => ({
  maybeAutoSyncSuppliers: async () => { syncs++; return { synced: true }; },
}));
mock.module("@/lib/bot/preorder.server", () => ({ fulfillPreorders: async () => {} }));
mock.module("@/lib/suppliers/fulfil.server", () => ({ recoverInterruptedBotSupplierOrders: async () => {} }));
mock.module("@/lib/notify-tick.server", () => ({
  runNotifyTick: async () => { ticks++; return { sent: 1 }; },
  startNotifyTickIfDue: () => { throttledTicks++; return Promise.resolve(); },
}));

await import("../../src/routes/api/public/suppliers/sync");
await import("../../src/routes/api/public/suppliers/notify");

beforeEach(() => {
  authorized = true;
  syncs = watches = ticks = throttledTicks = 0;
});

async function call(path: string, method: "GET" | "POST") {
  const config = handlers.get(path);
  if (!config) throw new Error(`Missing handler: ${path}`);
  return config.server.handlers[method]({ request: new Request(`https://example.test${path}`, { method }) });
}

test("supplier sync runs sync and buy watch without starting either notification tick", async () => {
  for (const method of ["GET", "POST"] as const) {
    const response = await call("/api/public/suppliers/sync", method);
    expect(await response.json()).toEqual({ ok: true, synced: true });
  }
  expect(syncs).toBe(2);
  expect(watches).toBe(2);
  expect(ticks).toBe(0);
  expect(throttledTicks).toBe(0);
});

test("the dedicated notify call runs the delivery tick without sync or buy watch", async () => {
  for (const method of ["GET", "POST"] as const) {
    const response = await call("/api/public/suppliers/notify", method);
    expect(await response.json()).toEqual({ ok: true, sent: 1 });
  }
  expect(ticks).toBe(2);
  expect(throttledTicks).toBe(0);
  expect(syncs).toBe(0);
  expect(watches).toBe(0);
});

test("unauthorized scheduler calls cannot start sync, buy watch or delivery", async () => {
  authorized = false;
  for (const path of ["/api/public/suppliers/sync", "/api/public/suppliers/notify"]) {
    for (const method of ["GET", "POST"] as const) {
      expect((await call(path, method)).status).toBe(401);
    }
  }
  expect(syncs).toBe(0);
  expect(watches).toBe(0);
  expect(ticks).toBe(0);
  expect(throttledTicks).toBe(0);
});