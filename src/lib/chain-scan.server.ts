// Address scanner for fingerprinted USDT payments. It only LISTS candidate transactions;
// every one is re-read through the strict finalized reader before it is recorded, and the
// database alone decides who (if anyone) a transfer belongs to.
import { CHAIN_TOKEN, TRANSFER_TOPIC, addressHex, chainTxid, type Chain } from "@/lib/blockchain-payment";
import { FINGERPRINT_SETTING, bscScanRanges, fingerprintEnabled, fingerprintFeeCap, ingestTransfers, payableText, type ScanHint, type ScanStore } from "@/lib/chain-fingerprint";

const TRON_USDT = "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t";
/** Free log-capable endpoint first; the existing public RPC is the fallback. */
const BSC_LOG_RPC = "https://bsc-rpc.publicnode.com";
// Loaded on use, so importing this module never pulls the chain readers in early.
const chain = () => import("@/lib/blockchain.server");
const STALE_MS = 10 * 60_000, STALE_BLOCKS = 1200;

async function admin() { return (await import("@/integrations/supabase/client.server")).supabaseAdmin as any; }

/** Read the switch itself on every use, so turning it off takes effect at once. */
export async function fingerprintSwitchOn(): Promise<boolean> {
  try {
    const { data, error } = await (await admin()).from("bot_settings").select("value").eq("key", FINGERPRINT_SETTING).maybeSingle();
    return !error && fingerprintEnabled(data?.value);
  } catch { return false; }
}

export type Fingerprint = { id: string; payable: string; code: number; expires_at: string };
/** Reserve a unique payable amount, or null when none can be given (the caller keeps the TxHash flow). */
export async function reserveFingerprint(input: { network: Chain; address: string; telegramId: number; depositId?: string; orderId?: string; base: number; kind: "wallet" | "order"; expiresAt: string }): Promise<Fingerprint | null> {
  try {
    const { data, error } = await (await admin()).rpc("reserve_chain_fingerprint", {
      _network: input.network, _address: input.address, _telegram_id: input.telegramId,
      _deposit_id: input.depositId ?? null, _order_id: input.orderId ?? null, _base: input.base,
      _fee_cap: fingerprintFeeCap(input.kind, input.base), _expires_at: input.expiresAt,
    });
    if (error || !data?.id) return null;
    return { id: String(data.id), payable: payableText(data.payable_amount), code: Number(data.code), expires_at: String(data.expires_at) };
  } catch { return null; }
}

type ReviewNote = { network: string; txid: string; reason: string; amount?: string };
type OnReview = (row: ReviewNote) => Promise<void>;
const makeStore = (onReview?: OnReview): ScanStore => ({
  async known(network, txids) {
    const { data, error } = await (await admin()).from("chain_incoming_transfers").select("txid").eq("network", network).in("txid", txids);
    if (error) throw new Error("Transfer ledger unavailable.");
    return new Set((data ?? []).map((r: any) => String(r.txid)));
  },
  async record(row) {
    const { error } = await (await admin()).from("chain_incoming_transfers").upsert(row, { onConflict: "network,txid", ignoreDuplicates: true });
    if (error) throw new Error("Could not record incoming transfer.");
    if (row.status === "review") await onReview?.({ network: row.network, txid: row.txid, reason: row.reason, amount: row.amount }).catch(() => {});
  },
});
type Readers = Awaited<ReturnType<typeof chain>>;
const senderText = (network: Chain, readers: Readers) => (hex: string) => network === "trc20" ? readers.tronBase58(hex) : `0x${hex}`;

async function cursor(network: Chain): Promise<number | null> {
  const { data, error } = await (await admin()).from("chain_scan_state").select("scan_cursor").eq("network", network).maybeSingle();
  if (error) throw new Error("Scan state unavailable.");
  return data ? Number(data.scan_cursor) : null;
}
async function saveCursor(network: Chain, value: number) {
  await (await admin()).from("chain_scan_state").upsert({ network, scan_cursor: value, updated_at: new Date().toISOString() }, { onConflict: "network" });
}

async function scanTron(address: string, store: ScanStore) {
  const readers = await chain();
  const now = Date.now();
  const saved = await cursor("trc20");
  const since = Math.max(now - 26 * 3600_000, (saved ?? now - 45 * 60_000) - 10 * 60_000);
  const page = await readers.tronRead(`/v1/accounts/${address}/transactions/trc20?only_to=true&only_confirmed=true&limit=200&order_by=block_timestamp,asc&min_timestamp=${since}&contract_address=${TRON_USDT}`);
  const rows: any[] = Array.isArray(page.data) ? page.data : [];
  const hints: ScanHint[] = [];
  let newest = since;
  for (const r of rows) {
    const ts = Number(r.block_timestamp);
    if (Number.isFinite(ts)) newest = Math.max(newest, ts);
    if (r.to !== address || r.token_info?.address !== TRON_USDT || !/^\d+$/.test(String(r.value))) continue;
    try { hints.push({ txid: chainTxid("trc20", String(r.transaction_id)), stale: now - ts > STALE_MS, units: BigInt(r.value), sender: String(r.from ?? ""), timestamp: ts }); } catch { /* not a transaction id */ }
  }
  const { waiting } = await ingestTransfers("trc20", address, hints, store, (txid) => readers.readChainTransfers("trc20", txid), senderText("trc20", readers));
  // A full page means more may follow: continue from the newest one seen. Otherwise we are caught up.
  if (!waiting) await saveCursor("trc20", rows.length >= 200 ? newest + 10 * 60_000 : now);
}

