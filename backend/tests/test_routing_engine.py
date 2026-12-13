import pytest

from config import GRID_COLS, GRID_ROWS, SVG_PADDING, SVG_STEP
from grid_config import (
    EDGE_DISPLAY_NAMES,
    EDGE_LANDMARKS,
    build_canonical_graph,
    get_graph_definition,
    get_prompt_landmark_guide,
    resolve_location_alias,
)
from routing_engine import NO_ROUTE_ERROR, compute_hybrid_route, validate_baseline_path
from schemas import GraphDefinitionResponse, HazardInput, ViolationSegment


def _consecutive_pairs(path: list[str]) -> list[tuple[str, str]]:
    return list(zip(path, path[1:]))


class TestCanonicalGraphAndAliases:
    def test_graph_determinism_topology_and_coordinates(self, canonical_graph):
        second_graph = build_canonical_graph()

        assert canonical_graph.number_of_nodes() == GRID_ROWS * GRID_COLS == 25
        assert canonical_graph.number_of_edges() == second_graph.number_of_edges()

        expected_coords = {SVG_PADDING + i * SVG_STEP for i in range(5)}
        assert expected_coords == {60, 180, 300, 420, 540}

        for r in range(GRID_ROWS):
            for c in range(GRID_COLS):
                node_id = f"S{r * GRID_COLS + c + 1}"
                assert canonical_graph.has_node(node_id)
                attrs = canonical_graph.nodes[node_id]
                assert attrs["row"] == r
                assert attrs["col"] == c
                assert attrs["x"] == SVG_PADDING + c * SVG_STEP
                assert attrs["y"] == SVG_PADDING + r * SVG_STEP
                assert attrs["x"] in expected_coords
                assert attrs["y"] in expected_coords

        for u, v, data in canonical_graph.edges(data=True):
            assert second_graph[u][v] == data

    def test_non_uniform_weights_diagonals_and_named_edge_labels(self, canonical_graph):
        weights = [int(data["weight"]) for _, _, data in canonical_graph.edges(data=True)]
        assert len(set(weights)) > 5

        diagonals = []
        for u, v, data in canonical_graph.edges(data=True):
            ur, uc = canonical_graph.nodes[u]["row"], canonical_graph.nodes[u]["col"]
            vr, vc = canonical_graph.nodes[v]["row"], canonical_graph.nodes[v]["col"]
            if abs(ur - vr) == 1 and abs(uc - vc) == 1:
                diagonals.append((u, v, data["weight"]))
                assert 6 <= data["weight"] <= 20
            else:
                assert 4 <= data["weight"] <= 18

        assert len(diagonals) >= 1

        expected_labels = {
            tuple(sorted(pair)): EDGE_DISPLAY_NAMES[key]
            for key, pair in EDGE_LANDMARKS.items()
        }
        assert len(EDGE_LANDMARKS) == 8
        for key, (u, v) in EDGE_LANDMARKS.items():
            assert canonical_graph.has_edge(u, v)
            assert canonical_graph[u][v]["label"] == EDGE_DISPLAY_NAMES[key]

        for u, v, data in canonical_graph.edges(data=True):
            canonical_key = tuple(sorted((u, v)))
            if canonical_key not in expected_labels:
                assert data["label"] is None

    def test_get_graph_definition_validates_as_schema(self):
        graph_def = get_graph_definition()
        assert isinstance(graph_def, GraphDefinitionResponse)

        revalidated = GraphDefinitionResponse.model_validate(graph_def.model_dump())
        assert len(revalidated.nodes) == 25

        node_map = {n.id: n for n in revalidated.nodes}
        assert node_map["S1"].x == 60 and node_map["S1"].y == 60
        assert "Sector 1" in node_map["S1"].aliases
        assert "Base" in node_map["S1"].aliases
        assert "Command HQ" in node_map["S1"].aliases
        assert "Greenwood Community Center" in node_map["S19"].aliases
        assert "Central Hospital" in node_map["S25"].aliases

        for key in EDGE_LANDMARKS:
            display = EDGE_DISPLAY_NAMES[key]
            assert display in revalidated.landmark_aliases
            assert revalidated.landmark_aliases[display].type == "edge"
            assert revalidated.landmark_aliases[display].ref == list(EDGE_LANDMARKS[key])

        assert revalidated.landmark_aliases["Command HQ"].type == "node"
        assert revalidated.landmark_aliases["Command HQ"].ref == "S1"
        assert revalidated.landmark_aliases["Central Hospital"].ref == "S25"

    def test_prompt_landmark_guide_includes_canonical_landmarks(self):
        guide = get_prompt_landmark_guide()
        for landmark in EDGE_DISPLAY_NAMES.values():
            assert landmark in guide
        for facility in ("Base", "Command HQ", "Greenwood Community Center", "Central Hospital"):
            assert facility in guide
        assert "S1" in guide and "S25" in guide

    @pytest.mark.parametrize(
        ("raw", "expected"),
        [
            ("Bridge A", ("edge", ("S2", "S7"))),
            ("  bridge   a ", ("edge", ("S2", "S7"))),
            ("BRIDGE B", ("edge", ("S7", "S12"))),
            ("highway   9", ("edge", ("S8", "S9"))),
            ("East Bypass", ("edge", ("S14", "S19"))),
            ("s1", ("node", "S1")),
            ("  S19 ", ("node", "S19")),
            ("Sector 12", ("node", "S12")),
            ("  sector   25 ", ("node", "S25")),
            ("base", ("node", "S1")),
            ("  COMMAND   HQ ", ("node", "S1")),
            ("greenwood   community center", ("node", "S19")),
            ("Central Hospital", ("node", "S25")),
            ("", None),
            ("   ", None),
            ("Unknown Road", None),
            ("Sector 99", None),
        ],
    )
    def test_resolve_location_alias(self, raw, expected):
        assert resolve_location_alias(raw) == expected


