import React from "react";
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  Info,
  RotateCw,
  X,
} from "lucide-react";
import type { ToastMessage, ToastTone } from "../types";

export interface ToastBannerProps {
  toast: ToastMessage | null;
  onDismiss: () => void;
}

const TONE_STYLES: Record<
  ToastTone,
  {
    container: string;
    icon: React.ReactNode;
    retryBadge: string;
  }
> = {
  error: {
    container:
      "border-red-500/50 border-l-4 border-l-red-500 bg-[#180A0F] text-red-100",
    icon: <AlertOctagon className="h-4 w-4 shrink-0 text-red-400" />,
    retryBadge: "border-red-500/50 bg-red-950/70 text-red-200",
  },
  warning: {
    container:
      "border-amber-500/50 border-l-4 border-l-amber-500 bg-[#181207] text-amber-100",
    icon: <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />,
    retryBadge: "border-amber-500/50 bg-amber-950/70 text-amber-200",
  },
  info: {
    container:
      "border-blue-500/45 border-l-4 border-l-blue-400 bg-[#0A1424] text-slate-100",
    icon: <Info className="h-4 w-4 shrink-0 text-blue-400" />,
    retryBadge: "border-blue-500/45 bg-blue-950/60 text-blue-200",
  },
  success: {
    container:
      "border-emerald-500/45 border-l-4 border-l-emerald-400 bg-[#071711] text-emerald-100",
    icon: <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />,
    retryBadge: "border-emerald-500/45 bg-emerald-950/60 text-emerald-200",
  },
};

export const ToastBanner: React.FC<ToastBannerProps> = ({
  toast,
  onDismiss,
}) => {
  if (!toast) {
    return null;
  }

  const style = TONE_STYLES[toast.tone];
  const isUrgent = toast.tone === "error" || toast.tone === "warning";

  return (
    <div
      role={isUrgent ? "alert" : "status"}
      aria-live={isUrgent ? "assertive" : "polite"}
      className={`flex items-start justify-between gap-3 rounded border px-4 py-2.5 ${style.container}`}
    >
      <div className="flex min-w-0 items-start gap-3">
        <div className="mt-0.5">{style.icon}</div>
        <div className="min-w-0 space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold tracking-wide">
              {toast.title}
            </span>
            {typeof toast.retriesAttempted === "number" && (
              <span
                className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${style.retryBadge}`}
              >
                <RotateCw className="h-2.5 w-2.5" />
                <span>Retries: {toast.retriesAttempted}</span>
              </span>
            )}
          </div>
          <p className="text-xs leading-relaxed text-slate-300">
            {toast.detail}
          </p>
        </div>
      </div>

      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss operational alert"
        className="cursor-pointer rounded p-1 text-slate-400 transition-colors duration-150 hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
};
