import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import {
  Users, Eye, Video, Sparkles, Youtube, ArrowRight, RefreshCw, Activity, Zap,
  ShieldAlert, MessageSquare, SlidersHorizontal, TrendingUp, CalendarClock,
} from "lucide-react";
import { api, apiErrorMessage, startYouTubeOAuth } from "@/lib/api";
import { useChannels } from "@/hooks/useChannels";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { StatCard, ScoreRing } from "@/components/ui/score";
import { Badge, EmptyState, Progress, Spinner } from "@/components/ui/misc";
import { formatNumber, formatDate, cn } from "@/lib/utils";
import { SupportTicketForm } from "@/components/SupportTicketForm";

interface Summary {
  channels: number;
  subscribers: number;
  views: number;
  videos: number;
  pendingOptimizations: number;
}

interface SubscriptionInfo {
  credits: { used: number; total: number; remaining: number };
  subscription: { tier: string };
  unlimited?: boolean;
}

interface ActivityItem {
  id: string;
  action: string;
  createdAt: string;
}

export default function Dashboard() {
  const { channels, loading, refresh, syncChannel } = useChannels();
  const [summary, setSummary] = useState<Summary | null>(null);
  const [sub, setSub] = useState<SubscriptionInfo | null>(null);
  const [activity, setActivity] = useState<ActivityItem[]>([]);
  const [connecting, setConnecting] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const [s, b, a] = await Promise.all([
          api.get<Summary>("/channels/summary"),
          api.get<SubscriptionInfo>("/billing/subscription"),
          api.get<{ logs: ActivityItem[] }>("/account/audit"),
        ]);
        setSummary(s.data);
        setSub(b.data);
        setActivity(a.data.logs.slice(0, 6));
      } catch (err) {
        toast.error(apiErrorMessage(err));
      }
    })();
  }, []);

  if (loading) return <Spinner />;

  if (!channels.length) {
    return (
      <div>
        <h1 className="text-2xl font-bold text-white">Overview</h1>
        <p className="mt-1 text-sm text-muted-foreground">Connect a YouTube channel to get started.</p>
        <div className="mt-8">
          <EmptyState
            icon={<Youtube size={40} />}
            title="No channel connected yet"
            description="Connect your YouTube channel with Google to run a full AI analysis and unlock recommendations."
            action={
              <Button
                variant="gradient"
                loading={connecting}
                onClick={async () => {
                  setConnecting(true);
                  try {
                    await startYouTubeOAuth();
                  } catch (err) {
                    toast.error(apiErrorMessage(err));
                    setConnecting(false);
                  }
                }}
              >
                <Youtube size={18} /> Connect YouTube
              </Button>
            }
          />
        </div>
      </div>
    );
  }

  const avgScore = channels.length
    ? Math.round(channels.reduce((s, c) => s + (c.overallScore ?? 0), 0) / channels.filter((c) => c.overallScore != null).length || 0)
    : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white">Overview</h1>
          <p className="mt-1 text-sm text-muted-foreground">Your channel performance at a glance.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => channels.forEach((c) => syncChannel(c.id))}>
            <RefreshCw size={14} /> Sync all
          </Button>
          <Link to="/analyzer">
            <Button size="sm" variant="gradient"><Activity size={14} /> Analyze Channel</Button>
          </Link>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Subscribers" value={formatNumber(summary?.subscribers ?? 0)} icon={<Users size={18} />} />
        <StatCard label="Total Views" value={formatNumber(summary?.views ?? 0)} icon={<Eye size={18} />} />
        <StatCard label="Videos" value={formatNumber(summary?.videos ?? 0)} icon={<Video size={18} />} />
        <StatCard label="Pending Ops" value={summary?.pendingOptimizations ?? 0} icon={<Sparkles size={18} />} hint="Optimization Center" />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <div className="flex items-center justify-between">
            <CardTitle>Connected channels</CardTitle>
            <Link to="/channels" className="text-xs text-primary hover:underline">Manage</Link>
          </div>
          <div className="mt-4 space-y-3">
            {channels.map((c) => (
              <div key={c.id} className="flex items-center gap-3 rounded-xl border border-border bg-background/40 p-3">
                {c.avatarUrl ? (
                  <img src={c.avatarUrl} alt="" className="h-11 w-11 rounded-full object-cover" />
                ) : (
                  <div className="flex h-11 w-11 items-center justify-center rounded-full bg-secondary"><Youtube size={18} /></div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-white">{c.title}</p>
                  <p className="text-xs text-muted-foreground">
                    {formatNumber(c.subscriberCount)} subs · {formatNumber(c.videoCount)} videos
                  </p>
                  {c.syncStatus === "syncing" && <Progress value={c.syncProgress} className="mt-2" />}
                </div>
                <div className="text-right">
                  <ScoreRing score={c.overallScore ?? null} size={52} />
                </div>
                <Badge
                  variant={c.syncStatus === "error" ? "danger" : c.syncStatus === "syncing" ? "warning" : "success"}
                >
                  {c.syncStatus}
                </Badge>
              </div>
            ))}
          </div>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardTitle>Channel health</CardTitle>
            <div className="mt-4 flex items-center gap-4">
              <ScoreRing score={avgScore} label="avg score" />
              <div className="text-sm text-muted-foreground">
                <p>Average across {channels.length} channel{channels.length === 1 ? "" : "s"}.</p>
                <Link to="/analyzer" className="mt-2 inline-flex items-center gap-1 text-primary hover:underline">
                  View breakdown <ArrowRight size={14} />
                </Link>
              </div>
            </div>
          </Card>
          <Card>
            <div className="flex items-center justify-between">
              <CardTitle>AI credits</CardTitle>
              <Badge variant="purple">{sub?.subscription.tier ?? "FREE"}</Badge>
            </div>
            <p className="mt-3 text-2xl font-bold text-white">
              {sub?.unlimited ? "Unlimited" : sub?.credits.remaining ?? 0}
              {!sub?.unlimited && (
                <span className="text-sm font-normal text-muted-foreground"> / {sub?.credits.total ?? 0}</span>
              )}
            </p>
            {sub?.unlimited ? (
              <p className="mt-3 text-xs text-emerald-300">Admin account: unlimited AI usage.</p>
            ) : (
              <Progress value={sub ? (sub.credits.used / Math.max(1, sub.credits.total)) * 100 : 0} className="mt-3" />
            )}
            <Link to="/subscription" className="mt-3 inline-flex items-center gap-1 text-xs text-primary hover:underline">
              <Zap size={12} /> Upgrade plan
            </Link>
          </Card>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardTitle>Recent activity</CardTitle>
          {activity.length === 0 ? (
            <p className="mt-4 text-sm text-muted-foreground">No activity yet.</p>
          ) : (
            <ul className="mt-4 space-y-3">
              {activity.map((a) => (
                <li key={a.id} className="flex items-center justify-between text-sm">
                  <span className="text-foreground/90">{a.action.replace(/\./g, " · ")}</span>
                  <span className="text-xs text-muted-foreground">{formatDate(a.createdAt)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card>
          <CardTitle>Quick actions</CardTitle>
          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            <QuickLink to="/videos" label="Browse videos" icon={<Video size={16} />} />
            <QuickLink to="/feed" label="Keyword feed" icon={<TrendingUp size={16} />} />
            <QuickLink to="/audit" label="Monetization audit" icon={<ShieldAlert size={16} />} />
            <QuickLink to="/upload-times" label="Upload timing" icon={<CalendarClock size={16} />} />
            <QuickLink to="/comments" label="Comments & replies" icon={<MessageSquare size={16} />} />
            <QuickLink to="/channel-settings" label="Channel settings" icon={<SlidersHorizontal size={16} />} />
            <QuickLink to="/thumbnails" label="Thumbnail Studio" icon={<Sparkles size={16} />} />
            <QuickLink to="/ideas" label="Content ideas" icon={<Zap size={16} />} />
            <QuickLink to="/optimization" label="Optimize now" icon={<Activity size={16} />} />
          </div>
        </Card>
      </div>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle>Support</CardTitle>
            <p className="mt-1 text-sm text-muted-foreground">
              Submit a request and our team will reply here.
            </p>
          </div>
        </div>
        <div className="mt-4">
          <SupportTicketForm showHistory />
        </div>
      </Card>
    </div>
  );
}

function QuickLink({ to, label, icon }: { to: string; label: string; icon: React.ReactNode }) {
  return (
    <Link
      to={to}
      className={cn(
        "flex items-center gap-2 rounded-lg border border-border bg-background/40 px-3 py-2.5 text-sm text-foreground/90",
        "transition-colors hover:border-primary/40 hover:bg-primary/10",
      )}
    >
      <span className="text-primary">{icon}</span>
      {label}
    </Link>
  );
}
