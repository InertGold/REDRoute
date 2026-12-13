import React, { useMemo } from "react";
import {
  AlertOctagon,
  AlertTriangle,
  Ambulance,
  Ban,
  CheckCircle2,
  Cpu,
  Edit3,
  Loader2,
  Plane,
  Plus,
  RotateCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Truck,
  XCircle,
} from "lucide-react";
import type {
  AssetType,
  EditableRouteDraft,
  ExtractedIntelResponse,
  GraphDefinitionResponse,
  HazardInput,
  WorkflowStage,
} from "../types";

export interface HitlReviewFormProps {
  graph: GraphDefinitionResponse | null;
  workflowStage: WorkflowStage;
  extractedIntel: ExtractedIntelResponse | null;
  draft: EditableRouteDraft | null;
  isDraftEdited: boolean;
  hasRouted: boolean;
  isRouting: boolean;
  isExtracting: boolean;
  apiFailoverReason: string | null;
  onChangeDraft: (next: EditableRouteDraft) => void;
  onApproveAndRoute: () => void;
  onReject: () => void;
  onSwitchToManualFallback: () => void;
}

interface NodeOption {
  id: string;
  label: string;
}

interface EdgeOption {
  name: string;
  label: string;
}

const FALLBACK_BENGALURU_HUBS: Array<{ id: string; name: string; category: string }> = [
  { id: "B01", name: "Majestic / Command HQ", category: "hq" },
  { id: "B02", name: "Cubbon Park", category: "shelter" },
  { id: "B03", name: "MG Road", category: "junction" },
  { id: "B04", name: "Church Street", category: "hub" },
  { id: "B05", name: "Shivajinagar", category: "hub" },
  { id: "B06", name: "Richmond Circle", category: "junction" },
  { id: "B07", name: "Lalbagh", category: "shelter" },
  { id: "B08", name: "Victoria Hospital", category: "hospital" },
  { id: "B09", name: "Shantinagar", category: "hub" },
  { id: "B10", name: "Ulsoor", category: "hub" },
  { id: "B11", name: "Indiranagar 100ft Rd", category: "junction" },
  { id: "B12", name: "Domlur Flyover", category: "junction" },
  { id: "B13", name: "Manipal Hospital", category: "hospital" },
  { id: "B14", name: "Koramangala Sony Signal", category: "junction" },
  { id: "B15", name: "St. John's Hospital", category: "hospital" },
  { id: "B16", name: "Silk Board Junction", category: "junction" },
  { id: "B17", name: "BTM Layout", category: "shelter" },
  { id: "B18", name: "Jayanagar 4th Block", category: "shelter" },
  { id: "B19", name: "Dairy Circle", category: "junction" },
  { id: "B20", name: "Mekhri Circle", category: "junction" },
  { id: "B21", name: "Hebbal Flyover", category: "junction" },
  { id: "B22", name: "Yeshwanthpur", category: "hub" },
  { id: "B23", name: "Malleswaram", category: "hub" },
  { id: "B24", name: "Rajajinagar", category: "hub" },
  { id: "B25", name: "Vijayanagar", category: "shelter" },
  { id: "B26", name: "Banashankari", category: "hub" },
  { id: "B27", name: "HSR Layout", category: "shelter" },
  { id: "B28", name: "Bellandur / ORR", category: "hub" },
];

const FALLBACK_EDGE_LANDMARKS: EdgeOption[] = [
  { name: "Domlur Flyover", label: "Domlur Flyover (B12 ↔ B14)" },
  { name: "Silk Board Flyover", label: "Silk Board Flyover (B15 ↔ B16)" },
  { name: "Outer Ring Road", label: "Outer Ring Road (4 segments)" },
  { name: "MG Road", label: "MG Road (2 segments)" },
  { name: "Old Airport Road", label: "Old Airport Road (2 segments)" },
  { name: "Residency Road", label: "Residency Road (B04 ↔ B06)" },
  { name: "Hosur Road", label: "Hosur Road (2 segments)" },
  { name: "100ft Road", label: "100ft Road (B11 ↔ B12)" },
  { name: "Bannerghatta Road", label: "Bannerghatta Road (B17 ↔ B19)" },
  { name: "Ballari Road", label: "Ballari Road (2 segments)" },
];

