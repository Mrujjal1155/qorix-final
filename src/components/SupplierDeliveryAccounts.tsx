import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';

export function SupplierDeliveryAccounts({ items }: { items: string[] }) {
  const [copied, setCopied] = useState<string | null>(null);
  async function copy(text: string, key: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      toast.success('Copied');
    } catch {
      toast.error('Could not copy. Select the account details and copy manually.');
    }
  }
  if (!items.length) return null;
  function copyButton(text: string, key: string, label: string) {
    return <Tooltip><TooltipTrigger asChild><Button variant="outline" size="icon" aria-label={label} onClick={() => copy(text, key)}>{copied === key ? <Check className="size-4" /> : <Copy className="size-4" />}</Button></TooltipTrigger><TooltipContent>{label}</TooltipContent></Tooltip>;
  }
  return <TooltipProvider>
    <section className="mt-4 min-w-0" aria-label="Delivered accounts">
      <div className="mb-2 flex items-center justify-between gap-3"><h3 className="text-sm font-semibold">Delivered accounts · {items.length}</h3>{copyButton(items.join('\n'), 'all', 'Copy all delivered accounts')}</div>
      <div className="divide-y divide-border">
        {items.map((item, index) => <div key={index} className="min-w-0 py-3">
          <div className="mb-2 flex items-center justify-between gap-3"><span className="text-xs text-muted-foreground">Account {index + 1}</span>{copyButton(item, String(index), `Copy account ${index + 1}`)}</div>
          <pre className="select-text whitespace-pre-wrap break-words rounded-md border border-border bg-muted p-3 font-mono text-xs text-foreground [overflow-wrap:anywhere]">{item}</pre>
        </div>)}
      </div>
    </section>
  </TooltipProvider>;
}