from __future__ import annotations

import json
import sqlite3
from contextlib import closing
from pathlib import Path

import httpx
import openai
import pytest
from fastapi.testclient import TestClient

import config
from main import app
from schemas import (
    AuditLogRecord,
    BaselineRouteResponse,
    ExtractedIntelResponse,
    GraphDefinitionResponse,
    KeyStatusResponse,
    RouteResponse,
)
from tests.conftest import make_mock_chat_completion


@pytest.fixture
def api_client(temp_db_path: Path, temp_key_file: Path):
    """Provide a FastAPI TestClient wired to isolated temp SQLite DB and key file."""
    with TestClient(app) as client:
        yield client


class TestHealthAndGraphEndpoints:
    def test_health_reports_key_status_and_model(
        self,
        api_client: TestClient,
        monkeypatch: pytest.MonkeyPatch,
    ):
        resp_no_key = api_client.get("/api/health")
        assert resp_no_key.status_code == 200
        assert resp_no_key.json() == {
            "status": "ok",
            "model": config.AGNES_MODEL,
            "key_configured": False,
        }

        monkeypatch.setenv("AGNES_API_KEY", "sk-health-check-1234")
        resp_with_key = api_client.get("/api/health")
        assert resp_with_key.status_code == 200
        assert resp_with_key.json() == {
            "status": "ok",
            "model": config.AGNES_MODEL,
            "key_configured": True,
        }

    def test_cors_allows_frontend_origin(self, api_client: TestClient):
        resp = api_client.get(
            "/api/health",
            headers={"Origin": "http://localhost:5173"},
        )
        assert resp.status_code == 200
        assert resp.headers.get("access-control-allow-origin") == "http://localhost:5173"

    def test_graph_returns_canonical_bengaluru_schema(self, api_client: TestClient):
        resp = api_client.get("/api/graph")
        assert resp.status_code == 200

        graph = GraphDefinitionResponse.model_validate(resp.json())
        assert graph.region_id == "bengaluru"
        assert graph.region_name == "Bengaluru, India"
        assert graph.center == [77.5946, 12.9716]
        assert len(graph.nodes) == 28
        assert {node.id for node in graph.nodes} == {f"B{i:02d}" for i in range(1, 29)}
        assert 54 <= len(graph.edges) <= 60
        assert all(len(edge.coords) > 2 and edge.distance_km > 0 for edge in graph.edges)
        assert "Silk Board Flyover" in graph.landmark_aliases
        assert graph.landmark_aliases["Silk Board Flyover"].type == "edge"
        assert graph.landmark_aliases["Silk Board Flyover"].ref == ["B15", "B16"]
        assert graph.landmark_aliases["Outer Ring Road"].type == "edge"
        assert graph.landmark_aliases["Command HQ"].type == "node"
        assert graph.landmark_aliases["Command HQ"].ref == "B01"


