import { BybitPayWarning } from "@/components/BybitPayWarning";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Bitcoin,
  CheckCircle2,
  Coins,
  Copy,
  CreditCard,
  Send,
  ShieldCheck,
  Wallet,
} from "lucide-react";

import { getStoreProduct, getStorePayInfo, getProductBulkTiers, placeWebsiteOrder, placeConnectedWebsiteOrder } from "@/lib/shop.functions";
import { bulkUnitFromRows } from "@/lib/bulk-discount";
import { getWebWallet, purchaseWithWebWallet } from "@/lib/web-wallet.functions";
import { canPayCheckoutWallet } from "@/lib/wallet-checkout";
import { supabase } from "@/integrations/supabase/client";
import { getEpsStatus, startEpsCheckout, startConnectedEpsCheckout } from "@/lib/eps.functions";
import { getOxapayStatus, startOxapayCheckout, startConnectedOxapayCheckout } from "@/lib/oxapay.functions";
import { StoreShell, priceTag } from "@/components/StoreShell";
import { CategoryIcon } from "@/components/CategoryIcon";
import { useMobileTemplate } from "@/components/mobile/BotFrame";
import { BotCheckout } from "@/components/mobile/BotCheckout";
import { Landmark } from "lucide-react";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { usePrefs } from "@/lib/prefs";
import { productionUrlFor } from "@/lib/site-url";
import { brandFallbackOnError, hideOnError } from "@/components/SmartImage";
import binancePaymentIcon from "@/assets/binance-payment-icon.png";
import oxapayPaymentIcon from "@/assets/oxapay-payment-icon.png";

const STEPS = ["details", "pay", "confirm"] as const;
type Step = (typeof STEPS)[number];

