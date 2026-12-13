export type AssetType = "ambulance" | "truck" | "drone";

export type ExtractStatus = "valid_intel" | "invalid_input";

export type SimulateErrorType = "429" | "503" | null;

export type OperatorActionType =
  | "APPROVED"
  | "REVISED_AND_APPROVED"
  | "REJECTED"
  | "INVALID_INPUT"
  | "API_FALLBACK";

export type RoutingModeType = "HYBRID" | "HYBRID_PLUS_BASELINE";

export type KeySourceType = "custom_override" | "env_default" | "none";

export interface GraphNode {
  id: string;
  name: string;
  lat: number;
  lng: number;
  category: string;
  x: number;
  y: number;
  row: number;
  col: number;
  aliases: string[];
}

export interface GraphEdge {
  u: string;
  v: string;
  weight: number;
  distance_km: number;
  label: string;
  aliases: string[];
  coords: number[][];
}

export interface LandmarkAlias {
  type: "edge" | "node";
  ref: string[] | string[][] | string;
}

export interface GraphDefinitionResponse {
  region_id: string;
  region_name: string;
  center: number[];
  nodes: GraphNode[];
  edges: GraphEdge[];
  landmark_aliases: Record<string, LandmarkAlias>;
}

export interface Telemetry {
  extraction_latency_s: number;
  prompt_tokens: number;
  completion_tokens: number;
  token_source: "api_usage" | "local_estimate";
  actual_cost_usd: number;
  estimated_commercial_cost_usd: number;
  retries_attempted: number;
}

export interface HazardInput {
  location: string;
  hazard: string;
  blocks_ground: boolean;
  blocks_air: boolean;
  evidence_quote?: string | null;
}

export interface ResolvedHazard extends HazardInput {
  graph_ref_type: "edge" | "node" | "unmapped" | null;
  graph_ref: string[] | string[][] | string | null;
}

export interface RumorOrRetraction {
  location: string | null;
  summary: string;
  evidence_quote: string;
}

export interface IntelReportRequest {
  transcript: string;
  simulate_error?: SimulateErrorType;
}

export interface ExtractedIntelResponse {
  incident_id: string;
  status: ExtractStatus;
  missing_requirements: string[];
  asset_requested: AssetType | null;
  start_node: string;
  target: string | null;
  target_evidence_quote: string | null;
  confirmed_hazards: ResolvedHazard[];
  unconfirmed_rumors: RumorOrRetraction[];
  retracted_false_alarms: RumorOrRetraction[];
  confidence_score: number;
  telemetry: Telemetry;
}

export interface RouteRequest {
  start_node: string;
  target_node: string;
  asset_type: AssetType;
  hazards: HazardInput[];
}

export interface BaselineRouteRequest extends RouteRequest {
  simulate_error?: SimulateErrorType;
}

export interface RouteResponse {
  route: string[] | null;
  total_time_mins: number | null;
  total_distance_km: number | null;
  compute_latency_ms: number;
  route_geometry: number[][];
  blocked_edges: string[][];
  blocked_nodes: string[];
  excluded_edges_count: number;
  unmapped_locations: string[];
  route_street_names: string[];
  error: string | null;
}

export type ViolationReason = "HALLUCINATED_EDGE" | "CROSSED_BLOCKED_ROAD";

export interface ViolationSegment {
  u: string;
  v: string;
  reason: ViolationReason;
  midpoint_lng: number | null;
  midpoint_lat: number | null;
}

export interface BaselineRouteResponse {
  ai_route: string[] | null;
  ai_route_geometry: number[][];
  ai_claimed_time_mins: number | null;
  actual_time_mins: number | null;
  true_optimal_route: string[] | null;
  true_optimal_time_mins: number | null;
  violations: string[];
  violation_segments: ViolationSegment[];
  is_optimal: boolean;
  ai_latency_ms: number;
  py_latency_ms: number;
  telemetry: Telemetry;
  error: string | null;
}

export interface KeyStatusResponse {
  has_key: boolean;
  source: KeySourceType;
  masked_hint: string | null;
}

export interface SaveKeyRequest {
  api_key: string;
}

export interface AuditLogCreate {
  incident_id: string;
  raw_transcript: string;
  ai_extracted_json: string;
  operator_action: OperatorActionType;
  routing_mode: RoutingModeType;
  asset_type: string | null;
  start_node: string | null;
  target_node: string | null;
  final_route_json: string;
  total_time_mins: number | null;
  baseline_violations_json: string;
  extraction_latency_s: number;
  compute_latency_ms: number;
  actual_cost_usd: number;
  estimated_commercial_cost_usd: number;
  retries_attempted: number;
}

export interface AuditLogRecord extends AuditLogCreate {
  id: number;
  timestamp: string;
}

export interface HealthResponse {
  status: string;
  model: string;
  key_configured: boolean;
}

export interface ApiErrorEnvelope {
  error_code: string;
  message: string;
  retries_attempted: number;
  manual_fallback_available: boolean;
}

export type ToastTone = "error" | "warning" | "info" | "success";

export interface ToastMessage {
  id: string;
  tone: ToastTone;
  title: string;
  detail: string;
  retriesAttempted?: number;
}

export type WorkflowStage =
  | "IDLE"
  | "EXTRACTING"
  | "INVALID_INPUT"
  | "AWAITING_HITL"
  | "MANUAL_FALLBACK"
  | "ROUTED";

export interface EditableRouteDraft {
  start_node: string;
  target_node: string;
  asset_type: AssetType;
  hazards: HazardInput[];
}
