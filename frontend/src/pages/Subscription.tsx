import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Check, Zap } from "lucide-react";
import { api, apiErrorMessage } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge, Progress, Spinner } from "@/components/ui/misc";
import { cn } from "@/lib/utils";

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
interface SubInfo {
  subscription: { tier: string; status: string; aiCreditsUsed: number };
  plan: Plan | null;
  credits: { used: number; total: number; remaining: number };
}

export default function Subscription() {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [info, setInfo] = useState<SubInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    try {
      const [p, s] = await Promise.all([api.get("/billing/plans"), api.get("/billing/subscription")]);
      setPlans(p.data.plans);
      setInfo(s.data);
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); }, []);

  async function change(tier: string) {
    if (!confirm(`Switch to the ${tier} plan?`)) return;
    setBusy(tier);
    try {
      await api.post("/billing/change-plan", { tier });
      toast.success("Plan updated");
      void load();
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  if (loading) return <Spinner />;

  const currentTier = info?.subscription.tier ?? "FREE";

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-white">Subscription</h1>
        <p className="mt-1 text-sm text-muted-foreground">Manage your plan and AI credits.</p>
      </div>

      {info && (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle>Current plan</CardTitle>
              <CardDescription className="mt-1">
                <Badge variant="purple" className="mr-2">{currentTier}</Badge>
                {info.credits.remaining} of {info.credits.total} AI credits remaining this month
              </CardDescription>
            </div>
            <div className="w-56">
              <Progress value={(info.credits.used / Math.max(1, info.credits.total)) * 100} />
            </div>
          </div>
        </Card>
      )}

      <div className="grid gap-4 md:grid-cols-3">
        {plans.map((plan) => {
          const isCurrent = plan.tier === currentTier;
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
              <Button
                className="mt-4 w-full"
                variant={isCurrent ? "outline" : "gradient"}
                disabled={isCurrent}
                loading={busy === plan.tier}
                onClick={() => change(plan.tier)}
              >
                <Zap size={16} /> {isCurrent ? "Current plan" : plan.priceMonthly === 0 ? "Switch to Free" : `Choose ${plan.name}`}
              </Button>
            </Card>
          );
        })}
      </div>

      <p className="text-xs text-muted-foreground">
        Paid upgrades require a payment provider. If billing isn't configured, contact support to activate a paid plan.
      </p>
    </div>
  );
}
