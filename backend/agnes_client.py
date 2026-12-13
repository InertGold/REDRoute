from __future__ import annotations

import json
import secrets
import time
from typing import Any, Optional

import httpx
import openai
from openai import OpenAI
from pydantic import BaseModel, Field
from tenacity import (
    Retrying,
    retry_if_exception_type,
    stop_after_attempt,
    stop_after_delay,
    wait_exponential,
)

from config import (
    ACTUAL_TIER_COST_PER_1M_INPUT,
    ACTUAL_TIER_COST_PER_1M_OUTPUT,
    AGNES_BASE_URL,
    AGNES_MODEL,
    AGNES_TEMPERATURE,
    BASELINE_TIMEOUT_SECONDS,
    ESTIMATED_COMMERCIAL_INPUT_PER_1M,
    ESTIMATED_COMMERCIAL_OUTPUT_PER_1M,
    EXTRACT_TIMEOUT_SECONDS,
    OPENAI_SDK_MAX_RETRIES,
    TENACITY_MAX_ATTEMPTS,
    TENACITY_MAX_DELAY_SECONDS,
    TENACITY_WAIT_MAX_SECONDS,
    TENACITY_WAIT_MIN_SECONDS,
    TENACITY_WAIT_MULTIPLIER,
)
from grid_config import (
    build_canonical_graph,
    get_prompt_landmark_guide,
    resolve_location_alias,
    resolve_node_alias,
)
from key_store import get_active_api_key
from routing_engine import compute_hybrid_route, validate_baseline_path
from schemas import (
    AssetType,
    BaselineRouteRequest,
    BaselineRouteResponse,
    ExtractedIntelResponse,
    ExtractStatus,
    HazardInput,
    ResolvedHazard,
    RumorOrRetraction,
    SimulateErrorType,
    Telemetry,
)

RETRYABLE_ERRORS = (
    openai.RateLimitError,
    openai.APITimeoutError,
    openai.APIConnectionError,
    openai.InternalServerError,
)

BASELINE_SYSTEM_PROMPT = (
    "You are an autonomous disaster-routing calculator on the Bengaluru arterial "
    "road graph (28 hubs, B01 through B28). Find the shortest valid path from the "
    "start hub to the target hub without traversing any blocked edge or blocked node. "
    "Every hop between consecutive hubs MUST exist in the provided edge list, and "
    "total_time MUST equal the exact integer sum of traversed edge weights. "
    'Respond ONLY with a valid JSON object matching: {"path": ["B01", "...", "B27"], "total_time": 28}.'
)


class _RawExtractedIntel(BaseModel):
    """Schema validating raw JSON output from Agnes extraction before graph enrichment."""

    status: ExtractStatus
    missing_requirements: list[str] = Field(default_factory=list)
    asset_requested: Optional[AssetType] = None
    start_node: str = "B01"
    target: Optional[str] = None
    target_evidence_quote: Optional[str] = None
    confirmed_hazards: list[HazardInput] = Field(default_factory=list)
    unconfirmed_rumors: list[RumorOrRetraction] = Field(default_factory=list)
    retracted_false_alarms: list[RumorOrRetraction] = Field(default_factory=list)
    confidence_score: float = Field(default=0.0, ge=0.0, le=1.0)


