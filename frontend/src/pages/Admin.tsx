import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Users, DollarSign, Activity, Shield, RefreshCw, Ticket, CheckCircle2, XCircle } from "lucide-react";
import { api, apiErrorMessage } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card, CardTitle, CardDescription } from "@/components/ui/card";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Badge, Spinner } from "@/components/ui/misc";
import { formatNumber, formatDate } from "@/lib/utils";

interface Stats {
  users: number;
  channels: number;
  videos: number;
  openTickets: number;
  subscriptions: Array<{ tier: string; count: number }>;
  ai: { totalCostUsd: number; inputTokens: number; outputTokens: number; requestsLast30d: number };
}
interface AdminUser {
  id: string;
  email: string;
  fullName: string;
  role: string;
  status: string;
  emailVerified: boolean;
  createdAt: string;
  subscription?: {
    tier: string;
    status?: string;
    aiCreditsUsed: number;
    purchasedCredits?: number;
    monthlyCredits?: number;
    remaining?: number;
    aiCreditsReset?: string;
    currentPeriodEnd?: string | null;
  } | null;
}
interface PaymentOrder {
  id: string;
  reference: string;
  purpose: string;
  tier?: string | null;
  credits: number;
  amountUsd: number;
  amountRwf: number;
  currency: string;
  status: string;
  providerTransactionId?: string | null;
  checkoutUrl?: string | null;
  metadata?: Record<string, unknown> | null;
  paidAt?: string | null;
  createdAt: string;
  user?: { id: string; email: string; fullName?: string } | null;
}
interface Plan {
  id: string;
  tier: string;
  name: string;
  priceMonthly: number;
  aiCredits: number;
  maxChannels: number;
  thumbnailGeneration: boolean;
  competitorAnalysis: boolean;
}
interface UsageRow {
  id: string;
  feature: string;
  model: string;
  costUsd: number;
  createdAt: string;
  success: boolean;
}
interface Ticket {
  id: string;
  subject: string;
  message: string;
  status: string;
  priority: string;
  adminReply?: string | null;
  createdAt: string;
  user?: { email: string; fullName?: string } | null;
}
interface PaymentSettings {
  enabled: boolean;
  baseUrl: string;
  currency: string;
  usdToRwfRate: number;
  creditsPerUsd: number;
  minCreditPurchaseUsd: number;
  maxCreditPurchaseUsd: number;
  hasSecretKey: boolean;
  hasWebhookSecret: boolean;
}

type Tab = "overview" | "users" | "plans" | "usage" | "tickets" | "payments" | "logs";

