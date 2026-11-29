ALTER TABLE public.suppliers
  ADD COLUMN IF NOT EXISTS cost_conversion_rate numeric;

ALTER TABLE public.suppliers
  ADD CONSTRAINT suppliers_cost_conversion_rate_positive
  CHECK (cost_conversion_rate IS NULL OR cost_conversion_rate > 0);

COMMENT ON COLUMN public.suppliers.cost_conversion_rate IS
  'Supplier currency units per 1 USD. Required before importing a non-USD supplier catalogue.';