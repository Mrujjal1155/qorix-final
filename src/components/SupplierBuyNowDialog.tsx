import { useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { useQuery } from '@tanstack/react-query';
import { ShoppingCart } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { buyAvailableProduct, listBuyProducts } from '@/lib/supplier-buy.functions';
import { instantBuyProblem } from '@/lib/supplier-buy-rules';
import { SupplierBuyInputFields, buyInputsReady, type BuyInputField } from '@/components/SupplierBuyInputFields';

interface BuySupplier { id: string; name: string; supported: boolean; enabled: boolean }
interface BuyProduct { id: string; name: string; stock: number; min_qty: number; cost_price: number; currency: string; input_fields?: BuyInputField[] }

/** "Buy available" — one immediate purchase of a supplier product that is in stock now. */
export function SupplierBuyNowDialog({ suppliers, onDone }: { suppliers: BuySupplier[]; onDone: () => unknown }) {
  const [open, setOpen] = useState(false), [confirm, setConfirm] = useState(false), [busy, setBusy] = useState(false);
  const [supplier, setSupplier] = useState(''), [product, setProduct] = useState(''), [search, setSearch] = useState(''), [quantity, setQuantity] = useState('1');
  const [inputs, setInputs] = useState<Record<string, string>>({});
  const readProducts = useServerFn(listBuyProducts), buy = useServerFn(buyAvailableProduct);
  const query = useQuery({ queryKey: ['supplier-buy-available', supplier], queryFn: () => readProducts({ data: { supplierId: supplier, available: true } }), enabled: open && Boolean(supplier), staleTime: 0 });
  const all = (query.data ?? []) as BuyProduct[];
  const products = all.filter(p => p.name.toLowerCase().includes(search.trim().toLowerCase()));
  const chosen = all.find(p => p.id === product);
  const qty = Number(quantity);
  const problem = chosen ? instantBuyProblem(chosen.stock, Number(chosen.min_qty) || 1, qty) : '';
  const total = chosen ? (Number(chosen.cost_price) * qty).toFixed(2) : '';

  async function submit() {
    if (!chosen) return;
    setBusy(true);
    try {
      const result = await buy({ data: { productId: chosen.id, quantity: qty, ...(chosen.input_fields?.length ? { customerInputs: inputs } : {}) } });
      if (result.status === 'waiting') toast.success('Paid — the supplier will deliver it later. It appears in the list when ready.');
      else if (result.status === 'completed') toast.success(`Bought ${result.acquired} — download it from the list`);
      else if (result.status === 'rejected') toast.error(`Supplier refused the purchase: ${result.message}`);
      else toast.warning('Purchase sent but the result is unclear — check Review before buying again');
      setOpen(false); setProduct(''); setQuantity('1'); setInputs({});
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Purchase failed'); }
    finally { setBusy(false); setConfirm(false); await onDone(); }
  }

  return <>
    <Button variant="outline" onClick={() => setOpen(true)}><ShoppingCart className="size-4"/>Buy available</Button>
    <Dialog open={open} onOpenChange={setOpen}><DialogContent>
      <DialogHeader><DialogTitle>Buy available stock now</DialogTitle><DialogDescription>Buys once, immediately, from the supplier API wallet. Stock and price below are from the last sync; live stock is rechecked before buying.</DialogDescription></DialogHeader>
      <div className="space-y-4">
        <div><Label>Supplier</Label><Select value={supplier} onValueChange={v => { setSupplier(v); setProduct(''); setSearch(''); }}><SelectTrigger><SelectValue placeholder="Select supplier"/></SelectTrigger><SelectContent>{suppliers.map(s => <SelectItem key={s.id} value={s.id} disabled={!s.supported || !s.enabled}>{s.name}{!s.supported ? ' · automatic buying unavailable' : !s.enabled ? ' · disabled' : ''}</SelectItem>)}</SelectContent></Select></div>
        <Input aria-label="Search available products" placeholder="Search products" value={search} onChange={e => setSearch(e.target.value)}/>
        <div><Label>Product</Label><Select value={product} onValueChange={v => { setProduct(v); setInputs({}); }}><SelectTrigger className="h-auto min-h-10 whitespace-normal"><SelectValue placeholder="Select product"/></SelectTrigger><SelectContent>{products.map(p => <SelectItem key={p.id} value={p.id}>{p.name} · Stock {p.stock} · {p.cost_price} {p.currency}</SelectItem>)}</SelectContent></Select></div>
        {supplier && <p role="status" className="text-sm text-muted-foreground">{query.isPending ? 'Loading available products…' : query.error ? 'Products unavailable — try again' : `${products.length} products in stock`}</p>}
        <div><Label htmlFor="buy-now-quantity">Quantity</Label><Input id="buy-now-quantity" type="number" inputMode="numeric" min={1} max={1000} step={1} value={quantity} onChange={e => setQuantity(e.target.value)}/></div>
        {chosen && (problem ? <p role="alert" className="text-sm text-destructive">{problem}</p> : <p className="text-sm text-muted-foreground">Estimated cost: <span className="font-semibold tabular-nums text-foreground">{total} {chosen.currency}</span></p>)}
        <SupplierBuyInputFields idPrefix="buy-now-input" fields={chosen?.input_fields} values={inputs} onChange={setInputs}/>
        <Button className="w-full" disabled={busy || !chosen || Boolean(problem) || !buyInputsReady(chosen?.input_fields, inputs)} onClick={() => setConfirm(true)}>Review purchase</Button>
      </div>
    </DialogContent></Dialog>
    <AlertDialog open={confirm} onOpenChange={v => { if (!busy) setConfirm(v); }}><AlertDialogContent>
      <AlertDialogHeader><AlertDialogTitle>Buy {qty} now?</AlertDialogTitle><AlertDialogDescription>{chosen?.name} — {qty} × {chosen?.cost_price} {chosen?.currency} ≈ {total} {chosen?.currency}. Payment uses the supplier API wallet and cannot be undone. The supplier's live price applies.</AlertDialogDescription></AlertDialogHeader>
      <AlertDialogFooter><AlertDialogCancel disabled={busy}>Back</AlertDialogCancel><AlertDialogAction disabled={busy} onClick={e => { e.preventDefault(); void submit(); }}>{busy ? 'Buying…' : 'Buy now'}</AlertDialogAction></AlertDialogFooter>
    </AlertDialogContent></AlertDialog>
  </>;
}
