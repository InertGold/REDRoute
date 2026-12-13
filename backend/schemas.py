from typing import Literal, Optional, Union
from pydantic import BaseModel, Field

AssetType = Literal["ambulance", "truck", "drone"]
ExtractStatus = Literal["valid_intel", "invalid_input"]
SimulateErrorType = Optional[Literal["429", "503"]]
OperatorActionType = Literal[
    "APPROVED", "REVISED_AND_APPROVED", "REJECTED", "INVALID_INPUT", "API_FALLBACK"
]
RoutingModeType = Literal["HYBRID", "HYBRID_PLUS_BASELINE"]
KeySourceType = Literal["custom_override", "env_default", "none"]


class GraphNode(BaseModel):
    id: str
    row: int
    col: int
    x: int
    y: int
    aliases: list[str] = Field(default_factory=list)


class GraphEdge(BaseModel):
    u: str
    v: str
    weight: int
    label: Optional[str] = None


class LandmarkAlias(BaseModel):
    type: Literal["edge", "node"]
    ref: Union[list[str], str]


class GraphDefinitionResponse(BaseModel):
    nodes: list[GraphNode]
    edges: list[GraphEdge]
    landmark_aliases: dict[str, LandmarkAlias]


class Telemetry(BaseModel):
    extraction_latency_s: float = 0.0
    prompt_tokens: int = 0
    completion_tokens: int = 0
    token_source: Literal["api_usage", "local_estimate"] = "api_usage"
    actual_cost_usd: float = 0.0
    estimated_commercial_cost_usd: float = 0.0
    retries_attempted: int = 0


class HazardInput(BaseModel):
    location: str = Field(..., min_length=1)
    hazard: str = Field(..., min_length=1)
    blocks_ground: bool = True
    blocks_air: bool = False
    evidence_quote: Optional[str] = None


class ResolvedHazard(HazardInput):
    graph_ref_type: Optional[Literal["edge", "node", "unmapped"]] = None
    graph_ref: Optional[Union[list[str], str]] = None


class RumorOrRetraction(BaseModel):
    location: Optional[str] = None
    summary: str
    evidence_quote: str = ""


class IntelReportRequest(BaseModel):
    transcript: str = Field(..., min_length=1)
    simulate_error: SimulateErrorType = None


class ExtractedIntelResponse(BaseModel):
    incident_id: str
    status: ExtractStatus
    missing_requirements: list[str] = Field(default_factory=list)
    asset_requested: Optional[AssetType] = None
    start_node: str = "S1"
    target: Optional[str] = None
    target_evidence_quote: Optional[str] = None
    confirmed_hazards: list[ResolvedHazard] = Field(default_factory=list)
    unconfirmed_rumors: list[RumorOrRetraction] = Field(default_factory=list)
    retracted_false_alarms: list[RumorOrRetraction] = Field(default_factory=list)
    confidence_score: float = Field(default=0.0, ge=0.0, le=1.0)
    telemetry: Telemetry


class RouteRequest(BaseModel):
    start_node: str = "S1"
    target_node: str
    asset_type: AssetType
    hazards: list[HazardInput] = Field(default_factory=list)


class BaselineRouteRequest(RouteRequest):
    simulate_error: SimulateErrorType = None


class RouteResponse(BaseModel):
    route: Optional[list[str]] = None
    total_time_mins: Optional[int] = None
    compute_latency_ms: float
    blocked_edges: list[list[str]] = Field(default_factory=list)
    blocked_nodes: list[str] = Field(default_factory=list)
    unmapped_locations: list[str] = Field(default_factory=list)
    error: Optional[str] = None


class ViolationSegment(BaseModel):
    u: str
    v: str
    reason: Literal["HALLUCINATED_EDGE", "CROSSED_BLOCKED_ROAD"]


class BaselineRouteResponse(BaseModel):
    ai_route: Optional[list[str]] = None
    ai_claimed_time_mins: Optional[int] = None
    actual_time_mins: Optional[int] = None
    true_optimal_route: Optional[list[str]] = None
    true_optimal_time_mins: Optional[int] = None
    violations: list[str] = Field(default_factory=list)
    violation_segments: list[ViolationSegment] = Field(default_factory=list)
    is_optimal: bool = False
    ai_latency_ms: float
    py_latency_ms: float
    telemetry: Telemetry
    error: Optional[str] = None


class KeyStatusResponse(BaseModel):
    has_key: bool
    source: KeySourceType
    masked_hint: Optional[str] = None


class SaveKeyRequest(BaseModel):
    api_key: str = Field(..., min_length=1)


class AuditLogCreate(BaseModel):
    incident_id: str
    raw_transcript: str
    ai_extracted_json: str
    operator_action: OperatorActionType
    routing_mode: RoutingModeType
    asset_type: Optional[str] = None
    start_node: Optional[str] = None
    target_node: Optional[str] = None
    final_route_json: str
    total_time_mins: Optional[int] = None
    baseline_violations_json: str = "[]"
    extraction_latency_s: float = 0.0
    compute_latency_ms: float = 0.0
    actual_cost_usd: float = 0.0
    estimated_commercial_cost_usd: float = 0.0
    retries_attempted: int = 0


class AuditLogRecord(AuditLogCreate):
    id: int
    timestamp: str
