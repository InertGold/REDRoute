from __future__ import annotations

import time
from typing import Optional

import networkx as nx

from grid_config import build_canonical_graph, resolve_location_alias
from schemas import HazardInput, RouteResponse, ViolationSegment

NO_ROUTE_ERROR = "NO FEASIBLE ROUTE AVAILABLE."
GROUND_ASSETS = {"ambulance", "truck"}
AIR_ASSETS = {"drone"}


def _resolve_endpoint(raw: str) -> str:
    """Resolve an endpoint alias to its canonical node ID or normalized fallback."""
    ref = resolve_location_alias(raw)
    if ref and ref[0] == "node":
        return str(ref[1])
    if not isinstance(raw, str):
        return ""
    return " ".join(raw.strip().upper().split())


def _is_hazard_blocking(asset_type: str, hazard: HazardInput) -> bool:
    """Apply vehicle-aware physics: air assets check blocks_air; ground checks blocks_ground."""
    asset = asset_type.strip().lower()
    if asset in AIR_ASSETS:
        return bool(hazard.blocks_air)
    if asset in GROUND_ASSETS:
        return bool(hazard.blocks_ground)
    return bool(hazard.blocks_ground)


def compute_hybrid_route(
    start_raw: str,
    target_raw: str,
    asset_type: str,
    hazards: list[HazardInput],
) -> RouteResponse:
    """Filter the canonical graph by asset physics and compute exact Dijkstra shortest path."""
    t0 = time.perf_counter()
    G = build_canonical_graph()

    start_node = _resolve_endpoint(start_raw)
    target_node = _resolve_endpoint(target_raw)

    blocked_edges: list[list[str]] = []
    blocked_nodes: list[str] = []
    unmapped_locations: list[str] = []

    for hazard in hazards:
        if not _is_hazard_blocking(asset_type, hazard):
            continue

        ref = resolve_location_alias(hazard.location)
        if not ref:
            unmapped_locations.append(hazard.location)
            continue

        ref_type, ref_target = ref
        if ref_type == "edge" and isinstance(ref_target, tuple):
            u, v = ref_target
            if G.has_edge(u, v):
                G.remove_edge(u, v)
                blocked_edges.append([u, v])
        elif ref_type == "node" and isinstance(ref_target, str):
            if G.has_node(ref_target):
                G.remove_node(ref_target)
                blocked_nodes.append(ref_target)

    try:
        if not G.has_node(start_node) or not G.has_node(target_node):
            raise nx.NetworkXNoPath()
        path = nx.dijkstra_path(G, start_node, target_node, weight="weight")
        total_time = int(nx.dijkstra_path_length(G, start_node, target_node, weight="weight"))
        error: Optional[str] = None
    except (nx.NetworkXNoPath, nx.NodeNotFound):
        path = None
        total_time = None
        error = NO_ROUTE_ERROR

    return RouteResponse(
        route=path,
        total_time_mins=total_time,
        compute_latency_ms=round((time.perf_counter() - t0) * 1000, 3),
        blocked_edges=blocked_edges,
        blocked_nodes=blocked_nodes,
        unmapped_locations=unmapped_locations,
        error=error,
    )


def validate_baseline_path(
    ai_path: Optional[list[str]],
    ai_claimed_time: Optional[int],
    start_node: str,
    target_node: str,
    blocked_edges: list[list[str]],
    blocked_nodes: list[str],
    true_optimal_time: Optional[int],
) -> dict:
    """Validate an AI-only baseline route against canonical topology, hazards, math, and optimality."""
    base_G = build_canonical_graph()
    resolved_start = _resolve_endpoint(start_node)
    resolved_target = _resolve_endpoint(target_node)

    blocked_edge_set = {tuple(sorted((u, v))) for u, v in blocked_edges}
    blocked_node_set = set(blocked_nodes)

    violations: list[str] = []
    violation_segments: list[ViolationSegment] = []

    if (
        not ai_path
        or len(ai_path) < 2
        or ai_path[0] != resolved_start
        or ai_path[-1] != resolved_target
    ):
        violations.append("INVALID_ENDPOINTS_OR_EMPTY")
        return {
            "actual_time_mins": None,
            "violations": violations,
            "violation_segments": violation_segments,
            "is_optimal": False,
        }

    actual_time = 0
    hallucinated = False
    crossed_blocked = False

    for u, v in zip(ai_path, ai_path[1:]):
        if not base_G.has_edge(u, v):
            hallucinated = True
            violation_segments.append(
                ViolationSegment(u=u, v=v, reason="HALLUCINATED_EDGE")
            )
            continue

        if (
            tuple(sorted((u, v))) in blocked_edge_set
            or u in blocked_node_set
            or v in blocked_node_set
        ):
            crossed_blocked = True
            violation_segments.append(
                ViolationSegment(u=u, v=v, reason="CROSSED_BLOCKED_ROAD")
            )

        actual_time += int(base_G[u][v]["weight"])

    if hallucinated:
        violations.append("HALLUCINATED_EDGE")
    if crossed_blocked:
        violations.append("CROSSED_BLOCKED_ROAD")
    if true_optimal_time is None:
        violations.append("IGNORED_UNREACHABLE_TARGET")
    if not hallucinated and ai_claimed_time is not None and ai_claimed_time != actual_time:
        violations.append("MATH_ERROR")

    is_optimal = (
        not hallucinated
        and not crossed_blocked
        and true_optimal_time is not None
        and actual_time == true_optimal_time
    )
    if (
        not hallucinated
        and not crossed_blocked
        and true_optimal_time is not None
        and actual_time > true_optimal_time
    ):
        violations.append(f"SUBOPTIMAL (+{actual_time - true_optimal_time} mins)")

    return {
        "actual_time_mins": None if hallucinated else actual_time,
        "violations": violations,
        "violation_segments": violation_segments,
        "is_optimal": is_optimal,
    }
