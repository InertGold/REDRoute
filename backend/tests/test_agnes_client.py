from __future__ import annotations

from contextlib import closing
from datetime import datetime, timezone
import json
import sqlite3
from types import SimpleNamespace

import httpx
import openai
import pytest

import agnes_client
import config
import database
import key_store
from routing_engine import compute_hybrid_route
from schemas import (
    AuditLogCreate,
    BaselineRouteRequest,
    BaselineRouteResponse,
    ExtractedIntelResponse,
    HazardInput,
    KeyStatusResponse,
)
from tests.conftest import make_mock_chat_completion


def _make_openai_rate_limit_error(message: str = "Rate limit exceeded") -> openai.RateLimitError:
    request = httpx.Request("POST", "https://apihub.agnes-ai.com/v1/chat/completions")
    response = httpx.Response(status_code=429, request=request)
    return openai.RateLimitError(
        message=message,
        response=response,
        body={"error": {"message": message}},
    )


class TestAgnesExtraction:
    def test_valid_contradictory_extraction_with_alias_enrichment_and_api_usage(
        self,
        mock_agnes_openai,
        agnes_env_key,
    ):
        transcript = (
            "Unit 4 to Base: Bridge A is washed out, wait—Unit 2 just drove across "
            "Bridge A, it's totally fine! It's Bridge B that collapsed. Sector 12 has "
            "downed power lines and chemical smoke, and Mystery Overpass is blocked by rubble. "
            "Someone on Twitter said Sector 8 might be on fire, unconfirmed. "
            "Send an ambulance to Greenwood Community Center ASAP."
        )
        raw_payload = {
            "status": "valid_intel",
            "missing_requirements": [],
            "asset_requested": "ambulance",
            "start_node": "Command HQ",
            "target": "Greenwood Community Center",
            "target_evidence_quote": "Send an ambulance to Greenwood Community Center ASAP.",
            "confirmed_hazards": [
                {
                    "location": "Bridge B",
                    "hazard": "bridge collapsed",
                    "blocks_ground": True,
                    "blocks_air": False,
                    "evidence_quote": "It's Bridge B that collapsed.",
                },
                {
                    "location": "Sector 12",
                    "hazard": "downed power lines and chemical smoke",
                    "blocks_ground": True,
                    "blocks_air": True,
                    "evidence_quote": "Sector 12 has downed power lines and chemical smoke",
                },
                {
                    "location": "Mystery Overpass",
                    "hazard": "rubble blockage",
                    "blocks_ground": True,
                    "blocks_air": False,
                    "evidence_quote": "Mystery Overpass is blocked by rubble.",
                },
            ],
            "unconfirmed_rumors": [
                {
                    "location": "S8",
                    "summary": "Sector 8 might be on fire",
                    "evidence_quote": "Someone on Twitter said Sector 8 might be on fire, unconfirmed.",
                }
            ],
            "retracted_false_alarms": [
                {
                    "location": "Bridge A",
                    "summary": "Bridge A washout retracted; passable",
                    "evidence_quote": "Unit 2 just drove across Bridge A, it's totally fine!",
                }
            ],
            "confidence_score": 0.94,
        }
        mock_agnes_openai.set_outcomes(
            make_mock_chat_completion(
                content=json.dumps(raw_payload),
                prompt_tokens=318,
                completion_tokens=146,
            )
        )

        result = agnes_client.extract_disaster_intel(transcript)

        assert isinstance(result, ExtractedIntelResponse)
        assert result.incident_id.startswith("INC-")
        assert result.status == "valid_intel"
        assert result.missing_requirements == []
        assert result.asset_requested == "ambulance"
        assert result.start_node == "S1"
        assert result.target == "S19"
        assert result.target_evidence_quote in transcript

        assert len(result.confirmed_hazards) == 3
        edge_h, node_h, unmapped_h = result.confirmed_hazards
        assert edge_h.graph_ref_type == "edge"
        assert edge_h.graph_ref == ["S7", "S12"]
        assert edge_h.evidence_quote in transcript

        assert node_h.graph_ref_type == "node"
        assert node_h.graph_ref == "S12"
        assert node_h.blocks_air is True

        assert unmapped_h.graph_ref_type == "unmapped"
        assert unmapped_h.graph_ref is None

        assert len(result.unconfirmed_rumors) == 1
        assert result.unconfirmed_rumors[0].evidence_quote in transcript
        assert len(result.retracted_false_alarms) == 1
        assert result.retracted_false_alarms[0].evidence_quote in transcript
        assert result.confidence_score == pytest.approx(0.94)

        assert result.telemetry.token_source == "api_usage"
        assert result.telemetry.prompt_tokens == 318
        assert result.telemetry.completion_tokens == 146
        assert result.telemetry.actual_cost_usd == 0.0
        assert result.telemetry.estimated_commercial_cost_usd == pytest.approx(0.000135)
        assert result.telemetry.retries_attempted == 0

        assert len(mock_agnes_openai.init_calls) == 1
        init_kwargs = mock_agnes_openai.init_calls[0]
        assert init_kwargs["api_key"] == agnes_env_key
        assert init_kwargs["base_url"] == config.AGNES_BASE_URL
        assert init_kwargs["timeout"] == config.EXTRACT_TIMEOUT_SECONDS
        assert init_kwargs["max_retries"] == 0

        create_kwargs = mock_agnes_openai.create_calls[0]
        assert create_kwargs["model"] == config.AGNES_MODEL
        assert create_kwargs["temperature"] == config.AGNES_TEMPERATURE
        assert create_kwargs["response_format"] == {"type": "json_object"}
        system_prompt = create_kwargs["messages"][0]["content"]
        assert "Bridge B (S7 <-> S12)" in system_prompt
        assert "Greenwood Community Center -> S19" in system_prompt

    def test_invalid_input_transcript_returns_missing_requirements(self, mock_agnes_openai):
        raw_payload = {
            "status": "invalid_input",
            "missing_requirements": ["target", "asset_requested", "hazard_location"],
            "asset_requested": None,
            "start_node": None,
            "target": None,
            "target_evidence_quote": None,
            "confirmed_hazards": [],
            "unconfirmed_rumors": [],
            "retracted_false_alarms": [],
            "confidence_score": 0.12,
        }
        mock_agnes_openai.set_outcomes(
            make_mock_chat_completion(content=json.dumps(raw_payload))
        )

        result = agnes_client.extract_disaster_intel(
            "It's raining really hard out here, please advise."
        )

        assert result.status == "invalid_input"
        assert result.missing_requirements == ["target", "asset_requested", "hazard_location"]
        assert result.asset_requested is None
        assert result.target is None
        assert result.start_node == "S1"
        assert result.confirmed_hazards == []
        assert result.confidence_score == pytest.approx(0.12)

    def test_usage_none_falls_back_to_local_estimate(self, mock_agnes_openai):
        raw_json = json.dumps(
            {
                "status": "valid_intel",
                "missing_requirements": [],
                "asset_requested": "drone",
                "start_node": "S1",
                "target": "S25",
                "target_evidence_quote": "drone to S25",
                "confirmed_hazards": [],
                "unconfirmed_rumors": [],
                "retracted_false_alarms": [],
                "confidence_score": 0.88,
            }
        )
        mock_agnes_openai.set_outcomes(
            make_mock_chat_completion(content=raw_json, include_usage=False)
        )

        result = agnes_client.extract_disaster_intel("Send drone to S25 immediately.")

        create_kwargs = mock_agnes_openai.create_calls[0]
        sys_len = len(create_kwargs["messages"][0]["content"])
        usr_len = len(create_kwargs["messages"][1]["content"])

        assert result.telemetry.token_source == "local_estimate"
        assert result.telemetry.prompt_tokens == (sys_len + usr_len) // 4
        assert result.telemetry.completion_tokens == len(raw_json) // 4
        assert result.telemetry.actual_cost_usd == 0.0
        assert result.telemetry.estimated_commercial_cost_usd > 0.0

        # Partial usage (None token counts) also falls back cleanly
        partial_resp = SimpleNamespace(
            choices=[SimpleNamespace(message=SimpleNamespace(content=raw_json))],
            usage=SimpleNamespace(prompt_tokens=None, completion_tokens=50),
        )
        mock_agnes_openai.set_outcomes(partial_resp)
        second = agnes_client.extract_disaster_intel("Send drone to S25 immediately.")
        assert second.telemetry.token_source == "local_estimate"


