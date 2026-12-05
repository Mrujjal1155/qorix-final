// Buy-order purchases that are paid and waiting for the supplier to deliver.
// Read back with GET only; a purchase is never repeated.
const RECHECK_MS = 60_000;

export async function settleWaitingBuyBatches(db: any, limit = 5): Promise<{ checked: number; settled: number }> {
  const { data: batches } = await db.from('supplier_buy_batches').select('id,buy_order_id,supplier_order_id,message')
    .eq('status', 'waiting').lt('updated_at', new Date(Date.now() - RECHECK_MS).toISOString()).order('updated_at').limit(limit);
  let checked = 0, settled = 0;
  const { supplierOrderStatus } = await import('./api.server');
  for (const batch of batches ?? []) {
    if (!batch.supplier_order_id) continue;
    const { data: order } = await db.from('supplier_buy_orders').select('supplier_id').eq('id', batch.buy_order_id).maybeSingle();
    const { data: supplier } = await db.from('suppliers').select('*').eq('id', order?.supplier_id ?? '').maybeSingle();
    if (!supplier) continue;
    checked++;
    try {
      const result = await supplierOrderStatus(supplier, String(batch.supplier_order_id));
      if (result.state === 'completed' && result.items.length) {
        const { data: done } = await db.rpc('settle_supplier_buy_batch', { p_batch: batch.id, p_status: 'completed', p_items: result.items, p_message: '' });
        if (done) settled++;
        continue;
      }
      if (result.state === 'refunded') {
        const { data: done } = await db.rpc('settle_supplier_buy_batch', {
          p_batch: batch.id, p_status: 'rejected', p_items: [],
          p_message: `Supplier could not deliver and refunded this purchase${result.error ? `: ${result.error}` : ''}`,
        });
        if (done) settled++;
        continue;
      }
    } catch (error) {
      console.error('[buy-pending] status check failed', batch.id, error);
    }
    // Still waiting: touch the row so the next check is a minute away.
    await db.from('supplier_buy_batches').update({ message: batch.message ?? '' }).eq('id', batch.id).eq('status', 'waiting');
  }
  return { checked, settled };
}