export default function Admin() {
  const [tab, setTab] = useState<Tab>("overview");
  const [stats, setStats] = useState<Stats | null>(null);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [usage, setUsage] = useState<{
    byFeature: Array<{ feature: string; _count: number; _sum: { costUsd: number } }>;
    recent: UsageRow[];
  } | null>(null);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [paymentSettings, setPaymentSettings] = useState<PaymentSettings | null>(null);
  const [orders, setOrders] = useState<PaymentOrder[]>([]);
  const [logs, setLogs] = useState<
    Array<{ id: string; action: string; createdAt: string; user?: { email: string } | null }>
  >([]);
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try {
      if (tab === "overview") setStats((await api.get("/admin/stats")).data);
      if (tab === "users") setUsers((await api.get("/admin/users", { params: { q } })).data.users);
      if (tab === "plans") setPlans((await api.get("/admin/plans")).data.plans);
      if (tab === "usage") setUsage((await api.get("/admin/ai-usage")).data);
      if (tab === "tickets") setTickets((await api.get("/admin/tickets")).data.tickets);
      if (tab === "payments") {
        const [settingsRes, ordersRes] = await Promise.all([
          api.get("/admin/payment-settings"),
          api.get("/admin/payments"),
        ]);
        setPaymentSettings(settingsRes.data.settings);
        setOrders(ordersRes.data.orders ?? []);
      }
      if (tab === "logs") setLogs((await api.get("/admin/audit")).data.logs);
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  async function toggleUser(u: AdminUser) {
    const status = u.status === "active" ? "suspended" : "active";
    try {
      await api.patch(`/admin/users/${u.id}`, { status });
      toast.success(`User ${status}`);
      void load();
    } catch (err) {
      toast.error(apiErrorMessage(err));
    }
  }

  async function savePlan(p: Plan) {
    try {
      await api.patch(`/admin/plans/${p.tier}`, {
        priceMonthly: p.priceMonthly,
        aiCredits: p.aiCredits,
        maxChannels: p.maxChannels,
        thumbnailGeneration: p.thumbnailGeneration,
        competitorAnalysis: p.competitorAnalysis,
      });
      toast.success("Plan updated");
    } catch (err) {
      toast.error(apiErrorMessage(err));
    }
  }

  const tabs: { key: Tab; label: string }[] = [
    { key: "overview", label: "Overview" },
    { key: "users", label: "Users" },
    { key: "plans", label: "Plans" },
    { key: "usage", label: "AI Usage" },
    { key: "tickets", label: "Tickets" },
    { key: "payments", label: "Payments" },
    { key: "logs", label: "Audit Logs" },
  ];

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2">
        <Shield className="text-accent" size={22} />
        <h1 className="text-2xl font-bold text-white">Admin</h1>
        <Button size="sm" variant="ghost" className="ml-auto" onClick={load}>
          <RefreshCw size={14} /> Refresh
        </Button>
      </div>

      <div className="flex flex-wrap gap-1 rounded-lg border border-border p-1">
        {tabs.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`rounded-md px-3 py-1.5 text-sm font-medium ${
              tab === t.key ? "bg-primary text-white" : "text-muted-foreground hover:text-white"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <Spinner />
      ) : tab === "overview" && stats ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Metric icon={<Users />} label="Users" value={stats.users} />
            <Metric icon={<Activity />} label="Channels" value={stats.channels} />
            <Metric icon={<DollarSign />} label="AI spend" value={`$${stats.ai.totalCostUsd.toFixed(2)}`} />
            <Metric icon={<Ticket />} label="Open tickets" value={stats.openTickets} />
          </div>
          <Card>
            <CardTitle>Subscriptions</CardTitle>
            <div className="mt-3 flex flex-wrap gap-3">
              {stats.subscriptions.map((s) => (
                <div key={s.tier} className="rounded-lg border border-border bg-background/40 px-4 py-3">
                  <p className="text-xs text-muted-foreground">{s.tier}</p>
                  <p className="text-xl font-bold text-white">{s.count}</p>
                </div>
              ))}
            </div>
          </Card>
          <Card>
            <CardTitle>AI usage</CardTitle>
            <p className="mt-2 text-sm text-muted-foreground">
              {formatNumber(stats.ai.inputTokens)} input tokens · {formatNumber(stats.ai.outputTokens)} output tokens ·{" "}
              {stats.ai.requestsLast30d} requests in 30 days
            </p>
          </Card>
        </>
      ) : tab === "users" ? (
        <Card>
          <div className="mb-3 flex gap-2">
            <Input placeholder="Search by email or name…" value={q} onChange={(e) => setQ(e.target.value)} />
            <Button variant="outline" onClick={load}>Search</Button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs uppercase text-muted-foreground">
                  <th className="py-2">User</th>
                  <th className="py-2">Plan</th>
                  <th className="py-2">AI credits</th>
                  <th className="py-2">Role / Status</th>
                  <th className="py-2">Joined</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <UserAdminRow key={u.id} user={u} onSaved={load} onToggleStatus={() => toggleUser(u)} />
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : tab === "plans" ? (
        <div className="grid gap-4 md:grid-cols-3">
          {plans.map((p, i) => (
            <Card key={p.id}>
              <CardTitle>{p.name}</CardTitle>
              <div className="mt-3 space-y-2 text-sm">
                <label className="block text-xs text-muted-foreground">Monthly price ($)</label>
                <Input
                  type="number"
                  value={p.priceMonthly}
                  onChange={(e) =>
                    setPlans(
                      plans.map((x, idx) =>
                        idx === i ? { ...x, priceMonthly: Number(e.target.value) } : x,
                      ),
                    )
                  }
                />
                <label className="block text-xs text-muted-foreground">AI credits / month</label>
                <Input
                  type="number"
                  value={p.aiCredits}
                  onChange={(e) =>
                    setPlans(
                      plans.map((x, idx) =>
                        idx === i ? { ...x, aiCredits: Number(e.target.value) } : x,
                      ),
                    )
                  }
                />
                <label className="block text-xs text-muted-foreground">Max channels</label>
                <Input
                  type="number"
                  value={p.maxChannels}
                  onChange={(e) =>
                    setPlans(
                      plans.map((x, idx) =>
                        idx === i ? { ...x, maxChannels: Number(e.target.value) } : x,
                      ),
                    )
                  }
                />
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={p.thumbnailGeneration}
                    onChange={(e) =>
                      setPlans(
                        plans.map((x, idx) =>
                          idx === i ? { ...x, thumbnailGeneration: e.target.checked } : x,
                        ),
                      )
                    }
                  />{" "}
                  Thumbnails
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={p.competitorAnalysis}
                    onChange={(e) =>
                      setPlans(
                        plans.map((x, idx) =>
                          idx === i ? { ...x, competitorAnalysis: e.target.checked } : x,
                        ),
                      )
                    }
                  />{" "}
                  Competitors
                </label>
              </div>
              <Button className="mt-3 w-full" size="sm" variant="gradient" onClick={() => savePlan(p)}>
                Save plan
              </Button>
            </Card>
          ))}
        </div>
      ) : tab === "usage" && usage ? (
        <>
          <Card>
            <CardTitle>Cost by feature (30d)</CardTitle>
            <div className="mt-3 space-y-2">
              {usage.byFeature.map((f) => (
                <div key={f.feature} className="flex items-center justify-between rounded-lg border border-border bg-background/40 px-3 py-2 text-sm">
                  <span className="text-foreground/90">{f.feature}</span>
                  <span className="text-muted-foreground">
                    {f._count} calls · ${(f._sum.costUsd ?? 0).toFixed(3)}
                  </span>
                </div>
              ))}
            </div>
          </Card>
          <Card>
            <CardTitle>Recent calls</CardTitle>
            <div className="mt-3 max-h-80 overflow-y-auto text-sm">
              {usage.recent.map((u) => (
                <div key={u.id} className="flex items-center justify-between border-b border-border/60 py-1.5">
                  <span className="text-foreground/90">{u.feature}</span>
                  <span className="text-xs text-muted-foreground">
                    {u.model} · ${u.costUsd.toFixed(4)} · {formatDate(u.createdAt)}
                  </span>
                </div>
              ))}
            </div>
          </Card>
        </>
      ) : tab === "tickets" ? (
        <Card>
          <div className="space-y-3">
            {tickets.map((t) => (
              <TicketAdminCard key={t.id} ticket={t} onSaved={load} />
            ))}
            {tickets.length === 0 && <p className="text-sm text-muted-foreground">No tickets.</p>}
          </div>
        </Card>
      ) : tab === "payments" && paymentSettings ? (
        <div className="space-y-5">
          <PaymentOrdersCard orders={orders} onChanged={load} />
          <PaymentSettingsCard initial={paymentSettings} onSaved={setPaymentSettings} />
        </div>
      ) : tab === "logs" ? (
        <Card>
          <CardTitle>Audit log</CardTitle>
          <div className="mt-3 max-h-[32rem] overflow-y-auto text-sm">
            {logs.map((l) => (
              <div key={l.id} className="flex items-center justify-between border-b border-border/60 py-1.5">
                <span className="text-foreground/90">{l.action}</span>
                <span className="text-xs text-muted-foreground">
                  {l.user?.email ?? "—"} · {formatDate(l.createdAt)}
                </span>
              </div>
            ))}
          </div>
        </Card>
      ) : null}
    </div>
  );
}

function Metric({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: React.ReactNode;
}) {
  return (
    <Card>
      <div className="flex items-center justify-between">
        <div>
          <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
          <p className="mt-1 text-2xl font-bold text-white">{value}</p>
        </div>
        <div className="rounded-xl bg-primary/10 p-2 text-primary">{icon}</div>
      </div>
    </Card>
  );
}

function UserAdminRow({
  user,
  onSaved,
  onToggleStatus,
}: {
  user: AdminUser;
  onSaved: () => void;
  onToggleStatus: () => void;
}) {
  const [plan, setPlan] = useState(user.subscription?.tier ?? "FREE");
  const [credits, setCredits] = useState("");
  const [planBusy, setPlanBusy] = useState(false);
  const [creditsBusy, setCreditsBusy] = useState(false);

  useEffect(() => {
    setPlan(user.subscription?.tier ?? "FREE");
  }, [user.subscription?.tier]);

  async function changePlan() {
    const current = user.subscription?.tier ?? "FREE";
    if (plan === current) {
      toast.message(`Plan is already ${plan}`);
      return;
    }
    if (!confirm(`Change ${user.email} from ${current} to ${plan}?\n\nThis updates their plan manually right away.`)) return;
    setPlanBusy(true);
    try {
      await api.patch(`/admin/users/${user.id}/plan`, { tier: plan });
      toast.success(`Plan changed to ${plan}`);
      onSaved();
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setPlanBusy(false);
    }
  }

  async function addCredits() {
    const amount = Number(credits);
    if (!Number.isFinite(amount) || amount < 1 || !Number.isInteger(amount)) {
      toast.error("Enter a whole number of credits (1 or more)");
      return;
    }
    if (!confirm(`Add ${amount} AI credits to ${user.email}?`)) return;
    setCreditsBusy(true);
    try {
      await api.post(`/admin/users/${user.id}/credits`, { credits: amount });
      toast.success(`${amount} credits added`);
      setCredits("");
      onSaved();
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setCreditsBusy(false);
    }
  }

  const sub = user.subscription;
  return (
    <tr className="border-b border-border/60 align-top">
      <td className="py-3 pr-3">
        <p className="text-white">{user.fullName}</p>
        <p className="text-xs text-muted-foreground">{user.email}</p>
      </td>
      <td className="py-3 pr-3">
        <Badge variant="purple">{sub?.tier ?? "FREE"}</Badge>
        <div className="mt-2 flex items-center gap-1">
          <Select value={plan} onChange={(e) => setPlan(e.target.value)} className="h-8 w-28 text-xs">
            <option value="FREE">FREE</option>
            <option value="PRO">PRO</option>
            <option value="BUSINESS">BUSINESS</option>
          </Select>
          <Button size="sm" variant="outline" loading={planBusy} onClick={() => void changePlan()}>
            Set
          </Button>
        </div>
      </td>
      <td className="py-3 pr-3">
        <p className="text-xs text-white">{sub?.remaining ?? 0} remaining</p>
        <p className="text-[11px] text-muted-foreground">
          Used {sub?.aiCreditsUsed ?? 0} · Purchased {sub?.purchasedCredits ?? 0}
          {typeof sub?.monthlyCredits === "number" ? ` · Plan ${sub.monthlyCredits}/mo` : ""}
        </p>
        <div className="mt-2 flex items-center gap-1">
          <Input
            type="number"
            min={1}
            step={1}
            placeholder="Credits"
            value={credits}
            onChange={(e) => setCredits(e.target.value)}
            className="h-8 w-24 text-xs"
          />
          <Button size="sm" variant="outline" loading={creditsBusy} onClick={() => void addCredits()}>
            Add
          </Button>
        </div>
      </td>
      <td className="py-3 pr-3">
        <p className="text-xs text-muted-foreground">{user.role}</p>
        <Badge variant={user.status === "active" ? "success" : "danger"} className="mt-1">
          {user.status}
        </Badge>
      </td>
      <td className="py-3 pr-3 text-xs text-muted-foreground">{formatDate(user.createdAt)}</td>
      <td className="py-3 text-right">
        <Button size="sm" variant="ghost" onClick={onToggleStatus}>
          {user.status === "active" ? "Suspend" : "Activate"}
        </Button>
      </td>
    </tr>
  );
}

function PaymentOrdersCard({ orders, onChanged }: { orders: PaymentOrder[]; onChanged: () => void }) {
  const [filter, setFilter] = useState("all");
  const [busy, setBusy] = useState<string | null>(null);
  const filtered = filter === "all" ? orders : orders.filter((o) => o.status === filter);
  const pending = orders.filter((o) => o.status === "pending").length;
  const paid = orders.filter((o) => o.status === "paid").length;
  const failed = orders.filter((o) => o.status === "failed").length;

  async function approve(order: PaymentOrder) {
    const grant =
      order.purpose === "credits"
        ? `${order.credits} AI credits`
        : `${order.tier ?? "paid"} plan`;
    if (!confirm(`Approve payment ${order.reference}?\n\nThis will grant ${grant} to ${order.user?.email ?? "the user"} immediately.`)) return;
    setBusy(order.id);
    try {
      await api.post(`/admin/payments/${order.id}/approve`, { approved: true });
      toast.success("Payment approved — credits/plan applied");
      onChanged();
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function reject(order: PaymentOrder) {
    const reason = window.prompt(`Reason for rejecting ${order.reference} (optional):`, "");
    if (reason === null) return;
    setBusy(order.id);
    try {
      await api.post(`/admin/payments/${order.id}/reject`, { reason });
      toast.success("Payment rejected");
      onChanged();
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <CardTitle>Payment orders &amp; manual approval</CardTitle>
          <CardDescription className="mt-1">
            Review payments and approve them manually to grant credits or activate plans.
          </CardDescription>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Badge variant="warning">{pending} pending</Badge>
          <Badge variant="success">{paid} paid</Badge>
          <Badge variant="danger">{failed} failed</Badge>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <label className="text-xs text-muted-foreground" htmlFor="order-filter">Filter</label>
        <Select id="order-filter" value={filter} onChange={(e) => setFilter(e.target.value)} className="w-36">
          <option value="all">All statuses</option>
          <option value="pending">Pending</option>
          <option value="paid">Paid</option>
          <option value="failed">Failed</option>
          <option value="canceled">Canceled</option>
        </Select>
      </div>

      <div className="mt-4 overflow-x-auto">
        {filtered.length === 0 ? (
          <p className="py-4 text-sm text-muted-foreground">No payment orders found.</p>
        ) : (
          <table className="w-full min-w-[820px] text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs uppercase text-muted-foreground">
                <th className="py-2">Reference</th>
                <th className="py-2">User</th>
                <th className="py-2">Purpose</th>
                <th className="py-2">Amount</th>
                <th className="py-2">Status</th>
                <th className="py-2">Created</th>
                <th className="py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((o) => (
                <tr key={o.id} className="border-b border-border/60 align-top">
                  <td className="py-3 pr-3">
                    <p className="font-mono text-xs text-white">{o.reference}</p>
                    {o.providerTransactionId && (
                      <p className="text-[11px] text-muted-foreground">tx: {o.providerTransactionId}</p>
                    )}
                  </td>
                  <td className="py-3 pr-3">
                    <p className="text-xs text-white">{o.user?.fullName ?? "—"}</p>
                    <p className="text-[11px] text-muted-foreground">{o.user?.email ?? "—"}</p>
                  </td>
                  <td className="py-3 pr-3 text-xs text-foreground/85">
                    {o.purpose === "credits" ? `${o.credits} credits` : `${o.tier ?? "—"} plan`}
                  </td>
                  <td className="py-3 pr-3 text-xs text-foreground/85">
                    <p className="text-white">${o.amountUsd.toFixed(2)}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {Math.round(o.amountRwf).toLocaleString()} {o.currency}
                    </p>
                  </td>
                  <td className="py-3 pr-3">
                    <Badge
                      variant={
                        o.status === "paid"
                          ? "success"
                          : o.status === "pending"
                            ? "warning"
                            : o.status === "failed"
                              ? "danger"
                              : "outline"
                      }
                    >
                      {o.status}
                    </Badge>
                    {o.paidAt && <p className="mt-1 text-[11px] text-muted-foreground">{formatDate(o.paidAt)}</p>}
                  </td>
                  <td className="py-3 pr-3 text-xs text-muted-foreground">{formatDate(o.createdAt)}</td>
                  <td className="py-3 text-right">
                    <div className="flex flex-wrap justify-end gap-1">
                      {o.status !== "paid" && (
                        <Button
                          size="sm"
                          variant="gradient"
                          loading={busy === o.id}
                          onClick={() => void approve(o)}
                        >
                          <CheckCircle2 size={13} /> Approve
                        </Button>
                      )}
                      {o.status === "pending" && (
                        <Button
                          size="sm"
                          variant="outline"
                          loading={busy === o.id}
                          onClick={() => void reject(o)}
                        >
                          <XCircle size={13} /> Reject
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </Card>
  );
}

function TicketAdminCard({ ticket, onSaved }: { ticket: Ticket; onSaved: () => void }) {
  const [reply, setReply] = useState(ticket.adminReply ?? "");
  const [status, setStatus] = useState(ticket.status);
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    try {
      await api.patch(`/admin/tickets/${ticket.id}`, { adminReply: reply, status });
      toast.success("Ticket updated");
      onSaved();
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-lg border border-border bg-background/40 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Badge
          variant={
            ticket.status === "open" ? "warning" : ticket.status === "closed" ? "outline" : "default"
          }
        >
          {ticket.status}
        </Badge>
        <Badge variant={ticket.priority === "high" ? "danger" : "outline"}>{ticket.priority}</Badge>
        <p className="text-sm font-medium text-white">{ticket.subject}</p>
        <span className="ml-auto text-xs text-muted-foreground">
          {ticket.user?.fullName ? `${ticket.user.fullName} · ` : ""}
          {ticket.user?.email}
        </span>
      </div>
      <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">{ticket.message}</p>
      <p className="mt-1 text-xs text-muted-foreground">{formatDate(ticket.createdAt)}</p>
      <div className="mt-3 space-y-2">
        <Textarea
          placeholder="Write a reply to the user…"
          value={reply}
          onChange={(e) => setReply(e.target.value)}
        />
        <div className="flex flex-wrap items-center gap-2">
          <Select value={status} onChange={(e) => setStatus(e.target.value)} className="w-36">
            <option value="open">Open</option>
            <option value="pending">Pending</option>
            <option value="closed">Closed</option>
          </Select>
          <Button size="sm" variant="gradient" loading={busy} onClick={save}>
            Save reply
          </Button>
        </div>
      </div>
    </div>
  );
}

function PaymentSettingsCard({
  initial,
  onSaved,
}: {
  initial: PaymentSettings;
  onSaved: (s: PaymentSettings) => void;
}) {
  const [form, setForm] = useState({
    baseUrl: initial.baseUrl,
    secretKey: "",
    webhookSecret: "",
    currency: initial.currency,
    usdToRwfRate: initial.usdToRwfRate,
    creditsPerUsd: initial.creditsPerUsd,
    minCreditPurchaseUsd: initial.minCreditPurchaseUsd,
    maxCreditPurchaseUsd: initial.maxCreditPurchaseUsd,
    enabled: initial.enabled,
  });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setForm((f) => ({
      ...f,
      baseUrl: initial.baseUrl,
      currency: initial.currency,
      usdToRwfRate: initial.usdToRwfRate,
      creditsPerUsd: initial.creditsPerUsd,
      minCreditPurchaseUsd: initial.minCreditPurchaseUsd,
      maxCreditPurchaseUsd: initial.maxCreditPurchaseUsd,
      enabled: initial.enabled,
    }));
  }, [initial]);

  const webhookUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/api/billing/webhook/benixpay`
      : "/api/billing/webhook/benixpay";

  async function save() {
    setBusy(true);
    try {
      const payload: Record<string, unknown> = {
        baseUrl: form.baseUrl,
        currency: form.currency,
        usdToRwfRate: form.usdToRwfRate,
        creditsPerUsd: form.creditsPerUsd,
        minCreditPurchaseUsd: form.minCreditPurchaseUsd,
        maxCreditPurchaseUsd: form.maxCreditPurchaseUsd,
        enabled: form.enabled,
      };
      if (form.secretKey.trim()) payload.secretKey = form.secretKey.trim();
      if (form.webhookSecret.trim()) payload.webhookSecret = form.webhookSecret.trim();

      const { data } = await api.put("/admin/payment-settings", payload);
      onSaved(data.settings);
      setForm((f) => ({ ...f, secretKey: "", webhookSecret: "" }));
      toast.success(
        `Saved. API key: ${data.settings.hasSecretKey ? "saved" : "not set"} · Webhook secret: ${
          data.settings.hasWebhookSecret ? "saved" : "not set (manual approval still works)"
        }`,
      );
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <CardTitle>BenixPay settings</CardTitle>
          <CardDescription className="mt-1">
            Credentials are stored encrypted and never sent back to the browser.
          </CardDescription>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={initial.hasSecretKey ? "success" : "outline"}>
            API key {initial.hasSecretKey ? "saved" : "not set"}
          </Badge>
          <Badge variant={initial.hasWebhookSecret ? "success" : "outline"}>
            Webhook {initial.hasWebhookSecret ? "saved" : "not set"}
          </Badge>
          <Badge variant={initial.enabled ? "success" : "warning"}>
            {initial.enabled ? "Payments enabled" : "Payments not configured"}
          </Badge>
        </div>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-xs text-muted-foreground">BenixPay base URL</label>
            <Input
              value={form.baseUrl}
              onChange={(e) => setForm({ ...form, baseUrl: e.target.value })}
              placeholder="https://benix.space"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-muted-foreground">
              API secret key {initial.hasSecretKey ? "(saved)" : "(not set)"}
            </label>
            <Input
              type="password"
              value={form.secretKey}
              onChange={(e) => setForm({ ...form, secretKey: e.target.value })}
              placeholder={initial.hasSecretKey ? "Leave blank to keep existing" : "bp_live_sec_..."}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-muted-foreground">
              Webhook signing secret {initial.hasWebhookSecret ? "(saved)" : "(not set)"}
            </label>
            <Input
              type="password"
              value={form.webhookSecret}
              onChange={(e) => setForm({ ...form, webhookSecret: e.target.value })}
              placeholder={initial.hasWebhookSecret ? "Leave blank to keep existing" : "Webhook secret"}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-muted-foreground">
              Webhook URL (add this in your BenixPay dashboard)
            </label>
            <code className="block break-all rounded-lg border border-border bg-background/60 p-2 text-xs text-blue-300">
              {webhookUrl}
            </code>
          </div>
        </div>

        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs text-muted-foreground">Currency</label>
              <Select value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })}>
                <option value="RWF">RWF</option>
                <option value="USD">USD</option>
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-xs text-muted-foreground">
                Fallback USD → RWF rate (live exchange-rate API is used first)
              </label>
              <Input
                type="number"
                value={form.usdToRwfRate}
                onChange={(e) => setForm({ ...form, usdToRwfRate: Number(e.target.value) })}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-muted-foreground">Credits per $1 (max 25)</label>
              <Input
                type="number"
                max={25}
                value={form.creditsPerUsd}
                onChange={(e) => setForm({ ...form, creditsPerUsd: Number(e.target.value) })}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-muted-foreground">Min purchase ($)</label>
              <Input
                type="number"
                step={0.5}
                value={form.minCreditPurchaseUsd}
                onChange={(e) => setForm({ ...form, minCreditPurchaseUsd: Number(e.target.value) })}
              />
            </div>
            <div className="col-span-2">
              <label className="mb-1 block text-xs text-muted-foreground">Max credit purchase ($)</label>
              <Input
                type="number"
                value={form.maxCreditPurchaseUsd}
                onChange={(e) => setForm({ ...form, maxCreditPurchaseUsd: Number(e.target.value) })}
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-sm text-foreground/90">
            <input
              type="checkbox"
              checked={form.enabled}
              onChange={(e) => setForm({ ...form, enabled: e.target.checked })}
            />
            Enable BenixPay checkout
          </label>

          <p className="text-xs text-muted-foreground">
            Profitability: 1 credit is worth ${(1 / Math.max(1, form.creditsPerUsd)).toFixed(3)}.
            Thumbnail generation costs 4 credits (${(4 / Math.max(1, form.creditsPerUsd)).toFixed(2)}).
            Keep credits per $1 at or below 25 so image generation stays profitable.
          </p>

          <Button variant="gradient" loading={busy} onClick={save}>
            Save payment settings
          </Button>
        </div>
      </div>
    </Card>
  );
}
