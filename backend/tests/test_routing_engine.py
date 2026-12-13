import networkx as nx
import pytest

from grid_config import (
    build_canonical_graph,
    get_graph_definition,
    get_prompt_landmark_guide,
    resolve_location_alias,
    resolve_node_alias,
)
from routing_engine import (
    NO_ROUTE_ERROR,
    _append_segment_coords,
    _haversine_km,
    _oriented_edge_coords,
    _polyline_midpoint,
    compute_hybrid_route,
    validate_baseline_path,
)
from schemas import GraphDefinitionResponse, HazardInput


def _consecutive_pairs(path: list[str]) -> list[tuple[str, str]]:
    return list(zip(path, path[1:]))


class TestCanonicalGraphAndAliases:
    def test_graph_determinism_topology_and_curved_coordinates(self, canonical_graph):
        second_graph = build_canonical_graph()

        assert canonical_graph.number_of_nodes() == 28
        assert 54 <= canonical_graph.number_of_edges() <= 60
        assert canonical_graph.number_of_edges() == second_graph.number_of_edges()
        assert nx.is_connected(canonical_graph)

        expected_ids = {f"B{i:02d}" for i in range(1, 29)}
        assert set(canonical_graph.nodes()) == expected_ids

        b01 = canonical_graph.nodes["B01"]
        assert b01["lng"] == pytest.approx(77.5713)
        assert b01["lat"] == pytest.approx(12.9767)
        assert b01["x"] == b01["lng"]
        assert b01["y"] == b01["lat"]
        assert b01["category"] == "hq"

        for node_id in expected_ids:
            attrs = canonical_graph.nodes[node_id]
            assert 77.45 <= attrs["lng"] <= 77.75
            assert 12.85 <= attrs["lat"] <= 13.10
            assert attrs["x"] == attrs["lng"]
            assert attrs["y"] == attrs["lat"]
            assert attrs["category"] in {"hq", "hospital", "junction", "shelter", "hub"}
            assert attrs["name"]

        weights = []
        for u, v, data in canonical_graph.edges(data=True):
            assert second_graph[u][v] == data
            assert isinstance(data["weight"], int) and data["weight"] >= 2
            assert isinstance(data["distance_km"], float) and data["distance_km"] > 0.0
            assert isinstance(data["label"], str) and data["label"]
            assert len(data["coords"]) > 2
            weights.append(data["weight"])

        assert len(set(weights)) > 5

        # Mutating one graph copy must not corrupt subsequent calls
        canonical_graph.remove_node("B16")
        assert build_canonical_graph().has_node("B16")

    def test_get_graph_definition_validates_as_schema(self):
        graph_def = get_graph_definition()
        assert isinstance(graph_def, GraphDefinitionResponse)

        revalidated = GraphDefinitionResponse.model_validate(graph_def.model_dump())
        assert revalidated.region_id == "bengaluru"
        assert revalidated.region_name == "Bengaluru, India"
        assert revalidated.center == [77.5946, 12.9716]
        assert len(revalidated.nodes) == 28
        assert 54 <= len(revalidated.edges) <= 60

        node_map = {n.id: n for n in revalidated.nodes}
        assert node_map["B01"].lng == pytest.approx(77.5713)
        assert node_map["B01"].lat == pytest.approx(12.9767)
        assert node_map["B01"].x == node_map["B01"].lng
        assert node_map["B01"].y == node_map["B01"].lat
        assert "Command HQ" in node_map["B01"].aliases
        assert "Manipal" in node_map["B13"].aliases
        assert node_map["B08"].category == "hospital"
        assert node_map["B13"].category == "hospital"
        assert node_map["B15"].category == "hospital"

        assert all(e.distance_km > 0 and len(e.coords) > 2 for e in revalidated.edges)
        assert revalidated.landmark_aliases["Silk Board Flyover"].type == "edge"
        assert revalidated.landmark_aliases["Silk Board Flyover"].ref == ["B15", "B16"]
        assert revalidated.landmark_aliases["Outer Ring Road"].type == "edge"
        assert isinstance(revalidated.landmark_aliases["Outer Ring Road"].ref[0], list)
        assert revalidated.landmark_aliases["Command HQ"].type == "node"
        assert revalidated.landmark_aliases["Command HQ"].ref == "B01"
        assert revalidated.landmark_aliases["Victoria Hospital"].ref == "B08"

    def test_prompt_landmark_guide_includes_all_bengaluru_hubs_and_roads(self):
        guide = get_prompt_landmark_guide()
        for i in range(1, 29):
            assert f"B{i:02d}" in guide
        for landmark in (
            "Majestic / Command HQ",
            "Manipal Hospital",
            "Victoria Hospital",
            "Silk Board Junction",
            "HSR Layout",
            "Bellandur / ORR",
            "Silk Board Flyover",
            "Outer Ring Road",
            "Domlur Flyover",
            "MG Road",
            "Old Airport Road",
            "Hosur Road",
        ):
            assert landmark in guide

    @pytest.mark.parametrize(
        ("raw", "expected_type", "expected_value"),
        [
            ("B16", "node", "B16"),
            ("  b01 ", "node", "B01"),
            ("Command HQ", "node", "B01"),
            ("  command   hq ", "node", "B01"),
            ("Victoria Hospital", "node", "B08"),
            ("Victoria Hospital (KR Market)", "node", "B08"),
            ("Manipal", "node", "B13"),
            ("Silk Board", "node", "B16"),
            ("B16 - Silk Board Junction", "node", "B16"),
            ("Yeswanthpur", "node", "B22"),
            ("St John's Hosp", "node", "B15"),
            ("Domlur Flyover", "edge", [("B12", "B14")]),
            ("Silk Board Flyover", "edge", [("B15", "B16")]),
            ("100 Feet Road", "edge", [("B11", "B12")]),
            ("100ft Rd", "edge", [("B11", "B12")]),
            ("MG Rd", "edge", [("B03", "B04"), ("B03", "B10")]),
            ("  M.G.   Rd. ", "edge", [("B03", "B04"), ("B03", "B10")]),
            ("ORR", "edge", [("B21", "B22"), ("B16", "B17"), ("B16", "B27"), ("B27", "B28")]),
            ("O.R.R.", "edge", [("B21", "B22"), ("B16", "B17"), ("B16", "B27"), ("B27", "B28")]),
        ],
    )
    def test_resolve_location_alias_three_tiers(self, raw, expected_type, expected_value):
        resolved = resolve_location_alias(raw)
        assert resolved is not None
        assert resolved["type"] == expected_type
        if expected_type == "node":
            assert resolved["node"] == expected_value
        else:
            edges = resolved.get("edges") or [resolved["edge"]]
            assert {tuple(sorted(pair)) for pair in edges} == {
                tuple(sorted(pair)) for pair in expected_value
            }
            if len(expected_value) == 1:
                assert tuple(sorted(resolved["edge"])) == tuple(sorted(expected_value[0]))

    @pytest.mark.parametrize(
        "unknown",
        [
            "",
            "   ",
            "Unknown Road",
            "Mystery Overpass",
            "Mystery Alley",
            "Sector 99",
            "Whitefield",
            "Electronic City",
            "Bridge A",
        ],
    )
    def test_resolve_location_alias_returns_none_for_unknown(self, unknown):
        assert resolve_location_alias(unknown) is None

    def test_resolve_node_alias_handles_hubs_sharing_street_names(self):
        assert resolve_node_alias("MG Road") == "B03"
        assert resolve_node_alias("Domlur Flyover") == "B12"
        assert resolve_node_alias("Majestic") == "B01"
        assert resolve_node_alias("Unknown Hub") is None


