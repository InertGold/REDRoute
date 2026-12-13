import React from "react";
import {
  Activity,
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
}

const MANUAL_BASELINE_SECONDS = 180;

export const TelemetryStrip: React.FC<TelemetryStripProps> = ({
  telemetry,
  hybridRoute,
  baselineResult,
  baselineEnabled,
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
  let speedupSubtext = `vs ${MANUAL_BASELINE_SECONDS}s manual baseline`;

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
    speedupSubtext = `Extract pace vs ${MANUAL_BASELINE_SECONDS}s`;
  }

  return (
    <section
      aria-label="Live Performance and Cost Telemetry"
      className="rounded-md border border-[#1B263B] bg-[#0B111C]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1B263B] bg-[#0D1523] px-4 py-2">
        <div className="flex items-center gap-2">
          <Activity className="h-3.5 w-3.5 text-cyan-400" />
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
            Live Telemetry &amp; Cost Strip
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] text-slate-400">
          {baselineEnabled && baselineResult && (
            <span className="rounded border border-orange-500/40 bg-orange-950/35 px-2 py-0.5 text-orange-200">
              Baseline AI: {baselineResult.ai_latency_ms.toFixed(0)} ms · +$
              {baselineResult.telemetry.estimated_commercial_cost_usd.toFixed(6)}{" "}
              est.
            </span>
          )}
          <span>Assumed Manual Baseline: {MANUAL_BASELINE_SECONDS}s</span>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2.5 p-3 sm:grid-cols-3 lg:grid-cols-6">
        {/* 1. Agnes Latency */}
        <div className="rounded border border-[#1B2A42] bg-[#070D17] px-3 py-2">
          <div className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wider text-slate-400">
            <Clock className="h-3 w-3 text-blue-400" />
            <span>Agnes Latency</span>
          </div>
          <div className="mt-1 font-mono text-sm font-semibold text-slate-100 tabular-nums">
            {agnesLatencyS !== null && agnesLatencyS > 0
              ? `${agnesLatencyS.toFixed(2)} s`
              : "—"}
          </div>
          <div className="mt-0.5 font-mono text-[10px] text-slate-400">
            agnes-3.0-flash
          </div>
        </div>

        {/* 2. Python Dijkstra Latency */}
        <div className="rounded border border-[#1B2A42] bg-[#070D17] px-3 py-2">
          <div className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wider text-slate-400">
            <Zap className="h-3 w-3 text-cyan-400" />
            <span>Dijkstra Latency</span>
          </div>
          <div className="mt-1 font-mono text-sm font-semibold text-cyan-300 tabular-nums">
            {pyLatencyMs !== null ? `${pyLatencyMs.toFixed(2)} ms` : "—"}
          </div>
          <div className="mt-0.5 font-mono text-[10px] text-slate-400">
            NetworkX deterministic
          </div>
        </div>

        {/* 3. Tokens + Source Tag */}
        <div className="rounded border border-[#1B2A42] bg-[#070D17] px-3 py-2">
          <div className="flex items-center justify-between gap-1 text-[10px] font-medium uppercase tracking-wider text-slate-400">
            <span className="flex items-center gap-1.5">
              <Cpu className="h-3 w-3 text-indigo-400" />
              <span>Tokens</span>
            </span>
            {tokenSource && (
              <span
                className={`rounded border px-1 py-0.5 font-mono text-[9px] font-semibold normal-case ${
                  tokenSource === "api_usage"
                    ? "border-emerald-500/40 bg-emerald-950/40 text-emerald-300"
                    : "border-amber-500/40 bg-amber-950/40 text-amber-300"
                }`}
              >
                {tokenSource === "api_usage" ? "API Usage" : "Local Estimate"}
              </span>
            )}
          </div>
          <div className="mt-1 font-mono text-sm font-semibold text-slate-100 tabular-nums">
            {telemetry && totalTokens > 0 ? totalTokens.toLocaleString() : "—"}
          </div>
          <div className="mt-0.5 font-mono text-[10px] text-slate-400 tabular-nums">
            {telemetry && totalTokens > 0
              ? `${promptTokens} in + ${completionTokens} out`
              : "prompt + completion"}
          </div>
        </div>

        {/* 4. Actual Cost + Est. Commercial Cost */}
        <div className="rounded border border-[#1B2A42] bg-[#070D17] px-3 py-2">
          <div className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wider text-slate-400">
            <Coins className="h-3 w-3 text-emerald-400" />
            <span>Actual / Est. Cost</span>
          </div>
          <div className="mt-1 font-mono text-sm font-semibold text-emerald-300 tabular-nums">
            ${actualCostUsd.toFixed(2)}{" "}
            <span className="text-[11px] font-normal text-emerald-200/80">
              Free Tier
            </span>
          </div>
          <div className="mt-0.5 font-mono text-[10px] text-slate-400 tabular-nums">
            Est. Comm: ${estCommercialCostUsd.toFixed(6)}
          </div>
        </div>

        {/* 5. Retries Attempted */}
        <div className="rounded border border-[#1B2A42] bg-[#070D17] px-3 py-2">
          <div className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wider text-slate-400">
            <RotateCw
              className={`h-3 w-3 ${
                retriesAttempted > 0 ? "text-amber-400" : "text-slate-400"
              }`}
            />
            <span>Retries</span>
          </div>
          <div
            className={`mt-1 font-mono text-sm font-semibold tabular-nums ${
              retriesAttempted > 0 ? "text-amber-300" : "text-slate-100"
            }`}
          >
            {retriesAttempted}
          </div>
          <div className="mt-0.5 font-mono text-[10px] text-slate-400">
            Tenacity bounded (max 2)
          </div>
        </div>

        {/* 6. Speedup vs 180s Manual Baseline */}
        <div className="rounded border border-[#1B2A42] bg-[#070D17] px-3 py-2">
          <div className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wider text-slate-400">
            <Gauge className="h-3 w-3 text-blue-400" />
            <span>Speedup</span>
          </div>
          <div className="mt-1 font-mono text-sm font-semibold text-blue-300 tabular-nums">
            {speedupHeadline}
          </div>
          <div className="mt-0.5 truncate font-mono text-[10px] text-slate-400">
            {speedupSubtext}
          </div>
        </div>
      </div>
    </section>
  );
};
