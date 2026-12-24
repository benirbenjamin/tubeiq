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

    const status = err.response?.status;
    if (
      typeof data === "string" &&
      data.trim() &&
      !data.trim().startsWith("<") &&
      !/^(service unavailable|bad gateway|gateway timeout|internal server error|an error occurred)/i.test(data.trim())
    ) {
      return data.slice(0, 300);
    }
    if (status === 404) {
      return "API endpoint not found. The backend function may not be deployed correctly.";
    }
    if (status === 401) return "Please sign in to continue.";
    if (status === 403) return "You do not have permission to do that, or your YouTube connection needs to be reconnected.";
    if (status === 429) return "Too many requests right now. Please wait a moment and try again.";
    if (status === 503) return "The service is temporarily unavailable. Please try again in a moment.";
    if (status === 502 || status === 504) {
      return "The server took too long to respond. Please try again in a moment.";
    }
    if (status && status >= 500) return "Something went wrong on our side. Please try again in a moment.";
    if (err.code === "ECONNABORTED") return "The request timed out. Please try again.";
    if (err.code === "ERR_NETWORK" || !err.response) {
      return "Network error. Check your internet connection and try again.";
    }
    return "Something went wrong. Please try again.";
  }
  return err instanceof Error ? err.message : "Something went wrong";
}

/** Starts the Google OAuth flow by fetching the consent URL and navigating. */
export async function startYouTubeOAuth(options: { reconnect?: boolean } = {}) {
  const { data } = await api.get<{ url: string }>("/youtube/oauth/start", {
    params: options.reconnect ? { reconnect: 1 } : undefined,
  });
  window.location.href = data.url;
}
