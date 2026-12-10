import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { chainSchema, chainAddress } from "@/lib/blockchain-payment";

export const getBlockchainAdmin = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const { data: admin } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
  if (!admin) throw new Error("Forbidden");
  const { blockchainGateways } = await import("@/lib/blockchain.server");
  const { data: transfers } = await context.supabase.from("blockchain_transfers").select("network,txid,sender,receiver,amount,confirmed,matched,occurred_at").order("occurred_at", { ascending: false }).limit(30);
  // Amount-fingerprint mode: the switch and the transfers held for a human decision.
  const { fingerprintSwitchOn } = await import("@/lib/chain-scan.server");
  const db = context.supabase as any;
  const { data: held } = await db.from("chain_incoming_transfers").select("network,txid,sender,amount,occurred_at,reason,fingerprint_id").eq("status", "review").order("occurred_at", { ascending: false }).limit(50);
  const ids = [...new Set(((held ?? []) as any[]).map((r) => r.fingerprint_id).filter(Boolean))];
  const { data: linked } = ids.length ? await db.from("chain_fingerprints").select("id,telegram_id,target,payable_amount,status,deposit_id,order_id,expires_at").in("id", ids) : { data: [] };
  const byId = new Map(((linked ?? []) as any[]).map((f) => [String(f.id), f]));
  // A held transfer that the TxHash flow later credited needs no action.
  const txids = ((held ?? []) as any[]).map((r) => String(r.txid));
  const { data: used } = txids.length ? await context.supabase.from("blockchain_transfers").select("network,txid").eq("matched", true).in("txid", txids) : { data: [] };
  const credited = new Set((used ?? []).map((u) => `${u.network}:${u.txid}`));
  const review = ((held ?? []) as any[]).map((r) => {
    const f = r.fingerprint_id ? byId.get(String(r.fingerprint_id)) : null;
    return {
      network: String(r.network), txid: String(r.txid), sender: String(r.sender ?? ""), amount: String(r.amount), occurred_at: String(r.occurred_at), reason: String(r.reason),
      credited_by_txid: credited.has(`${r.network}:${r.txid}`),
      request: f ? { telegram_id: Number(f.telegram_id), target: String(f.target), payable: String(f.payable_amount), status: String(f.status), expires_at: String(f.expires_at) } : null,
    };
  });
  return { gateways: await blockchainGateways(), transfers: transfers ?? [], fingerprint: await fingerprintSwitchOn(), review };
});

/** The admin switch for "pay by unique amount". Off means the TxHash flow, exactly as before. */
export const setChainFingerprint = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((data: { enabled: boolean }) => ({ enabled: data.enabled === true }))
  .handler(async ({ data, context }) => {
    const { data: admin } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
    if (!admin) throw new Error("Forbidden");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { FINGERPRINT_SETTING } = await import("@/lib/chain-fingerprint");
    const { error } = await supabaseAdmin.from("bot_settings").upsert({ key: FINGERPRINT_SETTING, value: data.enabled ? "1" : "0" }, { onConflict: "key" });
    if (error) throw new Error("Could not save the switch.");
    return { enabled: data.enabled };
  });

/** Close a held transfer after the admin handled it by hand. This never credits anyone. */
export const resolveChainReview = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((data: { network: string; txid: string; note: string }) => ({ network: chainSchema.parse(data.network), txid: String(data.txid ?? "").trim().toLowerCase().slice(0, 80), note: String(data.note ?? "").trim().slice(0, 300) }))
  .handler(async ({ data, context }) => {
    const { data: admin } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
    if (!admin) throw new Error("Forbidden");
    if (data.note.length < 3) throw new Error("Write what was done with this payment.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await (supabaseAdmin as any).from("chain_incoming_transfers").update({ status: "resolved", resolved_at: new Date().toISOString(), resolved_by: context.userId, resolution: data.note }).eq("network", data.network).eq("txid", data.txid).eq("status", "review");
    if (error) throw new Error("Could not close this item.");
    return { ok: true };
  });
export const saveBlockchainGateway = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((data: { network: string; address: string; enabled: boolean }) => { const network = chainSchema.parse(data.network); return { network, address: chainAddress(network, data.address), enabled: data.enabled === true }; })
  .handler(async ({ data, context }) => {
    const { data: admin } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
    if (!admin) throw new Error("Forbidden");
    const { checkChainConnection } = await import("@/lib/blockchain.server");
    let ok = false, message = "";
    try { await checkChainConnection(data.network); ok = true; message = "Connection OK · mainnet and finalized reads verified."; }
    catch (error) { message = error instanceof Error ? error.message : "Connection unavailable."; }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.from("blockchain_gateways").update({ address: data.address, enabled: ok && data.enabled, verified: ok, checked_at: new Date().toISOString(), message }).eq("network", data.network);
    if (error) throw new Error("Could not save blockchain settings.");
    return { ok, message };
  });