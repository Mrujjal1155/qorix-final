-- PREVIEW ONLY — read-only. This file changes nothing and is not a migration.
--
-- Lists supplier products that the old sync rule left stuck:
--   switched off + stock 0 + no longer listed on the supplier catalogue row.
-- Deliberately excluded (these were not caused by the old rule):
--   * products that are off but still carry stock  (the owner switched them off)
--   * products of a disabled supplier
--   * reseller-owned products
--   * products whose supplier item was rejected in the review queue
--
-- `auto_off_evidence` = true when the dashboard recorded the automatic
-- "removed from their API — switched off" notice for the product; rows without
-- that evidence may have been switched off by hand after selling out, so
-- review them before any repair.
--
-- Run:  psql "$DATABASE_URL" -f db/2026-12-16_stuck_supplier_products_preview.sql
BEGIN TRANSACTION READ ONLY;

SELECT
  p.id                                   AS product_id,
  p.name                                 AS product_name,
  s.key                                  AS supplier_key,
  s.name                                 AS supplier_name,
  p.supplier_external_id,
  p.price,
  p.updated_at                           AS product_updated_at,
  sp.id                                  AS supplier_row_id,
  sp.external_id                         AS supplier_row_external_id,
  sp.stock                               AS supplier_row_stock,
  sp.last_synced_at                      AS supplier_row_last_synced_at,
  EXISTS (
    SELECT 1 FROM public.visibility_alerts va
    WHERE va.product_id = p.id AND va.surface = 'supplier_removed'
  )                                      AS auto_off_evidence,
  (SELECT max(va.created_at) FROM public.visibility_alerts va
    WHERE va.product_id = p.id AND va.surface = 'supplier_removed') AS auto_off_at
FROM public.products p
JOIN public.suppliers s ON s.id = p.supplier_id
-- the catalogue row that used to carry the listing (kept its product link, lost is_listed)
LEFT JOIN LATERAL (
  SELECT r.* FROM public.supplier_products r
  WHERE r.supplier_id = p.supplier_id
    AND (r.product_id = p.id OR r.external_id = p.supplier_external_id)
  ORDER BY (r.product_id = p.id) DESC NULLS LAST, r.last_synced_at DESC NULLS LAST
  LIMIT 1
) sp ON true
WHERE p.is_active = false
  AND coalesce(p.supplier_stock, 0) = 0
  AND p.owner_reseller_id IS NULL
  AND s.is_enabled = true
  -- unlinked: no catalogue row still lists this product
  AND NOT EXISTS (
    SELECT 1 FROM public.supplier_products l
    WHERE l.product_id = p.id AND l.is_listed = true
  )
  AND NOT EXISTS (
    SELECT 1 FROM public.supplier_review_queue q
    WHERE q.status = 'rejected'
      AND (q.product_id = p.id
           OR (q.supplier_id = p.supplier_id AND q.external_id = p.supplier_external_id))
  )
ORDER BY auto_off_evidence DESC, s.name, p.name;

ROLLBACK;
