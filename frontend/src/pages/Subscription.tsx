import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { Check, CreditCard, Zap, Loader2 } from "lucide-react";
import { api, apiErrorMessage } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge, Progress, Spinner } from "@/components/ui/misc";
import { cn, formatDate } from "@/lib/utils";

interface Plan {
  id: string;
  tier: "FREE" | "PRO" | "BUSINESS";
  name: string;
  priceMonthly: number;
  priceYearly: number;
  aiCredits: number;
  maxChannels: number;
  thumbnailGeneration: boolean;
  competitorAnalysis: boolean;
  features?: string[];
}
interface Order {
  id: string;
  reference: string;
  purpose: string;
  tier?: string | null;
  credits: number;
  amountUsd: number;
  amountRwf: number;
  currency: string;
  status: string;
  paidAt?: string | null;
  createdAt: string;
}
interface SubInfo {
  subscription: {
    tier: string;
    status: string;
    aiCreditsUsed: number;
    purchasedCredits: number;
    currentPeriodEnd?: string | null;
  };
  plan: Plan | null;
  unlimited?: boolean;
  credits: { monthly: number; purchased: number; used: number; total: number; remaining: number };
  orders: Order[];
}
interface PayConfig {
  enabled: boolean;
  currency: string;
  creditsPerUsd: number;
  minCreditPurchaseUsd: number;
  maxCreditPurchaseUsd: number;
  usdToRwfRate: number;
  rateSource?: "live" | "manual";
  manualUsdToRwfRate?: number;
}

const PRESETS = [0.5, 1, 3, 5, 10];

