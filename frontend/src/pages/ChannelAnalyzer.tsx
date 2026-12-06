import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Activity, RefreshCw, Sparkles, AlertTriangle, TrendingUp, ThumbsUp } from "lucide-react";
import { api, apiErrorMessage } from "@/lib/api";
import { useChannels } from "@/hooks/useChannels";
import { ChannelSelector } from "@/components/ChannelSelector";
import { Button } from "@/components/ui/button";
import { Card, CardTitle, CardDescription } from "@/components/ui/card";
import { ScoreRing, StatCard } from "@/components/ui/score";
import { Badge, EmptyState, Spinner } from "@/components/ui/misc";
import { cn, scoreColor } from "@/lib/utils";

interface Category { key: string; label: string; score: number; explanation: string }
interface Health {
  overall: number;
  categories: Category[];
  strengths: string[];
  weaknesses: string[];
  criticalProblems: string[];
  opportunities: string[];
}
interface Analysis {
  summary: string;
  niche: string;
  strengths: string[];
  weaknesses: string[];
  criticalProblems: string[];
  opportunities: string[];
  categoryNotes: Record<string, string>;
  priorityRecommendations: Array<{
    type: string; priority: string; reason: string; suggestedValue?: string | null;
  }>;
}

export default function ChannelAnalyzer() {
  const { channels, loading, active, activeId, setActiveId } = useChannels();
  const [health, setHealth] = useState<Health | null>(null);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [busy, setBusy] = useState(false);
  const [fetching, setFetching] = useState(false);

  useEffect(() => {
    if (!activeId) return;
    setFetching(true);
    (async () => {
      try {
        const [h, c] = await Promise.all([
          api.get<{ health: Health }>(`/channels/${activeId}/health`),
          api.get<{ analysis: { analysis: Analysis; health: Health } | null }>(`/channels/${activeId}`),
        ]);
        setHealth(h.data.health);
        setAnalysis(c.data.analysis?.analysis ?? null);
      } catch (err) {
        toast.error(apiErrorMessage(err));
      } finally {
        setFetching(false);
      }
    })();
  }, [activeId]);

  async function analyze() {
    if (!activeId) return;
    setBusy(true);
    try {
      const { data } = await api.post<{ analysis: Analysis; health: Health }>(`/channels/${activeId}/analyze`);
      setAnalysis(data.analysis);
      setHealth(data.health);
      toast.success("AI channel analysis complete");
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <Spinner />;
  if (!channels.length) {
    return <EmptyState title="No channel connected" description="Connect a YouTube channel to analyze it." action={<Link to="/channels"><Button variant="gradient">Connect channel</Button></Link>} />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white">Channel Analyzer</h1>
          <p className="mt-1 text-sm text-muted-foreground">Deterministic scores + AI interpretation from real data.</p>
        </div>
        <div className="flex items-center gap-2">
          <ChannelSelector channels={channels} activeId={activeId} onChange={setActiveId} />
          <Button variant="gradient" loading={busy} onClick={analyze}>
            <Sparkles size={16} /> Run AI analysis
          </Button>
        </div>
      </div>

      {fetching && !health ? (
        <Spinner />
      ) : health ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card className="flex items-center justify-center">
              <ScoreRing score={health.overall} size={140} label="overall" />
            </Card>
            <StatCard label="Channel" value={active?.title ?? "—"} hint={analysis?.niche} icon={<Activity size={18} />} />
            <StatCard label="Strengths" value={health.strengths.length} icon={<ThumbsUp size={18} />} />
            <StatCard label="Critical issues" value={health.criticalProblems.length} icon={<AlertTriangle size={18} />} />
          </div>

          <Card>
            <CardTitle>Category scores</CardTitle>
            <CardDescription>Scores are computed from real stored metrics; hover for the calculation.</CardDescription>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {health.categories.map((c) => (
                <div key={c.key} className="rounded-xl border border-border bg-background/40 p-4" title={c.explanation}>
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium text-foreground/90">{c.label}</span>
                    <span className={cn("text-lg font-bold", scoreColor(c.score))}>{c.score}</span>
                  </div>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                    <div className={cn("h-full rounded-full", c.score >= 60 ? "bg-primary" : c.score >= 40 ? "bg-amber-400" : "bg-red-400")} style={{ width: `${c.score}%` }} />
                  </div>
                  <p className="mt-2 line-clamp-2 text-xs text-muted-foreground">{c.explanation}</p>
                </div>
              ))}
            </div>
          </Card>

          {analysis ? (
            <>
              <Card>
                <CardTitle>AI summary</CardTitle>
                <p className="mt-2 text-sm leading-relaxed text-foreground/90">{analysis.summary}</p>
              </Card>
              <div className="grid gap-4 lg:grid-cols-3">
                <InsightList title="Strengths" items={analysis.strengths} variant="success" icon={<TrendingUp size={16} />} />
                <InsightList title="Weaknesses" items={analysis.weaknesses} variant="warning" icon={<AlertTriangle size={16} />} />
                <InsightList title="Opportunities" items={analysis.opportunities} variant="default" icon={<Sparkles size={16} />} />
              </div>
              <Card>
                <div className="flex items-center justify-between">
                  <CardTitle>Priority recommendations</CardTitle>
                  <Link to="/optimization" className="text-xs text-primary hover:underline">Open Optimization Center →</Link>
                </div>
                <div className="mt-4 space-y-2">
                  {analysis.priorityRecommendations.map((r, i) => (
                    <div key={i} className="flex items-start gap-3 rounded-lg border border-border bg-background/40 p-3">
                      <Badge variant={r.priority === "critical" ? "danger" : r.priority === "high" ? "warning" : "default"}>{r.priority}</Badge>
                      <div className="min-w-0">
                        <p className="text-sm text-foreground/90">{r.reason}</p>
                        {r.suggestedValue && <p className="mt-1 text-xs text-muted-foreground">Suggested: {r.suggestedValue}</p>}
                      </div>
                      <span className="ml-auto text-xs text-muted-foreground">{r.type}</span>
                    </div>
                  ))}
                </div>
              </Card>
            </>
          ) : (
            <Card>
              <div className="flex flex-col items-center gap-3 py-8 text-center">
                <Sparkles size={28} className="text-primary" />
                <p className="text-sm text-muted-foreground">No AI analysis yet. Run one to get qualitative insights and recommendations.</p>
                <Button variant="gradient" loading={busy} onClick={analyze}>Run AI analysis</Button>
              </div>
            </Card>
          )}
        </>
      ) : (
        <EmptyState title="No analysis data" description="Sync this channel first to load real metrics." action={<RefreshCw size={20} />} />
      )}
    </div>
  );
}

function InsightList({
  title, items, variant, icon,
}: {
  title: string;
  items: string[];
  variant: "success" | "warning" | "default";
  icon: React.ReactNode;
}) {
  return (
    <Card>
      <div className="flex items-center gap-2">
        <span className="text-primary">{icon}</span>
        <CardTitle>{title}</CardTitle>
      </div>
      <ul className="mt-3 space-y-2">
        {items.length === 0 && <li className="text-sm text-muted-foreground">None identified.</li>}
        {items.map((it, i) => (
          <li key={i} className="flex gap-2 text-sm text-foreground/90">
            <Badge variant={variant} className="mt-0.5">{i + 1}</Badge>
            <span>{it}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
