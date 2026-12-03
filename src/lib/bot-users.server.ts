import { BOT_USERS_PAGE_SIZE, type BotUserRequest } from "./bot-users";

export async function readBotUserPage(sb: any, input: BotUserRequest) {
  let query = sb.from("bot_users").select("telegram_id,username,first_name,balance,total_spent,membership,referral_count,is_banned,contact_status,contact_status_at", { count: "exact" });
  if (input.balance === "with") query = query.gt("balance", 0);
  if (input.balance === "without") query = query.lte("balance", 0);
  if (input.contact !== "all") query = query.eq("contact_status", input.contact);
  const search = input.search.trim().replace(/^@/, "").replace(/[%,]/g, "");
  if (search) query = /^\d+$/.test(search) ? query.eq("telegram_id", Number(search)) : query.ilike("username", `%${search}%`);
  query = query.order(input.balance === "with" ? "balance" : "created_at", { ascending: false }).order("telegram_id", { ascending: false });
  const start = input.page * BOT_USERS_PAGE_SIZE;
  const { data, count, error } = await query.range(start, start + BOT_USERS_PAGE_SIZE - 1);
  if (error) throw new Error("Could not load bot users");
  // Linked API (reseller) account for each user on this page, so an admin can trace API orders to a person.
  const ids = (data ?? []).map((u: any) => u.telegram_id);
  const api: Record<string, { id: string; name: string; account_no: number | null; is_active: boolean }> = {};
  if (ids.length) {
    const { data: linked } = await sb.from("resellers").select("id,name,account_no,is_active,telegram_id").in("telegram_id", ids);
    for (const r of linked ?? []) api[String(r.telegram_id)] = { id: r.id, name: r.name, account_no: r.account_no ?? null, is_active: !!r.is_active };
  }
  const rows = (data ?? []).map((u: any) => ({ ...u, reseller: api[String(u.telegram_id)] ?? null }));
  return { rows, count: count ?? 0, page: input.page, pageSize: BOT_USERS_PAGE_SIZE };
}