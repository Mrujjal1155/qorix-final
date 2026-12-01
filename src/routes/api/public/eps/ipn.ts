import { createFileRoute } from "@tanstack/react-router";

/**
 * EPS IPN (server-to-server notification).
 *
 * EPS posts here when a payment finishes. The payload is only a hint:
 * `settleEpsPayment()` re-verifies the transaction directly with EPS before an
 * order is marked paid, so a forged POST can never confirm a payment.
 */
async function readIds(request: Request) {
  const url = new URL(request.url);
  const bag: Record<string, string> = {};
  let encrypted = "";

  const put = (k: string, v: unknown) => {
    if (typeof v === "string" && v.trim()) bag[k.toLowerCase()] = v.trim();
    else if (typeof v === "number") bag[k.toLowerCase()] = String(v);
  };

  url.searchParams.forEach((v, k) => put(k, v));

  if (request.method === "POST") {
    const type = request.headers.get("content-type") ?? "";
    try {
      if (type.includes("application/json")) {
        const body = (await request.json()) as Record<string, unknown>;
        for (const [k, v] of Object.entries(body ?? {})) put(k, v);
      } else {
        const form = await request.formData();
        form.forEach((v, k) => put(k, typeof v === "string" ? v : ""));
      }
    } catch {
      /* empty or unreadable body — query string may still carry the ids */
    }
  }

  encrypted = bag["data"] || "";

  // Encrypted IPN (EPS IPN Receiver v0.2): { "Data": "base64IV:base64Cipher" }
  if (encrypted.includes(":")) {
    const [{ epsSettings }, { decryptIpn, epsSecretKey }] = await Promise.all([
      import("@/lib/eps-settle.server"),
      import("@/lib/eps.server"),
    ]);
    const payload = decryptIpn(encrypted, epsSecretKey(await epsSettings()));
    if (payload) {
      for (const [k, v] of Object.entries(payload)) put(k, v);
    }
  }

  const get = (...keys: string[]) => {
    for (const k of keys) {
      const v = bag[k.toLowerCase()];
      if (v) return v;
    }
    return "";
  };

  return {
    mtid: get("mtid", "merchantTransactionId", "merchantTransactonId", "MerchantTransactionId"),
    etid: get("etid", "EpsTransactionId", "EPSTransactionId", "epsTransactionId", "TransactionId", "transactionId"),
  };
}

async function run(request: Request) {
  const { mtid, etid } = await readIds(request);
  if (!mtid && !etid) {
    return Response.json({ ok: false, message: "Missing transaction id" }, { status: 400 });
  }

  const { dispatchEpsPayment } = await import("@/lib/eps-dispatch.server");
  const { backgroundWaitUntil } = await import("@/lib/bg.server");
  const work = dispatchEpsPayment(mtid, etid || null).then((r) => {
    if (!r.ok) console.error(`[eps] IPN ${mtid || etid}: ${r.reason ?? "not settled"}`);
    return r;
  });
  // Register before replying: the supplier purchase and delivery that follow a
  // verified payment must finish even if EPS closes the connection early.
  if (backgroundWaitUntil(work)) {
    return Response.json({ ok: true, message: "accepted" }, { headers: { "Cache-Control": "no-store" } });
  }

  // Local runtimes without waitUntil: wait for the result as before.
  const result: { ok: boolean; reason?: string; orderNo?: number } = await work.catch(() => ({
    ok: false,
    reason: "Payment verification will retry.",
  }));
  // Always 200 so EPS does not hammer us; the body says what happened.
  return Response.json(
    { ok: result.ok, order_no: result.orderNo ?? null, message: result.reason ?? "ok" },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export const Route = createFileRoute("/api/public/eps/ipn")({
  server: {
    handlers: {
      GET: ({ request }) => run(request),
      POST: ({ request }) => run(request),
    },
  },
});
