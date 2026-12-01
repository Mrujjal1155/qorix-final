import { createFileRoute } from "@tanstack/react-router";
import { timingSafeEqual } from "node:crypto";

/**
 * Cron-friendly endpoint that auto-approves Binance Pay / USDT deposits.
 * Point pg_cron (or any scheduler) at it every minute.
 * Always requires scheduler authentication (dedicated or shared cron secret);
 * missing configuration fails closed.
 */
async function run(request: Request) {
  // Accept either the dedicated Binance secret (when configured) or the shared
  // scheduler secret used by every other cron job. Both fail closed.
  const secret = process.env["BINANCE_CRON_SECRET"];
  let authorized = false;
  if (secret) {
    const provided = request.headers.get("x-cron-secret") ?? "";
    const a = Buffer.from(provided);
    const b = Buffer.from(secret);
    authorized = a.length === b.length && timingSafeEqual(a, b);
  }
  if (!authorized) {
    const { isCronAuthorized } = await import("@/lib/cron-auth.server");
    authorized = await isCronAuthorized(request).catch(() => false);
  }
  if (!authorized) return new Response("Unauthorized", { status: 401 });

  const { sweepBinanceDeposits } = await import("@/lib/bot/engine.server");
  const { keepAlive } = await import("@/lib/bg.server");
  // A confirmed payment starts its purchase/delivery; keep it running even if
  // the scheduler stops waiting for this response.
  const result = await keepAlive(sweepBinanceDeposits(true));
  return Response.json({ ok: true, ...result });
}

export const Route = createFileRoute("/api/public/binance/auto-verify")({
  server: {
    handlers: {
      GET: ({ request }) => run(request),
      POST: ({ request }) => run(request),
    },
  },
});
