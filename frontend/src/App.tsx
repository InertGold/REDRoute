import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ApiClientError,
  computeBaselineRoute,
  computeRoute,
  createLog,
  deleteKey,
  extractIntel,
  getGraph,
  getKeyStatus,
  getLogs,
  saveKey,
} from "./api";
import { AuditLogWindow } from "./components/AuditLogWindow";
import { DisasterGridMap } from "./components/DisasterGridMap";
import { HeaderBar } from "./components/HeaderBar";
import { HitlReviewForm } from "./components/HitlReviewForm";
import { ProvenanceViewer } from "./components/ProvenanceViewer";
import { ReportInputPanel } from "./components/ReportInputPanel";
import { SettingsModal } from "./components/SettingsModal";
import { TelemetryStrip } from "./components/TelemetryStrip";
import { ToastBanner } from "./components/ToastBanner";
import { DEMO_PRESETS, type DemoPreset } from "./presets";
import type {
  AuditLogCreate,
  AuditLogRecord,
  BaselineRouteResponse,
  EditableRouteDraft,
  ExtractedIntelResponse,
  GraphDefinitionResponse,
  KeyStatusResponse,
  LandmarkAlias,
  OperatorActionType,
  RouteResponse,
  SimulateErrorType,
  Telemetry,
  ToastMessage,
  WorkflowStage,
} from "./types";

const INITIAL_KEY_STATUS: KeyStatusResponse = {
  has_key: false,
  source: "none",
  masked_hint: null,
};

const FALLBACK_EDGE_ALIASES: Record<string, [string, string]> = {
  "bridge a": ["S2", "S7"],
  "bridge b": ["S7", "S12"],
  "highway 4": ["S6", "S7"],
  "highway 9": ["S8", "S9"],
  underpass: ["S13", "S14"],
  "north causeway": ["S3", "S4"],
  "river crossing": ["S17", "S18"],
  "east bypass": ["S14", "S19"],
};

const FALLBACK_EDGE_DISPLAY: Record<string, string> = {
  "bridge a": "Bridge A",
  "bridge b": "Bridge B",
  "highway 4": "Highway 4",
  "highway 9": "Highway 9",
  underpass: "Underpass",
  "north causeway": "North Causeway",
  "river crossing": "River Crossing",
  "east bypass": "East Bypass",
};

const FALLBACK_NODE_ALIASES: Record<string, string> = {
  base: "S1",
  "command hq": "S1",
  "greenwood community center": "S19",
  "central hospital": "S25",
};

function generateManualIncidentId(): string {
  return `MAN-${Math.floor(1000 + Math.random() * 9000)}`;
}

function resolveAliasEntry(
  rawLocation: string,
  graph: GraphDefinitionResponse | null,
): { canonicalName: string; alias: LandmarkAlias } | null {
  const normalized = rawLocation.trim().toLowerCase().replace(/\s+/g, " ");
  if (!normalized) return null;

  if (graph) {
    for (const [name, alias] of Object.entries(graph.landmark_aliases)) {
      if (name.trim().toLowerCase() === normalized) {
        return { canonicalName: name, alias };
      }
    }
  }

  const sectorMatch = normalized.match(/^(?:sector\s+|s)([1-9]|1\d|2[0-5])$/i);
  if (sectorMatch) {
    const nodeId = `S${sectorMatch[1]}`;
    return {
      canonicalName: nodeId,
      alias: { type: "node", ref: nodeId },
    };
  }

  if (normalized in FALLBACK_EDGE_ALIASES) {
    return {
      canonicalName: FALLBACK_EDGE_DISPLAY[normalized],
      alias: { type: "edge", ref: [...FALLBACK_EDGE_ALIASES[normalized]] },
    };
  }

  if (normalized in FALLBACK_NODE_ALIASES) {
    const nodeId = FALLBACK_NODE_ALIASES[normalized];
    return {
      canonicalName: nodeId,
      alias: { type: "node", ref: nodeId },
    };
  }

  return null;
}

