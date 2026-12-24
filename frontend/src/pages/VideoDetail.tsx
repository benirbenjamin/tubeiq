import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import {
  ArrowLeft,
  Sparkles,
  Eye,
  ThumbsUp,
  MessageSquare,
  Clock,
  ExternalLink,
  CalendarClock,
  Trash2,
  Save,
} from "lucide-react";
import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from "recharts";
import { api, apiErrorMessage } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Badge, Spinner } from "@/components/ui/misc";
import { CommentsPanel } from "@/components/CommentsPanel";
import { formatNumber, formatDate, formatDuration } from "@/lib/utils";

interface Video {
  id: string;
  youtubeId: string;
  title: string;
  description?: string | null;
  thumbnailUrl?: string | null;
  publishedAt?: string | null;
  durationSeconds: number;
  tags: string[];
  viewCount: number;
  likeCount: number;
  commentCount: number;
  optimizationStatus: string;
  privacyStatus?: string | null;
  uploadStatus?: string | null;
  publishAt?: string | null;
  madeForKids?: boolean | null;
  channel: { title: string; avatarUrl?: string | null };
  analytics: Array<{
    date: string; views: number; impressions?: number | null; impressionsCtr?: number | null;
    averageViewPercentage?: number | null; watchTimeMinutes?: number | null;
  }>;
  recommendations: Array<{ id: string; type: string; priority: string; reason: string; suggestedValue?: string | null }>;
}

interface DescriptionScorePart {
  key: string;
  label: string;
  score: number;
  max: number;
  note: string;
}

interface DescriptionScore {
  score: number;
  breakdown: DescriptionScorePart[];
  issues: Array<{ code: string; severity: string; message: string; fix: string }>;
  suggestions: string[];
}

interface Analysis {
  titleAssessment: string;
  descriptionAssessment: string;
  thumbnailAssessment: string;
  seoAssessment: string;
  strengths: string[];
  weaknesses: string[];
  recommendations: Array<{ type: string; priority: string; reason: string; suggestedValue?: string | null }>;
}

