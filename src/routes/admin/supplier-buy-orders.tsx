import { createFileRoute } from '@tanstack/react-router';
import { useServerFn } from '@tanstack/react-start';
import { queryOptions, useQuery, useQueryClient, useSuspenseQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Download, Plus, RefreshCw } from 'lucide-react';
import { AdminShell } from '@/components/AdminShell';
import { SupplierBuyOrderList } from '@/components/SupplierBuyOrderList';
import { SupplierDeliveryAccounts } from '@/components/SupplierDeliveryAccounts';
import { SupplierBuyNowDialog } from '@/components/SupplierBuyNowDialog';
import { SupplierBuyInputFields, buyInputsReady } from '@/components/SupplierBuyInputFields';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogCancel, AlertDialogAction } from '@/components/ui/alert-dialog';
import { toast } from 'sonner';
import { changeBuyOrder, createBuyOrder, listBuyOrders, listBuyProducts, readBuyDelivery } from '@/lib/supplier-buy.functions';
import { validBuyChoices, buyChoicesFromInputs } from '@/lib/supplier-buy-rules';

const buyQuery = queryOptions({queryKey:['supplier-buy-orders'],queryFn:()=>listBuyOrders(),refetchInterval:5000});
export const Route = createFileRoute('/admin/supplier-buy-orders')({
  loader:({context})=>context.queryClient.ensureQueryData(buyQuery),
  head:()=>({meta:[{title:'Supplier Buy Orders — QORIX Admin'},{name:'description',content:'Private supplier stock watches, quantity-limited purchases and account downloads.'},{property:'og:title',content:'Supplier Buy Orders — QORIX Admin'},{property:'og:description',content:'Private supplier purchasing and delivery management.'},{property:'og:type',content:'website'},{name:'twitter:card',content:'summary'},{name:'robots',content:'noindex, nofollow'}]}),
  component:BuyOrdersPage,
});

function download(text:string,name:string) {
  if(!text) {toast.error('No delivered accounts yet');return;}
  const url=URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}));
  const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}