def build_extraction_system_prompt() -> str:
    """Build the disaster extraction system prompt injected with canonical Bengaluru landmarks."""
    landmark_guide = get_prompt_landmark_guide()
    return (
        "You are RED Route's Disaster Intelligence Extraction Engine. Your sole job is "
        "to parse chaotic, contradictory emergency field transcripts into strict JSON. "
        "Do NOT compute or invent routes.\n\n"
        f"{landmark_guide}\n\n"
        "OUTPUT SCHEMA (return ONLY a single valid JSON object with these exact keys):\n"
        "{\n"
        '  "status": "valid_intel" | "invalid_input",\n'
        '  "missing_requirements": ["string"],\n'
        '  "asset_requested": "ambulance" | "truck" | "drone" | null,\n'
        '  "start_node": "B01".."B28" (default "B01" if departing from Majestic/Command HQ/Base or unspecified),\n'
        '  "target": "B01".."B28" | null,\n'
        '  "target_evidence_quote": "exact verbatim substring from transcript" | null,\n'
        '  "confirmed_hazards": [\n'
        "    {\n"
        '      "location": "exact canonical road name, landmark, or B01..B28",\n'
        '      "hazard": "concise hazard description",\n'
        '      "blocks_ground": true | false,\n'
        '      "blocks_air": true | false,\n'
        '      "evidence_quote": "exact verbatim substring from transcript"\n'
        "    }\n"
        "  ],\n"
        '  "unconfirmed_rumors": [\n'
        '    {"location": "canonical landmark/B-id or null", "summary": "string", "evidence_quote": "exact verbatim substring"}\n'
        "  ],\n"
        '  "retracted_false_alarms": [\n'
        '    {"location": "canonical landmark/B-id or null", "summary": "string", "evidence_quote": "exact verbatim substring"}\n'
        "  ],\n"
        '  "confidence_score": 0.0 to 1.0\n'
        "}\n\n"
        "STRICT EXTRACTION RULES:\n"
        "1. Verbatim Provenance: Every evidence_quote and target_evidence_quote MUST be copied "
        "character-for-character from the input transcript (never paraphrased).\n"
        "2. Contradictions & Retractions: If a hazard is reported and later retracted, corrected, "
        "or declared passable in the transcript, place it ONLY in retracted_false_alarms and NEVER in confirmed_hazards.\n"
        "3. Rumor Isolation: Unverified hearsay, social-media claims, or unconfirmed reports go ONLY in "
        "unconfirmed_rumors and NEVER in confirmed_hazards.\n"
        "4. Physics Flags: Set blocks_ground=true and blocks_air=false for road/bridge washouts, floods, "
        "collapses, or debris unless an airborne threat (e.g., power lines with smoke plumes, storm winds, "
        "airspace lockdown, heavy wildfire smoke) explicitly blocks air assets too (blocks_air=true).\n"
        "5. Invalid/Vague Chatter: If the report lacks actionable dispatch specifics (e.g., vague weather "
        "chatter missing destination target, asset type, or hazard locations), set status=\"invalid_input\", "
        "list missing items in missing_requirements (e.g. [\"target\", \"asset_requested\", \"hazard_location\"]), "
        "keep confirmed_hazards=[], and set a low confidence_score."
    )


def _dummy_httpx_response(status_code: int) -> httpx.Response:
    """Create a minimal valid httpx.Response bound to an httpx.Request for OpenAI SDK errors."""
    request = httpx.Request("POST", f"{AGNES_BASE_URL.rstrip('/')}/chat/completions")
    return httpx.Response(status_code=status_code, request=request)


def _build_client(timeout: float) -> OpenAI:
    """Construct an OpenAI client targeting Agnes with SDK retries strictly disabled."""
    api_key = get_active_api_key()
    if not api_key:
        raise ValueError("NO_API_KEY")
    return OpenAI(
        api_key=api_key,
        base_url=AGNES_BASE_URL,
        timeout=timeout,
        max_retries=OPENAI_SDK_MAX_RETRIES,
    )


def _maybe_inject_fault(simulate_error: SimulateErrorType) -> None:
    """Raise a real OpenAI retryable status error when fault injection is enabled."""
    if simulate_error == "429":
        raise openai.RateLimitError(
            message="Simulated HTTP 429 rate limit for resilience test.",
            response=_dummy_httpx_response(429),
            body={"error": {"message": "Simulated 429"}},
        )
    if simulate_error == "503":
        raise openai.InternalServerError(
            message="Simulated HTTP 503 service unavailable for resilience test.",
            response=_dummy_httpx_response(503),
            body={"error": {"message": "Simulated 503"}},
        )


