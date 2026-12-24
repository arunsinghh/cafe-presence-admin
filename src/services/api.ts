import axios from "axios";
import { isTokenValid } from "../lib/jwt";
import type {
  CafeConfig,
  Customer,
  CustomerInsightsResponse,
  CustomerNotificationResponse,
  Employee,
  RedeemVoucherResponse,
  RegisterCustomerInput,
  SendNotificationInput,
  VerifyQrResponse,
  VoucherDetails
} from "../types";

export const TOKEN_KEY = "cafe_admin_token";
export const LEGACY_TOKEN_KEY = "cafe_presence_admin_token";
const LEGACY_USER_KEY = "cafe_admin_user";

export function clearStoredSession(): void {
  try {
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(LEGACY_TOKEN_KEY);
    sessionStorage.removeItem(LEGACY_USER_KEY);
  } catch {
    // ignore storage errors
  }
}

export function getStoredToken(): string | null {
  try {
    return sessionStorage.getItem(TOKEN_KEY) || sessionStorage.getItem(LEGACY_TOKEN_KEY);
  } catch {
    return null;
  }
}

let sessionInvalidatedHandler: (() => void) | null = null;
export function registerSessionInvalidatedHandler(handler: () => void): void {
  sessionInvalidatedHandler = handler;
}

// Safely remove deprecated global shared localStorage tokens and any editable user snapshot
try {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(LEGACY_TOKEN_KEY);
  localStorage.removeItem(LEGACY_USER_KEY);
  sessionStorage.removeItem(LEGACY_USER_KEY);
} catch {
  // ignore storage errors
}

const initialToken = getStoredToken();
if (initialToken && !isTokenValid(initialToken)) {
  clearStoredSession();
}

const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || "/api",
  timeout: 30000,
  headers: {
    "Content-Type": "application/json",
  },
});

api.interceptors.request.use(
  (config) => {
    const token = getStoredToken();

    if (token) {
      if (!isTokenValid(token)) {
        clearStoredSession();
        sessionInvalidatedHandler?.();
        if (window.location.pathname !== "/login") {
          window.location.href = "/login";
        }
        return Promise.reject(new axios.CanceledError("Session token expired"));
      }
      config.headers.Authorization = `Bearer ${token}`;
    }

    return config;
  },
  (error) => Promise.reject(error)
);

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error.response?.status;
    const message = String(error.response?.data?.message || "").toLowerCase();
    const isInactiveAccount = status === 403 && message.includes("inactive");

    if (status === 401 || isInactiveAccount) {
      clearStoredSession();
      sessionInvalidatedHandler?.();

      if (window.location.pathname !== "/login") {
        window.location.href = "/login";
      }
    }

    return Promise.reject(error);
  }
);

export const unwrapData = <T>(response: { data?: { data?: T } | T }): T => {
  if (!response || !response.data) return [] as unknown as T;
  const resData = response.data as { data?: T };
  return resData.data !== undefined ? resData.data : (response.data as T);
};

export const apiMessage = (
  error: unknown,
  fallback = "Something went wrong."
): string => {
  if (axios.isAxiosError(error)) {
    const message = error.response?.data?.message;

    if (typeof message === "string" && message.trim()) {
      return message;
    }

    if (error.message) {
      return error.message;
    }
  }

  if (error instanceof Error && error.message) {
    return error.message;
  }

  return fallback;
};

export default api;

let publicConfigCache: { data: CafeConfig | null; fetchedAt: number } | null = null;
let publicConfigPromise: Promise<CafeConfig | null> | null = null;

export const invalidatePublicCafeConfigCache = () => {
  publicConfigCache = null;
  publicConfigPromise = null;
};

export const cafeConfigAPI = {
  async getPublicConfig(force = false): Promise<CafeConfig | null> {
    if (!force && publicConfigCache && Date.now() - publicConfigCache.fetchedAt < 60000) {
      return publicConfigCache.data;
    }
    if (!force && publicConfigPromise) {
      return publicConfigPromise;
    }
    publicConfigPromise = api
      .get("/cafe-config/public")
      .then((response) => {
        const data = unwrapData<CafeConfig | null>(response) || null;
        publicConfigCache = { data, fetchedAt: Date.now() };
        return data;
      })
      .finally(() => {
        publicConfigPromise = null;
      });
    return publicConfigPromise;
  },

  async getConfig(): Promise<CafeConfig | null> {
    const response = await api.get("/cafe-config");
    return unwrapData<CafeConfig | null>(response) || null;
  },

  async upsertConfig(
    config: Omit<CafeConfig, "id" | "createdAt" | "updatedAt">
  ): Promise<CafeConfig> {
    const response = await api.put("/cafe-config", config);
    const updated = unwrapData<CafeConfig>(response);
    invalidatePublicCafeConfigCache();
    return updated;
  }
};

