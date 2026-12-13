import type { AuditLogRecord } from "../types";

export function parseRouteJson(raw: string): string[] | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      Array.isArray(parsed) &&
      parsed.every((item) => typeof item === "string")
    ) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function parseViolationsJson(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.map((item) => String(item));
    }
    return [];
  } catch {
    return [];
  }
}

export function formatLocalTimestamp(isoTimestamp: string): string {
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) {
    return isoTimestamp;
  }
  return date.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function buildExportTimestampSlug(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
}

function triggerBlobDownload(
  content: string,
  mimeType: string,
  filename: string,
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}

/**
 * Escape a field strictly according to RFC-4180:
 * enclose in double quotes if it contains a comma, double quote, CR, or LF,
 * and escape embedded double quotes by doubling them.
 */
export function escapeCsvField(
  value: string | number | null | undefined,
): string {
  if (value === null || value === undefined) {
    return "";
  }
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildMissionAuditTxt(logs: AuditLogRecord[]): string {
  const header = [
    "RED ROUTE — MISSION AUDIT LOG REPORT",
    `Generated (Local): ${new Date().toLocaleString()}`,
    `Total Records: ${logs.length}`,
    "================================================================================",
  ];

  const blocks = logs.map((log) => {
    const route = parseRouteJson(log.final_route_json);
    const violations = parseViolationsJson(log.baseline_violations_json);
    const routeText =
      route && route.length > 0 ? route.join(" -> ") : "NO FEASIBLE ROUTE";
    const timeText =
      log.total_time_mins !== null ? `${log.total_time_mins} mins` : "N/A";
    const violationText =
      violations.length > 0 ? violations.join(", ") : "None";

    return [
      `[#${log.id}] ${log.incident_id} | ${formatLocalTimestamp(log.timestamp)}`,
      `Action: ${log.operator_action} | Routing Mode: ${log.routing_mode}`,
      `Asset: ${log.asset_type ?? "N/A"} | Corridor: ${log.start_node ?? "N/A"} -> ${log.target_node ?? "N/A"}`,
      `Route: ${routeText} | Total Time: ${timeText}`,
      `Baseline Violations: ${violationText}`,
      `Telemetry: Agnes=${log.extraction_latency_s.toFixed(3)}s | Dijkstra=${log.compute_latency_ms.toFixed(3)}ms | Actual=$${log.actual_cost_usd.toFixed(2)} | EstComm=$${log.estimated_commercial_cost_usd.toFixed(6)} | Retries=${log.retries_attempted}`,
      `Transcript: ${log.raw_transcript.replace(/\r?\n/g, " ")}`,
      "--------------------------------------------------------------------------------",
    ].join("\n");
  });

  return [...header, ...blocks].join("\n");
}

export function buildMissionAuditCsv(logs: AuditLogRecord[]): string {
  const headers = [
    "id",
    "timestamp_local",
    "timestamp_utc",
    "incident_id",
    "operator_action",
    "routing_mode",
    "asset_type",
    "start_node",
    "target_node",
    "route_path",
    "total_time_mins",
    "baseline_violations",
    "extraction_latency_s",
    "compute_latency_ms",
    "actual_cost_usd",
    "estimated_commercial_cost_usd",
    "retries_attempted",
    "raw_transcript",
    "ai_extracted_json",
  ];

  const lines: string[] = [headers.map(escapeCsvField).join(",")];

  for (const log of logs) {
    const route = parseRouteJson(log.final_route_json);
    const violations = parseViolationsJson(log.baseline_violations_json);
    const routeCell =
      route && route.length > 0 ? route.join(" -> ") : "NO FEASIBLE ROUTE";
    const violationsCell =
      violations.length > 0 ? violations.join("; ") : "None";

    const row = [
      log.id,
      formatLocalTimestamp(log.timestamp),
      log.timestamp,
      log.incident_id,
      log.operator_action,
      log.routing_mode,
      log.asset_type ?? "",
      log.start_node ?? "",
      log.target_node ?? "",
      routeCell,
      log.total_time_mins !== null ? log.total_time_mins : "",
      violationsCell,
      log.extraction_latency_s.toFixed(3),
      log.compute_latency_ms.toFixed(3),
      log.actual_cost_usd.toFixed(6),
      log.estimated_commercial_cost_usd.toFixed(6),
      log.retries_attempted,
      log.raw_transcript,
      log.ai_extracted_json,
    ];

    lines.push(row.map(escapeCsvField).join(","));
  }

  return lines.join("\r\n");
}

export function exportLogsAsTxt(logs: AuditLogRecord[]): void {
  const content = buildMissionAuditTxt(logs);
  triggerBlobDownload(
    content,
    "text/plain;charset=utf-8",
    `red-route-audit-${buildExportTimestampSlug()}.txt`,
  );
}

export function exportLogsAsCsv(logs: AuditLogRecord[]): void {
  const content = buildMissionAuditCsv(logs);
  triggerBlobDownload(
    content,
    "text/csv;charset=utf-8",
    `red-route-audit-${buildExportTimestampSlug()}.csv`,
  );
}
