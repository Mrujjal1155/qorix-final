import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

type ExecutionContext = {
  waitUntil: (promise: Promise<unknown>) => void;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    try {
      // Let bookkeeping run after the response instead of delaying it.
      let runScoped: <T>(fn: () => T) => T = (fn) => fn();
      try {
        const { runWithExecutionCtx } = await import("./lib/bg.server");
        runScoped = (fn) => runWithExecutionCtx(ctx, fn);
      } catch {
        /* non-worker runtime → background work is awaited inline */
      }
      // Keep the Telegram webhook registered without any manual step.
      try {
        const { ensureWebhookOnce } = await import("./lib/bot/ensure-webhook.server");
        ensureWebhookOnce();
      } catch (error) {
        console.error("Webhook ensure skipped:", error);
      }
      const handler = await getServerEntry();
      const response = await runScoped(() => handler.fetch(request, env, ctx));
      const out = await normalizeCatastrophicSsrResponse(response);
      try {
        out.headers.set("X-Frame-Options", "SAMEORIGIN");
        out.headers.set("Content-Security-Policy", "frame-ancestors 'self' https://*.lovable.app https://*.lovable.dev https://lovable.dev");
        out.headers.set("X-Content-Type-Options", "nosniff");
        out.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
      } catch { /* immutable headers */ }
      return out;
    } catch (error) {
      console.error(error);
      return new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
  },
  scheduled(_controller: unknown, _env: unknown, ctx: ExecutionContext) {
    // Supplier buy orders: stock check every 5 seconds; buy immediately when stock is enough.
    ctx.waitUntil(
      Promise.all([import("./lib/suppliers/buy-watch.server"), import("./integrations/supabase/client.server")])
        .then(([{ runBuyWatchWindow }, { supabaseAdmin }]) => runBuyWatchWindow(supabaseAdmin))
        .catch((error) => console.error("Supplier buy watch failed:", error)),
    );
    ctx.waitUntil(
      import("./lib/suppliers/sync.server")
        .then(async ({ drainAllNotifications, maybeAutoSyncSuppliers }) => {
          // Independent work: slow supplier catalogues cannot delay alerts.
          await Promise.allSettled([
            drainAllNotifications(),
            import("./lib/bot/stock-audience.server").then(async ({ drainStockAudience }) => {
              const { supabaseAdmin } = await import("./integrations/supabase/client.server");
              return drainStockAudience(supabaseAdmin);
            }),
            maybeAutoSyncSuppliers(),
            import("./lib/bot/engine.server").then(({ sweepEpsDeposits }) => sweepEpsDeposits()),
            import("./lib/reseller/charged-stock.server").then(({ recoverChargedResellerStock }) => recoverChargedResellerStock()),
          ]);
          // After supplier stock refresh: deliver queued pre-orders in serial.
          const { fulfillPreorders } = await import("./lib/bot/preorder.server");
          await fulfillPreorders().catch((e) => console.error("Pre-order drain failed:", e));
          const { recoverUnchargedResellerOrders } = await import("./lib/reseller/recover.server");
          await recoverUnchargedResellerOrders().catch((e) => console.error("Reseller order recovery failed:", e));
        })
        .catch((error) => console.error("Scheduled supplier sync failed:", error)),
    );
  },
};
