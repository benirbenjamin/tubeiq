import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { ArrowLeft, Save } from "lucide-react";
import { api, apiErrorMessage } from "@/lib/api";
import { useChannels } from "@/hooks/useChannels";
import { ChannelSelector } from "@/components/ChannelSelector";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { Input, Label, Textarea } from "@/components/ui/input";
import { EmptyState, Spinner } from "@/components/ui/misc";
import { formatNumber } from "@/lib/utils";

interface ChannelDetails {
  id: string;
  youtubeId: string;
  title: string;
  handle?: string | null;
  description?: string | null;
  keywords?: string | null;
  country?: string | null;
  avatarUrl?: string | null;
  subscriberCount: number;
  videoCount: number;
}

export default function ChannelSettings() {
  const { channels, activeId, setActiveId, loading, refresh } = useChannels();
  const [channel, setChannel] = useState<ChannelDetails | null>(null);
  const [loadingChannel, setLoadingChannel] = useState(false);
  const [saving, setSaving] = useState(false);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [keywords, setKeywords] = useState("");
  const [country, setCountry] = useState("");

  useEffect(() => {
    if (!activeId) {
      setChannel(null);
      return;
    }
    setLoadingChannel(true);
    (async () => {
      try {
        const { data } = await api.get<{ channel: ChannelDetails }>(`/channels/${activeId}`);
        setChannel(data.channel);
        setTitle(data.channel.title ?? "");
        setDescription(data.channel.description ?? "");
        setKeywords(data.channel.keywords ?? "");
        setCountry(data.channel.country ?? "");
      } catch (err) {
        toast.error(apiErrorMessage(err));
      } finally {
        setLoadingChannel(false);
      }
    })();
  }, [activeId]);

  async function save() {
    if (!activeId || !channel) return;
    if (!title.trim()) {
      toast.error("Channel title is required");
      return;
    }
    if (
      !confirm(
        `Update YouTube channel settings?\n\nTitle: ${title}\nDescription: ${description.slice(0, 120)}${description.length > 120 ? "…" : ""}\nKeywords: ${keywords || "—"}\nCountry: ${country || "—"}`,
      )
    ) {
      return;
    }
    setSaving(true);
    try {
      const { data } = await api.patch<{ channel: ChannelDetails }>(
        `/channels/${activeId}/settings`,
        {
          title: title.trim(),
          description,
          keywords,
          country: country.trim().toUpperCase(),
          approved: true,
        },
      );
      setChannel(data.channel);
      toast.success("Channel settings updated on YouTube");
      void refresh();
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <Spinner />;
  if (!channels.length) {
    return (
      <EmptyState
        title="No channel connected"
        description="Connect a YouTube channel to edit its title, description, keywords and country."
        action={<Link to="/channels"><Button variant="gradient">Connect channel</Button></Link>}
      />
    );
  }

  return (
    <div className="space-y-5">
      <Link to="/channels" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-white">
        <ArrowLeft size={16} /> Back to channels
      </Link>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white">Channel Settings</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Update your YouTube channel branding. Changes are applied to YouTube after you confirm.
          </p>
        </div>
        <ChannelSelector channels={channels} activeId={activeId} onChange={setActiveId} />
      </div>

      {loadingChannel ? (
        <Spinner />
      ) : !channel ? (
        <EmptyState title="Channel not loaded" description="Select a channel to edit its settings." />
      ) : (
        <div className="grid gap-5 lg:grid-cols-3">
          <Card className="lg:col-span-2 space-y-4">
            <CardTitle>Channel branding</CardTitle>
            <CardDescription>
              YouTube channel title, description, keywords and country. Keep them accurate and original.
            </CardDescription>

            <div className="space-y-1.5">
              <Label htmlFor="ch-title">Channel title</Label>
              <Input
                id="ch-title"
                maxLength={100}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ch-description">Channel description</Label>
              <Textarea
                id="ch-description"
                rows={7}
                maxLength={1000}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe who your channel helps, what you upload and how often."
              />
              <p className="text-xs text-muted-foreground">
                {description.length}/1000 characters — aim for 250+ characters with your main topics.
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ch-keywords">Channel keywords</Label>
              <Textarea
                id="ch-keywords"
                rows={3}
                value={keywords}
                onChange={(e) => setKeywords(e.target.value)}
                placeholder="e.g. youtube seo, video marketing, creator tips"
              />
              <p className="text-xs text-muted-foreground">
                Comma-separated. YouTube allows up to ~500 characters. Multi-word keywords are sent quoted.
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ch-country">Country (2-letter code)</Label>
              <Input
                id="ch-country"
                maxLength={2}
                value={country}
                onChange={(e) => setCountry(e.target.value.toUpperCase())}
                placeholder="US"
                className="w-32"
              />
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Button variant="gradient" loading={saving} onClick={() => void save()}>
                <Save size={16} /> Save to YouTube
              </Button>
              <span className="text-xs text-muted-foreground">
                Your approval is required before anything changes on YouTube.
              </span>
            </div>
          </Card>

          <div className="space-y-4">
            <Card>
              <CardTitle>Current channel</CardTitle>
              <div className="mt-4 flex items-center gap-3">
                {channel.avatarUrl ? (
                  <img src={channel.avatarUrl} alt="" className="h-14 w-14 rounded-full object-cover" />
                ) : (
                  <div className="h-14 w-14 rounded-full bg-secondary" />
                )}
                <div className="min-w-0">
                  <p className="truncate font-semibold text-white">{channel.title}</p>
                  <p className="text-xs text-muted-foreground">
                    {channel.handle ? `${channel.handle} · ` : ""}
                    {formatNumber(channel.subscriberCount)} subscribers · {formatNumber(channel.videoCount)} videos
                  </p>
                </div>
              </div>
            </Card>

            <Card>
              <CardTitle>Tips for better channel SEO</CardTitle>
              <ul className="mt-3 list-disc space-y-2 pl-4 text-sm text-muted-foreground">
                <li>Put your main topic and audience in the first sentence of the description.</li>
                <li>Use 5–10 specific channel keywords instead of broad generic words.</li>
                <li>Keep branding consistent with your thumbnails and video titles.</li>
                <li>Channel changes require edit access via Google OAuth.</li>
              </ul>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