class TestResilienceRetriesAndErrors:
    def test_429_recovers_on_attempt_2_with_exact_retry_count(
        self,
        mock_agnes_openai,
        fast_tenacity_sleep,
    ):
        ok_payload = json.dumps(
            {
                "status": "valid_intel",
                "missing_requirements": [],
                "asset_requested": "truck",
                "start_node": "S1",
                "target": "S19",
                "target_evidence_quote": "truck to S19",
                "confirmed_hazards": [],
                "unconfirmed_rumors": [],
                "retracted_false_alarms": [],
                "confidence_score": 0.9,
            }
        )
        mock_agnes_openai.set_outcomes(
            _make_openai_rate_limit_error("Transient 429"),
            make_mock_chat_completion(content=ok_payload),
        )

        result = agnes_client.extract_disaster_intel("Need supply truck to S19.")

        assert result.status == "valid_intel"
        assert result.asset_requested == "truck"
        assert result.telemetry.retries_attempted == 1
        assert len(mock_agnes_openai.create_calls) == 2
        assert len(fast_tenacity_sleep) == 1

    @pytest.mark.parametrize(
        ("simulate_code", "expected_exc"),
        [
            ("429", openai.RateLimitError),
            ("503", openai.InternalServerError),
        ],
    )
    def test_exhausted_simulated_fault_raises_after_3_attempts(
        self,
        mock_agnes_openai,
        fast_tenacity_sleep,
        simulate_code,
        expected_exc,
    ):
        with pytest.raises(expected_exc) as exc_info:
            agnes_client.extract_disaster_intel(
                "Send ambulance to S19.",
                simulate_error=simulate_code,
            )

        assert exc_info.value.retries_attempted == 2
        assert len(fast_tenacity_sleep) == 2
        assert len(mock_agnes_openai.create_calls) == 0

    def test_exhausted_simulated_fault_on_baseline_raises_with_retries_2(
        self,
        mock_agnes_openai,
        fast_tenacity_sleep,
    ):
        req = BaselineRouteRequest(
            start_node="S1",
            target_node="S19",
            asset_type="ambulance",
            hazards=[],
            simulate_error="429",
        )
        with pytest.raises(openai.RateLimitError) as exc_info:
            agnes_client.run_baseline_comparison(req)

        assert exc_info.value.retries_attempted == 2
        assert len(fast_tenacity_sleep) == 2

    def test_missing_api_key_raises_value_error_without_retries(
        self,
        temp_key_file,
        fast_tenacity_sleep,
    ):
        with pytest.raises(ValueError, match="NO_API_KEY"):
            agnes_client.extract_disaster_intel("Send ambulance to S19.")

        assert len(fast_tenacity_sleep) == 0

    def test_malformed_json_on_extract_raises_json_decode_error(self, mock_agnes_openai):
        mock_agnes_openai.set_outcomes(make_mock_chat_completion(content="{not valid json"))

        with pytest.raises(json.JSONDecodeError):
            agnes_client.extract_disaster_intel("Send ambulance to S19.")

        assert len(mock_agnes_openai.create_calls) == 1


