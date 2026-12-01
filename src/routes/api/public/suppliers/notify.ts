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
  // EPS rechecks can settle a payment and start its supplier purchase; keep
  // that alive even if the scheduler stops waiting for this response.
  const { backgroundWaitUntil } = await import("@/lib/bg.server");
  const epsSweep = sweepEpsDeposits().catch(() => ({ error: "Payment verification will retry" }));
  backgroundWaitUntil(epsSweep);
  try {
    const [res, recovered, resellerRecovered] = await Promise.all([
      drainAllNotifications(),
      recoverPaidOrders().catch((e) => ({ error: String(e) })),
      recoverChargedResellerStock().catch(() => ({ error: "Stock recovery will retry" })),
      epsSweep,
      drainLiveUpdates().catch(() => ({ error: "Live updates will retry" })),
      sweepBybitDeposits().catch(() => ({ error: "Bybit verification will retry" })),
      sweepBlockchainDeposits().catch(() => ({ error: "Blockchain verification will retry" })),
      drainReferralRewards().catch(() => ({ sent: 0 })),
      reconcileProductPremiumIcons().catch(() => ({ prepared: 0 })),
      drainWebsiteOrderDeliveries().catch(() => ({ sent: 0 })),
      recoverWebsiteFulfillment().catch(() => ({ checked: 0, delivered: 0 })),
    ]);
    return Response.json({ ok: true, ...res, recovered, resellerRecovered });
  } catch (e) {
    return Response.json({ ok: false, error: e instanceof Error ? e.message : "failed" }, { status: 500 });
  }
}

export const Route = createFileRoute("/api/public/suppliers/notify")({
  server: { handlers: { GET: run, POST: run } },
});
