import React from "react";
import {
  Ban,
  Clock,
  Coins,
  Cpu,
  Gauge,
  RotateCw,
  Zap,
} from "lucide-react";
import type {
  BaselineRouteResponse,
  RouteResponse,
  Telemetry,
} from "../types";

export interface TelemetryStripProps {
  telemetry: Telemetry | null;
  hybridRoute: RouteResponse | null;
  baselineResult: BaselineRouteResponse | null;
  baselineEnabled: boolean;
  blockedCorridorsCount?: number;
  blockedNodesCount?: number;
}

const MANUAL_BASELINE_SECONDS = 180;

export const TelemetryStrip: React.FC<TelemetryStripProps> = ({
  telemetry,
  hybridRoute,
  baselineResult,
  baselineEnabled,
  blockedCorridorsCount = 0,
  blockedNodesCount = 0,
}) => {
  const agnesLatencyS = telemetry?.extraction_latency_s ?? null;
  const pyLatencyMs = hybridRoute?.compute_latency_ms ?? null;
  const promptTokens = telemetry?.prompt_tokens ?? 0;
  const completionTokens = telemetry?.completion_tokens ?? 0;
  const totalTokens = promptTokens + completionTokens;
  const tokenSource = telemetry?.token_source ?? null;

  const actualCostUsd = telemetry?.actual_cost_usd ?? 0;
  const estCommercialCostUsd = telemetry?.estimated_commercial_cost_usd ?? 0;
  const retriesAttempted = telemetry?.retries_attempted ?? 0;

  const totalPipelineSeconds =
    (agnesLatencyS ?? 0) + (pyLatencyMs !== null ? pyLatencyMs / 1000 : 0);

  let speedupHeadline = "—";
  let speedupSubtext = `vs ${MANUAL_BASELINE_SECONDS}s manual`;

  if (hybridRoute && totalPipelineSeconds > 0) {
    const ratio = MANUAL_BASELINE_SECONDS / totalPipelineSeconds;
    const saved = Math.max(0, MANUAL_BASELINE_SECONDS - totalPipelineSeconds);
    speedupHeadline =
      ratio >= 100 ? `${Math.round(ratio)}× faster` : `${ratio.toFixed(1)}× faster`;
    speedupSubtext = `${saved.toFixed(1)}s saved vs ${MANUAL_BASELINE_SECONDS}s`;
  } else if (agnesLatencyS !== null && agnesLatencyS > 0) {
    const ratio = MANUAL_BASELINE_SECONDS / agnesLatencyS;
    speedupHeadline =
      ratio >= 100 ? `~${Math.round(ratio)}×` : `~${ratio.toFixed(1)}×`;
    speedupSubtext = `Extract vs ${MANUAL_BASELINE_SECONDS}s`;
  }

  const totalBlocked = blockedCorridorsCount + blockedNodesCount;

  return (
    <section
      aria-label="Live Performance and Cost Telemetry Ribbon"
      className="rounded-md border border-[#1B263B] bg-[#090F1A]"
    >
      <div className="grid grid-cols-2 gap-2 p-2 sm:grid-cols-4 lg:grid-cols-7">
        {/* 1. Blocked Corridors */}
        <div
          className={`rounded border px-2.5 py-1.5 ${
            totalBlocked > 0
              ? "border-red-500/40 bg-[#160A0F]"
              : "border-[#1B2A42] bg-[#070D17]"
          }`}
        >
          <div className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wider text-slate-400">
            <Ban
              className={`h-3 w-3 ${
                totalBlocked > 0 ? "text-red-400" : "text-slate-400"
              }`}
            />
            <span>Blocked Corridors</span>
          </div>
          <div
            className={`mt-0.5 font-mono text-xs font-semibold tabular-nums sm:text-sm ${
              totalBlocked > 0 ? "text-red-300" : "text-slate-100"
            }`}
          >
            {blockedCorridorsCount}{" "}
            <span className="text-[11px] font-normal text-slate-400">
              {blockedCorridorsCount === 1 ? "link" : "links"}
              {blockedNodesCount > 0 ? ` · ${blockedNodesCount} hubs` : ""}
            </span>
          </div>
        </div>

        {/* 2. Agnes Latency */}
        <div className="rounded border border-[#1B2A42] bg-[#070D17] px-2.5 py-1.5">
          <div className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wider text-slate-400">
            <Clock className="h-3 w-3 text-blue-400" />
            <span>Agnes Latency</span>
          </div>
          <div className="mt-0.5 flex items-baseline justify-between gap-1 font-mono text-xs font-semibold text-slate-100 tabular-nums sm:text-sm">
            <span>
              {agnesLatencyS !== null && agnesLatencyS > 0
                ? `${agnesLatencyS.toFixed(2)} s`
                : "—"}
            </span>
            <span className="text-[9px] font-normal text-slate-500">flash-3.0</span>
          </div>
        </div>

        {/* 3. Python Dijkstra Latency */}
        <div className="rounded border border-[#1B2A42] bg-[#070D17] px-2.5 py-1.5">
          <div className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wider text-slate-400">
            <Zap className="h-3 w-3 text-cyan-400" />
            <span>Dijkstra ms</span>
          </div>
          <div className="mt-0.5 flex items-baseline justify-between gap-1 font-mono text-xs font-semibold text-cyan-300 tabular-nums sm:text-sm">
            <span>{pyLatencyMs !== null ? `${pyLatencyMs.toFixed(2)} ms` : "—"}</span>
            <span className="text-[9px] font-normal text-slate-500">NetworkX</span>
          </div>
        </div>

        {/* 4. Tokens + Source Tag */}
        <div className="rounded border border-[#1B2A42] bg-[#070D17] px-2.5 py-1.5">
          <div className="flex items-center justify-between gap-1 text-[10px] font-medium uppercase tracking-wider text-slate-400">
            <span className="flex items-center gap-1">
              <Cpu className="h-3 w-3 text-indigo-400" />
              <span>Tokens</span>
            </span>
            {tokenSource && (
              <span
                className={`rounded border px-1 py-0 font-mono text-[8px] font-semibold normal-case ${
                  tokenSource === "api_usage"
                    ? "border-emerald-500/40 bg-emerald-950/40 text-emerald-300"
                    : "border-amber-500/40 bg-amber-950/40 text-amber-300"
                }`}
              >
                {tokenSource === "api_usage" ? "API" : "Est"}
              </span>
            )}
          </div>
          <div className="mt-0.5 flex items-baseline justify-between gap-1 font-mono text-xs font-semibold text-slate-100 tabular-nums sm:text-sm">
            <span>
              {telemetry && totalTokens > 0 ? totalTokens.toLocaleString() : "—"}
            </span>
            {telemetry && totalTokens > 0 && (
              <span className="truncate text-[9px] font-normal text-slate-400">
                {promptTokens}+{completionTokens}
              </span>
            )}
          </div>
        </div>

        {/* 5. Actual Cost + Est. Commercial Cost */}
        <div className="rounded border border-[#1B2A42] bg-[#070D17] px-2.5 py-1.5">
          <div className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wider text-slate-400">
            <Coins className="h-3 w-3 text-emerald-400" />
            <span>Tier Cost</span>
          </div>
          <div className="mt-0.5 flex items-baseline justify-between gap-1 font-mono text-xs font-semibold text-emerald-300 tabular-nums sm:text-sm">
            <span>
              ${actualCostUsd.toFixed(2)}{" "}
              <span className="text-[10px] font-normal text-emerald-200/80">
                Free Tier
              </span>
            </span>
            <span
              className="hidden truncate text-[9px] font-normal text-slate-500 xl:inline"
              title={`Estimated commercial cost: $${estCommercialCostUsd.toFixed(6)}`}
            >
              ${estCommercialCostUsd.toFixed(5)}
            </span>
          </div>
        </div>

        {/* 6. Retries Attempted */}
        <div className="rounded border border-[#1B2A42] bg-[#070D17] px-2.5 py-1.5">
          <div className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wider text-slate-400">
            <RotateCw
              className={`h-3 w-3 ${
                retriesAttempted > 0 ? "text-amber-400" : "text-slate-400"
              }`}
            />
            <span>Retries</span>
          </div>
          <div className="mt-0.5 flex items-baseline justify-between gap-1 font-mono text-xs font-semibold tabular-nums sm:text-sm">
            <span
              className={
                retriesAttempted > 0 ? "text-amber-300" : "text-slate-100"
              }
            >
              {retriesAttempted}
            </span>
            <span className="text-[9px] font-normal text-slate-500">
              {baselineEnabled && baselineResult
                ? `AI ${baselineResult.ai_latency_ms.toFixed(0)}ms`
                : "max 2"}
            </span>
          </div>
        </div>

        {/* 7. Speedup vs 180s Manual Baseline */}
        <div className="col-span-2 rounded border border-[#1B2A42] bg-[#070D17] px-2.5 py-1.5 sm:col-span-1">
          <div className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wider text-slate-400">
            <Gauge className="h-3 w-3 text-blue-400" />
            <span>Speedup</span>
          </div>
          <div className="mt-0.5 flex items-baseline justify-between gap-1 font-mono text-xs font-semibold text-blue-300 tabular-nums sm:text-sm">
            <span>{speedupHeadline}</span>
            <span className="truncate text-[9px] font-normal text-slate-400">
              {speedupSubtext}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
};
