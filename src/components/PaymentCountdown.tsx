import { useEffect, useState } from "react";

/** Minutes and seconds left until a payment request closes; shows "expired" afterwards. */
export function PaymentCountdown({ until }: { until: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const left = Math.max(0, Math.floor((Date.parse(until) - now) / 1000));
  if (!Number.isFinite(left) || left <= 0) return <span>expired</span>;
  return <span className="tabular-nums">{Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}</span>;
}
