import { create } from "zustand";
import { apiRequest, getStoredToken, setStoredToken } from "@/lib/api";

export interface UserProfile {
  id: string;
  email: string;
  full_name: string | null;
  avatar_url: string | null;
  role: string;
  preferences?: { theme?: "dark" | "light"; default_aspect_ratio?: string };
}

export interface WorkspaceSummary {
  id: string;
  name: string;
  slug: string;
  type: string;
  owner_id: string;
}

export interface PlanState {
  plan: string;
  status: string;
  limits: Record<string, any>;
  usage: Record<string, number>;
}

interface AuthState {
  user: UserProfile | null;
  workspaces: WorkspaceSummary[];
  activeWorkspaceId: string | null;
  plan: PlanState | null;
  loading: boolean;
  initialized: boolean;
  fetchMe: () => Promise<void>;
  setSession: (token: string, user: UserProfile) => Promise<void>;
  logout: () => void;
  setActiveWorkspace: (id: string) => void;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  workspaces: [],
  activeWorkspaceId: null,
  plan: null,
  loading: false,
  initialized: false,

  fetchMe: async () => {
    const token = getStoredToken();
    if (!token) {
      set({ user: null, loading: false, initialized: true });
      return;
    }
    set({ loading: true });
    try {
      const data = await apiRequest<{ user: UserProfile; workspaces: WorkspaceSummary[]; plan: PlanState }>("/api/auth/me");
      const currentWs = get().activeWorkspaceId;
      set({
        user: data.user,
        workspaces: data.workspaces || [],
        activeWorkspaceId: currentWs || data.workspaces?.[0]?.id || null,
        plan: data.plan,
        loading: false,
        initialized: true,
      });
    } catch {
      setStoredToken(null);
      set({ user: null, workspaces: [], plan: null, loading: false, initialized: true });
    }
  },

  setSession: async (token, user) => {
    setStoredToken(token);
    set({ user });
    await get().fetchMe();
  },

  logout: () => {
    setStoredToken(null);
    set({ user: null, workspaces: [], activeWorkspaceId: null, plan: null, initialized: true });
  },

  setActiveWorkspace: (id) => set({ activeWorkspaceId: id }),
}));
