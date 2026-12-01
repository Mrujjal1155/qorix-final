import { beforeEach, expect, mock, test } from 'bun:test';
import { setExecutionCtx } from '../../src/lib/bg.server';

// EPS confirmations must keep the purchase/delivery running after the reply,
// so a closed page or an early-closing EPS connection cannot stop it half-way.
let calls = 0;
let finish: (v: { ok: boolean; orderNo?: number }) => void = () => {};
const pendingWork = () => new Promise<{ ok: boolean; orderNo?: number }>((resolve) => { calls++; finish = resolve; });
mock.module('@tanstack/react-router', () => ({ createFileRoute: () => (options: unknown) => options }));
mock.module('@/lib/eps-dispatch.server', () => ({ dispatchEpsPayment: pendingWork }));
mock.module('@/lib/eps-settle.server', () => ({ settleEpsPayment: pendingWork, epsSettings: async () => ({}) }));
mock.module('@/lib/bot/engine.server', () => ({ settleEpsBotPayment: pendingWork, getSettings: async () => ({ bot_link: 'https://t.me/fixture_bot' }) }));
type H = { server: { handlers: { GET: (a: { request: Request }) => Promise<Response> } } };
const ipn = ((await import('../../src/routes/api/public/eps/ipn')).Route as unknown as H).server.handlers.GET;
const botReturn = ((await import('../../src/routes/api/public/eps/bot-return')).Route as unknown as H).server.handlers.GET;
const webReturn = ((await import('../../src/routes/api/public/eps/return')).Route as unknown as H).server.handlers.GET;
const req = (path: string) => ({ request: new Request(`https://shop.test${path}`) });
const until = async (cond: () => boolean) => { for (let i = 0; i < 50 && !cond(); i++) await new Promise((r) => setTimeout(r, 1)); };
let background: Promise<unknown>[] = [];
beforeEach(() => { calls = 0; background = []; setExecutionCtx(null); });
const withBackground = () => setExecutionCtx({ waitUntil: (p: Promise<unknown>) => background.push(p) });

test('IPN acknowledges at once and keeps the unfinished settlement alive', async () => {
  withBackground();
  const res = await ipn(req('/api/public/eps/ipn?mtid=fixture-1'));
  expect(res.status).toBe(200);
  expect(calls).toBe(1);
  expect(background).toHaveLength(1);
  let completed = false;
  void background[0]!.then(() => { completed = true; });
  await Promise.resolve();
  expect(completed).toBe(false);
  finish({ ok: true }); await Promise.all(background);
  expect(completed).toBe(true);
});

test('IPN without background support still waits for the settlement', async () => {
  let replied = false;
  const pending = ipn(req('/api/public/eps/ipn?mtid=fixture-2')).then((r) => { replied = true; return r; });
  await until(() => calls === 1);
  expect(replied).toBe(false);
  finish({ ok: true, orderNo: 7 });
  expect(await (await pending).json()).toEqual({ ok: true, order_no: 7, message: 'ok' });
});

test('bot return shows the confirmed result when settlement finishes quickly', async () => {
  withBackground();
  const pending = botReturn(req('/api/public/eps/bot-return?dep=fixture-dep'));
  await until(() => calls === 1);
  finish({ ok: true });
  expect(await (await pending).text()).toContain('Payment received');
  expect(background).toHaveLength(1);
});

test('website return keeps settlement in the background', async () => {
  withBackground();
  const pending = webReturn(req('/api/public/eps/return?mtid=fixture-web'));
  await until(() => calls === 1);
  expect(background).toHaveLength(1);
  finish({ ok: true, orderNo: 42 });
  const res = await pending;
  expect(res.status).toBe(302);
  expect(res.headers.get('Location')).toBe('/track?order=42');
});

test('cancelled return never starts a settlement', async () => {
  withBackground();
  await botReturn(req('/api/public/eps/bot-return?dep=fixture-dep&state=cancel'));
  expect(calls).toBe(0);
  expect(background).toHaveLength(0);
});
