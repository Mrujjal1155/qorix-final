import { CircleCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { redeemCodeWasSent } from "@/lib/admin-redeem-status";

export function RedeemCodeSentBadge({ order }: { order: { status?: unknown; meta?: unknown } }) {
  if (!redeemCodeWasSent(order)) return null;
  return (
    <Badge variant="outline" className="mt-1 max-w-full gap-1 whitespace-normal border-success/40 text-success">
      <CircleCheck className="size-3 shrink-0" aria-hidden="true" />
      Redeem code sent
    </Badge>
  );
}