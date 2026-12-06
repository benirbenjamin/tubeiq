import axios from "axios";

// When VITE_API_URL is unset, requests go to the same origin (`/api`), which
// works both locally (Vite proxy) and on Vercel (serverless functions).
export const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? "";

export const api = axios.create({
  baseURL: `${API_BASE}/api`,
  withCredentials: true,
  headers: { "x-requested-with": "tubeiq" },
});

export function apiErrorMessage(err: unknown): string {
  if (axios.isAxiosError(err)) {
    const data = err.response?.data as { error?: string; details?: unknown } | undefined;
    if (data?.error) return data.error;
    if (err.response?.status === 401) return "Please sign in to continue.";
    return err.message;
  }
  return err instanceof Error ? err.message : "Something went wrong";
}

/** Starts the Google OAuth flow by fetching the consent URL and navigating. */
export async function startYouTubeOAuth() {
  const { data } = await api.get<{ url: string }>("/youtube/oauth/start");
  window.location.href = data.url;
}
