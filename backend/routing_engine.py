from __future__ import annotations

import math
import time
from typing import Any, Optional

import networkx as nx

from config import DRONE_SPEED_KMH
from grid_config import build_canonical_graph, resolve_location_alias, resolve_node_alias
from schemas import HazardInput, RouteResponse, ViolationSegment

NO_ROUTE_ERROR = "NO FEASIBLE ROUTE AVAILABLE."
GROUND_ASSETS = {"ambulance", "truck"}
AIR_ASSETS = {"drone"}
EARTH_RADIUS_KM = 6371.0088


def _haversine_km(lng1: float, lat1: float, lng2: float, lat2: float) -> float:
    """Compute great-circle distance in kilometers between two WGS-84 coordinates."""
    lon1, lat1_r, lon2, lat2_r = map(math.radians, [lng1, lat1, lng2, lat2])
    dlon = lon2 - lon1
    dlat = lat2_r - lat1_r
    a = (
        math.sin(dlat / 2) ** 2
        + math.cos(lat1_r) * math.cos(lat2_r) * math.sin(dlon / 2) ** 2
    )
    return 2 * EARTH_RADIUS_KM * math.asin(min(1.0, math.sqrt(a)))


def _resolve_endpoint(raw: str) -> str:
    """Resolve an endpoint hub alias to its canonical hub ID or normalized fallback."""
    node_id = resolve_node_alias(raw)
    if node_id:
        return node_id
    ref = resolve_location_alias(raw)
    if ref and ref.get("type") == "node":
        return str(ref["node"])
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


def _oriented_edge_coords(G: nx.Graph, u: str, v: str) -> list[list[float]]:
    """Return edge polyline coordinates oriented strictly from hub u to hub v."""
    u_pt = [round(float(G.nodes[u]["lng"]), 6), round(float(G.nodes[u]["lat"]), 6)]
    v_pt = [round(float(G.nodes[v]["lng"]), 6), round(float(G.nodes[v]["lat"]), 6)]
    raw_coords = G[u][v].get("coords") or []
    if len(raw_coords) < 2:
        return [u_pt, v_pt]

    coords = [[float(pt[0]), float(pt[1])] for pt in raw_coords]
    dist_start_u = (coords[0][0] - u_pt[0]) ** 2 + (coords[0][1] - u_pt[1]) ** 2
    dist_start_v = (coords[0][0] - v_pt[0]) ** 2 + (coords[0][1] - v_pt[1]) ** 2
    if dist_start_v < dist_start_u:
        coords.reverse()
    return coords


def _point_to_segment_km(pt: list[float], a: list[float], b: list[float]) -> float:
    """Compute shortest distance in kilometers from pt to line segment [a, b]."""
    cos_lat = math.cos(math.radians(pt[1]))
    km_per_deg_lat = 111.132
    km_per_deg_lng = 111.320 * cos_lat

    ax, ay = (a[0] - pt[0]) * km_per_deg_lng, (a[1] - pt[1]) * km_per_deg_lat
    bx, by = (b[0] - pt[0]) * km_per_deg_lng, (b[1] - pt[1]) * km_per_deg_lat

    dx, dy = bx - ax, by - ay
    seg_len_sq = dx * dx + dy * dy
    if seg_len_sq <= 1e-12:
        return math.hypot(ax, ay)
    t = max(0.0, min(1.0, -(ax * dx + ay * dy) / seg_len_sq))
    return math.hypot(ax + t * dx, ay + t * dy)


def _is_backtracking_pair(
    t_prev: list[float],
    t_end: list[float],
    s_start: list[float],
    s_next: list[float],
) -> bool:
    """Return True if outgoing vectors (t_end -> t_prev) and (s_start -> s_next) point in the same direction."""
    v1x, v1y = t_prev[0] - t_end[0], t_prev[1] - t_end[1]
    v2x, v2y = s_next[0] - s_start[0], s_next[1] - s_start[1]
    return (v1x * v2x + v1y * v2y) > 0.0


