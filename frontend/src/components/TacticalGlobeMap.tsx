import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertOctagon,
  Building2,
  CheckCircle2,
  Compass,
  Cpu,
  Globe,
  Layers,
  Loader2,
  Route as RouteIcon,
  ShieldAlert,
} from "lucide-react";
import {
  AttributionControl,
  LngLatBounds,
  Map as MapLibreMap,
  Marker,
  Popup,
  setWorkerUrl,
  type GeoJSONSource,
  type LayerSpecification,
  type MapLayerMouseEvent,
  type MapMouseEvent,
  type StyleSpecification,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import type {
  AssetType,
  BaselineRouteResponse,
  GraphDefinitionResponse,
  GraphNode,
  HazardInput,
  RouteResponse,
  ViolationReason,
  ViolationSegment,
} from "../types";

setWorkerUrl(workerUrl);

const FIORD_STYLE_URL = "https://tiles.openfreemap.org/styles/fiord";
const GLOBE_CENTER: [number, number] = [77.5946, 18.0];
const BENGALURU_CENTER: [number, number] = [77.5946, 12.9716];

const SOURCE_CORRIDORS = "redroute-corridors";
const SOURCE_HYBRID = "redroute-hybrid";
const SOURCE_BASELINE = "redroute-baseline";
const SOURCE_HUBS = "redroute-hubs";
const SOURCE_RUMORS = "redroute-rumors";

const LAYER_CORRIDORS_BASE = "rr-corridors-base";
const LAYER_CORRIDORS_HIT = "rr-corridors-hit";
const LAYER_CORRIDORS_BLOCKED_GLOW = "rr-corridors-blocked-glow";
const LAYER_CORRIDORS_BLOCKED = "rr-corridors-blocked";

const LAYER_HYBRID_GLOW = "rr-hybrid-glow";
const LAYER_HYBRID_GROUND = "rr-hybrid-ground";
const LAYER_HYBRID_AIR = "rr-hybrid-air";

const LAYER_BASELINE_LINE = "rr-baseline-line";

const LAYER_HUBS_HAZARD_HALO = "rr-hubs-hazard-halo";
const LAYER_HUBS_HOSPITAL_RING = "rr-hubs-hospital-ring";
const LAYER_HUBS_TARGET_RETICLE = "rr-hubs-target-reticle";
const LAYER_HUBS_CIRCLES = "rr-hubs-circles";
const LAYER_HUBS_LABELS = "rr-hubs-labels";

const LAYER_RUMORS_HALO = "rr-rumors-halo";
const LAYER_RUMORS_BADGE_BG = "rr-rumors-badge-bg";
const LAYER_RUMORS_BADGE_TEXT = "rr-rumors-badge-text";

const OFFLINE_FALLBACK_STYLE: StyleSpecification = {
  version: 8,
  name: "RED Route Offline Tactical Canvas",
  sources: {},
  layers: [
    {
      id: "rr-offline-background",
      type: "background",
      paint: {
        "background-color": "#091322",
      },
    },
  ],
};

export interface TacticalGlobeMapProps {
  graph: GraphDefinitionResponse | null;
  graphLoading?: boolean;
  startNode?: string | null;
  targetNode?: string | null;
  assetType?: AssetType;
  blockedEdges?: string[][];
  blockedNodes?: string[];
  rumorNodes?: string[];
  hazards?: HazardInput[];
  hybridRoute?: RouteResponse | null;
  baselineEnabled?: boolean;
  baselineLoading?: boolean;
  baselineResult?: BaselineRouteResponse | null;
  onToggleBaseline?: (enabled: boolean) => void;
  onToggleRoadHazard?: (roadLabel: string, shouldBlock: boolean) => void;
}

interface LayerVisibilityState {
  corridors: boolean;
  hubs: boolean;
  hazards: boolean;
  rumors: boolean;
  hybridRoute: boolean;
  baseline: boolean;
}

const LAYER_TOGGLE_ITEMS: Array<{
  key: keyof LayerVisibilityState;
  label: string;
  swatchClass: string;
}> = [
  { key: "corridors", label: "Corridors", swatchClass: "bg-slate-400" },
  { key: "hubs", label: "Hubs", swatchClass: "bg-cyan-400" },
  { key: "hazards", label: "Hazards", swatchClass: "bg-red-500" },
  { key: "rumors", label: "Rumors", swatchClass: "bg-amber-400" },
  { key: "hybridRoute", label: "Hybrid Route", swatchClass: "bg-sky-400" },
  { key: "baseline", label: "AI Baseline", swatchClass: "bg-yellow-400" },
];

interface CorridorHoverMeta {
  label: string;
  u: string;
  v: string;
  distanceKm: number;
  weightMins: number;
  blocked: boolean;
}

function canonicalEdgeKey(u: string, v: string): string {
  const a = u.trim().toUpperCase();
  const b = v.trim().toUpperCase();
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

function normalizeNodeId(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim().toUpperCase();
  return trimmed || null;
}

function normalizeRoadToken(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/['’.]/g, "")
    .replace(/[-_/,()]+/g, " ")
    .replace(/\s+/g, " ");
}

function shortHubLabel(node: GraphNode): string {
  if (node.id === "B01") return "B01 · Command HQ";
  if (node.category === "hospital") return `${node.id} · ${node.name}`;
  return `${node.id} · ${node.name}`;
}

function formatViolationReason(reason: ViolationReason): string {
  if (reason === "HALLUCINATED_EDGE") {
    return "HALLUCINATED_EDGE — No Bengaluru arterial road exists between these hubs";
  }
  return "CROSSED_BLOCKED_ROAD — Direct LLM route drove across an active blocked hazard";
}

function emptyFeatureCollection(): GeoJSON.FeatureCollection {
  return { type: "FeatureCollection", features: [] };
}

function createSvgElement(tag: string, attrs: Record<string, string>): SVGElement {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, v);
  }
  return el;
}

function buildGlobeBeaconElement(onClick: () => void): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className =
    "group relative flex cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0 focus:outline-none";
  btn.setAttribute("aria-label", "Fly camera to Bengaluru operations sector");
  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    onClick();
  });

  const pulse = document.createElement("span");
  pulse.className =
    "rr-beacon-pulse pointer-events-none absolute left-1/2 top-1/2 h-8 w-8 rounded-full border border-cyan-400/75 bg-cyan-500/20";

  const core = document.createElement("span");
  core.className =
    "relative flex h-3.5 w-3.5 items-center justify-center rounded-full border-2 border-white bg-red-500 shadow-[0_0_12px_rgba(239,68,68,0.9)]";

  const pill = document.createElement("span");
  pill.className =
    "relative rounded border border-cyan-400/60 bg-[#060E1C]/90 px-2 py-0.5 font-mono text-[10px] font-bold tracking-widest text-cyan-200 shadow-lg backdrop-blur-sm transition-colors group-hover:border-cyan-300 group-hover:bg-cyan-950/90 group-hover:text-white";
  pill.textContent = "BENGALURU";

  btn.appendChild(pulse);
  btn.appendChild(core);
  btn.appendChild(pill);
  return btn;
}

function buildRoleBadgeMarkerElement(
  role: "start" | "target",
  hubId: string,
  isDeadEnd: boolean,
): HTMLDivElement {
  const pill = document.createElement("div");
  pill.className =
    "pointer-events-none inline-flex items-center gap-1.5 rounded px-1.5 py-0.5 font-mono text-[9px] font-bold tracking-wider backdrop-blur-sm shadow-[0_2px_10px_rgba(2,6,23,0.85)]";
  pill.style.background = "rgba(9, 17, 30, 0.92)";

  const indicator = document.createElement("span");
  if (role === "start") {
    pill.style.border = "1px solid rgba(52, 211, 153, 0.7)";
    pill.style.color = "#d1fae5";
    indicator.className = "h-1.5 w-1.5 rounded-full bg-[#34d399]";
  } else if (isDeadEnd) {
    pill.style.border = "1px solid rgba(239, 68, 68, 0.85)";
    pill.style.color = "#fee2e2";
    indicator.className = "h-1.5 w-1.5 rounded-full bg-[#ef4444]";
  } else {
    pill.style.border = "1px solid rgba(248, 250, 252, 0.75)";
    pill.style.color = "#f8fafc";
    indicator.className =
      "flex h-2 w-2 items-center justify-center rounded-full border border-[#f8fafc]";
    const core = document.createElement("span");
    core.className = "h-0.5 w-0.5 rounded-full bg-[#38bdf8]";
    indicator.appendChild(core);
  }

  const label = document.createElement("span");
  label.textContent = role === "start" ? `${hubId} · START` : `${hubId} · TARGET`;

  pill.appendChild(indicator);
  pill.appendChild(label);
  return pill;
}

function buildBlockedHaloMarkerElement(): HTMLDivElement {
  const wrap = document.createElement("div");
  wrap.className = "pointer-events-none relative flex items-center justify-center";

  const ring = document.createElement("span");
  ring.className =
    "rr-hazard-pulse h-9 w-9 rounded-full border-2 border-red-500/80 bg-red-500/15 shadow-[0_0_14px_rgba(239,68,68,0.45)]";
  wrap.appendChild(ring);
  return wrap;
}