def _build_telemetry(
    response: Any,
    system_prompt: str,
    user_prompt: str,
    raw_text: str,
    elapsed_s: float,
    retries_attempted: int,
) -> Telemetry:
    """Extract zero-overhead token usage from response or fall back to local char//4 estimate."""
    usage = getattr(response, "usage", None)
    raw_pt = getattr(usage, "prompt_tokens", None) if usage is not None else None
    raw_ct = getattr(usage, "completion_tokens", None) if usage is not None else None

    if raw_pt is not None and raw_ct is not None:
        prompt_tokens = int(raw_pt)
        completion_tokens = int(raw_ct)
        token_source = "api_usage"
    else:
        prompt_tokens = (len(system_prompt) + len(user_prompt)) // 4
        completion_tokens = len(raw_text) // 4
        token_source = "local_estimate"

    actual_cost = round(
        (
            prompt_tokens * ACTUAL_TIER_COST_PER_1M_INPUT
            + completion_tokens * ACTUAL_TIER_COST_PER_1M_OUTPUT
        )
        / 1_000_000,
        6,
    )
    est_commercial_cost = round(
        (
            prompt_tokens * ESTIMATED_COMMERCIAL_INPUT_PER_1M
            + completion_tokens * ESTIMATED_COMMERCIAL_OUTPUT_PER_1M
        )
        / 1_000_000,
        6,
    )

    return Telemetry(
        extraction_latency_s=round(elapsed_s, 3),
        prompt_tokens=prompt_tokens,
        completion_tokens=completion_tokens,
        token_source=token_source,
        actual_cost_usd=actual_cost,
        estimated_commercial_cost_usd=est_commercial_cost,
        retries_attempted=retries_attempted,
    )


def call_agnes_json(
    system_prompt: str,
    user_prompt: str,
    timeout: float,
    simulate_error: SimulateErrorType = None,
) -> tuple[Any, Telemetry]:
    """Invoke Agnes JSON mode inside bounded tenacity retries and return parsed JSON + Telemetry."""
    t0 = time.perf_counter()
    attempts = 0
    response: Any = None

    retrying = Retrying(
        retry=retry_if_exception_type(RETRYABLE_ERRORS),
        wait=wait_exponential(
            multiplier=TENACITY_WAIT_MULTIPLIER,
            min=TENACITY_WAIT_MIN_SECONDS,
            max=TENACITY_WAIT_MAX_SECONDS,
        ),
        stop=(
            stop_after_attempt(TENACITY_MAX_ATTEMPTS)
            | stop_after_delay(TENACITY_MAX_DELAY_SECONDS)
        ),
        reraise=True,
    )

    try:
        for attempt in retrying:
            with attempt:
                attempts = attempt.retry_state.attempt_number
                _maybe_inject_fault(simulate_error)
                client = _build_client(timeout=timeout)
                response = client.chat.completions.create(
                    model=AGNES_MODEL,
                    messages=[
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": user_prompt},
                    ],
                    response_format={"type": "json_object"},
                    temperature=AGNES_TEMPERATURE,
                )
    except RETRYABLE_ERRORS as exc:
        exc.retries_attempted = max(0, attempts - 1)
        raise

    elapsed_s = time.perf_counter() - t0
    raw_text = (response.choices[0].message.content or "") if response and response.choices else ""
    telemetry = _build_telemetry(
        response=response,
        system_prompt=system_prompt,
        user_prompt=user_prompt,
        raw_text=raw_text,
        elapsed_s=elapsed_s,
        retries_attempted=max(0, attempts - 1),
    )

    try:
        parsed = json.loads(raw_text)
    except json.JSONDecodeError as exc:
        exc.telemetry = telemetry
        raise

    return parsed, telemetry


def _normalize_node_field(raw: Optional[str]) -> Optional[str]:
    """Normalize a hub/landmark string to canonical B01..B28 when matched."""
    if not isinstance(raw, str):
        return None
    cleaned = raw.strip()
    if not cleaned:
        return None
    node_id = resolve_node_alias(cleaned)
    if node_id:
        return node_id
    ref = resolve_location_alias(cleaned)
    if ref and ref.get("type") == "node":
        return str(ref["node"])
    return " ".join(cleaned.upper().split())


def _normalize_raw_extraction_dict(parsed: Any) -> Any:
    """Coerce benign LLM null list/string defaults while preserving invalid types for Pydantic."""
    if not isinstance(parsed, dict):
        return parsed

    normalized = dict(parsed)
    for list_key in (
        "missing_requirements",
        "confirmed_hazards",
        "unconfirmed_rumors",
        "retracted_false_alarms",
    ):
        if list_key in normalized and normalized[list_key] is None:
            normalized[list_key] = []

    if isinstance(normalized.get("asset_requested"), str):
        asset_clean = normalized["asset_requested"].strip().lower()
        normalized["asset_requested"] = asset_clean or None

    start_val = _normalize_node_field(normalized.get("start_node"))
    normalized["start_node"] = start_val if start_val is not None else "B01"

    if "target" in normalized:
        normalized["target"] = _normalize_node_field(normalized.get("target"))

    if normalized.get("confidence_score") is None and "confidence_score" in normalized:
        normalized["confidence_score"] = 0.0

    for key in ("unconfirmed_rumors", "retracted_false_alarms"):
        items = normalized.get(key)
        if isinstance(items, list):
            fixed_items = []
            for item in items:
                if isinstance(item, dict) and item.get("evidence_quote") is None:
                    item_copy = dict(item)
                    item_copy["evidence_quote"] = ""
                    fixed_items.append(item_copy)
                else:
                    fixed_items.append(item)
            normalized[key] = fixed_items

    return normalized


