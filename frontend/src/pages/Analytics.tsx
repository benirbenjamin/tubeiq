import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Eye, Clock, UserPlus } from "lucide-react";
import {
  AreaChart, Area, LineChart, Line, BarChart, Bar,
  XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid,
} from "recharts";
import { api, apiErrorMessage } from "@/lib/api";
import { useChannels } from "@/hooks/useChannels";
import { ChannelSelector } from "@/components/ChannelSelector";
import { Card, CardTitle } from "@/components/ui/card";
import { StatCard } from "@/components/ui/score";
import { Badge, EmptyState, Spinner } from "@/components/ui/misc";
import { formatNumber } from "@/lib/utils";

interface SeriesPoint {
  date: string;
  views: number;
  watchTimeMinutes: number;
  netSubscribers: number;
  averageViewPercentage: number;
}
interface AnalyticsData {
  series: SeriesPoint[];
  totals: { views: number; watchTimeMinutes: number; netSubscribers: number };
  videoPerformance: Array<{ id: string; title: string; views: number; periodViews: number; ctr: number | null; retention: number | null }>;
  hasAnalytics: boolean;
}

const ranges = [
  { label: "7 days", value: 7 },
  { label: "28 days", value: 28 },
  { label: "90 days", value: 90 },
  { label: "365 days", value: 365 },
];

export default function Analytics() {
  const { channels, activeId, setActiveId, loading } = useChannels();
  const [range, setRange] = useState(28);
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [fetching, setFetching] = useState(true);

  useEffect(() => {
    if (!activeId) return;
    setFetching(true);
    (async () => {
      try {
        const { data } = await api.get<AnalyticsData>(`/analytics/channel/${activeId}`, { params: { range } });
        setData(data);
      } catch (err) {
        toast.error(apiErrorMessage(err));
      } finally {
        setFetching(false);
      }
    })();
  }, [activeId, range]);

  if (loading) return <Spinner />;
  if (!channels.length) return <EmptyState title="No channel connected" description="Connect a channel to view analytics." />;

  const tooltipStyle = { background: "#111a2e", border: "1px solid #1f2a44", borderRadius: 8 };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white">Analytics</h1>
          <p className="mt-1 text-sm text-muted-foreground">Real metrics from YouTube Analytics.</p>
        </div>
        <div className="flex items-center gap-2">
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
      ) : !data?.hasAnalytics ? (
        <EmptyState
          title="Analytics not available yet"
          description="YouTube Analytics may take time to populate for new channels, or the account may lack analytics scope. Re-connect the channel to grant analytics access."
        />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <StatCard label="Views" value={formatNumber(data.totals.views)} icon={<Eye size={18} />} hint={`last ${range} days`} />
            <StatCard label="Watch time" value={`${formatNumber(Math.round(data.totals.watchTimeMinutes / 60))} hrs`} icon={<Clock size={18} />} />
            <StatCard label="Net subscribers" value={formatNumber(data.totals.netSubscribers)} icon={<UserPlus size={18} />} />
          </div>

          <Card>
            <CardTitle>Views over time</CardTitle>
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
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardTitle>Net subscribers</CardTitle>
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
            </Card>
            <Card>
              <CardTitle>Average retention %</CardTitle>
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
