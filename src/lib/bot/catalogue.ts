/** Menu visibility only; purchase/pre-order validation remains in the engine. */
type StockProduct = { stock?: number; delivery_type?: string; manual_stock_limited?: boolean; preorder_enabled?: boolean };
type Category = { is_active?: boolean; channel?: string | null };

export function isOutOfStock(product: StockProduct): boolean {
  return !(product.delivery_type === "manual" && !product.manual_stock_limited) && Number(product.stock ?? 0) <= 0;
}

export function availableCatalogue<T extends StockProduct>(products: T[]): T[] {
  return products.filter((product) => !isOutOfStock(product));
}

/** Stable stock partition: available rows first, original admin order kept inside each group. */
export function availableFirst<T extends StockProduct>(products: T[]): T[] {
  return [...products.filter((product) => !isOutOfStock(product)), ...products.filter(isOutOfStock)];
}

/** Channel/active filter only (never capped at 16); stock-based hiding is `stockedCategoriesFirst`. */
export function telegramCategories<T extends Category>(categories: T[]): T[] {
  return categories.filter((category) => category.is_active === true && (category.channel ?? "both") !== "website");
}

/** Shown while browsing: in stock, or sold out but open for pre-order. */
export function isBrowsable(product: StockProduct): boolean {
  return !isOutOfStock(product) || product.preorder_enabled === true;
}

export function browsableCatalogue<T extends StockProduct>(products: T[]): T[] {
  return products.filter(isBrowsable);
}

/**
 * Products shown inside a category: sold-out rows are hidden (pre-order rows
 * stay so buyers can queue). Inputs already passed active-product and
 * ownership checks in the server reader.
 */
export function categoryCatalogue<T extends StockProduct & { id: string; category_id?: string | null }>(
  products: T[], categoryId: string, links: Record<string, Set<string>>,
): T[] {
  return products.filter((product) => (product.category_id === categoryId || links[categoryId]?.has(product.id)) && isBrowsable(product));
}

export function categoryHasStock<T extends StockProduct & { id: string; category_id?: string | null }>(
  products: T[], categoryId: string, links: Record<string, Set<string>>,
): boolean {
  return categoryCatalogue(products, categoryId, links).some((product) => !isOutOfStock(product));
}

/**
 * Categories with nothing to show are hidden; in-stock categories come first
 * and pre-order-only ones last, each group in its saved serial.
 */
export function stockedCategoriesFirst<
  C extends { id: string },
  P extends StockProduct & { id: string; category_id?: string | null },
>(categories: C[], products: P[], links: Record<string, Set<string>>): C[] {
  const shown = categories.filter((category) => categoryCatalogue(products, category.id, links).length > 0);
  return [
    ...shown.filter((category) => categoryHasStock(products, category.id, links)),
    ...shown.filter((category) => !categoryHasStock(products, category.id, links)),
  ];
}

export function stockRowStyle(product: StockProduct, base: "primary" | "success" | "danger" | "default") {
  return isOutOfStock(product) ? "danger" : base;
}