class TestHybridRoutingAndPhysics:
    def test_vehicle_aware_physics_ambulance_detours_while_drone_flies_over_flood(
        self,
        canonical_graph,
        highway9_flood_hazards,
    ):
        # Baseline unblocked S7 -> S10 passes directly over Highway 9 (S8 <-> S9)
        unblocked = compute_hybrid_route("S7", "S10", "ambulance", [])
        assert unblocked.error is None
        assert ("S8", "S9") in _consecutive_pairs(unblocked.route)

        ambulance_res = compute_hybrid_route("S7", "S10", "ambulance", highway9_flood_hazards)
        truck_res = compute_hybrid_route("S7", "S10", "truck", highway9_flood_hazards)
        drone_res = compute_hybrid_route("S7", "S10", "drone", highway9_flood_hazards)

        assert ambulance_res.error is None
        assert ambulance_res.blocked_edges == [["S8", "S9"]]
        assert ambulance_res.blocked_nodes == []
        assert ("S8", "S9") not in _consecutive_pairs(ambulance_res.route)
        assert ("S9", "S8") not in _consecutive_pairs(ambulance_res.route)
        assert ambulance_res.total_time_mins > unblocked.total_time_mins
        assert ambulance_res.compute_latency_ms >= 0.0

        assert truck_res.route == ambulance_res.route
        assert truck_res.total_time_mins == ambulance_res.total_time_mins

        # Drone ignores ground-only flood and flies directly over Highway 9
        assert drone_res.error is None
        assert drone_res.blocked_edges == []
        assert drone_res.route == unblocked.route
        assert drone_res.total_time_mins == unblocked.total_time_mins
        assert ("S8", "S9") in _consecutive_pairs(drone_res.route)

    def test_drone_blocked_when_blocks_air_is_true(self, highway9_air_and_ground_hazards):
        unblocked_drone = compute_hybrid_route("S7", "S10", "drone", [])
        blocked_drone = compute_hybrid_route(
            "S7", "S10", "drone", highway9_air_and_ground_hazards
        )

        assert blocked_drone.error is None
        assert blocked_drone.blocked_edges == [["S8", "S9"]]
        assert ("S8", "S9") not in _consecutive_pairs(blocked_drone.route)
        assert ("S9", "S8") not in _consecutive_pairs(blocked_drone.route)
        assert blocked_drone.total_time_mins > unblocked_drone.total_time_mins

    def test_endpoint_aliases_node_blocking_and_unmapped_locations(self):
        hazards = [
            HazardInput(
                location="  sector   13 ",
                hazard="structural collapse",
                blocks_ground=True,
                blocks_air=False,
            ),
            HazardInput(
                location="Mystery Alley",
                hazard="debris",
                blocks_ground=True,
                blocks_air=False,
            ),
        ]
        res = compute_hybrid_route(
            "  command   hq ",
            "Greenwood Community Center",
            "ambulance",
            hazards,
        )

        assert res.error is None
        assert res.route is not None
        assert res.route[0] == "S1"
        assert res.route[-1] == "S19"
        assert "S13" not in res.route
        assert res.blocked_nodes == ["S13"]
        assert res.unmapped_locations == ["Mystery Alley"]

    def test_dead_end_disconnected_target_exits(self):
        # Isolate S25 by blocking all adjacent sectors (S19, S20, S24)
        hazards = [
            HazardInput(location="Sector 19", hazard="wildfire", blocks_ground=True, blocks_air=True),
            HazardInput(location="Sector 20", hazard="wildfire", blocks_ground=True, blocks_air=True),
            HazardInput(location="Sector 24", hazard="wildfire", blocks_ground=True, blocks_air=True),
        ]
        res = compute_hybrid_route("Command HQ", "Central Hospital", "ambulance", hazards)

        assert res.route is None
        assert res.total_time_mins is None
        assert res.error == NO_ROUTE_ERROR
        assert set(res.blocked_nodes) == {"S19", "S20", "S24"}

    def test_dead_end_removed_target_or_start_node(self):
        target_blocked = compute_hybrid_route(
            "S1",
            "Central Hospital",
            "ambulance",
            [HazardInput(location="Central Hospital", hazard="collapsed", blocks_ground=True)],
        )
        assert target_blocked.route is None
        assert target_blocked.total_time_mins is None
        assert target_blocked.blocked_nodes == ["S25"]
        assert target_blocked.error == NO_ROUTE_ERROR

        start_blocked = compute_hybrid_route(
            "Base",
            "S19",
            "drone",
            [HazardInput(location="Command HQ", hazard="airspace lockdown", blocks_ground=True, blocks_air=True)],
        )
        assert start_blocked.route is None
        assert start_blocked.total_time_mins is None
        assert start_blocked.blocked_nodes == ["S1"]
        assert start_blocked.error == NO_ROUTE_ERROR


