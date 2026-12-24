import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Search, Video as VideoIcon, Eye, ThumbsUp, MessageSquare, RefreshCw } from "lucide-react";
import { api, apiErrorMessage } from "@/lib/api";
import { useChannels } from "@/hooks/useChannels";
import { ChannelSelector } from "@/components/ChannelSelector";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { Badge, EmptyState, Spinner } from "@/components/ui/misc";
import { formatNumber, formatDate } from "@/lib/utils";

interface VideoRow {
  id: string;
  youtubeId: string;
  title: string;
  thumbnailUrl?: string | null;
  publishedAt?: string | null;
  viewCount: number;
  likeCount: number;
  commentCount: number;
  optimizationStatus: string;
  privacyStatus?: string | null;
  uploadStatus?: string | null;
  publishAt?: string | null;
  ctr?: number | null;
  avgRetention?: number | null;
  channel?: { title: string; avatarUrl?: string | null };
}

function visibilityLabel(v: VideoRow) {
  if (v.publishAt) return "scheduled";
  return v.privacyStatus ?? "unknown";
}

function visibilityVariant(v: VideoRow): "success" | "warning" | "purple" | "outline" {
  if (v.publishAt) return "purple";
  if (v.privacyStatus === "public") return "success";
  if (v.privacyStatus === "private") return "warning";
  return "outline";
}