const ASSET_OPTIONS: Array<{
  value: AssetType;
  label: string;
  sublabel: string;
  icon: React.ReactNode;
}> = [
  {
    value: "ambulance",
    label: "Ambulance",
    sublabel: "Ground physics",
    icon: <Ambulance className="h-3.5 w-3.5" />,
  },
  {
    value: "truck",
    label: "Rescue Truck",
    sublabel: "Ground physics",
    icon: <Truck className="h-3.5 w-3.5" />,
  },
  {
    value: "drone",
    label: "Drone",
    sublabel: "Air physics",
    icon: <Plane className="h-3.5 w-3.5" />,
  },
];

function formatHubOptionLabel(id: string, name: string, category: string): string {
  if (category === "hospital") {
    return `${id} — ${name} [Hospital]`;
  }
  return `${id} — ${name}`;
}

function buildNodeOptions(graph: GraphDefinitionResponse | null): NodeOption[] {
  if (graph && graph.nodes.length > 0) {
    return [...graph.nodes]
      .sort((a, b) => {
        const na = parseInt(a.id.replace(/\D+/g, ""), 10) || 0;
        const nb = parseInt(b.id.replace(/\D+/g, ""), 10) || 0;
        return na - nb;
      })
      .map((node) => ({
        id: node.id,
        label: formatHubOptionLabel(node.id, node.name, node.category),
      }));
  }

  return FALLBACK_BENGALURU_HUBS.map((hub) => ({
    id: hub.id,
    label: formatHubOptionLabel(hub.id, hub.name, hub.category),
  }));
}

function buildEdgeOptions(graph: GraphDefinitionResponse | null): EdgeOption[] {
  if (graph && graph.edges.length > 0) {
    const grouped = new Map<string, Array<{ u: string; v: string }>>();
    for (const edge of graph.edges) {
      const list = grouped.get(edge.label) ?? [];
      list.push({ u: edge.u, v: edge.v });
      grouped.set(edge.label, list);
    }

    return Array.from(grouped.entries()).map(([name, segs]) => ({
      name,
      label:
        segs.length === 1
          ? `${name} (${segs[0].u} ↔ ${segs[0].v})`
          : `${name} (${segs.length} segments)`,
    }));
  }

  if (graph) {
    const entries = Object.entries(graph.landmark_aliases).filter(
      ([, alias]) => alias.type === "edge",
    );
    if (entries.length > 0) {
      return entries.map(([name, alias]) => {
        if (Array.isArray(alias.ref)) {
          if (alias.ref.length > 0 && Array.isArray(alias.ref[0])) {
            return {
              name,
              label: `${name} (${alias.ref.length} segments)`,
            };
          }
          if (alias.ref.length >= 2) {
            return {
              name,
              label: `${name} (${String(alias.ref[0])} ↔ ${String(alias.ref[1])})`,
            };
          }
        }
        return { name, label: name };
      });
    }
  }

  return FALLBACK_EDGE_LANDMARKS;
}

function getConfidenceTone(score: number): {
  barClass: string;
  textClass: string;
  label: string;
} {
  if (score >= 0.75) {
    return {
      barClass: "bg-emerald-500",
      textClass: "text-emerald-300",
      label: "HIGH",
    };
  }
  if (score >= 0.45) {
    return {
      barClass: "bg-amber-500",
      textClass: "text-amber-300",
      label: "MODERATE",
    };
  }
  return {
    barClass: "bg-red-500",
    textClass: "text-red-300",
    label: "LOW",
  };
}

