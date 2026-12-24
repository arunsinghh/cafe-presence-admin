export interface DecodedEmployeeJwt {
  id: number;
  role: string;
  exp?: number;
  iat?: number;
}

const TOKEN_CLOCK_SKEW_MS = 5000;

export function decodeJwtPayload(token: string | null): DecodedEmployeeJwt | null {
  if (!token || typeof token !== "string") return null;

  const parts = token.split(".");
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
    return null;
  }

  try {
    const base64Url = parts[1];
    const base64 = base64Url.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    const json = atob(padded);
    const parsed = JSON.parse(json) as Partial<DecodedEmployeeJwt>;

    if (
      typeof parsed !== "object" ||
      parsed === null ||
      typeof parsed.id !== "number" ||
      typeof parsed.role !== "string"
    ) {
      return null;
    }

    return parsed as DecodedEmployeeJwt;
  } catch {
    return null;
  }
}

export function getTokenRemainingMs(token: string | null): number {
  const payload = decodeJwtPayload(token);
  if (!payload || typeof payload.exp !== "number" || !Number.isFinite(payload.exp)) {
    return 0;
  }
  return payload.exp * 1000 - Date.now();
}

export function isTokenValid(token: string | null): boolean {
  return getTokenRemainingMs(token) > TOKEN_CLOCK_SKEW_MS;
}
