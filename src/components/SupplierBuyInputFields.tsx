import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export interface BuyInputField { key: string; label: string; type: string; required: boolean }

/** True when every required detail has been typed. */
export function buyInputsReady(fields: BuyInputField[] | undefined, values: Record<string, string>) {
  return (fields ?? []).every(field => !field.required || Boolean(values[field.key]?.trim()));
}

/** Details the supplier needs with this purchase (for example an email or a redeem code). */
export function SupplierBuyInputFields({ idPrefix, fields, values, onChange }: {
  idPrefix: string; fields: BuyInputField[] | undefined; values: Record<string, string>; onChange: (next: Record<string, string>) => void;
}) {
  if (!fields?.length) return null;
  return <div className="space-y-3 rounded-md border bg-muted/40 p-3">
    <p className="text-sm font-medium">Details sent with this purchase</p>
    <p className="text-xs text-muted-foreground">This product is delivered later to the details you enter here. One purchase uses one set of details.</p>
    {fields.map(field => <div key={field.key}>
      <Label htmlFor={`${idPrefix}-${field.key}`}>{field.label}{field.required ? ' *' : ' (optional)'}</Label>
      <Input id={`${idPrefix}-${field.key}`} type={field.type === 'email' ? 'email' : field.type === 'phone' ? 'tel' : 'text'} maxLength={254}
        value={values[field.key] ?? ''} onChange={e => onChange({ ...values, [field.key]: e.target.value })}/>
    </div>)}
  </div>;
}
