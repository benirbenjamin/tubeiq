import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Bell, CheckCheck } from "lucide-react";
import { api, apiErrorMessage } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge, EmptyState, Spinner } from "@/components/ui/misc";
import { cn, formatDate } from "@/lib/utils";

interface AppNotification {
  id: string;
  type: string;
  title: string;
  body?: string | null;
  read: boolean;
  createdAt: string;
}

function linkForType(type: string): string {
  if (type === "ticket") return "/help";
  if (type === "analysis") return "/optimization";
  if (type === "payment") return "/subscription";
  return "/";
}

export default function Notifications() {
  const [items, setItems] = useState<AppNotification[]>([]);
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try {
      const { data } = await api.get<{ notifications: AppNotification[] }>("/account/notifications");
      setItems(data.notifications);
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function markAll() {
    try {
      await api.post("/account/notifications/read", { all: true });
      setItems((prev) => prev.map((n) => ({ ...n, read: true })));
    } catch (err) {
      toast.error(apiErrorMessage(err));
    }
  }

  async function markOne(id: string) {
    try {
      await api.post("/account/notifications/read", { ids: [id] });
      setItems((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
    } catch {
      /* ignore */
    }
  }

  const unread = items.filter((n) => !n.read).length;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white">Notifications</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {unread > 0 ? `${unread} unread notification${unread === 1 ? "" : "s"}` : "You're all caught up."}
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={markAll} disabled={unread === 0}>
          <CheckCheck size={14} /> Mark all as read
        </Button>
      </div>

      {loading ? (
        <Spinner />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Bell size={34} />}
          title="No notifications yet"
          description="Support replies, payment confirmations and analysis results will appear here."
        />
      ) : (
        <div className="space-y-2">
          {items.map((n) => (
            <Card
              key={n.id}
              className={cn("flex flex-wrap items-start gap-3 p-4", !n.read && "border-primary/40 bg-primary/5")}
            >
              <div className="mt-0.5 rounded-lg bg-primary/10 p-2 text-primary">
                <Bell size={16} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-medium text-white">{n.title}</p>
                  {!n.read && <Badge variant="warning">New</Badge>}
                  <span className="ml-auto text-xs text-muted-foreground">
                    {formatDate(n.createdAt)}
                  </span>
                </div>
                {n.body && <p className="mt-1 text-sm text-muted-foreground">{n.body}</p>}
                <div className="mt-2 flex gap-2">
                  <Link to={linkForType(n.type)} onClick={() => void markOne(n.id)}>
                    <Button size="sm" variant="outline">Open</Button>
                  </Link>
                  {!n.read && (
                    <Button size="sm" variant="ghost" onClick={() => void markOne(n.id)}>
                      Mark as read
                    </Button>
                  )}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
