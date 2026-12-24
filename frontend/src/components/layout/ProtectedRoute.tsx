import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "@/store/auth";
import { Spinner } from "@/components/ui/misc";

export function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, loading, loaded } = useAuth();
  const location = useLocation();

  if (loading && !loaded) return <Spinner className="min-h-screen" />;
  if (!user) return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  return <>{children}</>;
}

export function AdminRoute({ children }: { children: React.ReactNode }) {
  const { user, loading, loaded } = useAuth();
  if (loading && !loaded) return <Spinner className="min-h-screen" />;
  if (!user) return <Navigate to="/login" replace />;
  if (user.role !== "ADMIN") return <Navigate to="/dashboard" replace />;
  return <>{children}</>;
}
