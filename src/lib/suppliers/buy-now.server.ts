import { buyOutcome, buyWatchProductEligible, instantBuyProblem, supportsBuyWatch } from '../supplier-buy-rules';
import { buyApi, buyWatchApi, BuyRejected } from './buy-api.server';
import { supplierInputFields } from './customer-inputs';
import { validateCustomerInputs } from '@/lib/reseller/customer-inputs';

class WaitSaveFailed extends Error {}

/** Details the supplier requires with this product, checked before anything is bought. */
export function requiredBuyInputs(raw: unknown, inputs: unknown): Record<string, string> | null {
  const fields = supplierInputFields(raw);
  if (!fields.length) return null;
  const checked = validateCustomerInputs(fields, inputs ?? {});
  if (!checked.ok) throw new Error(`${checked.error}; nothing was bought`);
  return checked.values;
}

export type BuyNowResult = { orderId: string; status: 'completed' | 'rejected' | 'unknown' | 'waiting'; acquired: number; message: string };

/**
 * One immediate, admin-authorised purchase of a product that is in stock right now.
 * Reuses the buy-order batch claim so the supplier is asked at most once per click.
 */
export async function buyAvailableNow(db: any, input: { adminId: string; productId: string; quantity: number; customerInputs?: Record<string, string> }, request: typeof buyApi = buyWatchApi()): Promise<BuyNowResult> {
  const { data: p } = await db.from('supplier_products').select('id,supplier_id,external_id,name,raw').eq('id', input.productId).maybeSingle();
  if (!p || !buyWatchProductEligible(p.raw)) throw new Error('Product unavailable for automatic buying');
  const customerInputs = requiredBuyInputs(p.raw, input.customerInputs);
  const { data: s } = await db.from('suppliers').select('*').eq('id', p.supplier_id).eq('is_enabled', true).maybeSingle();
  if (!s || !supportsBuyWatch(s.key, s.base_url)) throw new Error('Enable a supported supplier before buying');

  let live: any;
  try { live = await request(s, `product?id=${encodeURIComponent(p.external_id)}`); }
  catch { throw new Error('Live stock check unavailable; nothing was bought'); }
  const stock = Number(live?.stock);
  if (String(live?.id) !== p.external_id) throw new Error('Live stock check unavailable; nothing was bought');
  const problem = instantBuyProblem(stock, Number(live?.min_qty ?? 1), input.quantity);
  if (problem) throw new Error(`${problem}; nothing was bought`);

  const { data: order, error } = await db.from('supplier_buy_orders').insert({
    admin_id: input.adminId, supplier_id: p.supplier_id, supplier_product_id: p.id, external_id: p.external_id, product_name: p.name,
    target: input.quantity, status: 'watching', last_stock: stock, last_checked_at: new Date().toISOString(), stock_checks: 1,
    ...(customerInputs ? { customer_inputs: customerInputs } : {}),
  }).select('id').single();
  if (error || !order) throw new Error(error?.code === '23505' ? 'An unfinished buy order already exists for this product' : 'Could not start the purchase; nothing was bought');

  const { data: batch, error: claimError } = await db.rpc('claim_supplier_buy_batch', { p_order: order.id, p_qty: input.quantity });
  if (claimError || !batch) {
    // Never leave an unclaimed instant order for the stock watch to pick up later.
    const { data: cancelled } = await db.from('supplier_buy_orders').update({ status: 'cancelled', message: 'Purchase could not start' }).eq('id', order.id).eq('status', 'watching').select('id');
    throw new Error(cancelled?.length ? 'Resolve the previous purchase of this product first; nothing was bought' : 'Purchase is already being processed; check the list below');
  }

  let status: BuyNowResult['status'] = 'unknown', items: string[] = [], supplierOrder: string | null = null, message = 'Purchase outcome uncertain; do not retry';
  try {
    const result = await request(s, 'buy', { id: p.external_id, count: input.quantity, reference: `qorix-buy-${batch}`, ...(customerInputs ? { customer_inputs: customerInputs } : {}) });
    supplierOrder = typeof result.order_id === 'string' ? result.order_id : null;
    if (Array.isArray(result.items) && result.items.every((x: unknown) => typeof x === 'string')) items = result.items;
    if (result.pending === true && supplierOrder && !items.length) {
      // Paid and queued at the supplier: wait for delivery, never buy again.
      const { error: waitError } = await db.rpc('wait_supplier_buy_batch', { p_batch: batch, p_supplier_order: supplierOrder });
      if (waitError) throw new WaitSaveFailed();
      return { orderId: order.id, status: 'waiting', acquired: 0, message: 'Paid — waiting for supplier delivery' };
    }
    status = buyOutcome(items, input.quantity);
    message = status === 'completed' ? '' : 'Delivery count needs reconciliation';
  } catch (e) {
    if (e instanceof WaitSaveFailed) throw new Error('Purchase needs reconciliation; do not buy again');
    if (e instanceof BuyRejected) { status = 'rejected'; message = e.message; }
  }
  // Uncertain saves block new purchases; confirmed waiting batches allow separate orders, never replay this one.
  const { error: saveError } = await db.rpc('finish_supplier_buy_batch', { p_batch: batch, p_status: status, p_items: items, p_supplier_order: supplierOrder, p_message: message });
  if (saveError) throw new Error('Purchase needs reconciliation; do not buy again');
  // A refused instant purchase is finished: it must not wait and buy later on its own.
  if (status === 'rejected') await db.from('supplier_buy_orders').update({ status: 'cancelled' }).eq('id', order.id).eq('status', 'paused');
  return { orderId: order.id, status, acquired: items.length, message };
}
