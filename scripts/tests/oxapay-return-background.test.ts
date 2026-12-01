import { beforeEach, expect, mock, test } from 'bun:test';
import { setExecutionCtx } from '../../src/lib/bg.server';
let finish: () => void = () => {};
let calls = 0;
mock.module('@tanstack/react-router', () => ({ createFileRoute: () => (options: unknown) => options }));
mock.module('@/integrations/supabase/client.server', () => ({ supabaseAdmin: {
  from: () => {
    const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: { meta: { oxapay_track_id: 'fixture-track' } } }) };
    return q;
  },
} }));
mock.module('@/lib/oxapay-settle.server', () => ({ settleOxapay: async () => {
  calls++; await new Promise<void>(resolve => { finish = resolve; }); return { ok: true };
} }));
const { Route } = await import('../../src/routes/api/public/oxapay/return');
const handler = (Route as unknown as { server: { handlers: { GET: (arg: { request: Request }) => Promise<Response> } } }).server.handlers.GET;
beforeEach(() => { calls = 0; setExecutionCtx(null); });
test('OxaPay return redirects while retaining unfinished settlement in background', async () => {
  const background: Promise<unknown>[] = [];
  setExecutionCtx({ waitUntil: (p: Promise<unknown>) => background.push(p) });
  const response = await handler({ request: new Request('https://shop.test/api/public/oxapay/return?order=5766') });
  expect(response.status).toBe(302); expect(response.headers.get('Location')).toBe('/track?order=5766');
  expect(calls).toBe(1); expect(background).toHaveLength(1);
  finish(); await Promise.all(background);
});
test('without background support OxaPay return waits until verified settlement ends', async () => {
  let replied = false;
  const work = handler({ request: new Request('https://shop.test/api/public/oxapay/return?order=5766') }).then(r => { replied = true; return r; });
  for (let i = 0; i < 20 && calls === 0; i++) await new Promise(r => setTimeout(r, 1));
  expect(calls).toBe(1); expect(replied).toBe(false);
  finish(); expect((await work).status).toBe(302);
});
