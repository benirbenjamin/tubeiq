import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Sparkles, Copy, Check, Send, TrendingUp } from "lucide-react";
import { api, apiErrorMessage } from "@/lib/api";
import { useChannels } from "@/hooks/useChannels";
import { Button } from "@/components/ui/button";
import { Card, CardTitle, CardDescription } from "@/components/ui/card";
import { Select, Textarea, Input } from "@/components/ui/input";
import { Badge, EmptyState, Spinner } from "@/components/ui/misc";
import { formatNumber } from "@/lib/utils";

interface VideoOption { id: string; title: string }

const BLOCKED_TAGS = new Set([
  "add tags", "add tag", "addtags", "apply tags", "apply tag", "suggested tags", "suggested tag",
  "tags", "tag", "keywords", "keyword", "add", "apply", "generate", "use", "save",
]);

function cleanTagList(input: string | string[]): string[] {
  const list = Array.isArray(input) ? input : input.split(",");
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of list) {
    const tag = String(raw ?? "").replace(/,/g, " ").replace(/\s+/g, " ").trim();
    if (!tag || tag.length > 30) continue;
    const key = tag.toLowerCase();
    if (BLOCKED_TAGS.has(key) || /^(add|apply|use|load)\s+tags?$/i.test(key)) continue;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
    if (out.length >= 15) break;
  }
  return out;
}

interface TrendingKeywordLite {
  keyword: string;
  searchVolume: number;
  opportunityScore?: number;
}

interface DescriptionScore {
  score: number;
  breakdown: Array<{ key: string; label: string; score: number; max: number; note: string }>;
  issues: Array<{ code: string; severity: string; message: string; fix: string }>;
  suggestions: string[];
}

type Tab = "titles" | "description" | "keywords";

