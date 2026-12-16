/**
 * Grace wait for supplier items that are absent from a catalogue response.
 *
 * Business rule: an absent item is only ever marked sold out (stock 0) — it is
 * never switched off or unlinked — and only after it stayed absent for the
 * whole grace window, so one partial supplier reply cannot fake a sold-out /
 * restock pair. Pure: the caller stores the ledger and performs the writes.
 */
export const MISSING_GRACE_MS = 2 * 60_000;

/** `[external id, first time it was seen missing (ms)]` */
export type MissingEntry = [string, number];

export function parseMissingLedger(raw: unknown): MissingEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: MissingEntry[] = [];
  for (const row of raw) {
    if (!Array.isArray(row)) continue;
    const id = String(row[0] ?? "");
    const at = Number(row[1]);
    if (id && Number.isFinite(at)) out.push([id, at]);
  }
  return out;
}

/**
 * @param stockedMissingIds items absent from this response that still carry stock
 * Items that returned, or already sit at 0, simply drop out of the ledger.
 */
export function missingStockPlan(input: {
  ledger: MissingEntry[];
  stockedMissingIds: string[];
  nowMs: number;
  graceMs?: number;
}): { ledger: MissingEntry[]; zero: MissingEntry[] } {
  const grace = input.graceMs ?? MISSING_GRACE_MS;
  const since = new Map(input.ledger);
  const ledger: MissingEntry[] = [];
  const zero: MissingEntry[] = [];
  for (const id of Array.from(new Set(input.stockedMissingIds)).slice(0, 5000)) {
    const first = since.get(id);
    // A clock that went backwards restarts the wait instead of ending it early.
    const at = first != null && first <= input.nowMs ? first : input.nowMs;
    ledger.push([id, at]);
    if (input.nowMs - at >= grace) zero.push([id, at]);
  }
  return { ledger, zero };
}
