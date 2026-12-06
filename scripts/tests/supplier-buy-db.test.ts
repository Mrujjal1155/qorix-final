import { beforeAll, afterAll, expect, test } from 'bun:test';
import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
const db=new PGlite();
const admin='11111111-1111-4111-8111-111111111111',supplier='22222222-2222-4222-8222-222222222222',product='33333333-3333-4333-8333-333333333333';
beforeAll(async()=>{
 await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth;
 CREATE TABLE auth.users(id uuid PRIMARY KEY); CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT NULL::uuid$$;
 CREATE FUNCTION public.has_role(uuid,text) RETURNS boolean LANGUAGE sql AS $$SELECT false$$;
 CREATE TABLE public.suppliers(id uuid PRIMARY KEY,is_enabled boolean); CREATE TABLE public.supplier_products(id uuid PRIMARY KEY);
 CREATE FUNCTION public.set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN NEW.updated_at=now();RETURN NEW;END$$;
 INSERT INTO auth.users VALUES('${admin}'); INSERT INTO suppliers VALUES('${supplier}',true);INSERT INTO supplier_products VALUES('${product}');`);
 for(const name of ['20261116114120_f121e3a2-7622-4113-9ab9-d6fef73ed41f.sql','20261116114422_751c4ee3-242f-4215-86b1-e58ab46cdfa5.sql','20261116114528_2d60c1b8-b088-4ab1-ae97-c85af0656e15.sql','20261116115307_8fdc592f-7908-4740-b8a4-368156329005.sql','20261204174042_98bb33d5-fc0d-41e9-8902-9a82be19c631.sql','20261205160224_7e94d3ab-4c1d-4ab3-b5fa-dc9910e64c02.sql','20261206083725_0f708f2d-9579-4598-9f9c-c27f60893da5.sql']) await db.exec(await readFile(new URL(`../../supabase/migrations/${name}`,import.meta.url),'utf8'));
},30000);
afterAll(()=>db.close());
test('same manual product allows three separate orders while earlier deliveries wait',async()=>{
 const ids: (string | undefined)[] = [], batches: (string | null | undefined)[] = [];
 for(let i=0;i<3;i++){
  const id=await order('manual-repeat',1); ids.push(id);
  await db.query('UPDATE supplier_buy_orders SET customer_inputs=$2::jsonb WHERE id=$1',[id,JSON.stringify({redeem_code:`CODE-${i}`})]);
  const batch=await claim(id,1); expect(typeof batch).toBe('string'); batches.push(batch);
  expect((await db.query('SELECT wait_supplier_buy_batch($1,$2) ok',[batch,`supplier-${i}`])).rows[0]?.['ok']).toBe(true);
  expect(await claim(id,1)).toBeNull();
 }
 expect((await db.query("SELECT status,customer_inputs FROM supplier_buy_orders WHERE external_id='manual-repeat' ORDER BY created_at,id")).rows).toHaveLength(3);
 for(let i=0;i<3;i++){
  expect((await db.query('SELECT status,customer_inputs FROM supplier_buy_orders WHERE id=$1',[ids[i]])).rows[0]).toEqual({status:'waiting',customer_inputs:{redeem_code:`CODE-${i}`}});
  expect((await db.query("SELECT settle_supplier_buy_batch($1,'completed','[\"Tokens added\"]','') ok",[batches[i]])).rows[0]?.['ok']).toBe(true);
  expect((await db.query("SELECT settle_supplier_buy_batch($1,'completed','[\"Tokens added\"]','') ok",[batches[i]])).rows[0]?.['ok']).toBe(false);
  expect((await db.query('SELECT acquired,status FROM supplier_buy_orders WHERE id=$1',[ids[i]])).rows[0]).toEqual({acquired:1,status:'completed'});
 }
});
test('an unresolved submission still blocks a second active order for that product',async()=>{
 const id=await order('manual-unconfirmed',1); expect(typeof await claim(id,1)).toBe('string');
 await expect(order('manual-unconfirmed',1)).rejects.toThrow('supplier_buy_active_product');
});
test('a waiting purchase cannot be reclaimed even if its parent is incorrectly reactivated',async()=>{
 const id=await order('manual-replay',1), batch=await claim(id,1);
 await db.query("SELECT wait_supplier_buy_batch($1,'supplier-replay')",[batch]);
 await db.query("UPDATE supplier_buy_orders SET status='watching' WHERE id=$1",[id]);
 expect(await claim(id,1)).toBeNull();
});
test('one-piece watch saves paused, activates and completes exactly once',async()=>{
 const id=await order('one-piece',1);
 await db.query("UPDATE supplier_buy_orders SET quantity_choices=ARRAY[1],status='paused' WHERE id=$1",[id]);
 expect(await claim(id,1)).toBeNull();
 await db.query("UPDATE supplier_buy_orders SET status='watching' WHERE id=$1",[id]);
 await db.query('SELECT record_supplier_buy_check($1,0,ARRAY[1])',[id]);
 const batch=await claim(id,1);expect(typeof batch).toBe('string');
 await finish(batch,'completed',['one account']);await finish(batch,'completed',['one account']);
 expect((await db.query('SELECT acquired,status,quantity_choices FROM supplier_buy_orders WHERE id=$1',[id])).rows[0]).toEqual({acquired:1,status:'completed',quantity_choices:[1]});
 expect(await claim(id,1)).toBeNull();
});
test('two optional-choice watch falls to 1 then pauses on final rejection',async()=>{
 const id=await order('two-choices',2);await db.query('UPDATE supplier_buy_orders SET quantity_choices=ARRAY[2,1] WHERE id=$1',[id]);
 for(const qty of [2,1]){const batch=await claim(id,qty);expect(typeof batch).toBe('string');await db.query("SELECT finish_supplier_buy_batch($1,'rejected','[]',NULL,'OUT_OF_STOCK')",[batch]);}
 expect((await db.query('SELECT status FROM supplier_buy_orders WHERE id=$1',[id])).rows[0]?.['status']).toBe('paused');expect(await claim(id,1)).toBeNull();
});
test('database rejects empty, non-descending and mismatched choices',async()=>{
 const id=await order('invalid-choices',2);
 for(const choices of [[],[2,2],[1],[2,0],[2,null],[2,1,1],[2,1,0,0]])await expect(db.query('UPDATE supplier_buy_orders SET quantity_choices=$2::integer[] WHERE id=$1',[id,choices])).rejects.toThrow('Invalid quantity choices');
});
async function order(external:string,target=50) {
 return (await db.query<{id:string}>(`INSERT INTO supplier_buy_orders(admin_id,supplier_id,supplier_product_id,external_id,product_name,target,status) VALUES($1,$2,$3,$4,'Test',$5,'watching') RETURNING id`,[admin,supplier,product,external,target])).rows[0]?.id;
}
async function claim(id:string|undefined,qty:number){return (await db.query<{id:string|null}>('SELECT claim_supplier_buy_batch($1,$2) id',[id,qty])).rows[0]?.id;}
async function finish(batch:string|null|undefined,status:string,items:string[]){await db.query('SELECT finish_supplier_buy_batch($1,$2,$3::jsonb,NULL,$4)',[batch,status,JSON.stringify(items),'test']);}
test('claim once, save 30 then 20, stop exactly at 50',async()=>{
 const id=await order('complete');const b=await claim(id,30);expect(typeof b).toBe('string');expect(await claim(id,30)).toBeNull();
 await finish(b,'completed',Array(30).fill('account'));await finish(b,'completed',Array(30).fill('account'));
 let row=(await db.query<any>('SELECT acquired,status FROM supplier_buy_orders WHERE id=$1',[id])).rows[0];expect(row).toEqual({acquired:30,status:'watching'});
 const next=await claim(id,20);await finish(next,'completed',Array(20).fill('account'));
 row=(await db.query<any>('SELECT acquired,status FROM supplier_buy_orders WHERE id=$1',[id])).rows[0];expect(row).toEqual({acquired:50,status:'completed'});expect(await claim(id,1)).toBeNull();
});
test('paused and cancelled orders never claim',async()=>{
 const id=await order('pause');await db.query("UPDATE supplier_buy_orders SET status='paused' WHERE id=$1",[id]);expect(await claim(id,50)).toBeNull();
 await db.query("UPDATE supplier_buy_orders SET status='cancelled' WHERE id=$1",[id]);expect(await claim(id,50)).toBeNull();
});
test('uncertain cancelled attempt blocks even a new order for same product',async()=>{
 const id=await order('uncertain');const b=await claim(id,30);
 await db.query("UPDATE supplier_buy_orders SET status='cancelled' WHERE id=$1",[id]);
 const newer=await order('uncertain');expect(await claim(newer,30)).toBeNull();
 await finish(b,'unknown',[]);expect(await claim(newer,30)).toBeNull();
});
test('partial result saves actual items and prevents more spending',async()=>{
 const id=await order('partial');const b=await claim(id,30);await finish(b,'completed',Array(15).fill('account'));
 const row=(await db.query<any>('SELECT acquired,status FROM supplier_buy_orders WHERE id=$1',[id])).rows[0];expect(row).toEqual({acquired:15,status:'review'});expect(await claim(id,20)).toBeNull();
});
test('ordinary signed-in users cannot read deliveries or execute spending RPC',async()=>{
 await db.exec('SET ROLE authenticated');
 const rows=await db.query('SELECT * FROM supplier_buy_batches');expect(rows.rows).toEqual([]);
 await expect(db.query('SELECT claim_supplier_buy_batch(NULL,50)')).rejects.toThrow('permission denied');
 await db.exec('RESET ROLE');
});
async function choiceOrder(external:string){const id=await order(external);await db.query('UPDATE supplier_buy_orders SET quantity_choices=ARRAY[50,40,35] WHERE id=$1',[id]);return id;}
test('40 successful accounts finishes once without buying remaining 10',async()=>{
 const id=await choiceOrder('choices-success');const b=await claim(id,40);await finish(b,'completed',Array(40).fill('account'));
 expect((await db.query<any>('SELECT acquired,status FROM supplier_buy_orders WHERE id=$1',[id])).rows[0]).toEqual({acquired:40,status:'completed'});expect(await claim(id,10)).toBeNull();expect(await claim(id,35)).toBeNull();
});
test('35 successful accounts also finishes once',async()=>{
 const id=await choiceOrder('choices-last');const b=await claim(id,35);await finish(b,'completed',Array(35).fill('account'));expect((await db.query<any>('SELECT status FROM supplier_buy_orders WHERE id=$1',[id])).rows[0]?.status).toBe('completed');expect(await claim(id,15)).toBeNull();
});
test('only exact configured quantities can claim, never below 35',async()=>{const id=await choiceOrder('choices-floor');expect(await claim(id,30)).toBeNull();expect(await claim(id,45)).toBeNull();});
test('stock rejection falls from 50 to 40 to 35 then stops',async()=>{
 const id=await choiceOrder('choices-reject');for(const qty of [50,40,35]){const b=await claim(id,qty);expect(typeof b).toBe('string');await db.query("SELECT finish_supplier_buy_batch($1,'rejected','[]',NULL,'OUT_OF_STOCK')",[b]);expect(await claim(id,qty)).toBeNull();}
 expect((await db.query<any>('SELECT status FROM supplier_buy_orders WHERE id=$1',[id])).rows[0]?.status).toBe('paused');expect(await claim(id,30)).toBeNull();
});
test('non-stock rejection pauses without fallback',async()=>{const id=await choiceOrder('choices-balance');await finish(await claim(id,50),'rejected',[]);expect(await claim(id,40)).toBeNull();});
test('uncertain first choice blocks every smaller purchase',async()=>{const id=await choiceOrder('choices-unknown');await finish(await claim(id,50),'unknown',[]);expect(await claim(id,40)).toBeNull();expect(await claim(id,35)).toBeNull();});
test('stock checks count atomically only while watching',async()=>{const id=await choiceOrder('choices-count');await db.query('SELECT record_supplier_buy_check($1,34,ARRAY[50,40,35])',[id]);await db.query('SELECT record_supplier_buy_check($1,38,ARRAY[50,40,35])',[id]);expect((await db.query<any>('SELECT stock_checks,last_stock,last_choices_checked FROM supplier_buy_orders WHERE id=$1',[id])).rows[0]).toEqual({stock_checks:2,last_stock:38,last_choices_checked:[50,40,35]});});