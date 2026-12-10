import { createFileRoute } from "@tanstack/react-router";

/**
 * VPS replacement for Cloudflare's `scheduled()` trigger.
 *
 * Cloudflare called `scheduled()` in src/server.ts once a minute. On a plain
 * server nothing does that, so this route runs exactly the same jobs and a
 * cron container POSTs here every minute with the `x-cron-secret` header
 * (the value of bot_settings.cron_secret in the database).
 *
 * Copied into src/routes/api/public/cron/run.ts by the Dockerfile, so the
 * repo itself stays untouched.
 */
async function run({ request }: { request: Request }) {
  const { isCronAuthorized } = await import("@/lib/cron-auth.server");
  if (!(await isCronAuthorized(request))) return new Response("Unauthorized", { status: 401 });

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const results: Record<string, string> = {};

  const step = async (name: string, fn: () => Promise<unknown>) => {
    try {
      await fn();
      results[name] = "ok";
    } catch (e) {
      results[name] = e instanceof Error ? e.message : String(e);
      console.error(`[cron] ${name} failed:`, e);
    }
  };

  // Stock check for supplier buy orders (every 5s inside the window).
  await step("buy-watch", async () => {
    const { runBuyWatchWindow } = await import("@/lib/suppliers/buy-watch.server");
    return runBuyWatchWindow(supabaseAdmin);
  });

  // Independent work: a slow supplier catalogue must not delay the alerts.
  await Promise.allSettled([
    step("drain-notifications", async () => {
      const { drainAllNotifications } = await import("@/lib/suppliers/sync.server");
      return drainAllNotifications();
    }),
    step("drain-stock-audience", async () => {
      const { drainStockAudience } = await import("@/lib/bot/stock-audience.server");
      return drainStockAudience(supabaseAdmin);
    }),
    step("auto-sync-suppliers", async () => {
      const { maybeAutoSyncSuppliers } = await import("@/lib/suppliers/sync.server");
      return maybeAutoSyncSuppliers();
    }),
    step("sweep-eps-deposits", async () => {
      const { sweepEpsDeposits } = await import("@/lib/bot/engine.server");
      return sweepEpsDeposits();
    }),
    step("recover-charged-reseller-stock", async () => {
      const { recoverChargedResellerStock } = await import("@/lib/reseller/charged-stock.server");
      return recoverChargedResellerStock();
    }),
  ]);

  // After the stock refresh: deliver queued pre-orders in serial.
  await step("fulfill-preorders", async () => {
    const { fulfillPreorders } = await import("@/lib/bot/preorder.server");
    return fulfillPreorders();
  });
  await step("recover-uncharged-reseller-orders", async () => {
    const { recoverUnchargedResellerOrders } = await import("@/lib/reseller/recover.server");
    return recoverUnchargedResellerOrders();
  });

  return Response.json({ ok: true, results });
}

export const Route = createFileRoute("/api/public/cron/run")({
  server: { handlers: { GET: run, POST: run } },
});
