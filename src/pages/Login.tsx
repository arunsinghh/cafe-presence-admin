import { type FormEvent, useEffect, useState } from "react";
import { LockKeyhole, Mail, Phone, MapPin, Clock, ShieldCheck } from "lucide-react";
import { useNavigate } from "react-router-dom";

import api, { apiMessage, cafeConfigAPI, unwrapData } from "../services/api";
import { useAuthStore } from "../store/auth.store";
import { CROTO_BRAND, formatBusinessHours, sanitizeMailtoHref, sanitizeTelHref } from "../lib/format";
import type { CafeConfig, Employee } from "../types";
import ErrorBanner from "../components/ErrorBanner";

export default function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [publicInfo, setPublicInfo] = useState<CafeConfig | null>(null);

  const navigate = useNavigate();
  const setAuth = useAuthStore((state) => state.setAuth);

  useEffect(() => {
    let active = true;
    cafeConfigAPI
      .getPublicConfig()
      .then((data) => {
        if (active && data) setPublicInfo(data);
      })
      .catch(() => {
        // fallback to official CROTO_BRAND constants
      });
    return () => {
      active = false;
    };
  }, []);

  const cafeName = publicInfo?.cafeName || CROTO_BRAND.name;
  const address = publicInfo?.address || CROTO_BRAND.address;
  const contactNumber = publicInfo?.contactNumber || CROTO_BRAND.contactNumber;
  const contactEmail = publicInfo?.email || CROTO_BRAND.email;
  const hours = formatBusinessHours(publicInfo?.openingTime, publicInfo?.closingTime);
  const telHref = sanitizeTelHref(contactNumber);
  const mailtoHref = sanitizeMailtoHref(contactEmail);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setBusy(true);

    try {
      const response = await api.post("/auth/employee/login", {
        email,
        password
      });

      const payload = unwrapData<{ token: string; employee: Employee }>(response);

      if (!payload?.token) {
        throw new Error("Login token was not returned by the server.");
      }

      const employee = payload.employee as Employee;

      setAuth(payload.token, employee);

      navigate("/dashboard", { replace: true });
    } catch (requestError) {
      setError(
        apiMessage(requestError, "Unable to sign in. Check your credentials.")
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-background px-4 py-10">
      <div className="pointer-events-none absolute left-1/2 top-1/2 h-[520px] w-[520px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent-gold/5 blur-[120px]" />

      <div className="premium-card relative w-full max-w-md p-7 md:p-9">
        <div className="mb-8 text-center">
          <img
            src="/brand/croto-wordmark.png"
            alt={cafeName}
            width={520}
            height={271}
            decoding="async"
            className="mx-auto mb-4 w-full max-w-[260px] rounded-xl object-contain"
          />

          <p className="text-sm text-text-secondary">
            Operations Console
          </p>
        </div>

        <form onSubmit={submit} className="space-y-4" autoComplete="off">
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-text-secondary">
              Email
            </span>

            <div className="relative">
              <Mail
                className="absolute left-3 top-3 text-text-secondary"
                size={17}
              />

              <input
                className="premium-input pl-10"
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
                autoComplete="off"
                placeholder="name@croto.in"
              />
            </div>
          </label>

          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-text-secondary">
              Password
            </span>

            <div className="relative">
              <LockKeyhole
                className="absolute left-3 top-3 text-text-secondary"
                size={17}
              />

              <input
                className="premium-input pl-10"
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
                autoComplete="new-password"
                placeholder="••••••••"
              />
            </div>
          </label>

          <ErrorBanner message={error} />

          <button
            type="submit"
            disabled={busy}
            className="gold-button mt-2 w-full"
          >
            {busy ? (
              "Authenticating…"
            ) : (
              <>
                <ShieldCheck size={17} />
                Sign In
              </>
            )}
          </button>
        </form>

        <div className="mt-7 border-t border-border pt-5 text-[11px] text-text-secondary space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-accent-gold">{cafeName}</span>
            <span className="flex items-center gap-1 font-mono">
              <Clock size={12} className="text-accent-gold" />
              {hours}
            </span>
          </div>
          <p className="flex items-center gap-1.5">
            <MapPin size={12} className="text-accent-gold shrink-0" />
            <span>{address}</span>
          </p>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 font-mono">
            {telHref ? (
              <a href={telHref} className="inline-flex items-center gap-1 hover:text-accent-gold transition">
                <Phone size={12} className="text-accent-gold" />
                {contactNumber}
              </a>
            ) : (
              <span className="inline-flex items-center gap-1">
                <Phone size={12} className="text-accent-gold" />
                {contactNumber}
              </span>
            )}
            {mailtoHref ? (
              <a href={mailtoHref} className="inline-flex items-center gap-1 hover:text-accent-gold transition">
                <Mail size={12} className="text-accent-gold" />
                {contactEmail}
              </a>
            ) : (
              <span className="inline-flex items-center gap-1">
                <Mail size={12} className="text-accent-gold" />
                {contactEmail}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
