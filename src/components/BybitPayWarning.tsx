import { AlertTriangle } from "lucide-react";
import { BYBIT_PAY_WARNING } from "@/lib/bybit-payment";

/** Prominent "UID internal transfer only" warning for every Bybit payment screen. */
export function BybitPayWarning({ className = "" }: { className?: string }) {
  return (
    <div role="alert" className={`flex items-start gap-2 rounded-xl border-2 border-destructive bg-destructive/10 p-3 text-sm text-foreground ${className}`}>
      <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-destructive" />
      <div className="min-w-0">
        <p className="font-bold text-destructive">{BYBIT_PAY_WARNING.title}</p>
        <p className="mt-1">{BYBIT_PAY_WARNING.why}</p>
        <p className="mt-1 font-semibold">{BYBIT_PAY_WARNING.how}</p>
      </div>
    </div>
  );
}
