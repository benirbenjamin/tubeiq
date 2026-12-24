import { Link } from "react-router-dom";
import { ArrowRight, BarChart3, Image, Sparkles, Search, ShieldCheck, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";

const features = [
  { icon: BarChart3, title: "Channel health score", text: "A transparent 0–100 score across SEO, titles, thumbnails, retention and more." },
  { icon: Sparkles, title: "AI optimization center", text: "Prioritized recommendations with one-click, user-approved YouTube updates." },
  { icon: Search, title: "SEO generation", text: "Titles, descriptions, keywords and tags generated from your real performance data." },
  { icon: Image, title: "Thumbnail Studio", text: "Generate real thumbnails with OpenAI image models and apply them to YouTube." },
  { icon: Zap, title: "Content ideas & calendars", text: "30-day content plans built from your niche, gaps and top-performing videos." },
  { icon: ShieldCheck, title: "Secure by design", text: "Encrypted OAuth tokens, hashed sessions and strict per-user data isolation." },
];

export default function Landing() {
  return (
    <div className="min-h-screen">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-6">
        <div className="flex items-center gap-2">
          <img src="/logo.svg" className="h-9 w-9" alt="TubeIQ" />
          <span className="text-xl font-extrabold text-white">Tube<span className="text-primary">IQ</span></span>
        </div>
        <div className="flex items-center gap-3">
          <Link to="/login"><Button variant="ghost">Sign in</Button></Link>
          <Link to="/register"><Button variant="gradient">Get started</Button></Link>
        </div>
      </header>

      <section className="mx-auto max-w-4xl px-6 pb-16 pt-16 text-center">
        <span className="inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-4 py-1.5 text-xs font-medium text-blue-300">
          <Sparkles size={14} /> Powered by DeepSeek
        </span>
        <h1 className="mt-6 text-4xl font-extrabold leading-tight text-white sm:text-6xl">
          Grow your channel with{" "}
          <span className="bg-gradient-to-r from-primary to-accent bg-clip-text text-transparent">AI that knows YouTube</span>
        </h1>
        <p className="mx-auto mt-5 max-w-2xl text-lg text-muted-foreground">
          Connect your channel, get a complete analysis, and apply approved SEO, thumbnail and content improvements — all from one premium dashboard.
        </p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Link to="/register"><Button size="lg" variant="gradient">Start free <ArrowRight size={18} /></Button></Link>
          <Link to="/login"><Button size="lg" variant="outline">I have an account</Button></Link>
        </div>
      </section>

      <section className="mx-auto grid max-w-6xl gap-4 px-6 pb-20 sm:grid-cols-2 lg:grid-cols-3">
        {features.map(({ icon: Icon, title, text }) => (
          <div key={title} className="card-surface p-6">
            <div className="mb-4 inline-flex rounded-xl bg-primary/10 p-3 text-primary"><Icon size={22} /></div>
            <h3 className="text-base font-semibold text-white">{title}</h3>
            <p className="mt-2 text-sm text-muted-foreground">{text}</p>
          </div>
        ))}
      </section>

      <footer className="border-t border-border py-8 text-center text-sm text-muted-foreground">
        <div className="mb-3 flex flex-wrap justify-center gap-4">
          <Link to="/about" className="hover:text-white">About Us</Link>
          <Link to="/terms" className="hover:text-white">Terms</Link>
          <Link to="/disclaimer" className="hover:text-white">Disclaimer</Link>
        </div>
        © {new Date().getFullYear()} TubeIQ. All rights reserved.
      </footer>
    </div>
  );
}