function normalizeNodeId(
  raw: string | null | undefined,
  graph: GraphDefinitionResponse | null,
): string | null {
  if (!raw) return null;
  const resolved = resolveAliasEntry(raw, graph);
  if (resolved && resolved.alias.type === "node") {
    return String(resolved.alias.ref).toUpperCase();
  }
  const upper = raw.trim().toUpperCase();
  return /^S([1-9]|1\d|2[0-5])$/.test(upper) ? upper : null;
}

function normalizeHazardLocationOption(
  raw: string,
  graph: GraphDefinitionResponse | null,
): string {
  const resolved = resolveAliasEntry(raw, graph);
  if (!resolved) return raw.trim();
  if (resolved.alias.type === "node") {
    return String(resolved.alias.ref).toUpperCase();
  }
  return resolved.canonicalName;
}

export function App() {
  const [graph, setGraph] = useState<GraphDefinitionResponse | null>(null);
  const [graphLoading, setGraphLoading] = useState<boolean>(true);
  const [keyStatus, setKeyStatus] =
    useState<KeyStatusResponse>(INITIAL_KEY_STATUS);
  const [keyLoading, setKeyLoading] = useState<boolean>(true);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [logsLoading, setLogsLoading] = useState<boolean>(false);
  const [backendOnline, setBackendOnline] = useState<boolean | null>(null);

  const [simulateError, setSimulateError] = useState<SimulateErrorType>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  // Phase 5 Interactive Pipeline State Machine
  const [selectedPresetId, setSelectedPresetId] = useState<string | null>(
    DEMO_PRESETS[0].id,
  );
  const [rawTranscript, setRawTranscript] = useState<string>(
    DEMO_PRESETS[0].transcript,
  );
  const [workflowStage, setWorkflowStage] = useState<WorkflowStage>("IDLE");
  const [activeIncidentId, setActiveIncidentId] = useState<string>("INC-0000");
  const [extractedTranscript, setExtractedTranscript] = useState<string>("");
  const [extractedIntel, setExtractedIntel] =
    useState<ExtractedIntelResponse | null>(null);
  const [draftOrigin, setDraftOrigin] = useState<"ai" | "manual_fallback">(
    "ai",
  );
  const [apiFailoverReason, setApiFailoverReason] = useState<string | null>(
    null,
  );
  const [editableDraft, setEditableDraft] = useState<EditableRouteDraft | null>(
    null,
  );
  const [isDraftEdited, setIsDraftEdited] = useState<boolean>(false);

  const [hybridRoute, setHybridRoute] = useState<RouteResponse | null>(null);
  const [isRouting, setIsRouting] = useState<boolean>(false);

  const [baselineEnabled, setBaselineEnabled] = useState<boolean>(false);
  const [baselineLoading, setBaselineLoading] = useState<boolean>(false);
  const [baselineResult, setBaselineResult] =
    useState<BaselineRouteResponse | null>(null);

  const [telemetry, setTelemetry] = useState<Telemetry | null>(null);

  const showToast = useCallback((next: Omit<ToastMessage, "id">) => {
    setToast({
      ...next,
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    });
  }, []);

  const refreshLogs = useCallback(async () => {
    setLogsLoading(true);
    try {
      const latest = await getLogs(50);
      setAuditLogs(latest);
      setBackendOnline(true);
    } catch (err) {
      showToast({
        tone: "warning",
        title: "Audit Log Refresh Failed",
        detail:
          err instanceof Error
            ? err.message
            : "Could not read persisted SQLite logs.",
      });
    } finally {
      setLogsLoading(false);
    }
  }, [showToast]);

  const persistAndRefreshLog = useCallback(
    async (payload: AuditLogCreate) => {
      try {
        await createLog(payload);
        const latest = await getLogs(50);
        setAuditLogs(latest);
        setBackendOnline(true);
      } catch (err) {
        showToast({
          tone: "warning",
          title: "Audit Log Persistence Warning",
          detail:
            err instanceof Error
              ? err.message
              : "Failed to save audit log record to SQLite.",
        });
      }
    },
    [showToast],
  );

  const bootstrapConsole = useCallback(async () => {
    setGraphLoading(true);
    setKeyLoading(true);
    setLogsLoading(true);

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
    setLogsLoading(false);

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
    setBaselineEnabled(false);
    setBaselineResult(null);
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

  const resetWorkflowState = useCallback(() => {
    setWorkflowStage("IDLE");
    setExtractedTranscript("");
    setExtractedIntel(null);
    setEditableDraft(null);
    setIsDraftEdited(false);
    setDraftOrigin("ai");
    setApiFailoverReason(null);
    setHybridRoute(null);
    setBaselineEnabled(false);
    setBaselineResult(null);
    setTelemetry(null);
  }, []);

  const handleSelectPreset = (preset: DemoPreset) => {
    if (workflowStage === "EXTRACTING" || isRouting || baselineLoading) {
      return;
    }
    setSelectedPresetId(preset.id);
    setRawTranscript(preset.transcript);
    resetWorkflowState();
    setToast(null);
  };

  const handleChangeTranscript = (value: string) => {
    setRawTranscript(value);
    const matchingPreset = DEMO_PRESETS.find(
      (p) => p.transcript.trim() === value.trim(),
    );
    setSelectedPresetId(matchingPreset ? matchingPreset.id : null);
  };

  const handleClearTranscript = () => {
    if (workflowStage === "EXTRACTING") return;
    setRawTranscript("");
    setSelectedPresetId(null);
    resetWorkflowState();
    setToast(null);
  };

  const enterManualMode = useCallback(
    (failoverReason: string | null) => {
      setDraftOrigin("manual_fallback");
      setApiFailoverReason(failoverReason);
      setActiveIncidentId(generateManualIncidentId());
      setExtractedTranscript("");
      setExtractedIntel(null);
      setHybridRoute(null);
      setBaselineEnabled(false);
      setBaselineResult(null);
      setEditableDraft({
        start_node: "S1",
        target_node: "S19",
        asset_type: "ambulance",
        hazards: [],
      });
      setIsDraftEdited(false);
      setWorkflowStage("MANUAL_FALLBACK");
    },
    [],
  );

  const handleEnterManualMode = () => {
    if (workflowStage === "EXTRACTING") return;
    setTelemetry(null);
    enterManualMode(null);
    showToast({
      tone: "info",
      title: "Manual Entry Mode Unlocked",
      detail:
        "Configure dispatch endpoints, asset type, and hazards directly for deterministic NetworkX Dijkstra routing.",
    });
  };

  const handleProcessReport = async () => {
    const trimmed = rawTranscript.trim();
    if (!trimmed || workflowStage === "EXTRACTING") {
      return;
    }

    setWorkflowStage("EXTRACTING");
    setExtractedTranscript("");
    setExtractedIntel(null);
    setEditableDraft(null);
    setIsDraftEdited(false);
    setDraftOrigin("ai");
    setApiFailoverReason(null);
    setHybridRoute(null);
    setBaselineEnabled(false);
    setBaselineResult(null);
    setToast(null);

    try {
      const intel = await extractIntel({
        transcript: trimmed,
        simulate_error: simulateError,
      });

      setBackendOnline(true);
      setExtractedTranscript(trimmed);
      setExtractedIntel(intel);
      setTelemetry(intel.telemetry);
      setActiveIncidentId(intel.incident_id);

      if (intel.status === "invalid_input") {
        setWorkflowStage("INVALID_INPUT");
        setEditableDraft(null);

        const missingList =
          intel.missing_requirements.length > 0
            ? intel.missing_requirements.join(", ")
            : "target, asset_requested, hazard_location";

        showToast({
          tone: "error",
          title: "More Intel Required (Invalid Input)",
          detail: `Routing locked. Missing actionable requirements: ${missingList}.`,
          retriesAttempted: intel.telemetry.retries_attempted,
        });

        await persistAndRefreshLog({
          incident_id: intel.incident_id,
          raw_transcript: trimmed,
          ai_extracted_json: JSON.stringify(intel),
          operator_action: "INVALID_INPUT",
          routing_mode: "HYBRID",
          asset_type: intel.asset_requested,
          start_node: intel.start_node,
          target_node: intel.target,
          final_route_json: "null",
          total_time_mins: null,
          baseline_violations_json: "[]",
          extraction_latency_s: intel.telemetry.extraction_latency_s,
          compute_latency_ms: 0,
          actual_cost_usd: intel.telemetry.actual_cost_usd,
          estimated_commercial_cost_usd:
            intel.telemetry.estimated_commercial_cost_usd,
          retries_attempted: intel.telemetry.retries_attempted,
        });
        return;
      }

      const normalizedStart = normalizeNodeId(intel.start_node, graph) ?? "S1";
      const normalizedTarget = normalizeNodeId(intel.target, graph) ?? "";

      const initialDraft: EditableRouteDraft = {
        start_node: normalizedStart,
        target_node: normalizedTarget,
        asset_type: intel.asset_requested ?? "ambulance",
        hazards: intel.confirmed_hazards.map((h) => ({
          location: normalizeHazardLocationOption(h.location, graph),
          hazard: h.hazard,
          blocks_ground: h.blocks_ground,
          blocks_air: h.blocks_air,
          evidence_quote: h.evidence_quote ?? null,
        })),
      };

      setEditableDraft(initialDraft);
      setIsDraftEdited(false);
      setWorkflowStage("AWAITING_HITL");

      if (intel.telemetry.retries_attempted > 0) {
        showToast({
          tone: "warning",
          title: "Agnes Extraction Recovered After Retry",
          detail: `Paused for HITL verification (${intel.incident_id}). Review provenance and click Approve & Calculate Route.`,
          retriesAttempted: intel.telemetry.retries_attempted,
        });
      } else {
        showToast({
          tone: "info",
          title: `Intel Extracted (${intel.incident_id}) — HITL Review Required`,
          detail:
            "Verify highlighted provenance, rumors, and asset physics before approving route calculation.",
        });
      }
    } catch (err) {
      const apiErr =
        err instanceof ApiClientError
          ? err
          : new ApiClientError(0, {
              error_code: "EXTRACTION_FAILED",
              message:
                err instanceof Error
                  ? err.message
                  : "Extraction request failed.",
              retries_attempted: 0,
              manual_fallback_available: true,
            });

      if (apiErr.status > 0) {
        setBackendOnline(true);
      } else {
        setBackendOnline(false);
      }

      setTelemetry({
        extraction_latency_s: 0,
        prompt_tokens: 0,
        completion_tokens: 0,
        token_source: "local_estimate",
        actual_cost_usd: 0,
        estimated_commercial_cost_usd: 0,
        retries_attempted: apiErr.retriesAttempted,
      });

      showToast({
        tone: "error",
        title: `Agnes Extraction Failed (${apiErr.errorCode})`,
        detail: `${apiErr.message} Manual Entry Fallback unlocked for zero-AI deterministic routing.`,
        retriesAttempted: apiErr.retriesAttempted,
      });

      enterManualMode(
        `Failover triggered after ${apiErr.errorCode} (${apiErr.retriesAttempted} ${apiErr.retriesAttempted === 1 ? "retry" : "retries"} attempted). Select sectors and hazards manually to route via NetworkX.`,
      );
    }
  };

  const handleChangeDraft = (next: EditableRouteDraft) => {
    setEditableDraft(next);
    setIsDraftEdited(true);
    setBaselineEnabled(false);
    setBaselineResult(null);
  };

  const handleReject = async () => {
    if (isRouting || workflowStage === "EXTRACTING") return;

    const snapshotIncidentId =
      extractedIntel?.incident_id ?? activeIncidentId;
    const snapshotTranscript =
      rawTranscript.trim() || "[Rejected Dispatch Draft]";
    const snapshotExtractedJson = extractedIntel
      ? JSON.stringify(extractedIntel)
      : JSON.stringify({ mode: "manual_fallback" });
    const snapshotDraft = editableDraft;
    const snapshotTelemetry = telemetry;

    resetWorkflowState();

    showToast({
      tone: "info",
      title: `Dispatch Rejected (${snapshotIncidentId})`,
      detail:
        "Draft discarded without routing. Operator rejection persisted to SQLite audit log.",
    });

    await persistAndRefreshLog({
      incident_id: snapshotIncidentId,
      raw_transcript: snapshotTranscript,
      ai_extracted_json: snapshotExtractedJson,
      operator_action: "REJECTED",
      routing_mode: "HYBRID",
      asset_type:
        snapshotDraft?.asset_type ?? extractedIntel?.asset_requested ?? null,
      start_node:
        snapshotDraft?.start_node ?? extractedIntel?.start_node ?? null,
      target_node:
        snapshotDraft?.target_node ?? extractedIntel?.target ?? null,
      final_route_json: "null",
      total_time_mins: null,
      baseline_violations_json: "[]",
      extraction_latency_s: snapshotTelemetry?.extraction_latency_s ?? 0,
      compute_latency_ms: 0,
      actual_cost_usd: snapshotTelemetry?.actual_cost_usd ?? 0,
      estimated_commercial_cost_usd:
        snapshotTelemetry?.estimated_commercial_cost_usd ?? 0,
      retries_attempted: snapshotTelemetry?.retries_attempted ?? 0,
    });
  };

  const handleApproveAndRoute = async () => {
    if (
      !editableDraft ||
      !editableDraft.start_node.trim() ||
      !editableDraft.target_node.trim() ||
      isRouting
    ) {
      return;
    }

    setIsRouting(true);
    setBaselineEnabled(false);
    setBaselineResult(null);

    try {
      const routeRes = await computeRoute({
        start_node: editableDraft.start_node,
        target_node: editableDraft.target_node,
        asset_type: editableDraft.asset_type,
        hazards: editableDraft.hazards,
      });

      setBackendOnline(true);
      setHybridRoute(routeRes);
      setWorkflowStage("ROUTED");

      if (routeRes.error) {
        showToast({
          tone: "error",
          title: "NO FEASIBLE ROUTE AVAILABLE.",
          detail: `NetworkX confirmed all safe corridors from ${editableDraft.start_node} to ${editableDraft.target_node} are severed for ${editableDraft.asset_type}.`,
        });
      } else {
        showToast({
          tone: "success",
          title: `Optimal Hybrid Route Computed (${routeRes.total_time_mins} mins)`,
          detail: `${editableDraft.asset_type.toUpperCase()} path: ${routeRes.route?.join(" → ")} · ${routeRes.compute_latency_ms.toFixed(2)} ms`,
        });
      }

      const operatorAction: OperatorActionType =
        draftOrigin === "manual_fallback"
          ? "API_FALLBACK"
          : isDraftEdited
            ? "REVISED_AND_APPROVED"
            : "APPROVED";

      await persistAndRefreshLog({
        incident_id: extractedIntel?.incident_id ?? activeIncidentId,
        raw_transcript: rawTranscript.trim() || "[Manual Entry Dispatch]",
        ai_extracted_json: extractedIntel
          ? JSON.stringify(extractedIntel)
          : JSON.stringify({ mode: "manual_fallback" }),
        operator_action: operatorAction,
        routing_mode: "HYBRID",
        asset_type: editableDraft.asset_type,
        start_node: editableDraft.start_node,
        target_node: editableDraft.target_node,
        final_route_json: JSON.stringify(routeRes.route),
        total_time_mins: routeRes.total_time_mins,
        baseline_violations_json: "[]",
        extraction_latency_s: telemetry?.extraction_latency_s ?? 0,
        compute_latency_ms: routeRes.compute_latency_ms,
        actual_cost_usd: telemetry?.actual_cost_usd ?? 0,
        estimated_commercial_cost_usd:
          telemetry?.estimated_commercial_cost_usd ?? 0,
        retries_attempted: telemetry?.retries_attempted ?? 0,
      });
    } catch (err) {
      const msg =
        err instanceof ApiClientError || err instanceof Error
          ? err.message
          : "Deterministic route computation failed.";
      showToast({
        tone: "error",
        title: "Route Calculation Failed",
        detail: msg,
      });
    } finally {
      setIsRouting(false);
    }
  };

  const handleToggleBaseline = async (nextEnabled: boolean) => {
    if (!nextEnabled) {
      setBaselineEnabled(false);
      return;
    }

    if (!hybridRoute || !editableDraft || baselineLoading) {
      return;
    }

    if (baselineResult) {
      setBaselineEnabled(true);
      return;
    }

    setBaselineLoading(true);
    try {
      const baseRes = await computeBaselineRoute({
        start_node: editableDraft.start_node,
        target_node: editableDraft.target_node,
        asset_type: editableDraft.asset_type,
        hazards: editableDraft.hazards,
        simulate_error: simulateError,
      });

      setBackendOnline(true);
      setBaselineResult(baseRes);
      setBaselineEnabled(true);

      if (baseRes.violations.length > 0) {
        showToast({
          tone: "warning",
          title: `AI-Only Baseline Flagged (${baseRes.violations.length} violation${baseRes.violations.length === 1 ? "" : "s"})`,
          detail: `Direct LLM violations: ${baseRes.violations.join(", ")}. Deterministic NetworkX path remained 100% hazard-free.`,
          retriesAttempted: baseRes.telemetry.retries_attempted,
        });
      } else {
        showToast({
          tone: "info",
          title: "AI-Only Baseline Comparison Complete",
          detail: `Agnes direct routing took ${baseRes.ai_latency_ms.toFixed(0)} ms vs ${baseRes.py_latency_ms.toFixed(2)} ms deterministic Python.`,
          retriesAttempted: baseRes.telemetry.retries_attempted,
        });
      }

      const operatorAction: OperatorActionType =
        draftOrigin === "manual_fallback"
          ? "API_FALLBACK"
          : isDraftEdited
            ? "REVISED_AND_APPROVED"
            : "APPROVED";

      await persistAndRefreshLog({
        incident_id: extractedIntel?.incident_id ?? activeIncidentId,
        raw_transcript: rawTranscript.trim() || "[Manual Entry Dispatch]",
        ai_extracted_json: extractedIntel
          ? JSON.stringify(extractedIntel)
          : JSON.stringify({ mode: "manual_fallback" }),
        operator_action: operatorAction,
        routing_mode: "HYBRID_PLUS_BASELINE",
        asset_type: editableDraft.asset_type,
        start_node: editableDraft.start_node,
        target_node: editableDraft.target_node,
        final_route_json: JSON.stringify(hybridRoute.route),
        total_time_mins: hybridRoute.total_time_mins,
        baseline_violations_json: JSON.stringify(baseRes.violations),
        extraction_latency_s: telemetry?.extraction_latency_s ?? 0,
        compute_latency_ms: baseRes.py_latency_ms,
        actual_cost_usd: Number(
          (
            (telemetry?.actual_cost_usd ?? 0) +
            baseRes.telemetry.actual_cost_usd
          ).toFixed(6),
        ),
        estimated_commercial_cost_usd: Number(
          (
            (telemetry?.estimated_commercial_cost_usd ?? 0) +
            baseRes.telemetry.estimated_commercial_cost_usd
          ).toFixed(6),
        ),
        retries_attempted:
          (telemetry?.retries_attempted ?? 0) +
          baseRes.telemetry.retries_attempted,
      });
    } catch (err) {
      setBaselineEnabled(false);
      setBaselineResult(null);

      const apiErr =
        err instanceof ApiClientError
          ? err
          : new ApiClientError(0, {
              error_code: "BASELINE_FAILED",
              message:
                err instanceof Error
                  ? err.message
                  : "Baseline overlay request failed.",
              retries_attempted: 0,
              manual_fallback_available: false,
            });

      showToast({
        tone: "error",
        title: `AI-Only Baseline Unavailable (${apiErr.errorCode})`,
        detail: `${apiErr.message} Deterministic Hybrid route remains active.`,
        retriesAttempted: apiErr.retriesAttempted,
      });
    } finally {
      setBaselineLoading(false);
    }
  };

  // Derive preview blocked edges/nodes while in HITL/Manual review before routing,
  // and authoritative Python-filtered blocks once routed.
  const activeBlockedOverlay = useMemo(() => {
    if (hybridRoute) {
      return {
        blockedEdges: hybridRoute.blocked_edges,
        blockedNodes: hybridRoute.blocked_nodes,
      };
    }

    if (!editableDraft) {
      return { blockedEdges: [] as string[][], blockedNodes: [] as string[] };
    }

    const blockedEdges: string[][] = [];
    const blockedNodes: string[] = [];

    for (const h of editableDraft.hazards) {
      const blocksActiveAsset =
        editableDraft.asset_type === "drone" ? h.blocks_air : h.blocks_ground;
      if (!blocksActiveAsset) continue;

      const resolved = resolveAliasEntry(h.location, graph);
      if (!resolved) continue;

      if (resolved.alias.type === "edge" && Array.isArray(resolved.alias.ref)) {
        blockedEdges.push(resolved.alias.ref);
      } else if (
        resolved.alias.type === "node" &&
        typeof resolved.alias.ref === "string"
      ) {
        blockedNodes.push(resolved.alias.ref.toUpperCase());
      }
    }

    return { blockedEdges, blockedNodes };
  }, [hybridRoute, editableDraft, graph]);

  const activeRumorNodes = useMemo(() => {
    if (!extractedIntel) return [];
    const nodes: string[] = [];
    for (const rumor of extractedIntel.unconfirmed_rumors) {
      if (!rumor.location) continue;
      const resolved = resolveAliasEntry(rumor.location, graph);
      if (
        resolved &&
        resolved.alias.type === "node" &&
        typeof resolved.alias.ref === "string"
      ) {
        nodes.push(resolved.alias.ref.toUpperCase());
      }
    }
    return Array.from(new Set(nodes));
  }, [extractedIntel, graph]);

  const isExtracting = workflowStage === "EXTRACTING";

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

        {/* Split Tactical Workspace */}
        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
          {/* Left Pane: Report Ingestion, Verbatim Provenance & HITL Gate */}
          <div className="flex flex-col gap-4 lg:col-span-5">
            <ReportInputPanel
              transcript={rawTranscript}
              selectedPresetId={selectedPresetId}
              workflowStage={workflowStage}
              isExtracting={isExtracting}
              onChangeTranscript={handleChangeTranscript}
              onSelectPreset={handleSelectPreset}
              onProcessReport={() => void handleProcessReport()}
              onEnterManualMode={handleEnterManualMode}
              onClearTranscript={handleClearTranscript}
            />

            {extractedIntel && (
              <ProvenanceViewer
                transcript={extractedTranscript}
                extractedIntel={extractedIntel}
              />
            )}

            <HitlReviewForm
              graph={graph}
              workflowStage={workflowStage}
              extractedIntel={extractedIntel}
              draft={editableDraft}
              isDraftEdited={isDraftEdited}
              hasRouted={hybridRoute !== null}
              isRouting={isRouting}
              isExtracting={isExtracting}
              apiFailoverReason={apiFailoverReason}
              onChangeDraft={handleChangeDraft}
              onApproveAndRoute={() => void handleApproveAndRoute()}
              onReject={() => void handleReject()}
              onSwitchToManualFallback={() =>
                enterManualMode(
                  "Operator manually bypassed invalid-input gate for deterministic offline routing.",
                )
              }
            />
          </div>

          {/* Right Pane: Custom 600x600 SVG Tactical Map & Verdict Comparison */}
          <div className="lg:col-span-7">
            <DisasterGridMap
              graph={graph}
              graphLoading={graphLoading}
              startNode={editableDraft?.start_node ?? "S1"}
              targetNode={editableDraft?.target_node ?? null}
              blockedEdges={activeBlockedOverlay.blockedEdges}
              blockedNodes={activeBlockedOverlay.blockedNodes}
              rumorNodes={activeRumorNodes}
              hybridRoute={hybridRoute}
              baselineEnabled={baselineEnabled}
              baselineLoading={baselineLoading}
              baselineResult={baselineEnabled ? baselineResult : null}
              onToggleBaseline={(next) => void handleToggleBaseline(next)}
            />
          </div>
        </div>

        {/* Live Cost & Latency Telemetry Strip */}
        <TelemetryStrip
          telemetry={telemetry}
          hybridRoute={hybridRoute}
          baselineResult={baselineResult}
          baselineEnabled={baselineEnabled}
        />

        {/* SQLite-Backed Mission Audit Log Window + Export */}
        <AuditLogWindow
          logs={auditLogs}
          loading={logsLoading}
          onRefreshLogs={() => void refreshLogs()}
        />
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