def _trim_uturn_spurs(
    target_coords: list[list[float]],
    seg_coords: list[list[float]],
    tol_km: float = 0.035,
) -> list[list[float]]:
    """Trim back-tracking U-turn lollipop spikes where consecutive edges retrace the same stub."""
    if len(target_coords) < 2 or len(seg_coords) < 2:
        return seg_coords

    working_seg = [list(pt) for pt in seg_coords]
    head_idx = 0

    while len(target_coords) >= 2 and len(working_seg) - head_idx >= 2:
        t_end = target_coords[-1]
        s_start = working_seg[head_idx]
        if _haversine_km(t_end[0], t_end[1], s_start[0], s_start[1]) > tol_km:
            break

        t_prev = target_coords[-2]
        s_next = working_seg[head_idx + 1]
        if not _is_backtracking_pair(t_prev, t_end, s_start, s_next):
            break

        if _haversine_km(t_prev[0], t_prev[1], s_next[0], s_next[1]) <= tol_km:
            target_coords.pop()
            head_idx += 1
            continue

        if _point_to_segment_km(t_prev, s_start, s_next) <= tol_km:
            target_coords.pop()
            working_seg[head_idx] = list(t_prev)
            continue

        if _point_to_segment_km(s_next, t_prev, t_end) <= tol_km:
            head_idx += 1
            target_coords[-1] = list(s_next)
            continue

        break

    return working_seg[head_idx:]


def _append_segment_coords(
    target_coords: list[list[float]],
    seg_coords: list[list[float]],
) -> None:
    """Append a directed polyline segment while pruning U-turn spurs and duplicate joints."""
    if not seg_coords:
        return
    trimmed = _trim_uturn_spurs(target_coords, seg_coords)
    if not trimmed:
        return
    if target_coords and _haversine_km(
        target_coords[-1][0], target_coords[-1][1], trimmed[0][0], trimmed[0][1]
    ) <= 0.005:
        target_coords.extend(trimmed[1:])
    else:
        target_coords.extend(trimmed)


