import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import {
  AlertTriangle,
  CheckCircle2,
  FileSearch,
  Lightbulb,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import { api, apiErrorMessage } from "@/lib/api";
import { useChannels } from "@/hooks/useChannels";
import { ChannelSelector } from "@/components/ChannelSelector";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { Badge, EmptyState, Progress, Spinner } from "@/components/ui/misc";
import { ScoreRing, StatCard } from "@/components/ui/score";

type Severity = "low" | "medium" | "high" | "critical";

interface Issue {
  code: string;
  severity: Severity;
  message: string;
  fix: string;
}

interface ScorePart {
  key: string;
  label: string;
  score: number;
  max: number;
  note: string;
}

interface VideoAudit {
  videoId: string;
  title: string;
  score: number;
  descriptionScore: { score: number; breakdown: ScorePart[]; issues: Issue[]; suggestions: string[] };
  titleIssues: Issue[];
  tagIssues: Issue[];
  textIssues: Issue[];
  issues: Issue[];
}

interface ChannelAudit {
  generatedAt: string;
  overallContentScore: number;
  descriptionScores: Array<{ videoId: string; title: string; score: number; issues: number }>;
  videoAudits: VideoAudit[];
  unusualText: {
    affectedVideos: number;
    findings: Array<{ videoId: string; title: string; issue: Issue }>;
  };
  monetization: {
    riskScore: number;
    riskLevel: "low" | "medium" | "high";
    reasons: string[];
    actions: string[];
  };
  reusedContent: {
    likelihood: number;
    level: "low" | "medium" | "high";
    signals: string[];
    actions: string[];
  };
  contentStrategy: {
    score: number;
    assessment: string;
    strengths: string[];
    gaps: string[];
    recommendations: string[];
  };
  coreIssues: Issue[];
  boostOpportunities: Array<{ videoId: string; title: string; reason: string; action: string }>;
}

interface AiAudit {
  summary: string;
  monetization: { riskLevel: string; explanation: string; actions: string[] };
  reusedContent: { likelihood: number; explanation: string; signals: string[]; actions: string[] };
  unusualText: { summary: string; findings: string[]; actions: string[] };
  contentStrategy: { assessment: string; strengths: string[]; gaps: string[]; pillars: string[] };
  boostStrategy: {
    goal: string;
    steps: Array<{ priority: "high" | "medium" | "low"; title: string; action: string; expectedImpact: string }>;
    videoFixes: Array<{ videoTitle: string; issue: string; fix: string }>;
  };
  quickWins: string[];
}

const severityVariant: Record<Severity, "danger" | "warning" | "default" | "outline"> = {
  critical: "danger",
  high: "danger",
  medium: "warning",
  low: "outline",
};

const levelVariant: Record<string, "success" | "warning" | "danger"> = {
  low: "success",
  medium: "warning",
  high: "danger",
};

export default function ContentAudit() {
  const { channels, activeId, setActiveId, loading } = useChannels();
  const [audit, setAudit] = useState<ChannelAudit | null>(null);
  const [ai, setAi] = useState<AiAudit | null>(null);
  const [fetching, setFetching] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [applyBusy, setApplyBusy] = useState(false);

  const load = useCallback(async () => {
    if (!activeId) return;
    setFetching(true);
    try {
      const { data } = await api.get<{ audit: ChannelAudit }>(`/channels/${activeId}/audit`);
      setAudit(data.audit);
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setFetching(false);
    }
  }, [activeId]);

  useEffect(() => {
    setAi(null);
    setAudit(null);
    void load();
  }, [load]);

  async function runAiAudit() {
    if (!activeId) return;
    setAiBusy(true);
    try {
      const { data } = await api.post<{ audit: ChannelAudit; ai: AiAudit }>("/ai/content-audit", {
        channelId: activeId,
      });
      setAudit(data.audit);
      setAi(data.ai);
      toast.success("Deep AI audit and boost strategy ready");
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setAiBusy(false);
    }
  }

  async function applyAll() {
    if (!activeId) return;
    if (
      !confirm(
        "Apply ALL audited changes to YouTube?\n\nThis will update your channel title/description/keywords and rewrite up to 6 flagged videos (titles, descriptions and tags) using AI. You can review the history and roll back supported changes in the Optimization Center.",
      )
    ) {
      return;
    }
    setApplyBusy(true);
    try {
      const { data } = await api.post<{
        usedAi: boolean;
        aiError?: string | null;
        applied: Array<{ scope: string; id: string; title: string }>;
        failed: Array<{ scope: string; id: string; title: string; error?: string }>;
        unchanged: Array<{ scope: string; id: string; title: string }>;
        summary: { appliedCount: number; failedCount: number; unchangedCount: number; channelUpdated: boolean; videosUpdated: number };
      }>(`/channels/${activeId}/audit/apply-all`, { approved: true });

      const s = data.summary;
      if (data.failed.length > 0) {
        toast.warning(
          `Applied ${s.appliedCount} change${s.appliedCount === 1 ? "" : "s"} to YouTube, but ${s.failedCount} failed. Check the details and try again.`,
        );
      } else if (s.appliedCount > 0) {
        toast.success(
          `Applied ${s.appliedCount} change${s.appliedCount === 1 ? "" : "s"} to YouTube (${s.channelUpdated ? "channel branding updated" : ""}${s.channelUpdated && s.videosUpdated ? ", " : ""}${s.videosUpdated ? `${s.videosUpdated} video${s.videosUpdated === 1 ? "" : "s"} updated` : ""}).`,
        );
      } else {
        toast.message("No changes needed — your channel already looks clean.");
      }
      if (!data.usedAi && data.aiError) {
        toast.warning(`AI fixes were unavailable (${data.aiError}); safe text cleanup was applied instead.`);
      }
      await load();
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setApplyBusy(false);
    }
  }

  if (loading) return <Spinner />;
  if (!channels.length) {
    return (
      <EmptyState
        icon={<FileSearch size={38} />}
        title="No channel connected"
        description="Connect a YouTube channel to audit content quality, monetization risk and growth opportunities."
        action={<Link to="/channels"><Button variant="gradient">Connect channel</Button></Link>}
      />
    );
  }

  const risk = audit?.monetization.riskLevel ?? "low";
  const reused = audit?.reusedContent.level ?? "low";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white">Content Audit &amp; Monetization</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Find core issues, unusual text, reused-content signals, monetization risks and a plan to boost views.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" loading={fetching} onClick={() => void load()}>
            <RefreshCw size={14} /> Rescan
          </Button>
          <ChannelSelector channels={channels} activeId={activeId} onChange={setActiveId} />
        </div>
      </div>

      {fetching && !audit ? (
        <Spinner />
      ) : !audit ? (
        <EmptyState title="No audit yet" description="Select a synced channel to run the audit." />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Card className="flex items-center gap-4">
              <ScoreRing score={audit.overallContentScore} size={92} label="Content" />
              <div>
                <p className="text-sm font-semibold text-white">Overall content score</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Metadata, strategy, engagement and risk combined.
                </p>
              </div>
            </Card>
            <StatCard
              label="Monetization risk"
              value={<span className="capitalize">{risk}</span>}
              hint={`Risk score ${audit.monetization.riskScore}/100`}
              icon={<ShieldAlert size={20} />}
            />
            <StatCard
              label="Reused content likelihood"
              value={<span className="capitalize">{reused}</span>}
              hint={`${audit.reusedContent.likelihood}/100 signal strength`}
              icon={<AlertTriangle size={20} />}
            />
            <StatCard
              label="Content strategy"
              value={`${audit.contentStrategy.score}/100`}
              hint={audit.contentStrategy.assessment}
              icon={<TrendingUp size={20} />}
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Button variant="gradient" loading={aiBusy} onClick={() => void runAiAudit()}>
              <Sparkles size={16} /> Run deep AI audit &amp; video boost strategy
            </Button>
            <Button variant="outline" loading={applyBusy} onClick={() => void applyAll()}>
              <CheckCircle2 size={16} /> Apply all audited changes
            </Button>
            <span className="text-xs text-muted-foreground">
              Apply updates your channel branding and up to 6 flagged videos on YouTube after confirmation.
            </span>
          </div>

          {audit.coreIssues.length > 0 && (
            <Card>
              <div className="flex items-center gap-2">
                <AlertTriangle size={18} className="text-amber-400" />
                <CardTitle>Core issues to fix first</CardTitle>
              </div>
              <div className="mt-4 space-y-2">
                {audit.coreIssues.map((issue, i) => (
                  <div key={`${issue.code}-${i}`} className="rounded-lg border border-border bg-background/40 p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={severityVariant[issue.severity]}>{issue.severity}</Badge>
                      <span className="text-xs uppercase tracking-wide text-muted-foreground">{issue.code.replace(/_/g, " ")}</span>
                    </div>
                    <p className="mt-1.5 text-sm text-white">{issue.message}</p>
                    <p className="mt-1 text-xs text-emerald-300/90">Fix: {issue.fix}</p>
                  </div>
                ))}
              </div>
            </Card>
          )}

          <div className="grid gap-5 lg:grid-cols-2">
            <Card>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldAlert size={18} className="text-red-300" />
                  <CardTitle>Monetization risk</CardTitle>
                </div>
                <Badge variant={levelVariant[risk]}>{risk} risk</Badge>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                This is a signal-based estimate, not YouTube's internal review result.
              </p>
              <Progress value={audit.monetization.riskScore} className="mt-3" />
              <h4 className="mt-4 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Reasons</h4>
              <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm text-foreground/85">
                {audit.monetization.reasons.map((r, i) => <li key={i}>{r}</li>)}
              </ul>
              <h4 className="mt-4 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Actions</h4>
              <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm text-foreground/85">
                {audit.monetization.actions.map((r, i) => <li key={i}>{r}</li>)}
              </ul>
            </Card>

            <Card>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <AlertTriangle size={18} className="text-amber-300" />
                  <CardTitle>Reused content likelihood</CardTitle>
                </div>
                <Badge variant={levelVariant[reused]}>{reused}</Badge>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                Higher = more duplicate or unoriginal metadata signals found automatically.
              </p>
              <Progress value={audit.reusedContent.likelihood} className="mt-3" />
              <h4 className="mt-4 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Signals</h4>
              <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm text-foreground/85">
                {audit.reusedContent.signals.map((r, i) => <li key={i}>{r}</li>)}
              </ul>
              <h4 className="mt-4 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Actions</h4>
              <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm text-foreground/85">
                {audit.reusedContent.actions.map((r, i) => <li key={i}>{r}</li>)}
              </ul>
            </Card>
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <Card>
              <div className="flex items-center gap-2">
                <FileSearch size={18} className="text-primary" />
                <CardTitle>Unusual text in content</CardTitle>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {audit.unusualText.affectedVideos} video{audit.unusualText.affectedVideos === 1 ? "" : "s"} flagged for
                hidden characters, excessive emoji/symbols, ALL CAPS, keyword stuffing or repeated text.
              </p>
              {audit.unusualText.findings.length === 0 ? (
                <p className="mt-4 flex items-center gap-2 text-sm text-emerald-300">
                  <CheckCircle2 size={16} /> No unusual text patterns detected in stored titles and descriptions.
                </p>
              ) : (
                <div className="mt-3 space-y-2">
                  {audit.unusualText.findings.slice(0, 10).map((f, i) => (
                    <div key={`${f.videoId}-${i}`} className="rounded-lg border border-border bg-background/40 p-3">
                      <div className="flex items-center gap-2">
                        <Badge variant={severityVariant[f.issue.severity]}>{f.issue.severity}</Badge>
                        <Link to={`/videos/${f.videoId}`} className="truncate text-sm font-medium text-white hover:underline">
                          {f.title}
                        </Link>
                      </div>
                      <p className="mt-1 text-xs text-foreground/80">{f.issue.message}</p>
                      <p className="mt-0.5 text-xs text-emerald-300/90">Fix: {f.issue.fix}</p>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <Card>
              <div className="flex items-center gap-2">
                <Lightbulb size={18} className="text-primary" />
                <CardTitle>Content strategy</CardTitle>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">{audit.contentStrategy.assessment}</p>
              <Progress value={audit.contentStrategy.score} className="mt-3" />
              {audit.contentStrategy.strengths.length > 0 && (
                <>
                  <h4 className="mt-4 text-xs font-semibold uppercase tracking-wide text-emerald-300">Strengths</h4>
                  <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm text-foreground/85">
                    {audit.contentStrategy.strengths.map((s, i) => <li key={i}>{s}</li>)}
                  </ul>
                </>
              )}
              {audit.contentStrategy.gaps.length > 0 && (
                <>
                  <h4 className="mt-4 text-xs font-semibold uppercase tracking-wide text-amber-300">Gaps</h4>
                  <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm text-foreground/85">
                    {audit.contentStrategy.gaps.map((s, i) => <li key={i}>{s}</li>)}
                  </ul>
                </>
              )}
              <h4 className="mt-4 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Recommendations</h4>
              <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm text-foreground/85">
                {audit.contentStrategy.recommendations.map((s, i) => <li key={i}>{s}</li>)}
              </ul>
            </Card>
          </div>

          {audit.boostOpportunities.length > 0 && (
            <Card>
              <div className="flex items-center gap-2">
                <TrendingUp size={18} className="text-emerald-300" />
                <CardTitle>Ways to boost views</CardTitle>
              </div>
              <div className="mt-3 space-y-2">
                {audit.boostOpportunities.map((o, i) => (
                  <div key={`${o.videoId}-${i}`} className="rounded-lg border border-border bg-background/40 p-3">
                    <Link to={`/videos/${o.videoId}`} className="text-sm font-medium text-white hover:underline">
                      {o.title}
                    </Link>
                    <p className="mt-1 text-xs text-amber-300/90">{o.reason}</p>
                    <p className="mt-0.5 text-xs text-foreground/80">{o.action}</p>
                  </div>
                ))}
              </div>
            </Card>
          )}

          {audit.descriptionScores.length > 0 && (
            <Card>
              <CardTitle>Description scores (lowest first)</CardTitle>
              <CardDescription className="mt-1">
                Deterministic 0–100 score per video description; open a video to see the breakdown and rewrite it.
              </CardDescription>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {audit.descriptionScores.map((d) => (
                  <Link
                    key={d.videoId}
                    to={`/videos/${d.videoId}`}
                    className="flex items-center justify-between gap-3 rounded-lg border border-border bg-background/40 px-3 py-2 text-sm hover:border-primary/40"
                  >
                    <span className="line-clamp-1 text-white">{d.title}</span>
                    <span className="flex shrink-0 items-center gap-2">
                      <Badge variant={d.score >= 75 ? "success" : d.score >= 50 ? "warning" : "danger"}>{d.score}/100</Badge>
                      {d.issues > 0 && <span className="text-xs text-muted-foreground">{d.issues} issue{d.issues === 1 ? "" : "s"}</span>}
                    </span>
                  </Link>
                ))}
              </div>
            </Card>
          )}

          {!ai && (
            <Card>
              <CardTitle>Deep AI audit &amp; video boost strategy</CardTitle>
              <CardDescription className="mt-1">
                Run the AI auditor to explain these findings, estimate reused-content likelihood and build a prioritized
                plan to improve titles, thumbnails, hooks and distribution.
              </CardDescription>
            </Card>
          )}

          {ai && (
            <div className="space-y-5">
              <Card>
                <div className="flex items-center gap-2">
                  <Sparkles size={18} className="text-primary" />
                  <CardTitle>AI summary</CardTitle>
                </div>
                <p className="mt-3 text-sm leading-relaxed text-foreground/85">{ai.summary}</p>
                {ai.quickWins.length > 0 && (
                  <>
                    <h4 className="mt-4 text-xs font-semibold uppercase tracking-wide text-primary">Quick wins</h4>
                    <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm text-foreground/85">
                      {ai.quickWins.map((w, i) => <li key={i}>{w}</li>)}
                    </ul>
                  </>
                )}
              </Card>

              <div className="grid gap-5 lg:grid-cols-2">
                <Card>
                  <CardTitle>AI monetization review</CardTitle>
                  <p className="mt-2 text-sm text-foreground/85">{ai.monetization.explanation}</p>
                  <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-foreground/85">
                    {ai.monetization.actions.map((a, i) => <li key={i}>{a}</li>)}
                  </ul>
                </Card>
                <Card>
                  <CardTitle>AI reused-content review — {ai.reusedContent.likelihood}/100</CardTitle>
                  <p className="mt-2 text-sm text-foreground/85">{ai.reusedContent.explanation}</p>
                  {ai.reusedContent.signals.length > 0 && (
                    <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-foreground/85">
                      {ai.reusedContent.signals.map((a, i) => <li key={i}>{a}</li>)}
                    </ul>
                  )}
                  <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-emerald-300/90">
                    {ai.reusedContent.actions.map((a, i) => <li key={i}>{a}</li>)}
                  </ul>
                </Card>
                <Card>
                  <CardTitle>AI unusual-text review</CardTitle>
                  <p className="mt-2 text-sm text-foreground/85">{ai.unusualText.summary}</p>
                  {ai.unusualText.findings.length > 0 && (
                    <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-amber-300/90">
                      {ai.unusualText.findings.map((a, i) => <li key={i}>{a}</li>)}
                    </ul>
                  )}
                  <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-foreground/85">
                    {ai.unusualText.actions.map((a, i) => <li key={i}>{a}</li>)}
                  </ul>
                </Card>
                <Card>
                  <CardTitle>AI content strategy</CardTitle>
                  <p className="mt-2 text-sm text-foreground/85">{ai.contentStrategy.assessment}</p>
                  {ai.contentStrategy.pillars.length > 0 && (
                    <>
                      <h4 className="mt-3 text-xs font-semibold uppercase tracking-wide text-primary">Content pillars</h4>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {ai.contentStrategy.pillars.map((p, i) => <Badge key={i} variant="purple">{p}</Badge>)}
                      </div>
                    </>
                  )}
                  {ai.contentStrategy.strengths.length > 0 && (
                    <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-emerald-300/90">
                      {ai.contentStrategy.strengths.map((a, i) => <li key={i}>{a}</li>)}
                    </ul>
                  )}
                  {ai.contentStrategy.gaps.length > 0 && (
                    <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-amber-300/90">
                      {ai.contentStrategy.gaps.map((a, i) => <li key={i}>{a}</li>)}
                    </ul>
                  )}
                </Card>
              </div>

              <Card>
                <div className="flex items-center gap-2">
                  <TrendingUp size={18} className="text-emerald-300" />
                  <CardTitle>Video boost strategy</CardTitle>
                </div>
                <p className="mt-2 text-sm text-foreground/85"><strong className="text-white">Goal:</strong> {ai.boostStrategy.goal}</p>
                <div className="mt-4 space-y-2">
                  {ai.boostStrategy.steps.map((s, i) => (
                    <div key={i} className="rounded-lg border border-border bg-background/40 p-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={s.priority === "high" ? "danger" : s.priority === "medium" ? "warning" : "outline"}>{s.priority}</Badge>
                        <p className="text-sm font-semibold text-white">{s.title}</p>
                      </div>
                      <p className="mt-1 text-sm text-foreground/85">{s.action}</p>
                      <p className="mt-1 text-xs text-emerald-300/90">Expected impact: {s.expectedImpact}</p>
                    </div>
                  ))}
                </div>
                {ai.boostStrategy.videoFixes.length > 0 && (
                  <>
                    <h4 className="mt-5 text-xs font-semibold uppercase tracking-wide text-primary">Specific video fixes</h4>
                    <div className="mt-2 grid gap-2 md:grid-cols-2">
                      {ai.boostStrategy.videoFixes.map((v, i) => (
                        <div key={i} className="rounded-lg border border-border bg-background/40 p-3">
                          <p className="text-sm font-medium text-white">{v.videoTitle}</p>
                          <p className="mt-1 text-xs text-amber-300/90">Issue: {v.issue}</p>
                          <p className="mt-0.5 text-xs text-foreground/85">Fix: {v.fix}</p>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </Card>
            </div>
          )}
        </>
      )}
    </div>
  );
}