function BuyOrdersPage() {
  const {data}=useSuspenseQuery(buyQuery);
  const qc=useQueryClient();
  const create=useServerFn(createBuyOrder),change=useServerFn(changeBuyOrder),read=useServerFn(readBuyDelivery);
  const [open,setOpen]=useState(false),[supplier,setSupplier]=useState(''),[product,setProduct]=useState(''),[targets,setTargets]=useState(['1','','']),[search,setSearch]=useState('');
  const [inputs,setInputs]=useState<Record<string,string>>({});
  const [busy,setBusy]=useState(false),[activate,setActivate]=useState<any>(null),[delivery,setDelivery]=useState<any>(null);
  const readProducts=useServerFn(listBuyProducts);
  const productQuery=useQuery({queryKey:['supplier-buy-products',supplier],queryFn:()=>readProducts({data:{supplierId:supplier}}),enabled:open&&Boolean(supplier),staleTime:0});
  const products=(productQuery.data??[]).filter((p:any)=>p.name.toLowerCase().includes(search.trim().toLowerCase()));
  const chosenFields=(productQuery.data??[]).find((p:any)=>p.id===product)?.input_fields;
  const refresh=()=>qc.invalidateQueries({queryKey:['supplier-buy-orders']});
  async function act(id:string,action:'resume'|'pause'|'cancel') {
    setBusy(true);
    try{await change({data:{id,action}});await refresh();toast.success(action==='resume'?'Buy order activated':action==='pause'?'Buy order paused':'Buy order cancelled');}
    catch(e){toast.error(e instanceof Error?e.message:'Action failed');}finally{setBusy(false);setActivate(null);}
  }
  async function save() {
    setBusy(true);
    try{await create({data:{productId:product,choices:buyChoicesFromInputs(targets),...(chosenFields?.length?{customerInputs:inputs}:{})}});setOpen(false);setInputs({});await refresh();toast.success('Buy order saved — paused');}
    catch(e){toast.error(e instanceof Error?e.message:'Could not save');}finally{setBusy(false);}
  }
  async function allTxt(id:string) {
    try{const result=await read({data:{id}});download(result.text,`supplier-buy-${id}.txt`);}catch{toast.error('Download unavailable');}
  }
  return <AdminShell title="Supplier Buy Orders" actions={<><Button variant="outline" size="icon" title="Refresh" aria-label="Refresh buy orders" onClick={()=>refresh()}><RefreshCw className="size-4"/></Button><Button onClick={()=>setOpen(true)}><Plus className="size-4"/>New buy order</Button><SupplierBuyNowDialog suppliers={data.suppliers} onDone={refresh}/></>}>
    <div role="status" className="mb-6 border-l-4 border-primary bg-muted px-4 py-3 text-sm"><strong>Stock check every 5 seconds</strong><p className="mt-1 text-muted-foreground">Active orders check supplier stock every 5 seconds. A purchase is sent immediately only when stock covers one of your quantities. Runs on the live site after it is updated.</p></div>
    <div className="mb-6 grid grid-cols-2 gap-4 border-b pb-5 sm:grid-cols-4">{[['Watching',data.orders.filter((o:any)=>o.status==='watching').length],['Acquired',data.orders.reduce((n:number,o:any)=>n+o.acquired,0)],['Review',data.orders.filter((o:any)=>['review','purchasing'].includes(o.status)).length],['Completed',data.orders.filter((o:any)=>o.status==='completed').length]].map(([label,value])=><div key={label}><div className="text-sm text-muted-foreground">{label}</div><div className="mt-1 text-2xl font-semibold tabular-nums">{value}</div></div>)}</div>
    <SupplierBuyOrderList orders={data.orders} suppliers={data.suppliers} busy={busy} monitorReady={data.monitorReady} onActivate={setActivate} onAction={act} onHistory={setDelivery} onDownload={allTxt}/>
    <Dialog open={open} onOpenChange={setOpen}><DialogContent><DialogHeader><DialogTitle>New supplier buy order</DialogTitle></DialogHeader><div className="space-y-4">
      <div><Label>Supplier</Label><Select value={supplier} onValueChange={v=>{setSupplier(v);setProduct('');setSearch('');}}><SelectTrigger><SelectValue placeholder="Select supplier"/></SelectTrigger><SelectContent>{data.suppliers.map((s:any)=><SelectItem key={s.id} value={s.id}>{s.name}{!s.supported?' · automatic buying unavailable':!s.enabled?' · disabled':''}</SelectItem>)}</SelectContent></Select></div>
      <Input aria-label="Search supplier products" placeholder="Search products" value={search} onChange={e=>setSearch(e.target.value)}/>
      <div><Label>Product</Label><Select value={product} onValueChange={v=>{setProduct(v);setInputs({});}}><SelectTrigger className="h-auto min-h-10 whitespace-normal"><SelectValue placeholder="Select product"/></SelectTrigger><SelectContent>{products.map((p:any)=><SelectItem key={p.id} value={p.id}>{p.name} · Stock {p.stock}</SelectItem>)}</SelectContent></Select></div>
      {supplier&&<p role="status" className="text-sm text-muted-foreground">{productQuery.isPending?'Loading sold-out products…':productQuery.error?'Products unavailable — try again':`${products.length} sold-out products`}</p>}
      <div className="grid grid-cols-3 gap-3">{['First choice','Second choice','Last choice'].map((label,i)=><div key={label}><Label htmlFor={`buy-quantity-${i}`}>{label}{i>0&&<span className="block text-xs text-muted-foreground">Optional</span>}</Label><Input id={`buy-quantity-${i}`} type="number" min={1} max={1000} step={1} value={targets[i]} onChange={e=>setTargets(prev=>prev.map((v,j)=>i===j?e.target.value:v))}/></div>)}</div>
      <SupplierBuyInputFields idPrefix="buy-order-input" fields={chosenFields} values={inputs} onChange={setInputs}/>
      <Button className="w-full" disabled={busy||!products.some((p:any)=>p.id===product)||!validBuyChoices(buyChoicesFromInputs(targets))||!buyInputsReady(chosenFields,inputs)} onClick={save}>Save paused buy order</Button>
    </div></DialogContent></Dialog>
    <AlertDialog open={Boolean(activate)} onOpenChange={v=>{if(!v)setActivate(null);}}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Authorize supplier-wallet spending?</AlertDialogTitle><AlertDialogDescription>{activate?.quantity_choices?`Buy once using quantity priority ${activate.quantity_choices.join(' → ')} for ${activate.product_name}. Stop after one successful purchase; never buy below ${activate.quantity_choices.at(-1)}.`:`Buy up to ${activate?.target-activate?.acquired} more accounts for ${activate?.product_name} in available rounded batches.`} No price ceiling applies. Payment uses the supplier API wallet. Cancellation cannot undo purchases already submitted.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Back</AlertDialogCancel><AlertDialogAction disabled={busy} onClick={()=>activate&&act(activate.id,'resume')}>Authorize &amp; activate</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
    <Dialog open={Boolean(delivery)} onOpenChange={v=>{if(!v)setDelivery(null);}}><DialogContent className="max-h-[85dvh] overflow-y-auto"><DialogHeader><DialogTitle>Attempt history</DialogTitle></DialogHeader>{delivery&&<DeliveryHistory order={delivery}/>}</DialogContent></Dialog>
  </AdminShell>;
}

function DeliveryHistory({order}:{order:any}) {
  const read=useServerFn(readBuyDelivery);
  const {data,isPending,error}=useQuery({queryKey:['supplier-buy-delivery',order.id],queryFn:()=>read({data:{id:order.id}})});
  if(isPending)return <p>Loading…</p>;
  if(error)return <p role="alert">Delivery unavailable</p>;
  return <><div className="border-b pb-3 text-sm"><p>Stock checks: {order.stock_checks??0} · Purchase attempts: {data?.batches.length??0}</p><p className="mt-1 text-muted-foreground">Last quantities checked: {order.last_choices_checked?.join(' → ')||'—'}</p></div>{!data?.batches.length?<p className="text-muted-foreground">No purchases yet</p>:<div className="min-w-0 divide-y">{data.batches.map((b:any)=><div key={b.id} className="min-w-0 py-4"><div className="flex flex-wrap items-center justify-between gap-2"><div className="min-w-0 break-words [overflow-wrap:anywhere]"><strong>{b.quantity} accounts</strong><p className="text-sm text-muted-foreground">{b.status} · {b.supplier_order_id??'No supplier reference'}</p><p className="text-xs text-muted-foreground">{new Date(b.created_at).toISOString().replace('T',' ').slice(0,19)} UTC</p></div><Button variant="outline" size="icon" title="Download batch TXT" aria-label="Download batch TXT" disabled={!b.items?.length} onClick={()=>download(b.items.join('\n'),`supplier-batch-${b.id}.txt`)}><Download className="size-4"/></Button></div>{b.message&&<p className="mt-2 break-words text-sm text-destructive">{b.message}</p>}<SupplierDeliveryAccounts items={b.items??[]}/></div>)}</div>}</>;
}