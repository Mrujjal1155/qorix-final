import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Copy, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { checkOrderChainPayment } from "@/lib/shop.functions";
import { fingerprintInstruction } from "@/lib/chain-fingerprint";
import { PaymentCountdown } from "@/components/PaymentCountdown";

export type ChainPayment = { payable: string; address: string; network: string; expires_at: string };

/** What a buyer must send for a USDT order paid by its unique amount, with a manual "Check payment". */
export function ChainPaymentPanel({ pay, orderNo, email, token, onChecked, bot = false }: {
  pay: ChainPayment; orderNo: string; email: string; token: string; onChecked: () => void; bot?: boolean;
}) {
  const check = useServerFn(checkOrderChainPayment);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const copy = (value: string) => { void navigator.clipboard.writeText(value); toast.success("Copied"); };
  const accent = bot ? "text-tg-link" : "text-primary";
  const muted = bot ? "text-tg-muted" : "text-muted-foreground";
  async function run() {
    setBusy(true); setNote("");
    try {
      const result = await check({ data: { order_no: orderNo, email, token } });
      if (!result.paid) setNote(result.message);
      onChecked();
    } catch (error) { setNote(error instanceof Error ? error.message : "Could not check right now."); }
    finally { setBusy(false); }
  }
  return (
    <div className={bot ? "space-y-2" : "space-y-3 rounded-2xl border border-primary/40 bg-primary/5 p-5"}>
      <p className={`text-xs uppercase tracking-widest ${muted}`}>Send exactly · USDT {pay.network}</p>
      <button type="button" onClick={() => copy(pay.payable)} className={`inline-flex items-center gap-2 font-mono text-3xl font-extrabold tracking-tight ${accent}`}>
        {pay.payable} <span className="text-base font-semibold">USDT</span> <Copy className="h-4 w-4" />
      </button>
      <p className="text-sm">Expires in <b><PaymentCountdown until={pay.expires_at} /></b></p>
      <div>
        <p className={`text-xs ${muted}`}>To this address (tap to copy)</p>
        <button type="button" onClick={() => copy(pay.address)} className={`block break-all text-left font-mono text-sm font-semibold ${accent}`}>{pay.address}</button>
      </div>
      <p className="text-sm font-semibold">{fingerprintInstruction(pay.payable)}</p>
      <p className={`text-xs ${muted}`}>No TXID needed. Use only the {pay.network} network and the USDT token. We check automatically; tap the button after sending to check right away.</p>
      <button type="button" onClick={run} disabled={busy}
        className={bot
          ? "flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-tg-btn-green px-2 text-sm font-semibold text-tg-btn-fg shadow-sm disabled:opacity-50"
          : "flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50"}>
        <RotateCcw className="h-4 w-4" /> {busy ? "Checking…" : "Check payment"}
      </button>
      {note && <p className={`text-sm ${bot ? "text-tg-btn-red" : "text-destructive"}`}>{note}</p>}
    </div>
  );
}
