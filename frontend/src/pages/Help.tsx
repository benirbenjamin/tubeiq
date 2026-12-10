import { useEffect, useState } from "react";
import { toast } from "sonner";
import { LifeBuoy, Send } from "lucide-react";
import { api, apiErrorMessage } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card, CardTitle, CardDescription } from "@/components/ui/card";
import { Input, Textarea } from "@/components/ui/input";
import { Badge, Spinner } from "@/components/ui/misc";
import { formatDate } from "@/lib/utils";

const faqs = [
  { q: "How does TubeIQ connect to YouTube?", a: "Through official Google OAuth 2.0. You grant read access to your channel, videos and Analytics, plus edit access for metadata and thumbnails. TubeIQ never sees your Google password." },
  { q: "Are changes applied automatically?", a: "No. Every optimization requires your explicit approval in the Optimization Center before any YouTube API write is executed." },
  { q: "Which AI models are used?", a: "Analysis runs on DeepSeek (text) and image generation on OpenAI. Both are configured via environment variables (DEEPSEEK_MODEL, OPENAI_IMAGE_MODEL)." },
  { q: "Why is some analytics missing?", a: "YouTube Analytics only exposes data when the required scopes are granted and enough time has passed. TubeIQ never invents missing metrics." },
  { q: "Can I roll back an optimization?", a: "Yes for titles, descriptions and tags. Each change stores the previous values in Optimization History." },
];

interface Ticket { id: string; subject: string; message: string; status: string; adminReply?: string | null; createdAt: string }

export default function Help() {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [form, setForm] = useState({ subject: "", message: "" });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const { data } = await api.get("/account/support/tickets");
      setTickets(data.tickets);
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => { void load(); }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api.post("/account/support/tickets", form);
      setForm({ subject: "", message: "" });
      toast.success("Ticket submitted");
      void load();
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-white">Help & Support</h1>
        <p className="mt-1 text-sm text-muted-foreground">Answers and a direct line to our team.</p>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardTitle>Frequently asked questions</CardTitle>
          <div className="mt-3 space-y-3">
            {faqs.map((f) => (
              <details key={f.q} className="rounded-lg border border-border bg-background/40 p-3">
                <summary className="cursor-pointer text-sm font-medium text-white">{f.q}</summary>
                <p className="mt-2 text-sm text-muted-foreground">{f.a}</p>
              </details>
            ))}
          </div>
        </Card>

        <Card>
          <div className="flex items-center gap-2"><LifeBuoy size={18} className="text-primary" /><CardTitle>Contact support</CardTitle></div>
          <form onSubmit={submit} className="mt-3 space-y-3">
            <Input placeholder="Subject" value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} required />
            <Textarea placeholder="Describe your issue…" value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} required />
            <Button type="submit" variant="gradient" loading={busy}><Send size={16} /> Submit ticket</Button>
          </form>
        </Card>
      </div>

      <Card>
        <CardTitle>Your tickets</CardTitle>
        {loading ? <Spinner /> : tickets.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">No tickets yet.</p>
        ) : (
          <div className="mt-3 space-y-2">
            {tickets.map((t) => (
              <div key={t.id} className="rounded-lg border border-border bg-background/40 p-3">
                <div className="flex items-center gap-2">
                  <Badge variant={t.status === "open" ? "warning" : t.status === "closed" ? "outline" : "default"}>{t.status}</Badge>
                  <p className="text-sm font-medium text-white">{t.subject}</p>
                  <span className="ml-auto text-xs text-muted-foreground">{formatDate(t.createdAt)}</span>
                </div>
                <p className="mt-1 text-sm text-muted-foreground">{t.message}</p>
                {t.adminReply && <p className="mt-2 rounded-md bg-primary/10 p-2 text-sm text-blue-200">Support: {t.adminReply}</p>}
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
