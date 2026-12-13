import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  KeyRound,
  Lock,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  X,
} from "lucide-react";
import { ApiClientError } from "../api";
import type { KeyStatusResponse, SimulateErrorType } from "../types";

export interface SettingsModalProps {
  isOpen: boolean;
  keyStatus: KeyStatusResponse;
  simulateError: SimulateErrorType;
  onClose: () => void;
  onSaveKey: (apiKey: string) => Promise<void>;
  onRevertKey: () => Promise<void>;
  onChangeSimulateError: (value: SimulateErrorType) => void;
}

const FAULT_OPTIONS: Array<{
  value: SimulateErrorType;
  label: string;
  description: string;
}> = [
  {
    value: null,
    label: "None",
    description: "Normal live Agnes extraction and baseline routing.",
  },
  {
    value: "429",
    label: "429 Rate Limit",
    description: "Injects HTTP 429 to test tenacity backoff and fallback.",
  },
  {
    value: "503",
    label: "503 Outage",
    description: "Injects HTTP 503 outage to test retry exhaustion failover.",
  },
];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  keyStatus,
  simulateError,
  onClose,
  onSaveKey,
  onRevertKey,
  onChangeSimulateError,
}) => {
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [localSuccess, setLocalSuccess] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setLocalError(null);
      setLocalSuccess(null);
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !saving) {
        onClose();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    const focusTimer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 20);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.clearTimeout(focusTimer);
    };
  }, [isOpen, saving, onClose]);

  if (!isOpen) {
    return null;
  }

  const handleSubmitKey = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = apiKeyInput.trim();
    if (!trimmed) {
      setLocalError("Enter a non-empty Agnes API key before saving.");
      setLocalSuccess(null);
      return;
    }

    setSaving(true);
    setLocalError(null);
    setLocalSuccess(null);
    try {
      await onSaveKey(trimmed);
      setApiKeyInput("");
      setLocalSuccess("Custom key saved on server. Input field cleared.");
    } catch (err) {
      const message =
        err instanceof ApiClientError || err instanceof Error
          ? err.message
          : "Failed to save custom API key.";
      setLocalError(message);
    } finally {
      setSaving(false);
    }
  };

  const handleRevert = async () => {
    setSaving(true);
    setLocalError(null);
    setLocalSuccess(null);
    try {
      await onRevertKey();
      setApiKeyInput("");
      setLocalSuccess("Reverted to server .env default key.");
    } catch (err) {
      const message =
        err instanceof ApiClientError || err instanceof Error
          ? err.message
          : "Failed to revert API key override.";
      setLocalError(message);
    } finally {
      setSaving(false);
    }
  };

  const statusBadgeText =
    keyStatus.source === "custom_override"
      ? `Custom Override (${keyStatus.masked_hint ?? "••••"})`
      : keyStatus.source === "env_default"
        ? `Server .env (${keyStatus.masked_hint ?? "Active"})`
        : "Missing (No Key Configured)";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-[2px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !saving) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-modal-title"
        className="w-full max-w-lg rounded-md border border-[#283956] bg-[#0B111C] text-slate-100"
      >
        <div className="flex items-center justify-between border-b border-[#1B263B] bg-[#0E1624] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <KeyRound className="h-4 w-4 text-blue-400" />
            <h2
              id="settings-modal-title"
              className="text-sm font-semibold tracking-wide text-slate-100"
            >
              Console Settings &amp; Resilience Controls
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Close settings modal"
            className="cursor-pointer rounded p-1 text-slate-400 transition-colors duration-150 hover:bg-[#1B263B] hover:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-6 p-5">
          {/* Section A: Persistent Server-Side BYOK */}
          <section aria-labelledby="byok-section-heading" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3
                id="byok-section-heading"
                className="text-xs font-semibold uppercase tracking-wider text-slate-300"
              >
                Agnes API Key Override (Server-Side)
              </h3>
              <span
                className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 font-mono text-[11px] ${
                  keyStatus.source === "custom_override"
                    ? "border-cyan-500/40 bg-cyan-950/40 text-cyan-200"
                    : keyStatus.source === "env_default"
                      ? "border-emerald-500/40 bg-emerald-950/35 text-emerald-200"
                      : "border-red-500/45 bg-red-950/40 text-red-200"
                }`}
              >
                {keyStatus.has_key ? (
                  <ShieldCheck className="h-3 w-3" />
                ) : (
                  <ShieldAlert className="h-3 w-3" />
                )}
                <span>{statusBadgeText}</span>
              </span>
            </div>

            <p className="text-xs leading-relaxed text-slate-400">
              Overrides <code className="text-slate-300">AGNES_API_KEY</code> on
              the local FastAPI server (<code className="text-slate-300">backend/.agnes_key.local</code>).
              Keys are never echoed back or stored in browser storage.
            </p>

            <form onSubmit={handleSubmitKey} className="space-y-3">
              <div>
                <label
                  htmlFor="agnes-api-key-input"
                  className="mb-1.5 block text-xs font-medium text-slate-300"
                >
                  Custom Agnes API Key
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                  <input
                    ref={inputRef}
                    id="agnes-api-key-input"
                    type="password"
                    value={apiKeyInput}
                    onChange={(event) => {
                      setApiKeyInput(event.target.value);
                      if (localError) setLocalError(null);
                    }}
                    placeholder="Paste Agnes API key to hot-swap server credential"
                    autoComplete="off"
                    spellCheck={false}
                    disabled={saving}
                    className="w-full rounded border border-[#263650] bg-[#070D17] py-2 pl-9 pr-3 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-400 focus:outline-none focus:ring-1 focus:ring-blue-400 disabled:opacity-60"
                  />
                </div>
              </div>

              {localError && (
                <p
                  role="alert"
                  className="rounded border border-red-500/45 bg-red-950/40 px-3 py-2 text-xs text-red-200"
                >
                  {localError}
                </p>
              )}

              {localSuccess && (
                <p
                  role="status"
                  className="rounded border border-emerald-500/40 bg-emerald-950/35 px-3 py-2 text-xs text-emerald-200"
                >
                  {localSuccess}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="submit"
                  disabled={saving || !apiKeyInput.trim()}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-blue-500/50 bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors duration-150 hover:bg-blue-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 disabled:cursor-not-allowed disabled:border-[#24344E] disabled:bg-[#131E30] disabled:text-slate-500"
                >
                  <span>{saving ? "Saving..." : "Save Key Locally"}</span>
                </button>

                <button
                  type="button"
                  onClick={handleRevert}
                  disabled={saving || keyStatus.source !== "custom_override"}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-[#2B3D5B] bg-[#0E1624] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors duration-150 hover:border-slate-400/50 hover:bg-[#152236] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Revert to .env Default</span>
                </button>
              </div>
            </form>
          </section>

          <div className="border-t border-[#1B263B]" />

          {/* Section B: Fault Injection Selector */}
          <section aria-labelledby="fault-sim-heading" className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-amber-400" />
                <h3
                  id="fault-sim-heading"
                  className="text-xs font-semibold uppercase tracking-wider text-slate-300"
                >
                  Simulate API Error
                </h3>
              </div>
              <span className="rounded border border-amber-500/40 bg-amber-950/35 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-amber-300">
                Resilience Test Switch
              </span>
            </div>

            <p className="text-xs leading-relaxed text-slate-400">
              Resilience test switch for live demos. Forces{" "}
              <code className="text-slate-300">/api/extract</code> and{" "}
              <code className="text-slate-300">/api/route/baseline</code> to
              exercise bounded tenacity retries and unlock Manual Entry Fallback.
            </p>

            <div
              role="radiogroup"
              aria-labelledby="fault-sim-heading"
              className="grid grid-cols-1 gap-2 sm:grid-cols-3"
            >
              {FAULT_OPTIONS.map((option) => {
                const selected = simulateError === option.value;
                const activeTone =
                  option.value === null
                    ? "border-blue-500 bg-blue-950/45 text-blue-100"
                    : option.value === "429"
                      ? "border-amber-500 bg-amber-950/50 text-amber-100"
                      : "border-red-500 bg-red-950/50 text-red-100";

                return (
                  <button
                    key={option.label}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => onChangeSimulateError(option.value)}
                    className={`flex cursor-pointer flex-col items-start rounded border p-2.5 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
                      selected
                        ? activeTone
                        : "border-[#22324B] bg-[#070D17] text-slate-300 hover:border-[#354C70] hover:bg-[#0C1423]"
                    }`}
                  >
                    <span className="font-mono text-xs font-semibold">
                      {option.label}
                    </span>
                    <span className="mt-1 text-[11px] leading-snug text-slate-400">
                      {option.description}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        </div>

        <div className="flex items-center justify-end border-t border-[#1B263B] bg-[#090F1A] px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="cursor-pointer rounded border border-[#2B3D5B] bg-[#111B2E] px-4 py-1.5 text-xs font-semibold text-slate-200 transition-colors duration-150 hover:bg-[#192742] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