export const HitlReviewForm: React.FC<HitlReviewFormProps> = ({
  graph,
  workflowStage,
  extractedIntel,
  draft,
  isDraftEdited,
  hasRouted,
  isRouting,
  isExtracting,
  apiFailoverReason,
  onChangeDraft,
  onApproveAndRoute,
  onReject,
  onSwitchToManualFallback,
}) => {
  const nodeOptions = useMemo(() => buildNodeOptions(graph), [graph]);
  const edgeOptions = useMemo(() => buildEdgeOptions(graph), [graph]);

  const knownLocationValues = useMemo(() => {
    const set = new Set<string>();
    for (const e of edgeOptions) set.add(e.name);
    for (const n of nodeOptions) set.add(n.id);
    return set;
  }, [edgeOptions, nodeOptions]);

  const isInvalidInput =
    workflowStage === "INVALID_INPUT" ||
    extractedIntel?.status === "invalid_input";
  const isManualFallback =
    workflowStage === "MANUAL_FALLBACK" || apiFailoverReason !== null;

  const updateHazardRow = (index: number, patch: Partial<HazardInput>) => {
    if (!draft) return;
    const nextHazards = draft.hazards.map((item, idx) =>
      idx === index ? { ...item, ...patch } : item,
    );
    onChangeDraft({ ...draft, hazards: nextHazards });
  };

  const addHazardRow = () => {
    if (!draft) return;
    const defaultLocation = edgeOptions[0]?.name ?? "Domlur Flyover";
    const newRow: HazardInput = {
      location: defaultLocation,
      hazard: "reported blockage",
      blocks_ground: true,
      blocks_air: false,
      evidence_quote: null,
    };
    onChangeDraft({ ...draft, hazards: [...draft.hazards, newRow] });
  };

  const removeHazardRow = (index: number) => {
    if (!draft) return;
    onChangeDraft({
      ...draft,
      hazards: draft.hazards.filter((_, idx) => idx !== index),
    });
  };

  // Standby state before extraction or manual entry
  if (
    workflowStage === "IDLE" ||
    workflowStage === "EXTRACTING" ||
    (!draft && !isInvalidInput)
  ) {
    return (
      <section
        aria-label="Human-in-the-Loop Dispatch Review"
        className="rounded-md border border-[#1B263B] bg-[#0B111C]"
      >
        <div className="flex items-center justify-between gap-2 border-b border-[#1B263B] bg-[#0D1523] px-4 py-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-blue-400" />
            <div>
              <h2 className="text-sm font-semibold tracking-tight text-slate-100">
                HITL Review &amp; Dispatch Gate
              </h2>
              <p className="font-mono text-[11px] text-slate-400">
                Mandatory operator verification before NetworkX Dijkstra
              </p>
            </div>
          </div>
          <span className="rounded border border-[#24344E] bg-[#0A1220] px-2 py-0.5 font-mono text-[10px] text-slate-400">
            GATE LOCKED
          </span>
        </div>

        <div className="p-4">
          <div className="flex items-start gap-3 rounded border border-dashed border-[#24344E] bg-[#070D17] p-3.5">
            {workflowStage === "EXTRACTING" ? (
              <>
                <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-blue-400" />
                <div className="space-y-1 text-xs">
                  <p className="font-semibold text-blue-100">
                    Extracting structured disaster intelligence...
                  </p>
                  <p className="text-slate-400">
                    Pipeline will pause automatically after extraction for human
                    review and physics confirmation.
                  </p>
                </div>
              </>
            ) : (
              <>
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                <div className="space-y-1 text-xs">
                  <p className="font-semibold text-slate-200">
                    Awaiting Field Intel Extraction
                  </p>
                  <p className="leading-relaxed text-slate-400">
                    Click{" "}
                    <strong className="text-slate-300">Process Field Report</strong>{" "}
                    to populate the editable Bengaluru dispatch draft, choose{" "}
                    <strong className="text-slate-300">Manual Entry Mode</strong>,
                    or click any arterial road on the map to toggle a hazard.
                  </p>
                </div>
              </>
            )}
          </div>
        </div>
      </section>
    );
  }

  // Invalid Input State (Red "More Intel Required" card, Approve locked)
  if (isInvalidInput && extractedIntel) {
    const missingItems =
      extractedIntel.missing_requirements.length > 0
        ? extractedIntel.missing_requirements
        : ["target", "asset_requested", "hazard_location"];

    return (
      <section
        aria-label="Invalid Input Gate — More Intel Required"
        className="rounded-md border border-red-500/60 bg-[#0B111C]"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-red-500/40 bg-[#1B090E] px-4 py-3">
          <div className="flex items-center gap-2">
            <AlertOctagon className="h-4 w-4 text-red-400" />
            <div>
              <h2 className="text-sm font-semibold tracking-tight text-red-100">
                More Intel Required
              </h2>
              <p className="font-mono text-[11px] text-red-300/85">
                {extractedIntel.incident_id} · status: invalid_input · Routing
                Halted
              </p>
            </div>
          </div>

          <span className="rounded border border-red-500/60 bg-red-950/75 px-2 py-0.5 font-mono text-[10px] font-semibold text-red-200">
            DISPATCH LOCKED
          </span>
        </div>

        <div className="space-y-4 p-4">
          <div
            role="alert"
            className="rounded border border-red-500/50 bg-[#180A0F] p-3.5"
          >
            <p className="text-xs font-semibold text-red-200">
              Agnes flagged this radio report as vague or non-actionable.
            </p>
            <p className="mt-1 text-xs leading-relaxed text-slate-300">
              Deterministic routing is locked until a valid destination hub, asset
              type, and actionable hazard intelligence are confirmed.
            </p>

            <div className="mt-3 space-y-1.5">
              <span className="block font-mono text-[10px] font-semibold uppercase tracking-wider text-red-300">
                Missing Requirements
              </span>
              <div className="flex flex-wrap gap-1.5">
                {missingItems.map((req, idx) => (
                  <span
                    key={`${req}-${idx}`}
                    className="inline-flex items-center gap-1 rounded border border-red-500/55 bg-red-950/60 px-2 py-1 font-mono text-[11px] font-semibold text-red-100"
                  >
                    <XCircle className="h-3 w-3 text-red-400" />
                    <span>{req}</span>
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* Confidence Meter */}
          <div className="rounded border border-[#1B263B] bg-[#070D17] px-3 py-2.5">
            <div className="flex items-center justify-between font-mono text-[11px]">
              <span className="text-slate-400">Extraction Confidence</span>
              <span className="font-semibold text-red-300 tabular-nums">
                {Math.round(extractedIntel.confidence_score * 100)}% (Blocked)
              </span>
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#142034]">
              <div
                className="h-full rounded-full bg-red-500 transition-all duration-200"
                style={{
                  width: `${Math.max(4, Math.min(100, Math.round(extractedIntel.confidence_score * 100)))}%`,
                }}
              />
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled
              aria-disabled="true"
              className="inline-flex flex-1 cursor-not-allowed items-center justify-center gap-1.5 rounded border border-[#24344E] bg-[#131E30] px-4 py-2 text-xs font-semibold text-slate-500"
            >
              <Ban className="h-3.5 w-3.5" />
              <span>Approve &amp; Calculate Route (Locked)</span>
            </button>

            <button
              type="button"
              onClick={onSwitchToManualFallback}
              disabled={isExtracting}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-amber-500/50 bg-amber-950/40 px-3 py-2 text-xs font-medium text-amber-200 transition-colors hover:bg-amber-900/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
            >
              <span>Override Manually</span>
            </button>

            <button
              type="button"
              onClick={onReject}
              disabled={isExtracting}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-[#2B3D5B] bg-[#0E1624] px-3.5 py-2 text-xs font-semibold text-slate-200 transition-colors hover:border-red-500/55 hover:bg-red-950/40 hover:text-red-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
            >
              <XCircle className="h-3.5 w-3.5" />
              <span>Reject</span>
            </button>
          </div>
        </div>
      </section>
    );
  }

  if (!draft) return null;

  const hasEmptyHazardField = draft.hazards.some(
    (h) => !h.location.trim() || !h.hazard.trim(),
  );
  const canApprove =
    !isRouting &&
    !isExtracting &&
    Boolean(draft.start_node.trim()) &&
    Boolean(draft.target_node.trim()) &&
    !hasEmptyHazardField;

  const confidencePct = extractedIntel
    ? Math.round(extractedIntel.confidence_score * 100)
    : null;
  const confidenceTone = getConfidenceTone(extractedIntel?.confidence_score ?? 0);

  return (
    <section
      aria-label="Editable HITL Dispatch Draft"
      className="rounded-md border border-[#1B263B] bg-[#0B111C]"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1B263B] bg-[#0D1523] px-4 py-3">
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="h-4 w-4 text-blue-400" />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold tracking-tight text-slate-100">
                HITL Review &amp; Revise
              </h2>
              {isDraftEdited && (
                <span className="inline-flex items-center gap-1 rounded border border-amber-500/50 bg-amber-950/55 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-200">
                  <Edit3 className="h-2.5 w-2.5" />
                  <span>MODIFIED BY OPERATOR</span>
                </span>
              )}
            </div>
            <p className="font-mono text-[11px] text-slate-400">
              {extractedIntel
                ? `${extractedIntel.incident_id} · Verify extraction before NetworkX Dijkstra`
                : "Offline Manual Dispatch · Bengaluru Deterministic NetworkX Engine"}
            </p>
          </div>
        </div>

        <span
          className={`rounded border px-2 py-0.5 font-mono text-[10px] font-semibold ${
            hasRouted
              ? "border-emerald-500/45 bg-emerald-950/50 text-emerald-200"
              : "border-blue-500/45 bg-blue-950/50 text-blue-200"
          }`}
        >
          {hasRouted ? "ROUTE ACTIVE" : "AWAITING APPROVAL"}
        </span>
      </div>

      <div className="space-y-4 p-4">
        {/* Manual Entry Fallback Banner */}
        {isManualFallback && (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded border border-amber-500/60 border-l-4 border-l-amber-400 bg-[#181207] px-3.5 py-2.5"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <div className="space-y-0.5 text-xs">
              <p className="font-semibold text-amber-100">
                Manual Entry Fallback Active
              </p>
              <p className="leading-relaxed text-amber-200/85">
                {apiFailoverReason ??
                  "Operating in zero-AI manual entry mode. Configure Bengaluru dispatch hubs and hazards below (or click roads directly on the map) to run deterministic Dijkstra routing."}
              </p>
            </div>
          </div>
        )}

        {/* Confidence Score Meter (when extracted by Agnes) */}
        {extractedIntel && confidencePct !== null && (
          <div className="rounded border border-[#1B263B] bg-[#070D17] px-3 py-2">
            <div className="flex items-center justify-between font-mono text-[11px]">
              <span className="text-slate-400">Agnes Extraction Confidence</span>
              <span className={`font-semibold tabular-nums ${confidenceTone.textClass}`}>
                {confidencePct}% ({confidenceTone.label})
              </span>
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#142034]">
              <div
                className={`h-full rounded-full transition-all duration-200 ${confidenceTone.barClass}`}
                style={{ width: `${Math.max(4, Math.min(100, confidencePct))}%` }}
              />
            </div>
          </div>
        )}

        {/* Asset Selector (Vehicle-Aware Physics) */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-300">
              Dispatch Asset &amp; Physics Filter
            </span>
            <span className="font-mono text-[10px] text-slate-400">
              {draft.asset_type === "drone"
                ? "Evaluates blocks_air only"
                : "Evaluates blocks_ground only"}
            </span>
          </div>

          <div
            role="radiogroup"
            aria-label="Select rescue asset"
            className="grid grid-cols-3 gap-2"
          >
            {ASSET_OPTIONS.map((opt) => {
              const selected = draft.asset_type === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={isRouting}
                  onClick={() =>
                    onChangeDraft({ ...draft, asset_type: opt.value })
                  }
                  className={`flex cursor-pointer flex-col items-start rounded border px-2.5 py-2 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 disabled:cursor-not-allowed disabled:opacity-50 ${
                    selected
                      ? "border-blue-500 bg-blue-950/50 text-blue-100"
                      : "border-[#22324B] bg-[#070D17] text-slate-300 hover:border-[#354C70] hover:bg-[#0D1626]"
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-xs font-semibold">
                    {opt.icon}
                    <span>{opt.label}</span>
                  </div>
                  <span className="mt-0.5 font-mono text-[10px] text-slate-400">
                    {opt.sublabel}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Start & Target Hub Dropdowns (B01–B28) */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label
              htmlFor="hitl-start-node"
              className="mb-1 block text-xs font-medium text-slate-300"
            >
              Start Hub
            </label>
            <select
              id="hitl-start-node"
              value={draft.start_node}
              disabled={isRouting}
              onChange={(event) =>
                onChangeDraft({ ...draft, start_node: event.target.value })
              }
              className="w-full rounded border border-[#263650] bg-[#070D17] px-2.5 py-2 font-mono text-xs text-slate-100 focus:border-blue-400 focus:outline-none focus:ring-1 focus:ring-blue-400 disabled:opacity-60"
            >
              {nodeOptions.map((node) => (
                <option key={node.id} value={node.id}>
                  {node.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="hitl-target-node"
              className="mb-1 block text-xs font-medium text-slate-300"
            >
              Target Hub
            </label>
            <select
              id="hitl-target-node"
              value={draft.target_node}
              disabled={isRouting}
              onChange={(event) =>
                onChangeDraft({ ...draft, target_node: event.target.value })
              }
              className={`w-full rounded border bg-[#070D17] px-2.5 py-2 font-mono text-xs text-slate-100 focus:border-blue-400 focus:outline-none focus:ring-1 focus:ring-blue-400 disabled:opacity-60 ${
                !draft.target_node ? "border-red-500/65" : "border-[#263650]"
              }`}
            >
              {!draft.target_node && (
                <option value="">Select target hub...</option>
              )}
              {nodeOptions.map((node) => (
                <option key={node.id} value={node.id}>
                  {node.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Editable Confirmed Hazards List */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-300">
              Confirmed Hazards ({draft.hazards.length})
            </span>
            <button
              type="button"
              disabled={isRouting}
              onClick={addHazardRow}
              className="inline-flex cursor-pointer items-center gap-1 rounded border border-[#2B3D5B] bg-[#0E1624] px-2.5 py-1 font-mono text-[11px] font-semibold text-blue-200 transition-colors hover:border-blue-400/60 hover:bg-[#162238] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Plus className="h-3 w-3" />
              <span>Add Hazard</span>
            </button>
          </div>

          {draft.hazards.length === 0 ? (
            <div className="rounded border border-dashed border-[#24344E] bg-[#070D17] px-3 py-3 text-center font-mono text-[11px] text-slate-400">
              No confirmed hazards active. Click <strong>+ Add Hazard</strong>{" "}
              or click any road on the Bengaluru map to block it.
            </div>
          ) : (
            <div className="space-y-2">
              {draft.hazards.map((hazard, index) => {
                const isUnmapped = !knownLocationValues.has(hazard.location);
                const isMissingText = !hazard.hazard.trim();
                const blocksActiveAsset =
                  draft.asset_type === "drone"
                    ? hazard.blocks_air
                    : hazard.blocks_ground;

                return (
                  <div
                    key={index}
                    className={`rounded border p-2.5 transition-colors ${
                      blocksActiveAsset
                        ? "border-red-500/40 bg-[#140B10]"
                        : "border-[#22324B] bg-[#080E18]"
                    }`}
                  >
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                      {/* Location selector */}
                      <div className="sm:col-span-5">
                        <label
                          htmlFor={`hazard-loc-${index}`}
                          className="mb-1 block font-mono text-[10px] text-slate-400"
                        >
                          Road / Hub Location
                        </label>
                        <select
                          id={`hazard-loc-${index}`}
                          value={hazard.location}
                          disabled={isRouting}
                          onChange={(event) =>
                            updateHazardRow(index, {
                              location: event.target.value,
                            })
                          }
                          className="w-full rounded border border-[#263650] bg-[#060B13] px-2 py-1.5 font-mono text-[11px] text-slate-100 focus:border-blue-400 focus:outline-none focus:ring-1 focus:ring-blue-400"
                        >
                          {isUnmapped && (
                            <optgroup label="Unmapped Extracted Location">
                              <option value={hazard.location}>
                                {hazard.location} (Unmapped)
                              </option>
                            </optgroup>
                          )}
                          <optgroup label="Bengaluru Arterial Roads">
                            {edgeOptions.map((edge) => (
                              <option key={edge.name} value={edge.name}>
                                {edge.label}
                              </option>
                            ))}
                          </optgroup>
                          <optgroup label="Bengaluru Hubs (B01–B28)">
                            {nodeOptions.map((node) => (
                              <option key={node.id} value={node.id}>
                                {node.label}
                              </option>
                            ))}
                          </optgroup>
                        </select>
                      </div>

                      {/* Hazard description input */}
                      <div className="sm:col-span-7">
                        <div className="mb-1 flex items-center justify-between gap-1">
                          <label
                            htmlFor={`hazard-desc-${index}`}
                            className="font-mono text-[10px] text-slate-400"
                          >
                            Hazard Condition
                          </label>
                          {isUnmapped && (
                            <span className="font-mono text-[9px] font-semibold text-amber-300">
                              Unmapped alias
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <input
                            id={`hazard-desc-${index}`}
                            type="text"
                            value={hazard.hazard}
                            disabled={isRouting}
                            onChange={(event) =>
                              updateHazardRow(index, {
                                hazard: event.target.value,
                              })
                            }
                            placeholder="e.g., flooded / collapsed / blocked"
                            className={`w-full rounded border bg-[#060B13] px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-400 focus:outline-none focus:ring-1 focus:ring-blue-400 ${
                              isMissingText
                                ? "border-red-500/75"
                                : "border-[#263650]"
                            }`}
                          />
                          <button
                            type="button"
                            disabled={isRouting}
                            onClick={() => removeHazardRow(index)}
                            aria-label={`Remove hazard ${index + 1}`}
                            title="Delete hazard row"
                            className="cursor-pointer rounded border border-[#2B3D5B] bg-[#0B1320] p-1.5 text-slate-400 transition-colors hover:border-red-500/60 hover:bg-red-950/50 hover:text-red-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400 disabled:cursor-not-allowed disabled:opacity-45"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Physics flags + physics impact pill */}
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-white/5 pt-2">
                      <div className="flex flex-wrap items-center gap-4 text-xs">
                        <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-200">
                          <input
                            type="checkbox"
                            checked={hazard.blocks_ground}
                            disabled={isRouting}
                            onChange={(event) =>
                              updateHazardRow(index, {
                                blocks_ground: event.target.checked,
                              })
                            }
                            className="h-3.5 w-3.5 rounded border-[#334A6E] bg-[#060B13] text-red-500 focus:ring-blue-400"
                          />
                          <span className="font-mono text-[11px]">
                            blocks_ground
                          </span>
                        </label>

                        <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-200">
                          <input
                            type="checkbox"
                            checked={hazard.blocks_air}
                            disabled={isRouting}
                            onChange={(event) =>
                              updateHazardRow(index, {
                                blocks_air: event.target.checked,
                              })
                            }
                            className="h-3.5 w-3.5 rounded border-[#334A6E] bg-[#060B13] text-red-500 focus:ring-blue-400"
                          />
                          <span className="font-mono text-[11px]">
                            blocks_air
                          </span>
                        </label>
                      </div>

                      <span
                        className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                          blocksActiveAsset
                            ? "border-red-500/50 bg-red-950/60 text-red-200"
                            : "border-emerald-500/40 bg-emerald-950/40 text-emerald-200"
                        }`}
                      >
                        {blocksActiveAsset
                          ? `BLOCKS ${draft.asset_type.toUpperCase()}`
                          : `PASSABLE FOR ${draft.asset_type.toUpperCase()}`}
                      </span>
                    </div>

                    {hazard.evidence_quote && (
                      <p className="mt-1.5 truncate font-mono text-[10px] text-slate-400">
                        Quote: &ldquo;{hazard.evidence_quote}&rdquo;
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Read-Only Inspection Cards: Unconfirmed Rumors & Retracted False Alarms */}
        {extractedIntel && (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {/* Unconfirmed Rumors */}
            <div className="rounded border border-amber-500/35 bg-amber-950/15 p-3">
              <div className="mb-2 flex items-center justify-between gap-1.5">
                <span className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-200">
                  <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
                  <span>
                    Unconfirmed Rumors ({extractedIntel.unconfirmed_rumors.length})
                  </span>
                </span>
                <span className="rounded border border-amber-500/35 bg-amber-950/50 px-1.5 py-0.5 font-mono text-[9px] text-amber-300">
                  EXCLUDED
                </span>
              </div>

              {extractedIntel.unconfirmed_rumors.length === 0 ? (
                <p className="font-mono text-[10px] text-slate-400">
                  None detected.
                </p>
              ) : (
                <ul className="space-y-1.5">
                  {extractedIntel.unconfirmed_rumors.map((rumor, idx) => (
                    <li
                      key={idx}
                      className="rounded border border-amber-500/25 bg-[#090D16] p-2 text-[11px]"
                    >
                      <div className="font-mono font-semibold text-amber-200">
                        {rumor.location ?? "Unspecified Hub"}
                      </div>
                      <p className="mt-0.5 text-slate-300">{rumor.summary}</p>
                      {rumor.evidence_quote && (
                        <p className="mt-1 font-mono text-[10px] text-amber-300/80">
                          &ldquo;{rumor.evidence_quote}&rdquo;
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Retracted False Alarms */}
            <div className="rounded border border-[#24344E] bg-[#080D16] p-3">
              <div className="mb-2 flex items-center justify-between gap-1.5">
                <span className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-300">
                  <Cpu className="h-3.5 w-3.5 text-slate-400" />
                  <span>
                    Retracted Alarms (
                    {extractedIntel.retracted_false_alarms.length})
                  </span>
                </span>
                <span className="rounded border border-emerald-500/35 bg-emerald-950/35 px-1.5 py-0.5 font-mono text-[9px] text-emerald-300">
                  PASSABLE
                </span>
              </div>

              {extractedIntel.retracted_false_alarms.length === 0 ? (
                <p className="font-mono text-[10px] text-slate-500">
                  None detected.
                </p>
              ) : (
                <ul className="space-y-1.5">
                  {extractedIntel.retracted_false_alarms.map((ret, idx) => (
                    <li
                      key={idx}
                      className="rounded border border-[#1E2B42] bg-[#060A11] p-2 text-[11px]"
                    >
                      <div className="font-mono font-semibold text-slate-400 line-through">
                        {ret.location ?? "Cleared Corridor"}
                      </div>
                      <p className="mt-0.5 text-slate-400 line-through">
                        {ret.summary}
                      </p>
                      {ret.evidence_quote && (
                        <p className="mt-1 font-mono text-[10px] text-slate-500">
                          &ldquo;{ret.evidence_quote}&rdquo;
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}

        {/* Primary Action Gate: Approve & Calculate / Recalculate vs Reject */}
        <div className="flex flex-wrap items-center gap-2.5 border-t border-[#1B263B] pt-3">
          <button
            type="button"
            disabled={!canApprove}
            onClick={onApproveAndRoute}
            className="inline-flex flex-1 cursor-pointer items-center justify-center gap-2 rounded border border-emerald-500/55 bg-emerald-600 px-4 py-2 text-xs font-semibold tracking-wide text-white transition-colors duration-150 hover:bg-emerald-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 disabled:cursor-not-allowed disabled:border-[#24344E] disabled:bg-[#131E30] disabled:text-slate-500"
          >
            {isRouting ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>Calculating Route...</span>
              </>
            ) : hasRouted ? (
              <>
                <RotateCw className="h-3.5 w-3.5" />
                <span>Recalculate Route</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>Approve &amp; Calculate Route</span>
              </>
            )}
          </button>

          <button
            type="button"
            disabled={isRouting || isExtracting}
            onClick={onReject}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-[#2B3D5B] bg-[#0E1624] px-3.5 py-2 text-xs font-semibold text-slate-200 transition-colors duration-150 hover:border-red-500/60 hover:bg-red-950/45 hover:text-red-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <XCircle className="h-3.5 w-3.5 text-red-400" />
            <span>Reject</span>
          </button>
        </div>
      </div>
    </section>
  );
};
