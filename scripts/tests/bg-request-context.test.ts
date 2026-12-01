import { expect, test } from 'bun:test';
import { backgroundWaitUntil, keepAlive, runWithExecutionCtx, setExecutionCtx } from '../../src/lib/bg.server';

// Payment work started by one request must stay attached to that request, even
// when another request starts meanwhile; otherwise it can be dropped mid-purchase.
const ctxFor = (bucket: Promise<unknown>[]) => ({ waitUntil: (p: Promise<unknown>) => { bucket.push(p); } });
const tick = () => new Promise((r) => setTimeout(r, 1));

test('background work stays with the request that started it', async () => {
  const a: Promise<unknown>[] = [];
  const b: Promise<unknown>[] = [];
  const first = runWithExecutionCtx(ctxFor(a), async () => {
    await tick(); // the second request starts while this one is still running
    await tick();
    return backgroundWaitUntil(Promise.resolve('payment-a'));
  });
  const second = runWithExecutionCtx(ctxFor(b), async () => {
    await tick();
    return backgroundWaitUntil(Promise.resolve('payment-b'));
  });
  expect(await Promise.all([first, second])).toEqual([true, true]);
  expect(a).toHaveLength(1);
  expect(b).toHaveLength(1);
});

test('keepAlive still returns the full result and keeps the work alive', async () => {
  const kept: Promise<unknown>[] = [];
  const result = await runWithExecutionCtx(ctxFor(kept), () => keepAlive(Promise.resolve({ ok: true })));
  expect(result).toEqual({ ok: true });
  expect(kept).toHaveLength(1);
});

test('without a runtime context the caller awaits the work itself', async () => {
  setExecutionCtx(null);
  expect(await runWithExecutionCtx(null, async () => backgroundWaitUntil(Promise.resolve(1)))).toBe(false);
  expect(await keepAlive(Promise.resolve(7))).toBe(7);
});
