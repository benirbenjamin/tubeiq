import { useEffect } from "react";
import { Routes, Route, Navigate } from "react-router-dom";
import { useAuth } from "@/store/auth";
import { AppShell } from "@/components/layout/AppShell";
import { ProtectedRoute, AdminRoute } from "@/components/layout/ProtectedRoute";

import Home from "@/pages/Home";
import Landing from "@/pages/Landing";
import About from "@/pages/About";
import Terms from "@/pages/Terms";
import Disclaimer from "@/pages/Disclaimer";
import Privacy from "@/pages/Privacy";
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
import Comments from "@/pages/Comments";
import ContentAudit from "@/pages/ContentAudit";
import ChannelSettings from "@/pages/ChannelSettings";
import VideoSeo from "@/pages/VideoSeo";
import KeywordFeed from "@/pages/KeywordFeed";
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
      <Route path="/" element={<Home />} />
      <Route path="/welcome" element={<Landing />} />
      <Route path="/about" element={<About />} />
      <Route path="/terms" element={<Terms />} />
      <Route path="/disclaimer" element={<Disclaimer />} />
      <Route path="/privacy" element={<Privacy />} />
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
        <Route path="dashboard" element={<Dashboard />} />
        <Route path="analyzer" element={<ChannelAnalyzer />} />
        <Route path="videos" element={<MyVideos />} />
        <Route path="videos/:id" element={<VideoDetail />} />
        <Route path="audit" element={<ContentAudit />} />
        <Route path="monetization" element={<ContentAudit />} />
        <Route path="comments" element={<Comments />} />
        <Route path="seo" element={<VideoSeo />} />
        <Route path="feed" element={<KeywordFeed />} />
        <Route path="thumbnails" element={<ThumbnailStudio />} />
        <Route path="ideas" element={<ContentIdeas />} />
        <Route path="calendar" element={<ContentCalendar />} />
        <Route path="competitors" element={<CompetitorAnalysis />} />
        <Route path="optimization" element={<OptimizationCenter />} />
        <Route path="analytics" element={<Analytics />} />
        <Route path="upload-times" element={<Analytics focus="timing" />} />
        <Route path="channels" element={<ConnectedChannels />} />
        <Route path="channel-settings" element={<ChannelSettings />} />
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
