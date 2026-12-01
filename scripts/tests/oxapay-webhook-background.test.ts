import { beforeEach, expect, mock, test } from 'bun:test';
import { createHmac } from 'node:crypto';
import { setExecutionCtx } from '../../src/lib/bg.server';
let calls = 0;
let finish: () => void = () => {};
let fail: (error: Error) => void = () => {};
mock.module('@/lib/oxapay-settle.server', () => ({
  oxapaySettings: async () => ({ oxapay_api_key: 'fixture-merchant-key' }),
  settleOxapay: async () => { calls++; await new Promise<void>((resolve, reject) => { finish = resolve; fail = reject; }); return { ok: true }; },
}));
mock.module('@tanstack/react-router', () => ({ createFileRoute: () => (options: unknown) => options }));
const { Route } = await import('../../src/routes/api/public/oxapay/webhook');
const handler = (Route as unknown as { server: { handlers: { POST: (arg: { request: Request }) => Promise<Response> } } }).server.handlers.POST;
function request(status = 'paid', valid = true) {
  const body = JSON.stringify({ track_id: 'fixture-track', status });
  return new Request('https://shop.test/api/public/oxapay/webhook', { method: 'POST', body,
    headers: { HMAC: valid ? createHmac('sha512', 'fixture-merchant-key').update(body).digest('hex') : 'invalid' } });
}
beforeEach(() => { calls = 0; setExecutionCtx(null); });
test('signed paid webhook registers unfinished settlement before acknowledgement and completes after response', async () => {
  const background: Promise<unknown>[] = [];
  setExecutionCtx({ waitUntil: (p: Promise<unknown>) => background.push(p) });
  const response = await handler({ request: request() });
  expect(response.status).toBe(200);
  expect(calls).toBe(1);
  expect(background).toHaveLength(1);
  let completed = false;
  const pending = background[0];
  if (!pending) throw new Error('Missing background settlement');
  void pending.then(() => { completed = true; });
  await Promise.resolve();
  expect(completed).toBe(false);
  finish(); await pending; await Promise.resolve();
  expect(completed).toBe(true);
});
test('without background support acknowledgement waits for settlement', async () => {
  let replied = false;
  const pending = handler({ request: request('manual_accept') }).then(r => { replied = true; return r; });
  for (let i = 0; i < 20 && calls === 0; i++) await new Promise(r => setTimeout(r, 1));
  expect(calls).toBe(1); expect(replied).toBe(false);
  finish(); expect((await pending).status).toBe(200);
});
test('fallback settlement failure returns retryable response', async () => {
  const pending = handler({ request: request() });
  for (let i = 0; i < 20 && calls === 0; i++) await new Promise(r => setTimeout(r, 1));
  fail(new Error('fixture failure'));
  expect((await pending).status).toBe(503);
});
test('invalid signatures cannot schedule settlement', async () => {
  expect((await handler({ request: request('paid', false) })).status).toBe(401);
  expect(calls).toBe(0);
});
test('unpaid callbacks do not settle or fulfill', async () => {
  expect((await handler({ request: request('paying') })).status).toBe(200);
  expect(calls).toBe(0);
});
