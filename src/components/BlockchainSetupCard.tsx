import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getBlockchainAdmin, resolveChainReview, saveBlockchainGateway, setChainFingerprint } from "@/lib/blockchain.functions";
import { type Chain } from "@/lib/blockchain-payment";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { RefreshCw, Save, Network } from "lucide-react";
import { toast } from "sonner";
import { DepositQrField } from "@/components/DepositQrField";
import { DEPOSIT_QR_KEYS } from "@/lib/bot/deposit-controls";

export function BlockchainSetupCard({ values, setValues, onSave }: { values: Record<string, string>; setValues: (values: Record<string, string>) => void; onSave: () => void }) {
  const fetchData = useServerFn(getBlockchainAdmin), save = useServerFn(saveBlockchainGateway);
  const setFingerprint = useServerFn(setChainFingerprint), resolveReview = useServerFn(resolveChainReview);
  const [switching, setSwitching] = useState(false);
  async function toggleFingerprint(enabled: boolean) {
    setSwitching(true);
    try { await setFingerprint({ data: { enabled } }); toast.success(enabled ? "Pay by unique amount is ON for new USDT payments." : "Switched OFF. New USDT payments use the TXID flow."); await refetch(); }
    catch (error) { toast.error(error instanceof Error ? error.message : "Could not save."); }
    finally { setSwitching(false); }
  }
  async function closeReview(network: string, txid: string) {
    const note = window.prompt("What did you do with this payment? (e.g. credited user 12345 manually, refunded, not ours)");
    if (!note) return;
    try { await resolveReview({ data: { network, txid, note } }); toast.success("Marked as handled."); await refetch(); }
    catch (error) { toast.error(error instanceof Error ? error.message : "Could not close."); }
  }
  const { data, refetch } = useQuery({ queryKey: ["blockchain-admin"], queryFn: () => fetchData() });
  const [drafts, setDrafts] = useState<Partial<Record<Chain, { address: string; enabled: boolean }>>>({});
  const [busy, setBusy] = useState<Chain | null>(null);
  async function submit(network: Chain, verifyOnly: boolean) {
    const saved = data?.gateways.find(g => g.network === network);
    const draft = drafts[network] ?? { address: saved?.address ?? "", enabled: saved?.enabled ?? false };
    setBusy(network);
    try {
      const result = await save({ data: { network, address: draft.address, enabled: verifyOnly ? false : draft.enabled } });
      result.ok ? toast.success(result.message) : toast.error(result.message);
      setDrafts(prev => ({ ...prev, [network]: { ...draft, enabled: result.ok && !verifyOnly && draft.enabled } }));
      await refetch();
    } catch (error) { toast.error(error instanceof Error ? error.message : "Could not save."); }
    finally { setBusy(null); }
  }
  return <section className="space-y-6">
    <h2 className="flex items-center gap-2 text-2xl font-bold"><Network className="text-primary" /> Blockchain USDT</h2>
    <div className="space-y-3 rounded-xl border border-border p-4">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h3 className="font-semibold">Pay by unique amount (no TXID)</h3>
          <p className="text-sm text-muted-foreground">Each customer gets an amount ending in a 2-digit code (10 → 10.0047). Incoming transfers to your address are scanned and matched automatically.</p>
        </div>
        <Switch aria-label="Pay by unique amount" checked={Boolean(data?.fingerprint)} disabled={switching || !data} onCheckedChange={toggleFingerprint} />
      </div>
      <p className="text-sm text-muted-foreground">{data?.fingerprint ? "ON — new TRC20/BEP20 payments use the unique amount. TXID stays available as a fallback." : "OFF — customers pay the plain amount and paste a TXID, exactly as before."} Payments already open keep the flow they started with.</p>
      <p className="text-xs text-muted-foreground">Exchange fee accepted below the amount: up to 1 USDT on wallet top-ups, up to 10% (max 1 USDT) on product orders. Anything else is held for review below and never credited automatically.</p>
    </div>
    <div className="space-y-2">
      <h3 className="font-semibold">USDT transfers held for review {data?.review.length ? `(${data.review.length})` : ""}</h3>
      {!data?.review.length ? <p className="text-sm text-muted-foreground">Nothing is waiting for review.</p> : <div className="divide-y divide-border">{data.review.map(r => <div key={`${r.network}:${r.txid}`} className="space-y-1 py-3 text-sm">
        <p className="font-medium">{r.network.toUpperCase()} · received {r.amount} USDT · {r.reason.replace(/_/g, " ")}{r.credited_by_txid ? " · already credited through TXID" : ""}</p>
        <p className="text-xs text-muted-foreground">{new Date(r.occurred_at).toISOString().replace("T", " ").slice(0, 19)} UTC · from {r.sender || "unknown"}</p>
        <p className="break-all font-mono text-xs">{r.txid}</p>
        {r.request ? <p className="text-xs text-muted-foreground">Closest request: {r.request.target === "order" ? "website order" : `Telegram user ${r.request.telegram_id}`} · asked {r.request.payable} USDT · {r.request.status}</p> : <p className="text-xs text-muted-foreground">No payment request fits this transfer.</p>}
        <Button size="sm" variant="outline" onClick={() => closeReview(r.network, r.txid)}>Mark as handled</Button>
      </div>)}</div>}
    </div>
    {(["trc20", "bep20"] as const).map(network => {
      const saved = data?.gateways.find(g => g.network === network);
      const draft = drafts[network] ?? { address: saved?.address ?? "", enabled: saved?.enabled ?? false };
      return <div key={network} className="space-y-4 border-b border-border pb-6">
        <div className="flex items-center justify-between gap-4"><h3 className="font-semibold">USDT · {network.toUpperCase()}</h3><Switch aria-label={`Enable ${network.toUpperCase()}`} checked={draft.enabled} disabled={!saved?.verified || draft.address !== saved.address} onCheckedChange={enabled => setDrafts(prev => ({ ...prev, [network]: { ...draft, enabled } }))} /></div>
        <Label htmlFor={`${network}-address`}>Self-custody receiving address</Label>
        <Input id={`${network}-address`} value={draft.address} onChange={event => setDrafts(prev => ({ ...prev, [network]: { address: event.target.value, enabled: false } }))} />
        <DepositQrField label={`USDT ${network.toUpperCase()}`} address={draft.address} value={values[DEPOSIT_QR_KEYS[`chain_${network}`]] ?? ""} onChange={value => setValues({ ...values, [DEPOSIT_QR_KEYS[`chain_${network}`]]: value })} />
        <Button variant="outline" onClick={onSave}><Save className="h-4 w-4" />Save QR images</Button>
        <p className="text-sm text-muted-foreground">{network === "trc20" ? "TronGrid secure connection · free plan: quota depends on your account." : "BNB Chain public RPC · free · 10,000 requests per 5 minutes. No Etherscan paid plan required."}</p>
        <p className={saved?.verified ? "text-success text-sm" : "text-muted-foreground text-sm"}>{saved?.message || "Not verified · disabled"}</p>
        {saved?.checked_at && <p className="text-xs text-muted-foreground">Last checked: {saved.checked_at}</p>}
        <div className="flex flex-wrap gap-3"><Button variant="outline" disabled={busy !== null || !draft.address} onClick={() => submit(network, true)}><RefreshCw className="h-4 w-4" />Test connection</Button><Button disabled={busy !== null || !draft.address} onClick={() => submit(network, false)}><Save className="h-4 w-4" />Save settings</Button></div>
      </div>;
    })}
    <div className="space-y-2 text-sm text-muted-foreground">
      <p>Only exact USDT transfers to the selected network/address qualify. Send network fees separately: TRX/energy for TRC20, BNB for BEP20. No additional blockchain minimum is imposed.</p>
      <p>While "Pay by unique amount" is OFF a customer TXID is required. Only finalized successful transfers are credited. A public TXID does not prove who sent it; disputed payments need support review.</p>
      <p>Connection testing never activates payments or proves wallet ownership. Never enter a seed phrase or private key.</p>
      <p>BEP20 address scanning uses a free public connection (PublicNode); every transfer it lists is re-verified on the main BNB Chain connection before it counts. If scanning is unavailable, payments wait or use the TXID fallback.</p>
    </div>
    <h3 className="font-semibold">Verified transfer checks</h3>
    {!data?.transfers.length ? <p className="text-sm text-muted-foreground">No verified transfers yet.</p> : <div className="divide-y divide-border">{data.transfers.map(t => <div key={`${t.network}:${t.txid}`} className="space-y-1 py-3 text-sm"><p>{t.network.toUpperCase()} · {t.amount} USDT · {t.matched ? "Matched" : "Unmatched"}</p><p className="break-all font-mono text-xs">{t.txid}</p><p className="break-all text-xs text-muted-foreground">{t.sender} → {t.receiver}</p></div>)}</div>}
  </section>;
}