class TestBaselineValidator:
    def test_optimal_path_passes_with_zero_violations(self):
        hybrid = compute_hybrid_route("S1", "S19", "ambulance", [])
        verdict = validate_baseline_path(
            ai_path=hybrid.route,
            ai_claimed_time=hybrid.total_time_mins,
            start_node="S1",
            target_node="S19",
            blocked_edges=hybrid.blocked_edges,
            blocked_nodes=hybrid.blocked_nodes,
            true_optimal_time=hybrid.total_time_mins,
        )

        assert verdict["is_optimal"] is True
        assert verdict["actual_time_mins"] == hybrid.total_time_mins
        assert verdict["violations"] == []
        assert verdict["violation_segments"] == []

    @pytest.mark.parametrize(
        "bad_path",
        [
            None,
            [],
            ["S1"],
            ["S2", "S7", "S13", "S19"],
            ["S1", "S7", "S13", "S18"],
        ],
    )
    def test_catches_invalid_endpoints_or_empty(self, bad_path):
        verdict = validate_baseline_path(
            ai_path=bad_path,
            ai_claimed_time=40,
            start_node="S1",
            target_node="S19",
            blocked_edges=[],
            blocked_nodes=[],
            true_optimal_time=40,
        )
        assert verdict["is_optimal"] is False
        assert verdict["actual_time_mins"] is None
        assert verdict["violations"] == ["INVALID_ENDPOINTS_OR_EMPTY"]
        assert verdict["violation_segments"] == []

    def test_catches_hallucinated_edge(self):
        verdict = validate_baseline_path(
            ai_path=["S1", "S19"],
            ai_claimed_time=20,
            start_node="S1",
            target_node="S19",
            blocked_edges=[],
            blocked_nodes=[],
            true_optimal_time=40,
        )
        assert verdict["is_optimal"] is False
        assert verdict["actual_time_mins"] is None
        assert "HALLUCINATED_EDGE" in verdict["violations"]
        assert verdict["violation_segments"] == [
            ViolationSegment(u="S1", v="S19", reason="HALLUCINATED_EDGE")
        ]

    def test_catches_crossed_blocked_edge_and_node(self):
        hazards = [
            HazardInput(location="Highway 9", hazard="flood", blocks_ground=True, blocks_air=False)
        ]
        hybrid = compute_hybrid_route("S7", "S10", "ambulance", hazards)

        edge_verdict = validate_baseline_path(
            ai_path=["S7", "S8", "S9", "S10"],
            ai_claimed_time=23,
            start_node="S7",
            target_node="S10",
            blocked_edges=hybrid.blocked_edges,
            blocked_nodes=hybrid.blocked_nodes,
            true_optimal_time=hybrid.total_time_mins,
        )
        assert edge_verdict["is_optimal"] is False
        assert "CROSSED_BLOCKED_ROAD" in edge_verdict["violations"]
        assert edge_verdict["violation_segments"] == [
            ViolationSegment(u="S8", v="S9", reason="CROSSED_BLOCKED_ROAD")
        ]

        node_verdict = validate_baseline_path(
            ai_path=["S1", "S7", "S13", "S19"],
            ai_claimed_time=40,
            start_node="S1",
            target_node="S19",
            blocked_edges=[],
            blocked_nodes=["S13"],
            true_optimal_time=48,
        )
        assert node_verdict["is_optimal"] is False
        assert "CROSSED_BLOCKED_ROAD" in node_verdict["violations"]
        assert node_verdict["violation_segments"] == [
            ViolationSegment(u="S7", v="S13", reason="CROSSED_BLOCKED_ROAD"),
            ViolationSegment(u="S13", v="S19", reason="CROSSED_BLOCKED_ROAD"),
        ]

    def test_catches_math_error(self):
        hybrid = compute_hybrid_route("S1", "S19", "ambulance", [])
        verdict = validate_baseline_path(
            ai_path=hybrid.route,
            ai_claimed_time=hybrid.total_time_mins + 15,
            start_node="S1",
            target_node="S19",
            blocked_edges=[],
            blocked_nodes=[],
            true_optimal_time=hybrid.total_time_mins,
        )
        assert verdict["actual_time_mins"] == hybrid.total_time_mins
        assert "MATH_ERROR" in verdict["violations"]
        assert verdict["violation_segments"] == []

    def test_catches_suboptimal_with_exact_delta(self, canonical_graph):
        hybrid = compute_hybrid_route("S1", "S19", "ambulance", [])
        detour_path = ["S1", "S2", "S7", "S13", "S19"]
        detour_time = sum(
            int(canonical_graph[u][v]["weight"]) for u, v in _consecutive_pairs(detour_path)
        )
        delta = detour_time - hybrid.total_time_mins
        assert delta > 0

        verdict = validate_baseline_path(
            ai_path=detour_path,
            ai_claimed_time=detour_time,
            start_node="S1",
            target_node="S19",
            blocked_edges=[],
            blocked_nodes=[],
            true_optimal_time=hybrid.total_time_mins,
        )
        assert verdict["is_optimal"] is False
        assert verdict["actual_time_mins"] == detour_time
        assert verdict["violations"] == [f"SUBOPTIMAL (+{delta} mins)"]
        assert verdict["violation_segments"] == []

    def test_catches_ignored_unreachable_target(self, canonical_graph):
        # 1) Realistic dead-end where blocked neighbors sever S25
        dead_end = compute_hybrid_route(
            "S1",
            "S25",
            "ambulance",
            [
                HazardInput(location="S19", hazard="fire", blocks_ground=True),
                HazardInput(location="S20", hazard="fire", blocks_ground=True),
                HazardInput(location="S24", hazard="fire", blocks_ground=True),
            ],
        )
        assert dead_end.total_time_mins is None

        ai_path = ["S1", "S7", "S13", "S18", "S24", "S25"]
        ai_time = sum(
            int(canonical_graph[u][v]["weight"]) for u, v in _consecutive_pairs(ai_path)
        )
        verdict = validate_baseline_path(
            ai_path=ai_path,
            ai_claimed_time=ai_time,
            start_node="S1",
            target_node="S25",
            blocked_edges=dead_end.blocked_edges,
            blocked_nodes=dead_end.blocked_nodes,
            true_optimal_time=dead_end.total_time_mins,
        )
        assert verdict["is_optimal"] is False
        assert "IGNORED_UNREACHABLE_TARGET" in verdict["violations"]
        assert "CROSSED_BLOCKED_ROAD" in verdict["violations"]

        # 2) Unreachable target flag when no segment directly crosses a listed block
        isolated_verdict = validate_baseline_path(
            ai_path=ai_path,
            ai_claimed_time=ai_time,
            start_node="S1",
            target_node="S25",
            blocked_edges=[],
            blocked_nodes=[],
            true_optimal_time=None,
        )
        assert isolated_verdict["is_optimal"] is False
        assert isolated_verdict["violations"] == ["IGNORED_UNREACHABLE_TARGET"]
