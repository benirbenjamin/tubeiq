import { useEffect } from "react";
import { Routes, Route, Navigate } from "react-router-dom";
import { useAuth } from "@/store/auth";
import { AppShell } from "@/components/layout/AppShell";
import { ProtectedRoute, AdminRoute } from "@/components/layout/ProtectedRoute";

import Landing from "@/pages/Landing";
import About from "@/pages/About";
import Terms from "@/pages/Terms";
import Disclaimer from "@/pages/Disclaimer";
import Login from "@/pages/Login";
import Register from "@/pages/Register";
import VerifyEmail from "@/pages/VerifyEmail";
import ForgotPassword from "@/pages/ForgotPassword";
import ResetPassword from "@/pages/ResetPassword";
import Onboarding from "@/pages/Onboarding";

import Dashboard from "@/pages/Dashboard";
import ChannelAnalyzer from "@/pages/ChannelAnalyzer";
import MyVideos from "@/pages/MyVideos";
import VideoDetail from "@/pages/VideoDetail";
import VideoSeo from "@/pages/VideoSeo";
import ThumbnailStudio from "@/pages/ThumbnailStudio";
import ContentIdeas from "@/pages/ContentIdeas";
import ContentCalendar from "@/pages/ContentCalendar";
import CompetitorAnalysis from "@/pages/CompetitorAnalysis";
import OptimizationCenter from "@/pages/OptimizationCenter";
import Analytics from "@/pages/Analytics";
import ConnectedChannels from "@/pages/ConnectedChannels";
import Subscription from "@/pages/Subscription";
import Settings from "@/pages/Settings";
import Help from "@/pages/Help";
import Notifications from "@/pages/Notifications";
import Admin from "@/pages/Admin";

export default function App() {
  const fetchMe = useAuth((s) => s.fetchMe);

  useEffect(() => {
    void fetchMe();
  }, [fetchMe]);

  return (
    <Routes>
      <Route path="/welcome" element={<Landing />} />
      <Route path="/about" element={<About />} />
      <Route path="/terms" element={<Terms />} />
      <Route path="/disclaimer" element={<Disclaimer />} />
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route path="/verify" element={<VerifyEmail />} />
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route path="/reset-password" element={<ResetPassword />} />
      <Route path="/onboarding" element={<Onboarding />} />

      <Route
        element={
          <ProtectedRoute>
            <AppShell />
          </ProtectedRoute>
        }
      >
        <Route index element={<Dashboard />} />
        <Route path="analyzer" element={<ChannelAnalyzer />} />
        <Route path="videos" element={<MyVideos />} />
        <Route path="videos/:id" element={<VideoDetail />} />
        <Route path="seo" element={<VideoSeo />} />
        <Route path="thumbnails" element={<ThumbnailStudio />} />
        <Route path="ideas" element={<ContentIdeas />} />
        <Route path="calendar" element={<ContentCalendar />} />
        <Route path="competitors" element={<CompetitorAnalysis />} />
        <Route path="optimization" element={<OptimizationCenter />} />
        <Route path="analytics" element={<Analytics />} />
        <Route path="channels" element={<ConnectedChannels />} />
        <Route path="subscription" element={<Subscription />} />
        <Route path="settings" element={<Settings />} />
        <Route path="notifications" element={<Notifications />} />
        <Route path="help" element={<Help />} />
        <Route
          path="admin"
          element={
            <AdminRoute>
              <Admin />
            </AdminRoute>
          }
        />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
