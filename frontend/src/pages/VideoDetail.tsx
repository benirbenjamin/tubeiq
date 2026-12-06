import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { toast } from "sonner";
import { ArrowLeft, Sparkles, Eye, ThumbsUp, MessageSquare, Clock, ExternalLink } from "lucide-react";
import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from "recharts";
import { api, apiErrorMessage } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Badge, Spinner } from "@/components/ui/misc";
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
  channel: { title: string; avatarUrl?: string | null };
  analytics: Array<{
    date: string; views: number; impressions?: number | null; impressionsCtr?: number | null;
    averageViewPercentage?: number | null; watchTimeMinutes?: number | null;
  }>;
  recommendations: Array<{ id: string; type: string; priority: string; reason: string; suggestedValue?: string | null }>;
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
  const [video, setVideo] = useState<Video | null>(null);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  async function load() {
    if (!id) return;
    setLoading(true);
    try {
      const { data } = await api.get<{ video: Video; analysis: Analysis | null }>(`/videos/${id}`);
      setVideo(data.video);
      setAnalysis(data.analysis);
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

function Assessment({ label, text }: { label: string; text: string }) {
  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-wide text-primary">{label}</p>
      <p className="mt-1 text-foreground/80">{text}</p>
    </div>
  );
}
