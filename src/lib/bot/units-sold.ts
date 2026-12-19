/**
 * Units of one product actually sold: the summed quantity of its completed
 * orders. Cancelled, failed and waiting orders never count, and one order of
 * 50 counts as 50 — not as one row.
 */
const PAGE = 1000;
const MAX_PAGES = 20;

export function sumSoldUnits(rows: Array<{ quantity?: unknown }> | null | undefined): number {
  let total = 0;
  for (const r of rows ?? []) {
    const q = Math.floor(Number(r?.quantity));
    if (Number.isFinite(q) && q > 0) total += q;
  }
  return total;
}

export async function productUnitsSold(db: any, productId: string): Promise<number> {
  try {
    const { data, error } = await db.rpc("product_units_sold", { _product_id: productId });
    const n = Number(data);
    if (!error && data != null && Number.isFinite(n)) return Math.max(0, Math.floor(n));
  } catch {
    // fall through to the bounded read below
  }
  // Database without the aggregate yet: add completed quantities page by page.
  let total = 0;
  for (let page = 0; page < MAX_PAGES; page++) {
    const { data, error } = await db
      .from("orders")
      .select("quantity")
      .eq("product_id", productId)
      .eq("status", "completed")
      .order("created_at", { ascending: true })
      .range(page * PAGE, page * PAGE + PAGE - 1);
    if (error || !Array.isArray(data)) break;
    total += sumSoldUnits(data);
    if (data.length < PAGE) break;
  }
  return total;
}
