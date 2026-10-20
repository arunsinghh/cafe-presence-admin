import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertCircle,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  Coffee,
  Filter,
  Flame,
  HelpCircle,
  RefreshCw,
  Search,
  Sparkles,
  TrendingUp,
  UserCheck,
  Users,
  Utensils
} from "lucide-react";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend
} from "recharts";

import { analyticsAPI, apiMessage } from "../services/api";
import { useAuthStore } from "../store/auth.store";
import { hasPermission } from "../lib/permissions";
import { formatDate } from "../lib/format";
import type {
  CustomerInsightRow,
  CustomerInsightSummary,
  HourlyActivityItem,
  InsightCategory,
  InsightSegment
} from "../types";
import ErrorBanner from "./ErrorBanner";
import Loading from "./Loading";
import StatusBadge from "./StatusBadge";

type DateRangePreset = "TODAY" | "7_DAYS" | "30_DAYS" | "CUSTOM";

export default function CustomerInsights() {
  const me = useAuthStore((state) => state.employee);
  const canViewContacts = hasPermission(me, ["CUSTOMER_VIEW", "CUSTOMER_MANAGE"]);

  // Filter states
  const [datePreset, setDatePreset] = useState<DateRangePreset>("7_DAYS");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [segment, setSegment] = useState<InsightSegment>("ALL");
  const [category, setCategory] = useState<InsightCategory>("ALL");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const pageSize = 20;

  // Data states
  const [summary, setSummary] = useState<CustomerInsightSummary | null>(null);
  const [hourlyActivity, setHourlyActivity] = useState<HourlyActivityItem[]>([]);
  const [customers, setCustomers] = useState<CustomerInsightRow[]>([]);
  const [pagination, setPagination] = useState({
    total: 0,
    page: 1,
    limit: 20,
    totalPages: 1,
    hasMore: false
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const searchReqIdRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  // Compute calculated date range for backend request
  const computedDateRange = useMemo(() => {
    const now = new Date();
    // Use ISO date strings
    const todayStr = now.toISOString().slice(0, 10);

    if (datePreset === "TODAY") {
      return { from: todayStr, to: todayStr, label: "Today" };
    }
    if (datePreset === "7_DAYS") {
      const past7 = new Date(now.getTime() - 6 * 24 * 60 * 60 * 1000);
      return { from: past7.toISOString().slice(0, 10), to: todayStr, label: "Last 7 Days" };
    }
    if (datePreset === "30_DAYS") {
      const past30 = new Date(now.getTime() - 29 * 24 * 60 * 60 * 1000);
      return { from: past30.toISOString().slice(0, 10), to: todayStr, label: "Last 30 Days" };
    }
    // CUSTOM
    return {
      from: customFrom || undefined,
      to: customTo || undefined,
      label: customFrom && customTo ? `${customFrom} to ${customTo}` : "Custom Date Range"
    };
  }, [datePreset, customFrom, customTo]);

  const loadData = useCallback(async (
    targetPage = page,
    searchTerm = search,
    targetSegment = segment,
    targetCategory = category
  ) => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const reqId = ++searchReqIdRef.current;

    setLoading(true);
    setError("");

    try {
      const res = await analyticsAPI.getCustomerInsights({
        from: computedDateRange.from,
        to: computedDateRange.to,
        search: searchTerm,
        segment: targetSegment,
        category: targetCategory,
        page: targetPage,
        limit: pageSize,
        signal: controller.signal
      });

      if (searchReqIdRef.current !== reqId) return;

      if (res) {
        setSummary(res.summary);
        setHourlyActivity(res.hourlyActivity || []);
        setCustomers(res.customers || []);
        setPagination(res.pagination || {
          total: res.customers?.length || 0,
          page: targetPage,
          limit: pageSize,
          totalPages: 1,
          hasMore: false
        });
      }
    } catch (err: any) {
      if (err?.name === "CanceledError" || err?.code === "ERR_CANCELED") {
        return;
      }
      if (searchReqIdRef.current === reqId) {
        setError(apiMessage(err, "Failed to load customer insights."));
      }
    } finally {
      if (searchReqIdRef.current === reqId) {
        setLoading(false);
      }
    }
  }, [computedDateRange, page, search, segment, category]);

  // Debounced effect for search / filters
  useEffect(() => {
    const timer = setTimeout(() => {
      void loadData(1, search, segment, category);
      setPage(1);
    }, 300);

    return () => clearTimeout(timer);
  }, [search, segment, category, computedDateRange]);

  // Handle explicit page changes
  const handlePageChange = (newPage: number) => {
    setPage(newPage);
    void loadData(newPage, search, segment, category);
  };

  // Compute busiest hour from hourlyActivity
  const busiestHour = useMemo(() => {
    if (!hourlyActivity || hourlyActivity.length === 0) return null;
    let max = hourlyActivity[0];
    for (const h of hourlyActivity) {
      if (h.checkInCount > max.checkInCount) {
        max = h;
      }
    }
    return max.checkInCount > 0 ? max : null;
  }, [hourlyActivity]);

  return (
    <div className="space-y-6">
      {/* Date Range & Quick Preset Selector */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between premium-card p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-text-secondary flex items-center gap-1.5 mr-2">
            <Calendar size={14} className="text-accent-gold" />
            Date Range:
          </span>

          <button
            type="button"
            onClick={() => setDatePreset("TODAY")}
            className={`rounded-button px-3 py-1.5 text-xs font-semibold transition ${
              datePreset === "TODAY"
                ? "bg-accent-gold text-background shadow-sm"
                : "bg-surface hover:bg-surface-hover text-text-secondary"
            }`}
          >
            Today
          </button>

          <button
            type="button"
            onClick={() => setDatePreset("7_DAYS")}
            className={`rounded-button px-3 py-1.5 text-xs font-semibold transition ${
              datePreset === "7_DAYS"
                ? "bg-accent-gold text-background shadow-sm"
                : "bg-surface hover:bg-surface-hover text-text-secondary"
            }`}
          >
            Last 7 Days
          </button>

          <button
            type="button"
            onClick={() => setDatePreset("30_DAYS")}
            className={`rounded-button px-3 py-1.5 text-xs font-semibold transition ${
              datePreset === "30_DAYS"
                ? "bg-accent-gold text-background shadow-sm"
                : "bg-surface hover:bg-surface-hover text-text-secondary"
            }`}
          >
            Last 30 Days
          </button>

          <button
            type="button"
            onClick={() => setDatePreset("CUSTOM")}
            className={`rounded-button px-3 py-1.5 text-xs font-semibold transition ${
              datePreset === "CUSTOM"
                ? "bg-accent-gold text-background shadow-sm"
                : "bg-surface hover:bg-surface-hover text-text-secondary"
            }`}
          >
            Custom Range
          </button>
        </div>

        {datePreset === "CUSTOM" && (
          <div className="flex flex-wrap items-center gap-2 pt-2 lg:pt-0">
            <input
              type="date"
              value={customFrom}
              onChange={(e) => setCustomFrom(e.target.value)}
              className="premium-input text-xs py-1.5 px-2.5"
              placeholder="From"
            />
            <span className="text-xs text-text-secondary">to</span>
            <input
              type="date"
              value={customTo}
              onChange={(e) => setCustomTo(e.target.value)}
              className="premium-input text-xs py-1.5 px-2.5"
              placeholder="To"
            />
          </div>
        )}

        <div className="flex items-center gap-3">
          <span className="text-[11px] font-mono text-text-secondary">
            Timezone: <span className="text-accent-gold">Asia/Kolkata (IST)</span>
          </span>
          <button
            type="button"
            onClick={() => void loadData(page, search, segment, category)}
            className="ghost-button py-1.5 px-3 text-xs"
            title="Refresh analytics"
          >
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
            Refresh
          </button>
        </div>
      </div>

      <ErrorBanner message={error} />

      {/* KPI Summary Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="premium-card p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium uppercase tracking-wider text-text-secondary">
              Visitors in Range
            </span>
            <div className="rounded-xl border border-border bg-background p-2 text-accent-gold">
              <Users size={18} />
            </div>
          </div>
          <p className="mt-4 font-display text-2xl font-semibold text-text-primary">
            {summary?.uniqueVisitorsInRange ?? 0}
          </p>
          <p className="mt-1 text-xs text-text-secondary">
            {summary?.totalVisitsInRange ?? 0} total check-in events
          </p>
        </div>

        <div className="premium-card p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium uppercase tracking-wider text-text-secondary">
              Visited Today
            </span>
            <div className="rounded-xl border border-border bg-background p-2 text-accent-green">
              <UserCheck size={18} />
            </div>
          </div>
          <p className="mt-4 font-display text-2xl font-semibold text-text-primary">
            {summary?.visitorsToday ?? 0}
          </p>
          <p className="mt-1 text-xs text-text-secondary">
            Verified today at cafe
          </p>
        </div>

        <div className="premium-card p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium uppercase tracking-wider text-text-secondary">
              Daily Regulars
            </span>
            <div className="rounded-xl border border-border bg-background p-2 text-accent-gold">
              <Flame size={18} />
            </div>
          </div>
          <p className="mt-4 font-display text-2xl font-semibold text-text-primary">
            {summary?.dailyRegulars ?? 0}
          </p>
          <p className="mt-1 text-xs text-text-secondary">
            Visited all 7 of last 7 days
          </p>
        </div>

        <div className="premium-card p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium uppercase tracking-wider text-text-secondary">
              Busiest Hour
            </span>
            <div className="rounded-xl border border-border bg-background p-2 text-accent-blue">
              <Clock size={18} />
            </div>
          </div>
          <p className="mt-4 font-display text-xl font-semibold text-text-primary truncate">
            {busiestHour ? busiestHour.hourLabel : "—"}
          </p>
          <p className="mt-1 text-xs text-text-secondary">
            {busiestHour
              ? `${busiestHour.checkInCount} check-in${busiestHour.checkInCount === 1 ? "" : "s"} (${busiestHour.uniqueCustomers} unique)`
              : "No check-ins in range"}
          </p>
        </div>
      </div>

      {/* Hourly Visit Analytics Chart */}
      <div className="premium-card p-5">
        <div className="mb-5 flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
          <div>
            <div className="flex items-center gap-2">
              <Clock size={18} className="text-accent-gold" />
              <h2 className="font-display text-lg font-semibold text-text-primary">
                Hourly Visit Activity
              </h2>
            </div>
            <p className="text-xs text-text-secondary mt-0.5">
              Check-ins distributed across the 24-hour day ({computedDateRange.label}) · Cafe Local Time: Asia/Kolkata (IST)
            </p>
          </div>

          <div className="flex items-center gap-4 text-xs font-mono">
            <div className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-accent-gold" />
              <span className="text-text-secondary">Check-in Events</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-accent-blue" />
              <span className="text-text-secondary">Unique Members</span>
            </div>
          </div>
        </div>

        <div className="h-[260px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart
              data={hourlyActivity}
              margin={{ top: 10, right: 10, left: -20, bottom: 0 }}
            >
              <defs>
                <linearGradient id="checkInGold" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#E0B973" stopOpacity={0.35} />
                  <stop offset="100%" stopColor="#E0B973" stopOpacity={0.0} />
                </linearGradient>
                <linearGradient id="uniqueBlue" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#60A5FA" stopOpacity={0.25} />
                  <stop offset="100%" stopColor="#60A5FA" stopOpacity={0.0} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="#2A2A35" strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="hour"
                stroke="#6B7280"
                fontSize={11}
                tickLine={false}
                axisLine={{ stroke: "#2A2A35" }}
                tickFormatter={(hour: number) => {
                  if (hour === 0) return "12 AM";
                  if (hour === 6) return "6 AM";
                  if (hour === 12) return "12 PM";
                  if (hour === 18) return "6 PM";
                  if (hour === 23) return "11 PM";
                  return "";
                }}
              />
              <YAxis
                stroke="#6B7280"
                fontSize={11}
                tickLine={false}
                axisLine={{ stroke: "#2A2A35" }}
                allowDecimals={false}
              />
              <Tooltip
                content={({ active, payload }) => {
                  if (active && payload && payload.length) {
                    const data = payload[0].payload as HourlyActivityItem;
                    return (
                      <div className="rounded-input border border-border bg-surface p-2.5 shadow-xl text-xs space-y-1">
                        <p className="font-semibold text-text-primary">
                          {data.hourLabel} (IST)
                        </p>
                        <p className="text-accent-gold font-mono">
                          Check-in Events: <span className="font-bold">{data.checkInCount}</span>
                        </p>
                        <p className="text-accent-blue font-mono">
                          Unique Members: <span className="font-bold">{data.uniqueCustomers}</span>
                        </p>
                      </div>
                    );
                  }
                  return null;
                }}
              />
              <Area
                type="monotone"
                dataKey="checkInCount"
                name="Check-in Events"
                stroke="#E0B973"
                strokeWidth={2}
                fillOpacity={1}
                fill="url(#checkInGold)"
              />
              <Area
                type="monotone"
                dataKey="uniqueCustomers"
                name="Unique Members"
                stroke="#60A5FA"
                strokeWidth={1.5}
                fillOpacity={1}
                fill="url(#uniqueBlue)"
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Customer Filters Toolbar */}
      <div className="premium-card p-4 space-y-3">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          {/* Search Input */}
          <div className="relative flex-1">
            <Search
              size={16}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-text-secondary"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search customers by name, phone or email…"
              className="premium-input pl-9 text-xs"
            />
          </div>

          {/* Segment Filter */}
          <div className="w-full md:w-56">
            <select
              value={segment}
              onChange={(e) => setSegment(e.target.value as InsightSegment)}
              className="premium-input text-xs"
            >
              <option value="ALL">All Visit Habits</option>
              <option value="VISITED_TODAY">Visited Today</option>
              <option value="DAILY_REGULAR">Daily Regulars (7/7 days)</option>
              <option value="FREQUENT_WEEKLY">Frequent Weekly (4–6 days)</option>
              <option value="OCCASIONAL_WEEKLY">Occasional Weekly (1–3 days)</option>
              <option value="INACTIVE_7_DAYS">Inactive for 7+ Days</option>
            </select>
          </div>

          {/* Category Filter */}
          <div className="w-full md:w-52">
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as InsightCategory)}
              className="premium-input text-xs"
            >
              <option value="ALL">All Redemptions</option>
              <option value="FOOD">Food Category</option>
              <option value="DRINK">Drink Category</option>
              <option value="OTHER">Other Category</option>
              <option value="UNKNOWN">Unknown / No Redemptions</option>
            </select>
          </div>
        </div>

        {/* Active Filter Indicators */}
        <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] text-text-secondary">
          <span className="font-semibold uppercase tracking-wider text-[10px]">Active Filters:</span>
          <span className="rounded-input border border-border bg-background px-2 py-0.5 font-mono">
            Range: {computedDateRange.label}
          </span>
          {segment !== "ALL" && (
            <span className="rounded-input border border-accent-gold/40 bg-accent-gold/10 text-accent-gold px-2 py-0.5">
              Habit: {segment.replace(/_/g, " ")}
            </span>
          )}
          {category !== "ALL" && (
            <span className="rounded-input border border-accent-blue/40 bg-accent-blue/10 text-accent-blue px-2 py-0.5">
              Voucher Preference: {category}
            </span>
          )}
          {search && (
            <span className="rounded-input border border-border bg-background px-2 py-0.5">
              Search: "{search}"
            </span>
          )}
          {(segment !== "ALL" || category !== "ALL" || search) && (
            <button
              type="button"
              onClick={() => {
                setSegment("ALL");
                setCategory("ALL");
                setSearch("");
              }}
              className="text-text-secondary hover:text-text-primary underline ml-1"
            >
              Reset Filters
            </button>
          )}
        </div>
      </div>

      {/* Customer Analytics Table */}
      <div className="premium-card overflow-hidden">
        <div className="border-b border-border p-4 flex items-center justify-between">
          <div>
            <h3 className="font-display text-base font-semibold text-text-primary">
              Customer Analytics & Voucher Preferences
            </h3>
            <p className="text-xs text-text-secondary">
              Showing {customers.length} of {pagination.total} matching customer profiles
            </p>
          </div>

          <div className="text-xs text-text-secondary font-mono">
            Page {pagination.page} of {pagination.totalPages}
          </div>
        </div>

        {loading ? (
          <div className="p-12">
            <Loading label="Loading customer analytics…" />
          </div>
        ) : customers.length === 0 ? (
          <div className="p-12 text-center text-text-secondary">
            <Users size={32} className="mx-auto mb-3 opacity-40 text-accent-gold" />
            <p className="text-sm font-semibold text-text-primary">No customers found</p>
            <p className="text-xs text-text-secondary mt-1">
              Try adjusting your date range, habit segment, or search keywords.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border bg-background/50 font-mono text-[10px] uppercase text-text-secondary">
                <tr>
                  <th className="p-3.5 pl-5">Customer</th>
                  <th className="p-3.5">Contact</th>
                  <th className="p-3.5">Visit Habit (7 Days)</th>
                  <th className="p-3.5 text-center">Range Visits</th>
                  <th className="p-3.5">Last Visit</th>
                  <th className="p-3.5">Most Redeemed Category</th>
                  <th className="p-3.5 pr-5 text-right">Redemption Breakdown</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {customers.map((c) => {
                  return (
                    <tr
                      key={c.id}
                      className="transition hover:bg-surface-hover"
                    >
                      {/* Customer Info */}
                      <td className="p-3.5 pl-5">
                        <div className="font-semibold text-text-primary text-sm flex items-center gap-2">
                          {c.name}
                          {c.visitedToday && (
                            <span
                              title="Visited today"
                              className="inline-flex items-center px-1.5 py-0.2 rounded-full text-[9px] font-mono bg-accent-green/10 text-accent-green border border-accent-green/30"
                            >
                              Today
                            </span>
                          )}
                        </div>
                        {c.email && (
                          <div className="text-[11px] text-text-secondary truncate max-w-xs">
                            {c.email}
                          </div>
                        )}
                      </td>

                      {/* Contact Number */}
                      <td className="p-3.5 font-mono text-text-secondary">
                        {canViewContacts ? (
                          c.phone || "—"
                        ) : (
                          <span className="opacity-40 italic">Hidden (No Access)</span>
                        )}
                      </td>

                      {/* 7-Day Habit Segment */}
                      <td className="p-3.5">
                        <SegmentBadge
                          segment={c.segment}
                          visitDays={c.visitDaysLast7Days}
                        />
                      </td>

                      {/* Range Visits */}
                      <td className="p-3.5 text-center font-mono font-semibold text-text-primary">
                        {c.visitsInRange}
                      </td>

                      {/* Last Visit Timestamp */}
                      <td className="p-3.5 text-text-secondary font-mono text-[11px]">
                        {c.lastVisitAt ? formatDate(c.lastVisitAt) : "Never"}
                      </td>

                      {/* Most Redeemed Category Proxy */}
                      <td className="p-3.5">
                        <CategoryProxyBadge
                          category={c.mostRedeemedCategory}
                          topCount={c.topCategoryRedemptionCount}
                          totalCount={c.totalRedemptions}
                        />
                      </td>

                      {/* Redemptions breakdown */}
                      <td className="p-3.5 pr-5 text-right font-mono text-[11px]">
                        {c.totalRedemptions > 0 ? (
                          <div className="space-x-2">
                            {c.categoryBreakdown.FOOD > 0 && (
                              <span className="text-amber-400">
                                {c.categoryBreakdown.FOOD} Food
                              </span>
                            )}
                            {c.categoryBreakdown.DRINK > 0 && (
                              <span className="text-cyan-400">
                                {c.categoryBreakdown.DRINK} Drink
                              </span>
                            )}
                            {c.categoryBreakdown.OTHER > 0 && (
                              <span className="text-text-secondary">
                                {c.categoryBreakdown.OTHER} Other
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-text-secondary opacity-50 italic">
                            No redemptions
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination Footer */}
        {pagination.totalPages > 1 && (
          <div className="border-t border-border p-3.5 flex items-center justify-between bg-background/30 text-xs">
            <span className="text-text-secondary">
              Showing {(pagination.page - 1) * pagination.limit + 1} to{" "}
              {Math.min(pagination.page * pagination.limit, pagination.total)} of{" "}
              {pagination.total} records
            </span>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={pagination.page <= 1 || loading}
                onClick={() => handlePageChange(pagination.page - 1)}
                className="ghost-button py-1 px-2.5 text-xs disabled:opacity-30"
              >
                <ChevronLeft size={14} />
                Previous
              </button>

              <span className="font-mono text-xs px-2 text-text-primary">
                {pagination.page} / {pagination.totalPages}
              </span>

              <button
                type="button"
                disabled={pagination.page >= pagination.totalPages || loading}
                onClick={() => handlePageChange(pagination.page + 1)}
                className="ghost-button py-1 px-2.5 text-xs disabled:opacity-30"
              >
                Next
                <ChevronRight size={14} />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function SegmentBadge({
  segment,
  visitDays
}: {
  segment: "DAILY_REGULAR" | "FREQUENT_WEEKLY" | "OCCASIONAL_WEEKLY" | "INACTIVE_7_DAYS";
  visitDays: number;
}) {
  if (segment === "DAILY_REGULAR") {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-accent-gold/15 text-accent-gold border border-accent-gold/30">
        <Flame size={12} />
        Daily Regular ({visitDays}/7 days)
      </span>
    );
  }
  if (segment === "FREQUENT_WEEKLY") {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-accent-blue/15 text-accent-blue border border-accent-blue/30">
        <TrendingUp size={12} />
        Frequent ({visitDays}/7 days)
      </span>
    );
  }
  if (segment === "OCCASIONAL_WEEKLY") {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-surface border border-border text-text-secondary">
        Occasional ({visitDays}/7 days)
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-accent-red/10 text-accent-red border border-accent-red/20 opacity-80">
      Inactive (0/7 days)
    </span>
  );
}

function CategoryProxyBadge({
  category,
  topCount,
  totalCount
}: {
  category: "FOOD" | "DRINK" | "OTHER" | "UNKNOWN";
  topCount: number;
  totalCount: number;
}) {
  if (category === "FOOD") {
    return (
      <div className="flex items-center gap-2">
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-button text-[11px] font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30">
          <Utensils size={11} />
          Food
        </span>
        <span className="text-[10px] text-text-secondary font-mono">
          ({topCount} of {totalCount} redemptions)
        </span>
      </div>
    );
  }
  if (category === "DRINK") {
    return (
      <div className="flex items-center gap-2">
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-button text-[11px] font-semibold bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
          <Coffee size={11} />
          Drink
        </span>
        <span className="text-[10px] text-text-secondary font-mono">
          ({topCount} of {totalCount} redemptions)
        </span>
      </div>
    );
  }
  if (category === "OTHER") {
    return (
      <div className="flex items-center gap-2">
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-button text-[11px] font-semibold bg-surface border border-border text-text-secondary">
          <Sparkles size={11} />
          Other
        </span>
        <span className="text-[10px] text-text-secondary font-mono">
          ({topCount} of {totalCount} redemptions)
        </span>
      </div>
    );
  }
  return (
    <span className="text-text-secondary opacity-60 text-xs italic">
      No redemption history
    </span>
  );
}

