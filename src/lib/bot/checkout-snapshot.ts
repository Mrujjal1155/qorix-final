type Checkout = {
  items: unknown[];
  coupon?: unknown;
  summary?: string;
  inputs?: Record<string, string[]>;
  customer_inputs?: Record<string, Record<string, string>>;
};

/**
 * The checkout saved on a gateway payment. Everything the buyer typed (manual
 * info and supplier-required details) travels with it, so the paid order is
 * bought with the same details a wallet order would send.
 */
export function gatewayCheckoutSnapshot<T extends Checkout>(meta: T, total: number) {
  return {
    items: meta.items as T["items"],
    coupon: (meta.coupon ?? null) as T["coupon"] | null,
    summary: meta.summary ?? "",
    total,
    ...(meta.inputs ? { inputs: meta.inputs } : {}),
    ...(meta.customer_inputs ? { customer_inputs: meta.customer_inputs } : {}),
  };
}
