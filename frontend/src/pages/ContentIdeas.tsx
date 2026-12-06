import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Lightbulb, Sparkles, Trash2, CheckCircle2 } from "lucide-react";
import { api, apiErrorMessage } from "@/lib/api";
import { useChannels } from "@/hooks/useChannels";
import { ChannelSelector } from "@/components/ChannelSelector";
import { Button } from "@/components/ui/button";
import { Card, CardTitle, CardDescription } from "@/components/ui/card";
import { Select } from "@/components/ui/input";
import { Badge, EmptyState, Spinner } from "@/components/ui/misc";

interface Idea {
  id: string;
  title: string;
  description?: string | null;
  thumbnailConcept?: string | null;
  audience?: string | null;
  format?: string | null;
  rationale?: string | null;
  score?: number | null;
  status: string;
}

export default function ContentIdeas() {
  const { channels, activeId, setActiveId, loading } = useChannels();
  const [ideas, setIdeas] = useState<Idea[]>([]);
  const [count, setCount] = useState(10);
  const [busy, setBusy] = useState(false);
  const [fetching, setFetching] = useState(true);

  async function load() {
    setFetching(true);
    try {
      const { data } = await api.get("/content/ideas");
      setIdeas(data.ideas);
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setFetching(false);
    }
  }

  useEffect(() => { void load(); }, []);

  async function generate() {
    if (!activeId) return;
    setBusy(true);
    try {
      await api.post("/ai/content-ideas", { channelId: activeId, count, save: true });
      toast.success("Content ideas generated");
      void load();
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function setStatus(id: string, status: string) {
    try {
      await api.patch(`/content/ideas/${id}`, { status });
      setIdeas((prev) => prev.map((i) => (i.id === id ? { ...i, status } : i)));
    } catch (err) {
      toast.error(apiErrorMessage(err));
    }
  }

  async function remove(id: string) {
    try {
      await api.delete(`/content/ideas/${id}`);
      setIdeas((prev) => prev.filter((i) => i.id !== id));
    } catch (err) {
      toast.error(apiErrorMessage(err));
    }
  }

  if (loading) return <Spinner />;
  if (!channels.length) return <EmptyState title="No channel connected" description="Connect a channel to generate content ideas." />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white">Content Ideas</h1>
          <p className="mt-1 text-sm text-muted-foreground">AI ideas built from your niche, gaps and top videos.</p>
        </div>
        <ChannelSelector channels={channels} activeId={activeId} onChange={setActiveId} />
      </div>

      <Card>
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="mb-1 block text-xs text-muted-foreground">How many ideas?</label>
            <Select value={count} onChange={(e) => setCount(Number(e.target.value))} className="w-32">
              {[5, 10, 15, 20].map((n) => <option key={n} value={n}>{n}</option>)}
            </Select>
          </div>
          <Button variant="gradient" loading={busy} onClick={generate}>
            <Sparkles size={16} /> Generate ideas
          </Button>
        </div>
      </Card>

      {fetching ? (
        <Spinner />
      ) : ideas.length === 0 ? (
        <EmptyState icon={<Lightbulb size={36} />} title="No ideas yet" description="Generate your first batch of content ideas." />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {ideas.map((idea) => (
            <Card key={idea.id}>
              <div className="flex items-start justify-between gap-2">
                <CardTitle>{idea.title}</CardTitle>
                {idea.score != null && <Badge variant={idea.score >= 75 ? "success" : idea.score >= 50 ? "default" : "outline"}>{Math.round(idea.score)}</Badge>}
              </div>
              {idea.description && <CardDescription className="mt-1">{idea.description}</CardDescription>}
              <div className="mt-3 space-y-2 text-xs text-muted-foreground">
                {idea.audience && <p><span className="text-foreground/70">Audience:</span> {idea.audience}</p>}
                {idea.format && <p><span className="text-foreground/70">Format:</span> {idea.format}</p>}
                {idea.thumbnailConcept && <p><span className="text-foreground/70">Thumbnail:</span> {idea.thumbnailConcept}</p>}
                {idea.rationale && <p><span className="text-foreground/70">Why:</span> {idea.rationale}</p>}
              </div>
              <div className="mt-3 flex items-center gap-2">
                <Badge variant={idea.status === "planned" ? "success" : idea.status === "used" ? "purple" : "outline"}>{idea.status}</Badge>
                {idea.status !== "planned" && (
                  <Button size="sm" variant="ghost" onClick={() => setStatus(idea.id, "planned")}><CheckCircle2 size={14} /> Plan</Button>
                )}
                <Button size="sm" variant="ghost" className="ml-auto text-red-300" onClick={() => remove(idea.id)}><Trash2 size={14} /></Button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
