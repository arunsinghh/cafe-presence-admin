import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  Clock,
  Database,
  Globe,
  Mail,
  MapPin,
  Phone,
  Server,
  ShieldCheck,
  Sparkles
} from "lucide-react";

import CafeConfigCard from "../components/CafeConfigCard";
import { cafeConfigAPI } from "../services/api";
import { CROTO_BRAND, formatBusinessHours, sanitizeMailtoHref, sanitizeTelHref } from "../lib/format";
import type { CafeConfig } from "../types";

const apiBase =
  import.meta.env.VITE_API_BASE_URL ||
  "/api";

export default function Settings() {
  const [publicInfo, setPublicInfo] = useState<CafeConfig | null>(null);

  useEffect(() => {
    let active = true;
    cafeConfigAPI
      .getPublicConfig()
      .then((data) => {
        if (active && data) setPublicInfo(data);
      })
      .catch(() => {
        // fallback to official CROTO_BRAND defaults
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

  return (
    <div className="space-y-5">
      <div>
        <p className="font-mono text-[10px] uppercase tracking-[0.3em] text-accent-gold">
          System / Configuration
        </p>

        <h1 className="page-title">
          Settings
        </h1>

        <p className="mt-2 muted">
          Official cafe identity, business details, and runtime configuration.
        </p>
      </div>

      {/* Official Cafe Identity & Details */}
      <div className="premium-card p-5 flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-col sm:flex-row sm:items-center gap-4">
          <img
            src="/brand/croto-wordmark.png"
            alt={cafeName}
            width={520}
            height={271}
            decoding="async"
            className="h-16 w-auto rounded-xl object-contain self-start shrink-0"
          />
          <div>
            <p className="font-display text-xl font-semibold text-text-primary">
              {cafeName}
            </p>
            <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-accent-gold mt-0.5">
              {CROTO_BRAND.tagline}
            </p>
          </div>
        </div>

        <div className="grid gap-2.5 sm:grid-cols-2 text-xs text-text-secondary">
          <div className="flex items-center gap-2">
            <MapPin size={14} className="text-accent-gold shrink-0" />
            <span>{address}</span>
          </div>

          <div className="flex items-center gap-2 font-mono">
            <Clock size={14} className="text-accent-gold shrink-0" />
            <span>{hours}</span>
          </div>

          {telHref ? (
            <a
              href={telHref}
              className="flex items-center gap-2 font-mono hover:text-accent-gold transition"
            >
              <Phone size={14} className="text-accent-gold shrink-0" />
              <span>{contactNumber}</span>
            </a>
          ) : (
            <div className="flex items-center gap-2 font-mono">
              <Phone size={14} className="text-accent-gold shrink-0" />
              <span>{contactNumber}</span>
            </div>
          )}

          {mailtoHref ? (
            <a
              href={mailtoHref}
              className="flex items-center gap-2 font-mono hover:text-accent-gold transition"
            >
              <Mail size={14} className="text-accent-gold shrink-0" />
              <span>{contactEmail}</span>
            </a>
          ) : (
            <div className="flex items-center gap-2 font-mono">
              <Mail size={14} className="text-accent-gold shrink-0" />
              <span>{contactEmail}</span>
            </div>
          )}
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card
          icon={Server}
          title="Backend API"
          value={apiBase}
        />

        <Card
          icon={ShieldCheck}
          title="Session"
          value="JWT Bearer authentication"
        />

        <Card
          icon={Database}
          title="Data layer"
          value="Prisma + PostgreSQL"
        />

        <Card
          icon={Globe}
          title="Console"
          value={`${cafeName} Admin · Vite`}
        />
      </div>

      <div className="premium-card p-5 flex flex-col justify-between sm:flex-row sm:items-center gap-4 border-accent-gold/30 bg-accent-gold/5">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-input bg-surface flex items-center justify-center text-accent-gold shrink-0 border border-border">
            <Sparkles size={20} />
          </div>
          <div>
            <h3 className="font-display font-semibold text-base text-text-primary">
              Benefits Management
            </h3>
            <p className="text-xs text-text-secondary">
              Configure member perks, display orders, photos, and privileges for Classic Members.
            </p>
          </div>
        </div>

        <Link
          to="/benefits"
          className="gold-button self-start sm:self-auto text-xs py-2 px-3.5 inline-flex items-center gap-1.5"
        >
          Manage Benefits
          <ArrowRight size={14} />
        </Link>
      </div>

      <div>
        <CafeConfigCard />
      </div>
    </div>
  );
}

function Card({
  icon: Icon,
  title,
  value
}: {
  icon: typeof Server;
  title: string;
  value: string;
}) {
  return (
    <div className="premium-card p-5">
      <Icon
        size={20}
        className="text-accent-gold"
      />

      <p className="mt-5 text-xs uppercase tracking-wider text-text-secondary">
        {title}
      </p>

      <p className="mt-2 break-all font-mono text-sm">
        {value}
      </p>
    </div>
  );
}
