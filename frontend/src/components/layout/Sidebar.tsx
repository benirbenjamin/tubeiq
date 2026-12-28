import { useEffect, useState } from "react";
import { NavLink } from "react-router-dom";
import {
  LayoutDashboard,
  Activity,
  Video,
  Search,
  Image,
  Lightbulb,
  CalendarDays,
  Users,
  Sparkles,
  BarChart3,
  Youtube,
  CreditCard,
  Settings,
  HelpCircle,
  Shield,
  ShieldAlert,
  Bell,
  MessageSquare,
  SlidersHorizontal,
  TrendingUp,
  CalendarClock,
  X,
} from "lucide-react";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { useAuth } from "@/store/auth";

const items = [
  { to: "/dashboard", label: "Overview", icon: LayoutDashboard },
  { to: "/analyzer", label: "Channel Analyzer", icon: Activity },
  { to: "/videos", label: "My Videos", icon: Video },
  { to: "/audit", label: "Monetization Audit", icon: ShieldAlert },
  { to: "/comments", label: "Comments", icon: MessageSquare },
  { to: "/seo", label: "Video SEO", icon: Search },
  { to: "/feed", label: "Keyword Feed", icon: TrendingUp },
  { to: "/upload-times", label: "Upload Timing", icon: CalendarClock },
  { to: "/thumbnails", label: "Thumbnail Studio", icon: Image },
  { to: "/ideas", label: "Content Ideas", icon: Lightbulb },
  { to: "/calendar", label: "Content Calendar", icon: CalendarDays },
  { to: "/competitors", label: "Competitor Analysis", icon: Users },
  { to: "/optimization", label: "Optimization Center", icon: Sparkles },
  { to: "/analytics", label: "Analytics", icon: BarChart3 },
  { to: "/channels", label: "Connected Channels", icon: Youtube },
  { to: "/channel-settings", label: "Channel Settings", icon: SlidersHorizontal },
  { to: "/subscription", label: "Subscription", icon: CreditCard },
  { to: "/notifications", label: "Notifications", icon: Bell },
  { to: "/settings", label: "Settings", icon: Settings },
  { to: "/help", label: "Help", icon: HelpCircle },
];

export function Sidebar({
  open,
  onClose,
  collapsed,
}: {
  open: boolean;
  onClose: () => void;
  collapsed: boolean;
}) {
  const { user } = useAuth();
  const [pending, setPending] = useState(0);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const { data } = await api.get<{ pendingOptimizations?: number }>("/channels/summary");
        if (active) setPending(Number(data.pendingOptimizations ?? 0));
      } catch {
        /* ignore */
      }
    };
    void load();
    const t = setInterval(load, 30_000);
    return () => {
      active = false;
      clearInterval(t);
    };
  }, []);

  return (
    <>
      {open && (
        <div className="fixed inset-0 z-40 bg-black/60 lg:hidden" onClick={onClose} aria-hidden />
      )}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r border-border bg-[#0a1120]/95 backdrop-blur-xl transition-transform lg:static lg:z-auto lg:translate-x-0",
          open ? "translate-x-0" : "-translate-x-full",
          collapsed ? "lg:w-[76px]" : "lg:w-64",
        )}
      >
        <div className="flex h-16 items-center gap-2 border-b border-border px-5">
          <img src="/logo.svg" alt="TubeIQ" className="h-8 w-8 shrink-0" />
          {!collapsed && (
            <span className="text-lg font-extrabold tracking-tight text-white">
              Tube<span className="text-primary">IQ</span>
            </span>
          )}
          <button onClick={onClose} className="ml-auto text-muted-foreground lg:hidden">
            <X size={18} />
          </button>
        </div>

        <nav className="scrollbar-thin flex-1 space-y-1 overflow-y-auto px-3 py-4">
          {items.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === "/dashboard"}
              onClick={onClose}
              title={label}
              className={({ isActive }) =>
                cn(
                  "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                  isActive
                    ? "bg-primary/15 text-white shadow-inner ring-1 ring-primary/30"
                    : "text-muted-foreground hover:bg-white/5 hover:text-white",
                )
              }
            >
              <Icon size={18} className="shrink-0" />
              {!collapsed && <span className="truncate">{label}</span>}
              {to === "/optimization" && pending > 0 && (
                <span className="ml-auto rounded-full bg-red-500 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">
                  {pending > 99 ? "99+" : pending}
                </span>
              )}
            </NavLink>
          ))}

          {user?.role === "ADMIN" && (
            <NavLink
              to="/admin"
              onClick={onClose}
              title="Admin"
              className={({ isActive }) =>
                cn(
                  "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                  isActive
                    ? "bg-accent/15 text-white ring-1 ring-accent/30"
                    : "text-muted-foreground hover:bg-white/5 hover:text-white",
                )
              }
            >
              <Shield size={18} className="shrink-0" />
              {!collapsed && <span>Admin</span>}
            </NavLink>
          )}
        </nav>

        {!collapsed && (
          <div className="m-3 rounded-xl border border-border bg-gradient-to-br from-primary/10 to-accent/10 p-3 text-xs text-muted-foreground">
            <p className="font-semibold text-white">AI-powered growth</p>
            <p className="mt-1">Connect a channel to unlock analysis.</p>
          </div>
        )}
      </aside>
    </>
  );
}
