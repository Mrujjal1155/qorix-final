// Buyer details a supplier-linked product needs on the website (server only).
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { normalizeInputFields, type CustomerInputField } from "@/lib/reseller/customer-inputs";
import { checkProductInputs } from "@/lib/suppliers/customer-inputs";

type Row = { customer_input_fields: unknown; supplier_id: string | null; supplier_external_id: string | null; delivery_type: string | null };

async function read(productId: string): Promise<Row | null> {
  const { data } = await (supabaseAdmin as any).from("products")
    .select("customer_input_fields,supplier_id,supplier_external_id,delivery_type").eq("id", productId).maybeSingle();
  return (data as Row | null) ?? null;
}

const applies = (row: Row | null): row is Row => Boolean(row?.supplier_id && row.supplier_external_id && row.delivery_type !== "manual");

/** Fields to show on checkout (labels only; no supplier identity). */
export async function websiteInputFields(productId: string): Promise<CustomerInputField[]> {
  const row = await read(productId);
  if (!applies(row)) return [];
  const config = normalizeInputFields(row.customer_input_fields);
  return config.valid ? config.fields : [];
}

/** Validate the buyer's answers before an order is created or money moves. */
export async function websiteCustomerInputs(productId: string, inputs: unknown, email?: string | null): Promise<Record<string, string> | null> {
  const row = await read(productId);
  if (!applies(row)) return null;
  const checked = checkProductInputs(row.customer_input_fields, inputs, email);
  if (!checked.ok) throw new Error(`Please check the required details: ${checked.error}`);
  return checked.values;
}
