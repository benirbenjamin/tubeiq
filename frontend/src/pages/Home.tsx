import { Navigate } from "react-router-dom";
import { useAuth } from "@/store/auth";
import { Spinner } from "@/components/ui/misc";
import Landing from "@/pages/Landing";

/**
 * Public root route: shows the marketing/SEO landing page to visitors and
 * sends signed-in users straight to their dashboard.
 */
export default function Home() {
  const { user, loading, loaded } = useAuth();

  if (loading && !loaded) return <Spinner className="min-h-screen" />;
  if (user) return <Navigate to="/dashboard" replace />;
  return <Landing />;
}
