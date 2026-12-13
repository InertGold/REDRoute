from __future__ import annotations

from contextlib import asynccontextmanager
import json
from typing import Callable, TypeVar

from fastapi import FastAPI, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
import openai
from pydantic import ValidationError

from agnes_client import extract_disaster_intel, run_baseline_comparison
from config import AGNES_MODEL, CORS_ORIGINS
from database import init_db, insert_log, list_logs
from grid_config import get_graph_definition
from key_store import delete_custom_key, get_key_status, save_custom_key
from routing_engine import compute_hybrid_route
from schemas import (
    AuditLogCreate,
    AuditLogRecord,
    BaselineRouteRequest,
    BaselineRouteResponse,
    ExtractedIntelResponse,
    GraphDefinitionResponse,
    IntelReportRequest,
    KeyStatusResponse,
    RouteRequest,
    RouteResponse,
    SaveKeyRequest,
)

T = TypeVar("T")


@asynccontextmanager
async def lifespan(_: FastAPI):
    """Initialize SQLite audit log schema on application startup."""
    init_db()
    yield


app = FastAPI(title="RED Route API", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _error_envelope(
    status_code: int,
    error_code: str,
    message: str,
    retries_attempted: int = 0,
) -> JSONResponse:
    """Build a consistent flat error JSON response unlocking Manual Entry Fallback."""
    return JSONResponse(
        status_code=status_code,
        content={
            "error_code": error_code,
            "message": message,
            "retries_attempted": int(retries_attempted),
            "manual_fallback_available": True,
        },
    )


def _execute_agnes_call(fn: Callable[[], T]) -> T | JSONResponse:
    """Invoke an Agnes-backed function and map expected failures to clean error envelopes."""
    try:
        return fn()
    except (json.JSONDecodeError, ValidationError) as exc:
        telemetry = getattr(exc, "telemetry", None)
        retries = getattr(telemetry, "retries_attempted", 0) if telemetry else 0
        return _error_envelope(
            status_code=502,
            error_code="LLM_PARSE_ERROR",
            message="Agnes returned malformed JSON. Manual Entry Fallback unlocked.",
            retries_attempted=retries,
        )
    except ValueError as exc:
        if str(exc) == "NO_API_KEY":
            return _error_envelope(
                status_code=400,
                error_code="NO_API_KEY",
                message="No Agnes API key configured. Add one in Settings or backend/.env.",
                retries_attempted=0,
            )
        raise
    except openai.RateLimitError as exc:
        return _error_envelope(
            status_code=429,
            error_code="AGNES_RATE_LIMIT",
            message="Agnes API rate limit reached after bounded retries. Manual Entry Fallback unlocked.",
            retries_attempted=getattr(exc, "retries_attempted", 0),
        )
    except (
        openai.APITimeoutError,
        openai.APIConnectionError,
        openai.InternalServerError,
    ) as exc:
        return _error_envelope(
            status_code=503,
            error_code="AGNES_UNAVAILABLE",
            message="Agnes API failed after bounded retries. Manual Entry Fallback unlocked.",
            retries_attempted=getattr(exc, "retries_attempted", 0),
        )


@app.get("/api/health")
def health_check() -> dict[str, object]:
    """Return service liveness, configured Agnes model ID, and key presence."""
    status = get_key_status()
    return {
        "status": "ok",
        "model": AGNES_MODEL,
        "key_configured": status.has_key,
    }


@app.get("/api/graph", response_model=GraphDefinitionResponse)
def get_graph() -> GraphDefinitionResponse:
    """Return the canonical Bengaluru arterial road graph, coordinates, and landmark aliases."""
    return get_graph_definition()


@app.post("/api/extract", response_model=ExtractedIntelResponse)
def extract_intel(req: IntelReportRequest):
    """Extract structured disaster intel with verbatim provenance quotes via Agnes."""
    return _execute_agnes_call(
        lambda: extract_disaster_intel(
            req.transcript,
            simulate_error=req.simulate_error,
        )
    )


@app.post("/api/route", response_model=RouteResponse)
def compute_route(req: RouteRequest) -> RouteResponse:
    """Compute a deterministic vehicle-aware shortest route via NetworkX Dijkstra."""
    return compute_hybrid_route(
        start_raw=req.start_node,
        target_raw=req.target_node,
        asset_type=req.asset_type,
        hazards=req.hazards,
    )


@app.post("/api/route/baseline", response_model=BaselineRouteResponse)
def compute_baseline_route(req: BaselineRouteRequest):
    """Run on-demand AI-only baseline routing and validate against deterministic truth."""
    return _execute_agnes_call(lambda: run_baseline_comparison(req))


@app.get("/api/logs", response_model=list[AuditLogRecord])
def get_audit_logs(
    limit: int = Query(default=50, ge=1, le=200),
) -> list[AuditLogRecord]:
    """Return persisted SQLite mission audit log entries ordered newest-first."""
    return list_logs(limit=limit)


@app.post("/api/logs", response_model=AuditLogRecord)
def create_audit_log(log: AuditLogCreate) -> AuditLogRecord:
    """Persist one mission audit log record into SQLite."""
    return insert_log(log)


@app.get("/api/settings/key-status", response_model=KeyStatusResponse)
def get_settings_key_status() -> KeyStatusResponse:
    """Return non-sensitive API key configuration status and masked hint."""
    return get_key_status()


@app.post("/api/settings/key", response_model=KeyStatusResponse)
def save_settings_key(req: SaveKeyRequest):
    """Persist a custom Agnes API key override server-side without echoing it."""
    try:
        return save_custom_key(req.api_key)
    except ValueError as exc:
        return JSONResponse(
            status_code=400,
            content={
                "error_code": "INVALID_API_KEY",
                "message": str(exc),
            },
        )


@app.delete("/api/settings/key", response_model=KeyStatusResponse)
def delete_settings_key() -> KeyStatusResponse:
    """Delete any saved custom key override and revert to .env default."""
    return delete_custom_key()
