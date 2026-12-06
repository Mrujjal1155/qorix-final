/** One stock rule for the product UI, product cards and JSON-LD offers. */
export type StockInput = {
  delivery_type?: string | null;
  instant?: boolean | null;
  manual_stock_limited?: boolean | null;
  stock?: number | string | null;
};

/** Counted stock applies to auto-delivery, supplier (instant) and limited manual products. */
export function isStockCounted(p: StockInput): boolean {
  return p.delivery_type === "auto" || p.instant === true || p.manual_stock_limited === true;
}

export function productInStock(p: StockInput): boolean {
  return isStockCounted(p) ? Number(p.stock ?? 0) > 0 : true;
}

/**
 * Supplier products the supplier never runs out of (delivered on request)
 * are stored with one of these stock markers by the catalogue readers.
 */
const UNLIMITED_STOCK_MARKERS = new Set([9999, 999999]);

export function isUnlimitedStock(stock: number | string | null | undefined): boolean {
  return UNLIMITED_STOCK_MARKERS.has(Number(stock));
}

/** Stock as customers read it: "Unlimited" for never-ending supplier stock, else the count. */
export function stockCountText(stock: number | string | null | undefined): string {
  return isUnlimitedStock(stock) ? "Unlimited" : String(Math.max(0, Number(stock ?? 0) || 0));
}
