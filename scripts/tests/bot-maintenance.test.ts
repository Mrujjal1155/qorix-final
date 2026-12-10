import { expect, test } from "bun:test";

// Execute the real dispatcher with local dependencies: no Telegram sends or real orders.
const source = await Bun.file("src/lib/bot/engine.server.ts").text();
const transpiler = new Bun.Transpiler({ loader: "ts" });
const start = source.indexOf("async function liveBotMaintenance(");
const end = source.indexOf("async function handleMessage(", start);
if (start < 0 || end <= start) throw new Error("Bot maintenance dispatcher not found");
const code = transpiler.transformSync(source.slice(start, end).replace("export async function", "async function"));

function fixture(cold = false) {
  let live: Record<string, string> = { bot_maintenance: "on", admin_ids: "99" };
  let readError = false;
  const events: string[] = [];
  const reads: string[][] = [];
  const deps = {
    db: { from: () => ({ select: () => ({ in: async (_key: string, keys: string[]) => {
      reads.push(keys);
      return { data: Object.entries(live).map(([key, value]) => ({ key, value })), error: readError ? {} : null };
    } }) }) },
    settingsCache: cold ? null : { at: Date.now(), data: { bot_maintenance: "" } },
    SETTINGS_TTL_MS: 30_000,
    getSettings: async () => ({ bot_maintenance: "", admin_ids: "" }),
    isAdmin: async (id: number, settings: Record<string, string>) =>
      `${settings['admin_ids'] ?? ''},${settings['admin_telegram_ids'] ?? ''}`.split(/[,\s]+/).includes(String(id)),
    defer: (work: Promise<unknown> | (() => Promise<unknown>)) => { if (typeof work === "function") void work(); },
    sweepBinanceDeposits: async () => {}, flushBackground: async () => {},
    sendMessage: async () => { events.push("notice"); },
    answerCallback: async (_id: string, _text?: string, alert?: boolean) => { events.push(alert ? "alert" : "ack"); },
    escapeHtml: (text: string) => text,
    handleMessage: async () => { events.push("menu"); },
    handleCallback: async () => { events.push("callback-menu"); },
    handleStarsPreCheckout: async () => { events.push("pre-checkout"); },
    handleStarsPaid: async () => { events.push("paid"); },
    membershipContact: () => null, recordContact: async () => {},
  };
  const handle = new Function(...Object.keys(deps), `${code}; return handleUpdate;`)(...Object.values(deps)) as
    (update: unknown) => Promise<void>;
  return { handle, events, reads, set: (settings: Record<string, string>) => { live = settings; }, fail: () => { readError = true; } };
}

const message = (id = 7, text = "/start") => ({ message: { from: { id }, chat: { id, type: "private" }, text } });
const callback = (id = 7) => ({ callback_query: { id: "cb1", from: { id }, data: "shop:0", message: { chat: { id } } } });

test("customer Start is blocked even when cached maintenance is off", async () => {
  const f = fixture(); await f.handle(message());
  expect(f.events).toEqual(["notice"]);
  expect(f.reads[0]).toEqual(["bot_maintenance", "bot_maintenance_message", "admin_telegram_ids", "admin_ids"]);
});
test("customer persistent menu is blocked during maintenance", async () => {
  const f = fixture(); await f.handle(message(7, "Products"));
  expect(f.events).toEqual(["notice"]);
});
test("old inline menu cannot bypass maintenance", async () => {
  const f = fixture(); await f.handle(callback());
  expect(f.events).toEqual(["alert"]);
});
test("cold worker acknowledges the callback and shows a notice without opening menus", async () => {
  const f = fixture(true); await f.handle(callback());
  expect(f.events).toEqual(["ack", "notice"]);
});
test("live admin exemption preserves Start and inline menus", async () => {
  const f = fixture(); await f.handle(message(99)); await f.handle(callback(99));
  expect(f.events).toEqual(["menu", "callback-menu"]);
});
test("a changed live switch takes effect on the very next customer update", async () => {
  const f = fixture(); await f.handle(message());
  f.set({ bot_maintenance: "" }); await f.handle(message());
  f.set({ bot_maintenance: "on" }); await f.handle(callback());
  expect(f.events).toEqual(["notice", "menu", "alert"]);
  expect(f.reads).toHaveLength(3);
});
test("accepted payment processing stays outside the maintenance menu gate", async () => {
  const f = fixture(); await f.handle({ message: { successful_payment: {} } });
  await f.handle({ pre_checkout_query: { id: "paid-attempt" } });
  expect(f.events).toEqual(["paid", "pre-checkout"]);
  expect(f.reads).toHaveLength(0);
});
test("failed maintenance reads never silently open customer menus", async () => {
  const f = fixture(); f.fail();
  await expect(f.handle(message())).rejects.toThrow("Could not check bot maintenance");
  expect(f.events).toEqual([]);
});