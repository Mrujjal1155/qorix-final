/**
 * Cloudflare execution context bridge.
 *
 * Telegram delivers updates for one chat strictly one after another: it only
 * sends the next update once our webhook answered the previous one. So every
 * millisecond of bookkeeping we do *before* returning makes the next tap feel
 * slower. Handing that work to `ctx.waitUntil()` lets the worker answer
 * immediately and finish the bookkeeping afterwards.
 */
import { AsyncLocalStorage } from "node:async_hooks";

type Ctx = { waitUntil?: (p: Promise<unknown>) => void };

/**
 * Each request keeps its own execution context. A single shared variable let
 * concurrent requests overwrite each other, so background work (a payment's
 * supplier purchase/delivery) could be attached to a different, already
 * finished request and be dropped.
 */
let storage: AsyncLocalStorage<Ctx | null> | null = null;
try {
  storage = new AsyncLocalStorage<Ctx | null>();
} catch {
  storage = null;
}

let currentCtx: Ctx | null = null;

export function setExecutionCtx(ctx: unknown) {
  currentCtx = (ctx ?? null) as Ctx | null;
}

/** Runs one request with its own execution context for background work. */
export function runWithExecutionCtx<T>(ctx: unknown, fn: () => T): T {
  currentCtx = (ctx ?? null) as Ctx | null;
  if (!storage) return fn();
  return storage.run((ctx ?? null) as Ctx | null, fn);
}

function activeCtx(): Ctx | null {
  const scoped = storage?.getStore();
  return scoped === undefined ? currentCtx : scoped;
}

/**
 * Runs `work` after the response when the runtime supports it.
 * Returns true when the caller no longer needs to await it.
 */
export function backgroundWaitUntil(work: Promise<unknown>): boolean {
  try {
    const ctx = activeCtx();
    if (typeof ctx?.waitUntil === "function") {
      ctx.waitUntil(work.catch(() => {}));
      return true;
    }
  } catch {
    /* ctx already closed → caller awaits instead */
  }
  return false;
}

/**
 * Payment confirmation and delivery work that the caller still awaits in full
 * (same response as before), but which also keeps running if the buyer closes
 * the page, the connection drops or a scheduler stops waiting.
 */
export function keepAlive<T>(work: Promise<T>): Promise<T> {
  backgroundWaitUntil(work);
  return work;
}

export type SettledWithin<T> = { done: true; value: T } | { done: false };

/**
 * Keeps `work` alive after the response (so a closed page or a dropped
 * connection cannot stop a payment's purchase/delivery half-way), and waits up
 * to `waitMs` for its result so the caller can still show it when it is quick.
 * Runtimes without waitUntil await the work fully instead of dropping it.
 */
export async function settleWithin<T>(work: Promise<T>, waitMs: number): Promise<SettledWithin<T>> {
  const tracked = work.then((value) => ({ done: true as const, value }));
  if (!backgroundWaitUntil(work)) return tracked;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<{ done: false }>((resolve) => {
    timer = setTimeout(() => resolve({ done: false }), waitMs);
  });
  try {
    return await Promise.race([tracked, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