export const Route = createFileRoute("/checkout")({
  head: () => ({
    meta: [
      { title: "Checkout — QORIX Store" },
      {
        name: "description",
        content: "Step-by-step secure checkout: enter your details, pay with Binance Pay or USDT, then confirm your order.",
      },
      { property: "og:title", content: "Checkout — QORIX Store" },
      { property: "og:description", content: "Step-by-step secure crypto checkout for premium digital products." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex,follow" },
      { property: "og:url", content: productionUrlFor("/checkout") },
    ],
    links: [{ rel: "canonical", href: productionUrlFor("/checkout") }],
  }),
  validateSearch: (search: Record<string, unknown>) => ({
    id: String(search["id"] ?? ""),
    qty: Math.max(1, Math.min(100000, Math.floor(Number(search["qty"] ?? 1) || 1))),
    step: (STEPS.includes(search["step"] as Step) ? (search["step"] as Step) : "details") as Step,
  }),
  component: CheckoutPage,
});

const METHODS = [
  { id: "binance", label: "Binance Pay", key: "binance_pay_id", icon: CreditCard, hint: "Pay ID transfer" },
  { id: "bybit", label: "Bybit Pay", key: "bybit_uid", icon: Wallet, hint: "Bybit UID · USDT internal transfer" },
  { id: "chain_bep20", label: "USDT · BEP20 Wallet", key: "chain_bep20_address", icon: Coins, hint: "Self-custody · BNB Smart Chain" },
  { id: "chain_trc20", label: "USDT · TRC20 Wallet", key: "chain_trc20_address", icon: Bitcoin, hint: "Self-custody · TRON" },
  { id: "usdt_bep20", label: "USDT · BEP-20", key: "usdt_bep20_address", icon: Coins, hint: "BNB Smart Chain" },
  { id: "usdt_trc20", label: "USDT · TRC-20", key: "usdt_trc20_address", icon: Bitcoin, hint: "Tron network" },
] as const;

const EPS_METHOD = {
  id: "eps",
  label: "bKash · Nagad · Rocket · Card",
  hint: "Instant — EPS secure gateway",
} as const;

function CheckoutPage() {
  const { id, qty, step } = Route.useSearch();
  const navigate = useNavigate();
  const fetchProduct = useServerFn(getStoreProduct);
  const fetchPay = useServerFn(getStorePayInfo);
  const submit = useServerFn(placeWebsiteOrder);
  const submitConnected = useServerFn(placeConnectedWebsiteOrder);
  const fetchWallet = useServerFn(getWebWallet);
  const purchaseWallet = useServerFn(purchaseWithWebWallet);
  const qc = useQueryClient();
  const [walletRequest, setWalletRequest] = useState("");
  useEffect(() => {
    const key = `wallet-checkout:${id}:${qty}`;
    const request = sessionStorage.getItem(key) || crypto.randomUUID();
    sessionStorage.setItem(key, request); setWalletRequest(request);
  }, [id, qty]);
  const fetchEps = useServerFn(getEpsStatus);
  const startEps = useServerFn(startEpsCheckout);
  const fetchOxa = useServerFn(getOxapayStatus);
  const startOxa = useServerFn(startOxapayCheckout);
  const startConnectedEps = useServerFn(startConnectedEpsCheckout);
  const startConnectedOxa = useServerFn(startConnectedOxapayCheckout);
  const { money, usd, currency } = usePrefs();
  const mobile = useMobileTemplate();

  const { data: product } = useQuery({
    queryKey: ["store-product", id],
    queryFn: () => fetchProduct({ data: { id } }),
    enabled: !!id,
  });
  const { data: pay } = useQuery({ queryKey: ["store-pay"], queryFn: () => fetchPay() });
  const { data: eps } = useQuery({ queryKey: ["eps-status"], queryFn: () => fetchEps() });
  const { data: oxa } = useQuery({ queryKey: ["oxapay-status"], queryFn: () => fetchOxa() });

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [picked, setMethod] = useState<string>("binance");
  const [txid, setTxid] = useState("");
  // Details this product needs from the buyer (for example an email or a code).
  const [buyerInputs, setBuyerInputs] = useState<Record<string, string>>({});

  const visibleMethods = METHODS.filter((m) =>
    m.id.startsWith("chain_") ? Boolean(pay?.[m.key]) : m.id === "bybit" ? Boolean(pay?.["bybit_uid"]) : m.id === "binance" ? pay?.["enable_payid"] !== "0" : pay?.["enable_crypto"] !== "0",
  );
  const method =
    picked === "eps" || (picked === "oxapay" && oxa?.enabled) || visibleMethods.some((m) => m.id === picked)
      ? picked
      : (visibleMethods[0]?.id ?? (eps?.enabled ? "eps" : picked));
  const fetchBulk = useServerFn(getProductBulkTiers);
  const { data: bulk } = useQuery({
    queryKey: ["product-bulk-tiers", id],
    queryFn: () => fetchBulk({ data: { id } }),
    enabled: !!id,
    staleTime: 60_000,
  });
  // Same bulk discount as the bot; the server re-checks it before saving the order.
  const unitPrice = bulkUnitFromRows((bulk?.rows ?? []) as any[], qty, Number(product?.price ?? 0));
  const total = Math.round(unitPrice * qty * 100) / 100;
  const isEps = method === "eps";
  const isOxa = method === "oxapay";
  const cryptoMethod = METHODS.find((m) => m.id === method);
  const address = cryptoMethod ? (pay?.[cryptoMethod.key] ?? "") : "";
  const botUser = pay?.["bot_username"] ?? "";
  const epsTotalBdt = Math.round(total * Number(eps?.rate ?? 0) * 100) / 100;

  const go = (next: Step) => void navigate({ to: "/checkout", search: { id, qty, step: next } });

  useEffect(() => {
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  }, [step]);

  // Telegram-connected buyers (signed in + linked bot account) skip the name/email form, like the bot.
  const { data: tgLink, isPending: checkingConnection, isError: connectionError } = useQuery({
    queryKey: ["checkout-tg-link"],
    queryFn: async () => {
      const { data: s } = await supabase.auth.getSession();
      if (!s.session) return { linked: false as const };
      return await fetchWallet();
    },
    staleTime: 60_000,
  });
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange(() => { void qc.invalidateQueries({ queryKey: ["checkout-tg-link"] }); });
    return () => data.subscription.unsubscribe();
  }, [qc]);
  const connected = Boolean(tgLink?.linked);
  const webWallet = tgLink && !tgLink.linked && "web" in tgLink ? tgLink.web : null;
  const hasWallet = connected || Boolean(webWallet);
  const walletBalance = tgLink?.linked ? tgLink.balance : (webWallet?.balance ?? 0);
  const walletAllowed = canPayCheckoutWallet(hasWallet, tgLink?.linked ? tgLink.banned : Boolean(webWallet?.banned), walletBalance, total);
  const inputFields = product?.customer_input_fields ?? [];
  const inputsReady = inputFields.every((field) => !field.required || Boolean(buyerInputs[field.key]?.trim()));
  const walletMut = useMutation({
    mutationFn: () => purchaseWallet({ data: { product_id: id, quantity: qty, request_id: walletRequest, expected_total: Math.round(total * 100) / 100, customer_inputs: buyerInputs } }),
    onSuccess: (r) => {
      sessionStorage.removeItem(`wallet-checkout:${id}:${qty}`);
      void qc.invalidateQueries({ queryKey: ["checkout-tg-link"] });
      void qc.invalidateQueries({ queryKey: ["web-wallet"] });
      toast.success(`Order #${r.order_no} placed`);
      void navigate({ to: "/order/confirmation", search: { order: String(r.order_no), email: r.email, t: r.token } });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  // USDT by unique amount (admin switch): the order is placed first, then the buyer is shown what to send.
  const byAmount = pay?.["chain_fingerprint"] === "1" && method.startsWith("chain_");
  const mut = useMutation({
    mutationFn: async () => {
      const reference = byAmount ? "" : txid;
      if (connected) {
        return submitConnected({ data: { product_id: id, quantity: qty, payment_method: method, txid: reference, customer_inputs: buyerInputs } });
      }
      const r = await submit({
        data: { product_id: id, quantity: qty, customer_name: name, customer_email: email, payment_method: method, txid: reference, customer_inputs: buyerInputs },
      });
      return { ...r, email };
    },
    onSuccess: (r) => {
      toast.success(`Order #${r.order_no} placed`);
      void navigate({ to: "/order/confirmation", search: { order: String(r.order_no), email: r.email, t: r.token } });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  // EPS hosted checkout: we create the order, then hand the buyer to the
  // gateway where they choose bKash / Nagad / Rocket / card.
  const epsMut = useMutation({
    mutationFn: () =>
      (connected ? startConnectedEps : startEps)({ data: { product_id: id, quantity: qty, customer_name: name, customer_email: email, customer_phone: phone, customer_inputs: buyerInputs } }),
    onSuccess: (r) => {
      if (typeof window !== "undefined") window.location.href = r.url;
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const oxaMut = useMutation({
    mutationFn: () =>
      (connected ? startConnectedOxa : startOxa)({ data: { product_id: id, quantity: qty, customer_name: name, customer_email: email, customer_inputs: buyerInputs } }),
    onSuccess: (r) => {
      if (typeof window !== "undefined") window.location.href = r.url;
    },
    onError: (e: Error) => toast.error(e.message),
  });

  function copy(v: string) {
    navigator.clipboard.writeText(v);
    toast.success("Copied");
  }

  if (!id) {
    return (
      <StoreShell>
        <section className="mx-auto max-w-3xl px-4 py-16 text-center">
          <h1 className="text-2xl font-bold">Nothing to check out</h1>
          <p className="mt-2 text-sm text-muted-foreground">Pick a product first, then continue to checkout.</p>
          <Button asChild className="mt-6 rounded-xl">
            <Link to="/store">Browse products</Link>
          </Button>
        </section>
      </StoreShell>
    );
  }

  const stepIndex = STEPS.indexOf(step);

  if (mobile) {
    const botMethods = [
      ...visibleMethods.map((m) => ({ id: m.id, label: m.label, icon: m.icon, img: m.id === "binance" ? binancePaymentIcon : undefined, address: pay?.[m.key] ?? "" })),
      ...(oxa?.enabled ? [{ id: "oxapay", label: "Any Crypto · BTC, LTC, USDT", img: oxapayPaymentIcon }] : []),
      ...(eps?.enabled ? [{ id: "eps", label: "bKash · Nagad · Rocket & more", icon: Landmark }] : []),
    ];
    return (
      <BotCheckout
        key={`${id}:${step}`} initialStage={step === "pay" ? "methods" : "summary"}
        productId={id} productName={product?.name ?? "Loading…"} productImg={product?.image_url ?? undefined}
        unit={unitPrice} qty={qty} total={total} money={money}
        methods={botMethods} method={method} setMethod={setMethod}
        name={name} setName={setName} email={email} setEmail={setEmail} phone={phone} setPhone={setPhone}
        txid={txid} setTxid={setTxid} byAmount={byAmount} botUser={botUser} epsBdt={epsTotalBdt} connected={connected}
        placing={mut.isPending} redirecting={epsMut.isPending || oxaMut.isPending} checkingConnection={checkingConnection} connectionError={connectionError}
        walletVisible={hasWallet} walletBalance={walletBalance} walletAllowed={walletAllowed && Boolean(walletRequest)} walletBusy={walletMut.isPending} onWallet={() => walletMut.mutate()}
        onPlace={() => product && mut.mutate()} onEps={() => epsMut.mutate()} onOxa={() => oxaMut.mutate()}
      />
    );
  }

  return (
    <StoreShell>
      <section className="mx-auto max-w-3xl px-4 py-8">
        <Link
          to="/store/$id"
          params={{ id }}
          search={{ buy: false }}
          className="inline-flex items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" /> Back to product
        </Link>

        <Card className="mt-6 overflow-hidden glass-panel">
          <CardHeader className="border-b border-border/60 bg-primary/5">
            <CardTitle className="flex flex-wrap items-center justify-between gap-3">
              <span className="inline-flex items-center gap-2">
                <Wallet className="h-5 w-5 text-primary" /> Secure Crypto Checkout
              </span>
              <span className="text-primary">{priceTag(total)}</span>
            </CardTitle>
            <div className="mt-4 flex items-center gap-2">
              {["Details", "Pay", "Confirm"].map((s, i) => {
                const active = stepIndex >= i;
                return (
                  <div key={s} className="flex flex-1 items-center gap-2">
                    <span
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                        active ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"
                      }`}
                    >
                      {i + 1}
                    </span>
                    <span className={`text-xs font-medium ${active ? "text-foreground" : "text-muted-foreground"}`}>{s}</span>
                    {i < 2 && <span className={`h-px flex-1 ${stepIndex > i ? "bg-primary" : "bg-border"}`} />}
                  </div>
                );
              })}
            </div>
          </CardHeader>

          <CardContent className="pt-6">
            {/* Order summary — visible on every step */}
            <div className="mb-6 flex items-center gap-3 rounded-2xl border border-border bg-card p-3">
              {product?.image_url ? (
                <img
                  src={product.image_url}
                  alt={product.name}
                  onError={brandFallbackOnError}
                  className="h-14 w-14 rounded-xl object-cover"
                />
              ) : (
                <span className="flex h-14 w-14 items-center justify-center rounded-xl bg-secondary text-primary">
                  <CategoryIcon name={product?.name ?? null} className="h-7 w-7" />
                </span>
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{product?.name ?? "Loading…"}</p>
                <p className="text-xs text-muted-foreground">
                  Quantity: {qty} · {product?.delivery_type === "auto" ? "Automatic delivery" : "Manual delivery"}
                </p>
              </div>
              <div className="text-right">
                <p className="text-base font-extrabold text-primary">{money(total)}</p>
                {currency !== "USD" ? <p className="text-[11px] text-muted-foreground">≈ {usd(total)} USD</p> : null}
              </div>
            </div>

            {step === "details" && (
              <div className="grid gap-4 md:grid-cols-2">
                {inputFields.length > 0 && (
                  <div className="space-y-3 rounded-lg border border-border bg-muted/40 p-3 md:col-span-2">
                    <p className="text-sm font-semibold">Details needed for this order</p>
                    <p className="text-xs text-muted-foreground">This product is set up on your own account, so please enter these carefully before paying.</p>
                    {inputFields.map((field) => (
                      <div key={field.key} className="space-y-1">
                        <Label htmlFor={`buyer-input-${field.key}`}>{field.label}{field.required ? " *" : " (optional)"}</Label>
                        <Input
                          id={`buyer-input-${field.key}`}
                          type={field.type === "email" ? "email" : field.type === "phone" ? "tel" : "text"}
                          maxLength={254}
                          value={buyerInputs[field.key] ?? ""}
                          onChange={(e) => setBuyerInputs((prev) => ({ ...prev, [field.key]: e.target.value }))}
                        />
                      </div>
                    ))}
                  </div>
                )}
                {hasWallet && <Button className="md:col-span-2" disabled={!inputsReady || !walletAllowed || !walletRequest || walletMut.isPending} onClick={() => walletMut.mutate()}><Wallet className="h-4 w-4" /> {walletMut.isPending ? "Purchasing…" : `Pay with Wallet · ${money(walletBalance)}`}</Button>}
                {!connected && !checkingConnection && !connectionError && <><div className="space-y-1">
                  <Label>Your name</Label>
                  <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="John Doe" />
                </div>
                <div className="space-y-1">
                  <Label>Email (delivery + tracking)</Label>
                  <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@mail.com" />
                </div></>}
                {(checkingConnection || connectionError) && <p className="md:col-span-2 text-sm text-muted-foreground">{checkingConnection ? "Checking account…" : "Account check failed. Please refresh."}</p>}
                <div className="space-y-2 md:col-span-2">
                  <Label>Payment method</Label>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {visibleMethods.map((m) => {
                      const on = method === m.id;
                      return (
                        <Button
                          key={m.id}
                          type="button"
                          variant="outline"
                          aria-pressed={on}
                          onClick={() => setMethod(m.id)}
                          className={`h-auto min-h-24 justify-start gap-4 whitespace-normal rounded-2xl border p-4 text-left transition-colors ${
                            on ? "border-primary bg-primary/10 card-glow" : "border-border bg-card"
                          }`}
                        >
                          {m.id === "binance" ? (
                            <img src={binancePaymentIcon} alt="" className="h-14 w-14 shrink-0 object-contain" />
                          ) : (
                            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
                              <m.icon className="h-5 w-5" />
                            </span>
                          )}
                          <span className="min-w-0 flex-1">
                            <span className="block text-sm font-semibold text-foreground">{m.label}</span>
                            <span className="mt-1 block text-xs font-normal text-muted-foreground">{m.hint}</span>
                          </span>
                          <ArrowRight className="shrink-0 text-muted-foreground" />
                        </Button>
                      );
                    })}
                    {oxa?.enabled ? (
                      <Button
                        type="button"
                        variant="outline"
                        aria-pressed={isOxa}
                        onClick={() => setMethod("oxapay")}
                        className={`h-auto min-h-24 justify-start gap-4 whitespace-normal rounded-2xl border p-4 text-left transition-colors ${
                          isOxa ? "border-primary bg-primary/10 card-glow" : "border-border bg-card"
                        }`}
                      >
                        <img src={oxapayPaymentIcon} alt="" className="h-14 w-14 shrink-0 object-contain" />
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-semibold text-foreground">Crypto · OxaPay</span>
                          <span className="mt-1 block text-xs font-normal text-muted-foreground">USDT, BTC, LTC & more — auto confirm</span>
                        </span>
                        <ArrowRight className="shrink-0 text-muted-foreground" />
                      </Button>
                    ) : null}
                    {eps?.enabled ? (
                      <button
                        type="button"
                        onClick={() => setMethod(EPS_METHOD.id)}
                        className={`rounded-2xl border p-3 text-left transition-all hover:-translate-y-0.5 sm:col-span-2 ${
                          isEps ? "border-primary bg-primary/10 card-glow" : "border-border bg-card"
                        }`}
                      >
                        <img
                          src="/footer-pay-eps-light.png"
                          onError={hideOnError}
                          alt="Pay with bKash, Nagad, Rocket, Card and more via EPS"
                          className="h-auto w-full rounded-xl object-contain"
                          loading="lazy"
                          decoding="async"
                        />
                        <p className="mt-2 text-xs text-muted-foreground">
                          {EPS_METHOD.hint}
                          {epsTotalBdt > 0 ? ` · pay ৳${epsTotalBdt.toFixed(2)}` : ""}
                        </p>
                      </button>
                    ) : null}
                  </div>
                </div>

                {isEps ? (
                  <div className="space-y-1 md:col-span-2">
                    <Label>Mobile number</Label>
                    <Input
                      inputMode="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="01XXXXXXXXX"
                    />
                    <p className="text-xs text-muted-foreground">
                      Needed by the payment gateway for bKash / Nagad / Rocket and card payments.
                    </p>
                  </div>
                ) : null}

                {isOxa ? (
                  <Button
                    className="md:col-span-2"
                    disabled={!inputsReady || checkingConnection || connectionError || (!connected && (!name.trim() || !email.trim())) || oxaMut.isPending}
                    onClick={() => oxaMut.mutate()}
                  >
                    {oxaMut.isPending ? "Opening secure payment…" : `Pay ${priceTag(total)} with crypto`}{" "}
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                ) : isEps ? (
                  <Button
                    className="md:col-span-2"
                    disabled={!inputsReady || checkingConnection || connectionError || (!connected && (!name.trim() || !email.trim())) || phone.replace(/\D/g, "").length < 11 || epsMut.isPending}
                    onClick={() => epsMut.mutate()}
                  >
                    {epsMut.isPending
                      ? "Opening secure payment…"
                      : `Pay ৳${epsTotalBdt.toFixed(2)} securely`}{" "}
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                ) : (
                  <Button className="md:col-span-2" disabled={!inputsReady || checkingConnection || connectionError || (!connected && (!name.trim() || !email.trim()))} onClick={() => go("pay")}>
                    Continue to payment <ArrowRight className="h-4 w-4" />
                  </Button>
                )}
              </div>
            )}

            {step === "pay" && byAmount && (
              <div className="space-y-4">
                <div className="rounded-2xl border border-primary/30 bg-primary/5 p-4">
                  <p className="text-xs uppercase tracking-widest text-muted-foreground">{cryptoMethod?.label ?? "USDT"}</p>
                  <p className="mt-2 text-sm">Place the order to get your <b>exact payment amount</b> and the receiving address. No TXID is needed — the payment is recognised by its amount.</p>
                  <p className="mt-2 text-xs text-muted-foreground">You then have 30 minutes to send it. An order that is not paid in time closes by itself.</p>
                </div>
                <div className="flex gap-3">
                  <Button variant="outline" onClick={() => go("details")}>
                    <ArrowLeft className="h-4 w-4" /> Back
                  </Button>
                  <Button className="flex-1" disabled={!product || !inputsReady || mut.isPending} onClick={() => product && mut.mutate()}>
                    {mut.isPending ? "Preparing…" : "Place order & get payment amount"} <ArrowRight className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            )}

            {step === "pay" && !byAmount && (
              <div className="space-y-4">
                <div className="rounded-2xl border border-primary/30 bg-primary/5 p-4">
                  <p className="text-xs uppercase tracking-widest text-muted-foreground">Exact amount</p>
                  <button
                    className="mt-1 inline-flex items-center gap-2 text-3xl font-extrabold text-primary"
                    onClick={() => copy(total.toFixed(2))}
                  >
                    {total.toFixed(2)} USDT <Copy className="h-4 w-4" />
                  </button>
                </div>
                <div className="rounded-2xl border border-border bg-card p-4">
                  <p className="text-xs uppercase tracking-widest text-muted-foreground">
                    Send to · {cryptoMethod?.label ?? "Payment"}
                  </p>
                  <button
                    className="mt-2 block w-full break-all rounded-xl bg-muted/60 p-3 text-left font-mono text-xs hover:bg-muted"
                    onClick={() => address && copy(address)}
                  >
                    {address || "Not configured yet — contact support"}
                  </button>
                  <p className="mt-2 text-xs text-muted-foreground">{method === "bybit" ? "Send the exact USDT amount through a Bybit internal transfer to this UID. Copy the Internal Transfer Transaction ID after paying." : "Tap to copy. Send the exact amount, then continue."}</p>
                  {method === "bybit" && <BybitPayWarning className="mt-3" />}
                  {method.startsWith("chain_") && <p className="mt-2 text-xs text-muted-foreground">Use only this network and USDT token. Network fees are separate; the full exact amount must arrive. Paste the blockchain TXID after sending; verification waits for finality.</p>}
                </div>
                {botUser ? (
                  <Button asChild variant="outline" className="w-full rounded-xl border-primary/50 text-primary">
                    <a href={`https://t.me/${botUser}?start=p_${id}`} target="_blank" rel="noreferrer">
                      <Send className="h-4 w-4" /> Pay inside our Telegram bot instead
                    </a>
                  </Button>
                ) : null}
                <div className="flex gap-3">
                  <Button variant="outline" onClick={() => go("details")}>
                    <ArrowLeft className="h-4 w-4" /> Back
                  </Button>
                  <Button className="flex-1" onClick={() => go("confirm")}>
                    I have paid <ArrowRight className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            )}

            {step === "confirm" && (
              <div className="space-y-4">
                <div className="space-y-1">
                  <Label>{method === "bybit" ? "Bybit Internal Transfer Transaction ID" : "Transaction ID"}</Label>
                  <Input value={txid} onChange={(e) => setTxid(e.target.value)} placeholder={method === "bybit" ? "Paste internal transfer transaction ID" : "Paste TXID / Binance order id"} />
                  <p className="text-xs text-muted-foreground">
                    We verify the transaction automatically and deliver to {email || "your email"}.
                  </p>
                </div>
                <ul className="space-y-1.5 rounded-2xl border border-border bg-card p-4 text-xs text-muted-foreground">
                  <li className="inline-flex items-center gap-2">
                    <CheckCircle2 className="h-3.5 w-3.5 text-success" /> Receipt goes to {email || "your email"}
                  </li>
                  <li className="inline-flex items-center gap-2">
                    <ShieldCheck className="h-3.5 w-3.5 text-primary" /> Track your order any time from the tracking page
                  </li>
                </ul>
                <div className="flex gap-3">
                  <Button variant="outline" onClick={() => go("pay")}>
                    <ArrowLeft className="h-4 w-4" /> Back
                  </Button>
                  <Button
                    className="flex-1"
                    disabled={!product || !inputsReady || !name.trim() || !email.trim() || !txid.trim() || mut.isPending}
                    onClick={() => mut.mutate()}
                  >
                    {mut.isPending ? "Placing order…" : `Place order · ${priceTag(total)}`}
                  </Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </section>
    </StoreShell>
  );
}
