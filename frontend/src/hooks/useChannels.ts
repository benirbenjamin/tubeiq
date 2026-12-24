import { useCallback, useEffect, useState } from "react";
import { api, apiErrorMessage } from "@/lib/api";
import { toast } from "sonner";

export interface ChannelSummary {
  id: string;
  youtubeId: string;
  title: string;
  handle?: string | null;
  avatarUrl?: string | null;
  subscriberCount: number;
  viewCount: number;
  videoCount: number;
  syncStatus: string;
  syncProgress: number;
  lastSyncedAt?: string | null;
  overallScore?: number | null;
  lastAnalysisAt?: string | null;
}

export function useChannels() {
  const [channels, setChannels] = useState<ChannelSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeId, setActiveIdState] = useState<string | null>(
    () => localStorage.getItem("tubeiq.activeChannel"),
  );

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get<{ channels: ChannelSummary[] }>("/channels");
      setChannels(data.channels);
      setError(null);
      setActiveIdState((prev) => {
        const valid = data.channels.find((c) => c.id === prev);
        const next = valid?.id ?? data.channels[0]?.id ?? null;
        if (next) localStorage.setItem("tubeiq.activeChannel", next);
        return next;
      });
    } catch (err) {
      setError(apiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const setActiveId = useCallback((id: string) => {
    localStorage.setItem("tubeiq.activeChannel", id);
    setActiveIdState(id);
  }, []);

  const active = channels.find((c) => c.id === activeId) ?? null;

  const syncChannel = useCallback(
    async (id: string) => {
      try {
        const { data } = await api.post(`/channels/${id}/sync`);
        toast.success(data.background ? "Sync started in the background" : "Channel synced");
        await refresh();
        if (data.background) setTimeout(() => void refresh(), 4000);
      } catch (err) {
        toast.error(apiErrorMessage(err));
      }
    },
    [refresh],
  );

  return { channels, loading, error, activeId, active, setActiveId, refresh, syncChannel };
}
