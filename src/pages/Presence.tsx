import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, MapPinCheck, RefreshCw } from "lucide-react";

import api, { apiMessage, unwrapData } from "../services/api";
import type { PresenceLog } from "../types";

import StatusBadge from "../components/StatusBadge";
import Loading from "../components/Loading";
import SearchInput from "../components/SearchInput";
import ErrorBanner from "../components/ErrorBanner";
import { formatDate } from "../lib/format";

const PRESENCE_PAGE_SIZE = 25;

export default function Presence() {
  const [logs, setLogs] = useState<PresenceLog[]>([]);
  const [totalLogs, setTotalLogs] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [result, setResult] = useState("ALL");
  const [method, setMethod] = useState("ALL");
  const [customer, setCustomer] = useState("");

  const abortRef = useRef<AbortController | null>(null);
  const isInitialRef = useRef(true);

  const load = useCallback(async (targetPage = page, targetResult = result) => {
    if (abortRef.current) {
      abortRef.current.abort();
    }
    const controller = new AbortController();
    abortRef.current = controller;

    if (isInitialRef.current) {
      setLoading(true);
    }
    setError("");

    try {
      const params = new URLSearchParams();
      params.set("limit", String(PRESENCE_PAGE_SIZE));
      params.set("offset", String(targetPage * PRESENCE_PAGE_SIZE));
      if (targetResult !== "ALL") {
        params.set("result", targetResult);
      }

      const response = await api.get(`/presence/logs?${params.toString()}`, {
        signal: controller.signal
      });
      if (controller.signal.aborted) return;

      const rawData = response.data as { pagination?: { total?: number; hasMore?: boolean } };
      const resData = unwrapData<{ logs?: PresenceLog[]; pagination?: { total?: number; hasMore?: boolean } } | PresenceLog[]>(response);
      const logList = Array.isArray(resData) ? resData : (resData?.logs ?? []);
      const paginationInfo = !Array.isArray(resData) && resData?.pagination ? resData.pagination : rawData?.pagination;

      setLogs(logList);
      setTotalLogs(paginationInfo?.total ?? logList.length);
      setHasMore(Boolean(paginationInfo?.hasMore));
    } catch (requestError: any) {
      if (requestError?.name === "CanceledError" || requestError?.code === "ERR_CANCELED") {
        return;
      }
      setError(apiMessage(requestError));
    } finally {
      if (!controller.signal.aborted) {
        isInitialRef.current = false;
        setLoading(false);
      }
    }
  }, [page, result]);

  useEffect(() => {
    void load(page, result);
    return () => {
      abortRef.current?.abort();
    };
  }, [page, result]);

  const filtered = useMemo(() => {
    const q = customer.trim().toLowerCase();
    return logs.filter((log) => {
      const resultMatches = result === "ALL" || log.result === result;
      const methodMatches = method === "ALL" || log.method === method;
      const customerMatches =
        !q ||
        String(log.customerId) === q ||
        log.customer?.name?.toLowerCase().includes(q);

      return resultMatches && methodMatches && customerMatches;
    });
  }, [logs, result, method, customer]);

  if (loading) {
    return <Loading label="Loading GPS presence logs..." />;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.3em] text-accent-gold">
            Presence / Verification
          </p>

          <h1 className="page-title">Presence Logs</h1>

          <p className="mt-2 muted">
            GPS-verified member presence events within the authorized 50-meter cafe radius.
          </p>
        </div>

        <div className="flex gap-2">
          <button type="button" onClick={() => void load(page, result)} className="ghost-button">
            <RefreshCw size={16} />
            Refresh
          </button>
        </div>
      </div>

      <ErrorBanner message={error} />

      <div className="premium-card p-4">
        <div className="grid gap-3 md:grid-cols-3">
          <SearchInput
            placeholder="Customer name or ID"
            value={customer}
            onChangeValue={setCustomer}
          />

          <select
            className="premium-input"
            value={method}
            onChange={(event) => setMethod(event.target.value)}
          >
            <option value="ALL">All verification methods</option>
            <option value="GPS">GPS Only</option>
            <option value="LOCATION">Location</option>
          </select>

          <select
            className="premium-input"
            value={result}
            onChange={(event) => {
              setResult(event.target.value);
              setPage(0);
            }}
          >
            <option value="ALL">All results</option>
            <option value="SUCCESS">Success (Within 50m)</option>
            <option value="FAILED">Failed</option>
            <option value="REJECTED">Rejected (Outside 50m)</option>
          </select>
        </div>
      </div>

      <div className="premium-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-left text-sm">
            <thead className="border-b border-border bg-background">
              <tr className="text-[10px] uppercase tracking-wider text-text-secondary">
                <th className="px-4 py-3">Timestamp</th>
                <th className="px-4 py-3">Customer</th>
                <th className="px-4 py-3">Device</th>
                <th className="px-4 py-3">Method</th>
                <th className="px-4 py-3">Distance</th>
                <th className="px-4 py-3">Accuracy</th>
                <th className="px-4 py-3">Purpose</th>
                <th className="px-4 py-3">Result</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-border">
              {filtered.map((log) => (
                <tr key={log.id} className="transition hover:bg-surface-hover">
                  <td className="px-4 py-3 font-mono text-[11px] text-text-secondary">
                    {formatDate(log.timestamp)}
                  </td>

                  <td className="px-4 py-3">
                    <p className="font-medium">
                      {log.customer?.name || `Customer #${log.customerId}`}
                    </p>
                    <p className="font-mono text-[10px] text-text-secondary">
                      #{log.customerId} {log.customer?.phone ? `· ${log.customer.phone}` : ""}
                    </p>
                  </td>

                  <td className="px-4 py-3 font-mono text-xs">
                    {log.device?.deviceId ? (
                      <span className="text-text-secondary">
                        {log.device.deviceId.substring(0, 12)}…
                      </span>
                    ) : (
                      `#${log.deviceId}`
                    )}
                  </td>

                  <td className="px-4 py-3">
                    <span className="inline-flex items-center gap-1 font-mono text-xs text-accent-gold">
                      <MapPinCheck size={13} />
                      {log.method}
                    </span>
                  </td>

                  <td className="px-4 py-3 font-mono text-xs">
                    {log.distanceMeters != null ? (
                      <span
                        className={
                          log.distanceMeters <= 50
                            ? "text-accent-green font-semibold"
                            : "text-accent-red"
                        }
                      >
                        {Math.round(log.distanceMeters)} m
                      </span>
                    ) : (
                      "—"
                    )}
                  </td>

                  <td className="px-4 py-3 font-mono text-xs text-text-secondary">
                    {log.accuracy != null ? `±${Math.round(log.accuracy)} m` : "—"}
                  </td>

                  <td className="px-4 py-3 font-mono text-xs text-text-secondary">
                    {log.purpose || "CAFE_PRESENCE"}
                  </td>

                  <td className="px-4 py-3">
                    <StatusBadge value={log.result} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {filtered.length === 0 && (
            <div className="p-10 text-center text-sm text-text-secondary">
              No presence logs match the filters.
            </div>
          )}
        </div>

        {(page > 0 || hasMore) && (
          <div className="flex items-center justify-between border-t border-border bg-background/40 px-4 py-3 text-xs">
            <span className="font-mono text-text-secondary">
              {totalLogs > 0
                ? `${page * PRESENCE_PAGE_SIZE + 1}–${Math.min((page + 1) * PRESENCE_PAGE_SIZE, totalLogs)} of ${totalLogs}`
                : "0 logs"}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page === 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
                className="ghost-button py-1 px-2.5 text-xs disabled:opacity-30"
              >
                <ChevronLeft size={14} />
                Previous
              </button>
              <button
                type="button"
                disabled={!hasMore}
                onClick={() => setPage((p) => p + 1)}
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