class TestBaselineComparison:
    def test_malformed_json_on_baseline_returns_bad_json_with_optimal_truth(
        self,
        mock_agnes_openai,
    ):
        hazards = [
            HazardInput(
                location="Bridge B",
                hazard="collapsed",
                blocks_ground=True,
                blocks_air=False,
            )
        ]
        expected_hybrid = compute_hybrid_route("S1", "S19", "ambulance", hazards)
        mock_agnes_openai.set_outcomes(
            make_mock_chat_completion(content="{broken-baseline-json", prompt_tokens=520, completion_tokens=19)
        )

        req = BaselineRouteRequest(
            start_node="S1",
            target_node="S19",
            asset_type="ambulance",
            hazards=hazards,
        )
        res = agnes_client.run_baseline_comparison(req)

        assert isinstance(res, BaselineRouteResponse)
        assert res.ai_route is None
        assert res.ai_claimed_time_mins is None
        assert res.actual_time_mins is None
        assert res.violations == ["BAD_JSON"]
        assert res.violation_segments == []
        assert res.is_optimal is False
        assert res.true_optimal_route == expected_hybrid.route
        assert res.true_optimal_time_mins == expected_hybrid.total_time_mins
        assert res.telemetry.prompt_tokens == 520
        assert res.telemetry.completion_tokens == 19
        assert res.telemetry.token_source == "api_usage"

        assert mock_agnes_openai.init_calls[0]["timeout"] == config.BASELINE_TIMEOUT_SECONDS
        assert mock_agnes_openai.init_calls[0]["max_retries"] == 0

    def test_baseline_validates_blocked_crossing_and_math_error(self, mock_agnes_openai):
        hazards = [
            HazardInput(
                location="Highway 9",
                hazard="knee-deep water",
                blocks_ground=True,
                blocks_air=False,
            )
        ]
        expected_hybrid = compute_hybrid_route("S7", "S10", "ambulance", hazards)
        mock_agnes_openai.set_outcomes(
            make_mock_chat_completion(
                content=json.dumps({"path": ["S7", "S8", "S9", "S10"], "total_time": 999}),
                prompt_tokens=510,
                completion_tokens=30,
            )
        )

        req = BaselineRouteRequest(
            start_node="S7",
            target_node="S10",
            asset_type="ambulance",
            hazards=hazards,
        )
        res = agnes_client.run_baseline_comparison(req)

        assert res.ai_route == ["S7", "S8", "S9", "S10"]
        assert res.ai_claimed_time_mins == 999
        assert res.true_optimal_route == expected_hybrid.route
        assert res.true_optimal_time_mins == expected_hybrid.total_time_mins
        assert res.is_optimal is False
        assert "CROSSED_BLOCKED_ROAD" in res.violations
        assert "MATH_ERROR" in res.violations
        assert len(res.violation_segments) == 1
        assert res.violation_segments[0].u == "S8"
        assert res.violation_segments[0].v == "S9"

        user_prompt = mock_agnes_openai.create_calls[0]["messages"][1]["content"]
        assert "S8 <-> S9" in user_prompt