def _polyline_midpoint(coords: list[list[float]]) -> tuple[Optional[float], Optional[float]]:
    """Compute exact geographic arc-length midpoint along a polyline."""
    if not coords:
        return None, None
    if len(coords) == 1:
        return round(float(coords[0][0]), 6), round(float(coords[0][1]), 6)

    seg_lens = [
        _haversine_km(a[0], a[1], b[0], b[1])
        for a, b in zip(coords, coords[1:])
    ]
    total_len = sum(seg_lens)
    if total_len <= 0:
        mid = coords[len(coords) // 2]
        return round(float(mid[0]), 6), round(float(mid[1]), 6)

    target_len = total_len / 2.0
    acc = 0.0
    for (a, b), seg_len in zip(zip(coords, coords[1:]), seg_lens):
        if acc + seg_len >= target_len:
            ratio = (target_len - acc) / seg_len if seg_len > 0 else 0.0
            mid_lng = a[0] + ratio * (b[0] - a[0])
            mid_lat = a[1] + ratio * (b[1] - a[1])
            return round(float(mid_lng), 6), round(float(mid_lat), 6)
        acc += seg_len

    last = coords[-1]
    return round(float(last[0]), 6), round(float(last[1]), 6)


def _coordinate_midpoint(
    G: nx.Graph,
    u: str,
    v: str,
) -> tuple[Optional[float], Optional[float]]:
    """Compute straight-line geographic midpoint between two hubs when both exist."""
    if not G.has_node(u) or not G.has_node(v):
        return None, None
    mid_lng = (float(G.nodes[u]["lng"]) + float(G.nodes[v]["lng"])) / 2.0
    mid_lat = (float(G.nodes[u]["lat"]) + float(G.nodes[v]["lat"])) / 2.0
    return round(mid_lng, 6), round(mid_lat, 6)


def compute_hybrid_route(
    start_raw: str,
    target_raw: str,
    asset_type: str,
    hazards: list[HazardInput],
) -> RouteResponse:
    """Filter the canonical graph by asset physics and compute exact Dijkstra shortest path."""
    t0 = time.perf_counter()
    G = build_canonical_graph()
    initial_edge_count = G.number_of_edges()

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

        ref_type = ref.get("type")
        if ref_type in ("edge", "edges"):
            edge_targets = ref.get("edges") or ([ref["edge"]] if ref.get("edge") else [])
            for u, v in edge_targets:
                if G.has_edge(u, v):
                    G.remove_edge(u, v)
                    blocked_edges.append([u, v])
        elif ref_type == "node":
            node_id = str(ref.get("node", ""))
            if G.has_node(node_id):
                G.remove_node(node_id)
                blocked_nodes.append(node_id)

    excluded_edges_count = initial_edge_count - G.number_of_edges()
    is_air = asset_type.strip().lower() in AIR_ASSETS

    route_geometry: list[list[float]] = []
    route_street_names: list[str] = []
    total_distance_km: Optional[float] = None

    try:
        if not G.has_node(start_node) or not G.has_node(target_node):
            raise nx.NetworkXNoPath()

        if is_air:
            if start_node == target_node:
                path = [start_node]
                total_time = 0
                total_distance_km = 0.0
                route_geometry = [
                    [
                        round(float(G.nodes[start_node]["lng"]), 6),
                        round(float(G.nodes[start_node]["lat"]), 6),
                    ]
                ]
            elif not blocked_edges and not blocked_nodes:
                # Unobstructed airspace: genuine direct straight-line aerial vector
                start_lng = float(G.nodes[start_node]["lng"])
                start_lat = float(G.nodes[start_node]["lat"])
                target_lng = float(G.nodes[target_node]["lng"])
                target_lat = float(G.nodes[target_node]["lat"])
                direct_km = _haversine_km(start_lng, start_lat, target_lng, target_lat)
                path = [start_node, target_node]
                total_distance_km = round(direct_km, 2)
                total_time = max(1, int(round((direct_km / DRONE_SPEED_KMH) * 60.0)))
                route_geometry = [
                    [round(start_lng, 6), round(start_lat, 6)],
                    [round(target_lng, 6), round(target_lat, 6)],
                ]
                route_street_names = ["Direct Aerial Corridor"]
            else:
                for u, v in G.edges():
                    air_km = _haversine_km(
                        float(G.nodes[u]["lng"]),
                        float(G.nodes[u]["lat"]),
                        float(G.nodes[v]["lng"]),
                        float(G.nodes[v]["lat"]),
                    )
                    G[u][v]["air_km"] = air_km
                    G[u][v]["air_weight"] = (air_km / DRONE_SPEED_KMH) * 60.0

                path = nx.dijkstra_path(G, start_node, target_node, weight="air_weight")
                if len(path) == 1:
                    total_time = 0
                    total_distance_km = 0.0
                else:
                    raw_air_mins = sum(
                        float(G[u][v]["air_weight"]) for u, v in zip(path, path[1:])
                    )
                    total_time = max(1, int(round(raw_air_mins)))
                    total_distance_km = round(
                        sum(float(G[u][v]["air_km"]) for u, v in zip(path, path[1:])),
                        2,
                    )

                route_geometry = [
                    [round(float(G.nodes[n]["lng"]), 6), round(float(G.nodes[n]["lat"]), 6)]
                    for n in path
                ]
                for u, v in zip(path, path[1:]):
                    label = str(G[u][v].get("label") or "")
                    if label and (not route_street_names or route_street_names[-1] != label):
                        route_street_names.append(label)
        else:
            path = nx.dijkstra_path(G, start_node, target_node, weight="weight")
            if len(path) == 1:
                total_time = 0
                total_distance_km = 0.0
                route_geometry = [
                    [
                        round(float(G.nodes[start_node]["lng"]), 6),
                        round(float(G.nodes[start_node]["lat"]), 6),
                    ]
                ]
            else:
                total_time = int(
                    nx.dijkstra_path_length(G, start_node, target_node, weight="weight")
                )
                total_distance_km = round(
                    sum(float(G[u][v]["distance_km"]) for u, v in zip(path, path[1:])),
                    2,
                )
                for u, v in zip(path, path[1:]):
                    _append_segment_coords(route_geometry, _oriented_edge_coords(G, u, v))
                    label = str(G[u][v].get("label") or "")
                    if label and (not route_street_names or route_street_names[-1] != label):
                        route_street_names.append(label)

        error: Optional[str] = None
    except (nx.NetworkXNoPath, nx.NodeNotFound):
        path = None
        total_time = None
        total_distance_km = None
        route_geometry = []
        route_street_names = []
        error = NO_ROUTE_ERROR

    return RouteResponse(
        route=path,
        total_time_mins=total_time,
        total_distance_km=total_distance_km,
        compute_latency_ms=round((time.perf_counter() - t0) * 1000, 3),
        route_geometry=route_geometry,
        blocked_edges=blocked_edges,
        blocked_nodes=blocked_nodes,
        excluded_edges_count=excluded_edges_count,
        unmapped_locations=unmapped_locations,
        route_street_names=route_street_names,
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
) -> dict[str, Any]:
    """Validate an AI-only baseline route against canonical topology, hazards, math, and optimality."""
    base_G = build_canonical_graph()
    resolved_start = _resolve_endpoint(start_node)
    resolved_target = _resolve_endpoint(target_node)

    blocked_edge_set = {tuple(sorted((u, v))) for u, v in blocked_edges}
    blocked_node_set = set(blocked_nodes)

    violations: list[str] = []
    violation_segments: list[ViolationSegment] = []
    ai_route_geometry: list[list[float]] = []

    if (
        not ai_path
        or len(ai_path) < 2
        or ai_path[0] != resolved_start
        or ai_path[-1] != resolved_target
    ):
        violations.append("INVALID_ENDPOINTS_OR_EMPTY")
        return {
            "actual_time_mins": None,
            "ai_route_geometry": [],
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
            mid_lng, mid_lat = _coordinate_midpoint(base_G, u, v)
            if base_G.has_node(u) and base_G.has_node(v):
                _append_segment_coords(
                    ai_route_geometry,
                    [
                        [
                            round(float(base_G.nodes[u]["lng"]), 6),
                            round(float(base_G.nodes[u]["lat"]), 6),
                        ],
                        [
                            round(float(base_G.nodes[v]["lng"]), 6),
                            round(float(base_G.nodes[v]["lat"]), 6),
                        ],
                    ],
                )
            violation_segments.append(
                ViolationSegment(
                    u=u,
                    v=v,
                    reason="HALLUCINATED_EDGE",
                    midpoint_lng=mid_lng,
                    midpoint_lat=mid_lat,
                )
            )
            continue

        seg_coords = _oriented_edge_coords(base_G, u, v)
        _append_segment_coords(ai_route_geometry, seg_coords)

        if (
            tuple(sorted((u, v))) in blocked_edge_set
            or u in blocked_node_set
            or v in blocked_node_set
        ):
            crossed_blocked = True
            mid_lng, mid_lat = _polyline_midpoint(seg_coords)
            violation_segments.append(
                ViolationSegment(
                    u=u,
                    v=v,
                    reason="CROSSED_BLOCKED_ROAD",
                    midpoint_lng=mid_lng,
                    midpoint_lat=mid_lat,
                )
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
        "ai_route_geometry": ai_route_geometry,
        "violations": violations,
        "violation_segments": violation_segments,
        "is_optimal": is_optimal,
    }
