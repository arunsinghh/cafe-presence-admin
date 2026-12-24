import { useEffect, useMemo, useState } from "react";
import { NavLink } from "react-router-dom";
import {
  BarChart3,
  Users,
  Smartphone,
  MapPinCheck,
  Ticket,
  ScanLine,
  UserCog,
  TerminalSquare,
  Settings,
  Sparkles,
  X,
  type LucideIcon
} from "lucide-react";

import { useAuthStore } from "../store/auth.store";
import { hasPermission, type AppPermission } from "../lib/permissions";
import { cafeConfigAPI } from "../services/api";
import { CROTO_BRAND, formatBusinessHours } from "../lib/format";
import type { CafeConfig } from "../types";

interface NavItem {
  to: string;
  label: string;
  Icon: LucideIcon;
  permissions?: AppPermission[];
  requireAdmin?: boolean;
}

const navItems: NavItem[] = [
  { to: "/dashboard", label: "Dashboard", Icon: BarChart3, permissions: ["DASHBOARD_VIEW"] },
  { to: "/customers", label: "Customers", Icon: Users, permissions: ["CUSTOMER_VIEW", "CUSTOMER_MANAGE"] },
  { to: "/devices", label: "Devices", Icon: Smartphone, permissions: ["CUSTOMER_VIEW", "CUSTOMER_MANAGE"] },
  { to: "/presence", label: "Presence", Icon: MapPinCheck, permissions: ["PRESENCE_VIEW", "PRESENCE_MANAGE"] },
  { to: "/vouchers", label: "Vouchers", Icon: Ticket, permissions: ["VOUCHER_VIEW", "VOUCHER_MANAGE", "VOUCHER_CREATE"] },
  { to: "/redeem", label: "Redeem", Icon: ScanLine, permissions: ["VOUCHER_REDEEM"] },
  { to: "/employees", label: "Employees", Icon: UserCog, requireAdmin: true },
  { to: "/audit-logs", label: "Audit Logs", Icon: TerminalSquare, permissions: ["AUDIT_LOG_VIEW"] },
  { to: "/benefits", label: "Benefits", Icon: Sparkles, permissions: ["CAFE_CONFIG_VIEW", "CAFE_CONFIG_MANAGE"] },
  { to: "/settings", label: "Settings", Icon: Settings, permissions: ["CAFE_CONFIG_VIEW", "CAFE_CONFIG_MANAGE"] }
];

interface SidebarProps {
  open: boolean;
  collapsed: boolean;
  onClose: () => void;
}

export default function Sidebar({
  open,
  collapsed,
  onClose
}: SidebarProps) {
  const employee = useAuthStore((state) => state.employee);
  const [publicInfo, setPublicInfo] = useState<CafeConfig | null>(null);

  useEffect(() => {
    let active = true;
    cafeConfigAPI
      .getPublicConfig()
      .then((data) => {
        if (active && data) setPublicInfo(data);
      })
      .catch(() => {
        // fallback to CROTO_BRAND defaults
      });
    return () => {
      active = false;
    };
  }, []);

  const visibleLinks = useMemo(
    () =>
      navItems.filter((item) => {
        if (item.requireAdmin) return employee?.role === "ADMIN";
        return hasPermission(employee, item.permissions);
      }),
    [employee]
  );

  const cafeName = publicInfo?.cafeName || CROTO_BRAND.name;
  const address = publicInfo?.address || CROTO_BRAND.address;
  const hours = formatBusinessHours(publicInfo?.openingTime, publicInfo?.closingTime);

  return (
    <>
      <div
        className={`fixed inset-0 z-30 bg-black/60 lg:hidden ${
          open ? "block" : "hidden"
        }`}
        onClick={onClose}
      />

      <aside
        className={`fixed inset-y-0 left-0 z-40 flex flex-col border-r border-border bg-background transition-all duration-200 ${
          collapsed ? "w-[76px]" : "w-64"
        } ${
          open
            ? "translate-x-0"
            : "-translate-x-full lg:translate-x-0"
        }`}
      >
        <div className="flex h-20 items-center justify-between border-b border-border px-4">
          <div
            className={`flex items-center ${
              collapsed ? "mx-auto" : ""
            }`}
          >
            {collapsed ? (
              <img
                src="/brand/croto-mark.png"
                alt={cafeName}
                width={160}
                height={160}
                decoding="async"
                className="h-10 w-10 rounded-xl object-contain"
              />
            ) : (
              <img
                src="/brand/croto-wordmark.png"
                alt={cafeName}
                width={520}
                height={271}
                decoding="async"
                className="h-12 w-auto max-w-[180px] rounded-lg object-contain"
              />
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="text-text-secondary lg:hidden"
          >
            <X size={19} />
          </button>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto p-3">
          {visibleLinks.map(
            ({ to, label, Icon }) => (
              <NavLink
                key={to}
                to={to}
                onClick={onClose}
                title={
                  collapsed
                    ? label
                    : undefined
                }
                className={({ isActive }) =>
                  `group flex items-center gap-3 rounded-button px-3 py-3 text-sm transition duration-150 ${
                    isActive
                      ? "border-l-2 border-accent-gold bg-accent-gold/10 text-accent-gold"
                      : "border-l-2 border-transparent text-text-secondary hover:bg-surface-hover hover:text-text-primary"
                  } ${
                    collapsed
                      ? "justify-center"
                      : ""
                  }`
                }
              >
                <Icon size={18} />

                {!collapsed && (
                  <span>{label}</span>
                )}
              </NavLink>
            )
          )}
        </nav>

        {!collapsed && (
          <div className="border-t border-border p-4 space-y-1">
            <p className="font-mono text-[10px] uppercase tracking-wider text-accent-gold">
              {cafeName}
            </p>
            <p className="text-xs text-text-secondary">{address}</p>
            <p className="font-mono text-[11px] text-text-secondary">{hours}</p>
          </div>
        )}
      </aside>
    </>
  );
}