class TestHybridRoutingAndPhysics:
    def test_scenario_1_ambulance_detours_while_drone_flies_over_flood(
        self,
        canonical_graph,
        scenario1_flood_hazards,
    ):
        unblocked = compute_hybrid_route("B01", "B27", "ambulance", [])
        assert unblocked.error is None
        assert unblocked.route is not None
        assert unblocked.total_distance_km is not None and unblocked.total_distance_km > 0
        assert len(unblocked.route_geometry) > len(unblocked.route)

        ambulance_res = compute_hybrid_route("B01", "B27", "ambulance", scenario1_flood_hazards)
        truck_res = compute_hybrid_route("B01", "B27", "truck", scenario1_flood_hazards)
        drone_res = compute_hybrid_route("B01", "B27", "drone", scenario1_flood_hazards)

        assert ambulance_res.error is None
        assert ambulance_res.route is not None
        assert ambulance_res.route[0] == "B01" and ambulance_res.route[-1] == "B27"
        assert ambulance_res.blocked_nodes == []
        # Domlur Flyover (1) + Silk Board Flyover (1) + Outer Ring Road (4) = 6 blocked segments
        assert ambulance_res.excluded_edges_count == 6
        assert len(ambulance_res.blocked_edges) == 6
        assert len(ambulance_res.route_geometry) > len(ambulance_res.route)
        assert len(ambulance_res.route_street_names) >= 2
        assert "Domlur Flyover" not in ambulance_res.route_street_names
        assert "Silk Board Flyover" not in ambulance_res.route_street_names
        assert "Outer Ring Road" not in ambulance_res.route_street_names

        blocked_pairs = {tuple(sorted(pair)) for pair in ambulance_res.blocked_edges}
        for u, v in _consecutive_pairs(ambulance_res.route):
            assert tuple(sorted((u, v))) not in blocked_pairs

        assert ambulance_res.total_time_mins > unblocked.total_time_mins
        assert truck_res.route == ambulance_res.route
        assert truck_res.total_time_mins == ambulance_res.total_time_mins
        assert truck_res.total_distance_km == ambulance_res.total_distance_km

        # Drone ignores ground-only flood hazards and flies a genuine direct aerial corridor
        assert drone_res.error is None
        assert drone_res.blocked_edges == []
        assert drone_res.excluded_edges_count == 0
        assert drone_res.route == ["B01", "B27"]
        assert drone_res.route_street_names == ["Direct Aerial Corridor"]
        assert drone_res.route_geometry == [
            [
                round(canonical_graph.nodes["B01"]["lng"], 6),
                round(canonical_graph.nodes["B01"]["lat"], 6),
            ],
            [
                round(canonical_graph.nodes["B27"]["lng"], 6),
                round(canonical_graph.nodes["B27"]["lat"], 6),
            ],
        ]
        expected_direct_km = round(
            _haversine_km(
                canonical_graph.nodes["B01"]["lng"],
                canonical_graph.nodes["B01"]["lat"],
                canonical_graph.nodes["B27"]["lng"],
                canonical_graph.nodes["B27"]["lat"],
            ),
            2,
        )
        assert drone_res.total_distance_km == pytest.approx(expected_direct_km, abs=0.01)
        assert drone_res.total_time_mins < ambulance_res.total_time_mins
        assert drone_res.total_distance_km < ambulance_res.total_distance_km

        # Verify stitched ground route geometry is strictly contiguous from start hub to target hub
        # and free of short U-turn backtracking lollipop spurs
        assert ambulance_res.route_geometry[0] == pytest.approx(
            [canonical_graph.nodes["B01"]["lng"], canonical_graph.nodes["B01"]["lat"]],
            abs=1e-5,
        )
        assert ambulance_res.route_geometry[-1] == pytest.approx(
            [canonical_graph.nodes["B27"]["lng"], canonical_graph.nodes["B27"]["lat"]],
            abs=1e-5,
        )
        geom = ambulance_res.route_geometry
        for idx in range(len(geom) - 2):
            v1x, v1y = geom[idx][0] - geom[idx + 1][0], geom[idx][1] - geom[idx + 1][1]
            v2x, v2y = geom[idx + 2][0] - geom[idx + 1][0], geom[idx + 2][1] - geom[idx + 1][1]
            if (v1x * v2x + v1y * v2y) > 0:
                assert _haversine_km(geom[idx][0], geom[idx][1], geom[idx + 2][0], geom[idx + 2][1]) > 0.035

    def test_append_segment_coords_prunes_uturn_lollipop_spurs(self):
        stitched: list[list[float]] = [
            [77.580000, 12.950000],
            [77.585000, 12.952000],
            [77.585500, 12.952500],
            [77.586000, 12.953500],
        ]
        # Next edge retraces back along [77.5860, 12.9535] -> [77.5850, 12.9520] before branching east
        _append_segment_coords(
            stitched,
            [
                [77.586000, 12.953500],
                [77.585010, 12.952010],
                [77.589000, 12.951000],
            ],
        )
        assert [77.586000, 12.953500] not in stitched
        assert [77.585500, 12.952500] not in stitched
        assert stitched[0] == [77.580000, 12.950000]
        assert stitched[-1] == [77.589000, 12.951000]

        # Short forward segments must NOT be pruned
        forward: list[list[float]] = [[77.580000, 12.950000], [77.580150, 12.950000]]
        _append_segment_coords(forward, [[77.580150, 12.950000], [77.581000, 12.950000]])
        assert forward == [
            [77.580000, 12.950000],
            [77.580150, 12.950000],
            [77.581000, 12.950000],
        ]

    def test_drone_blocked_when_blocks_air_is_true(
        self, canonical_graph, silk_board_air_and_ground_hazards
    ):
        unblocked_drone = compute_hybrid_route("B15", "B16", "drone", [])
        blocked_drone = compute_hybrid_route(
            "B15", "B16", "drone", silk_board_air_and_ground_hazards
        )

        assert unblocked_drone.route == ["B15", "B16"]
        assert unblocked_drone.route_street_names == ["Direct Aerial Corridor"]
        assert blocked_drone.error is None
        assert blocked_drone.blocked_edges == [["B15", "B16"]]
        assert blocked_drone.excluded_edges_count == 1
        assert len(blocked_drone.route) > 2
        assert ("B15", "B16") not in _consecutive_pairs(blocked_drone.route)
        assert blocked_drone.total_time_mins > unblocked_drone.total_time_mins

        # Air-blocked dead-end still returns NO FEASIBLE ROUTE AVAILABLE.
        air_dead_end_hazards = [
            HazardInput(
                location=nbr,
                hazard="no-fly airspace closure",
                blocks_ground=False,
                blocks_air=True,
            )
            for nbr in canonical_graph.neighbors("B28")
        ]
        air_dead_end = compute_hybrid_route("B01", "B28", "drone", air_dead_end_hazards)
        assert air_dead_end.route is None
        assert air_dead_end.error == NO_ROUTE_ERROR

    def test_endpoint_aliases_node_blocking_multi_segment_and_unmapped(self):
        hazards = [
            HazardInput(
                location="Old Airport Road",
                hazard="water pipe burst",
                blocks_ground=True,
                blocks_air=False,
            ),
            HazardInput(
                location="Koramangala",
                hazard="transformer fire",
                blocks_ground=True,
                blocks_air=False,
            ),
            HazardInput(
                location="Whitefield",
                hazard="tree fall",
                blocks_ground=True,
                blocks_air=False,
            ),
        ]
        res = compute_hybrid_route("Command HQ", "Manipal", "ambulance", hazards)

        assert res.error is None
        assert res.route is not None
        assert res.route[0] == "B01"
        assert res.route[-1] == "B13"
        assert "B14" not in res.route
        assert res.blocked_nodes == ["B14"]
        assert {tuple(sorted(e)) for e in res.blocked_edges} == {
            ("B10", "B12"),
            ("B12", "B13"),
        }
        assert res.unmapped_locations == ["Whitefield"]
        assert res.excluded_edges_count >= 2

    def test_scenario_3_dead_end_blockade_yields_no_feasible_route(self, canonical_graph):
        for isolated in ("B28", "B08"):
            neighbors = list(canonical_graph.neighbors(isolated))
            hazards = [
                HazardInput(
                    location=nbr,
                    hazard="major collapse",
                    blocks_ground=True,
                    blocks_air=True,
                )
                for nbr in neighbors
            ]
            start = "B01" if "B01" not in neighbors else "B03"
            res = compute_hybrid_route(start, isolated, "ambulance", hazards)

            assert res.route is None
            assert res.total_time_mins is None
            assert res.total_distance_km is None
            assert res.route_geometry == []
            assert res.route_street_names == []
            assert res.error == NO_ROUTE_ERROR
            assert set(res.blocked_nodes) == set(neighbors)

        # Direct target or start blockade
        target_blocked = compute_hybrid_route(
            "Command HQ",
            "Victoria Hospital",
            "ambulance",
            [HazardInput(location="Victoria Hospital", hazard="perimeter lockdown", blocks_ground=True)],
        )
        assert target_blocked.route is None
        assert target_blocked.error == NO_ROUTE_ERROR
        assert target_blocked.blocked_nodes == ["B08"]

    def test_scenario_4_multi_hazard_peak_load_finds_valid_detour(self):
        six_arterials = [
            "MG Road",
            "Residency Road",
            "Domlur Flyover",
            "Old Airport Road",
            "Silk Board Flyover",
            "Outer Ring Road",
        ]
        hazards = [
            HazardInput(location=road, hazard="flooded / blocked", blocks_ground=True, blocks_air=False)
            for road in six_arterials
        ]
        res = compute_hybrid_route("B01", "B28", "ambulance", hazards)

        assert res.error is None
        assert res.route is not None
        assert res.route[0] == "B01" and res.route[-1] == "B28"
        assert len(res.route) >= 4
        assert res.total_time_mins is not None and res.total_time_mins > 0
        assert res.total_distance_km is not None and res.total_distance_km > 0
        assert res.excluded_edges_count == len(res.blocked_edges)
        for blocked_name in six_arterials:
            assert blocked_name not in res.route_street_names


