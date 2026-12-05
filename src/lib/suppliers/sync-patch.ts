/**
 * Patch written to an EXISTING supplier-linked product during a sync.
 *
 * Business rule: a sync may update only stock, price, flash state and the
 * buyer details the supplier itself requires —
 * the admin's texts (name, description, important note, quick guide,
 * image, detail rows) are never overwritten, so edits made in the bot
 * admin survive every supplier run.
 */
export function existingProductSyncPatch(input: {
  price: number;
  stock: number;
  supplierEnabled: boolean;
  /** Buyer details the supplier requires with every order of this product. */
  supplierInputFields?: unknown[];
}): Record<string, unknown> {
  const patch: Record<string, unknown> = {
    price: input.price,
    supplier_stock: input.stock,
  };
  // On/off is the admin's decision — a sync must never switch a product
  // back on. Disabling the whole supplier still takes its products off sale.
  if (!input.supplierEnabled) patch["is_active"] = false;
  // Required by the supplier, so it follows the feed; a product without
  // supplier fields keeps whatever the admin configured.
  if (input.supplierInputFields?.length) patch["customer_input_fields"] = input.supplierInputFields;
  return patch;
}