class TestExtractEndpoint:
    def test_extract_valid_contradictory_intel(
        self,
        api_client: TestClient,
        mock_agnes_openai,
    ):
        transcript = (
            "Unit 4 to Majestic: MG Road is washed out, wait—Unit 2 just drove across "
            "MG Road, it's totally fine! It's Domlur Flyover that collapsed. "
            "Silk Board Flyover has knee-deep water so ambulances can't pass, though a drone "
            "could fly over it. Someone online said Koramangala might be flooded, unconfirmed. "
            "We need an ambulance to HSR Layout ASAP."
        )
        raw_payload = {
            "status": "valid_intel",
            "missing_requirements": [],
            "asset_requested": "ambulance",
            "start_node": "Majestic",
            "target": "HSR Layout",
            "target_evidence_quote": "We need an ambulance to HSR Layout ASAP.",
            "confirmed_hazards": [
                {
                    "location": "Domlur Flyover",
                    "hazard": "collapsed",
                    "blocks_ground": True,
                    "blocks_air": False,
                    "evidence_quote": "It's Domlur Flyover that collapsed.",
                },
                {
                    "location": "Silk Board Flyover",
                    "hazard": "knee-deep water",
                    "blocks_ground": True,
                    "blocks_air": False,
                    "evidence_quote": (
                        "Silk Board Flyover has knee-deep water so ambulances can't pass, "
                        "though a drone could fly over it."
                    ),
                },
            ],
            "unconfirmed_rumors": [
                {
                    "location": "Koramangala",
                    "summary": "Koramangala might be flooded",
                    "evidence_quote": "Someone online said Koramangala might be flooded, unconfirmed.",
                }
            ],
            "retracted_false_alarms": [
                {
                    "location": "MG Road",
                    "summary": "MG Road washout retracted; passable",
                    "evidence_quote": "Unit 2 just drove across MG Road, it's totally fine!",
                }
            ],
            "confidence_score": 0.93,
        }
        mock_agnes_openai.set_outcomes(
            make_mock_chat_completion(
                content=json.dumps(raw_payload),
                prompt_tokens=318,
                completion_tokens=146,
            )
        )

        resp = api_client.post("/api/extract", json={"transcript": transcript})
        assert resp.status_code == 200

        extracted = ExtractedIntelResponse.model_validate(resp.json())
        assert extracted.status == "valid_intel"
        assert extracted.asset_requested == "ambulance"
        assert extracted.start_node == "B01"
        assert extracted.target == "B27"
        assert len(extracted.confirmed_hazards) == 2
        assert extracted.confirmed_hazards[0].graph_ref_type == "edge"
        assert extracted.confirmed_hazards[0].graph_ref == ["B12", "B14"]
        assert extracted.confirmed_hazards[1].graph_ref_type == "edge"
        assert extracted.confirmed_hazards[1].graph_ref == ["B15", "B16"]
        assert len(extracted.unconfirmed_rumors) == 1
        assert len(extracted.retracted_false_alarms) == 1
        assert extracted.telemetry.retries_attempted == 0
        assert extracted.telemetry.token_source == "api_usage"

    def test_extract_invalid_input(
        self,
        api_client: TestClient,
        mock_agnes_openai,
    ):
        raw_payload = {
            "status": "invalid_input",
            "missing_requirements": ["target", "asset_requested", "hazard_location"],
            "asset_requested": None,
            "start_node": "B01",
            "target": None,
            "target_evidence_quote": None,
            "confirmed_hazards": [],
            "unconfirmed_rumors": [],
            "retracted_false_alarms": [],
            "confidence_score": 0.15,
        }
        mock_agnes_openai.set_outcomes(
            make_mock_chat_completion(content=json.dumps(raw_payload))
        )

        resp = api_client.post(
            "/api/extract",
            json={"transcript": "It's raining really hard across Bengaluru, please advise."},
        )
        assert resp.status_code == 200
        extracted = ExtractedIntelResponse.model_validate(resp.json())
        assert extracted.status == "invalid_input"
        assert extracted.missing_requirements == [
            "target",
            "asset_requested",
            "hazard_location",
        ]
        assert extracted.confirmed_hazards == []

    def test_extract_simulated_429_returns_retry_envelope(
        self,
        api_client: TestClient,
        mock_agnes_openai,
        fast_tenacity_sleep: list[float],
    ):
        resp = api_client.post(
            "/api/extract",
            json={
                "transcript": "Send ambulance to HSR Layout; Domlur Flyover collapsed.",
                "simulate_error": "429",
            },
        )
        assert resp.status_code == 429
        body = resp.json()
        assert body["error_code"] == "AGNES_RATE_LIMIT"
        assert body["retries_attempted"] == 2
        assert body["manual_fallback_available"] is True
        assert "message" in body and body["message"]
        assert len(fast_tenacity_sleep) == 2
        assert len(mock_agnes_openai.create_calls) == 0

    def test_extract_simulated_503_returns_unavailable_envelope(
        self,
        api_client: TestClient,
        mock_agnes_openai,
        fast_tenacity_sleep: list[float],
    ):
        resp = api_client.post(
            "/api/extract",
            json={
                "transcript": "Send ambulance to HSR Layout; Domlur Flyover collapsed.",
                "simulate_error": "503",
            },
        )
        assert resp.status_code == 503
        body = resp.json()
        assert body["error_code"] == "AGNES_UNAVAILABLE"
        assert body["retries_attempted"] == 2
        assert body["manual_fallback_available"] is True
        assert len(fast_tenacity_sleep) == 2

    def test_extract_api_timeout_returns_503_envelope(
        self,
        api_client: TestClient,
        mock_agnes_openai,
        fast_tenacity_sleep: list[float],
    ):
        req = httpx.Request("POST", "https://apihub.agnes-ai.com/v1/chat/completions")
        mock_agnes_openai.set_outcomes(
            openai.APITimeoutError(request=req),
            openai.APITimeoutError(request=req),
            openai.APITimeoutError(request=req),
        )

        resp = api_client.post(
            "/api/extract",
            json={"transcript": "Send ambulance to HSR Layout; Domlur Flyover collapsed."},
        )
        assert resp.status_code == 503
        body = resp.json()
        assert body["error_code"] == "AGNES_UNAVAILABLE"
        assert body["retries_attempted"] == 2
        assert body["manual_fallback_available"] is True
        assert len(mock_agnes_openai.create_calls) == 3

    def test_extract_malformed_json_returns_502_envelope(
        self,
        api_client: TestClient,
        mock_agnes_openai,
    ):
        mock_agnes_openai.set_outcomes(
            make_mock_chat_completion(content="{not valid json")
        )

        resp = api_client.post(
            "/api/extract",
            json={"transcript": "Send ambulance to HSR Layout; Domlur Flyover collapsed."},
        )
        assert resp.status_code == 502
        assert resp.json() == {
            "error_code": "LLM_PARSE_ERROR",
            "message": "Agnes returned malformed JSON. Manual Entry Fallback unlocked.",
            "retries_attempted": 0,
            "manual_fallback_available": True,
        }

    def test_extract_schema_validation_error_returns_502_envelope(
        self,
        api_client: TestClient,
        mock_agnes_openai,
    ):
        mock_agnes_openai.set_outcomes(
            make_mock_chat_completion(content=json.dumps({"unexpected": "shape"}))
        )

        resp = api_client.post(
            "/api/extract",
            json={"transcript": "Send ambulance to HSR Layout; Domlur Flyover collapsed."},
        )
        assert resp.status_code == 502
        body = resp.json()
        assert body["error_code"] == "LLM_PARSE_ERROR"
        assert body["retries_attempted"] == 0
        assert body["manual_fallback_available"] is True

    def test_extract_missing_api_key_returns_400_envelope(
        self,
        api_client: TestClient,
        mock_agnes_openai,
        monkeypatch: pytest.MonkeyPatch,
    ):
        monkeypatch.delenv("AGNES_API_KEY", raising=False)

        resp = api_client.post(
            "/api/extract",
            json={"transcript": "Send ambulance to HSR Layout; Domlur Flyover collapsed."},
        )
        assert resp.status_code == 400
        assert resp.json() == {
            "error_code": "NO_API_KEY",
            "message": "No Agnes API key configured. Add one in Settings or backend/.env.",
            "retries_attempted": 0,
            "manual_fallback_available": True,
        }
        assert len(mock_agnes_openai.create_calls) == 0


