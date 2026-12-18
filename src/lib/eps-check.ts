export type EpsLastCheck = { checkedAt: string; reason: string };

/** Admin-only diagnostic text; never used to authorize credit or delivery. */
export function cleanEpsCheckReason(value: unknown): string {
  const text = String(value ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return (text || "EPS returned no verification reason.").slice(0, 500);
}

export function withEpsLastCheck(meta: unknown, reason: unknown, checkedAt = new Date().toISOString()) {
  const base = meta && typeof meta === "object" && !Array.isArray(meta)
    ? meta as Record<string, unknown>
    : {};
  return {
    ...base,
    eps_last_check: { checked_at: checkedAt, reason: cleanEpsCheckReason(reason) },
  };
}

export function readEpsLastCheck(meta: unknown): EpsLastCheck | null {
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) return null;
  const raw = (meta as Record<string, unknown>)["eps_last_check"];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const checkedAt = String((raw as Record<string, unknown>)["checked_at"] ?? "");
  const reason = String((raw as Record<string, unknown>)["reason"] ?? "").trim();
  if (!checkedAt || !Number.isFinite(Date.parse(checkedAt)) || !reason) return null;
  return { checkedAt, reason };
}