function buildHospitalPlusMarkerElement(): HTMLDivElement {
  const wrap = document.createElement("div");
  wrap.className =
    "pointer-events-none flex h-4 w-4 items-center justify-center rounded-full border border-[#93c5fd] bg-[#2563eb]/95 shadow";
  const svg = createSvgElement("svg", {
    width: "9",
    height: "9",
    viewBox: "0 0 10 10",
    "aria-hidden": "true",
  });
  const cross = createSvgElement("path", {
    d: "M 5 1.5 V 8.5 M 1.5 5 H 8.5",
    stroke: "#ffffff",
    "stroke-width": "2.1",
    "stroke-linecap": "round",
  });
  svg.appendChild(cross);
  wrap.appendChild(svg);
  return wrap;
}

function buildViolationXMarkerElement(seg: ViolationSegment): HTMLDivElement {
  const container = document.createElement("div");
  container.className = "rr-violation-marker";

  const btn = document.createElement("button");
  btn.type = "button";
  btn.className =
    "flex h-6 w-6 cursor-pointer items-center justify-center rounded-full border-2 border-slate-50 bg-red-600 shadow-[0_0_12px_rgba(220,38,38,0.85)] transition-transform hover:scale-110 focus:outline-none focus:ring-2 focus:ring-red-300";
  btn.setAttribute(
    "aria-label",
    `AI Baseline Violation on ${seg.u} to ${seg.v}: ${seg.reason}`,
  );
  btn.addEventListener("click", (e) => e.stopPropagation());

  const svg = createSvgElement("svg", {
    width: "11",
    height: "11",
    viewBox: "0 0 12 12",
    "aria-hidden": "true",
  });
  const path = createSvgElement("path", {
    d: "M 2.5 2.5 L 9.5 9.5 M 9.5 2.5 L 2.5 9.5",
    stroke: "#ffffff",
    "stroke-width": "2.4",
    "stroke-linecap": "round",
  });
  svg.appendChild(path);
  btn.appendChild(svg);

  const tooltip = document.createElement("div");
  tooltip.className =
    "rr-violation-tooltip rounded border border-red-500/75 bg-[#19080E]/95 px-2.5 py-2 text-left font-mono text-[10px] text-slate-100 shadow-2xl backdrop-blur-md";

  const header = document.createElement("div");
  header.className = "flex items-center justify-between gap-2 font-bold text-red-200";
  header.textContent = `AI VIOLATION: ${seg.u} → ${seg.v}`;

  const tag = document.createElement("div");
  tag.className =
    "mt-1 inline-block rounded border border-red-500/50 bg-red-950/75 px-1.5 py-0.5 text-[9px] font-semibold text-red-200";
  tag.textContent = seg.reason;

  const desc = document.createElement("p");
  desc.className = "mt-1 font-sans text-[11px] leading-snug text-slate-300";
  desc.textContent = formatViolationReason(seg.reason);

  tooltip.appendChild(header);
  tooltip.appendChild(tag);
  tooltip.appendChild(desc);

  container.appendChild(btn);
  container.appendChild(tooltip);
  return container;
}

function buildCorridorPopupContent(params: {
  label: string;
  u: string;
  v: string;
  distanceKm: number;
  weightMins: number;
  isGroundBlocked: boolean;
  onToggle: () => void;
}): HTMLDivElement {
  const root = document.createElement("div");
  root.className = "space-y-2";

  const head = document.createElement("div");
  head.className = "pr-4";

  const title = document.createElement("div");
  title.className = "text-xs font-bold tracking-tight text-slate-50";
  title.textContent = params.label;

  const sub = document.createElement("div");
  sub.className = "mt-0.5 font-mono text-[10px] text-slate-400";
  sub.textContent = `${params.u} ↔ ${params.v} · ${params.distanceKm.toFixed(2)} km · ${params.weightMins} min`;

  head.appendChild(title);
  head.appendChild(sub);

  const statusRow = document.createElement("div");
  statusRow.className = "flex items-center justify-between gap-2";

  const statusBadge = document.createElement("span");
  statusBadge.className = params.isGroundBlocked
    ? "rounded border border-red-500/55 bg-red-950/70 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-red-200"
    : "rounded border border-emerald-500/45 bg-emerald-950/50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-200";
  statusBadge.textContent = params.isGroundBlocked ? "GROUND BLOCKED" : "PASSABLE";

  const actionBtn = document.createElement("button");
  actionBtn.type = "button";
  actionBtn.className = params.isGroundBlocked
    ? "cursor-pointer rounded border border-emerald-400/60 bg-emerald-600/90 px-2.5 py-1 font-mono text-[10px] font-semibold text-white transition-colors hover:bg-emerald-500"
    : "cursor-pointer rounded border border-red-400/60 bg-red-600/90 px-2.5 py-1 font-mono text-[10px] font-semibold text-white transition-colors hover:bg-red-500";
  actionBtn.textContent = params.isGroundBlocked ? "Clear Block" : "Block Ground";
  actionBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    params.onToggle();
  });

  statusRow.appendChild(statusBadge);
  statusRow.appendChild(actionBtn);

  root.appendChild(head);
  root.appendChild(statusRow);
  return root;
}

function buildHubPopupContent(params: {
  node: GraphNode;
  statusTags: string[];
}): HTMLDivElement {
  const root = document.createElement("div");
  root.className = "space-y-1.5";

  const top = document.createElement("div");
  top.className = "flex items-center gap-1.5 pr-4";

  const idBadge = document.createElement("span");
  idBadge.className =
    "rounded border border-cyan-500/50 bg-cyan-950/60 px-1.5 py-0.5 font-mono text-[10px] font-bold text-cyan-200";
  idBadge.textContent = params.node.id;

  const catBadge = document.createElement("span");
  catBadge.className =
    "rounded border border-slate-600/70 bg-slate-800/80 px-1.5 py-0.5 font-mono text-[9px] uppercase text-slate-300";
  catBadge.textContent = params.node.category;

  top.appendChild(idBadge);
  top.appendChild(catBadge);

  const name = document.createElement("div");
  name.className = "text-xs font-bold text-slate-50";
  name.textContent = params.node.name;

  const coords = document.createElement("div");
  coords.className = "font-mono text-[10px] text-slate-400";
  coords.textContent = `${params.node.lat.toFixed(4)}° N, ${params.node.lng.toFixed(4)}° E`;

  root.appendChild(top);
  root.appendChild(name);
  root.appendChild(coords);

  if (params.node.aliases.length > 0) {
    const aliases = document.createElement("div");
    aliases.className = "text-[11px] leading-snug text-slate-300";
    aliases.textContent = `Aliases: ${params.node.aliases.slice(0, 4).join(" · ")}`;
    root.appendChild(aliases);
  }

  if (params.statusTags.length > 0) {
    const tagsRow = document.createElement("div");
    tagsRow.className = "flex flex-wrap gap-1 pt-0.5";
    for (const tag of params.statusTags) {
      const pill = document.createElement("span");
      pill.className =
        tag === "BLOCKED"
          ? "rounded border border-red-500/55 bg-red-950/70 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-red-200"
          : tag === "RUMOR"
            ? "rounded border border-amber-500/55 bg-amber-950/70 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-amber-200"
            : "rounded border border-emerald-500/45 bg-emerald-950/60 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-emerald-200";
      pill.textContent = tag;
      tagsRow.appendChild(pill);
    }
    root.appendChild(tagsRow);
  }

  return root;
}

function findBasemapSymbolConfig(map: MapLibreMap): {
  firstSymbolId: string | undefined;
  symbolTextFont: string[] | null;
} {
  const style = map.getStyle();
  const layers = style?.layers ?? [];
  const firstSymbol = layers.find((layer) => layer.type === "symbol");
  let symbolTextFont: string[] | null = null;

  if (style?.glyphs) {
    for (const layer of layers) {
      if (layer.type === "symbol" && layer.layout && "text-font" in layer.layout) {
        const tf = layer.layout["text-font"];
        if (Array.isArray(tf) && tf.every((item) => typeof item === "string")) {
          symbolTextFont = tf as string[];
          break;
        }
      }
    }
  }

  return {
    firstSymbolId: firstSymbol?.id,
    symbolTextFont,
  };
}

