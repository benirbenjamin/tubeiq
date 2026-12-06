import type { ChannelSummary } from "@/hooks/useChannels";
import { formatNumber } from "@/lib/utils";

export function ChannelSelector({
  channels,
  activeId,
  onChange,
}: {
  channels: ChannelSummary[];
  activeId: string | null;
  onChange: (id: string) => void;
}) {
  if (!channels.length) return null;
  const active = channels.find((c) => c.id === activeId);

  return (
    <div className="flex items-center gap-3 rounded-xl border border-border bg-card/60 p-2">
      {active?.avatarUrl && (
        <img src={active.avatarUrl} alt="" className="h-9 w-9 rounded-full object-cover" />
      )}
      <select
        value={activeId ?? ""}
        onChange={(e) => onChange(e.target.value)}
        className="h-9 min-w-[180px] rounded-lg border border-input bg-background px-2 text-sm text-white"
      >
        {channels.map((c) => (
          <option key={c.id} value={c.id}>
            {c.title} · {formatNumber(c.subscriberCount)} subs
          </option>
        ))}
      </select>
    </div>
  );
}
