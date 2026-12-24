import { lazy, Suspense } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { ShieldAlert } from "lucide-react";

import { useAuthStore } from "./store/auth.store";
import { hasPermission, type AppPermission } from "./lib/permissions";
import { isTokenValid } from "./lib/jwt";
import AppLayout from "./layouts/AppLayout";
import Loading from "./components/Loading";

const Login = lazy(() => import("./pages/Login"));
const Dashboard = lazy(() => import("./pages/Dashboard"));
const Customers = lazy(() => import("./pages/Customers"));
const Devices = lazy(() => import("./pages/Devices"));
const Presence = lazy(() => import("./pages/Presence"));
const Vouchers = lazy(() => import("./pages/Vouchers"));
const VoucherRedemption = lazy(() => import("./pages/VoucherRedemption"));
const Employees = lazy(() => import("./pages/Employees"));
const AuditLogs = lazy(() => import("./pages/AuditLogs"));
const Settings = lazy(() => import("./pages/Settings"));
const Benefits = lazy(() => import("./pages/Benefits"));

const DEFAULT_ROUTE_CANDIDATES: Array<{
  path: string;
  permissions?: AppPermission[];
  requireAdmin?: boolean;
}> = [
  { path: "/dashboard", permissions: ["DASHBOARD_VIEW"] },
  { path: "/redeem", permissions: ["VOUCHER_REDEEM"] },
  { path: "/customers", permissions: ["CUSTOMER_VIEW", "CUSTOMER_MANAGE"] },
  { path: "/devices", permissions: ["CUSTOMER_VIEW", "CUSTOMER_MANAGE"] },
  { path: "/presence", permissions: ["PRESENCE_VIEW", "PRESENCE_MANAGE"] },
  { path: "/vouchers", permissions: ["VOUCHER_VIEW", "VOUCHER_CREATE", "VOUCHER_MANAGE"] },
  { path: "/benefits", permissions: ["CAFE_CONFIG_VIEW", "CAFE_CONFIG_MANAGE"] },
  { path: "/settings", permissions: ["CAFE_CONFIG_VIEW", "CAFE_CONFIG_MANAGE"] },
  { path: "/audit-logs", permissions: ["AUDIT_LOG_VIEW"] },
  { path: "/employees", requireAdmin: true }
];

function DefaultRedirect() {
  const employee = useAuthStore((state) => state.employee);

  const firstPermitted = DEFAULT_ROUTE_CANDIDATES.find((candidate) => {
    if (candidate.requireAdmin) {
      return employee?.role === "ADMIN";
    }
    return hasPermission(employee, candidate.permissions);
  });

  return <Navigate to={firstPermitted?.path || "/dashboard"} replace />;
}

function ProtectedRoute({
  children,
  requiredPermissions,
  requireAdmin = false
}: {
  children: React.ReactNode;
  requiredPermissions?: AppPermission[];
  requireAdmin?: boolean;
}) {
  const token = useAuthStore((state) => state.token);
  const employee = useAuthStore((state) => state.employee);
  const isRevalidating = useAuthStore((state) => state.isRevalidating);
  const isVerified = useAuthStore((state) => state.isVerified);

  if (isRevalidating) {
    return <Loading label="Verifying session..." />;
  }

  if (!token || !isTokenValid(token) || !isVerified || !employee) {
    return <Navigate to="/login" replace />;
  }

  if (requireAdmin && employee.role !== "ADMIN") {
    return <AccessRestricted />;
  }

  if (requiredPermissions && !hasPermission(employee, requiredPermissions)) {
    return <AccessRestricted />;
  }

  return children;
}

function AccessRestricted() {
  return (
    <div className="premium-card p-8 text-center max-w-lg mx-auto my-8 space-y-3">
      <ShieldAlert size={36} className="mx-auto text-accent-red" />
      <h1 className="font-display text-xl font-semibold">Access Restricted</h1>
      <p className="text-sm text-text-secondary">
        Your account does not have permission to access this section. Contact an administrator if you require access.
      </p>
    </div>
  );
}

export default function App() {
  return (
    <Suspense fallback={<Loading label="Loading page..." />}>
      <Routes>
        <Route path="/login" element={<Login />} />

        <Route
          element={
            <ProtectedRoute>
              <AppLayout />
            </ProtectedRoute>
          }
        >
          <Route path="/" element={<DefaultRedirect />} />
          <Route
            path="/dashboard"
            element={
              <ProtectedRoute requiredPermissions={["DASHBOARD_VIEW"]}>
                <Dashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path="/customers"
            element={
              <ProtectedRoute requiredPermissions={["CUSTOMER_VIEW", "CUSTOMER_MANAGE"]}>
                <Customers />
              </ProtectedRoute>
            }
          />
          <Route
            path="/devices"
            element={
              <ProtectedRoute requiredPermissions={["CUSTOMER_VIEW", "CUSTOMER_MANAGE"]}>
                <Devices />
              </ProtectedRoute>
            }
          />
          <Route
            path="/presence"
            element={
              <ProtectedRoute requiredPermissions={["PRESENCE_VIEW", "PRESENCE_MANAGE"]}>
                <Presence />
              </ProtectedRoute>
            }
          />
          <Route
            path="/vouchers"
            element={
              <ProtectedRoute requiredPermissions={["VOUCHER_VIEW", "VOUCHER_CREATE", "VOUCHER_MANAGE"]}>
                <Vouchers />
              </ProtectedRoute>
            }
          />
          <Route
            path="/redeem"
            element={
              <ProtectedRoute requiredPermissions={["VOUCHER_REDEEM"]}>
                <VoucherRedemption />
              </ProtectedRoute>
            }
          />
          <Route
            path="/employees"
            element={
              <ProtectedRoute requireAdmin>
                <Employees />
              </ProtectedRoute>
            }
          />
          <Route
            path="/audit-logs"
            element={
              <ProtectedRoute requiredPermissions={["AUDIT_LOG_VIEW"]}>
                <AuditLogs />
              </ProtectedRoute>
            }
          />
          <Route
            path="/settings"
            element={
              <ProtectedRoute requiredPermissions={["CAFE_CONFIG_VIEW", "CAFE_CONFIG_MANAGE"]}>
                <Settings />
              </ProtectedRoute>
            }
          />
          <Route
            path="/benefits"
            element={
              <ProtectedRoute requiredPermissions={["CAFE_CONFIG_VIEW", "CAFE_CONFIG_MANAGE"]}>
                <Benefits />
              </ProtectedRoute>
            }
          />
        </Route>

        <Route path="*" element={<DefaultRedirect />} />
      </Routes>
    </Suspense>
  );
}
