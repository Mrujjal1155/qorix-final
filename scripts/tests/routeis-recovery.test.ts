import { afterEach, expect, test } from 'bun:test';
import { supplierRecoverOrder, supplierSupportsOrderLookup } from '../../src/lib/suppliers/api.server';

const originalFetch = globalThis.fetch;
const supplier = { id: 'fixture', key: 'routeis', name: 'Private fixture', base_url: 'https://api.cmpdr.dev', api_key: 'fixture-key' };
const ref = 'qorix-bot-fixture-order';
afterEach(() => { globalThis.fetch = originalFetch; });
function fixture(detail: Record<string, unknown>, rows: unknown[] = [{ externalOrderId: ref, orderCode: 'SO-1' }]) {
  const requests: { url: string; method: string }[] = [];
  globalThis.fetch = (async (input, init) => {
    requests.push({ url: String(input), method: init?.method ?? 'GET' });
    return Response.json(String(input).includes('?') ? { data: rows } : detail);
  }) as typeof fetch;
  return requests;
}
const complete = { externalOrderId: ref, orderCode: 'SO-1', quantity: 2, status: 'COMPLETED', lines: [{ content: 'FIRST' }, { content: 'SECOND' }] };
test('Lojinha reference recovery loads the original two items using only GET, never a purchase', async () => {
  const requests = fixture(complete);
  expect(supplierSupportsOrderLookup(supplier)).toBe(true);
  expect(await supplierRecoverOrder(supplier, ref, 2)).toEqual({ code: 'SO-1', items: ['FIRST', 'SECOND'] });
  expect(requests).toEqual([
    { url: `https://api.cmpdr.dev/v1/orders?externalOrderId=${ref}&page=1&limit=20`, method: 'GET' },
    { url: 'https://api.cmpdr.dev/v1/orders/SO-1', method: 'GET' },
  ]);
});
test('a missing original order never falls back to buying', async () => {
  const requests = fixture(complete, []);
  await expect(supplierRecoverOrder(supplier, ref, 2)).rejects.toThrow('not uniquely found');
  expect(requests).toHaveLength(1);
  expect(requests[0]?.method).toBe('GET');
});
test('unrelated order references are not delivered', async () => {
  fixture({ ...complete, externalOrderId: 'different' });
  await expect(supplierRecoverOrder(supplier, ref, 2)).rejects.toThrow('mismatch');
});
test('a different quantity is not delivered', async () => {
  fixture({ ...complete, quantity: 1 });
  await expect(supplierRecoverOrder(supplier, ref, 2)).rejects.toThrow('mismatch');
});
test('partial delivery is not marked complete', async () => {
  fixture({ ...complete, lines: [{ content: 'FIRST' }] });
  await expect(supplierRecoverOrder(supplier, ref, 2)).rejects.toThrow('incomplete');
});
test('processing order never creates a replacement purchase', async () => {
  const requests = fixture({ ...complete, status: 'PROCESSING' });
  await expect(supplierRecoverOrder(supplier, ref, 2)).rejects.toThrow('not completed');
  expect(requests.every(r => r.method === 'GET')).toBe(true);
});
test('unknown supplier or untrusted lookup origin fails before any request', async () => {
  const requests = fixture(complete);
  await expect(supplierRecoverOrder({ ...supplier, key: 'other', base_url: 'https://other.test' }, ref, 2)).rejects.toThrow('unavailable');
  await expect(supplierRecoverOrder({ ...supplier, base_url: 'https://api.cmpdr.dev.evil.test' }, ref, 2)).rejects.toThrow('address');
  expect(requests).toHaveLength(0);
});
test('lookup transport failures make only one GET attempt', async () => {
  let requests = 0;
  globalThis.fetch = (async () => { requests++; throw new Error('fixture timeout'); }) as typeof fetch;
  await expect(supplierRecoverOrder(supplier, ref, 2)).rejects.toThrow('timeout');
  expect(requests).toBe(1);
});
