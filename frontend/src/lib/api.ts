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
    const data = err.response?.data as
      | { error?: unknown; message?: unknown; details?: Record<string, string[] | string> }
      | string
      | undefined;

    if (data && typeof data === "object") {
      const candidate = data.error ?? data.message;

      if (typeof candidate === "string" && candidate.trim()) {
        const details = data.details;
        if (details && typeof details === "object") {
          const firstDetail = Object.values(details)
            .flat()
            .find((v) => typeof v === "string" && v.length > 0);
          if (firstDetail && !candidate.includes(firstDetail)) {
            return `${candidate} — ${firstDetail}`;
          }
        }
        return candidate;
      }

      if (candidate && typeof candidate === "object") {
        const inner = (candidate as { message?: unknown; error?: unknown });
        if (typeof inner.message === "string") return inner.message;
        if (typeof inner.error === "string") return inner.error;
      }
    }

    if (typeof data === "string" && data.trim() && !data.trim().startsWith("<")) {
      return data.slice(0, 300);
    }
    if (err.response?.status === 404) {
      return "API endpoint not found. The backend function may not be deployed correctly.";
    }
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
