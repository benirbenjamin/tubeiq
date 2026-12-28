import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Sparkles, Check, X, RotateCcw, History } from "lucide-react";
import { api, apiErrorMessage } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge, EmptyState, Spinner } from "@/components/ui/misc";
import { formatDate } from "@/lib/utils";

interface Recommendation {
  id: string;
  type: string;
  priority: string;
  status: string;
  currentValue?: string | null;
  suggestedValue?: string | null;
  reason: string;
  expectedBenefit?: string | null;
  video?: { id: string; title: string } | null;
  channel?: { id: string; title: string } | null;
  createdAt: string;
}

interface HistoryRow {
  id: string;
  operation: string;
  status: string;
  createdAt: string;
  video?: { title: string } | null;
  error?: string | null;
}

type Tab = "pending" | "applied" | "dismissed" | "history";

const AUTO_APPLICABLE = new Set(["title", "description", "keywords", "channel_description"]);

export default function OptimizationCenter() {
  const [tab, setTab] = useState<Tab>("pending");
  const [recs, setRecs] = useState<Recommendation[]>([]);
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState<Record<string, string>>({});

  async function load() {
    setLoading(true);
    try {
      if (tab === "history") {
        const { data } = await api.get("/optimization/history");
        setHistory(data.history);
      } else {
        const { data } = await api.get("/optimization", { params: { status: tab } });
        setRecs(data.recommendations);
      }
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); /* eslint-disable-next-line */ }, [tab]);

  async function apply(rec: Recommendation) {
    const value = editing[rec.id] ?? rec.suggestedValue ?? undefined;
    if (!confirm(`Apply this ${rec.type} change to YouTube?\n\nCurrent: ${rec.currentValue ?? "—"}\nNew: ${value ?? "—"}`)) return;
    setBusy(rec.id);
    try {
      await api.post(`/optimization/${rec.id}/apply`, { approved: true, overrideValue: value });
      toast.success("Change applied and recorded");
      void load();
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function dismiss(id: string) {
    setBusy(id);
    try {
      await api.post(`/optimization/${id}/dismiss`);
      setRecs((prev) => prev.filter((r) => r.id !== id));
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function rollback(id: string) {
    if (!confirm("Roll back this change? TubeIQ will restore the previous metadata.")) return;
    setBusy(id);
    try {
      await api.post(`/optimization/history/${id}/rollback`, { approved: true });
      toast.success("Rolled back");
      void load();
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  const tabs: { key: Tab; label: string }[] = [
    { key: "pending", label: "Pending" },
    { key: "applied", label: "Applied" },
    { key: "dismissed", label: "Dismissed" },
    { key: "history", label: "History" },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-white">Optimization Center</h1>
        <p className="mt-1 text-sm text-muted-foreground">Approve AI recommendations and apply them to YouTube. Nothing changes without your approval.</p>
      </div>

      <div className="flex gap-1 rounded-lg border border-border p-1">
        {tabs.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`flex-1 rounded-md px-3 py-1.5 text-sm font-medium ${tab === t.key ? "bg-primary text-white" : "text-muted-foreground hover:text-white"}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <Spinner />
      ) : tab === "history" ? (
        history.length === 0 ? (
          <EmptyState icon={<History size={34} />} title="No history yet" description="Applied optimizations will appear here with rollback options." />
        ) : (
          <div className="space-y-2">
            {history.map((h) => (
              <Card key={h.id} className="flex flex-wrap items-center gap-3">
                <Badge variant={h.status === "success" ? "success" : h.status === "failed" ? "danger" : h.status === "rolled_back" ? "warning" : "outline"}>{h.status}</Badge>
                <div className="flex-1">
                  <p className="text-sm text-white">{h.operation.replace(/_/g, " ")}{h.video ? ` · ${h.video.title}` : ""}</p>
                  <p className="text-xs text-muted-foreground">{formatDate(h.createdAt)}{h.error ? ` · ${h.error}` : ""}</p>
                </div>
                {h.status === "success" && (
                  <Button size="sm" variant="outline" loading={busy === h.id} onClick={() => rollback(h.id)}>
                    <RotateCcw size={14} /> Rollback
                  </Button>
                )}
              </Card>
            ))}
          </div>
        )
      ) : recs.length === 0 ? (
        <EmptyState icon={<Sparkles size={34} />} title={`No ${tab} recommendations`} description="Run a channel or video analysis to generate recommendations." />
      ) : (
        <div className="space-y-3">
          {recs.map((r) => (
            <Card key={r.id}>
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={r.priority === "critical" ? "danger" : r.priority === "high" ? "warning" : r.priority === "low" ? "outline" : "default"}>{r.priority}</Badge>
                <Badge variant="purple">{r.type}</Badge>
                <span className="text-sm font-medium text-white">{r.video?.title ?? r.channel?.title ?? "Channel"}</span>
                <span className="ml-auto text-xs text-muted-foreground">{formatDate(r.createdAt)}</span>
              </div>
              <p className="mt-2 text-sm text-foreground/90">{r.reason}</p>
              {r.expectedBenefit && <p className="mt-1 text-xs text-emerald-300">Expected benefit: {r.expectedBenefit}</p>}

              <div className="mt-3 grid gap-2 md:grid-cols-2">
                <div className="rounded-lg border border-border bg-background/40 p-3">
                  <p className="text-xs uppercase text-muted-foreground">Current</p>
                  <p className="mt-1 text-sm text-foreground/80">{r.currentValue ?? "—"}</p>
                </div>
                <div className="rounded-lg border border-primary/30 bg-primary/10 p-3">
                  <p className="text-xs uppercase text-blue-300">Suggested</p>
                  {r.type === "thumbnail" ? (
                    <p className="mt-1 text-sm text-foreground/80">Use the Thumbnail Studio to generate and apply an image.</p>
                  ) : (
                    <textarea
                      className="mt-1 w-full resize-y bg-transparent text-sm text-white outline-none"
                      rows={r.type.includes("description") ? 10 : 2}
                      value={editing[r.id] ?? r.suggestedValue ?? ""}
                      onChange={(e) => setEditing({ ...editing, [r.id]: e.target.value })}
                    />
                  )}
                </div>
              </div>

              {tab === "pending" && (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {AUTO_APPLICABLE.has(r.type) ? (
                    <Button size="sm" variant="gradient" loading={busy === r.id} onClick={() => apply(r)}>
                      <Check size={14} /> Apply
                    </Button>
                  ) : r.type === "thumbnail" ? (
                    <Link to="/thumbnails">
                      <Button size="sm" variant="outline">Open Thumbnail Studio</Button>
                    </Link>
                  ) : (
                    <span className="text-xs text-muted-foreground">
                      This suggestion can't be applied automatically — apply it manually in YouTube Studio or dismiss it.
                    </span>
                  )}
                  <Button size="sm" variant="outline" loading={busy === r.id} onClick={() => dismiss(r.id)}>
                    <X size={14} /> Dismiss
                  </Button>
                </div>
              )}
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
