import { useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { api, apiErrorMessage } from "@/lib/api";
import { useAuth, type User } from "@/store/auth";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { AuthLayout } from "./Login";

export default function VerifyEmail() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const email = params.get("email") ?? "";
  const devCode = (location.state as { devCode?: string } | null)?.devCode;
  const setUser = useAuth((s) => s.setUser);

  const [code, setCode] = useState(devCode ?? "");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const { data } = await api.post<{ user: User }>("/auth/verify-email", { email, code });
      setUser(data.user);
      toast.success("Email verified! Let's connect your channel.");
      navigate("/onboarding", { replace: true });
    } catch (err) {
      setError(apiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  async function resend() {
    try {
      const { data } = await api.post("/auth/resend-code", { email });
      toast.success("A new code has been sent");
      if (data.devCode) setCode(data.devCode);
    } catch (err) {
      toast.error(apiErrorMessage(err));
    }
  }

  return (
    <AuthLayout title="Verify your email" subtitle={`Enter the 6-digit code sent to ${email || "your email"}`}>
      <form onSubmit={onSubmit} className="space-y-4">
        {error && <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">{error}</div>}
        {devCode && (
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-200">
            Dev mode code: <span className="font-mono font-bold">{devCode}</span>
          </div>
        )}
        <div className="space-y-1.5">
          <Label htmlFor="code">Verification code</Label>
          <Input
            id="code"
            inputMode="numeric"
            maxLength={6}
            required
            className="text-center text-2xl tracking-[0.5em]"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
          />
        </div>
        <Button type="submit" className="w-full" variant="gradient" loading={loading}>Verify email</Button>
      </form>
      <button onClick={resend} className="mt-4 w-full text-center text-sm text-primary hover:underline">
        Resend code
      </button>
    </AuthLayout>
  );
}