export const TacticalGlobeMap: React.FC<TacticalGlobeMapProps> = ({
  graph,
  graphLoading = false,
  startNode = "B01",
  targetNode = null,
  assetType = "ambulance",
  blockedEdges,
  blockedNodes,
  rumorNodes = [],
  hazards = [],
  hybridRoute = null,
  baselineEnabled = false,
  baselineLoading = false,
  baselineResult = null,
  onToggleBaseline,
  onToggleRoadHazard,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const popupRef = useRef<Popup | null>(null);
  const markersRef = useRef<Marker[]>([]);
  const styleLoadedRef = useRef<boolean>(false);
  const fallbackAppliedRef = useRef<boolean>(false);
  const isSpinningRef = useRef<boolean>(true);
  const spinRafRef = useRef<number | null>(null);
  const cameraIntentRef = useRef<number>(0);
  const hoveredEdgeIdRef = useRef<string | null>(null);
  const lastFramedRouteRef = useRef<RouteResponse | null>(null);

  const [viewMode, setViewMode] = useState<"globe" | "city">("globe");
  const [isCityZoom, setIsCityZoom] = useState<boolean>(false);
  const [basemapMode, setBasemapMode] = useState<"fiord" | "offline">("fiord");
  const [layersOpen, setLayersOpen] = useState<boolean>(false);
  const [layersVisible, setLayersVisible] = useState<LayerVisibilityState>({
    corridors: true,
    hubs: true,
    hazards: true,
    rumors: true,
    hybridRoute: true,
    baseline: true,
  });
  const [cursorLngLat, setCursorLngLat] = useState<{ lng: number; lat: number }>({
    lng: BENGALURU_CENTER[0],
    lat: BENGALURU_CENTER[1],
  });
  const [hoverMeta, setHoverMeta] = useState<CorridorHoverMeta | null>(null);

  const nodeMap = useMemo(() => {
    const m = new Map<string, GraphNode>();
    if (!graph) return m;
    for (const n of graph.nodes) {
      m.set(n.id.toUpperCase(), n);
    }
    return m;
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

  const normalizedStart = normalizeNodeId(startNode) ?? "B01";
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

  // Determine which road labels currently have a ground block in the editable HITL draft
  const groundBlockedLabelsRef = useRef<Set<string>>(new Set());
  const groundBlockedEdgeKeysRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const labels = new Set<string>();
    const edgeKeys = new Set<string>();
    for (const h of hazards) {
      if (!h.blocks_ground) continue;
      const norm = normalizeRoadToken(h.location);
      if (norm) labels.add(norm);

      if (graph) {
        const aliasEntry = Object.entries(graph.landmark_aliases).find(
          ([k]) => normalizeRoadToken(k) === norm,
        )?.[1];
        if (aliasEntry?.type === "edge" && Array.isArray(aliasEntry.ref)) {
          if (Array.isArray(aliasEntry.ref[0])) {
            for (const pair of aliasEntry.ref as string[][]) {
              if (pair.length >= 2) edgeKeys.add(canonicalEdgeKey(pair[0], pair[1]));
            }
          } else if (aliasEntry.ref.length >= 2) {
            edgeKeys.add(
              canonicalEdgeKey(
                String(aliasEntry.ref[0]),
                String(aliasEntry.ref[1]),
              ),
            );
          }
        }
        for (const edge of graph.edges) {
          if (
            normalizeRoadToken(edge.label) === norm ||
            edge.aliases.some((a) => normalizeRoadToken(a) === norm)
          ) {
            labels.add(normalizeRoadToken(edge.label));
            edgeKeys.add(canonicalEdgeKey(edge.u, edge.v));
          }
        }
      }
    }
    for (const pair of effectiveBlockedEdgeSet) {
      edgeKeys.add(pair);
    }
    groundBlockedLabelsRef.current = labels;
    groundBlockedEdgeKeysRef.current = edgeKeys;
  }, [hazards, graph, effectiveBlockedEdgeSet]);

  const onToggleRoadHazardRef = useRef(onToggleRoadHazard);
  onToggleRoadHazardRef.current = onToggleRoadHazard;

  const nodeMapRef = useRef(nodeMap);
  nodeMapRef.current = nodeMap;
  const effectiveBlockedNodeSetRef = useRef(effectiveBlockedNodeSet);
  effectiveBlockedNodeSetRef.current = effectiveBlockedNodeSet;
  const rumorNodeSetRef = useRef(rumorNodeSet);
  rumorNodeSetRef.current = rumorNodeSet;
  const normalizedStartRef = useRef(normalizedStart);
  normalizedStartRef.current = normalizedStart;
  const normalizedTargetRef = useRef(normalizedTarget);
  normalizedTargetRef.current = normalizedTarget;

  // Build GeoJSON payloads from current props
  const geoJsonPayloads = useMemo(() => {
    const corridorFeatures: GeoJSON.Feature<GeoJSON.LineString>[] = [];
    const hubFeatures: GeoJSON.Feature<GeoJSON.Point>[] = [];

    if (graph) {
      for (const edge of graph.edges) {
        const edgeId = canonicalEdgeKey(edge.u, edge.v);
        const uUpper = edge.u.toUpperCase();
        const vUpper = edge.v.toUpperCase();
        const isBlocked =
          effectiveBlockedEdgeSet.has(edgeId) ||
          effectiveBlockedNodeSet.has(uUpper) ||
          effectiveBlockedNodeSet.has(vUpper);
        const uNode = nodeMap.get(uUpper);
        const vNode = nodeMap.get(vUpper);
        const coordinates =
          edge.coords && edge.coords.length >= 2
            ? edge.coords
            : uNode && vNode
              ? [
                  [uNode.lng, uNode.lat],
                  [vNode.lng, vNode.lat],
                ]
              : [];
        if (coordinates.length < 2) continue;

        corridorFeatures.push({
          type: "Feature",
          geometry: {
            type: "LineString",
            coordinates,
          },
          properties: {
            edgeId,
            u: uUpper,
            v: vUpper,
            label: edge.label,
            distance_km: edge.distance_km,
            weight: edge.weight,
            blocked: isBlocked,
            onHybrid: hybridEdgeSet.has(edgeId),
          },
        });
      }

      const deadEndActive = Boolean(hybridRoute?.error);
      for (const node of graph.nodes) {
        const idUpper = node.id.toUpperCase();
        hubFeatures.push({
          type: "Feature",
          geometry: {
            type: "Point",
            coordinates: [node.lng, node.lat],
          },
          properties: {
            id: idUpper,
            name: node.name,
            category: node.category,
            isStart: idUpper === normalizedStart,
            isTarget: normalizedTarget !== null && idUpper === normalizedTarget,
            isDeadEnd: deadEndActive && normalizedTarget !== null && idUpper === normalizedTarget,
            isBlocked: effectiveBlockedNodeSet.has(idUpper),
            isRumor: rumorNodeSet.has(idUpper),
            isOnHybrid: hybridNodeSet.has(idUpper),
            displayLabel: shortHubLabel(node),
          },
        });
      }
    }

    const hybridFeatures: GeoJSON.Feature<GeoJSON.LineString>[] = [];
    if (
      hybridRoute &&
      !hybridRoute.error &&
      hybridRoute.route_geometry &&
      hybridRoute.route_geometry.length >= 2
    ) {
      hybridFeatures.push({
        type: "Feature",
        geometry: {
          type: "LineString",
          coordinates: hybridRoute.route_geometry,
        },
        properties: {
          isAir: assetType === "drone",
        },
      });
    }

    const baselineFeatures: GeoJSON.Feature<GeoJSON.LineString>[] = [];
    if (
      baselineEnabled &&
      baselineResult &&
      baselineResult.ai_route_geometry &&
      baselineResult.ai_route_geometry.length >= 2
    ) {
      baselineFeatures.push({
        type: "Feature",
        geometry: {
          type: "LineString",
          coordinates: baselineResult.ai_route_geometry,
        },
        properties: {},
      });
    }

    const rumorFeatures: GeoJSON.Feature<GeoJSON.Point>[] = [];
    for (const rumorId of rumorNodeSet) {
      const node = nodeMap.get(rumorId);
      if (!node) continue;
      rumorFeatures.push({
        type: "Feature",
        geometry: {
          type: "Point",
          coordinates: [node.lng, node.lat],
        },
        properties: {
          id: node.id.toUpperCase(),
          name: node.name,
        },
      });
    }

    return {
      corridors: {
        type: "FeatureCollection" as const,
        features: corridorFeatures,
      },
      hubs: {
        type: "FeatureCollection" as const,
        features: hubFeatures,
      },
      rumors: {
        type: "FeatureCollection" as const,
        features: rumorFeatures,
      },
      hybrid: {
        type: "FeatureCollection" as const,
        features: hybridFeatures,
      },
      baseline: {
        type: "FeatureCollection" as const,
        features: baselineFeatures,
      },
    };
  }, [
    graph,
    nodeMap,
    effectiveBlockedEdgeSet,
    effectiveBlockedNodeSet,
    rumorNodeSet,
    hybridEdgeSet,
    hybridNodeSet,
    normalizedStart,
    normalizedTarget,
    hybridRoute,
    assetType,
    baselineEnabled,
    baselineResult,
  ]);

  const geoJsonPayloadsRef = useRef(geoJsonPayloads);
  geoJsonPayloadsRef.current = geoJsonPayloads;

  const layersVisibleRef = useRef(layersVisible);
  layersVisibleRef.current = layersVisible;

  const stopSpin = useCallback((cancelPendingFlyIntent = true) => {
    isSpinningRef.current = false;
    if (cancelPendingFlyIntent) {
      cameraIntentRef.current += 1;
    }
    if (spinRafRef.current !== null) {
      cancelAnimationFrame(spinRafRef.current);
      spinRafRef.current = null;
    }
  }, []);

  const startSpin = useCallback(() => {
    if (
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }
    if (spinRafRef.current !== null) {
      cancelAnimationFrame(spinRafRef.current);
      spinRafRef.current = null;
    }
    isSpinningRef.current = true;
    let lastTime = performance.now();

    const tick = (now: number) => {
      const map = mapRef.current;
      if (!isSpinningRef.current || !map) {
        spinRafRef.current = null;
        return;
      }
      const dt = Math.min(0.1, (now - lastTime) / 1000);
      lastTime = now;

      if (!map.isMoving() && !map.isZooming() && !map.isRotating()) {
        const zoom = map.getZoom();
        if (zoom < 5.5) {
          const center = map.getCenter();
          const rawNext = center.lng + dt * 2.4;
          const nextLng = ((rawNext + 180) % 360 + 360) % 360 - 180;
          map.setCenter([nextLng, center.lat]);
        }
      }

      spinRafRef.current = requestAnimationFrame(tick);
    };

    spinRafRef.current = requestAnimationFrame(tick);
  }, []);

  const flyToCity = useCallback(() => {
    const map = mapRef.current;
    stopSpin(true);
    setViewMode("city");
    if (!map) return;
    map.flyTo({
      center: BENGALURU_CENTER,
      zoom: 12.2,
      pitch: 25,
      bearing: 0,
      duration: 2200,
      essential: true,
    });
  }, [stopSpin]);

  const flyToGlobe = useCallback(() => {
    const map = mapRef.current;
    stopSpin(true);
    setViewMode("globe");
    if (!map) return;
    const intentId = ++cameraIntentRef.current;
    map.flyTo({
      center: GLOBE_CENTER,
      zoom: 2.1,
      pitch: 15,
      bearing: 0,
      duration: 2000,
      essential: true,
    });
    map.once("moveend", () => {
      if (cameraIntentRef.current === intentId) {
        startSpin();
      }
    });
  }, [stopSpin, startSpin]);

  const flyToCityRef = useRef(flyToCity);
  flyToCityRef.current = flyToCity;

  const syncLayerVisibilityOnMap = useCallback((map: MapLibreMap, vis: LayerVisibilityState) => {
    const setVis = (layerId: string, visible: boolean) => {
      if (map.getLayer(layerId)) {
        map.setLayoutProperty(layerId, "visibility", visible ? "visible" : "none");
      }
    };
    setVis(LAYER_CORRIDORS_BASE, vis.corridors);
    setVis(LAYER_CORRIDORS_HIT, vis.corridors);
    setVis(LAYER_CORRIDORS_BLOCKED_GLOW, vis.hazards);
    setVis(LAYER_CORRIDORS_BLOCKED, vis.hazards);

    setVis(LAYER_HYBRID_GLOW, vis.hybridRoute);
    setVis(LAYER_HYBRID_GROUND, vis.hybridRoute);
    setVis(LAYER_HYBRID_AIR, vis.hybridRoute);

    setVis(LAYER_BASELINE_LINE, vis.baseline);

    setVis(LAYER_HUBS_HAZARD_HALO, vis.hazards);
    setVis(LAYER_RUMORS_HALO, vis.rumors);
    setVis(LAYER_RUMORS_BADGE_BG, vis.rumors);
    setVis(LAYER_RUMORS_BADGE_TEXT, vis.rumors);
    setVis(LAYER_HUBS_HOSPITAL_RING, vis.hubs);
    setVis(LAYER_HUBS_TARGET_RETICLE, vis.hubs);
    setVis(LAYER_HUBS_CIRCLES, vis.hubs);
    setVis(LAYER_HUBS_LABELS, vis.hubs);
  }, []);

  const syncSourcesOnMap = useCallback((map: MapLibreMap) => {
    const styleReady =
      Boolean(map.isStyleLoaded()) ||
      (styleLoadedRef.current && Boolean(map.getSource(SOURCE_CORRIDORS)));
    if (!styleReady) return;

    const payloads = geoJsonPayloadsRef.current;
    (map.getSource(SOURCE_CORRIDORS) as GeoJSONSource | undefined)?.setData(
      payloads.corridors,
    );
    (map.getSource(SOURCE_HYBRID) as GeoJSONSource | undefined)?.setData(
      payloads.hybrid,
    );
    (map.getSource(SOURCE_BASELINE) as GeoJSONSource | undefined)?.setData(
      payloads.baseline,
    );
    (map.getSource(SOURCE_HUBS) as GeoJSONSource | undefined)?.setData(
      payloads.hubs,
    );
    (map.getSource(SOURCE_RUMORS) as GeoJSONSource | undefined)?.setData(
      payloads.rumors,
    );

    syncLayerVisibilityOnMap(map, layersVisibleRef.current);
  }, [syncLayerVisibilityOnMap]);

  const initSourcesAndLayers = useCallback(
    (map: MapLibreMap) => {
      const { firstSymbolId, symbolTextFont } = findBasemapSymbolConfig(map);

      if (!map.getSource(SOURCE_CORRIDORS)) {
        map.addSource(SOURCE_CORRIDORS, {
          type: "geojson",
          data: emptyFeatureCollection(),
          promoteId: "edgeId",
        });
      }
      if (!map.getSource(SOURCE_HYBRID)) {
        map.addSource(SOURCE_HYBRID, {
          type: "geojson",
          data: emptyFeatureCollection(),
        });
      }
      if (!map.getSource(SOURCE_BASELINE)) {
        map.addSource(SOURCE_BASELINE, {
          type: "geojson",
          data: emptyFeatureCollection(),
        });
      }
      if (!map.getSource(SOURCE_HUBS)) {
        map.addSource(SOURCE_HUBS, {
          type: "geojson",
          data: emptyFeatureCollection(),
          promoteId: "id",
        });
      }
      if (!map.getSource(SOURCE_RUMORS)) {
        map.addSource(SOURCE_RUMORS, {
          type: "geojson",
          data: emptyFeatureCollection(),
          promoteId: "id",
        });
      }

      const addBelowLabels = (layer: LayerSpecification) => {
        if (!map.getLayer(layer.id)) {
          map.addLayer(layer, firstSymbolId);
        }
      };

      const addAboveLabels = (layer: LayerSpecification) => {
        if (!map.getLayer(layer.id)) {
          map.addLayer(layer);
        }
      };

      // Base arterial web (rendered beneath basemap street labels)
      addBelowLabels({
        id: LAYER_CORRIDORS_BASE,
        type: "line",
        source: SOURCE_CORRIDORS,
        filter: ["!=", ["get", "blocked"], true],
        layout: {
          "line-cap": "round",
          "line-join": "round",
        },
        paint: {
          "line-color": [
            "case",
            ["boolean", ["feature-state", "hover"], false],
            "#38bdf8",
            ["get", "onHybrid"],
            "#38bdf8",
            "#527296",
          ],
          "line-width": [
            "interpolate",
            ["linear"],
            ["zoom"],
            2,
            1.2,
            10,
            ["case", ["boolean", ["feature-state", "hover"], false], 4.2, 2.2],
            14,
            ["case", ["boolean", ["feature-state", "hover"], false], 5.5, 3.0],
          ],
          "line-opacity": [
            "case",
            ["boolean", ["feature-state", "hover"], false],
            0.95,
            0.58,
          ],
        },
      });

      // Invisible generous hit-target for road hover & click
      addBelowLabels({
        id: LAYER_CORRIDORS_HIT,
        type: "line",
        source: SOURCE_CORRIDORS,
        layout: {
          "line-cap": "round",
          "line-join": "round",
        },
        paint: {
          "line-color": "#000000",
          "line-width": 16,
          "line-opacity": 0,
        },
      });

      // Blocked roads (glow + bold dashed crimson)
      addBelowLabels({
        id: LAYER_CORRIDORS_BLOCKED_GLOW,
        type: "line",
        source: SOURCE_CORRIDORS,
        filter: ["==", ["get", "blocked"], true],
        layout: {
          "line-cap": "round",
          "line-join": "round",
        },
        paint: {
          "line-color": "#ef4444",
          "line-width": 9,
          "line-opacity": 0.25,
          "line-blur": 3,
        },
      });

      addBelowLabels({
        id: LAYER_CORRIDORS_BLOCKED,
        type: "line",
        source: SOURCE_CORRIDORS,
        filter: ["==", ["get", "blocked"], true],
        layout: {
          "line-cap": "butt",
          "line-join": "round",
        },
        paint: {
          "line-color": "#ef4444",
          "line-width": ["interpolate", ["linear"], ["zoom"], 2, 2, 11, 4.8],
          "line-dasharray": [2.2, 1.4],
          "line-opacity": 0.96,
        },
      });

      // Hybrid optimal route (multi-layer glow + ground solid cyan / air emerald)
      addBelowLabels({
        id: LAYER_HYBRID_GLOW,
        type: "line",
        source: SOURCE_HYBRID,
        layout: {
          "line-cap": "round",
          "line-join": "round",
        },
        paint: {
          "line-color": ["case", ["get", "isAir"], "#10b981", "#38bdf8"],
          "line-width": 12,
          "line-opacity": 0.34,
          "line-blur": 4,
        },
      });

      addBelowLabels({
        id: LAYER_HYBRID_GROUND,
        type: "line",
        source: SOURCE_HYBRID,
        filter: ["!=", ["get", "isAir"], true],
        layout: {
          "line-cap": "round",
          "line-join": "round",
        },
        paint: {
          "line-color": "#0ea5e9",
          "line-width": ["interpolate", ["linear"], ["zoom"], 2, 2.5, 11, 5.2],
          "line-opacity": 0.98,
        },
      });

      addBelowLabels({
        id: LAYER_HYBRID_AIR,
        type: "line",
        source: SOURCE_HYBRID,
        filter: ["==", ["get", "isAir"], true],
        layout: {
          "line-cap": "round",
          "line-join": "round",
        },
        paint: {
          "line-color": "#10b981",
          "line-width": ["interpolate", ["linear"], ["zoom"], 2, 2.5, 11, 4.6],
          "line-dasharray": [2.4, 1.4],
          "line-opacity": 0.98,
        },
      });

      // AI-Only Baseline Overlay (clean yellow dotted line so cyan Hybrid route shows through gaps)
      addBelowLabels({
        id: LAYER_BASELINE_LINE,
        type: "line",
        source: SOURCE_BASELINE,
        layout: {
          "line-cap": "round",
          "line-join": "round",
        },
        paint: {
          "line-color": "#fde047",
          "line-width": 3,
          "line-dasharray": [0.8, 2.2],
          "line-opacity": 0.95,
        },
      });

      // Hubs & Status Halos (drawn above basemap labels)
      addAboveLabels({
        id: LAYER_HUBS_HAZARD_HALO,
        type: "circle",
        source: SOURCE_HUBS,
        filter: ["==", ["get", "isBlocked"], true],
        paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 2, 6, 11, 14],
          "circle-color": "rgba(239, 68, 68, 0.2)",
          "circle-stroke-color": "#ef4444",
          "circle-stroke-width": 1.6,
        },
      });

      addAboveLabels({
        id: LAYER_HUBS_HOSPITAL_RING,
        type: "circle",
        source: SOURCE_HUBS,
        filter: ["==", ["get", "category"], "hospital"],
        paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 2, 5.2, 11, 12],
          "circle-color": "rgba(37, 99, 235, 0.22)",
          "circle-stroke-color": "#2563eb",
          "circle-stroke-width": 1.8,
        },
      });

      addAboveLabels({
        id: LAYER_HUBS_TARGET_RETICLE,
        type: "circle",
        source: SOURCE_HUBS,
        filter: ["==", ["get", "isTarget"], true],
        paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 2, 5.5, 10, 12.5, 14, 15.5],
          "circle-color": "rgba(9, 17, 30, 0.18)",
          "circle-stroke-color": ["case", ["get", "isDeadEnd"], "#ef4444", "#f8fafc"],
          "circle-stroke-width": 1.8,
        },
      });

      addAboveLabels({
        id: LAYER_HUBS_CIRCLES,
        type: "circle",
        source: SOURCE_HUBS,
        paint: {
          "circle-radius": [
            "interpolate",
            ["linear"],
            ["zoom"],
            2,
            ["case", ["==", ["get", "id"], "B01"], 4.4, 2.5],
            10,
            [
              "case",
              ["any", ["get", "isStart"], ["get", "isTarget"], ["get", "isBlocked"]],
              8.2,
              ["==", ["get", "category"], "hospital"],
              7.2,
              5.2,
            ],
            14,
            [
              "case",
              ["any", ["get", "isStart"], ["get", "isTarget"], ["get", "isBlocked"]],
              10.2,
              ["==", ["get", "category"], "hospital"],
              8.8,
              6.5,
            ],
          ],
          "circle-color": [
            "case",
            ["get", "isBlocked"],
            "#7f1d1d",
            ["get", "isStart"],
            "#09111e",
            ["get", "isTarget"],
            ["case", ["get", "isDeadEnd"], "#7f1d1d", "#09111e"],
            ["==", ["get", "category"], "hq"],
            "#09111e",
            ["==", ["get", "category"], "hospital"],
            "#f8fafc",
            ["get", "isOnHybrid"],
            "#1d4ed8",
            "#0f172a",
          ],
          "circle-stroke-color": [
            "case",
            ["get", "isBlocked"],
            "#ef4444",
            ["get", "isStart"],
            "#34d399",
            ["get", "isTarget"],
            ["case", ["get", "isDeadEnd"], "#ef4444", "#38bdf8"],
            ["==", ["get", "category"], "hq"],
            "#34d399",
            ["==", ["get", "category"], "hospital"],
            "#2563eb",
            ["get", "isOnHybrid"],
            "#60a5fa",
            "#64748b",
          ],
          "circle-stroke-width": [
            "case",
            [
              "any",
              ["get", "isStart"],
              ["get", "isTarget"],
              ["get", "isBlocked"],
              ["==", ["get", "category"], "hospital"],
              ["==", ["get", "category"], "hq"],
            ],
            2.5,
            1.6,
          ],
        },
      });

      const labelLayout: Record<string, unknown> = {
        "text-field": ["get", "displayLabel"],
        "text-size": ["interpolate", ["linear"], ["zoom"], 10, 10, 13.5, 11.5],
        "text-offset": [0, 1.35],
        "text-anchor": "top",
        "text-optional": true,
        "text-allow-overlap": false,
      };
      if (symbolTextFont) {
        labelLayout["text-font"] = symbolTextFont;
      }

      addAboveLabels({
        id: LAYER_HUBS_LABELS,
        type: "symbol",
        source: SOURCE_HUBS,
        minzoom: 10,
        layout: labelLayout as LayerSpecification["layout"],
        paint: {
          "text-color": [
            "case",
            ["get", "isBlocked"],
            "#fca5a5",
            ["get", "isStart"],
            "#d1fae5",
            ["get", "isTarget"],
            ["case", ["get", "isDeadEnd"], "#fca5a5", "#f8fafc"],
            ["==", ["get", "category"], "hq"],
            "#d1fae5",
            ["==", ["get", "category"], "hospital"],
            "#e0f2fe",
            "#cbd5e1",
          ],
          "text-halo-color": "#050912",
          "text-halo-width": 1.8,
        },
      } as LayerSpecification);

      // WebGL-anchored Rumor layers (caution ring + [12, -12] '!' badge bound to SOURCE_RUMORS)
      addAboveLabels({
        id: LAYER_RUMORS_HALO,
        type: "circle",
        source: SOURCE_RUMORS,
        paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 2, 7.5, 11, 16],
          "circle-color": "rgba(245, 158, 11, 0.14)",
          "circle-stroke-color": "#f59e0b",
          "circle-stroke-width": 2.2,
        },
      });

      addAboveLabels({
        id: LAYER_RUMORS_BADGE_BG,
        type: "circle",
        source: SOURCE_RUMORS,
        paint: {
          "circle-radius": 7.5,
          "circle-color": "#f59e0b",
          "circle-stroke-color": "#06090f",
          "circle-stroke-width": 1.6,
          "circle-translate": [12, -12],
          "circle-translate-anchor": "viewport",
        },
      });

      const rumorTextLayout: Record<string, unknown> = {
        "text-field": "!",
        "text-size": 11,
        "text-anchor": "center",
        "text-allow-overlap": true,
        "text-ignore-placement": true,
      };
      if (symbolTextFont) {
        rumorTextLayout["text-font"] = symbolTextFont;
      }

      addAboveLabels({
        id: LAYER_RUMORS_BADGE_TEXT,
        type: "symbol",
        source: SOURCE_RUMORS,
        layout: rumorTextLayout as LayerSpecification["layout"],
        paint: {
          "text-color": "#06090f",
          "text-translate": [12, -12],
          "text-translate-anchor": "viewport",
        },
      } as LayerSpecification);
    },
    [],
  );

  // Initialize MapLibre v6 Map instance once
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    styleLoadedRef.current = false;
    fallbackAppliedRef.current = false;

    const map = new MapLibreMap({
      container,
      style: FIORD_STYLE_URL,
      center: GLOBE_CENTER,
      zoom: 2.1,
      pitch: 15,
      bearing: 0,
      attributionControl: false,
    });
    mapRef.current = map;

    map.addControl(new AttributionControl({ compact: true }), "bottom-right");

    const cancelSpinOnUserAction = () => {
      stopSpin(true);
    };

    map.on("mousedown", cancelSpinOnUserAction);
    map.on("wheel", cancelSpinOnUserAction);
    map.on("touchstart", cancelSpinOnUserAction);
    map.on("dragstart", cancelSpinOnUserAction);

    const handleZoomThreshold = () => {
      setIsCityZoom(map.getZoom() >= 6.8);
    };
    const handleZoomEnd = () => {
      const city = map.getZoom() >= 6.8;
      setIsCityZoom(city);
      setViewMode(city ? "city" : "globe");
    };
    map.on("zoom", handleZoomThreshold);
    map.on("zoomend", handleZoomEnd);

    const handleMouseMove = (e: MapMouseEvent) => {
      setCursorLngLat({ lng: e.lngLat.lng, lat: e.lngLat.lat });
    };
    map.on("mousemove", handleMouseMove);

    const clearHoverEdge = () => {
      if (hoveredEdgeIdRef.current !== null && map.getSource(SOURCE_CORRIDORS)) {
        map.setFeatureState(
          { source: SOURCE_CORRIDORS, id: hoveredEdgeIdRef.current },
          { hover: false },
        );
      }
      hoveredEdgeIdRef.current = null;
      setHoverMeta(null);
      map.getCanvas().style.cursor = "";
    };

    map.on("mousemove", LAYER_CORRIDORS_HIT, (e: MapLayerMouseEvent) => {
      const feat = e.features?.[0];
      if (!feat || !feat.properties) return;
      const edgeId = String(feat.properties.edgeId ?? "");
      if (!edgeId) return;

      if (hoveredEdgeIdRef.current && hoveredEdgeIdRef.current !== edgeId) {
        map.setFeatureState(
          { source: SOURCE_CORRIDORS, id: hoveredEdgeIdRef.current },
          { hover: false },
        );
      }
      hoveredEdgeIdRef.current = edgeId;
      map.setFeatureState(
        { source: SOURCE_CORRIDORS, id: edgeId },
        { hover: true },
      );
      map.getCanvas().style.cursor = "pointer";
      setHoverMeta({
        label: String(feat.properties.label ?? ""),
        u: String(feat.properties.u ?? ""),
        v: String(feat.properties.v ?? ""),
        distanceKm: Number(feat.properties.distance_km ?? 0),
        weightMins: Number(feat.properties.weight ?? 0),
        blocked: Boolean(feat.properties.blocked),
      });
    });

    map.on("mouseleave", LAYER_CORRIDORS_HIT, clearHoverEdge);

    map.on("mouseenter", LAYER_HUBS_CIRCLES, () => {
      map.getCanvas().style.cursor = "pointer";
    });
    map.on("mouseleave", LAYER_HUBS_CIRCLES, () => {
      if (!hoveredEdgeIdRef.current) {
        map.getCanvas().style.cursor = "";
      }
    });

    map.on("click", (e: MapMouseEvent) => {
      if (popupRef.current) {
        popupRef.current.remove();
        popupRef.current = null;
      }

      // Priority 1: Hub circle click
      if (map.getLayer(LAYER_HUBS_CIRCLES)) {
        const hubHits = map.queryRenderedFeatures(e.point, {
          layers: [LAYER_HUBS_CIRCLES],
        });
        if (hubHits.length > 0 && hubHits[0].properties) {
          const hubId = String(hubHits[0].properties.id ?? "").toUpperCase();
          const hub = nodeMapRef.current.get(hubId);
          if (hub) {
            const tags: string[] = [];
            if (hubId === normalizedStartRef.current) tags.push("START");
            if (hubId === normalizedTargetRef.current) tags.push("TARGET");
            if (effectiveBlockedNodeSetRef.current.has(hubId)) tags.push("BLOCKED");
            if (rumorNodeSetRef.current.has(hubId)) tags.push("RUMOR");

            const popup = new Popup({
              className: "rr-tactical-popup",
              closeButton: true,
              closeOnClick: false,
              offset: 12,
            })
              .setLngLat([hub.lng, hub.lat])
              .setDOMContent(buildHubPopupContent({ node: hub, statusTags: tags }))
              .addTo(map);
            popupRef.current = popup;
            return;
          }
        }
      }

      // Priority 2: Corridor click -> Block Ground / Clear Block HITL toggle
      if (map.getLayer(LAYER_CORRIDORS_HIT)) {
        const edgeHits = map.queryRenderedFeatures(e.point, {
          layers: [LAYER_CORRIDORS_HIT],
        });
        if (edgeHits.length > 0 && edgeHits[0].properties) {
          const props = edgeHits[0].properties;
          const label = String(props.label ?? "");
          const u = String(props.u ?? "");
          const v = String(props.v ?? "");
          const distanceKm = Number(props.distance_km ?? 0);
          const weightMins = Number(props.weight ?? 0);
          const edgeKey = canonicalEdgeKey(u, v);

          const isGroundBlocked =
            groundBlockedLabelsRef.current.has(normalizeRoadToken(label)) ||
            groundBlockedEdgeKeysRef.current.has(edgeKey);

          const popup = new Popup({
            className: "rr-tactical-popup",
            closeButton: true,
            closeOnClick: false,
            offset: 10,
          });

          const domContent = buildCorridorPopupContent({
            label,
            u,
            v,
            distanceKm,
            weightMins,
            isGroundBlocked,
            onToggle: () => {
              onToggleRoadHazardRef.current?.(label, !isGroundBlocked);
              popup.remove();
              if (popupRef.current === popup) {
                popupRef.current = null;
              }
            },
          });

          popup.setLngLat(e.lngLat).setDOMContent(domContent).addTo(map);
          popupRef.current = popup;
        }
      }
    });

    map.on("style.load", () => {
      styleLoadedRef.current = true;
      map.setProjection({ type: "globe" });
      map.setSky({
        "sky-color": "#060d1a",
        "horizon-color": "#1a3b6e",
        "sky-horizon-blend": 0.45,
        "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 0, 1, 5, 1, 7, 0],
      });
      initSourcesAndLayers(map);
      syncSourcesOnMap(map);
    });

    map.on("error", (ev) => {
      if (!styleLoadedRef.current && !fallbackAppliedRef.current) {
        const styleMissing = !map.getStyle()?.layers?.length;
        if (styleMissing || !("sourceId" in ev)) {
          fallbackAppliedRef.current = true;
          setBasemapMode("offline");
          map.setStyle(OFFLINE_FALLBACK_STYLE);
        }
      }
    });

    const resizeObserver = new ResizeObserver(() => {
      map.resize();
    });
    resizeObserver.observe(container);

    startSpin();

    return () => {
      resizeObserver.disconnect();
      stopSpin(true);
      if (popupRef.current) {
        popupRef.current.remove();
        popupRef.current = null;
      }
      for (const m of markersRef.current) {
        m.remove();
      }
      markersRef.current = [];
      map.remove();
      mapRef.current = null;
    };
  }, [initSourcesAndLayers, startSpin, stopSpin, syncSourcesOnMap]);

  // Reactive GeoJSON & visibility sync guarded by map.isStyleLoaded()
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (map.isStyleLoaded()) {
      syncSourcesOnMap(map);
      return;
    }

    // If style loaded earlier and OpenFreeMap tiles are streaming mid-pan,
    // update local GeoJSON immediately so overlays never lag or vanish.
    if (styleLoadedRef.current && map.getSource(SOURCE_CORRIDORS)) {
      syncSourcesOnMap(map);
    }
  }, [geoJsonPayloads, layersVisible, syncSourcesOnMap]);

  // Synchronize HTML/SVG Markers (Globe Beacon, Start/Target, Blocked Halo, Rumors, Hospitals, Violations)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    for (const m of markersRef.current) {
      m.remove();
    }
    markersRef.current = [];

    const nextMarkers: Marker[] = [];

    // 1. Globe Bengaluru Beacon when zoomed out
    if (!isCityZoom) {
      const beacon = new Marker({
        element: buildGlobeBeaconElement(() => flyToCityRef.current()),
        anchor: "center",
      })
        .setLngLat(BENGALURU_CENTER)
        .addTo(map);
      nextMarkers.push(beacon);
    } else {
      // 2. City-level tactical markers (Rumors rendered in WebGL via SOURCE_RUMORS)
      if (layersVisible.hazards) {
        for (const blockedId of effectiveBlockedNodeSet) {
          const node = nodeMap.get(blockedId);
          if (!node) continue;
          const halo = new Marker({
            element: buildBlockedHaloMarkerElement(),
            anchor: "center",
          })
            .setLngLat([node.lng, node.lat])
            .addTo(map);
          nextMarkers.push(halo);
        }
      }

      if (layersVisible.hubs) {
        for (const node of nodeMap.values()) {
          if (node.category === "hospital") {
            const hosp = new Marker({
              element: buildHospitalPlusMarkerElement(),
              anchor: "center",
              offset: [11, -11],
            })
              .setLngLat([node.lng, node.lat])
              .addTo(map);
            nextMarkers.push(hosp);
          }
        }

        const startHub = nodeMap.get(normalizedStart);
        if (startHub) {
          const startMarker = new Marker({
            element: buildRoleBadgeMarkerElement("start", startHub.id, false),
            anchor: "center",
            offset: [0, -26],
          })
            .setLngLat([startHub.lng, startHub.lat])
            .addTo(map);
          nextMarkers.push(startMarker);
        }

        const targetHub = normalizedTarget ? nodeMap.get(normalizedTarget) : null;
        if (targetHub) {
          const targetMarker = new Marker({
            element: buildRoleBadgeMarkerElement(
              "target",
              targetHub.id,
              Boolean(hybridRoute?.error),
            ),
            anchor: "center",
            offset: [0, -26],
          })
            .setLngLat([targetHub.lng, targetHub.lat])
            .addTo(map);
          nextMarkers.push(targetMarker);
        }
      }
    }

    // 3. Circular Red X Markers on AI-Only Baseline Violations
    if (baselineEnabled && baselineResult && layersVisible.baseline) {
      for (const seg of baselineResult.violation_segments ?? []) {
        let lng = seg.midpoint_lng;
        let lat = seg.midpoint_lat;
        if (lng === null || lat === null) {
          const uNode = nodeMap.get(seg.u.toUpperCase());
          const vNode = nodeMap.get(seg.v.toUpperCase());
          if (uNode && vNode) {
            lng = (uNode.lng + vNode.lng) / 2;
            lat = (uNode.lat + vNode.lat) / 2;
          }
        }
        if (lng === null || lat === null) continue;

        const vMarker = new Marker({
          element: buildViolationXMarkerElement(seg),
          anchor: "center",
        })
          .setLngLat([lng, lat])
          .addTo(map);
        nextMarkers.push(vMarker);
      }
    }

    markersRef.current = nextMarkers;
  }, [
    isCityZoom,
    layersVisible,
    nodeMap,
    effectiveBlockedNodeSet,
    rumorNodeSet,
    normalizedStart,
    normalizedTarget,
    hybridRoute,
    baselineEnabled,
    baselineResult,
  ]);

  // Automatically frame Start, Target, Route Geometry & Blocked Hazards when a new hybridRoute is computed
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !hybridRoute || !graph) return;
    if (lastFramedRouteRef.current === hybridRoute) return;
    lastFramedRouteRef.current = hybridRoute;

    stopSpin(true);
    setViewMode("city");

    const bounds = new LngLatBounds();
    const sNode = nodeMap.get(normalizedStart);
    if (sNode) bounds.extend([sNode.lng, sNode.lat]);

    const tNode = normalizedTarget ? nodeMap.get(normalizedTarget) : null;
    if (tNode) bounds.extend([tNode.lng, tNode.lat]);

    for (const pt of hybridRoute.route_geometry ?? []) {
      if (pt.length >= 2) bounds.extend([pt[0], pt[1]]);
    }

    const blockedSet = new Set(
      (hybridRoute.blocked_edges ?? []).map((p) =>
        p.length >= 2 ? canonicalEdgeKey(p[0], p[1]) : "",
      ),
    );
    for (const edge of graph.edges) {
      if (!blockedSet.has(canonicalEdgeKey(edge.u, edge.v))) continue;
      for (const pt of edge.coords ?? []) {
        if (pt.length >= 2) bounds.extend([pt[0], pt[1]]);
      }
      const eu = nodeMap.get(edge.u.toUpperCase());
      const ev = nodeMap.get(edge.v.toUpperCase());
      if (eu) bounds.extend([eu.lng, eu.lat]);
      if (ev) bounds.extend([ev.lng, ev.lat]);
    }

    for (const bId of hybridRoute.blocked_nodes ?? []) {
      const bNode = nodeMap.get(bId.toUpperCase());
      if (bNode) bounds.extend([bNode.lng, bNode.lat]);
    }

    if (bounds.isEmpty()) {
      map.flyTo({
        center: BENGALURU_CENTER,
        zoom: 12.2,
        pitch: 25,
        duration: 1800,
        essential: true,
      });
      return;
    }

    const sw = bounds.getSouthWest();
    const ne = bounds.getNorthEast();
    if (Math.abs(ne.lng - sw.lng) < 0.0005 && Math.abs(ne.lat - sw.lat) < 0.0005) {
      map.flyTo({
        center: [ne.lng, ne.lat],
        zoom: 13.5,
        pitch: 25,
        duration: 1800,
        essential: true,
      });
      return;
    }

    map.fitBounds(bounds, {
      padding: 80,
      maxZoom: 14.2,
      duration: 1800,
      pitch: 25,
      essential: true,
    });
  }, [hybridRoute, graph, nodeMap, normalizedStart, normalizedTarget, stopSpin]);

  const toggleLayerVisibility = (key: keyof LayerVisibilityState) => {
    setLayersVisible((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const baselineToggleDisabled =
    !hybridRoute || baselineLoading || !onToggleBaseline;

  return (
    <section
      aria-label="3D Globe and Bengaluru Street-Level Tactical Map"
      className="relative flex h-full w-full flex-col overflow-hidden rounded-md border border-[#1B263B] bg-[#040811]"
    >
      {/* MapLibre WebGL Container with Deep Space Backdrop */}
      <div className="globe-space-backdrop relative flex-1 min-h-0">
        <div ref={containerRef} className="h-full w-full" />

        {/* Subtle Tactical Corner Brackets */}
        <span className="pointer-events-none absolute left-2 top-2 z-10 h-3 w-3 border-l border-t border-cyan-400/35" />
        <span className="pointer-events-none absolute right-2 top-2 z-10 h-3 w-3 border-r border-t border-cyan-400/35" />
        <span className="pointer-events-none absolute bottom-2 left-2 z-10 h-3 w-3 border-b border-l border-cyan-400/35" />
        <span className="pointer-events-none absolute bottom-2 right-2 z-10 h-3 w-3 border-b border-r border-cyan-400/35" />

        {/* Top-Left HUD: 3D Globe / City Switcher + Collapsible Layers Checklist */}
        <div className="absolute left-3.5 top-3.5 z-20 flex flex-col items-start gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {/* 3D Globe / City Pill Switcher */}
            <div
              role="group"
              aria-label="Map camera perspective"
              className="inline-flex items-center rounded border border-[#243652] bg-[#070E1B]/90 p-0.5 shadow-xl backdrop-blur-md"
            >
              <button
                type="button"
                onClick={flyToGlobe}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-sm px-2.5 py-1 font-mono text-[11px] font-semibold transition-colors ${
                  viewMode === "globe"
                    ? "bg-cyan-500/20 text-cyan-200 ring-1 ring-cyan-400/50"
                    : "text-slate-300 hover:bg-[#111D31] hover:text-white"
                }`}
              >
                <Globe className="h-3.5 w-3.5" />
                <span>3D Globe</span>
              </button>
              <button
                type="button"
                onClick={flyToCity}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-sm px-2.5 py-1 font-mono text-[11px] font-semibold transition-colors ${
                  viewMode === "city"
                    ? "bg-cyan-500/20 text-cyan-200 ring-1 ring-cyan-400/50"
                    : "text-slate-300 hover:bg-[#111D31] hover:text-white"
                }`}
              >
                <Building2 className="h-3.5 w-3.5" />
                <span>City</span>
              </button>
            </div>

            {/* Layers Toggle Button */}
            <button
              type="button"
              aria-expanded={layersOpen}
              onClick={() => setLayersOpen((o) => !o)}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded border px-2.5 py-1.5 font-mono text-[11px] font-semibold shadow-xl backdrop-blur-md transition-colors ${
                layersOpen
                  ? "border-cyan-400/60 bg-[#0D1A2E]/95 text-cyan-200"
                  : "border-[#243652] bg-[#070E1B]/90 text-slate-200 hover:border-cyan-400/45 hover:bg-[#0D1A2E]"
              }`}
            >
              <Layers className="h-3.5 w-3.5 text-cyan-400" />
              <span>Layers</span>
            </button>
          </div>

          {/* Collapsible Layers Checklist */}
          {layersOpen && (
            <div className="w-48 rounded border border-[#243652] bg-[#070E1B]/95 p-2.5 shadow-2xl backdrop-blur-md">
              <div className="mb-1.5 flex items-center justify-between border-b border-[#1B2A42] pb-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                <span>Vector Layers</span>
                <span>{Object.values(layersVisible).filter(Boolean).length}/6</span>
              </div>
              <div className="space-y-1">
                {LAYER_TOGGLE_ITEMS.map((item) => (
                  <label
                    key={item.key}
                    className="flex cursor-pointer items-center justify-between rounded px-1.5 py-1 text-xs text-slate-200 transition-colors hover:bg-[#111D31]"
                  >
                    <span className="flex items-center gap-2">
                      <span className={`h-2 w-2 rounded-full ${item.swatchClass}`} />
                      <span className="font-mono text-[11px]">{item.label}</span>
                    </span>
                    <input
                      type="checkbox"
                      checked={layersVisible[item.key]}
                      onChange={() => toggleLayerVisibility(item.key)}
                      className="h-3.5 w-3.5 cursor-pointer rounded border-[#334A6E] bg-[#060B13] text-cyan-400 focus:ring-cyan-400"
                    />
                  </label>
                ))}
              </div>
            </div>
          )}

          {/* Live Road Hover Readout Pill */}
          {hoverMeta && (
            <div className="pointer-events-none rounded border border-[#243652] bg-[#070E1B]/92 px-2.5 py-1.5 font-mono text-[10px] text-slate-200 shadow-lg backdrop-blur-md">
              <div className="flex items-center gap-2">
                <span className="font-bold text-cyan-200">{hoverMeta.label}</span>
                <span className="text-slate-400">
                  {hoverMeta.u} ↔ {hoverMeta.v}
                </span>
              </div>
              <div className="mt-0.5 flex items-center gap-2 text-slate-300">
                <span>{hoverMeta.distanceKm.toFixed(2)} km</span>
                <span>·</span>
                <span>{hoverMeta.weightMins} min</span>
                <span>·</span>
                <span className={hoverMeta.blocked ? "text-red-300" : "text-emerald-300"}>
                  {hoverMeta.blocked ? "BLOCKED (click to edit)" : "Click to block"}
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Top-Right HUD: AI-Only Baseline Toggle + Compact Verdict Comparison Card */}
        <div className="absolute right-3.5 top-3.5 z-20 flex w-[310px] max-w-[calc(100%-28px)] flex-col gap-2">
          {/* Baseline Switch Card */}
          <div className="flex items-center justify-between gap-2.5 rounded border border-[#243652] bg-[#070E1B]/92 px-3 py-2 shadow-xl backdrop-blur-md">
            <div className="min-w-0">
              <span
                id="baseline-toggle-label"
                className="block truncate text-xs font-semibold text-slate-100"
              >
                AI-Only Baseline Overlay
              </span>
              <span className="block truncate font-mono text-[10px] text-slate-400">
                {baselineLoading
                  ? "Querying agnes-3.0-flash..."
                  : !hybridRoute
                    ? "Compute hybrid route first"
                    : baselineEnabled
                      ? "Direct LLM path active"
                      : "On-demand safety audit"}
              </span>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={baselineEnabled}
              aria-labelledby="baseline-toggle-label"
              disabled={baselineToggleDisabled}
              onClick={() => onToggleBaseline?.(!baselineEnabled)}
              className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-400 ${
                baselineToggleDisabled
                  ? "cursor-not-allowed border-[#24344E] bg-[#101929] opacity-50"
                  : baselineEnabled
                    ? "cursor-pointer border-yellow-300 bg-yellow-400"
                    : "cursor-pointer border-[#314566] bg-[#131F33] hover:border-yellow-400/60"
              }`}
            >
              <span
                className={`inline-block h-3.5 w-3.5 transform rounded-full transition-transform duration-150 ${
                  baselineEnabled ? "translate-x-4 bg-[#070E1B]" : "translate-x-0.5 bg-white"
                }`}
              />
            </button>
          </div>

          {/* Compact Verdict Comparison Card */}
          {(() => {
            const safetyViolationTags = new Set([
              "CROSSED_BLOCKED_ROAD",
              "HALLUCINATED_EDGE",
              "IGNORED_UNREACHABLE_TARGET",
              "INVALID_ENDPOINTS_OR_EMPTY",
              "BAD_JSON",
            ]);
            const violations = baselineResult?.violations ?? [];
            const hasViolations = violations.length > 0;
            const hasSafetyViolation = violations.some((v) =>
              safetyViolationTags.has(v),
            );
            const isMathMismatch = violations.includes("MATH_ERROR");

            let headerPill: React.ReactNode = (
              <span className="font-mono text-[9px] text-slate-400">STANDBY</span>
            );

            if (baselineEnabled && baselineResult) {
              if (!hasViolations) {
                headerPill = (
                  <span className="inline-flex items-center gap-1 rounded border border-emerald-500/45 bg-emerald-950/60 px-1.5 py-0.5 font-mono text-[9px] font-bold text-emerald-200">
                    <CheckCircle2 className="h-2.5 w-2.5" />
                    <span>VERIFIED</span>
                  </span>
                );
              } else if (hasSafetyViolation) {
                headerPill = (
                  <span className="rounded border border-red-500/55 bg-red-950/75 px-1.5 py-0.5 font-mono text-[9px] font-bold text-red-200">
                    AI FAILED
                  </span>
                );
              } else {
                headerPill = (
                  <span className="rounded border border-amber-500/55 bg-amber-950/70 px-1.5 py-0.5 font-mono text-[9px] font-bold text-amber-200">
                    {violations.length} {violations.length === 1 ? "VIOLATION" : "VIOLATIONS"}
                  </span>
                );
              }
            } else if (hybridRoute) {
              if (hybridRoute.error) {
                headerPill = (
                  <span className="rounded border border-red-500/55 bg-red-950/70 px-1.5 py-0.5 font-mono text-[9px] font-bold text-red-200">
                    NO ROUTE
                  </span>
                );
              } else {
                headerPill = (
                  <span className="inline-flex items-center gap-1 rounded border border-emerald-500/45 bg-emerald-950/60 px-1.5 py-0.5 font-mono text-[9px] font-bold text-emerald-200">
                    <CheckCircle2 className="h-2.5 w-2.5" />
                    <span>HYBRID OPTIMAL</span>
                  </span>
                );
              }
            }

            const aiStatusBadge = baselineResult ? (
              !hasViolations ? (
                <span className="font-mono text-[9px] font-bold text-emerald-300">
                  MATCHED
                </span>
              ) : hasSafetyViolation ? (
                <span className="font-mono text-[9px] font-bold text-red-300">
                  UNSAFE
                </span>
              ) : (
                <span className="font-mono text-[9px] font-bold text-amber-300">
                  {isMathMismatch ? "ETA MISMATCH" : "SUBOPTIMAL"}
                </span>
              )
            ) : null;

            return (
              <div className="rounded border border-[#243652] bg-[#070E1B]/92 p-2.5 shadow-2xl backdrop-blur-md">
                <div className="flex items-center justify-between gap-2 border-b border-[#192840] pb-1.5">
                  <div className="flex items-center gap-1.5">
                    <Activity className="h-3.5 w-3.5 text-cyan-400" />
                    <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-200">
                      Verdict Comparison
                    </span>
                  </div>
                  {headerPill}
                </div>

                {/* Hybrid Row */}
                <div className="mt-2 rounded border border-sky-500/30 bg-[#091426]/90 px-2.5 py-1.5">
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold text-sky-200">
                      <RouteIcon className="h-3 w-3 text-sky-400" />
                      <span>Hybrid ({assetType})</span>
                    </span>
                    <span className="font-mono text-[10px] text-cyan-300 tabular-nums">
                      {hybridRoute ? `${hybridRoute.compute_latency_ms.toFixed(2)} ms` : "—"}
                    </span>
                  </div>

                  {hybridRoute ? (
                    hybridRoute.error ? (
                      <p className="mt-1 font-mono text-[10px] text-red-300">
                        {hybridRoute.error} · {hybridRoute.excluded_edges_count} links excluded
                      </p>
                    ) : (
                      <div className="mt-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] font-bold text-slate-100 tabular-nums">
                          <span>
                            {hybridRoute.total_distance_km !== null
                              ? `${hybridRoute.total_distance_km.toFixed(2)} km`
                              : "—"}
                          </span>
                          <span className="text-slate-500">·</span>
                          <span>
                            {hybridRoute.total_time_mins !== null
                              ? `${hybridRoute.total_time_mins} min`
                              : "—"}
                          </span>
                          <span className="text-slate-500">·</span>
                          <span className="text-[10px] font-normal text-slate-300">
                            {hybridRoute.excluded_edges_count} links excluded
                          </span>
                        </div>
                        {hybridRoute.route_street_names.length > 0 && (
                          <p
                            className="truncate font-mono text-[9px] text-slate-400"
                            title={hybridRoute.route_street_names.join(" → ")}
                          >
                            via {hybridRoute.route_street_names.join(" → ")}
                          </p>
                        )}
                      </div>
                    )
                  ) : (
                    <p className="mt-1 text-[10px] text-slate-400">
                      Approve intel in HITL panel to compute Bengaluru path.
                    </p>
                  )}
                </div>

                {/* AI-Only Baseline Row */}
                {(baselineLoading || baselineResult) && (
                  <div className="mt-1.5 rounded border border-yellow-400/40 bg-[#141106]/92 px-2.5 py-1.5">
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold text-yellow-200">
                        <Cpu className="h-3 w-3 text-yellow-400" />
                        <span>AI-Only (Agnes)</span>
                      </span>
                      {baselineLoading ? (
                        <Loader2 className="h-3 w-3 animate-spin text-yellow-300" />
                      ) : (
                        aiStatusBadge
                      )}
                    </div>

                    {baselineResult && (
                      <div className="mt-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-slate-200 tabular-nums">
                          <span>
                            Claimed:{" "}
                            {baselineResult.ai_claimed_time_mins !== null
                              ? `${baselineResult.ai_claimed_time_mins}m`
                              : "—"}
                          </span>
                          <span className="text-slate-500">·</span>
                          <span className="text-yellow-300">
                            Actual:{" "}
                            {baselineResult.actual_time_mins !== null
                              ? `${baselineResult.actual_time_mins}m`
                              : "Invalid"}
                          </span>
                          <span className="text-slate-500">·</span>
                          <span className="text-slate-400">
                            {baselineResult.ai_latency_ms.toFixed(0)} ms
                          </span>
                        </div>

                        <div className="flex flex-wrap gap-1">
                          {hasViolations ? (
                            violations.map((tag, idx) => {
                              const isSafety = safetyViolationTags.has(tag);
                              return (
                                <span
                                  key={`${tag}-${idx}`}
                                  className={`rounded border px-1.5 py-0.5 font-mono text-[9px] font-semibold ${
                                    isSafety
                                      ? "border-red-500/55 bg-red-950/75 text-red-200"
                                      : "border-amber-500/55 bg-amber-950/70 text-amber-200"
                                  }`}
                                >
                                  {tag}
                                </span>
                              );
                            })
                          ) : (
                            <span className="rounded border border-emerald-500/40 bg-emerald-950/50 px-1.5 py-0.5 font-mono text-[9px] text-emerald-200">
                              0 Violations
                            </span>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })()}
        </div>

        {/* Bottom-Left HUD: Live Cursor Coordinates + Region Pack Status */}
        <div className="pointer-events-none absolute bottom-3.5 left-3.5 z-20 flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-2 rounded border border-[#243652] bg-[#070E1B]/90 px-2.5 py-1 font-mono text-[10px] text-slate-200 shadow-lg backdrop-blur-md tabular-nums">
            <Compass className="h-3 w-3 text-cyan-400" />
            <span>
              LAT {cursorLngLat.lat.toFixed(4)} · LNG {cursorLngLat.lng.toFixed(4)}
            </span>
          </div>

          <div className="inline-flex items-center gap-1.5 rounded border border-[#243652] bg-[#070E1B]/90 px-2.5 py-1 font-mono text-[10px] font-semibold tracking-wider text-cyan-200 shadow-lg backdrop-blur-md">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                basemapMode === "fiord" ? "bg-emerald-400" : "bg-amber-400"
              }`}
            />
            <span>REGION: BENGALURU · GLOBAL PACKS READY</span>
            {basemapMode === "offline" && (
              <span className="ml-1 text-amber-300">(OFFLINE VECTOR)</span>
            )}
          </div>
        </div>

        {/* Graph Loading / Offline Non-Blocking Status Pill */}
        {graphLoading && !graph && (
          <div className="pointer-events-none absolute left-1/2 top-4 z-20 -translate-x-1/2">
            <div className="inline-flex items-center gap-2 rounded border border-[#263856] bg-[#070E1B]/92 px-3 py-1.5 font-mono text-[11px] text-cyan-200 shadow-xl backdrop-blur-md">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-cyan-400" />
              <span>Syncing 28-hub Bengaluru arterial graph...</span>
            </div>
          </div>
        )}

        {!graphLoading && !graph && (
          <div className="pointer-events-none absolute left-1/2 top-4 z-20 -translate-x-1/2">
            <div className="inline-flex items-center gap-2 rounded border border-red-500/50 bg-[#1B090F]/92 px-3 py-1.5 font-mono text-[11px] text-red-200 shadow-xl backdrop-blur-md">
              <ShieldAlert className="h-3.5 w-3.5 text-red-400" />
              <span>Backend offline — start FastAPI on 127.0.0.1:8000 to load Bengaluru corridors</span>
            </div>
          </div>
        )}

        {/* High-Visibility Dead-End Safety Banner */}
        {hybridRoute?.error && (
          <div
            role="alert"
            className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-6"
          >
            <div className="max-w-sm rounded border-2 border-red-500 bg-[#1B070B]/88 px-5 py-4 text-center shadow-2xl backdrop-blur-sm">
              <div className="mx-auto mb-2 flex h-9 w-9 items-center justify-center rounded-full border border-red-400/60 bg-red-900/60">
                <AlertOctagon className="h-5 w-5 text-red-300" />
              </div>
              <p className="font-mono text-sm font-bold tracking-wide text-red-100">
                {hybridRoute.error}
              </p>
              <p className="mt-1 text-xs text-red-200/85">
                All safe Bengaluru corridors into target hub are severed under verified{" "}
                {assetType} physics.
              </p>
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
