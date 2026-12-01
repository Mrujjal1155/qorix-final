import { expect, test } from 'bun:test';
import {
  botSupplierRequestId,
  botSupplierRetryPlan,
  interruptedBotSupplierOrder,
} from '../../src/lib/suppliers/bot-attempt';

const id = '4813cdff-5cdf-42bf-997e-5898aaea3157';

test('the request ID is fixed per order', () => {
  expect(botSupplierRequestId(id)).toBe(botSupplierRequestId(id));
  expect(botSupplierRequestId(id)).not.toBe(botSupplierRequestId('other'));
});

test('retry on a replay-safe supplier reuses the saved request ID (no second purchase)', () => {
  const meta = { supplier_request_id: botSupplierRequestId(id) };
  expect(botSupplierRetryPlan(meta, true)).toEqual({ kind: 'replay', requestId: botSupplierRequestId(id) });
  expect(botSupplierRetryPlan({ ...meta, supplier_error: 'timeout' }, true).kind).toBe('replay');
});

test('Lojinha lookup always reads the saved reference even after an earlier error, never a fresh purchase', () => {
  const meta = { supplier_request_id: 'qorix-bot-5766', supplier_error: 'previous timeout' };
  expect(botSupplierRetryPlan(meta, false, true)).toEqual({ kind: 'lookup', requestId: 'qorix-bot-5766' });
  expect(botSupplierRetryPlan(meta, true, true).kind).toBe('lookup');
});

test('unknown outcome on a non-replay supplier needs review instead of buying again', () => {
  expect(botSupplierRetryPlan({ supplier_request_id: 'x' }, false).kind).toBe('review');
  expect(botSupplierRetryPlan({ supplier_request_id: 'x', supplier_error: 'rejected' }, false).kind).toBe('fresh');
});

test('orders without a saved attempt keep the existing retry behaviour', () => {
  expect(botSupplierRetryPlan({}, true).kind).toBe('fresh');
});

const base = {
  status: 'pending', source: 'telegram', delivered_content: null,
  meta: { paid: true, supplier_request_id: 'qorix-bot-1', supplier_attempt_at: '2026-11-30T13:03:04.000Z' },
};
const later = Date.parse('2026-11-30T13:07:00.000Z');

test('a paid order whose attempt stopped silently is recovered after the grace period', () => {
  expect(interruptedBotSupplierOrder(base, later)).toBe(true);
  expect(interruptedBotSupplierOrder(base, Date.parse('2026-11-30T13:04:00.000Z'))).toBe(false);
});

test('recovery skips delivered, failed, unpaid, refunded, website and already-tried orders', () => {
  expect(interruptedBotSupplierOrder({ ...base, delivered_content: 'acc' }, later)).toBe(false);
  expect(interruptedBotSupplierOrder({ ...base, status: 'completed' }, later)).toBe(false);
  expect(interruptedBotSupplierOrder({ ...base, source: 'website' }, later)).toBe(false);
  expect(interruptedBotSupplierOrder({ ...base, meta: { ...base.meta, supplier_error: 'x' } }, later)).toBe(false);
  expect(interruptedBotSupplierOrder({ ...base, meta: { ...base.meta, paid: false } }, later)).toBe(false);
  expect(interruptedBotSupplierOrder({ ...base, meta: { ...base.meta, refunded: true } }, later)).toBe(false);
  expect(interruptedBotSupplierOrder({ ...base, meta: { ...base.meta, supplier_auto_recovery_at: 'x' } }, later)).toBe(false);
});
