import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { MessageSquare } from "lucide-react";
import { api, apiErrorMessage } from "@/lib/api";
import { useChannels } from "@/hooks/useChannels";
import { ChannelSelector } from "@/components/ChannelSelector";
import { CommentsPanel } from "@/components/CommentsPanel";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { Select } from "@/components/ui/input";
import { EmptyState, Spinner } from "@/components/ui/misc";
import { Button } from "@/components/ui/button";

interface VideoOption {
  id: string;
  title: string;
  commentCount?: number;
}

export default function Comments() {
  const { channels, activeId, setActiveId, loading, active } = useChannels();
  const [videos, setVideos] = useState<VideoOption[]>([]);
  const [videoId, setVideoId] = useState("");
  const [loadingVideos, setLoadingVideos] = useState(false);

  useEffect(() => {
    if (!activeId) return;
    setLoadingVideos(true);
    (async () => {
      try {
        const { data } = await api.get("/videos", {
          params: { channelId: activeId, pageSize: 100, sort: "publishedAt" },
        });
        const list: VideoOption[] = data.videos;
        setVideos(list);
        setVideoId(list[0]?.id ?? "");
      } catch (err) {
        toast.error(apiErrorMessage(err));
      } finally {
        setLoadingVideos(false);
      }
    })();
  }, [activeId]);

  if (loading) return <Spinner />;
  if (!channels.length) {
    return (
      <EmptyState
        title="No channel connected"
        description="Connect a YouTube channel to read comments and generate AI reply suggestions."
        action={<Link to="/channels"><Button variant="gradient">Connect channel</Button></Link>}
      />
    );
  }

  const selectedVideo = videos.find((v) => v.id === videoId);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white">Comments</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Read viewer comments, get AI reply suggestions and post approved replies to YouTube.
          </p>
        </div>
        <ChannelSelector
          channels={channels}
          activeId={activeId}
          onChange={(id) => { setActiveId(id); setVideoId(""); }}
        />
      </div>

      <Card>
        <CardTitle>Choose a video</CardTitle>
        <CardDescription className="mt-1">
          {active ? `Comments from ${active.title}` : "Select a channel and video"} — fetched live from YouTube.
        </CardDescription>
        <div className="mt-3">
          {loadingVideos ? (
            <p className="text-sm text-muted-foreground">Loading videos…</p>
          ) : videos.length === 0 ? (
            <p className="text-sm text-muted-foreground">No videos found. Sync the channel from My Videos first.</p>
          ) : (
            <Select value={videoId} onChange={(e) => setVideoId(e.target.value)}>
              {videos.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.title}{typeof v.commentCount === "number" ? ` · ${v.commentCount} comments` : ""}
                </option>
              ))}
            </Select>
          )}
        </div>
      </Card>

      {videoId ? (
        <Card>
          <div className="mb-3 flex items-center gap-2">
            <MessageSquare size={18} className="text-primary" />
            <CardTitle className="line-clamp-1">{selectedVideo?.title ?? "Comments"}</CardTitle>
          </div>
          <CommentsPanel videoId={videoId} videoTitle={selectedVideo?.title} />
        </Card>
      ) : (
        !loadingVideos && (
          <EmptyState
            icon={<MessageSquare size={36} />}
            title="No video selected"
            description="Select a video above to load its YouTube comments."
          />
        )
      )}
    </div>
  );
}