async function bscLogs(from: number, to: number, receiverTopic: string, fallback: string): Promise<any[]> {
  let last: unknown;
  for (const url of [BSC_LOG_RPC, fallback]) {
    try {
      const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, redirect: "manual", signal: AbortSignal.timeout(10_000),
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_getLogs", params: [{ fromBlock: `0x${from.toString(16)}`, toBlock: `0x${to.toString(16)}`, address: CHAIN_TOKEN.bep20, topics: [TRANSFER_TOPIC, null, receiverTopic] }] }) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const body = await response.json() as { result?: unknown; error?: unknown };
      if (!Array.isArray(body.result)) throw new Error("log read refused");
      return body.result;
    } catch (error) { last = error; }
  }
  throw new Error(`BNB Chain transfer list unavailable (${last instanceof Error ? last.message : "error"}).`);
}

async function scanBsc(address: string, store: ScanStore) {
  const readers = await chain();
  const block = await readers.bscRpc("eth_getBlockByNumber", ["finalized", false]);
  if (!block?.number) throw new Error("Finalized block unavailable.");
  const finalized = Number(BigInt(block.number));
  const receiverTopic = `0x${"0".repeat(24)}${addressHex("bep20", address).toLowerCase()}`;
  for (const [from, to] of bscScanRanges(await cursor("bep20"), finalized)) {
    const hints: ScanHint[] = [];
    for (const log of await bscLogs(from, to, receiverTopic, readers.BSC_RPC)) {
      try {
        const blockNumber = Number(BigInt(log.blockNumber));
        hints.push({ txid: chainTxid("bep20", String(log.transactionHash)), stale: finalized - blockNumber > STALE_BLOCKS, units: BigInt(log.data), sender: `0x${String(log.topics?.[1] ?? "").slice(-40)}` });
      } catch { /* malformed log */ }
    }
    const { waiting } = await ingestTransfers("bep20", address, hints, store, (txid) => readers.readChainTransfers("bep20", txid), senderText("bep20", readers));
    if (waiting) return; // look at this window again next time
    await saveCursor("bep20", to);
  }
}

/** Decide every recorded-but-undecided transfer, then pay out what was bound. */
async function decide(network: Chain, onMatched: (fingerprintId: string) => Promise<void>, onReview?: OnReview) {
  const db = await admin();
  const { data: fresh } = await db.from("chain_incoming_transfers").select("txid,amount").eq("network", network).eq("status", "new").order("occurred_at").limit(50);
  for (const row of fresh ?? []) {
    const { data: verdict, error } = await db.rpc("match_chain_transfer", { _network: network, _txid: row.txid });
    if (error) throw new Error("Transfer matching unavailable.");
    if (verdict?.changed && verdict.status === "review") await onReview?.({ network, txid: row.txid, reason: String(verdict.reason ?? "review"), amount: String(row.amount) }).catch(() => {});
  }
  const { data: bound } = await db.from("chain_fingerprints").select("id").eq("network", network).eq("status", "matched").order("matched_at").limit(20);
  for (const fp of bound ?? []) await onMatched(String(fp.id)).catch((error) => console.error("[chain-scan] settlement will retry", error));
}

/** One scan pass. A failing network is skipped: its deposits simply wait for the next pass. */
export async function scanChainDeposits(onMatched: (fingerprintId: string) => Promise<void>, only?: Chain, onReview?: OnReview) {
  const db = await admin();
  const store = makeStore(onReview);
  await db.rpc("expire_chain_fingerprints").then(() => {}, () => {});
  for (const gateway of await (await chain()).blockchainGateways()) {
    const network = gateway.network as Chain;
    if ((only && network !== only) || !gateway.enabled || !gateway.verified || !gateway.address) continue;
    try { await (network === "trc20" ? scanTron(gateway.address, store) : scanBsc(gateway.address, store)); }
    catch (error) { console.error(`[chain-scan] ${network} scan failed; deposits wait`, error); }
    try { await decide(network, onMatched, onReview); }
    catch (error) { console.error(`[chain-scan] ${network} matching will retry`, error); }
  }
}

/** Whether a scan is worth running: the switch is on, or earlier reservations are still open. */
export async function chainScanNeeded(): Promise<boolean> {
  if (await fingerprintSwitchOn()) return true;
  try {
    const { count } = await (await admin()).from("chain_fingerprints").select("id", { count: "exact", head: true }).in("status", ["pending", "matched"]);
    return (count ?? 0) > 0;
  } catch { return false; }
}

/** TxHash fallback: read that one transaction, record it and let the same rule decide. */
export async function checkChainTxid(network: Chain, address: string, rawTxid: string, onMatched: (fingerprintId: string) => Promise<void>, onReview?: OnReview) {
  const txid = chainTxid(network, rawTxid);
  const readers = await chain();
  await ingestTransfers(network, address, [{ txid, stale: false }], makeStore(onReview), (id) => readers.readChainTransfers(network, id), senderText(network, readers));
  await decide(network, onMatched, onReview);
  const { data } = await (await admin()).from("chain_incoming_transfers").select("status,reason,fingerprint_id").eq("network", network).eq("txid", txid).maybeSingle();
  return data as { status: string; reason: string; fingerprint_id: string | null } | null;
}
