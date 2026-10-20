import axios from "axios";
import type { CafeConfig, Customer, CustomerInsightsResponse, RedeemVoucherResponse, RegisterCustomerInput, VerifyQrResponse } from "../types";

export const TOKEN_KEY = "cafe_admin_token";
export const LEGACY_TOKEN_KEY = "cafe_presence_admin_token";

// Safely remove any deprecated global shared localStorage tokens to prevent cross-tab leaks
try {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(LEGACY_TOKEN_KEY);
  localStorage.removeItem("cafe_admin_user");
} catch {
  // ignore storage errors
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
    const token = sessionStorage.getItem(TOKEN_KEY) || sessionStorage.getItem(LEGACY_TOKEN_KEY);

    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }

    return config;
  },
  (error) => Promise.reject(error)
);

api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      sessionStorage.removeItem(TOKEN_KEY);
      sessionStorage.removeItem(LEGACY_TOKEN_KEY);
      sessionStorage.removeItem("cafe_admin_user");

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

export const cafeConfigAPI = {
  async getConfig(): Promise<CafeConfig | null> {
    const response = await api.get("/cafe-config");
    return unwrapData<CafeConfig | null>(response) || null;
  },

  async upsertConfig(
    config: Omit<CafeConfig, "id" | "createdAt" | "updatedAt">
  ): Promise<CafeConfig> {
    const response = await api.put("/cafe-config", config);
    return unwrapData<CafeConfig>(response);
  }
};

export const voucherRedemptionAPI = {
  async verifyQr(token: string): Promise<VerifyQrResponse> {
    const response = await api.post("/redemption/scan", { token });
    const data = unwrapData<{
      valid?: boolean;
      scanned?: boolean;
      sessionId?: number;
      sessionToken?: string;
      qrToken?: string;
      status?: string;
      otpExpiresAt?: string;
      voucher?: VerifyQrResponse["voucher"];
      customer?: VerifyQrResponse["customer"];
      customerVoucher?: VerifyQrResponse["customerVoucher"];
    }>(response);
    return {
      valid: true,
      sessionId: data.sessionId,
      sessionToken: data.sessionToken || data.qrToken,
      voucher: data.voucher,
      customer: data.customer,
      customerVoucher: data.customerVoucher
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


