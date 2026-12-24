import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { Menu, PanelLeftClose, PanelLeftOpen, Bell, LogOut, User as UserIcon } from "lucide-react";
import { api } from "@/lib/api";
import { useAuth } from "@/store/auth";
import { Button } from "@/components/ui/button";

export function Topbar({
  onMenu,
  collapsed,
  onToggleCollapse,
}: {
  onMenu: () => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
}) {
  const { user, logout } = useAuth();
  const location = useLocation();
  const [unread, setUnread] = useState(0);

  async function loadUnread() {
    try {
      const { data } = await api.get<{ unread: number }>("/account/notifications");
      setUnread(data.unread ?? 0);
    } catch {
      /* ignore */
    }
  }

  useEffect(() => {
    void loadUnread();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname]);

  useEffect(() => {
    const t = setInterval(() => void loadUnread(), 30_000);
    return () => clearInterval(t);
  }, []);

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-border bg-background/80 px-4 backdrop-blur-xl lg:px-6">
      <button onClick={onMenu} className="text-muted-foreground lg:hidden">
        <Menu size={20} />
      </button>
      <button
        onClick={onToggleCollapse}
        className="hidden text-muted-foreground hover:text-white lg:block"
        title="Toggle sidebar"
      >
        {collapsed ? <PanelLeftOpen size={20} /> : <PanelLeftClose size={20} />}
      </button>

      <div className="ml-auto flex items-center gap-3">
        <Link
          to="/notifications"
          className="relative text-muted-foreground hover:text-white"
          title="Notifications"
        >
          <Bell size={18} />
          {unread > 0 && (
            <span className="absolute -right-2 -top-2 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold leading-none text-white">
              {unread > 99 ? "99+" : unread}
            </span>
          )}
        </Link>
        <div className="hidden items-center gap-2 rounded-full border border-border px-3 py-1.5 text-sm sm:flex">
          <UserIcon size={14} className="text-primary" />
          <span className="max-w-[160px] truncate text-white">{user?.fullName}</span>
        </div>
        <Button variant="ghost" size="icon" title="Sign out" onClick={() => logout()}>
          <LogOut size={18} />
        </Button>
      </div>
    </header>
  );
}
