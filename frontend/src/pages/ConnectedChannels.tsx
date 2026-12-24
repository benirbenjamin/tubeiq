import { useEffect, useState } from "react";
import { useSearchParams, Link } from "react-router-dom";
import { toast } from "sonner";
import { Youtube, Plus, Trash2, RefreshCw, ExternalLink, SlidersHorizontal } from "lucide-react";
import { api, apiErrorMessage, startYouTubeOAuth } from "@/lib/api";
import { useChannels } from "@/hooks/useChannels";
import { Button } from "@/components/ui/button";
import { Card, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge, EmptyState, Progress, Spinner } from "@/components/ui/misc";
import { formatNumber, formatDate } from "@/lib/utils";

interface Connection {
  id: string;
  email?: string | null;
  revoked: boolean;
  createdAt: string;
  channels: Array<{
    id: string; youtubeId: string; title: string; avatarUrl?: string | null;
    subscriberCount: number; videoCount: number; syncStatus: string; lastSyncedAt?: string | null;
  }>;
}

export default function ConnectedChannels() {
  const [params, setParams] = useSearchParams();
  const { refresh } = useChannels();
  const [connections, setConnections] = useState<Connection[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const { data } = await api.get("/youtube/connections");
      setConnections(data.connections);
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const connected = params.get("connected");
    const error = params.get("error");
    if (connected) toast.success("YouTube channel connected. Syncing…");
    if (error) toast.error(`Connection failed: ${error}`);
    if (connected || error) setParams({}, { replace: true });
    void load();
    void refresh();
    // eslint-disable-next-line
  }, []);

  async function connect() {
    setBusy(true);
    try {
      await startYouTubeOAuth();
    } catch (err) {
      toast.error(apiErrorMessage(err));
      setBusy(false);
    }
  }

  async function reconnect() {
    setBusy(true);
    try {
      await startYouTubeOAuth({ reconnect: true });
    } catch (err) {
      toast.error(apiErrorMessage(err));
      setBusy(false);
    }
  }

  async function disconnect(id: string) {
    if (!confirm("Disconnect this Google account and revoke access? Channel data will be removed.")) return;
    setBusy(true);
    try {
      await api.delete(`/youtube/connections/${id}`);
      toast.success("Disconnected");
      void load();
      void refresh();
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function sync(channelId: string) {
    try {
      const { data } = await api.post(`/channels/${channelId}/sync`);
      toast.success(data.background ? "Sync started" : "Sync started");
      setTimeout(() => { void load(); void refresh(); }, 2500);
    } catch (err) {
      toast.error(apiErrorMessage(err));
    }
  }

  if (loading) return <Spinner />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white">Connected Channels</h1>
          <p className="mt-1 text-sm text-muted-foreground">Manage Google connections and channel sync.</p>
        </div>
        <div className="flex items-center gap-2">
          <Link to="/channel-settings"><Button variant="outline"><SlidersHorizontal size={16} /> Channel settings</Button></Link>
          <Button variant="gradient" loading={busy} onClick={connect}><Plus size={16} /> Connect YouTube</Button>
        </div>
      </div>

      {connections.length === 0 ? (
        <EmptyState
          icon={<Youtube size={40} />}
          title="No connections"
          description="Connect your YouTube channel to start syncing videos and analytics."
          action={<Button variant="gradient" onClick={connect}><Youtube size={16} /> Connect YouTube</Button>}
        />
      ) : (
        <div className="space-y-4">
          {connections.map((c) => (
            <Card key={c.id}>
              <div className="flex flex-wrap items-center gap-2 border-b border-border pb-3">
                <Youtube size={18} className="text-red-400" />
                <p className="font-medium text-white">{c.email ?? "Google account"}</p>
                <Badge variant={c.revoked ? "danger" : "success"}>{c.revoked ? "revoked" : "active"}</Badge>
                <span className="text-xs text-muted-foreground">Connected {formatDate(c.createdAt)}</span>
                <Button size="sm" variant="outline" className="ml-auto" loading={busy} onClick={() => void reconnect()}>
                  <RefreshCw size={14} /> Reconnect
                </Button>
                <Button size="sm" variant="ghost" className="text-red-300" onClick={() => disconnect(c.id)}>
                  <Trash2 size={14} /> Disconnect
                </Button>
              </div>
              <div className="mt-3 space-y-3">
                {c.channels.map((ch) => (
                  <div key={ch.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-background/40 p-3">
                    {ch.avatarUrl ? <img src={ch.avatarUrl} className="h-10 w-10 rounded-full object-cover" alt="" /> : <div className="flex h-10 w-10 items-center justify-center rounded-full bg-secondary"><Youtube size={16} /></div>}
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium text-white">{ch.title}</p>
                      <p className="text-xs text-muted-foreground">
                        {formatNumber(ch.subscriberCount)} subs · {formatNumber(ch.videoCount)} videos
                        {ch.lastSyncedAt ? ` · synced ${formatDate(ch.lastSyncedAt)}` : ""}
                      </p>
                    </div>
                    <Badge variant={ch.syncStatus === "error" ? "danger" : ch.syncStatus === "syncing" ? "warning" : "success"}>{ch.syncStatus}</Badge>
                    <Button size="sm" variant="outline" onClick={() => sync(ch.id)}><RefreshCw size={14} /> Sync</Button>
                    <Link to="/channel-settings"><Button size="sm" variant="outline"><SlidersHorizontal size={14} /> Settings</Button></Link>
                    <Link to="/analyzer"><Button size="sm" variant="ghost"><ExternalLink size={14} /> Analyze</Button></Link>
                  </div>
                ))}
                {c.channels.length === 0 && <p className="text-sm text-muted-foreground">No channels found for this account.</p>}
              </div>
            </Card>
          ))}
        </div>
      )}

      <Card>
        <CardTitle>Permissions requested</CardTitle>
        <CardDescription className="mt-1">
          TubeIQ requests read access to your channel/videos, YouTube Analytics, and edit access for metadata, thumbnails, visibility/scheduling, comments replies and channel settings. Every change requires your approval, and you can revoke access anytime.
        </CardDescription>
      </Card>
    </div>
  );
}
