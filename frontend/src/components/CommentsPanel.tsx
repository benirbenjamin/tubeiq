import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { MessageSquare, RefreshCw, Send, Sparkles, ThumbsUp } from "lucide-react";
import { api, apiErrorMessage } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/misc";
import { Textarea } from "@/components/ui/input";
import { formatDate, formatNumber } from "@/lib/utils";

interface CommentReply {
  id: string;
  authorName: string;
  authorAvatarUrl?: string;
  text: string;
  likeCount: number;
  publishedAt?: string;
}

interface CommentItem {
  id: string;
  authorName: string;
  authorAvatarUrl?: string;
  text: string;
  likeCount: number;
  publishedAt?: string;
  canReply: boolean;
  replies: CommentReply[];
}

interface ReplySuggestion {
  text: string;
  tone: string;
  rationale: string;
}

const TONES = ["friendly", "professional", "witty", "helpful", "concise"] as const;

export function CommentsPanel({ videoId, videoTitle }: { videoId: string; videoTitle?: string }) {
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [disabled, setDisabled] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [requiresReconnect, setRequiresReconnect] = useState(false);
  const [tone, setTone] = useState<(typeof TONES)[number]>("friendly");
  const [suggestions, setSuggestions] = useState<Record<string, ReplySuggestion[]>>({});
  const [sentiment, setSentiment] = useState<Record<string, string>>({});
  const [suggestBusy, setSuggestBusy] = useState<string | null>(null);
  const [replyText, setReplyText] = useState<Record<string, string>>({});
  const [replyBusy, setReplyBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!videoId) return;
    setLoading(true);
    setLoadError(null);
    setRequiresReconnect(false);
    try {
      const { data } = await api.get<{
        comments: CommentItem[];
        disabled?: boolean;
        error?: string;
        requiresReconnect?: boolean;
      }>(`/videos/${videoId}/comments`, { params: { maxResults: 50, order: "time" } });
      setComments(data.comments ?? []);
      setDisabled(Boolean(data.disabled));
      if (data.error) {
        setLoadError(data.error);
        setRequiresReconnect(Boolean(data.requiresReconnect));
        toast.warning(data.error);
      }
    } catch (err) {
      const message = apiErrorMessage(err);
      setLoadError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }, [videoId]);

  useEffect(() => {
    setComments([]);
    setSuggestions({});
    setSentiment({});
    setReplyText({});
    setLoadError(null);
    void load();
  }, [load]);

  async function generateSuggestions(comment: CommentItem) {
    setSuggestBusy(comment.id);
    try {
      const { data } = await api.post<{ sentiment: string; replies: ReplySuggestion[] }>(
        `/videos/${videoId}/comments/${comment.id}/reply-suggestions`,
        {
          commentText: comment.text,
          commentAuthor: comment.authorName,
          tone,
        },
      );
      setSuggestions((prev) => ({ ...prev, [comment.id]: data.replies }));
      setSentiment((prev) => ({ ...prev, [comment.id]: data.sentiment }));
      if (!replyText[comment.id] && data.replies[0]) {
        setReplyText((prev) => ({ ...prev, [comment.id]: data.replies[0].text }));
      }
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setSuggestBusy(null);
    }
  }

  async function postReply(comment: CommentItem) {
    const text = (replyText[comment.id] ?? "").trim();
    if (!text) {
      toast.error("Write or choose a reply first");
      return;
    }
    if (!confirm(`Post this reply to ${comment.authorName} on YouTube?\n\n${text}`)) return;
    setReplyBusy(comment.id);
    try {
      await api.post(`/videos/${videoId}/comments/${comment.id}/reply`, { text, approved: true });
      toast.success("Reply posted on YouTube");
      setReplyText((prev) => ({ ...prev, [comment.id]: "" }));
      await load();
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setReplyBusy(null);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
        <RefreshCw size={14} className="animate-spin" /> Loading comments from YouTube…
      </div>
    );
  }

  if (loadError && comments.length === 0) {
    return (
      <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-200">
        <p>{loadError}</p>
        {requiresReconnect && (
          <Link to="/channels" className="mt-3 inline-flex">
            <Button size="sm" variant="gradient">Reconnect YouTube channel</Button>
          </Link>
        )}
      </div>
    );
  }

  if (disabled) {
    return (
      <p className="rounded-lg border border-border bg-background/40 p-4 text-sm text-muted-foreground">
        Comments are disabled for this video on YouTube.
      </p>
    );
  }

  if (!comments.length) {
    return (
      <div className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
        <MessageSquare className="mx-auto mb-2 text-muted-foreground" size={22} />
        No comments yet{videoTitle ? ` on "${videoTitle}"` : ""}. New comments will appear here when you refresh.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          {comments.length} comment{comments.length === 1 ? "" : "s"} from YouTube. Nothing is posted without your approval.
        </p>
        <div className="flex items-center gap-2">
          <label className="text-xs text-muted-foreground" htmlFor="reply-tone">Tone</label>
          <select
            id="reply-tone"
            value={tone}
            onChange={(e) => setTone(e.target.value as (typeof TONES)[number])}
            className="h-8 rounded-lg border border-input bg-background px-2 text-xs text-white"
          >
            {TONES.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
          <Button size="sm" variant="outline" onClick={() => void load()}>
            <RefreshCw size={13} /> Refresh
          </Button>
        </div>
      </div>

      {comments.map((comment) => {
        const suggested = suggestions[comment.id] ?? [];
        const commentSentiment = sentiment[comment.id];
        return (
          <article key={comment.id} className="rounded-xl border border-border bg-background/40 p-4">
            <div className="flex items-start gap-3">
              {comment.authorAvatarUrl ? (
                <img src={comment.authorAvatarUrl} alt="" className="h-8 w-8 rounded-full object-cover" />
              ) : (
                <div className="flex h-8 w-8 items-center justify-center rounded-full bg-secondary text-xs text-muted-foreground">
                  {comment.authorName.slice(0, 1).toUpperCase()}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-medium text-white">{comment.authorName}</p>
                  <span className="text-xs text-muted-foreground">{formatDate(comment.publishedAt)}</span>
                  <span className="flex items-center gap-1 text-xs text-muted-foreground">
                    <ThumbsUp size={11} /> {formatNumber(comment.likeCount)}
                  </span>
                  {commentSentiment && <Badge variant="purple">{commentSentiment}</Badge>}
                </div>
                <p className="mt-1.5 whitespace-pre-wrap text-sm text-foreground/85">{comment.text}</p>

                {comment.replies.length > 0 && (
                  <div className="mt-3 space-y-2 border-l-2 border-border pl-3">
                    {comment.replies.map((reply) => (
                      <div key={reply.id}>
                        <p className="text-xs font-medium text-blue-300">{reply.authorName} · {formatDate(reply.publishedAt)}</p>
                        <p className="mt-0.5 whitespace-pre-wrap text-xs text-foreground/75">{reply.text}</p>
                      </div>
                    ))}
                  </div>
                )}

                {comment.canReply && (
                  <div className="mt-3 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        size="sm"
                        variant="gradient"
                        loading={suggestBusy === comment.id}
                        onClick={() => void generateSuggestions(comment)}
                      >
                        <Sparkles size={13} /> AI reply suggestions
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        loading={replyBusy === comment.id}
                        onClick={() => void postReply(comment)}
                      >
                        <Send size={13} /> Post reply to YouTube
                      </Button>
                    </div>

                    {suggested.length > 0 && (
                      <div className="grid gap-2 sm:grid-cols-3">
                        {suggested.map((s, i) => (
                          <button
                            key={i}
                            type="button"
                            onClick={() => setReplyText((prev) => ({ ...prev, [comment.id]: s.text }))}
                            className="rounded-lg border border-border bg-card/70 p-3 text-left text-xs transition-colors hover:border-primary/50"
                          >
                            <span className="mb-1 block text-[10px] uppercase tracking-wide text-primary">{s.tone}</span>
                            <span className="block text-foreground/85">{s.text}</span>
                            <span className="mt-1 block text-[10px] text-muted-foreground">{s.rationale}</span>
                          </button>
                        ))}
                      </div>
                    )}

                    <Textarea
                      rows={2}
                      placeholder="Write a reply or choose a suggestion above…"
                      value={replyText[comment.id] ?? ""}
                      onChange={(e) => setReplyText((prev) => ({ ...prev, [comment.id]: e.target.value }))}
                    />
                  </div>
                )}
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}
