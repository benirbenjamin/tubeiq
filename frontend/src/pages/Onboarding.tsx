import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Youtube, ArrowRight, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { startYouTubeOAuth } from "@/lib/api";
import { useAuth } from "@/store/auth";
import { Button } from "@/components/ui/button";
import { useSeo } from "@/lib/seo";

export default function Onboarding() {
  const navigate = useNavigate();
  const { user, fetchMe } = useAuth();
  const [loading, setLoading] = useState(false);

  useSeo({
    title: "Connect your YouTube channel — TubeIQ",
    description: "Connect your YouTube channel to start AI-powered SEO and growth analysis.",
    noindex: true,
  });

  async function connect() {
    setLoading(true);
    try {
      await startYouTubeOAuth();
    } catch {
      toast.error("Could not start Google sign-in. Check your backend Google OAuth config.");
      setLoading(false);
    }
  }

  async function skip() {
    await fetchMe();
    navigate("/dashboard", { replace: true });
  }

  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <div className="card-surface w-full max-w-lg p-8 text-center">
        <div className="mx-auto mb-5 inline-flex rounded-2xl bg-primary/10 p-4 text-primary">
          <Sparkles size={28} />
        </div>
        <h1 className="text-2xl font-bold text-white">Welcome, {user?.fullName?.split(" ")[0] ?? "there"}!</h1>
        <p className="mx-auto mt-2 max-w-sm text-sm text-muted-foreground">
          Connect your YouTube channel to run a full AI analysis and unlock recommendations.
        </p>

        <div className="mt-8 space-y-3">
          <Button className="w-full" size="lg" variant="gradient" loading={loading} onClick={connect}>
            <Youtube size={20} /> Connect YouTube channel
          </Button>
          <Button className="w-full" variant="ghost" onClick={skip}>
            Skip for now <ArrowRight size={16} />
          </Button>
        </div>
        <p className="mt-6 text-xs text-muted-foreground">
          You'll be redirected to Google to grant read and edit access. TubeIQ never sees your Google password.
        </p>
      </div>
    </div>
  );
}
