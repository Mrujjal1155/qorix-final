import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import {
  listSupplierProducts,
  listSuppliers,
  saveSupplier,
  syncSupplier,
  testSupplier,
  supplierSyncHealth,
  updateSupplierProduct,
  configureSupplierWebhook,
} from "@/lib/supplier.functions";
import {
  getCatalogue,
  listBotProducts,
  normalizeFeatured,
  setFeaturedRank,
  listReviewQueue,
  decideReviewItems,
  countReviewQueue,
} from "@/lib/admin.functions";
import { AdminShell, money } from "@/components/AdminShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";

export const Route = createFileRoute("/admin/suppliers")({
  head: () => ({
    meta: [
      { title: "Supplier APIs — Shop Bot Admin" },
      {
        name: "description",
        content: "Sync external reseller API catalogues, set your markup and list products in the bot and website.",
      },
      { property: "og:title", content: "Supplier APIs — Shop Bot Admin" },
      { property: "og:description", content: "External API catalogue, markup and auto-listing controls." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SuppliersPage,
});

function SuppliersPage() {
  const qc = useQueryClient();
  const fetchSuppliers = useServerFn(listSuppliers);
  const fetchProducts = useServerFn(listSupplierProducts);
  const fetchCatalogue = useServerFn(getCatalogue);
  const save = useServerFn(saveSupplier);
  const test = useServerFn(testSupplier);
  const sync = useServerFn(syncSupplier);
  const update = useServerFn(updateSupplierProduct);
  const setupWebhook = useServerFn(configureSupplierWebhook);

  const { data: suppliers } = useQuery({ queryKey: ["suppliers"], queryFn: () => fetchSuppliers() });
  const [active, setActive] = useState<string>("");
  const supplierId = active || (suppliers?.[0]?.id ?? "");
  const supplier = (suppliers ?? []).find((s: any) => s.id === supplierId);

  const { data: rows } = useQuery({
    queryKey: ["supplier-products", supplierId],
    queryFn: () => fetchProducts({ data: { supplier_id: supplierId } }),
    enabled: Boolean(supplierId),
  });
  const { data: catalogue } = useQuery({ queryKey: ["catalogue"], queryFn: () => fetchCatalogue() });

  const [view, setView] = useState<"suppliers" | "review" | "bot">("suppliers");
  const fetchPendingReview = useServerFn(countReviewQueue);
  const { data: pendingReview } = useQuery({
    queryKey: ["review-queue-count"],
    queryFn: () => fetchPendingReview(),
    refetchInterval: 60000,
  });
  const [query, setQuery] = useState("");
  const [stockFilter, setStockFilter] = useState<"all" | "in" | "out">("all");
  const [busy, setBusy] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const [keyDraft, setKeyDraft] = useState("");
  const [baseDraft, setBaseDraft] = useState("");

  const [nameFor, setNameFor] = useState("");
  if (supplier && nameFor !== supplier.id) {
    setNameFor(supplier.id);
    setNameDraft(supplier.name ?? "");
    setBaseDraft(supplier.base_url ?? "");
    setKeyDraft("");
  }



  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["suppliers"] });
    qc.invalidateQueries({ queryKey: ["supplier-products"] });
  };

  const rowMut = useMutation({
    mutationFn: (vars: any) => update({ data: vars }),
    onSuccess: () => {
      refresh();
      toast.success("Saved");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  async function onTest() {
    setBusy(true);
    try {
      const r = await test({ data: { id: supplierId } });
      r.ok ? toast.success(r.message) : toast.error(r.message);
    } finally {
      setBusy(false);
    }
  }

  async function onSync() {
    setBusy(true);
    try {
      const r = await sync({ data: { id: supplierId } });
      r.ok ? toast.success(r.message) : toast.error(r.message);
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Sync failed");
    } finally {
      setBusy(false);
    }
  }

  async function onRealtime() {
    setBusy(true);
    try {
      const r = await setupWebhook({ data: { id: supplierId, origin: window.location.origin } });
      r.ok ? toast.success(r.message) : toast.error(r.message);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Realtime setup failed");
    } finally {
      setBusy(false);
    }
  }

  const filtered = (rows ?? []).filter((r: any) => {
    if (query && !r.name.toLowerCase().includes(query.trim().toLowerCase())) return false;
    if (stockFilter === "in" && r.stock <= 0) return false;
    if (stockFilter === "out" && r.stock > 0) return false;
    return true;
  });


  return (
    <AdminShell title="Supplier APIs" subtitle="External catalogues, your markup, automatic delivery">
      <div className="mb-4 flex w-fit rounded-lg border border-border bg-background p-1">
        {(["suppliers", "review", "bot"] as const).map((key) => (
          <button
            key={key}
            onClick={() => setView(key)}
            className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
              view === key ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {key === "suppliers" ? "Supplier catalogue" : key === "review" ? "New products" : "My bot · all products"}
            {key === "review" && (pendingReview?.count ?? 0) > 0 ? (
              <span className="ml-2 rounded-full bg-destructive px-1.5 py-0.5 text-[11px] font-semibold text-destructive-foreground">
                {pendingReview?.count}
              </span>
            ) : null}
          </button>
        ))}
      </div>

      {view === "review" && <ReviewQueuePanel />}



      {view === "suppliers" && (
        <>
      <SyncHealthCard />

      <Card className="mb-4">
        <CardHeader>
          <CardTitle>Connections</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {suppliers && suppliers.length === 0 && (
            <div className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">
              No supplier found. Run <code>db/2026-08-30_suppliers.sql</code> once in your Supabase SQL
              editor, then reload this page.
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            {(suppliers ?? []).map((s: any) => (
              <Button
                key={s.id}
                size="sm"
                variant={s.id === supplierId ? "default" : "outline"}
                onClick={() => setActive(s.id)}
              >
                {s.name}
                {!s.is_enabled && <span className="ml-2 text-xs">(off)</span>}
              </Button>
            ))}
          </div>

          {supplier && (
            <div key={supplier.id} className="grid gap-3 sm:grid-cols-4">
              <div className="space-y-1">
                <Label>Display name (shows everywhere)</Label>
                <div className="flex gap-2">
                  <Input
                    value={nameDraft}
                    onChange={(e) => setNameDraft(e.target.value)}
                    placeholder="e.g. Qamify"
                  />
                  <Button
                    variant="secondary"
                    disabled={!nameDraft.trim() || nameDraft.trim() === supplier.name}
                    onClick={async () => {
                      try {
                        await save({ data: { id: supplier.id, name: nameDraft.trim() } });
                        refresh();
                        toast.success(`Supplier name saved as “${nameDraft.trim()}”`);
                      } catch (e) {
                        toast.error(e instanceof Error ? e.message : "Save failed");
                      }
                    }}
                  >
                    Save
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  This name is shown on orders, products and everywhere else.
                </p>
              </div>
              <div className="space-y-1">
                <Label>Default markup %</Label>
                <Input
                  type="number"
                  step="0.01"
                  defaultValue={supplier.markup_percent ?? 0}
                  onBlur={(e) =>
                    save({ data: { id: supplier.id, markup_percent: Number(e.target.value) } }).then(refresh)
                  }
                />
              </div>
              <div className="space-y-1">
                <Label>Default markup fixed ($)</Label>
                <Input
                  type="number"
                  step="0.01"
                  defaultValue={supplier.markup_fixed ?? 0}
                  onBlur={(e) =>
                    save({ data: { id: supplier.id, markup_fixed: Number(e.target.value) } }).then(refresh)
                  }
                />
              </div>
              {supplier.key === "techsellpro" && (
                <div className="space-y-1">
                  <Label>INR per 1 USD</Label>
                  <Input
                    type="number"
                    min="0.0001"
                    step="0.0001"
                    defaultValue={supplier.cost_conversion_rate ?? ""}
                    onBlur={async (e) => {
                      const value = e.target.value === "" ? null : Number(e.target.value);
                      if (value !== null && (!Number.isFinite(value) || value <= 0)) {
                        toast.error("Enter a positive INR-per-USD rate");
                        return;
                      }
                      try {
                        await save({ data: { id: supplier.id, cost_conversion_rate: value } });
                        refresh();
                        toast.success("Cost conversion rate saved");
                      } catch (error) {
                        toast.error(error instanceof Error ? error.message : "Save failed");
                      }
                    }}
                  />
                  <p className="text-xs text-muted-foreground">API prices are converted from INR to USD before markup.</p>
                </div>
              )}
              <div className="space-y-1">
                <Label>API key</Label>
                <div className="flex gap-2">
                  <Input
                    type="password"
                    value={keyDraft}
                    placeholder={supplier.api_key ? "•••••• (saved)" : "paste supplier API key"}
                    onChange={(e) => setKeyDraft(e.target.value)}
                  />
                  <Button
                    variant="secondary"
                    disabled={!keyDraft.trim()}
                    onClick={async () => {
                      try {
                        await save({ data: { id: supplier.id, api_key: keyDraft.trim() } });
                        setKeyDraft("");
                        refresh();
                        toast.success("API key saved");
                      } catch (e) {
                        toast.error(e instanceof Error ? e.message : "Save failed");
                      }
                    }}
                  >
                    Save
                  </Button>
                </div>
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label>API base URL</Label>
                <div className="flex gap-2">
                  <Input
                    value={baseDraft}
                    onChange={(e) => setBaseDraft(e.target.value)}
                    placeholder="https://panel.example.com"
                  />
                  <Button
                    variant="secondary"
                    disabled={!baseDraft.trim() || baseDraft.trim() === (supplier.base_url ?? "")}
                    onClick={async () => {
                      try {
                        await save({ data: { id: supplier.id, base_url: baseDraft.trim().replace(/\/+$/, "") } });
                        refresh();
                        toast.success("Base URL saved");
                      } catch (e) {
                        toast.error(e instanceof Error ? e.message : "Save failed");
                      }
                    }}
                  >
                    Save
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  Supplier panel address only, no /v1 or endpoint at the end.
                </p>
              </div>
              <div className="space-y-1">
                <Label>Connection</Label>
                <Button
                  variant={supplier.is_enabled ? "default" : "outline"}
                  className="w-full"
                  onClick={async () => {
                    try {
                      await save({ data: { id: supplier.id, is_enabled: !supplier.is_enabled } });
                      refresh();
                      toast.success(supplier.is_enabled ? "Supplier turned off" : "Supplier turned on");
                    } catch (e) {
                      toast.error(e instanceof Error ? e.message : "Save failed");
                    }
                  }}
                >
                  {supplier.is_enabled ? "On" : "Off"}
                </Button>
              </div>
              <div className="flex items-end gap-2">
                <Button variant="outline" disabled={busy} onClick={onTest}>
                  Test
                </Button>
                <Button variant="outline" disabled={busy} onClick={onRealtime}>
                  Realtime
                </Button>
                <Button disabled={busy} onClick={onSync}>
                  Sync catalogue
                </Button>
              </div>


              <p className="sm:col-span-4 text-xs text-muted-foreground">
                {supplier.last_status ?? "Not synced yet"}
                {supplier.last_synced_at ? ` · ${new Date(supplier.last_synced_at).toLocaleString()}` : ""}
                {" · API key: "}
                {supplier.api_key ? "saved in database" : "from secret"}
              </p>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle>Supplier catalogue ({filtered.length})</CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-lg border border-border bg-background p-1">
              {(["all", "in", "out"] as const).map((key) => (
                <button
                  key={key}
                  onClick={() => setStockFilter(key)}
                  className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                    stockFilter === key
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {key === "all" ? "All" : key === "in" ? "In stock" : "Out of stock"}
                </button>
              ))}
            </div>
            <Input
              className="max-w-44"
              placeholder="Search by name…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
        </CardHeader>

        <CardContent className="overflow-x-auto">
          <table className="w-full min-w-[52rem] text-sm">
            <thead className="text-left text-muted-foreground">
              <tr>
                <th className="py-2">Product</th>
                <th>API price</th>
                <th>Stock</th>
                <th>Markup %</th>
                <th>+ Fixed</th>
                <th>Fixed price</th>
                <th>Sell price</th>
                <th>Category</th>
                <th className="text-right">Listed</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((r: any) => (
                <tr key={r.id} className="border-t border-border align-middle">
                  <td className="max-w-[16rem] py-2">
                    <p className="truncate font-medium">{r.name}</p>
                    <p className="text-xs text-muted-foreground">#{r.external_id}</p>
                  </td>
                  <td>{money(r.cost_price)}</td>
                  <td>
                    <span
                      title={
                        r.stock <= 0
                          ? "Out of stock"
                          : r.stock < 10
                            ? "Low stock — restock soon"
                            : "Healthy stock"
                      }
                      className={`inline-flex min-w-9 items-center justify-center rounded-md border px-2 py-0.5 text-xs font-semibold tabular-nums ${
                        r.stock < 10
                          ? "border-destructive/40 bg-destructive/15 text-destructive"
                          : "border-success/45 bg-success/15 text-success"
                      }`}
                    >
                      {r.stock}
                    </span>
                  </td>


                  <td>
                    <Input
                      className="w-20"
                      type="number"
                      step="0.01"
                      defaultValue={r.markup_percent ?? ""}
                      placeholder="def"
                      onBlur={(e) =>
                        rowMut.mutate({
                          id: r.id,
                          markup_percent: e.target.value === "" ? null : Number(e.target.value),
                        })
                      }
                    />
                  </td>
                  <td>
                    <Input
                      className="w-20"
                      type="number"
                      step="0.01"
                      defaultValue={r.markup_fixed ?? ""}
                      placeholder="def"
                      onBlur={(e) =>
                        rowMut.mutate({
                          id: r.id,
                          markup_fixed: e.target.value === "" ? null : Number(e.target.value),
                        })
                      }
                    />
                  </td>
                  <td>
                    <Input
                      className="w-24"
                      type="number"
                      step="0.01"
                      defaultValue={r.price_override ?? ""}
                      placeholder="auto"
                      onBlur={(e) =>
                        rowMut.mutate({
                          id: r.id,
                          price_override: e.target.value === "" ? null : Number(e.target.value),
                        })
                      }
                    />
                  </td>
                  <td className="font-semibold">{money(r.sell_price)}</td>
                  <td>
                    <select
                      className="h-9 w-36 rounded-md border border-input bg-background px-2 text-sm"
                      defaultValue=""
                      onChange={(e) => rowMut.mutate({ id: r.id, category_id: e.target.value || null })}
                    >
                      <option value="">— keep —</option>
                      {(catalogue?.categories ?? []).map((c: any) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="text-right">
                    <Button
                      size="sm"
                      variant={r.is_listed ? "default" : "outline"}
                      onClick={() => rowMut.mutate({ id: r.id, is_listed: !r.is_listed })}
                    >
                      {r.is_listed ? "On" : "Off"}
                    </Button>
                  </td>
                </tr>
              ))}
              {!filtered.length && (
                <tr>
                  <td colSpan={9} className="py-6 text-center text-muted-foreground">
                    No products yet — press “Sync catalogue”.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </CardContent>
      </Card>
        </>
      )}

      {view === "bot" && <BotProductsPanel />}
    </AdminShell>
  );
}

/* ------------------------------------------------------------------------- */
/* Every product the bot sells (in-house + all suppliers) with pin ordering.  */

function BotProductsPanel() {
  const qc = useQueryClient();
  const fetchAll = useServerFn(listBotProducts);
  const setRank = useServerFn(setFeaturedRank);
  const renumber = useServerFn(normalizeFeatured);

  const { data: products } = useQuery({ queryKey: ["bot-products"], queryFn: () => fetchAll() });
  const [search, setSearch] = useState("");
  const [only, setOnly] = useState<"all" | "pinned" | "inhouse" | "supplier">("all");
  const [sourceFilter, setSourceFilter] = useState("all");

  const sources: string[] = Array.from(
    new Set(
      (products ?? [])
        .filter((p: any) => p.is_supplier)
        .map((p: any) => String(p.source ?? "")) as string[],
    ),
  )
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b));

  const refresh = () => qc.invalidateQueries({ queryKey: ["bot-products"] });

  const rankMut = useMutation({
    mutationFn: (vars: { id: string; featured_rank: number }) => setRank({ data: vars }),
    onSuccess: () => refresh(),
    onError: (e: Error) => toast.error(e.message),
  });

  const rows = (products ?? []).filter((p: any) => {
    if (search && !String(p.name).toLowerCase().includes(search.trim().toLowerCase())) return false;
    if (only === "pinned" && !(Number(p.featured_rank) > 0)) return false;
    if (only === "inhouse" && p.is_supplier) return false;
    if (only === "supplier" && !p.is_supplier) return false;
    if (sourceFilter !== "all" && String(p.source ?? "") !== sourceFilter) return false;
    return true;
  });
  const pinnedCount = (products ?? []).filter((p: any) => Number(p.featured_rank) > 0).length;
  const nextRank = pinnedCount + 1;

  return (
    <Card>
      <CardHeader className="flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle>My bot · all products ({rows.length})</CardTitle>
          <p className="mt-1 text-xs text-muted-foreground">
            When pinned, it appears at that position on the first page of the bot shop. 1 = first.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg border border-border bg-background p-1">
            {(["all", "pinned", "inhouse", "supplier"] as const).map((key) => (
              <button
                key={key}
                onClick={() => setOnly(key)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  only === key ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {key === "all" ? "All" : key === "pinned" ? `Pinned (${pinnedCount})` : key === "inhouse" ? "In-house" : "Supplier"}
              </button>
            ))}
          </div>
          <select
            className="h-9 rounded-md border border-input bg-background px-2 text-xs"
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value)}
          >
            <option value="all">All suppliers</option>
            {sources.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <Input
            className="max-w-44"
            placeholder="Search by name…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <Button
            variant="outline"
            size="sm"
            onClick={async () => {
              const r = await renumber({});
              refresh();
              toast.success(`Renumbered ${r.count} pinned products`);
            }}
          >
            Fix serials
          </Button>
        </div>
      </CardHeader>

      <CardContent className="overflow-x-auto">
        <table className="w-full min-w-[44rem] text-sm">
          <thead className="text-left text-muted-foreground">
            <tr>
              <th className="w-24 py-2">Serial</th>
              <th>Product</th>
              <th>Source</th>
              <th>Price</th>
              <th>Stock</th>
              <th className="text-right">Pinned</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p: any) => {
              const pinned = Number(p.featured_rank) > 0;
              return (
                <tr key={p.id} className="border-t border-border align-middle">
                  <td className="py-2">
                    <Input
                      className="w-20"
                      type="number"
                      min={0}
                      key={`${p.id}-${p.featured_rank}`}
                      defaultValue={pinned ? p.featured_rank : ""}
                      placeholder="—"
                      onBlur={(e) => {
                        const next = e.target.value === "" ? 0 : Number(e.target.value);
                        if (next !== Number(p.featured_rank)) rankMut.mutate({ id: p.id, featured_rank: next });
                      }}
                    />
                  </td>
                  <td className="max-w-[18rem]">
                    <p className="truncate font-medium">
                      {p.emoji ?? "📦"} {p.name}
                    </p>
                    {!p.is_active && <p className="text-xs text-muted-foreground">inactive</p>}
                  </td>
                  <td>
                    <Badge variant={p.is_supplier ? "secondary" : "outline"}>{p.source}</Badge>
                  </td>
                  <td>{money(p.price)}</td>
                  <td>
                    <span
                      className={`inline-flex min-w-9 items-center justify-center rounded-md border px-2 py-0.5 text-xs font-semibold tabular-nums ${
                        p.delivery_type === "manual"
                          ? "border-border bg-muted text-muted-foreground"
                          : p.stock < 10
                            ? "border-destructive/40 bg-destructive/15 text-destructive"
                            : "border-success/45 bg-success/15 text-success"
                      }`}
                    >
                      {p.delivery_type === "manual" ? "man" : p.stock}
                    </span>
                  </td>
                  <td className="text-right">
                    <Button
                      size="sm"
                      variant={pinned ? "default" : "outline"}
                      onClick={() =>
                        rankMut.mutate({ id: p.id, featured_rank: pinned ? 0 : nextRank })
                      }
                    >
                      {pinned ? "On" : "Off"}
                    </Button>
                  </td>
                </tr>
              );
            })}
            {!rows.length && (
              <tr>
                <td colSpan={6} className="py-6 text-center text-muted-foreground">
                  No products found.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}

/** Live health of the automatic supplier sync + Telegram alert queue. */
function SyncHealthCard() {
  const fetchHealth = useServerFn(supplierSyncHealth);
  const { data, isError } = useQuery({
    queryKey: ["supplier-sync-health", "server-clock"],
    queryFn: () => fetchHealth(),
    refetchInterval: 15_000,
  });
  const stats = (data as any)?.stats;
  const ago = (secs: number | null | undefined) => {
    if (isError) return "unavailable";
    if (secs === undefined) return "checking…";
    if (secs === null) return "never";
    return secs < 90 ? `${secs}s ago` : `${Math.round(secs / 60)}m ago`;
  };
  const stale = isError || data?.needsAttention === true;
  const healthLabel = isError ? "Status unavailable" : !data ? "Checking…" : stale ? "Needs attention" : "Healthy";

  return (
    <Card className="mb-4">
      <CardHeader className="flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <CardTitle>Auto-sync health</CardTitle>
        <Badge variant={stale ? "destructive" : "secondary"}>{healthLabel}</Badge>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <div className="grid gap-3 sm:grid-cols-4">
          <div>
            <div className="text-muted-foreground">Last run</div>
            <div className="font-medium">{ago(data?.lastRunSeconds)}</div>
          </div>
          <div>
            <div className="text-muted-foreground">Last clean run</div>
            <div className="font-medium">{ago(data?.lastSuccessSeconds)}</div>
          </div>
          <div>
            <div className="text-muted-foreground">Alerts waiting</div>
            <div className="font-medium">{data?.pending ?? 0}</div>
          </div>
          <div>
            <div className="text-muted-foreground">Products checked</div>
            <div className="font-medium">{stats?.checked ?? 0}</div>
          </div>
        </div>
        {stats && (
          <div className="text-muted-foreground">
            Last run: {stats.new_products ?? 0} new · {stats.restocks ?? 0} restock · {stats.price_changes ?? 0} price ·{" "}
            {stats.low_or_out ?? 0} low/out · {stats.telegram_sent ?? 0} alerts sent
            {stats.telegram_failed ? ` · ${stats.telegram_failed} failed` : ""}
          </div>
        )}
        {stats?.last_error && <div className="text-destructive">Last error: {String(stats.last_error)}</div>}
        {Boolean(data?.log?.length) && (
          <div className="space-y-1">
            {(data?.log ?? []).slice(0, 6).map((entry, i) => (
              <div key={i} className="flex flex-wrap gap-2 text-xs text-muted-foreground">
                <span>{new Date(entry.at).toLocaleTimeString()}</span>
                <span>{entry.kind}</span>
                <span className={entry.ok ? "text-foreground" : "text-destructive"}>
                  {entry.ok ? "delivered" : entry.error || "failed"}
                </span>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * New supplier items (alert list). Items arrive Off. The admin views each one
 * and flips the same On/Off switch used in Products and the Supplier catalogue.
 */
function ReviewQueuePanel() {
  const qc = useQueryClient();
  const fetchQueue = useServerFn(listReviewQueue);
  const decide = useServerFn(decideReviewItems);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [viewing, setViewing] = useState<any | null>(null);

  const { data: items } = useQuery({ queryKey: ["review-queue"], queryFn: () => fetchQueue({ data: {} }) });
  const rows: any[] = (items as any[]) ?? [];
  const allPicked = rows.length > 0 && picked.length === rows.length;

  const run = async (action: "on" | "off" | "seen", ids: string[]) => {
    if (!ids.length) return;
    setBusy(true);
    try {
      const res: any = await decide({ data: { ids, action } });
      if (action === "on") toast.success(`${res.approved} product turned on`);
      else if (action === "off") toast.success(`${res.turnedOff} product kept off`);
      else toast.success(`${res.seen} marked as seen`);
      if (res.failed?.length) toast.error(`${res.failed.length} item could not be turned on`);
      setPicked([]);
      setViewing(null);
      qc.invalidateQueries({ queryKey: ["review-queue"] });
      qc.invalidateQueries({ queryKey: ["review-queue-count"] });
      qc.invalidateQueries({ queryKey: ["supplier-products"] });
    } catch (e: any) {
      toast.error(e?.message ?? "Action failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">
          New supplier products {rows.length ? <Badge variant="secondary">{rows.length}</Badge> : null}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <p className="mb-3 text-sm text-muted-foreground">
          New supplier items arrive here switched Off. View an item, then turn it On to show it in the bot, website
          and API. This switch is the same one used in Products and the Supplier catalogue.
        </p>

        <div className="mb-3 flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={allPicked}
              onChange={(e) => setPicked(e.target.checked ? rows.map((r) => r.id) : [])}
            />
            Select all
          </label>
          <Button size="sm" disabled={busy || !picked.length} onClick={() => run("on", picked)}>
            Turn on selected
          </Button>
          <Button size="sm" variant="outline" disabled={busy || !picked.length} onClick={() => run("seen", picked)}>
            Mark selected as seen
          </Button>
        </div>

        {!rows.length ? (
          <p className="py-6 text-center text-sm text-muted-foreground">No new supplier products.</p>
        ) : (
          <div className="space-y-2">
            {rows.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-border p-3 text-sm">
                <input
                  type="checkbox"
                  checked={picked.includes(r.id)}
                  onChange={(e) =>
                    setPicked((prev) => (e.target.checked ? [...prev, r.id] : prev.filter((x) => x !== r.id)))
                  }
                />
                <div className="min-w-[220px] flex-1">
                  <div className="font-medium">{r.name || r.external_id}</div>
                  <div className="text-xs text-muted-foreground">
                    {r.supplier_name} · {new Date(r.created_at).toLocaleString()}
                  </div>
                </div>
                <div className="text-xs text-muted-foreground">
                  cost {money(Number(r.cost_price ?? 0))} · sell {money(Number(r.price ?? 0))} · stock {r.stock ?? 0}
                </div>
                <div className="ml-auto flex items-center gap-3">
                  <Button size="sm" variant="outline" onClick={() => setViewing(r)}>
                    View
                  </Button>
                  <div className="flex items-center gap-2">
                    <Switch
                      checked={Boolean(r.is_listed)}
                      disabled={busy || !r.available}
                      onCheckedChange={(v) => run(v ? "on" : "off", [r.id])}
                      aria-label="On / Off"
                    />
                    <span className="w-7 text-xs text-muted-foreground">{r.is_listed ? "On" : "Off"}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>

      <Dialog open={!!viewing} onOpenChange={(o) => !o && setViewing(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{viewing?.name || viewing?.external_id}</DialogTitle>
          </DialogHeader>
          {viewing && (
            <div className="space-y-3 text-sm">
              {viewing.image_url ? (
                <img
                  src={viewing.image_url}
                  alt={viewing.name ?? "Product"}
                  className="max-h-48 w-full rounded-md object-contain"
                />
              ) : null}
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>Supplier: <span className="font-medium">{viewing.supplier_name}</span></div>
                <div>Stock: <span className="font-medium">{viewing.stock ?? 0}</span></div>
                <div>Cost: <span className="font-medium">{money(Number(viewing.cost_price ?? 0))}</span></div>
                <div>Sell price: <span className="font-medium">{money(Number(viewing.price ?? 0))}</span></div>
                {viewing.delivery_time ? (
                  <div className="col-span-2">Delivery: <span className="font-medium">{viewing.delivery_time}</span></div>
                ) : null}
              </div>
              {viewing.description ? (
                <div className="max-h-56 overflow-y-auto whitespace-pre-wrap rounded-md border border-border p-2 text-xs text-muted-foreground">
                  {viewing.description}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">No description from the supplier.</p>
              )}
              {!viewing.available ? (
                <p className="text-xs text-destructive">The supplier no longer lists this item, so it cannot be turned on.</p>
              ) : null}
              <div className="flex justify-end gap-2 pt-2">
                <Button variant="outline" disabled={busy} onClick={() => run("seen", [viewing.id])}>
                  Keep off
                </Button>
                <Button disabled={busy || !viewing.available} onClick={() => run("on", [viewing.id])}>
                  Turn on
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </Card>
  );
}
