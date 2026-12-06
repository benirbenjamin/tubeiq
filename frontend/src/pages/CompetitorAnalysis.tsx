import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Users, Plus, Sparkles, Trash2 } from "lucide-react";
import { api, apiErrorMessage } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge, EmptyState, Spinner } from "@/components/ui/misc";
import { formatNumber } from "@/lib/utils";

interface Competitor {
  id: string;
  title: string;
  avatarUrl?: string | null;
  subscriberCount: number;
  viewCount: number;
  videoCount: number;
  analysis?: {
    summary: string;
    observations: string[];
    contentGaps: string[];
    opportunities: string[];
    recommendedAngles: string[];
  } | null;
}

export default function CompetitorAnalysis() {
  const [competitors, setCompetitors] = useState<Competitor[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const { data } = await api.get("/competitors");
      setCompetitors(data.competitors);
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); }, []);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api.post("/competitors", { input });
      setInput("");
      toast.success("Competitor added");
      void load();
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function analyze(id: string) {
    setBusy(true);
    try {
      await api.post(`/competitors/${id}/analyze`);
      toast.success("Competitor analysis complete");
      void load();
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    try {
      await api.delete(`/competitors/${id}`);
      setCompetitors((prev) => prev.filter((c) => c.id !== id));
    } catch (err) {
      toast.error(apiErrorMessage(err));
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-white">Competitor Analysis</h1>
        <p className="mt-1 text-sm text-muted-foreground">Public data only — no private analytics.</p>
      </div>

      <Card>
        <form onSubmit={add} className="flex flex-wrap gap-2">
          <Input
            className="flex-1 min-w-[240px]"
            placeholder="Paste a channel URL, @handle, or channel ID"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            required
          />
          <Button type="submit" variant="gradient" loading={busy}><Plus size={16} /> Add competitor</Button>
        </form>
      </Card>

      {loading ? (
        <Spinner />
      ) : competitors.length === 0 ? (
        <EmptyState icon={<Users size={36} />} title="No competitors yet" description="Add a competitor channel to compare niches and find opportunities." />
      ) : (
        <div className="space-y-4">
          {competitors.map((c) => (
            <Card key={c.id}>
              <div className="flex flex-wrap items-center gap-3">
                {c.avatarUrl ? <img src={c.avatarUrl} className="h-12 w-12 rounded-full object-cover" alt="" /> : <div className="flex h-12 w-12 items-center justify-center rounded-full bg-secondary"><Users size={18} /></div>}
                <div className="flex-1">
                  <p className="font-semibold text-white">{c.title}</p>
                  <p className="text-xs text-muted-foreground">
                    {formatNumber(c.subscriberCount)} subs · {formatNumber(c.viewCount)} views · {formatNumber(c.videoCount)} videos
                  </p>
                </div>
                <Button size="sm" variant="outline" loading={busy} onClick={() => analyze(c.id)}><Sparkles size={14} /> Analyze</Button>
                <Button size="sm" variant="ghost" className="text-red-300" onClick={() => remove(c.id)}><Trash2 size={14} /></Button>
              </div>

              {c.analysis && (
                <div className="mt-4 grid gap-4 border-t border-border pt-4 md:grid-cols-2">
                  <div className="md:col-span-2">
                    <p className="text-sm text-foreground/90">{c.analysis.summary}</p>
                  </div>
                  <Section title="Observations" items={c.analysis.observations} />
                  <Section title="Content gaps" items={c.analysis.contentGaps} />
                  <Section title="Opportunities" items={c.analysis.opportunities} />
                  <Section title="Recommended angles" items={c.analysis.recommendedAngles} />
                </div>
              )}
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

function Section({ title, items }: { title: string; items: string[] }) {
  return (
    <div>
      <CardTitle className="text-sm">{title}</CardTitle>
      <ul className="mt-2 space-y-1 text-sm text-muted-foreground">
        {items.map((i, idx) => <li key={idx} className="flex gap-2"><Badge variant="outline">{idx + 1}</Badge><span>{i}</span></li>)}
      </ul>
    </div>
  );
}
