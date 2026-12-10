import { expect, test } from "bun:test";
import { bscScanRanges, fingerprintEnabled, fingerprintFeeCap, fingerprintInstruction, ingestTransfers, payableText, unitsToAmount, type Sighting } from "@/lib/chain-fingerprint";
import type { ChainTransfer } from "@/lib/blockchain-payment";

const BEP = "0x1111111111111111111111111111111111111111";
const transfer = (txid: string, units: bigint, receiver = BEP.slice(2)): ChainTransfer => ({ txid, sender: "ab".repeat(20), receiver, units, timestamp: 1_700_000_000_000, confirmed: true, token: "" });
function memory() {
  const rows = new Map<string, Sighting>();
  return { rows, store: { known: async (_n: string, ids: string[]) => new Set(ids.filter((i) => rows.has(i))), record: async (r: Sighting) => { rows.set(r.txid, r); } } };
}

test("the switch is off unless the admin turned it on", () => {
  expect([fingerprintEnabled(undefined), fingerprintEnabled(""), fingerprintEnabled("0"), fingerprintEnabled("1")]).toEqual([false, false, false, true]);
});

test("fee cap: 1 USDT on top-ups, min(1, 10%) on product orders", () => {
  expect(fingerprintFeeCap("wallet", 3.0047)).toBe(1);
  expect(fingerprintFeeCap("order", 2.0047)).toBe(0.2004);
  expect(fingerprintFeeCap("order", 9.5)).toBe(0.95);
  expect(fingerprintFeeCap("order", 50.0047)).toBe(1);
});

test("amounts keep their code exactly on both networks", () => {
  expect(payableText(10.0047)).toBe("10.0047");
  expect(payableText("10.01")).toBe("10.0100");
  expect(unitsToAmount(9_994_700n, "trc20")).toBe("9.9947");
  expect(unitsToAmount(10_004_700_000_000_000_000n, "bep20")).toBe("10.0047");
  expect(unitsToAmount(10_000_000n, "trc20")).toBe("10");
  expect(unitsToAmount(1n, "bep20")).toBe("0.000000000000000001");
  expect(fingerprintInstruction("10.0047")).toContain("Receive amount must be 10.0047");
});

test("scanner records each transaction once and re-running changes nothing", async () => {
  const { rows, store } = memory();
  let reads = 0;
  const verify = async (txid: string) => { reads++; return [transfer(txid, 10_004_700_000_000_000_000n)]; };
  const hints = [{ txid: "a", stale: false }, { txid: "a", stale: false }, { txid: "b", stale: false }];
  expect(await ingestTransfers("bep20", BEP, hints, store, verify, (h) => `0x${h}`)).toEqual({ recorded: 2, waiting: 0 });
  expect(await ingestTransfers("bep20", BEP, hints, store, verify, (h) => `0x${h}`)).toEqual({ recorded: 0, waiting: 0 });
  expect(reads).toBe(2);
  expect(rows.get("a")).toMatchObject({ amount: "10.0047", status: "new", receiver: BEP });
});

test("several transfers in one transaction, or transfers to someone else, are never auto-matched", async () => {
  const { rows, store } = memory();
  const verify = async (txid: string) => txid === "multi" ? [transfer(txid, 5_000_000_000_000_000_000n), transfer(txid, 5_004_700_000_000_000_000n)] : [transfer(txid, 1n, "22".repeat(20))];
  const result = await ingestTransfers("bep20", BEP, [{ txid: "multi", stale: false }, { txid: "other", stale: false }], store, verify, (h) => h);
  expect(result).toEqual({ recorded: 1, waiting: 1 });
  expect(rows.get("multi")).toMatchObject({ status: "review", reason: "multiple_transfers" });
  expect(rows.has("other")).toBe(false);
});

test("a transfer that is not final yet waits; one that never verifies goes to review", async () => {
  const { rows, store } = memory();
  const none = async () => [] as ChainTransfer[];
  expect(await ingestTransfers("trc20", "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t", [{ txid: "x", stale: false }], store, none, (h) => h)).toEqual({ recorded: 0, waiting: 1 });
  await ingestTransfers("trc20", "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t", [{ txid: "x", stale: true, units: 9_994_700n, timestamp: 1 }], store, none, (h) => h);
  expect(rows.get("x")).toMatchObject({ status: "review", reason: "unverified", amount: "9.9947" });
});

test("a failed read stops the scan instead of skipping the transfer", async () => {
  const { store } = memory();
  await expect(ingestTransfers("bep20", BEP, [{ txid: "a", stale: false }], store, async () => { throw new Error("rpc down"); }, (h) => h)).rejects.toThrow("rpc down");
});

test("BSC windows resume after the cursor and never pass the finalized block", () => {
  expect(bscScanRanges(null, 10_000)).toEqual([[6000, 7999], [8000, 9999], [10000, 10000]]);
  expect(bscScanRanges(9_990, 10_000)).toEqual([[9991, 10000]]);
  expect(bscScanRanges(10_000, 10_000)).toEqual([]);
  expect(bscScanRanges(0, 500_000)[0]).toEqual([496000, 497999]);
  expect(bscScanRanges(100, 50_000).length).toBe(6);
});
