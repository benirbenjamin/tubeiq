import { useState } from "react";
import { Link, Outlet } from "react-router-dom";
import { Sidebar } from "./Sidebar";
import { Topbar } from "./Topbar";
import { useSeo } from "@/lib/seo";

export function AppShell() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  useSeo({
    title: "Dashboard — TubeIQ | AI YouTube SEO & Growth",
    description: "Your private TubeIQ workspace for YouTube SEO, analytics and optimization.",
    noindex: true,
  });

  return (
    <div className="flex min-h-screen">
      <Sidebar open={mobileOpen} onClose={() => setMobileOpen(false)} collapsed={collapsed} />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar
          onMenu={() => setMobileOpen(true)}
          collapsed={collapsed}
          onToggleCollapse={() => setCollapsed((c) => !c)}
        />
        <main className="mx-auto w-full max-w-7xl flex-1 animate-fade-in px-4 py-6 lg:px-8">
          <Outlet />
        </main>
        <footer className="border-t border-border px-6 py-4 text-center text-xs text-muted-foreground">
          <div className="flex flex-wrap items-center justify-center gap-4">
            <Link to="/about" className="hover:text-white">About Us</Link>
            <Link to="/terms" className="hover:text-white">Terms</Link>
            <Link to="/privacy" className="hover:text-white">Privacy</Link>
            <Link to="/disclaimer" className="hover:text-white">Disclaimer</Link>
            <Link to="/help" className="hover:text-white">Support</Link>
          </div>
        </footer>
      </div>
    </div>
  );
}
