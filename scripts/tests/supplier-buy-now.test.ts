import { expect, test } from 'bun:test';
import { buyAvailableNow } from '../../src/lib/suppliers/buy-now.server';
import { BuyRejected } from '../../src/lib/suppliers/buy-api.server';
import { instantBuyProblem } from '../../src/lib/supplier-buy-rules';

function fixture(opts: { claim?: boolean } = {}) {
  const orders: any[] = [], batches: any[] = [];
  const db: any = { from(table: string) {
    let patch: any = null; const filters: Record<string, any> = {};
    const q: any = {
      select: () => q, eq: (k: string, v: any) => { filters[k] = v; return q; },
      insert: (row: any) => { const o = { id: 'o' + orders.length, acquired: 0, ...row }; orders.push(o); return { select: () => ({ single: async () => ({ data: { id: o.id }, error: null }) }) }; },
      update: (p: any) => { patch = p; return q; },
      maybeSingle: async () => ({ data: table === 'suppliers' ? { id: 's', key: 'digitalcore', base_url: 'https://digitalcore.top', is_enabled: true } : { id: 'sp', supplier_id: 's', external_id: 'p', name: 'Product', raw: {} } }),
      then(resolve: any) {
        const hit = orders.filter(o => o.id === filters['id'] && o.status === filters['status']);
        if (patch) hit.forEach(o => Object.assign(o, patch));
        return Promise.resolve({ data: hit.map(o => ({ id: o.id })) }).then(resolve);
      },
    };
    return q;
  }, async rpc(name: string, p: any) {
    if (name === 'claim_supplier_buy_batch') {
      if (opts.claim === false) return { data: null };
      batches.push({ id: 'b' + batches.length, quantity: p.p_qty, status: 'submitted' }); orders[0].status = 'purchasing'; return { data: batches[batches.length - 1].id };
    }
    const b = batches.find(x => x.id === p.p_batch); b.status = p.p_status; orders[0].acquired += p.p_items.length;
    orders[0].status = p.p_status === 'completed' ? 'completed' : p.p_status === 'unknown' ? 'review' : 'paused';
    return { data: null };
  } };
  return { db, orders, batches };
}
const input = { adminId: 'a', productId: 'sp', quantity: 5 };
const api = (stock: number, buy: (count: number) => any) => { const calls: number[] = []; const request: any = async (_s: any, path: string, body: any) => { if (path.startsWith('product')) return { id: 'p', stock, min_qty: 1 }; calls.push(body.count); return buy(body.count); }; return { request, calls }; };

test('quantity rule: stock must cover the exact quantity and the supplier minimum', () => {
  expect(instantBuyProblem(10, 1, 5)).toBe('');
  expect(instantBuyProblem(4, 1, 5)).toBe('Only 4 in stock right now');
  expect(instantBuyProblem(0, 1, 5)).toBe('Sold out right now');
  expect(instantBuyProblem(10, 6, 5)).toBe('Minimum order is 6');
  expect(instantBuyProblem(5000, 1, 1001)).not.toBe('');
});
test('buys the exact quantity once and completes', async () => {
  const f = fixture(), a = api(10, n => ({ order_id: 'x', items: Array(n).fill('account') }));
  const r = await buyAvailableNow(f.db, input, a.request);
  expect(a.calls).toEqual([5]); expect(r.status).toBe('completed'); expect(r.acquired).toBe(5); expect(f.orders[0].status).toBe('completed');
});
test('sends nothing and saves nothing when live stock is short', async () => {
  const f = fixture(), a = api(3, () => ({}));
  await expect(buyAvailableNow(f.db, input, a.request)).rejects.toThrow('Only 3 in stock');
  expect(a.calls).toEqual([]); expect(f.orders).toEqual([]);
});
test('a refused purchase is cancelled so it never buys later on its own', async () => {
  const f = fixture(), a = api(10, () => { throw new BuyRejected('INSUFFICIENT_BALANCE'); });
  const r = await buyAvailableNow(f.db, input, a.request);
  expect(r.status).toBe('rejected'); expect(a.calls).toEqual([5]); expect(f.orders[0].status).toBe('cancelled');
});
test('an unclear result goes to review and is not repeated', async () => {
  const f = fixture(), a = api(10, () => { throw new Error('timeout'); });
  const r = await buyAvailableNow(f.db, input, a.request);
  expect(r.status).toBe('unknown'); expect(a.calls).toEqual([5]); expect(f.orders[0].status).toBe('review');
});
test('a blocked claim sends no purchase and leaves no waiting order', async () => {
  const f = fixture({ claim: false }), a = api(10, () => ({}));
  await expect(buyAvailableNow(f.db, input, a.request)).rejects.toThrow('nothing was bought');
  expect(a.calls).toEqual([]); expect(f.orders[0].status).toBe('cancelled');
});
