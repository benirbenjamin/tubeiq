import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Image as ImageIcon, Sparkles, Download, Send, Wand2, RefreshCw } from "lucide-react";
import { api, apiErrorMessage } from "@/lib/api";
import { useChannels } from "@/hooks/useChannels";
import { Button } from "@/components/ui/button";
import { Card, CardTitle, CardDescription } from "@/components/ui/card";
import { Select, Textarea } from "@/components/ui/input";
import { Badge, EmptyState, Spinner } from "@/components/ui/misc";

interface VideoOption { id: string; title: string; thumbnailUrl?: string | null }
interface Concept {
  concept: string;
  headlineText: string;
  visualDescription: string;
  colorPalette: string[];
  imagePrompt: string;
}
interface Generation {
  id: string;
  prompt: string;
  imageUrl?: string | null;
  status: string;
  error?: string | null;
  createdAt: string;
  videoId?: string | null;
  concept?: Concept | null;
}

export default function ThumbnailStudio() {
  const { channels, activeId, loading, syncChannel } = useChannels();
  const [videos, setVideos] = useState<VideoOption[]>([]);
  const [videoId, setVideoId] = useState("");
  const [concept, setConcept] = useState<Concept | null>(null);
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [gen, setGen] = useState<Generation | null>(null);
  const [history, setHistory] = useState<Generation[]>([]);

  async function loadVideos() {
    if (!activeId) return;
    try {
      const { data } = await api.get("/videos", { params: { channelId: activeId, pageSize: 100 } });
      setVideos(data.videos.map((v: VideoOption) => ({ id: v.id, title: v.title, thumbnailUrl: v.thumbnailUrl })));
      if (data.videos[0]) setVideoId((prev) => prev || data.videos[0].id);
    } catch (err) {
      toast.error(apiErrorMessage(err));
    }
  }

  async function manualSync() {
    if (!activeId) return;
    setSyncing(true);
    await syncChannel(activeId);
    setSyncing(false);
    await loadVideos();
  }

  async function loadHistory() {
    try {
      const { data } = await api.get("/thumbnails");
      setHistory(data.generations);
    } catch { /* ignore */ }
  }

  useEffect(() => {
    void loadVideos();
    void loadHistory();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId]);

  async function makeConcept() {
    if (!videoId) return;
    setBusy(true);
    try {
      const { data } = await api.post<Concept>("/ai/thumbnail-concept", { videoId });
      setConcept(data);
      setPrompt(data.imagePrompt);
      toast.success("Concept generated");
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function generateImage() {
    setBusy(true);
    try {
      const { data } = await api.post("/thumbnails/generate", {
        videoId: videoId || undefined,
        prompt: prompt || undefined,
      });
      setGen(data.generation);
      if (data.generation.status === "completed") {
        toast.success("Thumbnail generated");
      } else {
        toast.info("Generating image…");
        void poll(data.generation.id);
      }
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function poll(id: string) {
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 3000));
      try {
        const { data } = await api.get<{ generation: Generation }>(`/thumbnails/${id}`);
        setGen(data.generation);
        if (data.generation.status === "completed") {
          toast.success("Thumbnail ready");
          void loadHistory();
          return;
        }
        if (data.generation.status === "failed") {
          toast.error(data.generation.error ?? "Generation failed");
          return;
        }
      } catch {
        return;
      }
    }
  }

  async function apply() {
    if (!gen || !videoId) return;
    if (!confirm("Apply this thumbnail to the selected YouTube video? This cannot be undone automatically.")) return;
    setBusy(true);
    try {
      await api.post(`/thumbnails/${gen.id}/apply`, { videoId, approved: true });
      toast.success("Thumbnail applied to YouTube");
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <Spinner />;
  if (!channels.length) return <EmptyState title="No channel connected" description="Connect a channel to use the Thumbnail Studio." />;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-white">Thumbnail Studio</h1>
        <p className="mt-1 text-sm text-muted-foreground">Generate real thumbnails with OpenAI and apply them to YouTube.</p>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardTitle>1. Choose a video & concept</CardTitle>
          <div className="mt-3 space-y-3">
            {videos.length === 0 ? (
              <div className="rounded-lg border border-border bg-background/40 p-3 text-sm text-muted-foreground">
                No videos loaded yet. Sync your channel to import them.
                <Button
                  size="sm"
                  variant="gradient"
                  className="mt-2"
                  loading={syncing}
                  onClick={manualSync}
                >
                  <RefreshCw size={14} /> Sync channel
                </Button>
              </div>
            ) : (
              <Select value={videoId} onChange={(e) => setVideoId(e.target.value)}>
                {videos.map((v) => <option key={v.id} value={v.id}>{v.title}</option>)}
              </Select>
            )}
            <Button variant="outline" loading={busy} onClick={makeConcept} disabled={!videoId}>
              <Wand2 size={16} /> Generate concept
            </Button>
            {concept && (
              <div className="rounded-xl border border-border bg-background/40 p-3 text-sm">
                <p className="font-medium text-white">{concept.headlineText}</p>
                <p className="mt-1 text-muted-foreground">{concept.concept}</p>
                <p className="mt-2 text-xs text-foreground/70">{concept.visualDescription}</p>
                <div className="mt-2 flex gap-1">
                  {concept.colorPalette.map((c) => (
                    <span key={c} className="h-5 w-5 rounded-full border border-white/20" style={{ background: c }} title={c} />
                  ))}
                </div>
              </div>
            )}
            <div className="space-y-1">
              <label className="text-xs text-muted-foreground">Image prompt (editable)</label>
              <Textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Describe the thumbnail you want…" />
            </div>
            <Button variant="gradient" loading={busy} onClick={generateImage} disabled={!prompt && !videoId}>
              <Sparkles size={16} /> Generate image
            </Button>
          </div>
        </Card>

        <Card>
          <CardTitle>2. Preview & apply</CardTitle>
          <CardDescription>16:9 preview. Requires your approval before upload.</CardDescription>
          <div className="mt-3 aspect-video overflow-hidden rounded-xl border border-border bg-secondary">
            {gen?.imageUrl ? (
              <img src={gen.imageUrl} alt="Generated thumbnail" className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-2 text-muted-foreground">
                {gen?.status === "pending" ? <RefreshCw className="animate-spin" /> : <ImageIcon size={32} />}
                <span className="text-sm">{gen?.status === "pending" ? "Generating…" : "No image yet"}</span>
              </div>
            )}
          </div>
          {gen?.imageUrl && (
            <div className="mt-3 flex flex-wrap gap-2">
              <a href={gen.imageUrl} download={`thumbnail-${gen.id}.png`}>
                <Button size="sm" variant="outline"><Download size={14} /> Download</Button>
              </a>
              <Button size="sm" variant="gradient" loading={busy} onClick={apply}>
                <Send size={14} /> Apply to YouTube
              </Button>
            </div>
          )}
        </Card>
      </div>

      <Card>
        <div className="flex items-center justify-between">
          <CardTitle>Recent generations</CardTitle>
          <Button size="sm" variant="ghost" onClick={loadHistory}><RefreshCw size={14} /> Refresh</Button>
        </div>
        {history.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">No thumbnails generated yet.</p>
        ) : (
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {history.map((g) => (
              <div key={g.id} className="overflow-hidden rounded-xl border border-border">
                <div className="aspect-video bg-secondary">
                  {g.imageUrl && <img src={g.imageUrl} alt="" className="h-full w-full object-cover" />}
                </div>
                <div className="p-2 text-xs">
                  <Badge variant={g.status === "completed" ? "success" : g.status === "failed" ? "danger" : "warning"}>{g.status}</Badge>
                  <p className="mt-1 line-clamp-2 text-muted-foreground">{g.prompt}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
