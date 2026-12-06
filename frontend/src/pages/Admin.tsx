import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Users, DollarSign, Activity, Shield, RefreshCw, Ticket } from "lucide-react";
import { api, apiErrorMessage } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card, CardTitle, CardDescription } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { Badge, Spinner } from "@/components/ui/misc";
import { formatNumber, formatDate } from "@/lib/utils";

interface Stats {
  users: number; channels: number; videos: number; openTickets: number;
  subscriptions: Array<{ tier: string; count: number }>;
  ai: { totalCostUsd: number; inputTokens: number; outputTokens: number; requestsLast30d: number };
}
interface AdminUser {
  id: string; email: string; fullName: string; role: string; status: string;
  emailVerified: boolean; createdAt: string;
  subscription?: { tier: string; aiCreditsUsed: number } | null;
}
interface Plan {
  id: string; tier: string; name: string; priceMonthly: number; aiCredits: number;
  maxChannels: number; thumbnailGeneration: boolean; competitorAnalysis: boolean;
}
interface UsageRow { id: string; feature: string; model: string; costUsd: number; createdAt: string; success: boolean }
interface Ticket { id: string; subject: string; message: string; status: string; user?: { email: string } | null }

type Tab = "overview" | "users" | "plans" | "usage" | "tickets" | "logs";

export default function Admin() {
  const [tab, setTab] = useState<Tab>("overview");
  const [stats, setStats] = useState<Stats | null>(null);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [usage, setUsage] = useState<{ byFeature: Array<{ feature: string; _count: number; _sum: { costUsd: number } }>; recent: UsageRow[] } | null>(null);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [logs, setLogs] = useState<Array<{ id: string; action: string; createdAt: string; user?: { email: string } | null }>>([]);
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
      if (tab === "logs") setLogs((await api.get("/admin/audit")).data.logs);
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); /* eslint-disable-next-line */ }, [tab]);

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

  async function replyTicket(t: Ticket) {
    const reply = prompt("Reply to this ticket:");
    if (!reply) return;
    try {
      await api.patch(`/admin/tickets/${t.id}`, { adminReply: reply, status: "pending" });
      toast.success("Reply sent");
      void load();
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
    { key: "logs", label: "Audit Logs" },
  ];

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2">
        <Shield className="text-accent" size={22} />
        <h1 className="text-2xl font-bold text-white">Admin</h1>
        <Button size="sm" variant="ghost" className="ml-auto" onClick={load}><RefreshCw size={14} /> Refresh</Button>
      </div>

      <div className="flex flex-wrap gap-1 rounded-lg border border-border p-1">
        {tabs.map((t) => (
          <button key={t.key} onClick={() => setTab(t.key)}
            className={`rounded-md px-3 py-1.5 text-sm font-medium ${tab === t.key ? "bg-primary text-white" : "text-muted-foreground hover:text-white"}`}>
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
            <table className="w-full text-sm">
              <thead><tr className="border-b border-border text-left text-xs uppercase text-muted-foreground">
                <th className="py-2">User</th><th className="py-2">Plan</th><th className="py-2">Role</th><th className="py-2">Status</th><th className="py-2">Joined</th><th /></tr></thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id} className="border-b border-border/60">
                    <td className="py-2"><p className="text-white">{u.fullName}</p><p className="text-xs text-muted-foreground">{u.email}</p></td>
                    <td className="py-2"><Badge variant="purple">{u.subscription?.tier ?? "FREE"}</Badge></td>
                    <td className="py-2">{u.role}</td>
                    <td className="py-2"><Badge variant={u.status === "active" ? "success" : "danger"}>{u.status}</Badge></td>
                    <td className="py-2 text-xs text-muted-foreground">{formatDate(u.createdAt)}</td>
                    <td className="py-2 text-right">
                      <Button size="sm" variant="ghost" onClick={() => toggleUser(u)}>{u.status === "active" ? "Suspend" : "Activate"}</Button>
                    </td>
                  </tr>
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
                <label className="block text-xs text-muted-foreground">Monthly price</label>
                <Input type="number" value={p.priceMonthly} onChange={(e) => setPlans(plans.map((x, idx) => idx === i ? { ...x, priceMonthly: Number(e.target.value) } : x))} />
                <label className="block text-xs text-muted-foreground">AI credits</label>
                <Input type="number" value={p.aiCredits} onChange={(e) => setPlans(plans.map((x, idx) => idx === i ? { ...x, aiCredits: Number(e.target.value) } : x))} />
                <label className="block text-xs text-muted-foreground">Max channels</label>
                <Input type="number" value={p.maxChannels} onChange={(e) => setPlans(plans.map((x, idx) => idx === i ? { ...x, maxChannels: Number(e.target.value) } : x))} />
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={p.thumbnailGeneration} onChange={(e) => setPlans(plans.map((x, idx) => idx === i ? { ...x, thumbnailGeneration: e.target.checked } : x))} /> Thumbnails</label>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={p.competitorAnalysis} onChange={(e) => setPlans(plans.map((x, idx) => idx === i ? { ...x, competitorAnalysis: e.target.checked } : x))} /> Competitors</label>
              </div>
              <Button className="mt-3 w-full" size="sm" variant="gradient" onClick={() => savePlan(p)}>Save plan</Button>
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
                  <span className="text-muted-foreground">{f._count} calls · ${(f._sum.costUsd ?? 0).toFixed(3)}</span>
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
                  <span className="text-xs text-muted-foreground">{u.model} · ${u.costUsd.toFixed(4)} · {formatDate(u.createdAt)}</span>
                </div>
              ))}
            </div>
          </Card>
        </>
      ) : tab === "tickets" ? (
        <Card>
          <div className="space-y-2">
            {tickets.map((t) => (
              <div key={t.id} className="rounded-lg border border-border bg-background/40 p-3">
                <div className="flex items-center gap-2">
                  <Badge variant={t.status === "open" ? "warning" : "default"}>{t.status}</Badge>
                  <p className="text-sm font-medium text-white">{t.subject}</p>
                  <span className="ml-auto text-xs text-muted-foreground">{t.user?.email}</span>
                </div>
                <p className="mt-1 text-sm text-muted-foreground">{t.message}</p>
                <Button size="sm" variant="outline" className="mt-2" onClick={() => replyTicket(t)}>Reply</Button>
              </div>
            ))}
            {tickets.length === 0 && <p className="text-sm text-muted-foreground">No tickets.</p>}
          </div>
        </Card>
      ) : tab === "logs" ? (
        <Card>
          <CardTitle>Audit log</CardTitle>
          <div className="mt-3 max-h-[32rem] overflow-y-auto text-sm">
            {logs.map((l) => (
              <div key={l.id} className="flex items-center justify-between border-b border-border/60 py-1.5">
                <span className="text-foreground/90">{l.action}</span>
                <span className="text-xs text-muted-foreground">{l.user?.email ?? "—"} · {formatDate(l.createdAt)}</span>
              </div>
            ))}
          </div>
        </Card>
      ) : null}
    </div>
  );
}

function Metric({ icon, label, value }: { icon: React.ReactNode; label: string; value: React.ReactNode }) {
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
