import { createFileRoute } from "@tanstack/react-router";

/** Buyer lands here after the OxaPay page. We re-verify, then show the order. */
export const Route = createFileRoute("/api/public/oxapay/return")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const order = (url.searchParams.get("order") ?? "").replace(/\D/g, "").slice(0, 12);
        let walletTopup = false;
        if (order) {
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const { data: row } = await (supabaseAdmin as any)
            .from("orders")
            .select("meta")
            .eq("order_no", Number(order))
            .eq("payment_method", "oxapay")
            .maybeSingle();
          walletTopup = Boolean((row?.meta as any)?.wallet_topup);
          const track = String(row?.meta?.oxapay_track_id ?? "");
          if (track) {
            const { settleOxapay } = await import("@/lib/oxapay-settle.server");
            const { backgroundWaitUntil } = await import("@/lib/bg.server");
            const work = settleOxapay(track).catch((e) => console.error("[oxapay] return settle failed:", e));
            if (!backgroundWaitUntil(work)) await work;
          }
        }
        return new Response(null, {
          status: 302,
          headers: { Location: walletTopup ? "/account" : order ? `/track?order=${order}` : "/track", "Cache-Control": "no-store" },
        });
      },
    },
  },
});
