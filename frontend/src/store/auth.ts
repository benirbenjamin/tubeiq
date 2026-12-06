import { create } from "zustand";
import { api } from "@/lib/api";

export interface User {
  id: string;
  email: string;
  fullName: string;
  role: "USER" | "ADMIN";
  emailVerified: boolean;
  phone?: string | null;
  country?: string | null;
  onboardingDone: boolean;
}

interface AuthState {
  user: User | null;
  loading: boolean;
  loaded: boolean;
  fetchMe: () => Promise<void>;
  logout: () => Promise<void>;
  setUser: (u: User | null) => void;
}

export const useAuth = create<AuthState>((set) => ({
  user: null,
  loading: true,
  loaded: false,
  setUser: (user) => set({ user }),
  fetchMe: async () => {
    set({ loading: true });
    try {
      const { data } = await api.get<{ user: User | null }>("/auth/me");
      set({ user: data.user, loading: false, loaded: true });
    } catch {
      set({ user: null, loading: false, loaded: true });
    }
  },
  logout: async () => {
    try {
      await api.post("/auth/logout");
    } finally {
      set({ user: null });
    }
  },
}));