class TestBaselineValidator:
    def test_optimal_path_passes_with_zero_violations_and_geometry(self):
        hybrid = compute_hybrid_route("B01", "B27", "ambulance", [])
        verdict = validate_baseline_path(
            ai_path=hybrid.route,
            ai_claimed_time=hybrid.total_time_mins,
            start_node="B01",
            target_node="B27",
            blocked_edges=hybrid.blocked_edges,
            blocked_nodes=hybrid.blocked_nodes,
            true_optimal_time=hybrid.total_time_mins,
        )

        assert verdict["is_optimal"] is True
        assert verdict["actual_time_mins"] == hybrid.total_time_mins
        assert verdict["violations"] == []
        assert verdict["violation_segments"] == []
        assert verdict["ai_route_geometry"] == hybrid.route_geometry

    @pytest.mark.parametrize(
        "bad_path",
        [
            None,
            [],
            ["B01"],
            ["B02", "B06", "B09", "B27"],
            ["B01", "B06", "B09", "B16"],
        ],
    )
    def test_catches_invalid_endpoints_or_empty(self, bad_path):
        verdict = validate_baseline_path(
            ai_path=bad_path,
            ai_claimed_time=30,
            start_node="B01",
            target_node="B27",
            blocked_edges=[],
            blocked_nodes=[],
            true_optimal_time=30,
        )
        assert verdict["is_optimal"] is False
        assert verdict["actual_time_mins"] is None
        assert verdict["ai_route_geometry"] == []
        assert verdict["violations"] == ["INVALID_ENDPOINTS_OR_EMPTY"]
        assert verdict["violation_segments"] == []

    def test_catches_hallucinated_edge_with_coordinate_midpoint(self, canonical_graph):
        verdict = validate_baseline_path(
            ai_path=["B01", "B27"],
            ai_claimed_time=15,
            start_node="B01",
            target_node="B27",
            blocked_edges=[],
            blocked_nodes=[],
            true_optimal_time=30,
        )
        assert verdict["is_optimal"] is False
        assert verdict["actual_time_mins"] is None
        assert "HALLUCINATED_EDGE" in verdict["violations"]
        assert len(verdict["violation_segments"]) == 1
        seg = verdict["violation_segments"][0]
        assert seg.u == "B01" and seg.v == "B27"
        assert seg.reason == "HALLUCINATED_EDGE"

        expected_lng = round(
            (canonical_graph.nodes["B01"]["lng"] + canonical_graph.nodes["B27"]["lng"]) / 2.0,
            6,
        )
        expected_lat = round(
            (canonical_graph.nodes["B01"]["lat"] + canonical_graph.nodes["B27"]["lat"]) / 2.0,
            6,
        )
        assert seg.midpoint_lng == pytest.approx(expected_lng)
        assert seg.midpoint_lat == pytest.approx(expected_lat)
        assert len(verdict["ai_route_geometry"]) == 2

    def test_catches_crossed_blocked_edge_and_node_with_polyline_midpoints(self, canonical_graph):
        hazards = [
            HazardInput(
                location="Silk Board Flyover",
                hazard="flood",
                blocks_ground=True,
                blocks_air=False,
            )
        ]
        hybrid = compute_hybrid_route("B15", "B16", "ambulance", hazards)

        edge_verdict = validate_baseline_path(
            ai_path=["B15", "B16"],
            ai_claimed_time=canonical_graph["B15"]["B16"]["weight"],
            start_node="B15",
            target_node="B16",
            blocked_edges=hybrid.blocked_edges,
            blocked_nodes=hybrid.blocked_nodes,
            true_optimal_time=hybrid.total_time_mins,
        )
        assert edge_verdict["is_optimal"] is False
        assert "CROSSED_BLOCKED_ROAD" in edge_verdict["violations"]
        assert len(edge_verdict["violation_segments"]) == 1
        seg = edge_verdict["violation_segments"][0]
        assert seg.u == "B15" and seg.v == "B16"
        assert seg.reason == "CROSSED_BLOCKED_ROAD"

        expected_mid_lng, expected_mid_lat = _polyline_midpoint(
            _oriented_edge_coords(canonical_graph, "B15", "B16")
        )
        assert seg.midpoint_lng == pytest.approx(expected_mid_lng)
        assert seg.midpoint_lat == pytest.approx(expected_mid_lat)

        node_verdict = validate_baseline_path(
            ai_path=["B15", "B16", "B27"],
            ai_claimed_time=10,
            start_node="B15",
            target_node="B27",
            blocked_edges=[],
            blocked_nodes=["B16"],
            true_optimal_time=18,
        )
        assert node_verdict["is_optimal"] is False
        assert "CROSSED_BLOCKED_ROAD" in node_verdict["violations"]
        assert len(node_verdict["violation_segments"]) == 2
        assert all(s.midpoint_lng is not None and s.midpoint_lat is not None for s in node_verdict["violation_segments"])

    def test_catches_math_error_suboptimal_and_unreachable_target(self, canonical_graph):
        hybrid = compute_hybrid_route("B01", "B27", "ambulance", [])
        math_verdict = validate_baseline_path(
            ai_path=hybrid.route,
            ai_claimed_time=hybrid.total_time_mins + 12,
            start_node="B01",
            target_node="B27",
            blocked_edges=[],
            blocked_nodes=[],
            true_optimal_time=hybrid.total_time_mins,
        )
        assert math_verdict["actual_time_mins"] == hybrid.total_time_mins
        assert "MATH_ERROR" in math_verdict["violations"]

        # Deliberately suboptimal longer route from B01 to B27 via North/East
        detour_path = ["B01", "B02", "B03", "B10", "B11", "B13", "B28", "B27"]
        detour_time = sum(
            int(canonical_graph[u][v]["weight"]) for u, v in _consecutive_pairs(detour_path)
        )
        delta = detour_time - hybrid.total_time_mins
        assert delta > 0

        sub_verdict = validate_baseline_path(
            ai_path=detour_path,
            ai_claimed_time=detour_time,
            start_node="B01",
            target_node="B27",
            blocked_edges=[],
            blocked_nodes=[],
            true_optimal_time=hybrid.total_time_mins,
        )
        assert sub_verdict["is_optimal"] is False
        assert sub_verdict["violations"] == [f"SUBOPTIMAL (+{delta} mins)"]

        # Unreachable target detection
        isolated_verdict = validate_baseline_path(
            ai_path=detour_path[:-1],
            ai_claimed_time=10,
            start_node="B01",
            target_node="B28",
            blocked_edges=[],
            blocked_nodes=[],
            true_optimal_time=None,
        )
        assert isolated_verdict["is_optimal"] is False
        assert "IGNORED_UNREACHABLE_TARGET" in isolated_verdict["violations"]
