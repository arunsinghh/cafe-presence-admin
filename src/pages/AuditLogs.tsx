import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, RefreshCw, Terminal } from "lucide-react";

import api, { apiMessage, unwrapData } from "../services/api";
import type { AuditLog } from "../types";
import Loading from "../components/Loading";
import SearchInput from "../components/SearchInput";
import ErrorBanner from "../components/ErrorBanner";
import { formatDate, prettyAction } from "../lib/format";

const AUDIT_PAGE_SIZE = 25;

export default function AuditLogs() {
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [totalLogs, setTotalLogs] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [action, setAction] = useState("ALL");
  const [employee, setEmployee] = useState("");
  const [expanded, setExpanded] = useState<number | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const isInitialRef = useRef(true);

  const load = useCallback(async (targetPage = page, targetAction = action) => {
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
      params.set("limit", String(AUDIT_PAGE_SIZE));
      params.set("offset", String(targetPage * AUDIT_PAGE_SIZE));
      if (targetAction !== "ALL") {
        params.set("action", targetAction);
      }

      const response = await api.get(`/employees/audit-logs?${params.toString()}`, {
        signal: controller.signal
      });
      if (controller.signal.aborted) return;

      const rawData = response.data as { pagination?: { total?: number; hasMore?: boolean } };
      const resData = unwrapData<{ logs?: AuditLog[]; pagination?: { total?: number; hasMore?: boolean } } | AuditLog[]>(response);
      const auditList = Array.isArray(resData) ? resData : (resData?.logs ?? []);
      const paginationInfo = !Array.isArray(resData) && resData?.pagination ? resData.pagination : rawData?.pagination;

      setLogs(auditList);
      setTotalLogs(paginationInfo?.total ?? auditList.length);
      setHasMore(Boolean(paginationInfo?.hasMore));
    } catch (requestError: any) {
      if (requestError?.name === "CanceledError" || requestError?.code === "ERR_CANCELED") {
        return;
      }
      setError(apiMessage(requestError, "Unable to load audit logs."));
    } finally {
      if (!controller.signal.aborted) {
        isInitialRef.current = false;
        setLoading(false);
      }
    }
  }, [page, action]);

  useEffect(() => {
    void load(page, action);
    return () => {
      abortRef.current?.abort();
    };
  }, [page, action]);

  const actions = useMemo(
    () => Array.from(new Set(logs.map((log) => log.action))).sort(),
    [logs]
  );

  const filtered = useMemo(() => {
    const q = employee.trim().toLowerCase();
    return logs.filter((log) => {
      const actionMatches = action === "ALL" || log.action === action;
      const employeeMatches =
        !q ||
        String(log.employeeId) === q ||
        log.employee?.name?.toLowerCase().includes(q);

      return actionMatches && employeeMatches;
    });
  }, [logs, action, employee]);

  const actionClass = (value: string) => {
    if (value.includes("REVOKE") || value.includes("DELETE")) {
      return "text-accent-red";
    }
    if (value.includes("APPROVE") || value.includes("CREATE")) {
      return "text-accent-green";
    }
    if (value.includes("UPDATE")) {
      return "text-accent-blue";
    }
    return "text-text-secondary";
  };

  if (loading) {
    return <Loading label="Loading audit trail" />;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.3em] text-accent-gold">
            Security / Forensics
          </p>

          <h1 className="page-title">Audit Logs</h1>

          <p className="mt-2 muted">
            Terminal-style trail of sensitive employee actions.
          </p>
        </div>

        <button type="button" onClick={() => void load(page, action)} className="ghost-button">
          <RefreshCw size={16} />
          Refresh
        </button>
      </div>

      <ErrorBanner message={error} />

      <div className="premium-card p-4">
        <div className="grid gap-3 md:grid-cols-2">
          <SearchInput
            placeholder="Employee name or ID"
            value={employee}
            onChangeValue={setEmployee}
          />

          <select
            className="premium-input font-mono"
            value={action}
            onChange={(event) => {
              setAction(event.target.value);
              setPage(0);
            }}
          >
            <option value="ALL">ALL ACTIONS</option>
            {actions.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="premium-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-left font-mono text-xs">
            <thead className="border-b border-border bg-background text-[10px] uppercase tracking-wider text-text-secondary">
              <tr>
                <th className="w-10 px-3 py-3" />
                <th className="px-3 py-3">Timestamp</th>
                <th className="px-3 py-3">Employee</th>
                <th className="px-3 py-3">Action</th>
                <th className="px-3 py-3">Entity</th>
                <th className="px-3 py-3">Entity ID</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-border">
              {filtered.map((log) => (
                <Fragment key={log.id}>
                  <tr
                    onClick={() => setExpanded(expanded === log.id ? null : log.id)}
                    className="cursor-pointer transition hover:bg-surface-hover"
                  >
                    <td className="px-3 py-3 text-text-secondary">
                      {expanded === log.id ? (
                        <ChevronDown size={15} />
                      ) : (
                        <ChevronRight size={15} />
                      )}
                    </td>
                    <td className="px-3 py-3 text-text-secondary">
                      {formatDate(log.createdAt)}
                    </td>
                    <td className="px-3 py-3">
                      {log.employee?.name || `EMP#${log.employeeId}`}
                    </td>
                    <td className={`px-3 py-3 font-semibold ${actionClass(log.action)}`}>
                      {prettyAction(log.action)}
                    </td>
                    <td className="px-3 py-3 text-text-secondary">
                      {log.entityType || "—"}
                    </td>
                    <td className="px-3 py-3 text-accent-gold">
                      {log.entityId || "—"}
                    </td>
                  </tr>

                  {expanded === log.id && (
                    <tr className="bg-background">
                      <td colSpan={6} className="p-4">
                        <div className="rounded-input border border-border bg-[#09090c] p-4">
                          <div className="mb-2 flex items-center gap-2 text-accent-green">
                            <Terminal size={14} />
                            <span>METADATA</span>
                          </div>

                          <pre className="overflow-auto whitespace-pre-wrap text-[11px] leading-5 text-text-secondary">
                            {JSON.stringify(log.details ?? {}, null, 2)}
                          </pre>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>

          {filtered.length === 0 && (
            <div className="p-10 text-center text-sm text-text-secondary">
              No audit records are available.
            </div>
          )}
        </div>

        {(page > 0 || hasMore) && (
          <div className="flex items-center justify-between border-t border-border bg-background/40 px-4 py-3 text-xs">
            <span className="font-mono text-text-secondary">
              {totalLogs > 0
                ? `${page * AUDIT_PAGE_SIZE + 1}–${Math.min((page + 1) * AUDIT_PAGE_SIZE, totalLogs)} of ${totalLogs}`
                : "0 records"}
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