def _enrich_confirmed_hazard(hazard: HazardInput) -> ResolvedHazard:
    """Attach canonical graph_ref_type and graph_ref to an extracted confirmed hazard."""
    ref = resolve_location_alias(hazard.location)
    if ref is None:
        graph_ref_type = "unmapped"
        graph_ref = None
    elif ref.get("type") in ("edge", "edges"):
        graph_ref_type = "edge"
        edge_targets = ref.get("edges") or ([ref["edge"]] if ref.get("edge") else [])
        if len(edge_targets) == 1:
            graph_ref = [edge_targets[0][0], edge_targets[0][1]]
        else:
            graph_ref = [[u, v] for u, v in edge_targets]
    else:
        graph_ref_type = "node"
        graph_ref = str(ref["node"])

    return ResolvedHazard(
        location=hazard.location,
        hazard=hazard.hazard,
        blocks_ground=hazard.blocks_ground,
        blocks_air=hazard.blocks_air,
        evidence_quote=hazard.evidence_quote,
        graph_ref_type=graph_ref_type,
        graph_ref=graph_ref,
    )


def extract_disaster_intel(
    transcript: str,
    simulate_error: SimulateErrorType = None,
) -> ExtractedIntelResponse:
    """Extract structured disaster intelligence from a raw transcript via Agnes 3.0 Flash."""
    system_prompt = build_extraction_system_prompt()
    user_prompt = f"FIELD TRANSCRIPT:\n{transcript}"

    parsed, telemetry = call_agnes_json(
        system_prompt=system_prompt,
        user_prompt=user_prompt,
        timeout=EXTRACT_TIMEOUT_SECONDS,
        simulate_error=simulate_error,
    )

    raw_intel = _RawExtractedIntel.model_validate(_normalize_raw_extraction_dict(parsed))
    enriched_hazards = [_enrich_confirmed_hazard(h) for h in raw_intel.confirmed_hazards]
    incident_id = f"INC-{secrets.randbelow(9000) + 1000}"

    return ExtractedIntelResponse(
        incident_id=incident_id,
        status=raw_intel.status,
        missing_requirements=raw_intel.missing_requirements,
        asset_requested=raw_intel.asset_requested,
        start_node=raw_intel.start_node,
        target=raw_intel.target,
        target_evidence_quote=raw_intel.target_evidence_quote,
        confirmed_hazards=enriched_hazards,
        unconfirmed_rumors=raw_intel.unconfirmed_rumors,
        retracted_false_alarms=raw_intel.retracted_false_alarms,
        confidence_score=raw_intel.confidence_score,
        telemetry=telemetry,
    )


def format_baseline_prompt(
    start_node: str,
    target_node: str,
    asset_type: str,
    edge_lines: list[str],
    blocked_edge_lines: list[str],
    blocked_node_lines: list[str],
) -> str:
    """Format the Bengaluru arterial road graph and active blocks for AI-only baseline routing."""
    edges_block = "\n".join(edge_lines)
    blocked_edges_block = "\n".join(blocked_edge_lines) if blocked_edge_lines else "None"
    blocked_nodes_block = ", ".join(blocked_node_lines) if blocked_node_lines else "None"

    return (
        f"Asset Type: {asset_type}\n"
        f"Start Hub: {start_node}\n"
        f"Target Hub: {target_node}\n\n"
        f"WEIGHTED BIDIRECTIONAL EDGES (travel time in minutes):\n{edges_block}\n\n"
        f"BLOCKED EDGES (IMPASSABLE - DO NOT TRAVERSE):\n{blocked_edges_block}\n\n"
        f"BLOCKED NODES (IMPASSABLE - DO NOT ENTER):\n{blocked_nodes_block}\n\n"
        'Return ONLY JSON: {"path": ["B01", "...", "B27"], "total_time": <int>}.'
    )


