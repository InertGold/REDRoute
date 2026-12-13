import React, { useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  Database,
  Download,
  FileSpreadsheet,
  FileText,
  RefreshCw,
} from "lucide-react";
import type { AuditLogRecord } from "../types";
import {
  exportLogsAsCsv,
  exportLogsAsTxt,
  formatLocalTimestamp,
  parseRouteJson,
  parseViolationsJson,
} from "../utils/exportLogs";

export interface AuditLogWindowProps {
  logs: AuditLogRecord[];
  loading?: boolean;
  onRefreshLogs?: () => void;
}

const ACTION_BADGE_STYLES: Record<string, string> = {
  APPROVED:
    "border-emerald-500/45 bg-emerald-950/50 text-emerald-200",
  REVISED_AND_APPROVED:
    "border-cyan-500/45 bg-cyan-950/50 text-cyan-200",
  REJECTED:
    "border-slate-600/60 bg-slate-800/70 text-slate-300",
  INVALID_INPUT:
    "border-red-500/55 bg-red-950/60 text-red-200",
  API_FALLBACK:
    "border-amber-500/55 bg-amber-950/55 text-amber-200",
  HYBRID_PLUS_BASELINE:
    "border-orange-500/55 bg-orange-950/55 text-orange-200",
};

const MODE_BADGE_STYLES: Record<string, string> = {
  HYBRID: "border-blue-500/40 bg-blue-950/45 text-blue-200",
  HYBRID_PLUS_BASELINE:
    "border-orange-500/45 bg-orange-950/45 text-orange-200",
};

