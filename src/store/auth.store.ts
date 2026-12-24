import { create } from "zustand";
import type { Employee } from "../types";
import {
  TOKEN_KEY,
  LEGACY_TOKEN_KEY,
  authAPI,
  clearStoredSession,
  getStoredToken,
  registerSessionInvalidatedHandler
} from "../services/api";
import { getTokenRemainingMs, isTokenValid } from "../lib/jwt";

const IDLE_TIMEOUT_MS = 30 * 60 * 1000;

interface AuthState {
  token: string | null;
  employee: Employee | null;
  isRevalidating: boolean;
  isVerified: boolean;
  setAuth: (token: string, employee: Employee) => void;
  revalidateSession: () => Promise<void>;
  logout: () => void;
}

// Safely remove obsolete localStorage records and any editable role snapshot
try {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(LEGACY_TOKEN_KEY);
  localStorage.removeItem("cafe_admin_user");
  sessionStorage.removeItem("cafe_admin_user");
} catch {
  // ignore storage errors
}

const rawInitialToken = getStoredToken();
const validInitialToken = isTokenValid(rawInitialToken) ? rawInitialToken : null;
if (rawInitialToken && !validInitialToken) {
  clearStoredSession();
}

let expiryTimerId: number | null = null;
let idleIntervalId: number | null = null;
let lastActivityAt = Date.now();
let revalidationPromise: Promise<void> | null = null;
let activityListenersAttached = false;

const markActivity = () => {
  lastActivityAt = Date.now();
};

const detachSessionMonitors = () => {
  if (expiryTimerId !== null) {
    window.clearTimeout(expiryTimerId);
    expiryTimerId = null;
  }
  if (idleIntervalId !== null) {
    window.clearInterval(idleIntervalId);
    idleIntervalId = null;
  }
  if (activityListenersAttached) {
    window.removeEventListener("pointerdown", markActivity);
    window.removeEventListener("keydown", markActivity);
    window.removeEventListener("touchstart", markActivity);
    activityListenersAttached = false;
  }
};

export const useAuthStore = create<AuthState>((set, get) => {
  const attachSessionMonitors = (token: string) => {
    detachSessionMonitors();
    lastActivityAt = Date.now();

    const remainingMs = getTokenRemainingMs(token);
    if (remainingMs <= 0) {
      get().logout();
      return;
    }

    // Cap setTimeout below 32-bit max delay to prevent overflow
    const cappedExpiryMs = Math.min(remainingMs, 2_000_000_000);
    expiryTimerId = window.setTimeout(() => {
      get().logout();
    }, cappedExpiryMs);

    if (!activityListenersAttached) {
      window.addEventListener("pointerdown", markActivity, { passive: true });
      window.addEventListener("keydown", markActivity, { passive: true });
      window.addEventListener("touchstart", markActivity, { passive: true });
      activityListenersAttached = true;
    }

    idleIntervalId = window.setInterval(() => {
      const currentToken = getStoredToken();
      if (!isTokenValid(currentToken) || Date.now() - lastActivityAt >= IDLE_TIMEOUT_MS) {
        get().logout();
      }
    }, 60_000);
  };

  return {
    token: validInitialToken,
    // Do NOT hydrate authorization role/permissions from editable browser storage.
    employee: null,
    isRevalidating: Boolean(validInitialToken),
    isVerified: false,

    setAuth: (token, employee) => {
      if (!isTokenValid(token) || !employee?.id) {
        get().logout();
        return;
      }

      sessionStorage.setItem(TOKEN_KEY, token);
      sessionStorage.removeItem(LEGACY_TOKEN_KEY);
      sessionStorage.removeItem("cafe_admin_user");

      attachSessionMonitors(token);
      set({
        token,
        employee,
        isRevalidating: false,
        isVerified: true
      });
    },

    revalidateSession: async () => {
      if (revalidationPromise) {
        return revalidationPromise;
      }

      const activeToken = getStoredToken();
      if (!isTokenValid(activeToken)) {
        clearStoredSession();
        detachSessionMonitors();
        set({
          token: null,
          employee: null,
          isRevalidating: false,
          isVerified: false
        });
        return;
      }

      set({ token: activeToken, isRevalidating: true });

      revalidationPromise = authAPI
        .getMe()
        .then((serverEmployee) => {
          if (!serverEmployee || !serverEmployee.id || serverEmployee.isActive === false) {
            get().logout();
            return;
          }

          attachSessionMonitors(activeToken!);
          set({
            token: activeToken,
            employee: serverEmployee,
            isRevalidating: false,
            isVerified: true
          });
        })
        .catch(() => {
          clearStoredSession();
          detachSessionMonitors();
          set({
            token: null,
            employee: null,
            isRevalidating: false,
            isVerified: false
          });
        })
        .finally(() => {
          revalidationPromise = null;
        });

      return revalidationPromise;
    },

    logout: () => {
      detachSessionMonitors();
      clearStoredSession();
      set({
        token: null,
        employee: null,
        isRevalidating: false,
        isVerified: false
      });
      if (window.location.pathname !== "/login") {
        window.location.href = "/login";
      }
    }
  };
});

registerSessionInvalidatedHandler(() => {
  detachSessionMonitors();
  useAuthStore.setState({
    token: null,
    employee: null,
    isRevalidating: false,
    isVerified: false
  });
});

if (validInitialToken) {
  void useAuthStore.getState().revalidateSession();
}