export const voucherRedemptionAPI = {
  async verifyQr(token: string): Promise<VerifyQrResponse> {
    const response = await api.post("/redemption/scan", { token });
    const rawResponse = response.data as { message?: string; data?: Record<string, unknown> } | undefined;
    const data = unwrapData<{
      valid?: boolean;
      scanned?: boolean;
      sessionId?: number;
      sessionToken?: string;
      qrToken?: string;
      status?: string;
      otpExpiresAt?: string | null;
      otpDeliveryStatus?: string | null;
      otpDeliveryChannel?: string | null;
      maskedPhone?: string | null;
      whatsappOtpEnabled?: boolean;
      voucher?: VerifyQrResponse["voucher"];
      customer?: VerifyQrResponse["customer"];
      customerVoucher?: VerifyQrResponse["customerVoucher"];
    }>(response);
    return {
      valid: data.valid ?? true,
      sessionId: data.sessionId,
      sessionToken: data.sessionToken || data.qrToken,
      otpExpiresAt: data.otpExpiresAt,
      otpDeliveryStatus: data.otpDeliveryStatus ?? null,
      otpDeliveryChannel: data.otpDeliveryChannel ?? null,
      maskedPhone: data.maskedPhone ?? data.customer?.maskedPhone ?? null,
      whatsappOtpEnabled: data.whatsappOtpEnabled,
      voucher: data.voucher,
      customer: data.customer,
      customerVoucher: data.customerVoucher,
      message: rawResponse?.message
    };
  },

  async redeem(payload: { customerVoucherId?: number; qrData?: string; otp: string }): Promise<RedeemVoucherResponse> {
    const response = await api.post("/redemption/verify-otp", {
      token: payload.qrData,
      customerVoucherId: payload.customerVoucherId,
      otp: payload.otp
    });
    const data = unwrapData<{ redeemedAt?: string }>(response);
    return {
      success: true,
      message: "Voucher redeemed successfully",
      redeemedAt: data.redeemedAt || new Date().toISOString()
    };
  }
};

export const customerAPI = {
  async register(payload: RegisterCustomerInput): Promise<Customer> {
    try {
      const response = await api.post("/customers", payload);
      return unwrapData<Customer>(response);
    } catch (err: any) {
      if (err?.response?.status === 404) {
        const fallback = await api.post("/customers/register", payload);
        return unwrapData<Customer>(fallback);
      }
      throw err;
    }
  }
};

export const analyticsAPI = {
  async getCustomerInsights(params: {
    from?: string;
    to?: string;
    search?: string;
    segment?: string;
    category?: string;
    page?: number;
    limit?: number;
    signal?: AbortSignal;
  }): Promise<CustomerInsightsResponse> {
    const query = new URLSearchParams();
    if (params.from) query.set("from", params.from);
    if (params.to) query.set("to", params.to);
    if (params.search?.trim()) query.set("search", params.search.trim());
    if (params.segment && params.segment !== "ALL") query.set("segment", params.segment);
    if (params.category && params.category !== "ALL") query.set("category", params.category);
    if (params.page) query.set("page", String(params.page));
    if (params.limit) query.set("limit", String(params.limit));

    const qs = query.toString();
    const endpoint = `/analytics/customer-insights${qs ? `?${qs}` : ""}`;
    const response = await api.get(endpoint, { signal: params.signal });
    return unwrapData<CustomerInsightsResponse>(response);
  }
};

export const notificationAPI = {
  async sendToCustomer(
    customerId: number,
    payload: SendNotificationInput
  ): Promise<CustomerNotificationResponse> {
    const response = await api.post(`/notifications/customers/${customerId}`, {
      title: payload.title.trim(),
      message: payload.message.trim(),
      type: payload.type || "GENERAL"
    });
    return unwrapData<CustomerNotificationResponse>(response);
  }
};

export const authAPI = {
  async getMe(signal?: AbortSignal): Promise<Employee> {
    const response = await api.get("/auth/me", { signal });
    return unwrapData<Employee>(response);
  }
};

export const voucherAPI = {
  async getDetails(voucherId: number): Promise<VoucherDetails> {
    const response = await api.get(`/vouchers/${voucherId}`);
    return unwrapData<VoucherDetails>(response);
  }
};