export default function VideoDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [video, setVideo] = useState<Video | null>(null);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [descriptionScore, setDescriptionScore] = useState<DescriptionScore | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [visibility, setVisibility] = useState<"public" | "unlisted" | "private">("public");
  const [scheduleAt, setScheduleAt] = useState("");
  const [statusBusy, setStatusBusy] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);

  async function load() {
    if (!id) return;
    setLoading(true);
    try {
      const { data } = await api.get<{
        video: Video;
        analysis: Analysis | null;
        descriptionScore: DescriptionScore | null;
      }>(`/videos/${id}`);
      setVideo(data.video);
      setAnalysis(data.analysis);
      setDescriptionScore(data.descriptionScore ?? null);
      setVisibility((data.video.privacyStatus as "public" | "unlisted" | "private") ?? "public");
      setScheduleAt(data.video.publishAt ? toLocalInput(data.video.publishAt) : "");
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); /* eslint-disable-next-line */ }, [id]);

  async function analyze() {
    if (!id) return;
    setBusy(true);
    try {
      const { data } = await api.post<{ analysis: Analysis }>(`/videos/${id}/analyze`);
      setAnalysis(data.analysis);
      toast.success("Video analysis complete");
      void load();
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function saveStatus() {
    if (!id || !video) return;
    const scheduledDate = scheduleAt ? new Date(scheduleAt) : null;
    if (scheduledDate && scheduledDate.getTime() <= Date.now() + 60_000) {
      toast.error("Schedule time must be at least one minute in the future");
      return;
    }
    const nextPrivacy = scheduledDate ? "private" : visibility;
    const label = scheduledDate
      ? `Schedule to publish on ${scheduledDate.toLocaleString()}`
      : `Set visibility to ${nextPrivacy}`;
    if (!confirm(`${label}?\n\nThis updates your video on YouTube.`)) return;
    setStatusBusy(true);
    try {
      await api.patch(`/videos/${id}/status`, {
        privacyStatus: nextPrivacy,
        publishAt: scheduledDate ? scheduledDate.toISOString() : null,
        approved: true,
      });
      toast.success(scheduledDate ? "Video scheduled" : `Video set to ${nextPrivacy}`);
      await load();
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setStatusBusy(false);
    }
  }

  async function deleteVideo() {
    if (!id || !video) return;
    if (!confirm(`Permanently delete "${video.title}" from YouTube?\n\nThis cannot be undone.`)) return;
    setDeleteBusy(true);
    try {
      await api.delete(`/videos/${id}`, { data: { approved: true } });
      toast.success("Video deleted");
      navigate("/videos", { replace: true });
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setDeleteBusy(false);
    }
  }

  if (loading) return <Spinner />;
  if (!video) return <div className="text-muted-foreground">Video not found.</div>;

  const chartData = [...video.analytics].reverse().map((a) => ({
    date: a.date.slice(5),
    views: a.views,
    retention: a.averageViewPercentage ?? 0,
  }));

  return (
    <div className="space-y-6">
      <Link to="/videos" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-white">
        <ArrowLeft size={16} /> Back to videos
      </Link>

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="lg:col-span-2 space-y-4">
          <Card className="p-0 overflow-hidden">
            <div className="aspect-video bg-secondary">
              {video.thumbnailUrl && <img src={video.thumbnailUrl} alt="" className="h-full w-full object-cover" />}
            </div>
            <div className="p-5">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={video.privacyStatus === "public" ? "success" : video.privacyStatus === "private" ? "warning" : "outline"} className="capitalize">
                  {video.privacyStatus ?? "visibility unknown"}
                </Badge>
                {video.publishAt && (
                  <Badge variant="purple"><CalendarClock size={12} className="mr-1" /> Scheduled {formatDate(video.publishAt)}</Badge>
                )}
                <Badge variant={video.optimizationStatus === "optimized" ? "success" : "outline"}>{video.optimizationStatus}</Badge>
                <Badge variant="outline">{formatDate(video.publishedAt)}</Badge>
                <Badge variant="outline"><Clock size={12} className="mr-1" /> {formatDuration(video.durationSeconds)}</Badge>
              </div>
              <h1 className="mt-3 text-xl font-bold text-white">{video.title}</h1>
              <a
                href={`https://youtube.com/watch?v=${video.youtubeId}`}
                target="_blank" rel="noreferrer"
                className="mt-1 inline-flex items-center gap-1 text-xs text-primary hover:underline"
              >
                Open on YouTube <ExternalLink size={12} />
              </a>
            </div>
          </Card>

          <div className="grid gap-3 sm:grid-cols-3">
            <MiniStat icon={<Eye size={16} />} label="Views" value={formatNumber(video.viewCount)} />
            <MiniStat icon={<ThumbsUp size={16} />} label="Likes" value={formatNumber(video.likeCount)} />
            <MiniStat icon={<MessageSquare size={16} />} label="Comments" value={formatNumber(video.commentCount)} />
          </div>

          <Card>
            <div className="flex items-center gap-2">
              <CalendarClock size={18} className="text-primary" />
              <CardTitle>Visibility &amp; scheduling</CardTitle>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Set the video public, unlisted or private, or schedule a future publish time. Changes are sent to YouTube only after you confirm.
            </p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-muted-foreground" htmlFor="visibility">Visibility</label>
                <select
                  id="visibility"
                  value={visibility}
                  onChange={(e) => setVisibility(e.target.value as "public" | "unlisted" | "private")}
                  className="h-10 w-full rounded-lg border border-input bg-background/60 px-3 text-sm text-white"
                >
                  <option value="public">Public</option>
                  <option value="unlisted">Unlisted</option>
                  <option value="private">Private</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs text-muted-foreground" htmlFor="schedule">Schedule publish (optional)</label>
                <input
                  id="schedule"
                  type="datetime-local"
                  value={scheduleAt}
                  onChange={(e) => setScheduleAt(e.target.value)}
                  className="h-10 w-full rounded-lg border border-input bg-background/60 px-3 text-sm text-white"
                />
              </div>
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <Button variant="gradient" size="sm" loading={statusBusy} onClick={() => void saveStatus()}>
                <Save size={14} /> {scheduleAt ? "Schedule video" : "Update visibility"}
              </Button>
              {scheduleAt && (
                <Button variant="ghost" size="sm" onClick={() => setScheduleAt("")}>Clear schedule</Button>
              )}
              <Button
                variant="destructive"
                size="sm"
                className="ml-auto"
                loading={deleteBusy}
                onClick={() => void deleteVideo()}
              >
                <Trash2 size={14} /> Delete video
              </Button>
            </div>
            {scheduleAt && (
              <p className="mt-2 text-xs text-amber-300">
                Scheduling keeps the video private until YouTube publishes it at the selected time.
              </p>
            )}
          </Card>

          {descriptionScore && (
            <Card>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle>Description SEO score</CardTitle>
                <Badge variant={descriptionScore.score >= 75 ? "success" : descriptionScore.score >= 50 ? "warning" : "danger"}>
                  {descriptionScore.score}/100
                </Badge>
              </div>
              <div className="mt-4 grid gap-2 sm:grid-cols-2">
                {descriptionScore.breakdown.map((part) => (
                  <div key={part.key}>
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-foreground/80">{part.label}</span>
                      <span className="text-muted-foreground">{part.score}/{part.max}</span>
                    </div>
                    <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-primary to-accent"
                        style={{ width: `${Math.round((part.score / part.max) * 100)}%` }}
                      />
                    </div>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">{part.note}</p>
                  </div>
                ))}
              </div>
              {descriptionScore.issues.length > 0 && (
                <div className="mt-4 space-y-1.5">
                  {descriptionScore.issues.map((issue, i) => (
                    <p key={i} className="text-xs text-amber-300/90">
                      • {issue.message} <span className="text-foreground/70">{issue.fix}</span>
                    </p>
                  ))}
                </div>
              )}
              {descriptionScore.suggestions.length > 0 && (
                <ul className="mt-3 list-disc space-y-1 pl-4 text-xs text-muted-foreground">
                  {descriptionScore.suggestions.map((s, i) => <li key={i}>{s}</li>)}
                </ul>
              )}
            </Card>
          )}

          {chartData.length > 0 && (
            <Card>
              <CardTitle>Views & retention</CardTitle>
              <div className="mt-4 h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1f2a44" />
                    <XAxis dataKey="date" stroke="#64748b" fontSize={11} />
                    <YAxis stroke="#64748b" fontSize={11} />
                    <Tooltip contentStyle={{ background: "#111a2e", border: "1px solid #1f2a44", borderRadius: 8 }} />
                    <Line type="monotone" dataKey="views" stroke="#4f7cff" strokeWidth={2} dot={false} name="Views" />
                    <Line type="monotone" dataKey="retention" stroke="#a78bfa" strokeWidth={2} dot={false} name="Retention %" />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </Card>
          )}

          <Card>
            <CardTitle>Description</CardTitle>
            <pre className="mt-2 whitespace-pre-wrap font-sans text-sm text-foreground/80">
              {video.description || "No description."}
            </pre>
            {video.tags.length > 0 && (
              <div className="mt-4 flex flex-wrap gap-1.5">
                {video.tags.map((t) => <Badge key={t} variant="outline">{t}</Badge>)}
              </div>
            )}
          </Card>

          <Card>
            <div className="mb-3 flex items-center gap-2">
              <MessageSquare size={18} className="text-primary" />
              <CardTitle>Comments &amp; AI replies</CardTitle>
            </div>
            <CommentsPanel videoId={video.id} videoTitle={video.title} />
          </Card>
        </div>

        <div className="space-y-4">
          <Card>
            <div className="flex items-center justify-between">
              <CardTitle>AI analysis</CardTitle>
              <Button size="sm" variant="gradient" loading={busy} onClick={analyze}>
                <Sparkles size={14} /> Analyze
              </Button>
            </div>
            {analysis ? (
              <div className="mt-4 space-y-4 text-sm">
                <Assessment label="Title" text={analysis.titleAssessment} />
                <Assessment label="Description" text={analysis.descriptionAssessment} />
                <Assessment label="Thumbnail" text={analysis.thumbnailAssessment} />
                <Assessment label="SEO" text={analysis.seoAssessment} />
              </div>
            ) : (
              <p className="mt-4 text-sm text-muted-foreground">No analysis yet. Run one to get AI insights.</p>
            )}
          </Card>

          {video.recommendations.length > 0 && (
            <Card>
              <CardTitle>Pending recommendations</CardTitle>
              <div className="mt-3 space-y-2">
                {video.recommendations.map((r) => (
                  <div key={r.id} className="rounded-lg border border-border bg-background/40 p-3 text-sm">
                    <div className="flex items-center gap-2">
                      <Badge variant={r.priority === "critical" ? "danger" : r.priority === "high" ? "warning" : "default"}>{r.priority}</Badge>
                      <span className="text-xs text-muted-foreground">{r.type}</span>
                    </div>
                    <p className="mt-1 text-foreground/90">{r.reason}</p>
                  </div>
                ))}
              </div>
              <Link to="/optimization" className="mt-3 inline-block text-xs text-primary hover:underline">Go to Optimization Center →</Link>
            </Card>
          )}

          <Link to="/seo"><Button className="w-full" variant="outline"><Sparkles size={16} /> Open Video SEO tools</Button></Link>
          <Link to="/audit"><Button className="w-full" variant="outline"><Sparkles size={16} /> Open Content Audit</Button></Link>
          <Link to="/comments"><Button className="w-full" variant="outline"><MessageSquare size={16} /> All comments</Button></Link>
        </div>
      </div>
    </div>
  );
}

function MiniStat({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <Card className="flex items-center gap-3">
      <div className="rounded-lg bg-primary/10 p-2 text-primary">{icon}</div>
      <div>
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className="text-lg font-bold text-white">{value}</p>
      </div>
    </Card>
  );
}

function toLocalInput(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function Assessment({ label, text }: { label: string; text: string }) {
  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-wide text-primary">{label}</p>
      <p className="mt-1 text-foreground/80">{text}</p>
    </div>
  );
}