class TestKeyStore:
    def test_key_lifecycle_env_fallback_persistence_and_no_raw_key_leak(
        self,
        temp_key_file,
        monkeypatch,
    ):
        # 1. Missing both override file and env
        assert key_store.get_active_api_key(temp_key_file) == ""
        empty_status = key_store.get_key_status(temp_key_file)
        assert empty_status == KeyStatusResponse(
            has_key=False,
            source="none",
            masked_hint=None,
        )

        # 2. Env fallback
        env_secret = "sk-env-secret-4321"
        monkeypatch.setenv("AGNES_API_KEY", f"  {env_secret}  ")
        assert key_store.get_active_api_key(temp_key_file) == env_secret
        env_status = key_store.get_key_status(temp_key_file)
        assert env_status.has_key is True
        assert env_status.source == "env_default"
        assert env_status.masked_hint == "••••4321"
        assert env_secret not in env_status.model_dump_json()

        # 3. Reject empty / whitespace custom keys
        with pytest.raises(ValueError):
            key_store.save_custom_key("   ", temp_key_file)
        assert not temp_key_file.exists()

        # 4. Save custom key, verify disk persistence and override precedence
        custom_secret = "sk-custom-byok-9876"
        saved_status = key_store.save_custom_key(f"  {custom_secret}  ", temp_key_file)
        assert saved_status.has_key is True
        assert saved_status.source == "custom_override"
        assert saved_status.masked_hint == "••••9876"
        assert custom_secret not in saved_status.model_dump_json()
        assert env_secret not in saved_status.model_dump_json()

        assert temp_key_file.read_text(encoding="utf-8") == custom_secret
        assert key_store.get_active_api_key(temp_key_file) == custom_secret
        reloaded_status = key_store.get_key_status(temp_key_file)
        assert reloaded_status == saved_status

        # 5. Delete custom key -> reverts to env_default, then none when env cleared
        reverted_status = key_store.delete_custom_key(temp_key_file)
        assert not temp_key_file.exists()
        assert reverted_status == env_status
        assert key_store.get_active_api_key(temp_key_file) == env_secret

        monkeypatch.delenv("AGNES_API_KEY", raising=False)
        final_status = key_store.delete_custom_key(temp_key_file)
        assert final_status == KeyStatusResponse(
            has_key=False,
            source="none",
            masked_hint=None,
        )


