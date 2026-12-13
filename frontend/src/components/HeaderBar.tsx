import React from "react";
import {
  AlertTriangle,
  KeyRound,
  Settings,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import type { KeyStatusResponse, SimulateErrorType } from "../types";

export interface HeaderBarProps {
  keyStatus: KeyStatusResponse;
  keyLoading?: boolean;
  simulateError: SimulateErrorType;
  backendOnline: boolean | null;
  onOpenSettings: () => void;
}

export const HeaderBar: React.FC<HeaderBarProps> = ({
  keyStatus,
  keyLoading = false,
  simulateError,
  backendOnline,
  onOpenSettings,
}) => {
  const renderKeyPill = () => {
    if (keyLoading) {
      return (
        <span className="inline-flex items-center gap-1.5 rounded border border-[#24344E] bg-[#0B1320] px-2.5 py-1 font-mono text-xs text-slate-400">
          <KeyRound className="h-3.5 w-3.5 text-slate-500" />
          <span>Key: Checking...</span>
        </span>
      );
    }

    if (keyStatus.source === "custom_override") {
      return (
        <span
          className="inline-flex items-center gap-1.5 rounded border border-cyan-500/40 bg-cyan-950/40 px-2.5 py-1 font-mono text-xs text-cyan-200"
          title="Using persistent server-side BYOK override (backend/.agnes_key.local)"
        >
          <KeyRound className="h-3.5 w-3.5 text-cyan-400" />
          <span>Key: Custom Override ({keyStatus.masked_hint ?? "••••"})</span>
        </span>
      );
    }

    if (keyStatus.source === "env_default") {
      return (
        <span
          className="inline-flex items-center gap-1.5 rounded border border-emerald-500/40 bg-emerald-950/35 px-2.5 py-1 font-mono text-xs text-emerald-200"
          title="Using server-side default key from backend/.env"
        >
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
          <span>Key: Server (.env)</span>
        </span>
      );
    }

    return (
      <span
        className="inline-flex items-center gap-1.5 rounded border border-red-500/50 bg-red-950/45 px-2.5 py-1 font-mono text-xs text-red-200"
        title="No Agnes API key configured on backend"
      >
        <ShieldAlert className="h-3.5 w-3.5 text-red-400" />
        <span>Key: Missing</span>
      </span>
    );
  };

  return (
    <header className="sticky top-0 z-30 border-b border-[#1B263B] bg-[#070B13]/95 backdrop-blur-md">
      <div className="mx-auto flex max-w-[1920px] flex-wrap items-center justify-between gap-3 px-4 py-2 lg:px-5">
        <div className="flex items-center gap-3">
          <div
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded border border-red-500/45 bg-[#160B10]"
            aria-hidden="true"
          >
            <svg
              viewBox="0 0 28 28"
              className="h-5 w-5"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <path
                d="M4 22L10.5 14.5L16.5 17.5L23.5 6"
                stroke="#EF4444"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle cx="4" cy="22" r="2.2" fill="#10B981" />
              <circle cx="10.5" cy="14.5" r="2" fill="#F8FAFC" />
              <circle cx="16.5" cy="17.5" r="2" fill="#F8FAFC" />
              <circle
                cx="23.5"
                cy="6"
                r="2.6"
                fill="#EF4444"
                stroke="#FCA5A5"
                strokeWidth="1"
              />
            </svg>
          </div>

          <div className="flex flex-col">
            <div className="flex items-baseline gap-2.5">
              <h1 className="text-base font-bold tracking-tight text-slate-50 sm:text-lg">
                <span className="text-red-500">RED</span> Route
              </h1>
              <span className="hidden h-3.5 w-px bg-[#24344E] sm:inline-block" />
              <p className="text-xs font-medium text-slate-300 sm:text-sm">
                Extraction, Not Execution
              </p>
            </div>
            <p className="font-mono text-[10px] text-slate-400">
              Bengaluru Geospatial Rescue Operations Console · 3D Globe ↔ Street Graph
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {backendOnline !== null && (
            <span
              className={`inline-flex items-center gap-1.5 rounded border px-2 py-1 font-mono text-[11px] ${
                backendOnline
                  ? "border-[#1E2E47] bg-[#0B1320] text-slate-300"
                  : "border-red-500/45 bg-red-950/40 text-red-200"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  backendOnline ? "bg-emerald-400" : "bg-red-400"
                }`}
              />
              <span>{backendOnline ? "API Online" : "API Offline"}</span>
            </span>
          )}

          {simulateError !== null && (
            <button
              type="button"
              onClick={onOpenSettings}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded border px-2.5 py-1 font-mono text-xs font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
                simulateError === "429"
                  ? "border-amber-500/60 bg-amber-950/55 text-amber-200 hover:bg-amber-900/60"
                  : "border-red-500/60 bg-red-950/55 text-red-200 hover:bg-red-900/60"
              }`}
              title="Fault injection is active. Open Settings to disable."
            >
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              <span>Fault Sim: HTTP {simulateError}</span>
            </button>
          )}

          {renderKeyPill()}

          <button
            type="button"
            onClick={onOpenSettings}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-[#2B3D5B] bg-[#0F1829] px-3 py-1.5 text-xs font-semibold text-slate-100 transition-colors duration-150 hover:border-cyan-400/60 hover:bg-[#162238] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
          >
            <Settings className="h-3.5 w-3.5 text-slate-300" />
            <span>Settings</span>
          </button>
        </div>
      </div>
    </header>
  );
};
