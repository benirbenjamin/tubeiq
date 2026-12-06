import { useEffect, useState } from "react";
import { toast } from "sonner";
import { LogOut, Shield, Trash2 } from "lucide-react";
import { api, apiErrorMessage } from "@/lib/api";
import { useAuth } from "@/store/auth";
import { Button } from "@/components/ui/button";
import { Card, CardTitle, CardDescription } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { Badge, Spinner } from "@/components/ui/misc";
import { formatDate } from "@/lib/utils";

interface SessionRow {
  id: string;
  ipAddress?: string | null;
  userAgent?: string | null;
  current: boolean;
  remembered: boolean;
  lastSeenAt: string;
}

export default function Settings() {
  const { user, fetchMe } = useAuth();
  const [profile, setProfile] = useState({ fullName: "", phone: "", country: "" });
  const [pwd, setPwd] = useState({ currentPassword: "", newPassword: "" });
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [loadSessions, setLoadSessions] = useState(true);

  useEffect(() => {
    if (user) setProfile({ fullName: user.fullName, phone: user.phone ?? "", country: user.country ?? "" });
  }, [user]);

  useEffect(() => {
    (async () => {
      try {
        const { data } = await api.get("/auth/sessions");
        setSessions(data.sessions);
      } finally {
        setLoadSessions(false);
      }
    })();
  }, []);

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api.patch("/account/profile", {
        fullName: profile.fullName,
        phone: profile.phone || "",
        country: profile.country || undefined,
      });
      await fetchMe();
      toast.success("Profile updated");
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function changePassword(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api.post("/auth/change-password", pwd);
      setPwd({ currentPassword: "", newPassword: "" });
      toast.success("Password changed");
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function revoke(id: string) {
    try {
      await api.delete(`/auth/sessions/${id}`);
      setSessions((prev) => prev.filter((s) => s.id !== id));
      toast.success("Session revoked");
    } catch (err) {
      toast.error(apiErrorMessage(err));
    }
  }

  async function deleteAccount() {
    const password = prompt("Enter your password to permanently delete your account:");
    if (!password) return;
    if (!confirm("This deletes your account and all data. This cannot be undone. Continue?")) return;
    try {
      await api.delete("/auth/account", { data: { password } });
      toast.success("Account deleted");
      window.location.href = "/welcome";
    } catch (err) {
      toast.error(apiErrorMessage(err));
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-white">Settings</h1>
        <p className="mt-1 text-sm text-muted-foreground">Manage your profile, security and sessions.</p>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardTitle>Profile</CardTitle>
          <form onSubmit={saveProfile} className="mt-4 space-y-3">
            <div className="space-y-1"><Label>Full name</Label><Input value={profile.fullName} onChange={(e) => setProfile({ ...profile, fullName: e.target.value })} /></div>
            <div className="space-y-1"><Label>Email</Label><Input value={user?.email ?? ""} disabled /></div>
            <div className="space-y-1"><Label>Phone</Label><Input placeholder="+14155550123" value={profile.phone} onChange={(e) => setProfile({ ...profile, phone: e.target.value })} /></div>
            <div className="space-y-1"><Label>Country</Label><Input value={profile.country} onChange={(e) => setProfile({ ...profile, country: e.target.value })} /></div>
            <Button type="submit" variant="gradient" loading={busy}>Save profile</Button>
          </form>
        </Card>

        <Card>
          <CardTitle>Change password</CardTitle>
          <form onSubmit={changePassword} className="mt-4 space-y-3">
            <div className="space-y-1"><Label>Current password</Label><Input type="password" value={pwd.currentPassword} onChange={(e) => setPwd({ ...pwd, currentPassword: e.target.value })} /></div>
            <div className="space-y-1"><Label>New password</Label><Input type="password" value={pwd.newPassword} onChange={(e) => setPwd({ ...pwd, newPassword: e.target.value })} /></div>
            <Button type="submit" variant="gradient" loading={busy}>Update password</Button>
          </form>
        </Card>
      </div>

      <Card>
        <div className="flex items-center gap-2"><Shield size={18} className="text-primary" /><CardTitle>Active sessions</CardTitle></div>
        <CardDescription className="mt-1">Revoke devices you don't recognize.</CardDescription>
        {loadSessions ? (
          <Spinner />
        ) : (
          <div className="mt-3 space-y-2">
            {sessions.map((s) => (
              <div key={s.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-background/40 p-3 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-foreground/90">{s.userAgent ?? "Unknown device"}</p>
                  <p className="text-xs text-muted-foreground">{s.ipAddress ?? "—"} · last seen {formatDate(s.lastSeenAt)}</p>
                </div>
                {s.current && <Badge variant="success">This device</Badge>}
                {s.remembered && <Badge variant="outline">remembered</Badge>}
                {!s.current && <Button size="sm" variant="ghost" className="text-red-300" onClick={() => revoke(s.id)}><LogOut size={14} /></Button>}
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card className="border-red-500/30">
        <CardTitle className="text-red-300">Danger zone</CardTitle>
        <CardDescription className="mt-1">Deleting your account removes all data and disconnects channels permanently.</CardDescription>
        <Button className="mt-3" variant="destructive" onClick={deleteAccount}><Trash2 size={16} /> Delete account</Button>
      </Card>
    </div>
  );
}