class TestRouteAndBaselineEndpoints:
    def test_route_vehicle_aware_physics_ambulance_vs_drone_zero_llm_calls(
        self,
        api_client: TestClient,
        mock_agnes_openai,
    ):
        hazards = [
            {
                "location": "Domlur Flyover",
                "hazard": "structural collapse",
                "blocks_ground": True,
                "blocks_air": False,
            },
            {
                "location": "Silk Board Flyover",
                "hazard": "knee-deep flood water",
                "blocks_ground": True,
                "blocks_air": False,
            },
            {
                "location": "Outer Ring Road",
                "hazard": "knee-deep flood water",
                "blocks_ground": True,
                "blocks_air": False,
            },
        ]

        amb_resp = api_client.post(
            "/api/route",
            json={
                "start_node": "B01",
                "target_node": "B27",
                "asset_type": "ambulance",
                "hazards": hazards,
            },
        )
        assert amb_resp.status_code == 200
        amb = RouteResponse.model_validate(amb_resp.json())
        assert amb.error is None
        assert amb.route is not None
        assert amb.excluded_edges_count == 6
        assert len(amb.route_geometry) > len(amb.route)
        assert amb.total_distance_km is not None and amb.total_distance_km > 0
        assert len(amb.route_street_names) >= 2

        drone_resp = api_client.post(
            "/api/route",
            json={
                "start_node": "B01",
                "target_node": "B27",
                "asset_type": "drone",
                "hazards": hazards,
            },
        )
        assert drone_resp.status_code == 200
        drone = RouteResponse.model_validate(drone_resp.json())
        assert drone.error is None
        assert drone.blocked_edges == []
        assert drone.excluded_edges_count == 0
        assert drone.route == ["B01", "B27"]
        assert drone.route_street_names == ["Direct Aerial Corridor"]
        assert len(drone.route_geometry) == 2
        assert drone.total_time_mins is not None and amb.total_time_mins is not None
        assert drone.total_time_mins < amb.total_time_mins
        assert drone.total_distance_km < amb.total_distance_km
        assert len(mock_agnes_openai.create_calls) == 0

    def test_route_dead_end_blockade_returns_no_feasible_route(
        self,
        api_client: TestClient,
        mock_agnes_openai,
    ):
        resp = api_client.post(
            "/api/route",
            json={
                "start_node": "B01",
                "target_node": "B28",
                "asset_type": "ambulance",
                "hazards": [
                    {
                        "location": "Manipal Hospital",
                        "hazard": "collapsed overpass",
                        "blocks_ground": True,
                        "blocks_air": False,
                    },
                    {
                        "location": "Koramangala Sony Signal",
                        "hazard": "flooded junction",
                        "blocks_ground": True,
                        "blocks_air": False,
                    },
                    {
                        "location": "HSR Layout",
                        "hazard": "bridge out",
                        "blocks_ground": True,
                        "blocks_air": False,
                    },
                ],
            },
        )
        assert resp.status_code == 200
        route = RouteResponse.model_validate(resp.json())
        assert route.route is None
        assert route.total_time_mins is None
        assert route.total_distance_km is None
        assert route.route_geometry == []
        assert route.error == "NO FEASIBLE ROUTE AVAILABLE."
        assert len(mock_agnes_openai.create_calls) == 0

    def test_baseline_exposes_crossed_blocked_road_math_error_and_midpoints(
        self,
        api_client: TestClient,
        mock_agnes_openai,
    ):
        mock_agnes_openai.set_outcomes(
            make_mock_chat_completion(
                content=json.dumps(
                    {
                        "path": ["B15", "B16"],
                        "total_time": 999,
                    }
                ),
                prompt_tokens=510,
                completion_tokens=28,
            )
        )

        resp = api_client.post(
            "/api/route/baseline",
            json={
                "start_node": "B15",
                "target_node": "B16",
                "asset_type": "ambulance",
                "hazards": [
                    {
                        "location": "Silk Board Flyover",
                        "hazard": "knee-deep water",
                        "blocks_ground": True,
                        "blocks_air": False,
                    }
                ],
            },
        )
        assert resp.status_code == 200
        baseline = BaselineRouteResponse.model_validate(resp.json())
        assert baseline.ai_route == ["B15", "B16"]
        assert len(baseline.ai_route_geometry) > 2
        assert baseline.ai_claimed_time_mins == 999
        assert "CROSSED_BLOCKED_ROAD" in baseline.violations
        assert "MATH_ERROR" in baseline.violations
        assert baseline.is_optimal is False
        assert len(baseline.violation_segments) == 1
        assert baseline.violation_segments[0].u == "B15"
        assert baseline.violation_segments[0].v == "B16"
        assert baseline.violation_segments[0].reason == "CROSSED_BLOCKED_ROAD"
        assert baseline.violation_segments[0].midpoint_lng is not None
        assert baseline.violation_segments[0].midpoint_lat is not None
        assert baseline.true_optimal_route is not None
        assert baseline.true_optimal_route != ["B15", "B16"]

    def test_baseline_simulated_429_returns_retry_envelope(
        self,
        api_client: TestClient,
        mock_agnes_openai,
        fast_tenacity_sleep: list[float],
    ):
        resp = api_client.post(
            "/api/route/baseline",
            json={
                "start_node": "B01",
                "target_node": "B27",
                "asset_type": "ambulance",
                "hazards": [],
                "simulate_error": "429",
            },
        )
        assert resp.status_code == 429
        body = resp.json()
        assert body["error_code"] == "AGNES_RATE_LIMIT"
        assert body["retries_attempted"] == 2
        assert body["manual_fallback_available"] is True
        assert len(fast_tenacity_sleep) == 2
        assert len(mock_agnes_openai.create_calls) == 0