export default function MyVideos() {
  const { channels, activeId, setActiveId, loading, active, syncChannel } = useChannels();
  const [videos, setVideos] = useState<VideoRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [privacyStatus, setPrivacyStatus] = useState("");
  const [sort, setSort] = useState("publishedAt");
  const [fetching, setFetching] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const autoSyncedRef = useRef(false);
  const pageSize = 20;

  const loadVideos = useCallback(async () => {
    if (!activeId) return;
    setFetching(true);
    try {
      const { data } = await api.get("/videos", {
        params: {
          channelId: activeId,
          page,
          pageSize,
          q,
          status: status || undefined,
          privacyStatus: privacyStatus || undefined,
          sort,
        },
      });
      setVideos(data.videos);
      setTotal(data.total);
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setFetching(false);
    }
  }, [activeId, page, q, status, privacyStatus, sort]);

  useEffect(() => {
    const t = setTimeout(() => void loadVideos(), 250);
    return () => clearTimeout(t);
  }, [loadVideos]);

  // First-time sync: if this channel has never synced and we have no videos,
  // run the sync automatically once (the API awaits it on serverless).
  useEffect(() => {
    if (loading || fetching || !activeId || !active) return;
    if (total === 0 && !active.lastSyncedAt && !autoSyncedRef.current) {
      autoSyncedRef.current = true;
      void (async () => {
        setSyncing(true);
        await syncChannel(activeId);
        setSyncing(false);
        await loadVideos();
      })();
    }
  }, [loading, fetching, activeId, active, total, syncChannel, loadVideos]);

  async function manualSync() {
    if (!activeId) return;
    setSyncing(true);
    await syncChannel(activeId);
    setSyncing(false);
    await loadVideos();
  }

  if (loading) return <Spinner />;
  if (!channels.length) {
    return <EmptyState title="No videos yet" description="Connect a channel to import your videos." action={<Link to="/channels"><Badge variant="default">Connect channel</Badge></Link>} />;
  }

  const pages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white">My Videos</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {total.toLocaleString()} videos in this channel
            {active?.lastSyncedAt ? ` · synced ${formatDate(active.lastSyncedAt)}` : ""}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" loading={syncing} onClick={manualSync}>
            <RefreshCw size={14} /> Sync channel
          </Button>
          <ChannelSelector channels={channels} activeId={activeId} onChange={(id) => { setActiveId(id); setPage(1); autoSyncedRef.current = false; }} />
        </div>
      </div>

      <Card className="p-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input placeholder="Search titles…" className="pl-9" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
          </div>
          <Select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className="w-40">
            <option value="">All statuses</option>
            <option value="unanalyzed">Unanalyzed</option>
            <option value="analyzed">Analyzed</option>
            <option value="optimized">Optimized</option>
          </Select>
          <Select value={privacyStatus} onChange={(e) => { setPrivacyStatus(e.target.value); setPage(1); }} className="w-40">
            <option value="">All visibility</option>
            <option value="public">Public</option>
            <option value="unlisted">Unlisted</option>
            <option value="private">Private / scheduled</option>
          </Select>
          <Select value={sort} onChange={(e) => setSort(e.target.value)} className="w-44">
            <option value="publishedAt">Newest first</option>
            <option value="viewCount">Most viewed</option>
            <option value="likeCount">Most liked</option>
          </Select>
        </div>
      </Card>

      {fetching || syncing ? (
        <Spinner />
      ) : videos.length === 0 ? (
        <EmptyState
          icon={<VideoIcon size={36} />}
          title={active && !active.lastSyncedAt ? "Channel not synced yet" : "No videos found"}
          description={
            active && !active.lastSyncedAt
              ? "Click Sync channel to import your videos from YouTube."
              : "Try changing filters or sync the channel again."
          }
          action={
            <Button variant="gradient" loading={syncing} onClick={manualSync}>
              <RefreshCw size={16} /> Sync channel
            </Button>
          }
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {videos.map((v) => (
            <Link
              key={v.id}
              to={`/videos/${v.id}`}
              className="group overflow-hidden rounded-2xl border border-border bg-card/80 transition-all hover:border-primary/40 hover:shadow-lg hover:shadow-primary/10"
            >
              <div className="relative aspect-video overflow-hidden bg-secondary">
                {v.thumbnailUrl ? (
                  <img src={v.thumbnailUrl} alt="" className="h-full w-full object-cover transition-transform group-hover:scale-105" />
                ) : (
                  <div className="flex h-full items-center justify-center text-muted-foreground"><VideoIcon /></div>
                )}
                <Badge variant={visibilityVariant(v)} className="absolute left-2 top-2 capitalize">
                  {visibilityLabel(v)}
                </Badge>
                <Badge variant={v.optimizationStatus === "optimized" ? "success" : v.optimizationStatus === "analyzed" ? "default" : "outline"} className="absolute right-2 top-2">
                  {v.optimizationStatus}
                </Badge>
              </div>
              <div className="space-y-2 p-3">
                <p className="line-clamp-2 text-sm font-medium text-white">{v.title}</p>
                <p className="text-xs text-muted-foreground">
                  {v.publishAt ? `Scheduled for ${formatDate(v.publishAt)}` : formatDate(v.publishedAt)}
                </p>
                <div className="flex items-center gap-3 text-xs text-muted-foreground">
                  <span className="flex items-center gap-1"><Eye size={12} /> {formatNumber(v.viewCount)}</span>
                  <span className="flex items-center gap-1"><ThumbsUp size={12} /> {formatNumber(v.likeCount)}</span>
                  <span className="flex items-center gap-1"><MessageSquare size={12} /> {formatNumber(v.commentCount)}</span>
                </div>
                {(v.ctr != null || v.avgRetention != null) && (
                  <div className="flex gap-2 text-xs">
                    {v.ctr != null && <Badge variant="purple">CTR {v.ctr.toFixed(1)}%</Badge>}
                    {v.avgRetention != null && <Badge variant="default">Ret {v.avgRetention.toFixed(0)}%</Badge>}
                  </div>
                )}
              </div>
            </Link>
          ))}
        </div>
      )}

      {pages > 1 && (
        <div className="flex items-center justify-center gap-2">
          <button disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="rounded-lg border border-border px-3 py-1.5 text-sm disabled:opacity-40">Previous</button>
          <span className="text-sm text-muted-foreground">Page {page} of {pages}</span>
          <button disabled={page >= pages} onClick={() => setPage((p) => p + 1)} className="rounded-lg border border-border px-3 py-1.5 text-sm disabled:opacity-40">Next</button>
        </div>
      )}
    </div>
  );
}
