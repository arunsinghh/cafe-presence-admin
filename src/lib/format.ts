const dateTimeFormatter = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium",
  timeStyle: "short"
});

const dateOnlyFormatter = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium"
});

export const formatDate = (
  value?: string | null
): string => {
  if (!value) {
    return "—";
  }

  return dateTimeFormatter.format(new Date(value));
};

export const formatDateOnly = (
  value?: string | null
): string => {
  if (!value) {
    return "—";
  }

  return dateOnlyFormatter.format(new Date(value));
};

export const initials = (
  name = ""
): string => {
  const result = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();

  return result || "?";
};

export const money = (
  value?: number | string | null
): string => {
  if (value === null || value === undefined) {
    return "—";
  }

  return `₹${Number(value).toLocaleString(
    "en-IN"
  )}`;
};

export const prettyAction = (
  action: string
): string => {
  return action.replace(/_/g, " ");
};

const SAFE_DATA_IMAGE_REGEX =
  /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i;

export const resolveImageUrl = (
  url?: string | null
): string => {
  if (!url || typeof url !== "string") return "";
  const trimmed = url.trim();
  if (!trimmed) return "";

  if (trimmed.startsWith("//")) {
    return "";
  }

  if (trimmed.startsWith("https://") || trimmed.startsWith("blob:")) {
    return trimmed;
  }

  if (trimmed.startsWith("http://")) {
    if (
      import.meta.env.DEV &&
      /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(trimmed)
    ) {
      return trimmed;
    }
    return "";
  }

  if (trimmed.startsWith("data:")) {
    return SAFE_DATA_IMAGE_REGEX.test(trimmed) ? trimmed : "";
  }

  // Reject any unexpected scheme such as javascript:, vbscript:, file:, etc.
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    return "";
  }

  const cleanPath = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  if (cleanPath.startsWith("//")) {
    return "";
  }

  const base = (import.meta.env.VITE_API_BASE_URL || "/api").replace(/\/+$/, "");
  if (cleanPath.startsWith("/api/")) {
    return cleanPath;
  }
  return `${base}${cleanPath}`;
};

export const sanitizeTelHref = (phone?: string | null): string | undefined => {
  if (!phone || typeof phone !== "string") return undefined;
  const trimmed = phone.trim();
  if (!/^\+?[\d\s()-]{6,25}$/.test(trimmed)) return undefined;
  const normalized = trimmed.replace(/[^\d+]/g, "");
  return normalized.length >= 6 ? `tel:${normalized}` : undefined;
};

export const sanitizeMailtoHref = (email?: string | null): string | undefined => {
  if (!email || typeof email !== "string") return undefined;
  const trimmed = email.trim();
  if (!/^[^\s@<>?&#/\\]+@[^\s@<>?&#/\\]+\.[^\s@<>?&#/\\]+$/.test(trimmed)) {
    return undefined;
  }
  return `mailto:${trimmed}`;
};

export const CROTO_BRAND = {
  name: "CROTO",
  tagline: "CAFFÈ · CAFÉ · KAFFE · KAFFEE",
  address: "YP 06 Sec 144 Noida",
  contactNumber: "+91 9818668812",
  email: "crotocoffee@gmail.com",
  openingTime: "08:00",
  closingTime: "23:00"
} as const;

export const formatTime12h = (time24?: string | null): string => {
  if (!time24 || typeof time24 !== "string") return "";
  const match = time24.trim().match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
  if (!match) return time24;
  const hour24 = parseInt(match[1], 10);
  const minutes = match[2];
  const period = hour24 >= 12 ? "PM" : "AM";
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${hour12}:${minutes} ${period}`;
};

export const formatBusinessHours = (
  openingTime?: string | null,
  closingTime?: string | null
): string => {
  const open = formatTime12h(openingTime || CROTO_BRAND.openingTime);
  const close = formatTime12h(closingTime || CROTO_BRAND.closingTime);
  return `${open} – ${close}`;
};

