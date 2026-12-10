// Pure rules for the USDT "amount fingerprint": the payable amount ends in a two-digit
// code (10 -> 10.0047) so an incoming transfer can be tied to one pending payment
// without a TxHash. Matching itself is decided atomically in the database.
import { addressHex, type Chain, type ChainTransfer } from "@/lib/blockchain-payment";

export const FINGERPRINT_SETTING = "chain_fingerprint_enabled";
export const fingerprintEnabled = (value: string | null | undefined) => value === "1";

/** Exchange fee tolerated below the payable amount: 1 USDT on top-ups, at most 10% on orders. */
export function fingerprintFeeCap(kind: "wallet" | "order", payable: number): number {
  if (kind === "wallet") return 1;
  return Math.min(1, Math.floor(payable * 0.1 * 10000) / 10000);
}

/** Always four decimals, so the code is visible and copyable: 10.0047. */
export function payableText(value: number | string): string {
  return Number(value).toFixed(4);
}

/** Token base units to an exact decimal string (no float rounding). */
export function unitsToAmount(units: bigint, chain: Chain): string {
  const decimals = chain === "trc20" ? 6 : 18;
  const digits = units.toString().padStart(decimals + 1, "0");
  const fraction = digits.slice(-decimals).replace(/0+$/, "");
  return fraction ? `${digits.slice(0, -decimals)}.${fraction}` : digits.slice(0, -decimals);
}

export const FINGERPRINT_RULE = "No TXID needed. The amount that ARRIVES must be exactly this number.";
export function fingerprintInstruction(payable: string): string {
  return `Send exactly this amount — the Receive amount must be ${payable}. If you send from Binance, add the fee on top so the receive amount matches.`;
}

export type ScanHint = { txid: string; stale: boolean; units?: bigint; sender?: string; timestamp?: number };
export type Sighting = { network: Chain; txid: string; sender: string; receiver: string; amount: string; occurred_at: string; status: "new" | "review"; reason: string };
export type ScanStore = {
  known(network: Chain, txids: string[]): Promise<Set<string>>;
  record(row: Sighting): Promise<void>;
};

/**
 * Turn listed transaction ids into ledger rows, once each. Every id is re-read through the
 * strict finalized reader; a transaction with more than one USDT transfer to us, or one
 * that still cannot be verified long after it was listed, is recorded for review only.
 * Returns how many ids must be looked at again (not final yet).
 */
export async function ingestTransfers(
  network: Chain, address: string, hints: ScanHint[], store: ScanStore,
  verify: (txid: string) => Promise<ChainTransfer[]>, senderText: (hex: string) => string,
): Promise<{ recorded: number; waiting: number }> {
  const unique = [...new Map(hints.map((h) => [h.txid, h])).values()];
  if (!unique.length) return { recorded: 0, waiting: 0 };
  const known = await store.known(network, unique.map((h) => h.txid));
  const receiver = addressHex(network, address).toLowerCase();
  let recorded = 0, waiting = 0;
  for (const hint of unique) {
    if (known.has(hint.txid)) continue;
    const mine = (await verify(hint.txid)).filter((t) => t.confirmed && t.receiver.toLowerCase() === receiver && t.units > 0n);
    if (!mine.length) {
      if (!hint.stale) { waiting++; continue; }
      await store.record({ network, txid: hint.txid, sender: hint.sender ?? "", receiver: address, amount: unitsToAmount(hint.units ?? 0n, network), occurred_at: new Date(hint.timestamp ?? Date.now()).toISOString(), status: "review", reason: "unverified" });
      recorded++;
      continue;
    }
    const first = mine[0]!;
    const total = mine.reduce((sum, t) => sum + t.units, 0n);
    await store.record({
      network, txid: hint.txid, sender: senderText(first.sender), receiver: address,
      amount: unitsToAmount(total, network), occurred_at: new Date(first.timestamp).toISOString(),
      status: mine.length === 1 ? "new" : "review", reason: mine.length === 1 ? "" : "multiple_transfers",
    });
    recorded++;
  }
  return { recorded, waiting };
}

/** Block windows for one BSC scan: resume after the cursor, never past the finalized block. */
export function bscScanRanges(cursor: number | null, finalized: number, chunk = 2000, maxChunks = 6, firstLookback = 4000, maxGap = 120000): [number, number][] {
  let from = cursor === null || finalized - cursor > maxGap ? finalized - firstLookback : cursor + 1;
  if (from < 0) from = 0;
  const ranges: [number, number][] = [];
  while (from <= finalized && ranges.length < maxChunks) {
    const to = Math.min(finalized, from + chunk - 1);
    ranges.push([from, to]);
    from = to + 1;
  }
  return ranges;
}
