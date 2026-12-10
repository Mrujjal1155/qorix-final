/** Minimum gap between delivery ticks started from the supplier sync call. */
export const NOTIFY_TICK_GAP_MS = 55_000;
/** A tick that has not finished after this long no longer blocks the next one. */
export const NOTIFY_TICK_STALE_MS = 5 * 60_000;

/** Whether the sync call should start a delivery tick now. */
export function notifyTickDue(lastStartedMs: number, running: boolean, nowMs: number) {
  const age = nowMs - lastStartedMs;
  if (running && age < NOTIFY_TICK_STALE_MS) return false;
  return age >= NOTIFY_TICK_GAP_MS;
}
