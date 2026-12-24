import { Link } from "react-router-dom";
import { BarChart3, Image, Sparkles, Search, ShieldCheck, LifeBuoy } from "lucide-react";
import { LegalShell } from "@/components/LegalShell";
import { SupportTicketForm } from "@/components/SupportTicketForm";
import { Card, CardTitle, CardDescription } from "@/components/ui/card";
import { useSeo } from "@/lib/seo";

const features = [
  { icon: BarChart3, title: "Channel health score", text: "A transparent 0–100 score across SEO, titles, thumbnails, retention and more." },
  { icon: Sparkles, title: "AI optimization center", text: "Prioritized recommendations with one-click, user-approved YouTube updates." },
  { icon: Search, title: "SEO generation", text: "Titles, descriptions, keywords and tags generated from your real performance data." },
  { icon: Image, title: "Thumbnail Studio", text: "Generate real thumbnails with OpenAI image models and apply them to YouTube." },
  { icon: ShieldCheck, title: "Secure by design", text: "Encrypted OAuth tokens, hashed sessions and strict per-user data isolation." },
];

export default function About() {
  useSeo({
    title: "About TubeIQ — AI YouTube SEO, Growth & Optimization Tool",
    description:
      "Learn how TubeIQ works: an AI-powered YouTube SEO and growth platform and a vidIQ and TubeBuddy alternative for channel analysis, keyword optimization, thumbnails, competitor research and content planning.",
    path: "/about",
  });

  return (
    <LegalShell
      title="About TubeIQ"
      subtitle="AI-powered YouTube growth, analysis and optimization in one workspace."
    >
      <p>
        TubeIQ helps creators understand how their channel is performing and what to do next. Connect
        your YouTube channel through official Google OAuth, let TubeIQ analyze your real videos and
        analytics, and receive concrete, prioritized recommendations you can approve and apply.
      </p>

      <p>
        If you are comparing YouTube growth tools such as vidIQ or TubeBuddy, TubeIQ combines AI channel
        analysis, YouTube SEO generation (titles, descriptions, keywords and tags), AI thumbnail creation,
        competitor analysis, analytics and content planning in one secure dashboard.
      </p>

      <div className="grid gap-4 sm:grid-cols-2">
        {features.map(({ icon: Icon, title, text }) => (
          <Card key={title}>
            <div className="mb-3 inline-flex rounded-xl bg-primary/10 p-2.5 text-primary">
              <Icon size={20} />
            </div>
            <CardTitle>{title}</CardTitle>
            <CardDescription className="mt-1">{text}</CardDescription>
          </Card>
        ))}
      </div>

      <h2 className="pt-4 text-xl font-bold text-white">How it works</h2>
      <ol className="list-decimal space-y-2 pl-5">
        <li>Create an account and connect your YouTube channel with Google OAuth.</li>
        <li>TubeIQ syncs your videos and available analytics into your private workspace.</li>
        <li>Run an AI channel or video analysis to get scores and recommendations.</li>
        <li>Review suggestions, edit them if needed, and apply changes only with your approval.</li>
        <li>Track performance over time and plan new content with AI-generated ideas and calendars.</li>
      </ol>

      <h2 className="pt-4 text-xl font-bold text-white" id="contact">
        Contact & support
      </h2>
      <p>
        Need help, found a bug, or have a feature request? Submit a ticket below. Our administrators
        see your request in the admin dashboard and can reply directly — replies appear here and in
        your dashboard.
      </p>
      <Card className="mt-4">
        <div className="flex items-center gap-2">
          <LifeBuoy size={18} className="text-primary" />
          <CardTitle>Support tickets</CardTitle>
        </div>
        <p className="mt-1 text-sm text-muted-foreground">
          Signed in? Submit a ticket below. Otherwise,{" "}
          <Link to="/login" className="text-primary hover:underline">sign in</Link>{" "}
          or <Link to="/register" className="text-primary hover:underline">create an account</Link>.
        </p>
        <div className="mt-4">
          <SupportTicketForm />
        </div>
      </Card>

      <p className="text-xs text-muted-foreground">
        See also our <Link to="/terms" className="text-primary hover:underline">Terms</Link>,{" "}
        <Link to="/privacy" className="text-primary hover:underline">Privacy Policy</Link> and{" "}
        <Link to="/disclaimer" className="text-primary hover:underline">Disclaimer</Link>.
      </p>
    </LegalShell>
  );
}