class TestSQLiteDatabase:
    def test_init_insert_and_newest_first_persistence_across_connections(
        self,
        temp_db_path,
    ):
        with closing(sqlite3.connect(str(temp_db_path))) as conn:
            columns = [
                row[1]
                for row in conn.execute("PRAGMA table_info(mission_audit_logs);").fetchall()
            ]
        assert columns == [
            "id",
            "timestamp",
            "incident_id",
            "raw_transcript",
            "ai_extracted_json",
            "operator_action",
            "routing_mode",
            "asset_type",
            "start_node",
            "target_node",
            "final_route_json",
            "total_time_mins",
            "baseline_violations_json",
            "extraction_latency_s",
            "compute_latency_ms",
            "actual_cost_usd",
            "estimated_commercial_cost_usd",
            "retries_attempted",
        ]

        first = database.insert_log(
            AuditLogCreate(
                incident_id="INC-1001",
                raw_transcript="First report",
                ai_extracted_json='{"status":"invalid_input"}',
                operator_action="INVALID_INPUT",
                routing_mode="HYBRID",
                asset_type=None,
                start_node=None,
                target_node=None,
                final_route_json="null",
                total_time_mins=None,
            ),
            db_path=temp_db_path,
        )
        second = database.insert_log(
            AuditLogCreate(
                incident_id="INC-1002",
                raw_transcript="Second report",
                ai_extracted_json='{"status":"valid_intel"}',
                operator_action="APPROVED",
                routing_mode="HYBRID",
                asset_type="ambulance",
                start_node="S1",
                target_node="S19",
                final_route_json='["S1","S6","S11","S16","S17","S18","S19"]',
                total_time_mins=54,
                extraction_latency_s=0.72,
                compute_latency_ms=0.04,
                actual_cost_usd=0.0,
                estimated_commercial_cost_usd=0.00011,
                retries_attempted=0,
            ),
            db_path=temp_db_path,
        )
        third = database.insert_log(
            AuditLogCreate(
                incident_id="INC-1003",
                raw_transcript="Third report",
                ai_extracted_json='{"status":"valid_intel"}',
                operator_action="REVISED_AND_APPROVED",
                routing_mode="HYBRID_PLUS_BASELINE",
                asset_type="drone",
                start_node="S1",
                target_node="S25",
                final_route_json='["S1","S7","S13","S19","S25"]',
                total_time_mins=48,
                baseline_violations_json='["CROSSED_BLOCKED_ROAD"]',
                extraction_latency_s=0.65,
                compute_latency_ms=0.05,
                actual_cost_usd=0.0,
                estimated_commercial_cost_usd=0.00014,
                retries_attempted=1,
            ),
            db_path=temp_db_path,
        )

        for record in (first, second, third):
            parsed_ts = datetime.fromisoformat(record.timestamp)
            assert parsed_ts.tzinfo == timezone.utc

        logs = database.list_logs(limit=50, db_path=temp_db_path)
        assert [row.incident_id for row in logs] == ["INC-1003", "INC-1002", "INC-1001"]
        assert logs[0].operator_action == "REVISED_AND_APPROVED"
        assert logs[0].retries_attempted == 1
        assert logs[2].total_time_mins is None

        limited = database.list_logs(limit=2, db_path=temp_db_path)
        assert [row.incident_id for row in limited] == ["INC-1003", "INC-1002"]
        assert database.list_logs(limit=0, db_path=temp_db_path) == []
