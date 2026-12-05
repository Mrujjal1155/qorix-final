import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { assertSupplierAdmin } from '@/lib/suppliers/admin-support';
import { supplierInputFields } from './suppliers/customer-inputs';
import { buyItemsText, supportsBuyWatch, validBuyChoices, readAllBuyProducts, buyWatchProductEligible } from './supplier-buy-rules';

const buyInputsSchema = z.record(z.string().max(40), z.string().max(254)).optional();

export const listBuyProducts = createServerFn({ method: 'GET' }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ supplierId: z.string().uuid(), available: z.boolean().optional() }).parse(d))
  .handler(async ({ context, data }) => {
    await assertSupplierAdmin(context);
    const rows = await readAllBuyProducts(context.supabase, data.supplierId, data.available === true);
    return rows.map((p: any) => ({ id: p.id, name: p.name, stock: p.stock, min_qty: p.min_qty, cost_price: p.cost_price, currency: p.currency, input_fields: supplierInputFields(p.raw) }));
  });

/** Buys an in-stock supplier product once, right now, from the supplier API wallet. */
export const buyAvailableProduct = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ productId: z.string().uuid(), quantity: z.number().int().min(1).max(1000), customerInputs: buyInputsSchema }).parse(d))
  .handler(async ({ context, data }) => {
    await assertSupplierAdmin(context);
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { buyAvailableNow } = await import('@/lib/suppliers/buy-now.server');
    const { keepAlive } = await import('@/lib/bg.server');
    return keepAlive(buyAvailableNow(supabaseAdmin as any, { adminId: context.userId, productId: data.productId, quantity: data.quantity, ...(data.customerInputs ? { customerInputs: data.customerInputs } : {}) }));
  });

export const listBuyOrders = createServerFn({ method: 'GET' }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  await assertSupplierAdmin(context);
  const sb = context.supabase as any;
  const [orders, suppliers] = await Promise.all([
    sb.from('supplier_buy_orders').select('*').order('created_at', { ascending: false }).limit(200),
    sb.from('suppliers').select('id,key,name,base_url,is_enabled').order('name'),
  ]);
  if (orders.error || suppliers.error) throw new Error('Buy orders unavailable');
  return { orders: orders.data ?? [], suppliers: (suppliers.data ?? []).map((s: any) => ({ id:s.id, name:s.name, enabled:s.is_enabled, supported:supportsBuyWatch(s.key,s.base_url) })), monitorReady: true, interval: 5000 };
});

export const createBuyOrder = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ productId: z.string().uuid(), choices: z.array(z.number()).refine(validBuyChoices, 'Enter one to three decreasing quantities between 1 and 1000'), customerInputs: buyInputsSchema }).parse(d))
  .handler(async ({ context, data }) => {
    await assertSupplierAdmin(context);
    const sb = context.supabase as any;
    const { data:p } = await sb.from('supplier_products').select('id,supplier_id,external_id,name,raw').eq('id',data.productId).eq('stock',0).maybeSingle();
    if (!p || !buyWatchProductEligible(p.raw)) throw new Error('Product unavailable for automatic buying');
    const { data:s } = await sb.from('suppliers').select('key,base_url,is_enabled').eq('id',p.supplier_id).maybeSingle();
    if (!s?.is_enabled || !supportsBuyWatch(s.key,s.base_url)) throw new Error('Enable a supported supplier before saving a buy order');
    const { requiredBuyInputs } = await import('@/lib/suppliers/buy-now.server');
    const customerInputs = requiredBuyInputs(p.raw, data.customerInputs);
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { error } = await (supabaseAdmin as any).from('supplier_buy_orders').insert({ admin_id: context.userId, supplier_id:p.supplier_id, supplier_product_id:p.id, external_id:p.external_id, ...(customerInputs ? { customer_inputs: customerInputs } : {}), product_name:p.name, target:data.choices[0], quantity_choices:data.choices, status:'paused' });
    if (error) throw new Error(error.code === '23505' ? 'An unfinished buy order already exists for this product' : 'Could not save buy order');
    return { ok:true };
  });

export const changeBuyOrder = createServerFn({ method:'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((d:unknown) => z.object({ id:z.string().uuid(), action:z.enum(['resume','pause','cancel']) }).parse(d))
  .handler(async ({ context,data }) => {
    await assertSupplierAdmin(context);
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const sb = supabaseAdmin as any;
    if (data.action==='resume') {
      const { data:o } = await sb.from('supplier_buy_orders').select('supplier_id').eq('id',data.id).maybeSingle();
      const { data:s } = await sb.from('suppliers').select('key,base_url,is_enabled').eq('id',o?.supplier_id ?? '').maybeSingle();
      if (!s?.is_enabled || !supportsBuyWatch(s.key,s.base_url)) throw new Error('Automatic buying is not verified for this supplier');
      const { data:b } = await sb.from('supplier_buy_batches').select('id').eq('buy_order_id',data.id).in('status',['submitted','waiting','unknown']).limit(1);
      if (b?.length) throw new Error('Resolve the previous purchase before resuming');
    }
    const q = sb.from('supplier_buy_orders').update({status:data.action==='resume'?'watching':data.action==='pause'?'paused':'cancelled'}).eq('id',data.id);
    const { data:changed,error } = await (data.action==='resume'?q.eq('status','paused'):q.in('status',['watching','paused','purchasing'])).select('id');
    if (error || !changed?.length) throw new Error('Order state changed or needs review');
    if (data.action==='resume') {
      // First stock check right away; the background watch continues every 5 seconds.
      const { processBuyOrders } = await import('@/lib/suppliers/buy-orders.server');
      await processBuyOrders(sb).catch((e)=>console.error('Immediate buy check failed:',e));
    }
    return {ok:true};
  });

export const readBuyDelivery = createServerFn({method:'GET'}).middleware([requireSupabaseAuth])
  .inputValidator((d:unknown)=>z.object({id:z.string().uuid(),batchId:z.string().uuid().optional()}).parse(d))
  .handler(async ({context,data})=>{
    await assertSupplierAdmin(context);
    const sb=context.supabase as any;
    let q=sb.from('supplier_buy_batches').select('id,quantity,status,supplier_order_id,items,created_at,message').eq('buy_order_id',data.id).order('created_at');
    if(data.batchId) q=q.eq('id',data.batchId);
    const {data:batches,error}=await q;
    if(error) throw new Error('Delivery unavailable');
    return { batches:batches ?? [], text:buyItemsText(batches ?? []) };
  });