export default function VideoSeo() {
  const { channels, activeId, loading } = useChannels();
  const [videos, setVideos] = useState<VideoOption[]>([]);
  const [videoId, setVideoId] = useState("");
  const [tab, setTab] = useState<Tab>("titles");
  const [busy, setBusy] = useState(false);

  const [titles, setTitles] = useState<Array<{ title: string; rationale: string; keywords: string[] }>>([]);
  const [description, setDescription] = useState("");
  const [descScore, setDescScore] = useState<DescriptionScore | null>(null);
  const [hashtags, setHashtags] = useState<string[]>([]);
  const [keywords, setKeywords] = useState<Array<{ keyword: string; intent: string; relevance: number }>>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [editableTitle, setEditableTitle] = useState("");
  const [editableDesc, setEditableDesc] = useState("");
  const [editableTags, setEditableTags] = useState("");
  const [trending, setTrending] = useState<TrendingKeywordLite[]>([]);
  const [suggestedTags, setSuggestedTags] = useState<string[]>([]);
  const [tagsLoading, setTagsLoading] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    if (!activeId) return;
    (async () => {
      try {
        const { data } = await api.get("/videos", { params: { channelId: activeId, pageSize: 100, sort: "publishedAt" } });
        setVideos(data.videos.map((v: VideoOption) => ({ id: v.id, title: v.title })));
        if (data.videos[0]) setVideoId(data.videos[0].id);
      } catch (err) {
        toast.error(apiErrorMessage(err));
      }
    })();
  }, [activeId]);

  useEffect(() => {
    if (!activeId) return;
    setTrending([]);
    setSuggestedTags([]);
    if (!videoId) return;
    let active = true;
    setTagsLoading(true);
    (async () => {
      try {
        const { data } = await api.get("/feed/video-tags", { params: { videoId } });
        if (!active) return;
        setSuggestedTags(Array.isArray(data.suggestedTags) ? data.suggestedTags : []);
        setTrending(
          Array.isArray(data.keywords)
            ? data.keywords.slice(0, 12).map((k: { keyword: string; searchVolume: number; opportunityScore?: number }) => ({
                keyword: k.keyword,
                searchVolume: k.searchVolume,
                opportunityScore: k.opportunityScore,
              }))
            : [],
        );
      } catch {
        /* trending tags are optional here */
      } finally {
        if (active) setTagsLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [activeId, videoId]);

  async function generate() {
    if (!videoId) return;
    setBusy(true);
    try {
      if (tab === "titles") {
        const { data } = await api.post("/ai/titles", { videoId });
        setTitles(data.titles);
        setEditableTitle(data.titles[0]?.title ?? "");
      } else if (tab === "description") {
        const { data } = await api.post("/ai/description", { videoId });
        setDescription(data.description);
        setEditableDesc(data.description);
        setHashtags(data.hashtags);
        setDescScore(data.score ?? null);
      } else {
        const { data } = await api.post("/ai/keywords", { videoId });
        const cleanTags = cleanTagList(data.tags ?? []);
        setKeywords(data.keywords);
        setTags(cleanTags);
        setEditableTags(cleanTags.join(", "));
        if (Array.isArray(data.trending) && data.trending.length) {
          setTrending(
            data.trending.slice(0, 12).map((k: { keyword: string; searchVolume: number; opportunityScore?: number }) => ({
              keyword: k.keyword,
              searchVolume: k.searchVolume,
              opportunityScore: k.opportunityScore,
            })),
          );
        }
      }
      toast.success("Generated with AI");
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function scoreDescription() {
    if (!videoId) return;
    setBusy(true);
    try {
      const { data } = await api.post<{ score: DescriptionScore }>("/ai/description-score", {
        videoId,
        text: editableDesc,
      });
      setDescScore(data.score);
      toast.success(`Description score: ${data.score.score}/100`);
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function apply(payload: { title?: string; description?: string; tags?: string[] }) {
    if (!videoId) return;
    setBusy(true);
    try {
      await api.post(`/videos/${videoId}/apply`, { ...payload, approved: true });
      toast.success("Applied to YouTube");
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  function mergeTags(...extras: string[]) {
    return cleanTagList([...editableTags.split(","), ...extras]);
  }

  function loadSuggestedTags() {
    const finalTags = cleanTagList(suggestedTags);
    if (!finalTags.length) {
      toast.error("No suggested tags available yet — try refreshing or generating keywords.");
      return;
    }
    setEditableTags(finalTags.join(", "));
    toast.success(`Loaded ${finalTags.length} suggested tags for this video`);
  }

  async function applySuggestedTags() {
    const finalTags = cleanTagList(suggestedTags);
    if (!finalTags.length) {
      toast.error("No suggested tags available yet.");
      return;
    }
    setEditableTags(finalTags.join(", "));
    await apply({ tags: finalTags });
  }

  function addTrendingToTags(keyword: string) {
    const next = mergeTags(keyword);
    setEditableTags(next.join(", "));
    toast.success(`Added "${keyword}" to tags`);
  }

  async function applyTrendingKeyword(keyword: string) {
    const next = mergeTags(keyword);
    setEditableTags(next.join(", "));
    await apply({ tags: next });
  }

  function copy(text: string) {
    void navigator.clipboard.writeText(text);
    setCopied(text);
    setTimeout(() => setCopied(null), 1500);
  }

  if (loading) return <Spinner />;
  if (!channels.length) return <EmptyState title="No channel connected" description="Connect a channel to optimize video SEO." />;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-white">Video SEO</h1>
        <p className="mt-1 text-sm text-muted-foreground">Generate and apply AI-optimized titles, descriptions and keywords.</p>
      </div>

      <Card>
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-[240px]">
            <label className="mb-1 block text-xs text-muted-foreground">Video</label>
            <Select value={videoId} onChange={(e) => setVideoId(e.target.value)}>
              {videos.map((v) => <option key={v.id} value={v.id}>{v.title}</option>)}
            </Select>
          </div>
          <div className="flex gap-1 rounded-lg border border-border p-1">
            {(["titles", "description", "keywords"] as Tab[]).map((t) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize ${tab === t ? "bg-primary text-white" : "text-muted-foreground hover:text-white"}`}
              >
                {t}
              </button>
            ))}
          </div>
          <Button variant="gradient" loading={busy} onClick={generate} disabled={!videoId}>
            <Sparkles size={16} /> Generate
          </Button>
        </div>
      </Card>

      {tab === "titles" && (
        <Card>
          <CardTitle>Improved titles</CardTitle>
          <CardDescription>Choose one, edit if needed, then apply directly to YouTube.</CardDescription>
          {titles.length === 0 ? (
            <p className="mt-4 text-sm text-muted-foreground">Generate to see 5 improved title options.</p>
          ) : (
            <div className="mt-4 space-y-2">
              {titles.map((t, i) => (
                <div key={i} className="flex items-start gap-3 rounded-lg border border-border bg-background/40 p-3">
                  <Badge variant="default" className="mt-0.5">{i + 1}</Badge>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-white">{t.title}</p>
                    <p className="mt-1 text-xs text-muted-foreground">{t.rationale}</p>
                    <div className="mt-1 flex flex-wrap gap-1">{t.keywords.map((k) => <Badge key={k} variant="outline">{k}</Badge>)}</div>
                  </div>
                  <Button size="sm" variant="ghost" onClick={() => { setEditableTitle(t.title); }}>
                    Use
                  </Button>
                </div>
              ))}
              <div className="mt-4 space-y-2">
                <label className="text-xs text-muted-foreground">Edit & apply</label>
                <Input value={editableTitle} onChange={(e) => setEditableTitle(e.target.value)} />
                <div className="flex gap-2">
                  <Button size="sm" variant="gradient" loading={busy} onClick={() => apply({ title: editableTitle })}>
                    <Send size={14} /> Apply to YouTube
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => copy(editableTitle)}>
                    {copied === editableTitle ? <Check size={14} /> : <Copy size={14} />} Copy
                  </Button>
                </div>
              </div>
            </div>
          )}
        </Card>
      )}

      {tab === "description" && (
        <Card>
          <CardTitle>Optimized description</CardTitle>
          <CardDescription>Review, edit, and apply. Includes keywords, CTA and hashtags.</CardDescription>
          {!description ? (
            <p className="mt-4 text-sm text-muted-foreground">Generate to create a description.</p>
          ) : (
            <div className="mt-4 space-y-3">
              <Textarea className="min-h-[240px]" value={editableDesc} onChange={(e) => setEditableDesc(e.target.value)} />
              <div className="flex flex-wrap gap-1">{hashtags.map((h) => <Badge key={h} variant="purple">{h}</Badge>)}</div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="gradient" loading={busy} onClick={() => apply({ description: editableDesc })}>
                  <Send size={14} /> Apply to YouTube
                </Button>
                <Button size="sm" variant="outline" onClick={() => copy(editableDesc)}>
                  {copied === editableDesc ? <Check size={14} /> : <Copy size={14} />} Copy
                </Button>
                <Button size="sm" variant="outline" loading={busy} onClick={() => void scoreDescription()}>
                  <Check size={14} /> Score description
                </Button>
              </div>

              {descScore && (
                <div className="rounded-xl border border-border bg-background/40 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-white">SEO description score</p>
                    <Badge variant={descScore.score >= 75 ? "success" : descScore.score >= 50 ? "warning" : "danger"}>
                      {descScore.score}/100
                    </Badge>
                  </div>
                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    {descScore.breakdown.map((part) => (
                      <div key={part.key}>
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-foreground/80">{part.label}</span>
                          <span className="text-muted-foreground">{part.score}/{part.max}</span>
                        </div>
                        <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-primary to-accent"
                            style={{ width: `${Math.round((part.score / part.max) * 100)}%` }}
                          />
                        </div>
                        <p className="mt-0.5 text-[11px] text-muted-foreground">{part.note}</p>
                      </div>
                    ))}
                  </div>
                  {descScore.issues.length > 0 && (
                    <div className="mt-3 space-y-1">
                      {descScore.issues.map((issue, i) => (
                        <p key={i} className="text-xs text-amber-300/90">• {issue.message} <span className="text-foreground/70">{issue.fix}</span></p>
                      ))}
                    </div>
                  )}
                  {descScore.suggestions.length > 0 && (
                    <ul className="mt-3 list-disc space-y-1 pl-4 text-xs text-muted-foreground">
                      {descScore.suggestions.map((s, i) => <li key={i}>{s}</li>)}
                    </ul>
                  )}
                </div>
              )}
            </div>
          )}
        </Card>
      )}

      {tab === "keywords" && (
        <Card>
          <CardTitle>Keywords & tags</CardTitle>
          <CardDescription>Search intent and relevance per keyword.</CardDescription>

          {(suggestedTags.length > 0 || tagsLoading) && (
            <div className="mt-4 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-white">Trending tags for this video</p>
                  <p className="text-xs text-muted-foreground">
                    Based on this video's title, description and existing tags plus channel trending keywords.
                  </p>
                </div>
                {tagsLoading ? (
                  <Badge variant="outline">Loading…</Badge>
                ) : (
                  <Badge variant="success">{suggestedTags.length} final tags</Badge>
                )}
              </div>
              {suggestedTags.length > 0 && (
                <>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {suggestedTags.map((t) => (
                      <Badge key={t} variant="outline">{t}</Badge>
                    ))}
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" onClick={loadSuggestedTags}>
                      Load final tags
                    </Button>
                    <Button size="sm" variant="gradient" loading={busy} onClick={() => void applySuggestedTags()}>
                      <Send size={14} /> Apply final tags
                    </Button>
                  </div>
                </>
              )}
            </div>
          )}

          {trending.length > 0 && (
            <div className="mt-4 rounded-xl border border-primary/30 bg-primary/10 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-white">Trending keywords for this video</p>
                  <p className="text-xs text-muted-foreground">
                    Matched to this video's topic from estimated YouTube search demand. Add to tags or apply directly.
                  </p>
                </div>
                <Badge variant="purple">
                  <TrendingUp size={12} className="mr-1" /> Trending
                </Badge>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {trending.map((k) => (
                  <div
                    key={k.keyword}
                    className="flex items-center gap-2 rounded-lg border border-border bg-background/50 px-2.5 py-1.5 text-xs"
                  >
                    <span className="font-medium text-white">{k.keyword}</span>
                    <span className="text-muted-foreground">{formatNumber(k.searchVolume)}/mo</span>
                    <button
                      type="button"
                      onClick={() => addTrendingToTags(k.keyword)}
                      className="text-primary hover:underline"
                    >
                      Add to tags
                    </button>
                    <button
                      type="button"
                      onClick={() => void applyTrendingKeyword(k.keyword)}
                      className="text-emerald-300 hover:underline"
                    >
                      Apply
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
          {keywords.length === 0 ? (
            <p className="mt-4 text-sm text-muted-foreground">Generate to see keyword suggestions.</p>
          ) : (
            <div className="mt-4 space-y-3">
              <div className="grid gap-2 sm:grid-cols-2">
                {keywords.map((k) => (
                  <div key={k.keyword} className="flex items-center justify-between rounded-lg border border-border bg-background/40 px-3 py-2 text-sm">
                    <span className="text-white">{k.keyword}</span>
                    <div className="flex items-center gap-2">
                      <Badge variant="outline">{k.intent}</Badge>
                      <span className="text-xs text-muted-foreground">{Math.round(k.relevance * 100)}%</span>
                    </div>
                  </div>
                ))}
              </div>
              <div className="space-y-2">
                <label className="text-xs text-muted-foreground">Tags (comma separated, max 15)</label>
                <Input value={editableTags} onChange={(e) => setEditableTags(e.target.value)} />
              </div>
              <div className="flex gap-2">
                <Button
                  size="sm" variant="gradient" loading={busy}
                  onClick={() => apply({ tags: cleanTagList(editableTags) })}
                >
                  <Send size={14} /> Apply tags
                </Button>
                <Button size="sm" variant="outline" onClick={() => copy(editableTags)}>
                  {copied === editableTags ? <Check size={14} /> : <Copy size={14} />} Copy
                </Button>
              </div>
              {tags.length > 0 && (
                <p className="text-xs text-muted-foreground">Suggested tags: {tags.join(", ")}</p>
              )}
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
