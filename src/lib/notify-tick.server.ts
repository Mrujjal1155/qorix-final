/**
 * The once-a-minute delivery tick: group/customer alerts, payment rechecks,
 * paid-order recovery and supplier orders that are paid and waiting.
 *
 * Runs from /api/public/suppliers/notify and, throttled, from the supplier
 * sync call that every host's scheduler makes, so a host without the database
 * scheduler still settles waiting orders. Every step claims its work before
 * acting, so an extra run never sends, buys or credits twice.
 */
import { notifyTickDue } from "@/lib/notify-tick";

let lastStartedMs = 0;
let running = false;

export async function runNotifyTick() {
  lastStartedMs = Date.now();
  running = true;
  try {
    const { drainAllNotifications } = await import("@/lib/suppliers/sync.server");
    const { recoverPaidOrders } = await import("@/lib/bot/recover-paid.server");
    const { recoverChargedResellerStock } = await import("@/lib/reseller/charged-stock.server");
    const { sweepEpsDeposits, sweepBybitDeposits, sweepBlockchainDeposits } = await import("@/lib/bot/engine.server");
    const { drainLiveUpdates } = await import("@/lib/live-update.server");
    const { drainReferralRewards } = await import("@/lib/referral-rewards.server");
    const { reconcileProductPremiumIcons } = await import("@/lib/product-premium-sync.server");
    const { drainWebsiteOrderDeliveries } = await import("@/lib/website-order-delivery.server");
    const { recoverWebsiteFulfillment } = await import("@/lib/website-fulfillment.server");
    // Payment rechecks (EPS, Bybit, blockchain) and paid-order recovery can
    // settle a payment and start its supplier purchase/delivery; keep all of it
    // alive even when the scheduler stops waiting for this response (28s).
    const { keepAlive } = await import("@/lib/bg.server");
    const [res, recovered, resellerRecovered] = await Promise.all([
      drainAllNotifications(),
      keepAlive(recoverPaidOrders().catch((e) => ({ error: String(e) }))),
      keepAlive(recoverChargedResellerStock().catch(() => ({ error: "Stock recovery will retry" }))),
      keepAlive(sweepEpsDeposits().catch(() => ({ error: "Payment verification will retry" }))),
      drainLiveUpdates().catch(() => ({ error: "Live updates will retry" })),
      keepAlive(sweepBybitDeposits().catch(() => ({ error: "Bybit verification will retry" }))),
      keepAlive(sweepBlockchainDeposits().catch(() => ({ error: "Blockchain verification will retry" }))),
      drainReferralRewards().catch(() => ({ sent: 0 })),
      reconcileProductPremiumIcons().catch(() => ({ prepared: 0 })),
      keepAlive(drainWebsiteOrderDeliveries().catch(() => ({ sent: 0 }))),
      keepAlive(recoverWebsiteFulfillment().catch(() => ({ checked: 0, delivered: 0 }))),
      keepAlive(import("@/lib/suppliers/pending.server").then((m) => m.settlePendingSupplierOrders()).catch(() => ({ checked: 0, delivered: 0 }))),
      keepAlive((async () => {
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { settleWaitingBuyBatches } = await import("@/lib/suppliers/buy-pending.server");
        return settleWaitingBuyBatches(supabaseAdmin);
      })().catch(() => ({ checked: 0, settled: 0 }))),
    ]);
    return { ...res, recovered, resellerRecovered };
  } finally {
    running = false;
  }
}

/** Starts the tick when none ran in the last minute; null when it is not due. */
export function startNotifyTickIfDue(): Promise<unknown> | null {
  if (!notifyTickDue(lastStartedMs, running, Date.now())) return null;
  return runNotifyTick().catch((e) => console.error("Notify tick failed:", e));
}
