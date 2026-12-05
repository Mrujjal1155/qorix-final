import { createFileRoute } from "@tanstack/react-router";

/**
 * Telegram delivery only — never polls a supplier API.
 * Kept separate from /suppliers/sync so a slow supplier catalogue can never
 * starve the alert queue. Safe to call as often as the scheduler likes: work
 * per run is bounded and every card is claimed before it is sent.
 */
async function run({ request }: { request: Request }) {
  const { isCronAuthorized } = await import("@/lib/cron-auth.server");
  if (!(await isCronAuthorized(request))) return new Response("Unauthorized", { status: 401 });
  const { drainAllNotifications } = await import("@/lib/suppliers/sync.server");
  const { recoverPaidOrders } = await import("@/lib/bot/recover-paid.server");
  const { recoverChargedResellerStock } = await import("@/lib/reseller/charged-stock.server");
  const { sweepEpsDeposits } = await import("@/lib/bot/engine.server");
  const { sweepBybitDeposits } = await import("@/lib/bot/engine.server");
  const { sweepBlockchainDeposits } = await import("@/lib/bot/engine.server");
  const { drainLiveUpdates } = await import("@/lib/live-update.server");
  const { drainReferralRewards } = await import("@/lib/referral-rewards.server");
  const { reconcileProductPremiumIcons } = await import("@/lib/product-premium-sync.server");
  const { drainWebsiteOrderDeliveries } = await import("@/lib/website-order-delivery.server");
  const { recoverWebsiteFulfillment } = await import("@/lib/website-fulfillment.server");
  // Payment rechecks (EPS, Bybit, blockchain) and paid-order recovery can
  // settle a payment and start its supplier purchase/delivery; keep all of it
  // alive even when the scheduler stops waiting for this response (28s).
  const { keepAlive } = await import("@/lib/bg.server");
  try {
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
    return Response.json({ ok: true, ...res, recovered, resellerRecovered });
  } catch (e) {
    return Response.json({ ok: false, error: e instanceof Error ? e.message : "failed" }, { status: 500 });
  }
}

export const Route = createFileRoute("/api/public/suppliers/notify")({
  server: { handlers: { GET: run, POST: run } },
});