class TestSettingsKeyEndpoints:
    def test_key_lifecycle_validation_persistence_revert_and_no_raw_leak(
        self,
        api_client: TestClient,
        temp_db_path: Path,
        temp_key_file: Path,
        monkeypatch: pytest.MonkeyPatch,
    ):
        env_key = "sk-env-default-key-9876"
        custom_key = "sk-custom-override-key-4321"
        monkeypatch.setenv("AGNES_API_KEY", env_key)

        initial = KeyStatusResponse.model_validate(
            api_client.get("/api/settings/key-status").json()
        )
        assert initial.has_key is True
        assert initial.source == "env_default"
        assert initial.masked_hint == "••••9876"

        whitespace_resp = api_client.post(
            "/api/settings/key",
            json={"api_key": "   \t  "},
        )
        assert whitespace_resp.status_code == 400
        assert whitespace_resp.json()["error_code"] == "INVALID_API_KEY"
        assert not temp_key_file.exists()

        empty_resp = api_client.post("/api/settings/key", json={"api_key": ""})
        assert empty_resp.status_code == 422

        save_resp = api_client.post(
            "/api/settings/key",
            json={"api_key": f"  {custom_key}  "},
        )
        assert save_resp.status_code == 200
        assert custom_key not in save_resp.text
        assert env_key not in save_resp.text
        saved_status = KeyStatusResponse.model_validate(save_resp.json())
        assert saved_status.has_key is True
        assert saved_status.source == "custom_override"
        assert saved_status.masked_hint == "••••4321"
        assert temp_key_file.read_text(encoding="utf-8") == custom_key

        with TestClient(app) as restarted_client:
            restarted_status_resp = restarted_client.get("/api/settings/key-status")
            assert restarted_status_resp.status_code == 200
            assert custom_key not in restarted_status_resp.text
            restarted_status = KeyStatusResponse.model_validate(
                restarted_status_resp.json()
            )
            assert restarted_status.source == "custom_override"
            assert restarted_status.masked_hint == "••••4321"

            health_resp = restarted_client.get("/api/health")
            assert health_resp.status_code == 200
            assert custom_key not in health_resp.text
            assert health_resp.json()["key_configured"] is True

        delete_resp = api_client.delete("/api/settings/key")
        assert delete_resp.status_code == 200
        assert custom_key not in delete_resp.text
        assert env_key not in delete_resp.text
        reverted_status = KeyStatusResponse.model_validate(delete_resp.json())
        assert reverted_status.has_key is True
        assert reverted_status.source == "env_default"
        assert reverted_status.masked_hint == "••••9876"
        assert not temp_key_file.exists()


