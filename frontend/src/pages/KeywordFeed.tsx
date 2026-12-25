import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import {
  CheckCircle2,
  ExternalLink,
  Hash,
  RefreshCw,
  Search,
  TrendingUp,
  Youtube,
} from "lucide-react";
import { api, apiErrorMessage } from "@/lib/api";
import { useChannels } from "@/hooks/useChannels";
import { ChannelSelector } from "@/components/ChannelSelector";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Select } from "@/components/ui/input";
import { Badge, EmptyState, Spinner } from "@/components/ui/misc";
import { formatNumber } from "@/lib/utils";

interface KeywordExample {
  youtubeId: string;
  title: string;
  views: number;
  channelTitle?: string;
  url: string;
}

interface TrendingKeyword {
  keyword: string;
  searchVolume: number;
  competition: number;
  trendScore: number;
  relevance: number;
  opportunityScore: number;
  videoCount: number;
  occurrences: number;
  inChannelTags: boolean;
  source: "youtube" | "channel" | "mixed";
  examples: KeywordExample[];
}

interface FeedResponse {
  keywords: TrendingKeyword[];
  seeds: string[];
  generatedAt: string;
  note: string;
}

interface VideoOption {
  id: string;
  title: string;
  viewCount: number;
}

export default function KeywordFeed() {
  const { channels, activeId, setActiveId, loading } = useChannels();
  const [feed, setFeed] = useState<FeedResponse | null>(null);
  const [videos, setVideos] = useState<VideoOption[]>([]);
  const [videoId, setVideoId] = useState("");
  const [fetching, setFetching] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const loadFeed = useCallback(async () => {
    if (!activeId) return;
    setFetching(true);
    try {
      const { data } = await api.get<FeedResponse>("/feed/keywords", {
        params: { channelId: activeId, limit: 30 },
      });
      setFeed(data);
      setSelected(new Set());
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setFetching(false);
    }
  }, [activeId]);

  useEffect(() => {
    if (!activeId) return;
    void loadFeed();
    setVideoId("");
    setVideos([]);
    (async () => {
      try {
        const { data } = await api.get("/videos", {
          params: { channelId: activeId, pageSize: 100, sort: "viewCount", order: "desc" },
        });
        const list: VideoOption[] = data.videos;
        setVideos(list);
        setVideoId(list[0]?.id ?? "");
      } catch {
        /* video selector is optional */
      }
    })();
  }, [activeId, loadFeed]);

  function toggleSelected(keyword: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(keyword)) next.delete(keyword);
      else next.add(keyword);
      return next;
    });
  }

  async function applyKeywords(keywords: string[], target: "video_tags" | "channel_keywords") {
    if (!activeId || !keywords.length) return;
    if (target === "video_tags" && !videoId) {
      toast.error("Select a video first");
      return;
    }
    const label =
      target === "video_tags"
        ? `Apply ${keywords.length} keyword${keywords.length === 1 ? "" : "s"} as tags to the selected video?`
        : `Add ${keywords.length} keyword${keywords.length === 1 ? "" : "s"} to your channel keywords?`;
    if (!confirm(`${label}\n\n${keywords.join(", ")}`)) return;

    const key = `${target}:${keywords.join(",")}`;
    setBusy(key);
    try {
      const { data } = await api.post("/feed/apply", {
        channelId: activeId,
        keywords,
        target,
        videoId: target === "video_tags" ? videoId : undefined,
        approved: true,
      });
      toast.success(
        data.unchanged
          ? "Those keywords were already applied"
          : target === "video_tags"
            ? "Keywords applied to the video on YouTube"
            : "Keywords added to your channel on YouTube",
      );
      void loadFeed();
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  if (loading) return <Spinner />;
  if (!channels.length) {
    return (
      <EmptyState
        icon={<TrendingUp size={38} />}
        title="No channel connected"
        description="Connect a YouTube channel to see trending keywords with estimated search volume for your niche."
        action={<Link to="/channels"><Button variant="gradient">Connect channel</Button></Link>}
      />
    );
  }

  const selectedList = [...selected];
  const keywords = feed?.keywords ?? [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white">Keyword Feed</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Trending keywords with estimated search volume for your channel. Apply them as video tags or to your channel keywords.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" loading={fetching} onClick={() => void loadFeed()}>
            <RefreshCw size={14} /> Refresh
          </Button>
          <ChannelSelector channels={channels} activeId={activeId} onChange={setActiveId} />
        </div>
      </div>

      <Card>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-[240px] flex-1">
            <label className="mb-1 block text-xs text-muted-foreground" htmlFor="feed-video">
              Target video for tag suggestions
            </label>
            <Select
              id="feed-video"
              value={videoId}
              onChange={(e) => setVideoId(e.target.value)}
              disabled={videos.length === 0}
            >
              {videos.length === 0 ? (
                <option value="">No videos synced yet</option>
              ) : (
                videos.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.title} · {formatNumber(v.viewCount)} views
                  </option>
                ))
              )}
            </Select>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="purple">{selected.size} selected</Badge>
            <Button
              size="sm"
              variant="gradient"
              disabled={!selectedList.length || !videoId}
              loading={busy === `video_tags:${selectedList.join(",")}`}
              onClick={() => void applyKeywords(selectedList, "video_tags")}
            >
              <Youtube size={14} /> Apply selected
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={!selectedList.length}
              loading={busy === `channel_keywords:${selectedList.join(",")}`}
              onClick={() => void applyKeywords(selectedList, "channel_keywords")}
            >
              <Hash size={14} /> Add selected to channel
            </Button>
          </div>
        </div>
        {feed && (
          <p className="mt-3 text-xs text-muted-foreground">
            {feed.note}
            {feed.seeds.length ? ` Seeds: ${feed.seeds.join(", ")}.` : ""}
          </p>
        )}
      </Card>

      {fetching && !feed ? (
        <Spinner />
      ) : keywords.length === 0 ? (
        <EmptyState
          icon={<Search size={36} />}
          title="No trending keywords yet"
          description="Sync your channel and add some videos so TubeIQ can learn your topics and find trending keyword opportunities."
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {keywords.map((k) => {
            const isSelected = selected.has(k.keyword);
            return (
              <article
                key={k.keyword}
                className={`card-surface p-4 ${isSelected ? "ring-2 ring-primary/50" : ""}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <label className="flex cursor-pointer items-start gap-2">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => toggleSelected(k.keyword)}
                      className="mt-1 accent-primary"
                    />
                    <span className="text-sm font-semibold text-white">{k.keyword}</span>
                  </label>
                  <Badge
                    variant={
                      k.opportunityScore >= 70
                        ? "success"
                        : k.opportunityScore >= 50
                          ? "warning"
                          : "outline"
                    }
                  >
                    Opportunity {k.opportunityScore}
                  </Badge>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-lg border border-border bg-background/40 p-2">
                    <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Est. searches/mo</p>
                    <p className="mt-0.5 font-semibold text-white">{formatNumber(k.searchVolume)}</p>
                  </div>
                  <div className="rounded-lg border border-border bg-background/40 p-2">
                    <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Trend score</p>
                    <p className="mt-0.5 font-semibold text-white">{k.trendScore}/100</p>
                  </div>
                  <div className="rounded-lg border border-border bg-background/40 p-2">
                    <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Competition</p>
                    <p className="mt-0.5 font-semibold text-white">{k.competition}/100</p>
                  </div>
                  <div className="rounded-lg border border-border bg-background/40 p-2">
                    <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Videos using it</p>
                    <p className="mt-0.5 font-semibold text-white">{k.videoCount}</p>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  {k.inChannelTags && (
                    <Badge variant="success">
                      <CheckCircle2 size={11} className="mr-1" /> In your tags
                    </Badge>
                  )}
                  <Badge variant="outline">{k.source}</Badge>
                  <Badge variant="outline">Relevance {k.relevance}</Badge>
                </div>

                {k.examples.length > 0 && (
                  <div className="mt-3 space-y-1">
                    {k.examples.slice(0, 2).map((ex) => (
                      <a
                        key={ex.youtubeId}
                        href={ex.url}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-start gap-1 text-[11px] text-muted-foreground hover:text-white"
                      >
                        <ExternalLink size={11} className="mt-0.5 shrink-0" />
                        <span className="line-clamp-1">{ex.title}</span>
                      </a>
                    ))}
                  </div>
                )}

                <div className="mt-3 flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!videoId}
                    loading={busy === `video_tags:${k.keyword}`}
                    onClick={() => void applyKeywords([k.keyword], "video_tags")}
                  >
                    <Youtube size={13} /> Apply to video
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    loading={busy === `channel_keywords:${k.keyword}`}
                    onClick={() => void applyKeywords([k.keyword], "channel_keywords")}
                  >
                    <Hash size={13} /> Add to channel
                  </Button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
