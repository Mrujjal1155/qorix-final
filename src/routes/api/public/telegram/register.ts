import { createFileRoute } from "@tanstack/react-router";

// Idempotent, safe repair endpoint: it can only ever point Telegram at THIS
// site's own webhook URL and returns no user data.
async function run(request: Request) {
  const { ensureWebhook } = await import("@/lib/bot/ensure-webhook.server");
  // Always renew the registration here, using the configured production URL.
  // The request origin behind a reverse proxy is http://, which Telegram
  // rejects for webhooks, so it must never be used to build the webhook URL.
  const result = await ensureWebhook(undefined, true);
  return Response.json(result, { status: result.ok ? 200 : 503 });
}

export const Route = createFileRoute("/api/public/telegram/register")({
  server: {
    handlers: {
      GET: ({ request }) => run(request),
      POST: ({ request }) => run(request),
    },
  },
});
