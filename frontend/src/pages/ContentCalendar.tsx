import { useEffect, useState } from "react";
import { toast } from "sonner";
import { CalendarDays, Sparkles } from "lucide-react";
import { api, apiErrorMessage } from "@/lib/api";
import { useChannels } from "@/hooks/useChannels";
import { ChannelSelector } from "@/components/ChannelSelector";
import { Button } from "@/components/ui/button";
import { Card, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge, EmptyState, Spinner } from "@/components/ui/misc";

interface Entry { date: string; title: string; format: string; rationale: string }

export default function ContentCalendar() {
  const { channels, activeId, setActiveId, loading } = useChannels();
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [entries, setEntries] = useState<Entry[]>([]);
  const [busy, setBusy] = useState(false);
  const [fetching, setFetching] = useState(true);

  useEffect(() => {
    if (!activeId) return;
    setFetching(true);
    (async () => {
      try {
        const { data } = await api.get("/content/calendars");
        const found = data.calendars.find((c: { channelId: string; month: string }) => c.channelId === activeId && c.month === month);
        setEntries(found?.entries ?? []);
      } catch (err) {
        toast.error(apiErrorMessage(err));
      } finally {
        setFetching(false);
      }
    })();
  }, [activeId, month]);

  async function generate() {
    if (!activeId) return;
    setBusy(true);
    try {
      const { data } = await api.post("/ai/content-calendar", { channelId: activeId, month });
      setEntries(data.entries);
      toast.success("Calendar generated");
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <Spinner />;
  if (!channels.length) return <EmptyState title="No channel connected" description="Connect a channel to plan content." />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white">Content Calendar</h1>
          <p className="mt-1 text-sm text-muted-foreground">A 30-day plan tailored to your channel.</p>
        </div>
        <ChannelSelector channels={channels} activeId={activeId} onChange={setActiveId} />
      </div>

      <Card>
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="mb-1 block text-xs text-muted-foreground">Month</label>
            <Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="w-44" />
          </div>
          <Button variant="gradient" loading={busy} onClick={generate}><Sparkles size={16} /> Generate 30-day plan</Button>
        </div>
      </Card>

      {fetching ? (
        <Spinner />
      ) : entries.length === 0 ? (
        <EmptyState icon={<CalendarDays size={36} />} title="No calendar for this month" description="Generate a plan to see scheduled content." />
      ) : (
        <div className="space-y-3">
          {entries
            .slice()
            .sort((a, b) => a.date.localeCompare(b.date))
            .map((e, i) => {
              const d = new Date(e.date);
              return (
                <Card key={i} className="flex items-start gap-4">
                  <div className="w-16 shrink-0 rounded-xl bg-primary/10 p-2 text-center">
                    <p className="text-[10px] uppercase text-primary">{d.toLocaleDateString(undefined, { month: "short" })}</p>
                    <p className="text-xl font-bold text-white">{d.getDate()}</p>
                  </div>
                  <div className="min-w-0">
                    <p className="font-medium text-white">{e.title}</p>
                    <p className="mt-1 text-xs text-muted-foreground">{e.rationale}</p>
                    <Badge variant="outline" className="mt-2">{e.format}</Badge>
                  </div>
                </Card>
              );
            })}
        </div>
      )}
    </div>
  );
}
