import { Link } from "react-router-dom";
import {
  ArrowRight,
  BarChart3,
  CalendarClock,
  HelpCircle,
  Image,
  MessageSquare,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Youtube,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { DEFAULT_KEYWORDS, useSeo } from "@/lib/seo";

const features = [
  {
    icon: BarChart3,
    title: "Channel health score",
    text: "A transparent 0–100 YouTube SEO score across titles, keywords, thumbnails, retention and more, so you always know what to fix first.",
  },
  {
    icon: Sparkles,
    title: "AI optimization center",
    text: "Prioritized, data-driven YouTube optimization recommendations with one-click, user-approved updates to your real channel.",
  },
  {
    icon: Search,
    title: "YouTube SEO generator",
    text: "AI-generated titles, descriptions, keywords and tags built from your real performance data and YouTube keyword research.",
  },
  {
    icon: Image,
    title: "Thumbnail Studio",
    text: "Create high-CTR YouTube thumbnails with OpenAI image models, analyze existing thumbnails and apply approved changes to YouTube.",
  },
  {
    icon: Zap,
    title: "Content ideas & calendars",
    text: "30-day YouTube content plans and video ideas generated from your niche, search gaps and top-performing videos.",
  },
  {
    icon: Youtube,
    title: "Competitor analysis",
    text: "Track competitor channels, compare video performance and uncover keyword and content opportunities in your niche.",
  },
  {
    icon: CalendarClock,
    title: "Video manager & scheduling",
    text: "See every video's status, schedule uploads, set videos public or private, delete videos and update channel settings from one dashboard.",
  },
  {
    icon: MessageSquare,
    title: "AI comment replies",
    text: "Read YouTube comments, get AI reply suggestions matched to your tone and post approved replies to build audience engagement.",
  },
  {
    icon: ShieldAlert,
    title: "Monetization & content audit",
    text: "Find unusual text, thin or duplicated descriptions, reused-content signals, monetization risks and a strategy to boost views.",
  },
];

const comparison = [
  {
    capability: "AI channel health score",
    tubeiq: "Transparent 0–100 score across SEO, titles, thumbnails and retention",
    why: "Know exactly which YouTube SEO fixes will move the needle first",
  },
  {
    capability: "One-click approved optimization",
    tubeiq: "Review AI recommendations, edit them and apply to YouTube only with approval",
    why: "Improve videos faster without giving up control of your channel",
  },
  {
    capability: "Titles, descriptions, tags & keywords",
    tubeiq: "Generated from your real analytics and niche data",
    why: "Rank for the searches your audience actually makes on YouTube",
  },
  {
    capability: "AI thumbnail generation",
    tubeiq: "Built-in Thumbnail Studio with generation, analysis and upload",
    why: "Higher click-through rate without switching between tools",
  },
  {
    capability: "Competitor & content planning",
    tubeiq: "Competitor analysis, content ideas and 30-day calendars in one workspace",
    why: "Plan your next uploads with data instead of guesswork",
  },
];

const faqs = [
  {
    q: "Is TubeIQ a vidIQ alternative?",
    a: "Yes. TubeIQ is an AI-powered YouTube SEO and growth platform that gives creators a modern alternative to vidIQ. It combines channel health scoring, keyword and tag generation, thumbnail generation, competitor analysis, analytics and one-click approved optimization in a single dashboard.",
  },
  {
    q: "Is TubeIQ a TubeBuddy alternative?",
    a: "Yes. TubeIQ is designed as a TubeBuddy alternative for creators who want AI-driven YouTube optimization. Connect your channel with Google OAuth, run an AI analysis, and apply approved SEO, metadata and thumbnail improvements from one place.",
  },
  {
    q: "What YouTube SEO features does TubeIQ include?",
    a: "TubeIQ includes AI title, description, keyword and tag generation, a channel health score, video SEO recommendations, thumbnail generation and analysis, competitor analysis, YouTube analytics, content ideas, a 30-day content calendar and an optimization center with one-click approved updates.",
  },
  {
    q: "Can TubeIQ generate YouTube thumbnails?",
    a: "Yes. Thumbnail Studio uses OpenAI image models to generate YouTube thumbnails, analyzes existing thumbnails for click-through potential, and lets you apply a new thumbnail to your video only after you approve it.",
  },
  {
    q: "Will TubeIQ change my YouTube channel without permission?",
    a: "No. Every change to your YouTube channel requires your explicit approval. TubeIQ records each applied change and supports rollback, and you can disconnect your channel or revoke Google access at any time.",
  },
  {
    q: "How much does TubeIQ cost?",
    a: "TubeIQ has a free plan to get started, a Pro plan at $5 per month and a Business plan at $14 per month, plus optional AI credit packs. You can compare plans inside the app after creating a free account.",
  },
];

const keywords = `${DEFAULT_KEYWORDS}, YouTube SEO alternative, YouTube growth software, rank videos on YouTube, YouTube search optimization, AI video optimization, YouTube channel growth tool`;

export default function Landing() {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const url = `${origin}/`;

  useSeo({
    title: "TubeIQ — AI YouTube SEO & Growth Tool | vidIQ & TubeBuddy Alternative",
    description:
      "TubeIQ is an AI-powered YouTube SEO and growth tool — a smarter vidIQ and TubeBuddy alternative. Optimize YouTube titles, descriptions, keywords, tags and thumbnails, analyze competitors and grow your channel.",
    path: "/",
    keywords,
    jsonLd: {
      "@context": "https://schema.org",
      "@graph": [
        {
          "@type": "WebSite",
          "@id": `${url}#website`,
          name: "TubeIQ",
          alternateName: ["TubeIQ YouTube SEO", "TubeIQ YouTube growth tool"],
          url,
          description:
            "AI-powered YouTube SEO and growth tool and a vidIQ and TubeBuddy alternative for creators.",
          inLanguage: "en",
        },
        {
          "@type": "Organization",
          "@id": `${url}#organization`,
          name: "TubeIQ",
          url,
          logo: `${origin}/logo.svg`,
          sameAs: [],
        },
        {
          "@type": "SoftwareApplication",
          "@id": `${url}#software`,
          name: "TubeIQ",
          applicationCategory: "BusinessApplication",
          operatingSystem: "Web",
          url,
          description:
            "AI-powered YouTube growth and optimization SaaS. Analyze your channel, generate YouTube SEO titles, descriptions, keywords and thumbnails, research competitors and apply approved optimizations.",
          keywords:
            "TubeIQ, vidIQ alternative, TubeBuddy alternative, YouTube SEO tool, YouTube growth tool, AI YouTube optimization, YouTube keyword research, YouTube tags generator, YouTube thumbnail generator, YouTube analytics",
          offers: {
            "@type": "Offer",
            price: "0",
            priceCurrency: "USD",
            description: "Free plan with AI credits; Pro from $5/month and Business from $14/month.",
          },
          featureList: [
            "YouTube channel health score",
            "AI YouTube SEO title, description, keyword and tag generation",
            "AI thumbnail generation and thumbnail analysis",
            "YouTube competitor analysis",
            "YouTube analytics dashboard",
            "Content ideas and 30-day content calendar",
            "One-click approved YouTube optimization with rollback",
          ],
        },
        {
          "@type": "FAQPage",
          "@id": `${url}#faq`,
          mainEntity: faqs.map(({ q, a }) => ({
            "@type": "Question",
            name: q,
            acceptedAnswer: { "@type": "Answer", text: a },
          })),
        },
      ],
    },
  });

  return (
    <div className="min-h-screen">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-6">
        <Link to="/" className="flex items-center gap-2" aria-label="TubeIQ home">
          <img src="/logo.svg" className="h-9 w-9" alt="TubeIQ logo" />
          <span className="text-xl font-extrabold text-white">Tube<span className="text-primary">IQ</span></span>
        </Link>
        <nav aria-label="Main navigation" className="hidden items-center gap-6 text-sm text-muted-foreground md:flex">
          <a href="#features" className="hover:text-white">Features</a>
          <a href="#compare" className="hover:text-white">Why TubeIQ</a>
          <a href="#faq" className="hover:text-white">FAQ</a>
          <Link to="/about" className="hover:text-white">About</Link>
        </nav>
        <div className="flex items-center gap-3">
          <Link to="/login"><Button variant="ghost">Sign in</Button></Link>
          <Link to="/register"><Button variant="gradient">Get started</Button></Link>
        </div>
      </header>

      <main>
        <section className="mx-auto max-w-4xl px-6 pb-16 pt-16 text-center">
          <span className="inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-4 py-1.5 text-xs font-medium text-blue-300">
            <Sparkles size={14} /> AI-powered vidIQ and TubeBuddy alternative
          </span>
          <h1 className="mt-6 text-4xl font-extrabold leading-tight text-white sm:text-6xl">
            Grow your channel with{" "}
            <span className="bg-gradient-to-r from-primary to-accent bg-clip-text text-transparent">
              AI that knows YouTube SEO
            </span>
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-lg text-muted-foreground">
            TubeIQ is an AI-powered YouTube SEO and growth tool that helps creators rank videos, optimize titles,
            descriptions, keywords and thumbnails, analyze competitors and apply approved improvements — all from
            one premium dashboard.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Link to="/register"><Button size="lg" variant="gradient">Start free <ArrowRight size={18} /></Button></Link>
            <Link to="/login"><Button size="lg" variant="outline">I have an account</Button></Link>
          </div>
          <p className="mt-4 text-xs text-muted-foreground">
            Free plan available · No credit card required · Official Google OAuth
          </p>
        </section>

        <section id="features" className="mx-auto max-w-6xl scroll-mt-20 px-6 pb-20">
          <div className="mb-10 text-center">
            <h2 className="text-2xl font-bold text-white sm:text-3xl">
              YouTube SEO and growth features in one workspace
            </h2>
            <p className="mx-auto mt-3 max-w-2xl text-sm text-muted-foreground">
              Everything you need to research keywords, optimize videos, design thumbnails, analyze competitors and
              plan content that ranks on YouTube.
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {features.map(({ icon: Icon, title, text }) => (
              <article key={title} className="card-surface p-6">
                <div className="mb-4 inline-flex rounded-xl bg-primary/10 p-3 text-primary"><Icon size={22} /></div>
                <h3 className="text-base font-semibold text-white">{title}</h3>
                <p className="mt-2 text-sm text-muted-foreground">{text}</p>
              </article>
            ))}
          </div>
        </section>

        <section id="compare" className="mx-auto max-w-5xl scroll-mt-20 px-6 pb-20">
          <div className="mb-8 text-center">
            <h2 className="text-2xl font-bold text-white sm:text-3xl">
              A smarter vidIQ and TubeBuddy alternative
            </h2>
            <p className="mx-auto mt-3 max-w-3xl text-sm text-muted-foreground">
              vidIQ and TubeBuddy are popular YouTube growth tools. TubeIQ brings AI channel analysis, SEO
              generation, thumbnail creation, competitor research and content planning together in one modern
              dashboard so you can stop switching tabs and start growing.
            </p>
          </div>
          <div className="card-surface overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm">
                <caption className="sr-only">
                  Capabilities to look for when choosing a vidIQ or TubeBuddy alternative
                </caption>
                <thead className="bg-white/5 text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th scope="col" className="px-5 py-3 font-semibold">Capability</th>
                    <th scope="col" className="px-5 py-3 font-semibold">What TubeIQ includes</th>
                    <th scope="col" className="px-5 py-3 font-semibold">Why it matters</th>
                  </tr>
                </thead>
                <tbody>
                  {comparison.map((row) => (
                    <tr key={row.capability} className="border-t border-border align-top">
                      <th scope="row" className="px-5 py-4 font-medium text-white">{row.capability}</th>
                      <td className="px-5 py-4 text-muted-foreground">{row.tubeiq}</td>
                      <td className="px-5 py-4 text-muted-foreground">{row.why}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <p className="mt-3 text-xs text-muted-foreground">
            TubeIQ is an independent product and is not affiliated with, endorsed by or sponsored by vidIQ,
            TubeBuddy, YouTube or Google.
          </p>
        </section>

        <section id="faq" className="mx-auto max-w-4xl scroll-mt-20 px-6 pb-20">
          <div className="mb-8 text-center">
            <h2 className="inline-flex items-center gap-2 text-2xl font-bold text-white sm:text-3xl">
              <HelpCircle size={24} className="text-primary" /> TubeIQ FAQ
            </h2>
            <p className="mt-3 text-sm text-muted-foreground">
              Common questions about TubeIQ, YouTube SEO and switching from vidIQ or TubeBuddy.
            </p>
          </div>
          <div className="space-y-3">
            {faqs.map(({ q, a }) => (
              <details key={q} className="card-surface group p-5">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-left font-semibold text-white">
                  {q}
                  <span className="text-primary transition-transform group-open:rotate-45" aria-hidden>+</span>
                </summary>
                <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{a}</p>
              </details>
            ))}
          </div>
        </section>

        <section className="mx-auto max-w-4xl px-6 pb-20 text-center">
          <div className="card-surface px-6 py-10">
            <h2 className="text-2xl font-bold text-white sm:text-3xl">
              Start growing your YouTube channel today
            </h2>
            <p className="mx-auto mt-3 max-w-xl text-sm text-muted-foreground">
              Connect your channel, get your health score and apply AI-powered YouTube SEO improvements you approve.
              Secure, transparent and built for creators.
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <Link to="/register"><Button size="lg" variant="gradient">Create free account <ArrowRight size={18} /></Button></Link>
              <Link to="/about"><Button size="lg" variant="outline">Learn more</Button></Link>
            </div>
            <p className="mt-5 inline-flex items-center gap-2 text-xs text-muted-foreground">
              <ShieldCheck size={14} className="text-primary" /> Encrypted OAuth tokens, hashed sessions and user-approved changes
            </p>
          </div>
        </section>
      </main>

      <footer className="border-t border-border py-8 text-center text-sm text-muted-foreground">
        <div className="mb-3 flex flex-wrap justify-center gap-4">
          <Link to="/about" className="hover:text-white">About Us</Link>
          <Link to="/terms" className="hover:text-white">Terms</Link>
          <Link to="/privacy" className="hover:text-white">Privacy Policy</Link>
          <Link to="/disclaimer" className="hover:text-white">Disclaimer</Link>
        </div>
        <p className="mx-auto mb-2 max-w-2xl px-6 text-xs text-muted-foreground">
          TubeIQ is an independent YouTube SEO and growth tool. Not affiliated with, endorsed by or sponsored by
          YouTube, Google, vidIQ or TubeBuddy. YouTube is a trademark of Google LLC.
        </p>
        © {new Date().getFullYear()} TubeIQ. All rights reserved.
      </footer>
    </div>
  );
}
