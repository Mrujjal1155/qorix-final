import { beforeEach, afterEach, expect, mock, test } from 'bun:test';
const supplier = { id: 'fixture-supplier', key: 'routeis', name: 'Private fixture', base_url: 'https://api.cmpdr.dev', api_key: 'fixture-key', is_enabled: true };
let order: any;
let failSave = false;
let cancelDuringSave = false;
let requests: string[] = [];
let sends: unknown[][] = [];
const originalFetch = globalThis.fetch;
mock.module('@/lib/suppliers/live-stock.server', () => ({ refreshLiveStock: async () => { throw new Error('Recovery must not depend on current stock'); } }));
mock.module('@/lib/telegram.server', () => ({ sendMessage: async (...args: unknown[]) => { sends.push(args); } }));
mock.module('@/lib/bot/deliver-items.server', () => ({ deliverItemsToChat: async (...args: unknown[]) => { sends.push(args); return true; } }));
mock.module('@/lib/bot/engine.server', () => ({ notifyAdmins: async () => {} }));
mock.module('@/integrations/supabase/client.server', () => ({ supabaseAdmin: {
  from(table: string) {
    let patch: any;
    const filters: { column: string; op: string; value: unknown }[] = [];
    const q: any = {
      select: () => q, order: () => q, limit: () => q,
      eq: (column: string, value: unknown) => { filters.push({ column, op: 'eq', value }); return q; },
      neq: (column: string, value: unknown) => { filters.push({ column, op: 'neq', value }); return q; },
      not: (column: string, op: string, value: unknown) => { filters.push({ column, op: `not-${op}`, value }); return q; },
      is: () => q, lt: () => q,
      update: (value: any) => { patch = value; return q; },
      maybeSingle: async () => ({ data: table === 'orders' ? structuredClone(order) : table === 'products' ? { id: 'product', supplier_id: supplier.id, supplier_external_id: 'now-changed' } : supplier }),
      then: (resolve: (value: unknown) => void) => {
        if (!patch) { resolve({ data: [structuredClone(order)], error: null }); return; }
        if (cancelDuringSave && patch.status === 'completed') order.status = 'cancelled';
        const allowed = filters.every(f => {
          const actual = f.column.startsWith('meta->>') ? String(order.meta[f.column.slice(7)]) : order[f.column];
          if (f.op === 'eq') return actual === f.value;
          if (f.op === 'neq') return actual !== f.value;
          if (f.op === 'not-cs') return !Object.entries(JSON.parse(String(f.value)) as Record<string, unknown>).every(([key, value]) => order.meta[key] === value);
          return true;
        });
        if (!failSave && allowed) order = { ...order, ...patch };
        resolve({ data: !failSave && allowed ? [{ id: order.id }] : [], error: failSave ? { message: 'fixture save failure' } : null });
      },
    };
    return q;
  },
} }));
const { retrySupplierDelivery, recoverInterruptedBotSupplierOrders } = await import('../../src/lib/suppliers/fulfil.server');
beforeEach(() => {
  failSave = false; cancelDuringSave = false; requests = []; sends = [];
  order = { id: 'fixture-order', order_no: 5766, source: 'telegram', telegram_id: 123, status: 'pending', quantity: 2, product_id: 'product', product_name: 'Fixture', delivered_content: null,
    meta: { paid: true, supplier_request_id: 'qorix-bot-fixture-order', supplier_attempt_at: '2026-11-30T12:14:19Z' } };
  globalThis.fetch = (async (input, init) => {
    requests.push(init?.method ?? 'GET');
    if (init?.method === 'POST') throw new Error('Recovery must never purchase');
    return Response.json(String(input).includes('?') ? { data: [{ externalOrderId: order.meta.supplier_request_id, orderCode: 'SO-1' }] } :
      { externalOrderId: order.meta.supplier_request_id, orderCode: 'SO-1', quantity: 2, status: 'COMPLETED', lines: [{ content: 'FIRST' }, { content: 'SECOND' }] });
  }) as typeof fetch;
});
afterEach(() => { globalThis.fetch = originalFetch; });
test('actual Retry loads, saves and sends original delivery once; repeated Retry makes no new request', async () => {
  expect(await retrySupplierDelivery(order.id)).toEqual({ ok: true, items: ['FIRST', 'SECOND'] });
  expect(order.status).toBe('completed'); expect(order.delivered_content).toBe('FIRST\n---\nSECOND');
  expect(order.meta.supplier_order_id).toBe('SO-1'); expect(requests).toEqual(['GET', 'GET']);
  expect(sends).toHaveLength(2); expect(sends[1]?.[2]).toEqual(['FIRST', 'SECOND']);
  expect((await retrySupplierDelivery(order.id)).ok).toBe(false);
  expect(requests).toHaveLength(2); expect(sends).toHaveLength(2);
});
test('existing tick automatically recovers the interrupted paid order using only reads', async () => {
  expect(await recoverInterruptedBotSupplierOrders()).toBe(1);
  expect(order.status).toBe('completed'); expect(order.meta.supplier_auto_recovery_at).toBeString();
  expect(requests).toEqual(['GET', 'GET']); expect(sends).toHaveLength(2);
});
for (const [name, meta] of [ ['unpaid', { paid: false }], ['refunded', { refunded: true }], ['awaiting payment', { awaiting_payment: true }] ] as const) {
  test(`${name} order never retrieves or sends supplier credentials`, async () => {
    order.meta = { ...order.meta, ...meta };
    expect((await retrySupplierDelivery(order.id)).ok).toBe(false); expect(requests).toHaveLength(0); expect(sends).toHaveLength(0);
  });
}
test('save failure cannot announce or send delivery', async () => {
  failSave = true;
  expect((await retrySupplierDelivery(order.id)).ok).toBe(false);
  expect(order.status).toBe('pending'); expect(sends).toHaveLength(0); expect(requests).toEqual(['GET', 'GET']);
});
test('concurrent cancellation cannot be overwritten or sent', async () => {
  cancelDuringSave = true;
  expect((await retrySupplierDelivery(order.id)).ok).toBe(false);
  expect(order.status).toBe('cancelled'); expect(sends).toHaveLength(0);
});