export default function Subscription() {
  const [params, setParams] = useSearchParams();
  const [plans, setPlans] = useState<Plan[]>([]);
  const [info, setInfo] = useState<SubInfo | null>(null);
  const [config, setConfig] = useState<PayConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [creditAmount, setCreditAmount] = useState<number>(1);
  const [checking, setChecking] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const [p, s, c] = await Promise.all([
        api.get("/billing/plans"),
        api.get("/billing/subscription"),
        api.get("/billing/config"),
      ]);
      setPlans(p.data.plans);
      setInfo(s.data);
      setConfig(c.data);
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function pollOrder(reference: string) {
    setChecking(true);
    try {
      for (let i = 0; i < 20; i++) {
        const { data } = await api.get(`/billing/orders/${reference}`);
        const status = data.order?.status;
        if (status === "paid") {
          toast.success("Payment confirmed — your account has been updated.");
          await load();
          setParams({}, { replace: true });
          return;
        }
        if (status === "failed" || status === "canceled") {
          toast.error("Payment was not completed.");
          setParams({}, { replace: true });
          return;
        }
        await new Promise((r) => setTimeout(r, 3000));
      }
      toast.info("Payment is still processing. Your account updates automatically once confirmed.");
    } catch {
      /* ignore */
    } finally {
      setChecking(false);
    }
  }

  useEffect(() => {
    const reference = params.get("reference");
    if (params.get("payment") === "success" && reference) {
      void pollOrder(reference);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function startCheckout(payload: Record<string, unknown>, key: string) {
    setBusy(key);
    try {
      const { data } = await api.post("/billing/benixpay/checkout", payload);
      if (data.checkoutUrl) {
        window.location.href = data.checkoutUrl;
        return;
      }
      toast.error("No checkout URL returned.");
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function downgrade(tier: string) {
    if (!confirm(`Switch to the ${tier} plan?`)) return;
    setBusy(tier);
    try {
      await api.post("/billing/change-plan", { tier });
      toast.success("Plan updated");
      await load();
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  if (loading) return <Spinner />;

  const currentTier = info?.subscription.tier ?? "FREE";
  const creditsPerUsd = config?.creditsPerUsd ?? 20;
  const minUsd = config?.minCreditPurchaseUsd ?? 0.5;
  const maxUsd = config?.maxCreditPurchaseUsd ?? 500;
  const creditsToBuy = Math.floor(creditAmount * creditsPerUsd);
  const amountValid = creditAmount >= minUsd && creditAmount <= maxUsd && creditsToBuy >= 1;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white">Subscription & Credits</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Plans and credit packs are paid securely via BenixPay.
        </p>
      </div>

      {checking && (
        <div className="flex items-center gap-2 rounded-lg border border-primary/30 bg-primary/10 p-3 text-sm text-blue-200">
          <Loader2 size={16} className="animate-spin" /> Confirming your payment…
        </div>
      )}

      {info && (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <CardTitle>Current plan</CardTitle>
              <CardDescription className="mt-1">
                <Badge variant="purple" className="mr-2">{currentTier}</Badge>
                {info.unlimited ? "Unlimited AI usage (admin)" : `${info.credits.remaining} credits remaining`}
              </CardDescription>
            </div>
            <div className="w-full max-w-xs">
              {info.unlimited ? (
                <p className="text-sm font-semibold text-emerald-300">Admin account — unlimited AI credits and no AI rate limits.</p>
              ) : (
                <>
                  <div className="mb-1 flex justify-between text-xs text-muted-foreground">
                    <span>{info.credits.used} used</span>
                    <span>{info.credits.total} total</span>
                  </div>
                  <Progress value={(info.credits.used / Math.max(1, info.credits.total)) * 100} />
                  <p className="mt-2 text-xs text-muted-foreground">
                    Monthly allowance: {info.credits.monthly} · Purchased credits: {info.credits.purchased}
                  </p>
                </>
              )}
            </div>
          </div>
        </Card>
      )}

      {config && !config.enabled && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-200">
          Payments are not configured yet. An administrator needs to add the BenixPay API keys in
          Admin → Payments before purchases can be made.
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-3">
        {plans.map((plan) => {
          const isCurrent = plan.tier === currentTier;
          const isPaid = plan.priceMonthly > 0;
          return (
            <Card key={plan.id} className={cn("flex flex-col", isCurrent && "ring-2 ring-primary/60")}>
              <div className="flex items-center justify-between">
                <CardTitle>{plan.name}</CardTitle>
                {isCurrent && <Badge variant="success">Current</Badge>}
              </div>
              <p className="mt-3 text-3xl font-extrabold text-white">
                ${plan.priceMonthly}
                <span className="text-sm font-normal text-muted-foreground">/mo</span>
              </p>
              <p className="text-xs text-muted-foreground">${plan.priceYearly}/year</p>
              <ul className="mt-4 flex-1 space-y-2 text-sm text-foreground/80">
                <li className="flex items-center gap-2"><Check size={15} className="text-emerald-400" /> {plan.aiCredits} AI credits / mo</li>
                <li className="flex items-center gap-2"><Check size={15} className="text-emerald-400" /> Up to {plan.maxChannels} channels</li>
                <li className="flex items-center gap-2"><Check size={15} className={plan.thumbnailGeneration ? "text-emerald-400" : "text-muted-foreground"} /> Thumbnail generation</li>
                <li className="flex items-center gap-2"><Check size={15} className={plan.competitorAnalysis ? "text-emerald-400" : "text-muted-foreground"} /> Competitor analysis</li>
                {(plan.features ?? []).map((f) => (
                  <li key={f} className="flex items-center gap-2"><Check size={15} className="text-emerald-400" /> {f}</li>
                ))}
              </ul>
              {isCurrent ? (
                <Button className="mt-4 w-full" variant="outline" disabled>Current plan</Button>
              ) : isPaid ? (
                <Button
                  className="mt-4 w-full"
                  variant="gradient"
                  loading={busy === plan.tier}
                  onClick={() => startCheckout({ purpose: "subscription", tier: plan.tier }, plan.tier)}
                >
                  <CreditCard size={16} /> Pay ${plan.priceMonthly} / month
                </Button>
              ) : (
                <Button
                  className="mt-4 w-full"
                  variant="outline"
                  loading={busy === plan.tier}
                  onClick={() => downgrade(plan.tier)}
                >
                  Switch to {plan.name}
                </Button>
              )}
            </Card>
          );
        })}
      </div>

      {/* Buy credits */}
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle>Buy AI credits</CardTitle>
            <CardDescription className="mt-1">
              1 credit ≈ ${(1 / creditsPerUsd).toFixed(3)} · minimum purchase ${minUsd.toFixed(2)} ·
              {" "}thumbnail generation costs 4 credits. Credits never expire.
            </CardDescription>
          </div>
          <Badge variant="purple">{creditsPerUsd} credits per $1</Badge>
        </div>

        <div className="mt-5 grid gap-4 lg:grid-cols-2">
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              {PRESETS.map((v) => (
                <button
                  key={v}
                  onClick={() => setCreditAmount(v)}
                  className={cn(
                    "rounded-lg border px-3 py-2 text-sm font-medium transition-colors",
                    creditAmount === v
                      ? "border-primary bg-primary/15 text-white"
                      : "border-border text-muted-foreground hover:text-white",
                  )}
                >
                  ${v}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <span className="text-sm text-muted-foreground">Custom $</span>
              <Input
                type="number"
                min={minUsd}
                max={maxUsd}
                step={0.5}
                value={creditAmount}
                onChange={(e) => setCreditAmount(Number(e.target.value) || 0)}
                className="w-32"
              />
            </div>
            <p className="text-xs text-muted-foreground">
              {config?.currency === "RWF"
                ? `≈ ${Math.round(creditAmount * (config?.usdToRwfRate ?? 1400)).toLocaleString()} RWF (${config?.rateSource === "live" ? "live rate" : "fallback rate"})`
                : ""}
            </p>
          </div>

          <div className="rounded-xl border border-primary/30 bg-primary/10 p-4">
            <p className="text-sm text-blue-200">You will receive</p>
            <p className="mt-1 text-3xl font-extrabold text-white">
              {amountValid ? creditsToBuy : 0} <span className="text-base font-normal text-muted-foreground">credits</span>
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              for ${Number.isFinite(creditAmount) ? creditAmount.toFixed(2) : "0.00"}
            </p>
            <Button
              className="mt-4 w-full"
              variant="gradient"
              disabled={!amountValid || !config?.enabled}
              loading={busy === "credits"}
              onClick={() => startCheckout({ purpose: "credits", amountUsd: creditAmount }, "credits")}
            >
              <Zap size={16} /> Buy {amountValid ? creditsToBuy : 0} credits
            </Button>
            {!amountValid && (
              <p className="mt-2 text-xs text-amber-300">
                Enter an amount between ${minUsd.toFixed(2)} and ${maxUsd}.
              </p>
            )}
          </div>
        </div>
      </Card>

      {info && info.orders.length > 0 && (
        <Card>
          <CardTitle>Payment history</CardTitle>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs uppercase text-muted-foreground">
                  <th className="py-2">Reference</th>
                  <th className="py-2">Item</th>
                  <th className="py-2 text-right">Amount</th>
                  <th className="py-2 text-right">Status</th>
                  <th className="py-2 text-right">Date</th>
                </tr>
              </thead>
              <tbody>
                {info.orders.map((o) => (
                  <tr key={o.id} className="border-b border-border/60">
                    <td className="py-2 font-mono text-xs text-foreground/80">{o.reference}</td>
                    <td className="py-2 text-foreground/90">
                      {o.purpose === "credits"
                        ? `${o.credits} credits`
                        : `${o.tier ?? "Plan"} subscription`}
                    </td>
                    <td className="py-2 text-right">
                      ${o.amountUsd.toFixed(2)}
                      {o.currency === "RWF" && (
                        <span className="ml-1 text-xs text-muted-foreground">
                          ({o.amountRwf.toLocaleString()} RWF)
                        </span>
                      )}
                    </td>
                    <td className="py-2 text-right">
                      <Badge
                        variant={
                          o.status === "paid"
                            ? "success"
                            : o.status === "failed"
                              ? "danger"
                              : "warning"
                        }
                      >
                        {o.status}
                      </Badge>
                    </td>
                    <td className="py-2 text-right text-xs text-muted-foreground">
                      {formatDate(o.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <p className="text-xs text-muted-foreground">
        Payments are processed by BenixPay (MTN Mobile Money, Airtel Money and cards). Paid plans
        activate automatically once BenixPay confirms the payment via signed webhook.
      </p>
    </div>
  );
}