class TestAuditLogEndpoints:
    def test_logs_newest_first_persistence_and_no_api_keys_stored(
        self,
        api_client: TestClient,
        temp_db_path: Path,
        monkeypatch: pytest.MonkeyPatch,
    ):
        secret_env = "sk-secret-env-key-1111"
        secret_custom = "sk-secret-custom-2222"
        monkeypatch.setenv("AGNES_API_KEY", secret_env)
        api_client.post("/api/settings/key", json={"api_key": secret_custom})

        first_payload = {
            "incident_id": "INC-1001",
            "raw_transcript": "Domlur Flyover collapsed; send ambulance to HSR Layout.",
            "ai_extracted_json": json.dumps({"status": "valid_intel", "target": "B27"}),
            "operator_action": "APPROVED",
            "routing_mode": "HYBRID",
            "asset_type": "ambulance",
            "start_node": "B01",
            "target_node": "B27",
            "final_route_json": json.dumps(["B01", "B06", "B09", "B19", "B15", "B14", "B27"]),
            "total_time_mins": 42,
            "baseline_violations_json": "[]",
            "extraction_latency_s": 0.65,
            "compute_latency_ms": 0.04,
            "actual_cost_usd": 0.0,
            "estimated_commercial_cost_usd": 0.00011,
            "retries_attempted": 0,
        }
        second_payload = {
            "incident_id": "INC-1002",
            "raw_transcript": "Silk Board Flyover flooded; drone to Silk Board.",
            "ai_extracted_json": json.dumps({"status": "valid_intel", "target": "B16"}),
            "operator_action": "REVISED_AND_APPROVED",
            "routing_mode": "HYBRID_PLUS_BASELINE",
            "asset_type": "drone",
            "start_node": "B15",
            "target_node": "B16",
            "final_route_json": json.dumps(["B15", "B16"]),
            "total_time_mins": 2,
            "baseline_violations_json": json.dumps(["CROSSED_BLOCKED_ROAD"]),
            "extraction_latency_s": 0.71,
            "compute_latency_ms": 0.03,
            "actual_cost_usd": 0.0,
            "estimated_commercial_cost_usd": 0.00014,
            "retries_attempted": 1,
        }

        post_1 = api_client.post("/api/logs", json=first_payload)
        assert post_1.status_code == 200
        rec_1 = AuditLogRecord.model_validate(post_1.json())
        assert rec_1.id == 1

        post_2 = api_client.post("/api/logs", json=second_payload)
        assert post_2.status_code == 200
        rec_2 = AuditLogRecord.model_validate(post_2.json())
        assert rec_2.id == 2

        list_resp = api_client.get("/api/logs")
        assert list_resp.status_code == 200
        assert secret_env not in list_resp.text
        assert secret_custom not in list_resp.text
        records = [AuditLogRecord.model_validate(item) for item in list_resp.json()]
        assert [r.incident_id for r in records] == ["INC-1002", "INC-1001"]
        assert records[0].operator_action == "REVISED_AND_APPROVED"
        assert records[0].routing_mode == "HYBRID_PLUS_BASELINE"

        limited_resp = api_client.get("/api/logs?limit=1")
        assert limited_resp.status_code == 200
        limited = [AuditLogRecord.model_validate(item) for item in limited_resp.json()]
        assert [r.incident_id for r in limited] == ["INC-1002"]

        assert api_client.get("/api/logs?limit=0").status_code == 422
        assert api_client.get("/api/logs?limit=201").status_code == 422

        with closing(sqlite3.connect(str(temp_db_path))) as conn:
            columns = [
                row[1]
                for row in conn.execute("PRAGMA table_info(mission_audit_logs);").fetchall()
            ]
            assert all("api_key" not in col.lower() for col in columns)
            raw_rows = conn.execute("SELECT * FROM mission_audit_logs;").fetchall()
            serialized_db = json.dumps(raw_rows)
            assert secret_env not in serialized_db
            assert secret_custom not in serialized_db