export const AuditLogWindow: React.FC<AuditLogWindowProps> = ({
  logs,
  loading = false,
  onRefreshLogs,
}) => {
  const [isExpanded, setIsExpanded] = useState<boolean>(true);
  const hasLogs = logs.length > 0;
  const latestLog = hasLogs ? logs[0] : null;

  return (
    <section
      aria-label="Mission Audit Log Dock"
      className="rounded-md border border-[#1B263B] bg-[#0B111C]"
    >
      {/* Header + Export Actions + Collapse Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1B263B] bg-[#0D1523] px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <Database className="h-4 w-4 text-cyan-400" />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold tracking-tight text-slate-100">
                Mission Audit Log Dock
              </h2>
              <span className="rounded border border-[#24344E] bg-[#080E18] px-2 py-0.5 font-mono text-[10px] text-slate-300 tabular-nums">
                {logs.length} SQLite {logs.length === 1 ? "entry" : "entries"}
              </span>
              {!isExpanded && latestLog && (
                <span className="hidden rounded border border-[#1F314C] bg-[#09111E] px-2 py-0.5 font-mono text-[10px] text-slate-400 sm:inline-block">
                  Latest: {latestLog.incident_id} · {latestLog.operator_action}
                </span>
              )}
            </div>
            <p className="font-mono text-[10px] text-slate-400">
              Persisted in <code className="text-slate-300">red_route_logs.db</code>{" "}
              · Zero credentials stored or exported
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onRefreshLogs && (
            <button
              type="button"
              disabled={loading}
              onClick={onRefreshLogs}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-[#2B3D5B] bg-[#0A1220] px-2.5 py-1.5 font-mono text-[11px] font-medium text-slate-200 transition-colors hover:border-cyan-400/50 hover:bg-[#132038] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3 w-3 ${loading ? "animate-spin" : ""}`}
              />
              <span>Refresh</span>
            </button>
          )}

          <button
            type="button"
            disabled={!hasLogs}
            onClick={() => exportLogsAsTxt(logs)}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-[#2B3D5B] bg-[#0E1624] px-3 py-1.5 font-mono text-[11px] font-semibold text-slate-100 transition-colors hover:border-blue-400/60 hover:bg-[#162238] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <FileText className="h-3.5 w-3.5 text-blue-400" />
            <span>Export .txt</span>
            <Download className="h-3 w-3 text-slate-400" />
          </button>

          <button
            type="button"
            disabled={!hasLogs}
            onClick={() => exportLogsAsCsv(logs)}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-[#2B3D5B] bg-[#0E1624] px-3 py-1.5 font-mono text-[11px] font-semibold text-slate-100 transition-colors hover:border-emerald-400/60 hover:bg-[#162238] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-400" />
            <span>Export .csv</span>
            <Download className="h-3 w-3 text-slate-400" />
          </button>

          <button
            type="button"
            aria-expanded={isExpanded}
            onClick={() => setIsExpanded((prev) => !prev)}
            className="inline-flex cursor-pointer items-center gap-1 rounded border border-[#2B3D5B] bg-[#0A1220] px-2.5 py-1.5 font-mono text-[11px] font-semibold text-slate-200 transition-colors hover:border-cyan-400/50 hover:bg-[#132038] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
          >
            {isExpanded ? (
              <>
                <ChevronDown className="h-3.5 w-3.5 text-slate-300" />
                <span>Collapse</span>
              </>
            ) : (
              <>
                <ChevronUp className="h-3.5 w-3.5 text-cyan-400" />
                <span>Expand</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Collapsible Scrollable SQLite Audit Log Table */}
      {isExpanded && (
        <div className="tactical-scroll max-h-[280px] overflow-auto">
          {!hasLogs ? (
            <div className="px-4 py-6 text-center font-mono text-xs text-slate-400">
              {loading
                ? "Loading persisted SQLite mission records..."
                : "No mission audit entries recorded yet. Process a field report or run manual dispatch to populate logs."}
            </div>
          ) : (
            <table className="min-w-full border-collapse text-left font-mono text-[11px]">
              <thead className="sticky top-0 z-10 border-b border-[#1B263B] bg-[#080E18] text-[10px] uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="whitespace-nowrap px-3.5 py-2.5 font-semibold">
                    Timestamp
                  </th>
                  <th className="whitespace-nowrap px-3 py-2.5 font-semibold">
                    Incident
                  </th>
                  <th className="whitespace-nowrap px-3 py-2.5 font-semibold">
                    Operator Action
                  </th>
                  <th className="whitespace-nowrap px-3 py-2.5 font-semibold">
                    Mode
                  </th>
                  <th className="whitespace-nowrap px-3 py-2.5 font-semibold">
                    Asset
                  </th>
                  <th className="whitespace-nowrap px-3 py-2.5 font-semibold">
                    Route Path
                  </th>
                  <th className="whitespace-nowrap px-3 py-2.5 text-right font-semibold">
                    Time
                  </th>
                  <th className="whitespace-nowrap px-3 py-2.5 font-semibold">
                    Baseline Violations
                  </th>
                  <th className="whitespace-nowrap px-3 py-2.5 text-right font-semibold">
                    Latencies
                  </th>
                  <th className="whitespace-nowrap px-3 py-2.5 text-right font-semibold">
                    Cost (Actual / Est)
                  </th>
                  <th className="whitespace-nowrap px-3.5 py-2.5 text-right font-semibold">
                    Retries
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#151F31] text-slate-200">
                {logs.map((log) => {
                  const parsedRoute = parseRouteJson(log.final_route_json);
                  const parsedViolations = parseViolationsJson(
                    log.baseline_violations_json,
                  );
                  const hasValidRoute =
                    parsedRoute !== null && parsedRoute.length > 0;
                  const isRejectedOrInvalid =
                    log.operator_action === "REJECTED" ||
                    log.operator_action === "INVALID_INPUT";

                  const actionBadgeClass =
                    ACTION_BADGE_STYLES[log.operator_action] ??
                    "border-[#2B3D5B] bg-[#0E1624] text-slate-200";
                  const modeBadgeClass =
                    MODE_BADGE_STYLES[log.routing_mode] ??
                    "border-[#2B3D5B] bg-[#0E1624] text-slate-300";

                  return (
                    <tr
                      key={log.id}
                      className="transition-colors hover:bg-[#0E1727]"
                    >
                      <td className="whitespace-nowrap px-3.5 py-2 text-slate-300 tabular-nums">
                        {formatLocalTimestamp(log.timestamp)}
                      </td>

                      <td className="whitespace-nowrap px-3 py-2 font-semibold text-slate-100">
                        {log.incident_id}
                      </td>

                      <td className="whitespace-nowrap px-3 py-2">
                        <span
                          className={`inline-block rounded border px-1.5 py-0.5 text-[10px] font-semibold ${actionBadgeClass}`}
                        >
                          {log.operator_action}
                        </span>
                      </td>

                      <td className="whitespace-nowrap px-3 py-2">
                        <span
                          className={`inline-block rounded border px-1.5 py-0.5 text-[10px] font-semibold ${modeBadgeClass}`}
                        >
                          {log.routing_mode}
                        </span>
                      </td>

                      <td className="whitespace-nowrap px-3 py-2 uppercase text-slate-300">
                        {log.asset_type ?? "—"}
                      </td>

                      <td className="max-w-[260px] px-3 py-2">
                        {hasValidRoute ? (
                          <span
                            className="block truncate text-blue-200"
                            title={parsedRoute.join(" → ")}
                          >
                            {parsedRoute.join(" → ")}
                          </span>
                        ) : (
                          <span
                            className={`inline-block rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                              isRejectedOrInvalid
                                ? "border-[#24344E] bg-[#0A111D] text-slate-400"
                                : "border-red-500/50 bg-red-950/60 text-red-200"
                            }`}
                          >
                            NO FEASIBLE ROUTE
                          </span>
                        )}
                      </td>

                      <td className="whitespace-nowrap px-3 py-2 text-right text-slate-100 tabular-nums">
                        {log.total_time_mins !== null
                          ? `${log.total_time_mins}m`
                          : "—"}
                      </td>

                      <td className="px-3 py-2">
                        {parsedViolations.length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                            {parsedViolations.map((v, i) => (
                              <span
                                key={`${v}-${i}`}
                                className="rounded border border-red-500/50 bg-red-950/55 px-1.5 py-0.5 text-[9px] font-semibold text-red-200"
                              >
                                {v}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="text-slate-500">
                            {log.routing_mode === "HYBRID_PLUS_BASELINE"
                              ? "0 violations"
                              : "—"}
                          </span>
                        )}
                      </td>

                      <td className="whitespace-nowrap px-3 py-2 text-right text-slate-300 tabular-nums">
                        <span>{log.extraction_latency_s.toFixed(2)}s</span>
                        <span className="text-slate-500"> / </span>
                        <span className="text-cyan-300">
                          {log.compute_latency_ms.toFixed(2)}ms
                        </span>
                      </td>

                      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                        <span className="text-emerald-300">
                          ${log.actual_cost_usd.toFixed(2)}
                        </span>
                        <span className="text-slate-500"> / </span>
                        <span className="text-slate-400">
                          ${log.estimated_commercial_cost_usd.toFixed(6)}
                        </span>
                      </td>

                      <td
                        className={`whitespace-nowrap px-3.5 py-2 text-right font-semibold tabular-nums ${
                          log.retries_attempted > 0
                            ? "text-amber-300"
                            : "text-slate-400"
                        }`}
                      >
                        {log.retries_attempted}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      )}
    </section>
  );
};
