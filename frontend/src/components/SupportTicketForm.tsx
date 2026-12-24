import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { LifeBuoy, Send } from "lucide-react";
import { api, apiErrorMessage } from "@/lib/api";
import { useAuth } from "@/store/auth";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/misc";
import { formatDate } from "@/lib/utils";

export interface Ticket {
  id: string;
  subject: string;
  message: string;
  status: string;
  priority?: string;
  adminReply?: string | null;
  createdAt: string;
}

/**
 * Support ticket form + the user's ticket history (including admin replies).
 * Used on the About page, the dashboard and the Help page.
 */
export function SupportTicketForm({
  showHistory = true,
  className,
}: {
  showHistory?: boolean;
  className?: string;
}) {
  const { user } = useAuth();
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [form, setForm] = useState({ subject: "", message: "", priority: "normal" });
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);

  async function load() {
    if (!user) return;
    setLoading(true);
    try {
      const { data } = await api.get<{ tickets: Ticket[] }>("/account/support/tickets");
      setTickets(data.tickets);
    } catch {
      /* ignore on first load */
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  if (!user) {
    return (
      <div className="rounded-lg border border-border bg-background/40 p-4 text-sm text-muted-foreground">
        <Link to="/login" className="font-medium text-primary hover:underline">
          Sign in
        </Link>{" "}
        to submit a support ticket.
      </div>
    );
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.subject.trim() || form.message.trim().length < 10) {
      toast.error("Please add a subject and a message (at least 10 characters).");
      return;
    }
    setBusy(true);
    try {
      await api.post("/account/support/tickets", form);
      setForm({ subject: "", message: "", priority: "normal" });
      toast.success("Ticket submitted — our team will reply here.");
      await load();
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={className}>
      <form onSubmit={submit} className="space-y-3">
        <div className="flex items-center gap-2 text-sm font-medium text-white">
          <LifeBuoy size={16} className="text-primary" /> Submit a support request
        </div>
        <Input
          placeholder="Subject"
          value={form.subject}
          onChange={(e) => setForm({ ...form, subject: e.target.value })}
          required
        />
        <Textarea
          placeholder="Describe your issue or question (at least 10 characters)…"
          value={form.message}
          onChange={(e) => setForm({ ...form, message: e.target.value })}
          required
        />
        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={form.priority}
            onChange={(e) => setForm({ ...form, priority: e.target.value })}
            className="w-36"
          >
            <option value="low">Low priority</option>
            <option value="normal">Normal priority</option>
            <option value="high">High priority</option>
          </Select>
          <Button type="submit" variant="gradient" loading={busy}>
            <Send size={16} /> Submit ticket
          </Button>
        </div>
      </form>

      {showHistory && (
        <div className="mt-5 space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Your tickets
          </p>
          {loading && tickets.length === 0 && (
            <p className="text-sm text-muted-foreground">Loading…</p>
          )}
          {!loading && tickets.length === 0 && (
            <p className="text-sm text-muted-foreground">No tickets yet.</p>
          )}
          {tickets.map((t) => (
            <div key={t.id} className="rounded-lg border border-border bg-background/40 p-3">
              <div className="flex flex-wrap items-center gap-2">
                <Badge
                  variant={
                    t.status === "open" ? "warning" : t.status === "closed" ? "outline" : "default"
                  }
                >
                  {t.status}
                </Badge>
                <p className="text-sm font-medium text-white">{t.subject}</p>
                <span className="ml-auto text-xs text-muted-foreground">
                  {formatDate(t.createdAt)}
                </span>
              </div>
              <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">{t.message}</p>
              {t.adminReply ? (
                <p className="mt-2 whitespace-pre-wrap rounded-md border border-primary/20 bg-primary/10 p-2 text-sm text-blue-200">
                  <span className="font-semibold">Support reply: </span>
                  {t.adminReply}
                </p>
              ) : (
                <p className="mt-2 text-xs text-muted-foreground">Awaiting a reply from support.</p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
