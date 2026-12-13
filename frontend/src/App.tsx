import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Database,
  FileText,
  MapPin,
  Radio,
  RefreshCw,
  Terminal,
} from "lucide-react";
import {
  ApiClientError,
  deleteKey,
  getGraph,
  getKeyStatus,
  getLogs,
  saveKey,
} from "./api";
import { DisasterGridMap } from "./components/DisasterGridMap";
import { HeaderBar } from "./components/HeaderBar";
import { SettingsModal } from "./components/SettingsModal";
import { ToastBanner } from "./components/ToastBanner";
import { DEMO_PRESETS } from "./presets";
import type {
  AuditLogRecord,
  BaselineRouteResponse,
  GraphDefinitionResponse,
  KeyStatusResponse,
  RouteResponse,
  SimulateErrorType,
  ToastMessage,
} from "./types";

const INITIAL_KEY_STATUS: KeyStatusResponse = {
  has_key: false,
  source: "none",
  masked_hint: null,
};

export function App() {
  const [graph, setGraph] = useState<GraphDefinitionResponse | null>(null);
  const [graphLoading, setGraphLoading] = useState<boolean>(true);
  const [keyStatus, setKeyStatus] =
    useState<KeyStatusResponse>(INITIAL_KEY_STATUS);
  const [keyLoading, setKeyLoading] = useState<boolean>(true);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [backendOnline, setBackendOnline] = useState<boolean | null>(null);

  const [simulateError, setSimulateError] = useState<SimulateErrorType>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [selectedPresetId, setSelectedPresetId] = useState<string>(
    DEMO_PRESETS[0].id,
  );

  // Phase 5 map overlay slots (wired into DisasterGridMap props)
  const [hybridRoute] = useState<RouteResponse | null>(null);
  const [baselineEnabled, setBaselineEnabled] = useState<boolean>(false);
  const [baselineLoading] = useState<boolean>(false);
  const [baselineResult] = useState<BaselineRouteResponse | null>(null);

  const showToast = useCallback(
    (next: Omit<ToastMessage, "id">) => {
      setToast({
        ...next,
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      });
    },
    [],
  );

  const bootstrapConsole = useCallback(async () => {
    setGraphLoading(true);
    setKeyLoading(true);

    const [graphRes, logsRes, keyRes] = await Promise.allSettled([
      getGraph(),
      getLogs(50),
      getKeyStatus(),
    ]);

    let anySuccess = false;
    const failureDetails: string[] = [];

    if (graphRes.status === "fulfilled") {
      setGraph(graphRes.value);
      anySuccess = true;
    } else {
      const msg =
        graphRes.reason instanceof ApiClientError
          ? graphRes.reason.message
          : "Failed to load canonical 25-node graph.";
      failureDetails.push(msg);
    }

    if (logsRes.status === "fulfilled") {
      setAuditLogs(logsRes.value);
      anySuccess = true;
    } else {
      const msg =
        logsRes.reason instanceof ApiClientError
          ? logsRes.reason.message
          : "Failed to load SQLite audit logs.";
      failureDetails.push(msg);
    }

    if (keyRes.status === "fulfilled") {
      setKeyStatus(keyRes.value);
      anySuccess = true;
    } else {
      const msg =
        keyRes.reason instanceof ApiClientError
          ? keyRes.reason.message
          : "Failed to check server key status.";
      failureDetails.push(msg);
    }

    setBackendOnline(anySuccess);
    setGraphLoading(false);
    setKeyLoading(false);

    if (failureDetails.length > 0) {
      showToast({
        tone: "error",
        title: anySuccess
          ? "Partial Console Sync Failure"
          : "FastAPI Backend Unreachable",
        detail: failureDetails[0],
      });
    }
  }, [showToast]);

  useEffect(() => {
    void bootstrapConsole();
  }, [bootstrapConsole]);

  const handleSaveKey = async (apiKey: string) => {
    const updated = await saveKey({ api_key: apiKey });
    setKeyStatus(updated);
    setBackendOnline(true);
    showToast({
      tone: "success",
      title: "Custom API Key Active",
      detail: `Saved server-side override (${updated.masked_hint ?? "••••"}). Browser storage was not used.`,
    });
  };

  const handleRevertKey = async () => {
    const updated = await deleteKey();
    setKeyStatus(updated);
    setBackendOnline(true);
    showToast({
      tone: "info",
      title: "Reverted to .env Default",
      detail: updated.has_key
        ? "Removed custom override; backend now uses AGNES_API_KEY from .env."
        : "Removed custom override; no default key is currently set in backend/.env.",
    });
  };

  const handleChangeSimulateError = (next: SimulateErrorType) => {
    setSimulateError(next);
    if (next === null) {
      showToast({
        tone: "info",
        title: "Fault Simulation Disabled",
        detail: "API requests will execute normally against the backend.",
      });
    } else {
      showToast({
        tone: "warning",
        title: `Resilience Test Switch Active: HTTP ${next}`,
        detail: `Subsequent extraction and baseline requests will inject synthetic HTTP ${next} errors.`,
      });
    }
  };

  const selectedPreset = useMemo(
    () =>
      DEMO_PRESETS.find((preset) => preset.id === selectedPresetId) ??
      DEMO_PRESETS[0],
    [selectedPresetId],
  );

  const edgeLandmarkList = useMemo(() => {
    if (!graph) return [];
    return Object.entries(graph.landmark_aliases).filter(
      ([, alias]) => alias.type === "edge",
    );
  }, [graph]);

  const facilityLandmarkList = useMemo(() => {
    if (!graph) return [];
    return Object.entries(graph.landmark_aliases).filter(
      ([name, alias]) =>
        alias.type === "node" && !/^sector\s+\d+$/i.test(name),
    );
  }, [graph]);

  return (
    <div className="flex min-h-screen flex-col bg-[#06090F] text-slate-100">
      <HeaderBar
        keyStatus={keyStatus}
        keyLoading={keyLoading}
        simulateError={simulateError}
        backendOnline={backendOnline}
        onOpenSettings={() => setIsSettingsOpen(true)}
      />

      <main className="mx-auto flex w-full max-w-[1600px] flex-1 flex-col gap-4 px-4 py-4 sm:px-6 sm:py-5">
        <ToastBanner toast={toast} onDismiss={() => setToast(null)} />

        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
          {/* Left Pane: Tactical Intel & HITL Placeholder Shell (Phase 5 Mount Target) */}
          <section
            aria-label="Field Intel and HITL Command Column"
            className="flex flex-col gap-4 lg:col-span-5"
          >
            <div className="rounded-md border border-[#1B263B] bg-[#0B111C]">
              <div className="flex items-center justify-between gap-2 border-b border-[#1B263B] bg-[#0D1523] px-4 py-3">
                <div className="flex items-center gap-2">
                  <Radio className="h-4 w-4 text-red-400" />
                  <div>
                    <h2 className="text-sm font-semibold tracking-tight text-slate-100">
                      Dispatch Intel &amp; HITL Gate
                    </h2>
                    <p className="font-mono text-[11px] text-slate-400">
                      Console Shell · Ready for Phase 5 Controls
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => void bootstrapConsole()}
                  disabled={graphLoading}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-[#283956] bg-[#0A1220] px-2.5 py-1 font-mono text-[11px] font-medium text-slate-200 transition-colors duration-150 hover:border-blue-400/50 hover:bg-[#121F35] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <RefreshCw
                    className={`h-3 w-3 ${graphLoading ? "animate-spin" : ""}`}
                  />
                  <span>Sync API</span>
                </button>
              </div>

              {/* Bootstrap Telemetry Summary */}
              <div className="grid grid-cols-3 gap-2 border-b border-[#1B263B] bg-[#080D16] p-3 font-mono text-xs">
                <div className="rounded border border-[#1B2A42] bg-[#0B1322] px-2.5 py-2">
                  <span className="block text-[10px] text-slate-400">
                    Graph Grid
                  </span>
                  <span className="mt-0.5 block font-semibold text-slate-100 tabular-nums">
                    {graph
                      ? `${graph.nodes.length}N / ${graph.edges.length}E`
                      : "Pending"}
                  </span>
                </div>

                <div className="rounded border border-[#1B2A42] bg-[#0B1322] px-2.5 py-2">
                  <span className="block text-[10px] text-slate-400">
                    SQLite Logs
                  </span>
                  <span className="mt-0.5 flex items-center gap-1.5 font-semibold text-slate-100 tabular-nums">
                    <Database className="h-3 w-3 text-blue-400" />
                    <span>{auditLogs.length} entries</span>
                  </span>
                </div>

                <div className="rounded border border-[#1B2A42] bg-[#0B1322] px-2.5 py-2">
                  <span className="block text-[10px] text-slate-400">
                    Fault Mode
                  </span>
                  <span
                    className={`mt-0.5 block font-semibold ${
                      simulateError ? "text-amber-300" : "text-emerald-300"
                    }`}
                  >
                    {simulateError ? `HTTP ${simulateError}` : "Nominal"}
                  </span>
                </div>
              </div>

              {/* Quick-Load Demo Scenario Presets Preview */}
              <div className="space-y-3 p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-300">
                    <FileText className="h-3.5 w-3.5 text-blue-400" />
                    <span>Demo Scenario Presets (4)</span>
                  </span>
                  <span className="font-mono text-[10px] text-slate-400">
                    Select to inspect transcript
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {DEMO_PRESETS.map((preset) => {
                    const active = preset.id === selectedPreset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => setSelectedPresetId(preset.id)}
                        className={`cursor-pointer rounded border px-3 py-2 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
                          active
                            ? "border-blue-500/70 bg-blue-950/35 text-slate-50"
                            : "border-[#1D2B42] bg-[#070D17] text-slate-300 hover:border-[#31476B] hover:bg-[#0D1626]"
                        }`}
                      >
                        <span className="block text-xs font-semibold">
                          {preset.shortLabel}
                        </span>
                        <span className="mt-0.5 block font-mono text-[10px] text-slate-400">
                          {preset.badge}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="rounded border border-[#1E2C44] bg-[#070D17] p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-100">
                      {selectedPreset.title}
                    </span>
                    <span className="rounded border border-[#2B3D5B] bg-[#0D1626] px-1.5 py-0.5 font-mono text-[10px] text-blue-300">
                      {selectedPreset.badge}
                    </span>
                  </div>
                  <p className="mt-2 rounded border border-[#162236] bg-[#05080E] p-2.5 font-mono text-[11px] leading-relaxed text-slate-200">
                    &ldquo;{selectedPreset.transcript}&rdquo;
                  </p>
                  <p className="mt-2 text-[11px] leading-relaxed text-slate-400">
                    <strong className="text-slate-300">Expected Dispatch:</strong>{" "}
                    {selectedPreset.expectedOutcome}
                  </p>
                </div>

                {/* Phase 5 Slot Notice */}
                <div className="rounded border border-dashed border-[#2C3F60] bg-[#08101D] p-3">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                    <Terminal className="h-3.5 w-3.5 text-cyan-400" />
                    <span>Phase 5 Operational Pipeline Slot</span>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-400">
                    Interactive transcript submission, verbatim{" "}
                    <code className="text-slate-300">evidence_quote</code>{" "}
                    provenance highlighting, editable HITL hazard review, Manual
                    Entry Fallback, live cost telemetry, and SQLite audit export
                    mount here in Phase 5.
                  </p>
                </div>
              </div>
            </div>

            {/* Canonical Landmark Alias Directory (from GET /api/graph) */}
            <div className="rounded-md border border-[#1B263B] bg-[#0B111C] p-4">
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <MapPin className="h-3.5 w-3.5 text-emerald-400" />
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                    Canonical Landmark Directory
                  </h3>
                </div>
                <span className="font-mono text-[10px] text-slate-400">
                  GET /api/graph
                </span>
              </div>

              {graph ? (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap gap-1.5">
                    {edgeLandmarkList.map(([name, alias]) => {
                      const pair = Array.isArray(alias.ref)
                        ? alias.ref.join("↔")
                        : String(alias.ref);
                      return (
                        <span
                          key={name}
                          className="inline-flex items-center gap-1.5 rounded border border-[#1E2E47] bg-[#070D17] px-2 py-1 font-mono text-[11px] text-slate-200"
                        >
                          <span className="text-blue-300">{name}</span>
                          <span className="text-slate-500">{pair}</span>
                        </span>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap gap-1.5 border-t border-[#182336] pt-2">
                    {facilityLandmarkList.map(([name, alias]) => (
                      <span
                        key={name}
                        className="inline-flex items-center gap-1.5 rounded border border-[#1E2E47] bg-[#070D17] px-2 py-1 font-mono text-[11px] text-slate-300"
                      >
                        <span className="text-emerald-300">{name}</span>
                        <span className="text-slate-500">
                          {String(alias.ref)}
                        </span>
                      </span>
                    ))}
                  </div>
                </div>
              ) : (
                <p className="font-mono text-xs text-slate-400">
                  Waiting for landmark definitions from backend...
                </p>
              )}
            </div>
          </section>

          {/* Right Pane: Custom 600x600 SVG Tactical Map */}
          <div className="lg:col-span-7">
            <DisasterGridMap
              graph={graph}
              graphLoading={graphLoading}
              startNode="S1"
              hybridRoute={hybridRoute}
              baselineEnabled={baselineEnabled}
              baselineLoading={baselineLoading}
              baselineResult={baselineResult}
              onToggleBaseline={setBaselineEnabled}
            />
          </div>
        </div>
      </main>

      <SettingsModal
        isOpen={isSettingsOpen}
        keyStatus={keyStatus}
        simulateError={simulateError}
        onClose={() => setIsSettingsOpen(false)}
        onSaveKey={handleSaveKey}
        onRevertKey={handleRevertKey}
        onChangeSimulateError={handleChangeSimulateError}
      />
    </div>
  );
}

export default App;
