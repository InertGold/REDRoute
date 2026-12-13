import React, { useMemo, useState } from "react";
import {
  Activity,
  AlertOctagon,
  CheckCircle2,
  Cpu,
  Layers,
  Loader2,
  Route as RouteIcon,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import type {
  BaselineRouteResponse,
  GraphDefinitionResponse,
  GraphEdge,
  GraphNode,
  RouteResponse,
  ViolationReason,
  ViolationSegment,
} from "../types";

export interface DisasterGridMapProps {
  graph: GraphDefinitionResponse | null;
  graphLoading?: boolean;
  startNode?: string | null;
  targetNode?: string | null;
  blockedEdges?: string[][];
  blockedNodes?: string[];
  rumorNodes?: string[];
  hybridRoute?: RouteResponse | null;
  baselineEnabled?: boolean;
  baselineLoading?: boolean;
  baselineResult?: BaselineRouteResponse | null;
  onToggleBaseline?: (enabled: boolean) => void;
}

interface HoverInspectState {
  title: string;
  subtitle: string;
  detail: string;
  tone: "neutral" | "danger" | "warning" | "hybrid" | "baseline";
  svgX: number;
  svgY: number;
}

function canonicalEdgeKey(u: string, v: string): string {
  const a = u.trim().toUpperCase();
  const b = v.trim().toUpperCase();
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

function normalizeNodeId(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim().toUpperCase();
  if (!trimmed) return null;
  return trimmed;
}

function getFacilityBadgeLabel(node: GraphNode): string | null {
  const facilityAliases = node.aliases.filter(
    (alias) => !/^sector\s+\d+$/i.test(alias.trim()),
  );
  if (facilityAliases.length === 0) return null;
  if (node.id === "S1") return "Base / HQ";
  if (node.id === "S19") return "Greenwood CC";
  if (node.id === "S25") return "Central Hospital";
  return facilityAliases[0];
}

function formatViolationReason(reason: ViolationReason): string {
  if (reason === "HALLUCINATED_EDGE") {
    return "HALLUCINATED_EDGE — No road corridor exists between these nodes";
  }
  return "CROSSED_BLOCKED_ROAD — Routed directly across an active blocked hazard";
}

export const DisasterGridMap: React.FC<DisasterGridMapProps> = ({
  graph,
  graphLoading = false,
  startNode = "S1",
  targetNode = null,
  blockedEdges,
  blockedNodes,
  rumorNodes = [],
  hybridRoute = null,
  baselineEnabled = false,
  baselineLoading = false,
  baselineResult = null,
  onToggleBaseline,
}) => {
  const [hoverInfo, setHoverInfo] = useState<HoverInspectState | null>(null);

  const nodeMap = useMemo(() => {
    const map = new Map<string, GraphNode>();
    if (!graph) return map;
    for (const node of graph.nodes) {
      map.set(node.id.toUpperCase(), node);
    }
    return map;
  }, [graph]);

  const edgeKeySet = useMemo(() => {
    const set = new Set<string>();
    if (!graph) return set;
    for (const edge of graph.edges) {
      set.add(canonicalEdgeKey(edge.u, edge.v));
    }
    return set;
  }, [graph]);

  const effectiveBlockedEdgeSet = useMemo(() => {
    const list = blockedEdges ?? hybridRoute?.blocked_edges ?? [];
    const set = new Set<string>();
    for (const pair of list) {
      if (Array.isArray(pair) && pair.length >= 2) {
        set.add(canonicalEdgeKey(pair[0], pair[1]));
      }
    }
    return set;
  }, [blockedEdges, hybridRoute]);

  const effectiveBlockedNodeSet = useMemo(() => {
    const list = blockedNodes ?? hybridRoute?.blocked_nodes ?? [];
    return new Set(list.map((id) => id.trim().toUpperCase()));
  }, [blockedNodes, hybridRoute]);

  const rumorNodeSet = useMemo(() => {
    return new Set(rumorNodes.map((id) => id.trim().toUpperCase()));
  }, [rumorNodes]);

  const normalizedStart = normalizeNodeId(startNode) ?? "S1";
  const normalizedTarget = normalizeNodeId(targetNode);

  const hybridEdgeSet = useMemo(() => {
    const set = new Set<string>();
    const path = hybridRoute?.route;
    if (!path || path.length < 2) return set;
    for (let i = 0; i < path.length - 1; i++) {
      set.add(canonicalEdgeKey(path[i], path[i + 1]));
    }
    return set;
  }, [hybridRoute]);

  const hybridNodeSet = useMemo(() => {
    return new Set((hybridRoute?.route ?? []).map((id) => id.toUpperCase()));
  }, [hybridRoute]);

  const baselinePoints = useMemo(() => {
    if (!baselineEnabled || !baselineResult?.ai_route) return "";
    const pts: string[] = [];
    for (const id of baselineResult.ai_route) {
      const node = nodeMap.get(id.trim().toUpperCase());
      if (node) {
        pts.push(`${node.x},${node.y}`);
      }
    }
    return pts.join(" ");
  }, [baselineEnabled, baselineResult, nodeMap]);

  const hybridPoints = useMemo(() => {
    if (!hybridRoute?.route || hybridRoute.route.length < 2) return "";
    const pts: string[] = [];
    for (const id of hybridRoute.route) {
      const node = nodeMap.get(id.trim().toUpperCase());
      if (node) {
        pts.push(`${node.x},${node.y}`);
      }
    }
    return pts.join(" ");
  }, [hybridRoute, nodeMap]);

  const hasDiagonalInCell = (r: number, c: number): boolean => {
    if (r < 0 || c < 0 || r >= 4 || c >= 4) return false;
    const u = `S${r * 5 + c + 1}`;
    const v = `S${(r + 1) * 5 + (c + 1) + 1}`;
    return edgeKeySet.has(canonicalEdgeKey(u, v));
  };

  const getEdgeAnnotationLayout = (
    edge: GraphEdge,
    uNode: GraphNode,
    vNode: GraphNode,
  ) => {
    const mx = (uNode.x + vNode.x) / 2;
    const my = (uNode.y + vNode.y) / 2;
    const isHorizontal = uNode.row === vNode.row;
    const isVertical = uNode.col === vNode.col;

    let weightX = mx;
    let weightY = my;
    let labelX = mx;
    let labelY = my;
    let labelAnchor: "start" | "middle" | "end" = "middle";

    if (edge.label) {
      if (isHorizontal) {
        const minCol = Math.min(uNode.col, vNode.col);
        const row = uNode.row;
        const placeAbove = row === 0 || !hasDiagonalInCell(row - 1, minCol);
        labelX = mx;
        labelY = placeAbove ? my - 19 : my + 19;
        labelAnchor = "middle";
      } else if (isVertical) {
        const minRow = Math.min(uNode.row, vNode.row);
        const col = uNode.col;
        const leftHasDiag = col > 0 ? hasDiagonalInCell(minRow, col - 1) : true;
        const rightHasDiag = col < 4 ? hasDiagonalInCell(minRow, col) : true;

        if (!leftHasDiag && rightHasDiag) {
          labelX = mx - 13;
          labelY = my;
          labelAnchor = "end";
        } else if (!rightHasDiag && leftHasDiag) {
          labelX = mx + 13;
          labelY = my;
          labelAnchor = "start";
        } else {
          weightY = my - 11;
          labelX = mx;
          labelY = my + 12;
          labelAnchor = "middle";
        }
      } else {
        labelX = mx;
        labelY = my - 16;
      }
    }

    return { mx, my, weightX, weightY, labelX, labelY, labelAnchor };
  };

  const baselineToggleDisabled = !hybridRoute || baselineLoading || !onToggleBaseline;
  const gridTicks = [60, 180, 300, 420, 540];

  const renderTooltipOverlay = () => {
    if (!hoverInfo) return null;

    const clampedLeftPct = Math.min(72, Math.max(6, (hoverInfo.svgX / 600) * 100));
    const placeBelow = hoverInfo.svgY < 160;
    const topPct = placeBelow
      ? Math.min(84, ((hoverInfo.svgY + 26) / 600) * 100)
      : Math.max(4, ((hoverInfo.svgY - 78) / 600) * 100);

    const toneBorder =
      hoverInfo.tone === "danger"
        ? "border-red-500/70 bg-[#180A0F]/95"
        : hoverInfo.tone === "warning"
          ? "border-amber-500/70 bg-[#181207]/95"
          : hoverInfo.tone === "hybrid"
            ? "border-blue-500/70 bg-[#0A1628]/95"
            : hoverInfo.tone === "baseline"
              ? "border-orange-500/70 bg-[#1B1008]/95"
              : "border-[#2D4263] bg-[#0B1220]/95";

    return (
      <div
        className={`pointer-events-none absolute z-20 w-56 -translate-x-1/2 rounded border px-2.5 py-2 text-[11px] shadow-lg backdrop-blur-sm ${toneBorder}`}
        style={{
          left: `${clampedLeftPct}%`,
          top: `${topPct}%`,
        }}
      >
        <div className="flex items-center justify-between gap-2 font-mono font-semibold text-slate-100">
          <span>{hoverInfo.title}</span>
          <span className="text-[10px] text-slate-400">{hoverInfo.subtitle}</span>
        </div>
        <p className="mt-1 leading-snug text-slate-300">{hoverInfo.detail}</p>
      </div>
    );
  };

  return (
    <section
      aria-label="25-Node Tactical Sector Grid"
      className="flex flex-col rounded-md border border-[#1B263B] bg-[#0B111C]"
    >
      {/* Map Top Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1B263B] bg-[#0D1523] px-4 py-3">
        <div className="flex items-center gap-2.5">
          <Layers className="h-4 w-4 text-blue-400" />
          <div>
            <h2 className="text-sm font-semibold tracking-tight text-slate-100">
              Tactical 25-Node Sector Grid
            </h2>
            <p className="font-mono text-[11px] text-slate-400">
              {graph
                ? `${graph.nodes.length} Sectors • ${graph.edges.length} Corridors • Seeded Cyclic Network`
                : "Awaiting canonical graph definition..."}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2.5 rounded border border-[#1E2E47] bg-[#080E18] px-3 py-1.5">
            <div className="text-right">
              <span
                id="baseline-toggle-label"
                className="block text-xs font-semibold text-slate-200"
              >
                AI-Only Baseline Overlay
              </span>
              <span className="block font-mono text-[10px] text-slate-400">
                {baselineLoading
                  ? "Querying agnes-3.0-flash..."
                  : !hybridRoute
                    ? "Requires active hybrid route"
                    : baselineEnabled
                      ? "Showing direct LLM path"
                      : "On-demand comparison off"}
              </span>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={baselineEnabled}
              aria-labelledby="baseline-toggle-label"
              disabled={baselineToggleDisabled}
              onClick={() => onToggleBaseline?.(!baselineEnabled)}
              className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 ${
                baselineToggleDisabled
                  ? "cursor-not-allowed border-[#24344E] bg-[#101929] opacity-50"
                  : baselineEnabled
                    ? "cursor-pointer border-orange-400 bg-orange-600"
                    : "cursor-pointer border-[#314566] bg-[#131F33] hover:border-orange-400/60"
              }`}
            >
              <span
                className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform duration-150 ${
                  baselineEnabled ? "translate-x-4" : "translate-x-0.5"
                }`}
              />
            </button>
          </div>
        </div>
      </div>

      {/* Tactical Map Legend Strip */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-[#1B263B] bg-[#080D16] px-4 py-2 font-mono text-[11px] text-slate-300">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-emerald-500/30" />
          <span>Start ({normalizedStart})</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-cyan-400 ring-2 ring-cyan-400/30" />
          <span>Target ({normalizedTarget ?? "TBD"})</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-1 w-4 rounded bg-blue-500" />
          <span>Hybrid Optimal</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-orange-500" />
          <span>AI-Only Baseline</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-red-500" />
          <span>Blocked Hazard</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-full border-2 border-dashed border-amber-400" />
          <span>Unconfirmed Rumor</span>
        </span>
      </div>

      {/* 600x600 SVG Canvas Viewport */}
      <div className="relative flex items-center justify-center bg-[#060A12] p-3 sm:p-4">
        <div className="relative aspect-square w-full max-w-[600px] overflow-hidden rounded border border-[#1E2B42] bg-[#070D17]">
          {/* Subtle tactical corner reticles */}
          <span className="pointer-events-none absolute left-1.5 top-1.5 h-2.5 w-2.5 border-l-2 border-t-2 border-blue-500/40" />
          <span className="pointer-events-none absolute right-1.5 top-1.5 h-2.5 w-2.5 border-r-2 border-t-2 border-blue-500/40" />
          <span className="pointer-events-none absolute bottom-1.5 left-1.5 h-2.5 w-2.5 border-b-2 border-l-2 border-blue-500/40" />
          <span className="pointer-events-none absolute bottom-1.5 right-1.5 h-2.5 w-2.5 border-b-2 border-r-2 border-blue-500/40" />

          {graphLoading && !graph ? (
            <div className="flex h-full w-full flex-col items-center justify-center gap-2.5 text-slate-400">
              <Loader2 className="h-6 w-6 animate-spin text-blue-400" />
              <span className="font-mono text-xs">
                Loading canonical 25-node topology...
              </span>
            </div>
          ) : !graph ? (
            <div className="flex h-full w-full flex-col items-center justify-center gap-2 px-6 text-center">
              <ShieldAlert className="h-7 w-7 text-red-400" />
              <p className="text-sm font-semibold text-slate-200">
                Canonical Grid Unavailable
              </p>
              <p className="max-w-xs text-xs text-slate-400">
                Start the FastAPI backend on{" "}
                <code className="text-slate-300">127.0.0.1:8000</code> to load
                the seeded 25-node disaster grid.
              </p>
            </div>
          ) : (
            <svg
              viewBox="0 0 600 600"
              className="h-full w-full select-none"
              role="img"
              aria-label="RED Route 25-node disaster grid tactical map"
              onMouseLeave={() => setHoverInfo(null)}
            >
              <defs>
                <filter
                  id="hybrid-route-glow"
                  x="-20%"
                  y="-20%"
                  width="140%"
                  height="140%"
                >
                  <feGaussianBlur stdDeviation="3.5" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>

                <pattern
                  id="radar-subgrid"
                  width="30"
                  height="30"
                  patternUnits="userSpaceOnUse"
                >
                  <path
                    d="M 30 0 L 0 0 0 30"
                    fill="none"
                    stroke="#0F192B"
                    strokeWidth="0.8"
                  />
                </pattern>
              </defs>

              {/* Background Tactical Subgrid & Coordinate Axes */}
              <rect width="600" height="600" fill="#070D17" />
              <rect width="600" height="600" fill="url(#radar-subgrid)" />

              {gridTicks.map((pos, idx) => (
                <g key={pos} aria-hidden="true">
                  <line
                    x1={pos}
                    y1={28}
                    x2={pos}
                    y2={572}
                    stroke="#132036"
                    strokeWidth="1"
                    strokeDasharray="2 4"
                  />
                  <line
                    x1={28}
                    y1={pos}
                    x2={572}
                    y2={pos}
                    stroke="#132036"
                    strokeWidth="1"
                    strokeDasharray="2 4"
                  />
                  <text
                    x={pos}
                    y={16}
                    textAnchor="middle"
                    fill="#475569"
                    fontSize="9"
                    fontFamily="Fira Code, monospace"
                  >
                    C{idx + 1}
                  </text>
                  <text
                    x={16}
                    y={pos + 3}
                    textAnchor="middle"
                    fill="#475569"
                    fontSize="9"
                    fontFamily="Fira Code, monospace"
                  >
                    R{idx + 1}
                  </text>
                </g>
              ))}

              {/* Layer 1: Base Edges & Blocked Edge Markers */}
              {graph.edges.map((edge) => {
                const uNode = nodeMap.get(edge.u.toUpperCase());
                const vNode = nodeMap.get(edge.v.toUpperCase());
                if (!uNode || !vNode) return null;

                const edgeKey = canonicalEdgeKey(edge.u, edge.v);
                const isBlocked =
                  effectiveBlockedEdgeSet.has(edgeKey) ||
                  effectiveBlockedNodeSet.has(edge.u.toUpperCase()) ||
                  effectiveBlockedNodeSet.has(edge.v.toUpperCase());
                const isOnHybrid = hybridEdgeSet.has(edgeKey);
                const isDiagonal =
                  uNode.row !== vNode.row && uNode.col !== vNode.col;

                const {
                  mx,
                  my,
                  weightX,
                  weightY,
                  labelX,
                  labelY,
                  labelAnchor,
                } = getEdgeAnnotationLayout(edge, uNode, vNode);

                const edgeTitle = edge.label
                  ? `${edge.label} (${edge.u} ↔ ${edge.v})`
                  : `${edge.u} ↔ ${edge.v}`;

                return (
                  <g
                    key={edgeKey}
                    className="cursor-pointer"
                    onMouseEnter={() =>
                      setHoverInfo({
                        title: edgeTitle,
                        subtitle: `${edge.weight} mins`,
                        detail: isBlocked
                          ? "BLOCKED — Impassable for active asset due to verified hazard."
                          : isOnHybrid
                            ? "Active Hybrid Optimal Route corridor."
                            : isDiagonal
                              ? "Diagonal cross-sector corridor."
                              : "Passable road corridor.",
                        tone: isBlocked
                          ? "danger"
                          : isOnHybrid
                            ? "hybrid"
                            : "neutral",
                        svgX: mx,
                        svgY: my,
                      })
                    }
                  >
                    {/* Wide invisible hit target for easy hover */}
                    <line
                      x1={uNode.x}
                      y1={uNode.y}
                      x2={vNode.x}
                      y2={vNode.y}
                      stroke="transparent"
                      strokeWidth={14}
                    />

                    <line
                      x1={uNode.x}
                      y1={uNode.y}
                      x2={vNode.x}
                      y2={vNode.y}
                      stroke={
                        isBlocked
                          ? "#EF4444"
                          : isDiagonal
                            ? "#243754"
                            : "#2A3E5F"
                      }
                      strokeWidth={isBlocked ? 3 : isDiagonal ? 1.75 : 2.25}
                      strokeDasharray={isBlocked ? "6 4" : undefined}
                      strokeOpacity={isBlocked ? 0.9 : 0.85}
                    />

                    {/* Blocked slash badge near edge midpoint */}
                    {isBlocked && (
                      <g aria-hidden="true">
                        <circle
                          cx={weightX}
                          cy={weightY}
                          r={10}
                          fill="#450A0A"
                          stroke="#EF4444"
                          strokeWidth={1.5}
                        />
                        <path
                          d={`M ${weightX - 4} ${weightY - 4} L ${weightX + 4} ${weightY + 4} M ${weightX + 4} ${weightY - 4} L ${weightX - 4} ${weightY + 4}`}
                          stroke="#FCA5A5"
                          strokeWidth={1.8}
                          strokeLinecap="round"
                        />
                      </g>
                    )}

                    {/* Weight pill for passable edges */}
                    {!isBlocked && (
                      <g aria-hidden="true">
                        <rect
                          x={weightX - 13}
                          y={weightY - 7.5}
                          width={26}
                          height={15}
                          rx={3}
                          fill={isOnHybrid ? "#0F274B" : "#0A111E"}
                          stroke={isOnHybrid ? "#3B82F6" : "#253856"}
                          strokeWidth={isOnHybrid ? 1.1 : 0.9}
                        />
                        <text
                          x={weightX}
                          y={weightY + 3.2}
                          textAnchor="middle"
                          fill={isOnHybrid ? "#BFDBFE" : "#CBD5E1"}
                          fontSize="9"
                          fontWeight="600"
                          fontFamily="Fira Code, monospace"
                        >
                          {edge.weight}m
                        </text>
                      </g>
                    )}

                    {/* Named Landmark Tag */}
                    {edge.label && (
                      <g aria-hidden="true">
                        <rect
                          x={
                            labelAnchor === "middle"
                              ? labelX - (edge.label.length * 5.4 + 10) / 2
                              : labelAnchor === "start"
                                ? labelX - 3
                                : labelX - (edge.label.length * 5.4 + 7)
                          }
                          y={labelY - 6.5}
                          width={edge.label.length * 5.4 + 10}
                          height={13}
                          rx={2.5}
                          fill={isBlocked ? "#2A0B11" : "#091220"}
                          fillOpacity={0.94}
                          stroke={isBlocked ? "#DC2626" : "#2B4163"}
                          strokeWidth={0.8}
                        />
                        <text
                          x={
                            labelAnchor === "middle"
                              ? labelX
                              : labelAnchor === "start"
                                ? labelX + 2
                                : labelX - 2
                          }
                          y={labelY + 2.8}
                          textAnchor={labelAnchor}
                          fill={isBlocked ? "#FCA5A5" : "#93C5FD"}
                          fontSize="8.5"
                          fontWeight="600"
                          fontFamily="Fira Sans, sans-serif"
                        >
                          {edge.label}
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}

              {/* Layer 2: Solid Blue Hybrid Route (with directional glow + chevrons) */}
              {hybridPoints && hybridRoute?.route && (
                <g aria-label="Solid blue hybrid optimal route">
                  <polyline
                    points={hybridPoints}
                    fill="none"
                    stroke="#3b82f6"
                    strokeWidth={5}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    filter="url(#hybrid-route-glow)"
                  />
                  {hybridRoute.route.slice(0, -1).map((uId, idx) => {
                    const vId = hybridRoute.route![idx + 1];
                    const uNode = nodeMap.get(uId.toUpperCase());
                    const vNode = nodeMap.get(vId.toUpperCase());
                    if (!uNode || !vNode) return null;
                    const angleDeg =
                      (Math.atan2(vNode.y - uNode.y, vNode.x - uNode.x) * 180) /
                      Math.PI;
                    const cx = uNode.x + (vNode.x - uNode.x) * 0.28;
                    const cy = uNode.y + (vNode.y - uNode.y) * 0.28;
                    return (
                      <g
                        key={`chev-${uId}-${vId}-${idx}`}
                        transform={`translate(${cx}, ${cy}) rotate(${angleDeg})`}
                        aria-hidden="true"
                      >
                        <path
                          d="M -3 -3.5 L 3.5 0 L -3 3.5"
                          fill="none"
                          stroke="#EFF6FF"
                          strokeWidth={1.8}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </g>
                    );
                  })}
                </g>
              )}

              {/* Layer 3: Dashed Red/Orange AI-Only Baseline Overlay */}
              {baselineEnabled && baselinePoints && (
                <g aria-label="Dashed orange AI-only baseline route">
                  <polyline
                    points={baselinePoints}
                    fill="none"
                    stroke="#f97316"
                    strokeWidth={4}
                    strokeDasharray="8 5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </g>
              )}

              {/* Layer 4: 25 Sector Nodes (Start, Target, Blocked, Rumor, Standard) */}
              {graph.nodes.map((node) => {
                const nodeId = node.id.toUpperCase();
                const isStart = nodeId === normalizedStart;
                const isTarget = normalizedTarget !== null && nodeId === normalizedTarget;
                const isBlocked = effectiveBlockedNodeSet.has(nodeId);
                const isRumor = rumorNodeSet.has(nodeId);
                const isOnHybrid = hybridNodeSet.has(nodeId);
                const facilityLabel = getFacilityBadgeLabel(node);

                let fill = "#0E1727";
                let stroke = "#334A6E";
                let textFill = "#E2E8F0";

                if (isBlocked) {
                  fill = "#450A0A";
                  stroke = "#EF4444";
                  textFill = "#FEE2E2";
                } else if (isStart) {
                  fill = "#064E3B";
                  stroke = "#10B981";
                  textFill = "#ECFDF5";
                } else if (isTarget) {
                  fill = hybridRoute?.error ? "#450A0A" : "#083344";
                  stroke = hybridRoute?.error ? "#EF4444" : "#06B6D4";
                  textFill = "#ECFEFF";
                } else if (isOnHybrid) {
                  fill = "#172554";
                  stroke = "#60A5FA";
                  textFill = "#EFF6FF";
                }

                const statusNotes: string[] = [];
                if (isStart) statusNotes.push("Dispatch Start");
                if (isTarget) statusNotes.push("Target Destination");
                if (isBlocked) statusNotes.push("BLOCKED Sector");
                if (isRumor) statusNotes.push("Unconfirmed Rumor");
                if (statusNotes.length === 0) statusNotes.push("Operational Sector");

                return (
                  <g
                    key={node.id}
                    className="cursor-pointer focus:outline-none"
                    tabIndex={0}
                    role="button"
                    aria-label={`Sector ${node.id}: ${node.aliases.join(", ")} (${statusNotes.join(", ")})`}
                    onMouseEnter={() =>
                      setHoverInfo({
                        title: `${node.id} • ${node.aliases[0] ?? node.id}`,
                        subtitle: `(${node.row}, ${node.col})`,
                        detail: `${node.aliases.join(" / ")} — ${statusNotes.join(" · ")}`,
                        tone: isBlocked
                          ? "danger"
                          : isRumor
                            ? "warning"
                            : isOnHybrid
                              ? "hybrid"
                              : "neutral",
                        svgX: node.x,
                        svgY: node.y,
                      })
                    }
                    onFocus={() =>
                      setHoverInfo({
                        title: `${node.id} • ${node.aliases[0] ?? node.id}`,
                        subtitle: `(${node.row}, ${node.col})`,
                        detail: `${node.aliases.join(" / ")} — ${statusNotes.join(" · ")}`,
                        tone: isBlocked
                          ? "danger"
                          : isRumor
                            ? "warning"
                            : isOnHybrid
                              ? "hybrid"
                              : "neutral",
                        svgX: node.x,
                        svgY: node.y,
                      })
                    }
                    onBlur={() => setHoverInfo(null)}
                  >
                    {/* Yellow dashed caution ring on unconfirmed rumor nodes */}
                    {isRumor && (
                      <g aria-hidden="true">
                        <circle
                          cx={node.x}
                          cy={node.y}
                          r={24}
                          fill="none"
                          stroke="#F59E0B"
                          strokeWidth={2.4}
                          strokeDasharray="4 3"
                        />
                        <circle
                          cx={node.x + 17}
                          cy={node.y - 17}
                          r={7}
                          fill="#F59E0B"
                          stroke="#06090F"
                          strokeWidth={1.2}
                        />
                        <text
                          x={node.x + 17}
                          y={node.y - 13.5}
                          textAnchor="middle"
                          fill="#06090F"
                          fontSize="9.5"
                          fontWeight="800"
                          fontFamily="Fira Code, monospace"
                        >
                          !
                        </text>
                      </g>
                    )}

                    {/* Target beacon pulse ring */}
                    {isTarget && (
                      <circle
                        cx={node.x}
                        cy={node.y}
                        r={24}
                        fill="none"
                        stroke={hybridRoute?.error ? "#EF4444" : "#06B6D4"}
                        strokeWidth={2}
                        className="target-pulse-ring"
                        aria-hidden="true"
                      />
                    )}

                    {/* Start emerald outer ring */}
                    {isStart && (
                      <circle
                        cx={node.x}
                        cy={node.y}
                        r={22}
                        fill="none"
                        stroke="#10B981"
                        strokeWidth={1.6}
                        strokeOpacity={0.75}
                        aria-hidden="true"
                      />
                    )}

                    {/* Primary Sector Circle */}
                    <circle
                      cx={node.x}
                      cy={node.y}
                      r={16.5}
                      fill={fill}
                      stroke={stroke}
                      strokeWidth={isStart || isTarget || isBlocked ? 2.4 : 1.7}
                    />

                    <text
                      x={node.x}
                      y={node.y + 4}
                      textAnchor="middle"
                      fill={textFill}
                      fontSize="11"
                      fontWeight="700"
                      fontFamily="Fira Code, monospace"
                    >
                      {node.id}
                    </text>

                    {/* Blocked Node X indicator */}
                    {isBlocked && (
                      <g aria-hidden="true">
                        <circle
                          cx={node.x - 14}
                          cy={node.y - 14}
                          r={6.5}
                          fill="#DC2626"
                          stroke="#FEF2F2"
                          strokeWidth={1}
                        />
                        <path
                          d={`M ${node.x - 16.5} ${node.y - 16.5} L ${node.x - 11.5} ${node.y - 11.5} M ${node.x - 11.5} ${node.y - 16.5} L ${node.x - 16.5} ${node.y - 11.5}`}
                          stroke="#FFFFFF"
                          strokeWidth={1.5}
                          strokeLinecap="round"
                        />
                      </g>
                    )}

                    {/* Start / Target compact role pills */}
                    {isStart && (
                      <g aria-hidden="true">
                        <rect
                          x={node.x - 19}
                          y={node.y + 18}
                          width={38}
                          height={12}
                          rx={2}
                          fill="#065F46"
                          stroke="#10B981"
                          strokeWidth={0.8}
                        />
                        <text
                          x={node.x}
                          y={node.y + 26.5}
                          textAnchor="middle"
                          fill="#ECFDF5"
                          fontSize="7.5"
                          fontWeight="700"
                          fontFamily="Fira Code, monospace"
                        >
                          START
                        </text>
                      </g>
                    )}

                    {isTarget && (
                      <g aria-hidden="true">
                        <rect
                          x={node.x - 21}
                          y={node.y - 31}
                          width={42}
                          height={12}
                          rx={2}
                          fill={hybridRoute?.error ? "#7F1D1D" : "#164E63"}
                          stroke={hybridRoute?.error ? "#EF4444" : "#22D3EE"}
                          strokeWidth={0.8}
                        />
                        <text
                          x={node.x}
                          y={node.y - 22.5}
                          textAnchor="middle"
                          fill="#F8FAFC"
                          fontSize="7.5"
                          fontWeight="700"
                          fontFamily="Fira Code, monospace"
                        >
                          TARGET
                        </text>
                      </g>
                    )}

                    {/* Named Facility Annotations */}
                    {facilityLabel && (
                      <text
                        x={
                          node.id === "S19"
                            ? node.x + 21
                            : node.id === "S25"
                              ? node.x + 14
                              : node.x
                        }
                        y={
                          node.id === "S1"
                            ? node.y - 24
                            : node.id === "S19"
                              ? node.y - 20
                              : node.y + 32
                        }
                        textAnchor={
                          node.id === "S19"
                            ? "start"
                            : node.id === "S25"
                              ? "end"
                              : "middle"
                        }
                        fill="#94A3B8"
                        fontSize="8.5"
                        fontWeight="600"
                        fontFamily="Fira Sans, sans-serif"
                      >
                        {facilityLabel}
                      </text>
                    )}
                  </g>
                );
              })}

              {/* Layer 5: Circular Red X Violation Badges on AI Baseline Failures */}
              {baselineEnabled &&
                baselineResult?.violation_segments?.map(
                  (seg: ViolationSegment, index: number) => {
                    const uNode = nodeMap.get(seg.u.toUpperCase());
                    const vNode = nodeMap.get(seg.v.toUpperCase());
                    if (!uNode || !vNode) return null;

                    const midX = (uNode.x + vNode.x) / 2;
                    const midY = (uNode.y + vNode.y) / 2;

                    return (
                      <g
                        key={`violation-${seg.u}-${seg.v}-${index}`}
                        className="cursor-pointer focus:outline-none"
                        tabIndex={0}
                        role="button"
                        aria-label={`AI Baseline Violation on ${seg.u} to ${seg.v}: ${seg.reason}`}
                        onMouseEnter={() =>
                          setHoverInfo({
                            title: `AI Violation: ${seg.u} → ${seg.v}`,
                            subtitle: seg.reason,
                            detail: formatViolationReason(seg.reason),
                            tone: "danger",
                            svgX: midX,
                            svgY: midY,
                          })
                        }
                        onFocus={() =>
                          setHoverInfo({
                            title: `AI Violation: ${seg.u} → ${seg.v}`,
                            subtitle: seg.reason,
                            detail: formatViolationReason(seg.reason),
                            tone: "danger",
                            svgX: midX,
                            svgY: midY,
                          })
                        }
                        onBlur={() => setHoverInfo(null)}
                      >
                        <circle
                          cx={midX}
                          cy={midY}
                          r={14}
                          fill="#DC2626"
                          fillOpacity={0.25}
                        />
                        <circle
                          cx={midX}
                          cy={midY}
                          r={10.5}
                          fill="#DC2626"
                          stroke="#F8FAFC"
                          strokeWidth={1.8}
                        />
                        <path
                          d={`M ${midX - 4.2} ${midY - 4.2} L ${midX + 4.2} ${midY + 4.2} M ${midX + 4.2} ${midY - 4.2} L ${midX - 4.2} ${midY + 4.2}`}
                          stroke="#FFFFFF"
                          strokeWidth={2.2}
                          strokeLinecap="round"
                        />
                      </g>
                    );
                  },
                )}
            </svg>
          )}

          {/* Hover / Focus Inspector Tooltip */}
          {renderTooltipOverlay()}

          {/* High-Visibility Dead-End Overlay */}
          {hybridRoute?.error && (
            <div
              role="alert"
              className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-red-950/35 p-6 backdrop-blur-[1px]"
            >
              <div className="max-w-sm rounded border-2 border-red-500 bg-[#1B070B]/92 px-5 py-4 text-center shadow-2xl">
                <div className="mx-auto mb-2 flex h-9 w-9 items-center justify-center rounded-full border border-red-400/60 bg-red-900/60">
                  <AlertOctagon className="h-5 w-5 text-red-300" />
                </div>
                <p className="font-mono text-sm font-bold tracking-wide text-red-100">
                  NO FEASIBLE ROUTE AVAILABLE.
                </p>
                <p className="mt-1 text-xs text-red-200/85">
                  All safe corridors into target sector are severed under verified
                  asset physics.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Side-by-Side Verdict Comparison Card */}
      <div className="border-t border-[#1B263B] bg-[#090F1A] p-3.5 sm:p-4">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Activity className="h-3.5 w-3.5 text-slate-400" />
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-300">
              Routing Verdict Comparison
            </span>
          </div>
          <span className="font-mono text-[11px] text-slate-400">
            Deterministic Dijkstra vs. Direct LLM Routing
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {/* Left Card: Hybrid Deterministic Verdict */}
          <div className="rounded border border-blue-500/35 bg-[#081223] p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <RouteIcon className="h-4 w-4 text-blue-400" />
                <span className="text-xs font-semibold text-blue-100">
                  Hybrid Deterministic (NetworkX)
                </span>
              </div>
              {hybridRoute ? (
                hybridRoute.error ? (
                  <span className="rounded border border-red-500/50 bg-red-950/60 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-red-200">
                    DEAD-END DETECTED
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded border border-emerald-500/45 bg-emerald-950/50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-200">
                    <CheckCircle2 className="h-3 w-3" />
                    <span>VERIFIED OPTIMAL</span>
                  </span>
                )
              ) : (
                <span className="rounded border border-[#24344E] bg-[#0B1424] px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                  STANDBY
                </span>
              )}
            </div>

            {hybridRoute ? (
              <div className="mt-2.5 grid grid-cols-2 gap-2 font-mono text-xs">
                <div className="rounded border border-[#1B2B45] bg-[#070E1B] px-2.5 py-1.5">
                  <span className="block text-[10px] text-slate-400">
                    Optimal Time
                  </span>
                  <span className="mt-0.5 block font-semibold text-slate-100 tabular-nums">
                    {hybridRoute.total_time_mins !== null
                      ? `${hybridRoute.total_time_mins} mins`
                      : "Unreachable"}
                  </span>
                </div>
                <div className="rounded border border-[#1B2B45] bg-[#070E1B] px-2.5 py-1.5">
                  <span className="block text-[10px] text-slate-400">
                    Python Compute
                  </span>
                  <span className="mt-0.5 block font-semibold text-blue-300 tabular-nums">
                    {hybridRoute.compute_latency_ms.toFixed(2)} ms
                  </span>
                </div>
                <div className="col-span-2 truncate rounded border border-[#1B2B45] bg-[#070E1B] px-2.5 py-1.5 text-[11px] text-slate-300">
                  {hybridRoute.route
                    ? hybridRoute.route.join(" → ")
                    : hybridRoute.error ?? "No active path"}
                </div>
              </div>
            ) : (
              <p className="mt-2.5 text-xs leading-relaxed text-slate-400">
                Approve verified intel in the HITL panel to compute the exact
                shortest safe path (~0.04 ms).
              </p>
            )}
          </div>

          {/* Right Card: AI-Only Baseline Verdict */}
          <div className="rounded border border-[#263650] bg-[#0A101B] p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Cpu className="h-4 w-4 text-orange-400" />
                <span className="text-xs font-semibold text-slate-100">
                  AI-Only Baseline (agnes-3.0-flash)
                </span>
              </div>
              {baselineLoading ? (
                <span className="inline-flex items-center gap-1 rounded border border-orange-500/45 bg-orange-950/50 px-1.5 py-0.5 font-mono text-[10px] text-orange-200">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  <span>RUNNING</span>
                </span>
              ) : baselineResult ? (
                baselineResult.is_optimal ? (
                  <span className="rounded border border-emerald-500/45 bg-emerald-950/50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-200">
                    MATCHED OPTIMAL
                  </span>
                ) : (
                  <span className="rounded border border-red-500/55 bg-red-950/60 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-red-200">
                    UNSAFE / SUBOPTIMAL
                  </span>
                )
              ) : (
                <span className="rounded border border-[#24344E] bg-[#0E1625] px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                  ON-DEMAND
                </span>
              )}
            </div>

            {baselineLoading ? (
              <div className="mt-3 flex items-center gap-2 text-xs text-slate-300">
                <Sparkles className="h-3.5 w-3.5 text-orange-400" />
                <span>
                  Running direct LLM pathfinding against identical 25-node
                  constraints...
                </span>
              </div>
            ) : baselineResult ? (
              <div className="mt-2.5 space-y-2">
                <div className="grid grid-cols-3 gap-2 font-mono text-xs">
                  <div className="rounded border border-[#1E2B42] bg-[#070C15] px-2 py-1.5">
                    <span className="block text-[10px] text-slate-400">
                      AI Claimed
                    </span>
                    <span className="mt-0.5 block font-semibold text-slate-100 tabular-nums">
                      {baselineResult.ai_claimed_time_mins !== null
                        ? `${baselineResult.ai_claimed_time_mins}m`
                        : "—"}
                    </span>
                  </div>
                  <div className="rounded border border-[#1E2B42] bg-[#070C15] px-2 py-1.5">
                    <span className="block text-[10px] text-slate-400">
                      Actual Sum
                    </span>
                    <span className="mt-0.5 block font-semibold text-orange-300 tabular-nums">
                      {baselineResult.actual_time_mins !== null
                        ? `${baselineResult.actual_time_mins}m`
                        : "Invalid"}
                    </span>
                  </div>
                  <div className="rounded border border-[#1E2B42] bg-[#070C15] px-2 py-1.5">
                    <span className="block text-[10px] text-slate-400">
                      AI Latency
                    </span>
                    <span className="mt-0.5 block font-semibold text-slate-200 tabular-nums">
                      {baselineResult.ai_latency_ms.toFixed(0)} ms
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {baselineResult.violations.length > 0 ? (
                    baselineResult.violations.map((tag, idx) => (
                      <span
                        key={`${tag}-${idx}`}
                        className="rounded border border-red-500/50 bg-red-950/60 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-red-200"
                      >
                        {tag}
                      </span>
                    ))
                  ) : (
                    <span className="rounded border border-emerald-500/40 bg-emerald-950/40 px-1.5 py-0.5 font-mono text-[10px] text-emerald-200">
                      0 Violations
                    </span>
                  )}
                </div>
              </div>
            ) : (
              <p className="mt-2.5 text-xs leading-relaxed text-slate-400">
                Flip the <strong className="text-slate-200">AI-Only Baseline Overlay</strong>{" "}
                switch after routing to expose spatial hallucinations, blocked-road
                crossings, and math errors live.
              </p>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