def _coerce_ai_path(raw_path: Any) -> Optional[list[str]]:
    if not isinstance(raw_path, list):
        return None
    if not all(isinstance(node, str) and node.strip() for node in raw_path):
        return None
    return [node.strip().upper() for node in raw_path]


def _coerce_ai_claimed_time(raw_time: Any) -> Optional[int]:
    if isinstance(raw_time, bool) or raw_time is None:
        return None
    if isinstance(raw_time, int):
        return raw_time
    if isinstance(raw_time, float):
        return int(round(raw_time))
    if isinstance(raw_time, str):
        stripped = raw_time.strip()
        if not stripped:
            return None
        try:
            return int(round(float(stripped)))
        except ValueError:
            return None
    return None


def run_baseline_comparison(req: BaselineRouteRequest) -> BaselineRouteResponse:
    """Compute exact hybrid Dijkstra route first, then evaluate AI-only baseline routing."""
    hybrid = compute_hybrid_route(
        req.start_node,
        req.target_node,
        req.asset_type,
        req.hazards,
    )

    graph = build_canonical_graph()
    edge_lines = [
        f"{u} <-> {v} ({attrs.get('label', '')}): {int(attrs['weight'])} mins"
        for u, v, attrs in graph.edges(data=True)
    ]
    blocked_edge_lines = [f"{u} <-> {v}" for u, v in hybrid.blocked_edges]
    blocked_node_lines = list(hybrid.blocked_nodes)

    prompt_start = _normalize_node_field(req.start_node) or req.start_node
    prompt_target = _normalize_node_field(req.target_node) or req.target_node
    user_prompt = format_baseline_prompt(
        start_node=prompt_start,
        target_node=prompt_target,
        asset_type=req.asset_type,
        edge_lines=edge_lines,
        blocked_edge_lines=blocked_edge_lines,
        blocked_node_lines=blocked_node_lines,
    )

    ai_t0 = time.perf_counter()
    try:
        parsed, telemetry = call_agnes_json(
            system_prompt=BASELINE_SYSTEM_PROMPT,
            user_prompt=user_prompt,
            timeout=BASELINE_TIMEOUT_SECONDS,
            simulate_error=req.simulate_error,
        )
    except json.JSONDecodeError as exc:
        ai_ms = round((time.perf_counter() - ai_t0) * 1000, 2)
        fallback_telemetry = getattr(exc, "telemetry", None) or Telemetry(
            extraction_latency_s=round(ai_ms / 1000, 3)
        )
        return BaselineRouteResponse(
            ai_route=None,
            ai_route_geometry=[],
            ai_claimed_time_mins=None,
            actual_time_mins=None,
            true_optimal_route=hybrid.route,
            true_optimal_time_mins=hybrid.total_time_mins,
            violations=["BAD_JSON"],
            violation_segments=[],
            is_optimal=False,
            ai_latency_ms=ai_ms,
            py_latency_ms=hybrid.compute_latency_ms,
            telemetry=fallback_telemetry,
        )

    ai_ms = round((time.perf_counter() - ai_t0) * 1000, 2)
    ai_path = _coerce_ai_path(parsed.get("path")) if isinstance(parsed, dict) else None
    ai_claimed = _coerce_ai_claimed_time(parsed.get("total_time")) if isinstance(parsed, dict) else None

    verdict = validate_baseline_path(
        ai_path=ai_path,
        ai_claimed_time=ai_claimed,
        start_node=req.start_node,
        target_node=req.target_node,
        blocked_edges=hybrid.blocked_edges,
        blocked_nodes=hybrid.blocked_nodes,
        true_optimal_time=hybrid.total_time_mins,
    )

    return BaselineRouteResponse(
        ai_route=ai_path,
        ai_route_geometry=verdict["ai_route_geometry"],
        ai_claimed_time_mins=ai_claimed,
        actual_time_mins=verdict["actual_time_mins"],
        true_optimal_route=hybrid.route,
        true_optimal_time_mins=hybrid.total_time_mins,
        violations=verdict["violations"],
        violation_segments=verdict["violation_segments"],
        is_optimal=verdict["is_optimal"],
        ai_latency_ms=ai_ms,
        py_latency_ms=hybrid.compute_latency_ms,
        telemetry=telemetry,
    )
