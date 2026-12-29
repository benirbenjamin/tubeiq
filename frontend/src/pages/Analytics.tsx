import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Eye, Clock, UserPlus, TrendingUp, CalendarDays, BarChart3, RefreshCw } from "lucide-react";
import {
  AreaChart, Area, LineChart, Line, BarChart, Bar,
  XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid,
} from "recharts";
import { api, apiErrorMessage } from "@/lib/api";
import { useChannels } from "@/hooks/useChannels";
import { ChannelSelector } from "@/components/ChannelSelector";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { StatCard } from "@/components/ui/score";
import { Badge, EmptyState, Progress, Spinner } from "@/components/ui/misc";
import { formatNumber } from "@/lib/utils";

interface SeriesPoint {
  date: string;
  views: number;
  watchTimeMinutes: number;
  netSubscribers: number;
  averageViewPercentage: number;
}
interface DayStat {
  dayIndex: number;
  day: string;
  videoCount: number;
  avgViews: number;
  avgViewsPerDay: number;
  avgEngagementRate: number;
}
interface HourStat {
  hour: number;
  label: string;
  videoCount: number;
  avgViews: number;
  avgViewsPerDay: number;
}
interface UploadSlot {
  dayIndex: number;
  day: string;
  slot: string;
  hourStart: number;
  hourEnd: number;
  label: string;
  videoCount: number;
  avgViews: number;
  avgViewsPerDay: number;
  relativeLiftPercent: number;
  confidence: "high" | "medium" | "low";
  examples: Array<{ id: string; title: string; views: number }>;
}
interface AudienceDay {
  dayIndex: number;
  day: string;
  views: number;
  share: number;
}
interface VideoPattern {
  title: string;
  detail: string;
  evidence: string;
}
interface VideoHighlight {
  id: string;
  title: string;
  views: number;
  viewsPerDay: number;
  ctr: number | null;
  retention: number | null;
  publishedAt?: string;
}
interface AnalyticsInsights {
  timezoneOffsetMinutes: number;
  generatedAt: string;
  sampleSize: number;
  totalVideos: number;
  methodology: string[];
  caveats: string[];
  bestDays: DayStat[];
  bestHours: HourStat[];
  recommendedSlots: UploadSlot[];
  audienceActiveDays: AudienceDay[];
  audienceNote: string;
  facts: string[];
  uploadCadence: {
    uploadsPerWeek: number;
    averageGapDays: number | null;
    mostActiveDays: string[];
    lastUploadDaysAgo: number | null;
  };
  videoPatterns: VideoPattern[];
  topVideos: VideoHighlight[];
  underperformers: VideoHighlight[];
}

interface AnalyticsData {
  series: SeriesPoint[];
  totals: { views: number; watchTimeMinutes: number; netSubscribers: number };
  videoPerformance: Array<{ id: string; title: string; views: number; periodViews: number; ctr: number | null; retention: number | null }>;
  hasAnalytics: boolean;
  channelStats?: { views: number; subscribers: number; videos: number };
  insights?: AnalyticsInsights;
}

const ranges = [
  { label: "7 days", value: 7 },
  { label: "28 days", value: 28 },
  { label: "90 days", value: 90 },
  { label: "365 days", value: 365 },
];

