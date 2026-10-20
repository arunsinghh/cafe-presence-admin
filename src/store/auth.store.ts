import { create } from "zustand";
import type { Employee } from "../types";
import { TOKEN_KEY, LEGACY_TOKEN_KEY } from "../services/api";

interface AuthState {
  token: string | null;
  employee: Employee | null;
  setAuth: (token: string, employee: Employee) => void;
  logout: () => void;
}

// Safely deprecate obsolete global shared localStorage authentication records
try {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(LEGACY_TOKEN_KEY);
  localStorage.removeItem("cafe_admin_user");
} catch {
  // ignore storage errors
}

// Per-tab sessionStorage is the single source of truth for the active employee session
const storedToken = sessionStorage.getItem(TOKEN_KEY) || sessionStorage.getItem(LEGACY_TOKEN_KEY);
const storedUser = sessionStorage.getItem("cafe_admin_user");

let parsedUser: Employee | null = null;
try {
  parsedUser = storedUser ? (JSON.parse(storedUser) as Employee) : null;
} catch {
  parsedUser = null;
}

export const useAuthStore = create<AuthState>((set) => ({
  token: storedToken,
  employee: parsedUser,

  setAuth: (token, employee) => {
    sessionStorage.setItem(TOKEN_KEY, token);
    sessionStorage.setItem("cafe_admin_user", JSON.stringify(employee));
    set({ token, employee });
  },

  logout: () => {
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(LEGACY_TOKEN_KEY);
    sessionStorage.removeItem("cafe_admin_user");
    set({ token: null, employee: null });
    window.location.href = "/login";
  }
}));