export default function Analytics({ focus }: { focus?: "timing" } = {}) {
  const { channels, activeId, setActiveId, loading } = useChannels();
  const [range, setRange] = useState(28);
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [fetching, setFetching] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const autoSyncRef = useRef<string | null>(null);

  useEffect(() => {
    if (!activeId) return;
    setFetching(true);
    (async () => {
      try {
        const { data } = await api.get<AnalyticsData>(`/analytics/channel/${activeId}`, {
          params: { range, tzOffset: -new Date().getTimezoneOffset() },
        });
        setData(data);
        // Existing channels synced before the analytics fix have empty daily
        // rows — auto-sync once so real data appears without manual steps.
        if (!data.hasAnalytics && autoSyncRef.current !== activeId) {
          autoSyncRef.current = activeId;
          void syncAnalytics(true);
        }
      } catch (err) {
        toast.error(apiErrorMessage(err));
      } finally {
        setFetching(false);
      }
    })();
  }, [activeId, range, refreshKey]);

  async function syncAnalytics(auto = false) {
    if (!activeId) return;
    setSyncing(true);
    try {
      if (auto) toast.message("Syncing YouTube Analytics data…");
      const { data } = await api.post(`/channels/${activeId}/sync`);
      if (data.background) {
        toast.message("Sync started — analytics will update shortly");
        setTimeout(() => setRefreshKey((k) => k + 1), 5000);
      } else {
        toast.success("Channel data and analytics synced");
        setRefreshKey((k) => k + 1);
      }
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setSyncing(false);
    }
  }

  if (loading) return <Spinner />;
  if (!channels.length) return <EmptyState title="No channel connected" description="Connect a channel to view analytics." />;

  const tooltipStyle = { background: "#111a2e", border: "1px solid #1f2a44", borderRadius: 8 };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white">
            {focus === "timing" ? "Upload Timing & View Likelihood" : "Analytics"}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {focus === "timing"
              ? "Best upload times, audience-active days and view-likelihood analysis from your channel data."
              : "Real metrics from YouTube Analytics."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" loading={syncing} onClick={() => void syncAnalytics(false)}>
            <RefreshCw size={14} /> Sync analytics
          </Button>
          <ChannelSelector channels={channels} activeId={activeId} onChange={setActiveId} />
          <div className="flex gap-1 rounded-lg border border-border p-1">
            {ranges.map((r) => (
              <button
                key={r.value}
                onClick={() => setRange(r.value)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium ${range === r.value ? "bg-primary text-white" : "text-muted-foreground hover:text-white"}`}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {fetching ? (
        <Spinner />
      ) : !data?.hasAnalytics &&
        !(data?.insights?.sampleSize || data?.insights?.audienceActiveDays.some((d) => d.views > 0)) ? (
        <EmptyState
          title="Analytics not available yet"
          description="YouTube Analytics may take time to populate for new channels, or the account may lack analytics scope. Re-connect the channel to grant analytics access."
        />
      ) : (
        <>
          {!data.hasAnalytics && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-200">
              <p className="font-semibold">YouTube Analytics daily data is not synced for this range yet.</p>
              <p className="mt-1 text-xs text-amber-200/80">
                The numbers below use your real synced channel stats and video data. Click <strong>Sync analytics</strong> to fetch daily views, watch time and subscribers from YouTube Analytics.
              </p>
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-3">
            {data.hasAnalytics ? (
              <>
                <StatCard label="Views" value={formatNumber(data.totals.views)} icon={<Eye size={18} />} hint={`last ${range} days`} />
                <StatCard label="Watch time" value={`${formatNumber(Math.round(data.totals.watchTimeMinutes / 60))} hrs`} icon={<Clock size={18} />} hint={`last ${range} days`} />
                <StatCard label="Net subscribers" value={formatNumber(data.totals.netSubscribers)} icon={<UserPlus size={18} />} hint={`last ${range} days`} />
              </>
            ) : (
              <>
                <StatCard label="Lifetime views" value={formatNumber(data.channelStats?.views ?? 0)} icon={<Eye size={18} />} hint="current channel total" />
                <StatCard label="Current subscribers" value={formatNumber(data.channelStats?.subscribers ?? 0)} icon={<UserPlus size={18} />} hint="current channel total" />
                <StatCard label="Videos" value={formatNumber(data.channelStats?.videos ?? 0)} icon={<Clock size={18} />} hint="published videos" />
              </>
            )}
          </div>

          {data.insights && (
            <>
              <Card>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle>Best time to upload &amp; likely views</CardTitle>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Based on your upload history and performance in your local timezone. Facts and evidence below.
                    </p>
                  </div>
                  <Badge variant="purple">
                    <TrendingUp size={12} className="mr-1" /> {data.insights.sampleSize} videos analyzed
                  </Badge>
                </div>

                <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                  {data.insights.recommendedSlots.map((slot, i) => (
                    <div key={`${slot.label}-${i}`} className="rounded-xl border border-border bg-background/40 p-4">
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-sm font-semibold text-white">{slot.label}</p>
                        <Badge
                          variant={
                            slot.confidence === "high"
                              ? "success"
                              : slot.confidence === "medium"
                                ? "warning"
                                : "outline"
                          }
                        >
                          {slot.confidence} confidence
                        </Badge>
                      </div>
                      <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                        <div>
                          <p className="text-muted-foreground">Avg views/day</p>
                          <p className="text-base font-bold text-white">{formatNumber(slot.avgViewsPerDay)}</p>
                        </div>
                        <div>
                          <p className="text-muted-foreground">vs channel avg</p>
                          <p
                            className={`text-base font-bold ${slot.relativeLiftPercent >= 0 ? "text-emerald-300" : "text-red-300"}`}
                          >
                            {slot.relativeLiftPercent >= 0 ? "+" : ""}
                            {slot.relativeLiftPercent}%
                          </p>
                        </div>
                      </div>
                      <p className="mt-2 text-xs text-muted-foreground">
                        {slot.videoCount > 0
                          ? `${slot.videoCount} video${slot.videoCount === 1 ? "" : "s"} · average ${formatNumber(slot.avgViews)} views`
                          : "Heuristic suggestion — not enough upload history yet"}
                      </p>
                      {slot.examples.length > 0 && (
                        <div className="mt-2 space-y-1">
                          {slot.examples.slice(0, 2).map((ex) => (
                            <p key={ex.id} className="truncate text-[11px] text-muted-foreground">
                              • {ex.title} ({formatNumber(ex.views)} views)
                            </p>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                {data.insights.facts.length > 0 && (
                  <ul className="mt-4 list-disc space-y-1 pl-5 text-sm text-foreground/85">
                    {data.insights.facts.map((fact, i) => (
                      <li key={i}>{fact}</li>
                    ))}
                  </ul>
                )}

                <div className="mt-4 rounded-lg border border-border bg-background/40 p-3 text-xs text-muted-foreground">
                  <strong className="text-foreground/80">How this is calculated:</strong>{" "}
                  {data.insights.caveats[0]}
                </div>
              </Card>

              <div className="grid gap-4 lg:grid-cols-2">
                <Card>
                  <div className="flex items-center gap-2">
                    <CalendarDays size={18} className="text-primary" />
                    <CardTitle>When your audience is active</CardTitle>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">{data.insights.audienceNote}</p>
                  <div className="mt-3 space-y-2">
                    {data.insights.audienceActiveDays.some((d) => d.views > 0) ? (
                      data.insights.audienceActiveDays.map((d) => (
                        <div key={d.dayIndex}>
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-foreground/85">{d.day}</span>
                            <span className="text-muted-foreground">
                              {formatNumber(d.views)} views · {d.share}%
                            </span>
                          </div>
                          <Progress value={d.share} className="mt-1" />
                        </div>
                      ))
                    ) : (
                      <p className="rounded-lg border border-border bg-background/40 p-3 text-xs text-muted-foreground">
                        No daily audience data yet. Click <strong>Sync analytics</strong> to fetch your daily views from YouTube Analytics.
                      </p>
                    )}
                  </div>
                </Card>

                <Card>
                  <div className="flex items-center gap-2">
                    <BarChart3 size={18} className="text-primary" />
                    <CardTitle>Best upload days &amp; hours</CardTitle>
                  </div>
                  <div className="mt-3 grid gap-4 sm:grid-cols-2">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Best days</p>
                      <ul className="mt-2 space-y-1.5 text-xs">
                        {data.insights.bestDays.slice(0, 5).map((d) => (
                          <li key={d.dayIndex} className="flex items-center justify-between gap-2">
                            <span className="text-foreground/85">{d.day}</span>
                            <span className="text-muted-foreground">
                              {d.videoCount} video{d.videoCount === 1 ? "" : "s"} · {formatNumber(d.avgViewsPerDay)}/day
                            </span>
                          </li>
                        ))}
                        {data.insights.bestDays.length === 0 && (
                          <li className="text-muted-foreground">Not enough upload dates yet.</li>
                        )}
                      </ul>
                    </div>
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Best hours (local)</p>
                      <ul className="mt-2 space-y-1.5 text-xs">
                        {data.insights.bestHours.slice(0, 5).map((h) => (
                          <li key={h.hour} className="flex items-center justify-between gap-2">
                            <span className="text-foreground/85">{h.label}</span>
                            <span className="text-muted-foreground">
                              {h.videoCount} video{h.videoCount === 1 ? "" : "s"} · {formatNumber(h.avgViewsPerDay)}/day
                            </span>
                          </li>
                        ))}
                        {data.insights.bestHours.length === 0 && (
                          <li className="text-muted-foreground">Not enough upload times yet.</li>
                        )}
                      </ul>
                    </div>
                  </div>
                  <div className="mt-4 rounded-lg border border-border bg-background/40 p-3 text-xs text-muted-foreground">
                    Upload cadence: about <strong className="text-foreground/85">{data.insights.uploadCadence.uploadsPerWeek}</strong> videos/week
                    {data.insights.uploadCadence.averageGapDays != null
                      ? ` · average gap ${data.insights.uploadCadence.averageGapDays} days`
                      : ""}
                    {data.insights.uploadCadence.lastUploadDaysAgo != null
                      ? ` · last upload ${data.insights.uploadCadence.lastUploadDaysAgo} days ago`
                      : ""}
                  </div>
                </Card>
              </div>

              <Card>
                <div className="flex items-center gap-2">
                  <TrendingUp size={18} className="text-emerald-300" />
                  <CardTitle>Video performance analysis</CardTitle>
                </div>
                {data.insights.videoPatterns.length === 0 ? (
                  <p className="mt-2 text-sm text-muted-foreground">
                    Not enough videos with performance data to find reliable patterns yet. Upload and sync more videos.
                  </p>
                ) : (
                  <div className="mt-3 space-y-2">
                    {data.insights.videoPatterns.map((p, i) => (
                      <div key={i} className="rounded-lg border border-border bg-background/40 p-3">
                        <p className="text-sm font-semibold text-white">{p.title}</p>
                        <p className="mt-1 text-sm text-foreground/85">{p.detail}</p>
                        <p className="mt-1 text-xs text-muted-foreground">Evidence: {p.evidence}</p>
                      </div>
                    ))}
                  </div>
                )}

                <div className="mt-4 grid gap-4 lg:grid-cols-2">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-emerald-300">Top performers (views/day)</p>
                    <div className="mt-2 space-y-1.5 text-xs">
                      {data.insights.topVideos.map((v) => (
                        <div key={v.id} className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background/40 px-3 py-2">
                          <span className="truncate text-foreground/85">{v.title}</span>
                          <span className="shrink-0 text-muted-foreground">
                            {formatNumber(v.viewsPerDay)}/day
                            {v.ctr != null ? ` · CTR ${v.ctr.toFixed(1)}%` : ""}
                            {v.retention != null ? ` · ${v.retention.toFixed(0)}% ret` : ""}
                          </span>
                        </div>
                      ))}
                      {data.insights.topVideos.length === 0 && <p className="text-muted-foreground">No videos with dates yet.</p>}
                    </div>
                  </div>
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-amber-300">Needs attention (views/day)</p>
                    <div className="mt-2 space-y-1.5 text-xs">
                      {data.insights.underperformers.map((v) => (
                        <div key={v.id} className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background/40 px-3 py-2">
                          <span className="truncate text-foreground/85">{v.title}</span>
                          <span className="shrink-0 text-muted-foreground">
                            {formatNumber(v.viewsPerDay)}/day
                            {v.ctr != null ? ` · CTR ${v.ctr.toFixed(1)}%` : ""}
                            {v.retention != null ? ` · ${v.retention.toFixed(0)}% ret` : ""}
                          </span>
                        </div>
                      ))}
                      {data.insights.underperformers.length === 0 && <p className="text-muted-foreground">No underperformers detected.</p>}
                    </div>
                  </div>
                </div>

                <ul className="mt-4 list-disc space-y-1 pl-5 text-xs text-muted-foreground">
                  {data.insights.methodology.map((m, i) => (
                    <li key={i}>{m}</li>
                  ))}
                </ul>
              </Card>
            </>
          )}

          <Card>
            <CardTitle>Views over time</CardTitle>
            {data.series.length > 0 ? (
              <div className="mt-4 h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={data.series}>
                    <defs>
                      <linearGradient id="viewsFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#4f7cff" stopOpacity={0.5} />
                        <stop offset="100%" stopColor="#4f7cff" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1f2a44" />
                    <XAxis dataKey="date" stroke="#64748b" fontSize={11} tickFormatter={(v) => v.slice(5)} />
                    <YAxis stroke="#64748b" fontSize={11} />
                    <Tooltip contentStyle={tooltipStyle} />
                    <Area type="monotone" dataKey="views" stroke="#4f7cff" strokeWidth={2} fill="url(#viewsFill)" name="Views" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="mt-4 flex h-40 items-center justify-center rounded-lg border border-dashed border-border text-sm text-muted-foreground">
                No daily analytics yet. Click <strong className="mx-1">Sync analytics</strong> to load real YouTube data.
              </div>
            )}
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardTitle>Net subscribers</CardTitle>
              {data.series.length > 0 ? (
                <div className="mt-4 h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.series}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#1f2a44" />
                      <XAxis dataKey="date" stroke="#64748b" fontSize={11} tickFormatter={(v) => v.slice(5)} />
                      <YAxis stroke="#64748b" fontSize={11} />
                      <Tooltip contentStyle={tooltipStyle} />
                      <Bar dataKey="netSubscribers" fill="#a78bfa" radius={[4, 4, 0, 0]} name="Net subs" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <div className="mt-4 flex h-40 items-center justify-center rounded-lg border border-dashed border-border text-sm text-muted-foreground">
                  Daily subscriber history will appear after syncing analytics.
                </div>
              )}
            </Card>
            <Card>
              <CardTitle>Average retention %</CardTitle>
              {data.series.length > 0 ? (
                <div className="mt-4 h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={data.series}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#1f2a44" />
                      <XAxis dataKey="date" stroke="#64748b" fontSize={11} tickFormatter={(v) => v.slice(5)} />
                      <YAxis stroke="#64748b" fontSize={11} domain={[0, 100]} />
                      <Tooltip contentStyle={tooltipStyle} />
                      <Line type="monotone" dataKey="averageViewPercentage" stroke="#34d399" strokeWidth={2} dot={false} name="Retention %" />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <div className="mt-4 flex h-40 items-center justify-center rounded-lg border border-dashed border-border text-sm text-muted-foreground">
                  Daily retention history will appear after syncing analytics.
                </div>
              )}
            </Card>
          </div>

          <Card>
            <CardTitle>Top videos (period)</CardTitle>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs uppercase text-muted-foreground">
                    <th className="py-2">Title</th>
                    <th className="py-2 text-right">Total views</th>
                    <th className="py-2 text-right">Period views</th>
                    <th className="py-2 text-right">CTR</th>
                    <th className="py-2 text-right">Retention</th>
                  </tr>
                </thead>
                <tbody>
                  {data.videoPerformance.map((v) => (
                    <tr key={v.id} className="border-b border-border/60">
                      <td className="max-w-xs truncate py-2 text-foreground/90">{v.title}</td>
                      <td className="py-2 text-right">{formatNumber(v.views)}</td>
                      <td className="py-2 text-right">{formatNumber(v.periodViews)}</td>
                      <td className="py-2 text-right">{v.ctr != null ? <Badge variant="purple">{v.ctr.toFixed(1)}%</Badge> : "—"}</td>
                      <td className="py-2 text-right">{v.retention != null ? `${v.retention.toFixed(0)}%` : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <p className="text-xs text-muted-foreground">
            Note: improvements after an optimization do not prove causation. TubeIQ distinguishes correlation from causation in AI explanations.
          </p>
        </>
      )}
    </div>
  );
}
