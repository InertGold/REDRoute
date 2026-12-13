# IMPLEMENTATION_PLAN.md — RED Route

Companion build specification to `PROJECT_BLUEPRINT.md` (v2.1 — Final Locked Spec) for **RED Route** (Team **Laal Rang**, CODERED'26 Track 3 — Agnes AI). Designed for phase-wise prompt generation and atomic execution in Antigravity (`Hydrogen High` / `Hydrogen Extra High`).

---

## 1. Guiding Engineering Principles

1. **Backend-First Build Order:** Build and verify the deterministic 25-node `NetworkX` engine, SQLite audit log, resilient Agnes client, and FastAPI REST contracts via `pytest` before writing a single line of React UI.
2. **Strict Probabilistic vs. Deterministic Isolation:** `agnes-3.0-flash` is strictly limited to unstructured-to-JSON extraction (`POST /api/extract`) and the opt-in comparison baseline (`POST /api/route/baseline`). All canonical graph topology, landmark resolution, vehicle physics, shortest-path math, dead-end detection, and baseline violation checking live in pure, deterministic Python (`grid_config.py` + `routing_engine.py`).
3. **Telemetry, Resilience & Auditability From Line 1:** Every Agnes call wraps `OpenAI(..., max_retries=0, timeout=...)` inside `tenacity` with bounded retries (`stop_after_attempt(3) | stop_after_delay(25)`), captures zero-overhead `response.usage` tokens (with local `len // 4` fallback), computes `retries_attempted = attempt_number - 1`, and supports server-side fault injection (`429`/`503`).
4. **Zero Live LLM Calls in Unit Tests:** All `pytest` suites under `backend/tests/` mock the OpenAI/Agnes SDK client. Live Agnes API traffic is strictly isolated to manual smoke verification and the paced 18-scenario `eval.py` benchmark so unit tests run in <2 seconds and never touch the empirical 12-concurrent-request queue cliff or 17/35 HTTP 429 wall.
5. **Server-Side Credential Hygiene:** API keys exist only in gitignored server-side files (`backend/.env` and `backend/.agnes_key.local`). Keys are never sent to the browser, stored in `localStorage`/`sessionStorage`, printed in server logs, written to `red_route_logs.db`, or exported in `.txt`/`.csv` audit files.
6. **Zero Scope Creep:** Strictly enforce every out-of-scope guardrail in `PROJECT_BLUEPRINT.md` (no Next.js, no Leaflet/Mapbox/`react-flow`, no WebSockets, no backend PDF generation, no vector DB, no automatic baseline execution on every route).

---

## 2. Exact Repository Structure

```text
red-route/
├── .gitignore                               # Ignores .env, backend/.agnes_key.local, *.db, __pycache__, node_modules, dist
├── README.md                                # CODERED'26 reviewable docs: Agnes usage, model map, setup, eval scorecard, failures/retries
├── PROJECT_BLUEPRINT.md                     # Locked v2.1 architecture & requirements specification
├── IMPLEMENTATION_PLAN.md                   # This phased implementation plan
├── backend/
│   ├── .env.example                         # Safe template listing required env vars (no real keys)
│   ├── requirements.txt                     # Pinned runtime & test deps (fastapi, uvicorn, networkx, openai, tenacity, pydantic, python-dotenv, pytest, httpx)
│   ├── config.py                            # All constants: URLs, model ID, timeouts, retries, CORS, cost/manual-baseline parameters, file paths
│   ├── schemas.py                           # All Pydantic v2 request/response/telemetry/audit/settings models
│   ├── grid_config.py                       # Seeded 25-node cyclic weighted graph (GRID_SEED=101), SVG coords, and Landmark Alias Map
│   ├── routing_engine.py                    # Deterministic physics filter, NetworkX Dijkstra, dead-end detector, and AI-Only baseline validator
│   ├── key_store.py                         # Server-side BYOK key resolver (.agnes_key.local -> .env), writer, deleter, and masked hint helper
│   ├── agnes_client.py                      # Agnes 3.0 Flash wrapper: prompts, tenacity retries, timeout, fault injection, usage guard, JSON parser
│   ├── database.py                          # Python stdlib sqlite3 wrapper for red_route_logs.db (init_db, insert_log, list_logs)
│   ├── main.py                              # FastAPI app, CORSMiddleware, and all 10 REST endpoints
│   ├── seed_scenarios.py                    # 18 structured synthetic disaster scenarios + 4 UI quick-load demo presets
│   ├── eval.py                              # Paced offline 18-scenario Hybrid vs. AI-Only benchmark runner outputting JSON & Markdown scorecard
│   └── tests/
│       ├── conftest.py                      # Shared fixtures: temp sqlite DB, temp key file, FastAPI TestClient, mocked Agnes responses
│       ├── test_routing_engine.py           # Deterministic tests: graph topology, alias map, air/ground physics, Dijkstra, dead ends, validator
│       ├── test_agnes_client.py             # Mocked LLM tests: extraction, invalid_input, retries/429/503, fault injection, malformed JSON, usage fallback
│       └── test_api.py                      # FastAPI integration tests across all 10 endpoints including HITL flow, BYOK persistence, and logs
└── frontend/
    ├── package.json                         # React 18, Vite, TypeScript, Tailwind CSS, lucide-react
    ├── tsconfig.json                        # Strict TypeScript compiler configuration
    ├── vite.config.ts                       # Vite dev server bound to port 5173
    ├── tailwind.config.js                   # Tailwind content paths and dark tactical palette extensions
    ├── postcss.config.js                    # PostCSS plugins (tailwindcss, autoprefixer)
    ├── index.html                           # Root HTML shell with RED Route title
    └── src/
        ├── main.tsx                         # React root mount
        ├── index.css                        # Tailwind directives & custom scrollbar/SVG styles
        ├── types.ts                         # Strict TypeScript interfaces mirroring backend/schemas.py 1:1
        ├── api.ts                           # Typed fetch wrapper for all 10 FastAPI endpoints (never sends/stores raw keys locally)
        ├── presets.ts                       # 4 UI quick-load demo scenario presets matching backend/seed_scenarios.py
        ├── utils/
        │   └── exportLogs.ts                # Client-side JS Blob exporter generating .txt and .csv Mission Audit Log downloads
        ├── App.tsx                          # Top-level Commander Dashboard layout, shared state orchestration, and workflow transitions
        └── components/
            ├── HeaderBar.tsx                # Brand header, key status pill, and Settings modal trigger
            ├── SettingsModal.tsx            # Persistent server-side BYOK form (Save/Revert) + Simulate API 429/503 toggle
            ├── ToastBanner.tsx              # Error/retry/invalid-input/dead-end notification strip
            ├── ReportInputPanel.tsx         # Raw transcript textarea, 4 preset buttons, Process button (disabled inflight)
            ├── ProvenanceViewer.tsx         # Raw transcript renderer highlighting verbatim evidence_quote substrings by category
            ├── HitlReviewForm.tsx           # Editable Review & Revise form, rumor/retraction cards, Approve/Recalc/Reject, Manual Fallback
            ├── DisasterGridMap.tsx          # Custom 600x600 SVG 25-node map + Hybrid (blue) & AI-Only (dashed red + red X) overlay + toggle
            ├── TelemetryStrip.tsx           # Live metrics bar: Agnes latency, Py ms, tokens, $0.00 Free / Est. Cost, retries, manual speedup
            └── AuditLogWindow.tsx           # Scrollable SQLite-backed Mission History table with Export .txt / Export .csv buttons
```

---

## 3. Configuration & Environment Contract

### `backend/.env.example`

```dotenv
# Server-side default Agnes AI key (never commit real .env to Git)
AGNES_API_KEY=your_agnes_api_key_here

# Agnes OpenAI-compatible gateway and locked model identifier
AGNES_BASE_URL=[https://apihub.agnes-ai.com/v1](https://apihub.agnes-ai.com/v1)
AGNES_MODEL=agnes-3.0-flash

# Local server binding & CORS
BACKEND_HOST=127.0.0.1
BACKEND_PORT=8000
FRONTEND_ORIGIN=http://localhost:5173
```

### `backend/config.py` Constants

```python
import os
from pathlib import Path
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")

# --- External Agnes API ---
AGNES_BASE_URL: str = os.getenv("AGNES_BASE_URL", "[https://apihub.agnes-ai.com/v1](https://apihub.agnes-ai.com/v1)")
AGNES_MODEL: str = os.getenv("AGNES_MODEL", "agnes-3.0-flash")
AGNES_TEMPERATURE: float = 0.0

# --- Timeouts & Bounded Retries (Empirically Tuned) ---
# 15.0s is >3x worst observed 4.69s burst queue spike; baseline gets 20.0s.
# SDK max_retries MUST be 0 so tenacity is the sole retry controller.
EXTRACT_TIMEOUT_SECONDS: float = 15.0
BASELINE_TIMEOUT_SECONDS: float = 20.0
OPENAI_SDK_MAX_RETRIES: int = 0
TENACITY_MAX_ATTEMPTS: int = 3
TENACITY_MAX_DELAY_SECONDS: float = 25.0
TENACITY_WAIT_MULTIPLIER: float = 1.0
TENACITY_WAIT_MIN_SECONDS: float = 1.0
TENACITY_WAIT_MAX_SECONDS: float = 6.0

# --- Offline Benchmark Pacing (Protects ~12-req Queue Cliff & 17/35 429 Wall) ---
EVAL_PACING_SECONDS: float = 1.25

# --- Canonical 25-Node Synthetic Grid ---
GRID_ROWS: int = 5
GRID_COLS: int = 5
GRID_SEED: int = 101
SVG_SIZE: int = 600
SVG_PADDING: int = 60
SVG_STEP: int = 120  # Produces coordinates 60, 180, 300, 420, 540

# --- Cost & Feasibility Telemetry Reference Constants ---
ACTUAL_TIER_COST_PER_1M_INPUT: float = 0.0
ACTUAL_TIER_COST_PER_1M_OUTPUT: float = 0.0
ESTIMATED_COMMERCIAL_INPUT_PER_1M: float = 0.15
ESTIMATED_COMMERCIAL_OUTPUT_PER_1M: float = 0.60
MANUAL_BASELINE_TIME_SECONDS: int = 180  # Stated assumption: 3 min manual triage + plotting

# --- Server & Local Persistence Paths (All Gitignored) ---
BACKEND_HOST: str = os.getenv("BACKEND_HOST", "127.0.0.1")
BACKEND_PORT: int = int(os.getenv("BACKEND_PORT", "8000"))
CORS_ORIGINS: list[str] = [os.getenv("FRONTEND_ORIGIN", "http://localhost:5173")]
LOCAL_KEY_FILE: Path = BASE_DIR / ".agnes_key.local"
SQLITE_DB_PATH: Path = BASE_DIR / "red_route_logs.db"
```

---

## 4. Core Data Schemas & Contracts

### Pydantic v2 Models (`backend/schemas.py`)

```python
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
```

### Exact LLM JSON Contracts & Fallback Behavior

1. **Agnes Extraction Raw JSON Contract (`POST /api/extract`):**
   ```json
   {
     "status": "valid_intel" | "invalid_input",
     "missing_requirements": ["string"],
     "asset_requested": "ambulance" | "truck" | "drone" | null,
     "start_node": "S1",
     "target": "S19" | null,
     "target_evidence_quote": "exact verbatim substring from transcript" | null,
     "confirmed_hazards": [
       {
         "location": "Bridge B | Highway 9 | S12 | ...",
         "hazard": "short hazard description",
         "blocks_ground": true,
         "blocks_air": false,
         "evidence_quote": "exact verbatim substring from transcript"
       }
     ],
     "unconfirmed_rumors": [
       {"location": "S12", "summary": "...", "evidence_quote": "verbatim substring"}
     ],
     "retracted_false_alarms": [
       {"location": "Bridge A", "summary": "...", "evidence_quote": "verbatim substring"}
     ],
     "confidence_score": 0.92
   }
   ```
   - **Malformed JSON / Schema Failure Fallback:** If `json.loads` or Pydantic validation fails, FastAPI catches `JSONDecodeError` / `ValidationError` and returns HTTP `502` with:
     ```json
     {
       "error_code": "LLM_PARSE_ERROR",
       "message": "Agnes returned malformed JSON. Manual Entry Fallback unlocked.",
       "retries_attempted": 0,
       "manual_fallback_available": true
     }
     ```
   - **Exhausted Retries / 429 / 503 Fallback:** FastAPI returns HTTP `503` (or `429` for rate limit) with:
     ```json
     {
       "error_code": "AGNES_RATE_LIMIT" | "AGNES_UNAVAILABLE",
       "message": "Agnes API failed after bounded retries. Manual Entry Fallback unlocked.",
       "retries_attempted": 2,
       "manual_fallback_available": true
     }
     ```

2. **Agnes AI-Only Baseline Raw JSON Contract (`POST /api/route/baseline`):**
   ```json
   {"path": ["S1", "S2", "...", "S19"], "total_time": 102}
   ```
   - **Malformed Baseline JSON Fallback:** Returns HTTP `200` with `ai_route: null`, `violations: ["BAD_JSON"]`, `is_optimal: false`, and the true optimal `NetworkX` route still populated.

### SQLite Table DDL (`backend/database.py` — `red_route_logs.db`)

```sql
CREATE TABLE IF NOT EXISTS mission_audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    timestamp TEXT NOT NULL,
    incident_id TEXT NOT NULL,
    raw_transcript TEXT NOT NULL,
    ai_extracted_json TEXT NOT NULL,
    operator_action TEXT NOT NULL,
    routing_mode TEXT NOT NULL,
    asset_type TEXT,
    start_node TEXT,
    target_node TEXT,
    final_route_json TEXT NOT NULL,
    total_time_mins INTEGER,
    baseline_violations_json TEXT NOT NULL DEFAULT '[]',
    extraction_latency_s REAL NOT NULL DEFAULT 0.0,
    compute_latency_ms REAL NOT NULL DEFAULT 0.0,
    actual_cost_usd REAL NOT NULL DEFAULT 0.0,
    estimated_commercial_cost_usd REAL NOT NULL DEFAULT 0.0,
    retries_attempted INTEGER NOT NULL DEFAULT 0
);
```

---

## 5. Core Algorithms & Edge-Case Pseudocode

### A. Canonical 25-Node Graph & Alias Resolver (`backend/grid_config.py`)

```python
import random
import networkx as nx
from config import GRID_ROWS, GRID_COLS, GRID_SEED, SVG_PADDING, SVG_STEP

EDGE_LANDMARKS: dict[str, tuple[str, str]] = {
    "bridge a": ("S2", "S7"),
    "bridge b": ("S7", "S12"),
    "highway 4": ("S6", "S7"),
    "highway 9": ("S8", "S9"),
    "underpass": ("S13", "S14"),
    "north causeway": ("S3", "S4"),
    "river crossing": ("S17", "S18"),
    "east bypass": ("S14", "S19"),
}

NODE_LANDMARKS: dict[str, str] = {
    **{f"s{i}": f"S{i}" for i in range(1, 26)},
    **{f"sector {i}": f"S{i}" for i in range(1, 26)},
    "base": "S1",
    "command hq": "S1",
    "greenwood community center": "S19",
    "central hospital": "S25",
}

def build_canonical_graph() -> nx.Graph:
    rng = random.Random(GRID_SEED)
    G = nx.Graph()
    for r in range(GRID_ROWS):
        for c in range(GRID_COLS):
            node_id = f"S{r * GRID_COLS + c + 1}"
            G.add_node(node_id, row=r, col=c, x=SVG_PADDING + c * SVG_STEP, y=SVG_PADDING + r * SVG_STEP)

    for r in range(GRID_ROWS):
        for c in range(GRID_COLS):
            u = f"S{r * GRID_COLS + c + 1}"
            if c < GRID_COLS - 1:
                G.add_edge(u, f"S{r * GRID_COLS + (c + 1) + 1}", weight=rng.randint(4, 18))
            if r < GRID_ROWS - 1:
                G.add_edge(u, f"S{(r + 1) * GRID_COLS + c + 1}", weight=rng.randint(4, 18))
            if r < GRID_ROWS - 1 and c < GRID_COLS - 1 and rng.random() < 0.35:
                G.add_edge(u, f"S{(r + 1) * GRID_COLS + (c + 1) + 1}", weight=rng.randint(6, 20))

    # Ensure every named edge landmark exists on the graph
    edge_to_label = {tuple(sorted(pair)): name.title() for name, pair in EDGE_LANDMARKS.items()}
    for u, v in G.edges():
        G[u][v]["label"] = edge_to_label.get(tuple(sorted((u, v))))
    return G

def resolve_location_alias(raw: str) -> tuple[str, tuple[str, str] | str] | None:
    key = " ".join(raw.strip().lower().split())
    if key in EDGE_LANDMARKS:
        return ("edge", EDGE_LANDMARKS[key])
    if key in NODE_LANDMARKS:
        return ("node", NODE_LANDMARKS[key])
    return None
```

### B. Deterministic Physics Filter, Dijkstra & Baseline Validator (`backend/routing_engine.py`)

```python
import time
import networkx as nx
from grid_config import build_canonical_graph, resolve_location_alias

def compute_hybrid_route(start_raw: str, target_raw: str, asset_type: str, hazards: list) -> dict:
    t0 = time.perf_counter()
    G = build_canonical_graph()

    start_ref = resolve_location_alias(start_raw)
    target_ref = resolve_location_alias(target_raw)
    start_node = start_ref[1] if start_ref and start_ref[0] == "node" else start_raw.upper()
    target_node = target_ref[1] if target_ref and target_ref[0] == "node" else target_raw.upper()

    blocked_edges, blocked_nodes, unmapped = [], [], []
    for h in hazards:
        should_block = (
            (asset_type == "drone" and h.blocks_air)
            or (asset_type in ("ambulance", "truck") and h.blocks_ground)
        )
        if not should_block:
            continue
        ref = resolve_location_alias(h.location)
        if not ref:
            unmapped.append(h.location)
            continue
        if ref[0] == "edge" and G.has_edge(*ref[1]):
            G.remove_edge(*ref[1])
            blocked_edges.append(list(ref[1]))
        elif ref[0] == "node" and G.has_node(ref[1]):
            G.remove_node(ref[1])
            blocked_nodes.append(ref[1])

    try:
        if not G.has_node(start_node) or not G.has_node(target_node):
            raise nx.NetworkXNoPath()
        path = nx.dijkstra_path(G, start_node, target_node, weight="weight")
        total_time = int(nx.dijkstra_path_length(G, start_node, target_node, weight="weight"))
        error = None
    except (nx.NetworkXNoPath, nx.NodeNotFound):
        path, total_time, error = None, None, "NO FEASIBLE ROUTE AVAILABLE."

    return {
        "route": path,
        "total_time_mins": total_time,
        "compute_latency_ms": round((time.perf_counter() - t0) * 1000, 3),
        "blocked_edges": blocked_edges,
        "blocked_nodes": blocked_nodes,
        "unmapped_locations": unmapped,
        "error": error,
    }


def validate_baseline_path(
    ai_path: list[str] | None,
    ai_claimed_time: int | None,
    start_node: str,
    target_node: str,
    blocked_edges: list[list[str]],
    blocked_nodes: list[str],
    true_optimal_time: int | None,
) -> dict:
    base_G = build_canonical_graph()
    blocked_edge_set = {tuple(sorted((u, v))) for u, v in blocked_edges}
    blocked_node_set = set(blocked_nodes)

    violations, violation_segments = [], []
    if not ai_path or len(ai_path) < 2 or ai_path[0] != start_node or ai_path[-1] != target_node:
        violations.append("INVALID_ENDPOINTS_OR_EMPTY")
        return {"actual_time_mins": None, "violations": violations, "violation_segments": [], "is_optimal": False}

    actual_time = 0
    hallucinated = False
    crossed_blocked = False

    for u, v in zip(ai_path, ai_path[1:]):
        if not base_G.has_edge(u, v):
            hallucinated = True
            violation_segments.append({"u": u, "v": v, "reason": "HALLUCINATED_EDGE"})
            continue
        if tuple(sorted((u, v))) in blocked_edge_set or u in blocked_node_set or v in blocked_node_set:
            crossed_blocked = True
            violation_segments.append({"u": u, "v": v, "reason": "CROSSED_BLOCKED_ROAD"})
        actual_time += int(base_G[u][v]["weight"])

    if hallucinated:
        violations.append("HALLUCINATED_EDGE")
    if crossed_blocked:
        violations.append("CROSSED_BLOCKED_ROAD")
    if true_optimal_time is None and not hallucinated and not crossed_blocked:
        violations.append("IGNORED_UNREACHABLE_TARGET")
    if not hallucinated and ai_claimed_time is not None and ai_claimed_time != actual_time:
        violations.append("MATH_ERROR")

    is_optimal = (
        not hallucinated
        and not crossed_blocked
        and true_optimal_time is not None
        and actual_time == true_optimal_time
    )
    if not hallucinated and not crossed_blocked and true_optimal_time is not None and actual_time > true_optimal_time:
        violations.append(f"SUBOPTIMAL (+{actual_time - true_optimal_time} mins)")

    return {
        "actual_time_mins": None if hallucinated else actual_time,
        "violations": violations,
        "violation_segments": violation_segments,
        "is_optimal": is_optimal,
    }
```

### C. Resilient Agnes Client Wrapper (`backend/agnes_client.py`)

```python
import time
import json
import openai
from openai import OpenAI
from tenacity import Retrying, wait_exponential, stop_after_attempt, stop_after_delay, retry_if_exception_type
from config import (
    AGNES_BASE_URL, AGNES_MODEL, AGNES_TEMPERATURE, OPENAI_SDK_MAX_RETRIES,
    TENACITY_MAX_ATTEMPTS, TENACITY_MAX_DELAY_SECONDS, TENACITY_WAIT_MULTIPLIER,
    TENACITY_WAIT_MIN_SECONDS, TENACITY_WAIT_MAX_SECONDS,
    ACTUAL_TIER_COST_PER_1M_INPUT, ACTUAL_TIER_COST_PER_1M_OUTPUT,
    ESTIMATED_COMMERCIAL_INPUT_PER_1M, ESTIMATED_COMMERCIAL_OUTPUT_PER_1M,
)
from key_store import get_active_api_key

RETRYABLE_ERRORS = (
    openai.RateLimitError,
    openai.APITimeoutError,
    openai.APIConnectionError,
    openai.InternalServerError,
)

def _build_client(timeout: float) -> OpenAI:
    key = get_active_api_key()
    if not key:
        raise ValueError("NO_API_KEY")
    return OpenAI(
        api_key=key,
        base_url=AGNES_BASE_URL,
        timeout=timeout,
        max_retries=OPENAI_SDK_MAX_RETRIES,  # Strictly 0
    )

def _maybe_inject_fault(simulate_error: str | None) -> None:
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

def call_agnes_json(system_prompt: str, user_prompt: str, timeout: float, simulate_error: str | None = None) -> tuple[dict, dict]:
    t0 = time.perf_counter()
    attempts = 0
    response = None

    retrying = Retrying(
        retry=retry_if_exception_type(RETRYABLE_ERRORS),
        wait=wait_exponential(
            multiplier=TENACITY_WAIT_MULTIPLIER,
            min=TENACITY_WAIT_MIN_SECONDS,
            max=TENACITY_WAIT_MAX_SECONDS,
        ),
        stop=(stop_after_attempt(TENACITY_MAX_ATTEMPTS) | stop_after_delay(TENACITY_MAX_DELAY_SECONDS)),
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
        # Attach attempts - 1 so FastAPI reports exact retries_attempted in error payload
        exc.retries_attempted = max(0, attempts - 1)
        raise

    raw_text = response.choices[0].message.content or ""
    parsed = json.loads(raw_text)  # Caller catches JSONDecodeError -> 502 LLM_PARSE_ERROR

    # Zero-overhead usage extraction with local fallback
    usage = getattr(response, "usage", None)
    if usage and usage.prompt_tokens is not None and usage.completion_tokens is not None:
        pt, ct, src = int(usage.prompt_tokens), int(usage.completion_tokens), "api_usage"
    else:
        pt = (len(system_prompt) + len(user_prompt)) // 4
        ct = len(raw_text) // 4
        src = "local_estimate"

    telemetry = {
        "extraction_latency_s": round(time.perf_counter() - t0, 3),
        "prompt_tokens": pt,
        "completion_tokens": ct,
        "token_source": src,
        "actual_cost_usd": round(
            (pt * ACTUAL_TIER_COST_PER_1M_INPUT + ct * ACTUAL_TIER_COST_PER_1M_OUTPUT) / 1_000_000, 6
        ),
        "estimated_commercial_cost_usd": round(
            (pt * ESTIMATED_COMMERCIAL_INPUT_PER_1M + ct * ESTIMATED_COMMERCIAL_OUTPUT_PER_1M) / 1_000_000, 6
        ),
        "retries_attempted": max(0, attempts - 1),
    }
    return parsed, telemetry
```

### D. Human-in-the-Loop State Machine (Frontend `App.tsx`)

```text
IDLE
  ├─► [Click Process Report] ──► EXTRACTING (Submit disabled)
  │     ├─► status == "invalid_input" ──► INVALID_INPUT_BLOCKED
  │     │     (Red "More Intel Required" banner; POST /api/logs operator_action="INVALID_INPUT")
  │     ├─► HTTP 429/503/502 Error ──► MANUAL_FALLBACK_READY
  │     │     (Red toast + unlock editable Review form with empty/manual draft; operator_action="API_FALLBACK")
  │     └─► status == "valid_intel" ──► AWAITING_HITL_REVIEW
  │           (Provenance highlighted; editable Review & Revise form populated; route NOT computed yet)
  │
  └─► From AWAITING_HITL_REVIEW / MANUAL_FALLBACK_READY:
        ├─► [Click Reject] ──► IDLE (POST /api/logs operator_action="REJECTED"; clear draft)
        ├─► [Edit any field] ──► marks isEdited = true
        └─► [Click Approve & Calculate Route] ──► ROUTED_HYBRID
              (POST /api/route -> Solid Blue path or NO FEASIBLE ROUTE AVAILABLE;
               POST /api/logs operator_action = isEdited ? "REVISED_AND_APPROVED" : "APPROVED")
              ├─► [Change asset/hazards & Click Recalculate] ──► re-runs POST /api/route (clears stale baseline overlay)
              └─► [Flip Baseline Toggle ON] ──► ROUTED_WITH_BASELINE_OVERLAY
                    (On-demand POST /api/route/baseline -> overlays Dashed Red/Orange AI path + red X badges;
                     updates log with HYBRID_PLUS_BASELINE & baseline_violations_json)
```

### E. On-Demand Baseline Comparison Runner (`POST /api/route/baseline` & `eval.py`)

```python
def run_baseline_comparison(req: BaselineRouteRequest) -> BaselineRouteResponse:
    # 1. Compute deterministic ground truth first (0.04 ms)
    hybrid = compute_hybrid_route(req.start_node, req.target_node, req.asset_type, req.hazards)

    # 2. Serialize canonical 25-node weighted edges + active blocked edges/nodes into prompt
    G = build_canonical_graph()
    edge_lines = [f"{u} <-> {v}: {d['weight']} mins" for u, v, d in G.edges(data=True)]
    blocked_edge_lines = [f"{u} <-> {v}" for u, v in hybrid["blocked_edges"]]
    blocked_node_lines = hybrid["blocked_nodes"]

    # 3. Call Agnes 3.0 Flash directly (timeout=20.0, temperature=0.0, JSON mode)
    ai_t0 = time.perf_counter()
    parsed, telemetry = call_agnes_json(
        system_prompt=BASELINE_SYSTEM_PROMPT,
        user_prompt=format_baseline_prompt(req.start_node, req.target_node, edge_lines, blocked_edge_lines, blocked_node_lines),
        timeout=BASELINE_TIMEOUT_SECONDS,
        simulate_error=req.simulate_error,
    )
    ai_ms = round((time.perf_counter() - ai_t0) * 1000, 2)

    # 4. Validate AI path deterministically against ground truth
    ai_path = parsed.get("path") if isinstance(parsed, dict) else None
    ai_claimed = parsed.get("total_time") if isinstance(parsed, dict) else None
    verdict = validate_baseline_path(
        ai_path=ai_path,
        ai_claimed_time=ai_claimed,
        start_node=req.start_node,
        target_node=req.target_node,
        blocked_edges=hybrid["blocked_edges"],
        blocked_nodes=hybrid["blocked_nodes"],
        true_optimal_time=hybrid["total_time_mins"],
    )
    return BaselineRouteResponse(
        ai_route=ai_path,
        ai_claimed_time_mins=ai_claimed,
        actual_time_mins=verdict["actual_time_mins"],
        true_optimal_route=hybrid["route"],
        true_optimal_time_mins=hybrid["total_time_mins"],
        violations=verdict["violations"],
        violation_segments=verdict["violation_segments"],
        is_optimal=verdict["is_optimal"],
        ai_latency_ms=ai_ms,
        py_latency_ms=hybrid["compute_latency_ms"],
        telemetry=telemetry,
    )
```

---

## 6. API Contract

| Endpoint | Method | Request Model | Response Model | Side Effects / Purpose |
| :--- | :--- | :--- | :--- | :--- |
| `/api/health` | `GET` | None | `{"status": "ok", "model": str, "key_configured": bool}` | Liveness check for startup scripts and integration tests. |
| `/api/graph` | `GET` | None | `GraphDefinitionResponse` (`nodes`, `edges`, `landmark_aliases`) | Returns canonical 25-node seeded grid (`S1`–`S25`), weights, SVG coords, and alias map from `grid_config.py`. |
| `/api/extract` | `POST` | `IntelReportRequest` | `ExtractedIntelResponse` | Calls `agnes-3.0-flash` (`timeout=15.0`, `tenacity` retries) to parse chaotic transcript into strict JSON with verbatim `evidence_quote` and telemetry. Supports `simulate_error` (`429`/`503`). |
| `/api/route` | `POST` | `RouteRequest` | `RouteResponse` | Pure deterministic Python (`NetworkX`). Applies vehicle-aware physics filter (`blocks_ground` vs. `blocks_air`), runs Dijkstra, or returns `NO FEASIBLE ROUTE AVAILABLE.`. Zero LLM calls. |
| `/api/route/baseline` | `POST` | `BaselineRouteRequest` | `BaselineRouteResponse` | **On-demand only** (fired when UI Baseline Toggle is flipped ON). Asks `agnes-3.0-flash` (`timeout=20.0`) to route directly on the 25-node grid, then validates violations against exact Dijkstra truth. |
| `/api/logs` | `GET` | Query: `limit=50` | `list[AuditLogRecord]` | Reads persisted Mission Audit Log rows from `red_route_logs.db` (newest first). |
| `/api/logs` | `POST` | `AuditLogCreate` | `AuditLogRecord` | Inserts one mission audit record into SQLite `red_route_logs.db`. Never accepts or stores API keys. |
| `/api/settings/key-status` | `GET` | None | `KeyStatusResponse` | Reports `has_key`, `source` (`custom_override` \| `env_default` \| `none`), and `masked_hint` (`••••XXXX`). Never returns raw key. |
| `/api/settings/key` | `POST` | `SaveKeyRequest` | `KeyStatusResponse` | Writes custom Agnes API key to gitignored `backend/.agnes_key.local` (survives refreshes & backend restarts) and returns updated status. |
| `/api/settings/key` | `DELETE` | None | `KeyStatusResponse` | Deletes `backend/.agnes_key.local` and immediately reverts to `.env` `AGNES_API_KEY`. |

*(Audit Log Export Note: Per `PROJECT_BLUEPRINT.md`, `.txt` and `.csv` downloads are generated strictly client-side in `frontend/src/utils/exportLogs.ts` via native JS Blob download from the `/api/logs` state—no backend PDF generation endpoint.)*

---

## 7. Frontend Architecture & State Map

### Component Tree & Backend Wiring

```text
App.tsx (Owns workflow state machine & API orchestration)
├── HeaderBar.tsx               ──► Displays GET /api/settings/key-status pill + opens SettingsModal
├── SettingsModal.tsx           ──► POST/DELETE /api/settings/key + local simulateError state ("429"|"503"|null)
├── ToastBanner.tsx             ──► Renders retry warnings, 429/503 failovers, invalid_input, and dead-end alerts
├── [Left Pane: Intel & HITL Control]
│   ├── ReportInputPanel.tsx    ──► POST /api/extract (4 presets, raw transcript, disabled while inflight)
│   ├── ProvenanceViewer.tsx    ──► Pure UI: highlights verbatim evidence_quote substrings in raw transcript
│   └── HitlReviewForm.tsx      ──► POST /api/route (editable asset/start/target/hazards, Approve/Recalc/Reject, Manual Fallback)
├── [Right Pane: Tactical Map & Telemetry]
│   ├── DisasterGridMap.tsx     ──► GET /api/graph + on-demand POST /api/route/baseline (600x600 SVG, Baseline Toggle)
│   └── TelemetryStrip.tsx      ──► Pure UI: Agnes latency, Py ms, tokens, $0.00 Free / Est. Cost, retries, 180s manual speedup
└── [Bottom Dock: Mission Audit Log]
    └── AuditLogWindow.tsx      ──► GET/POST /api/logs + client-side exportLogs.ts (.txt & .csv Blob downloads)
```

### Shared vs. Local State Map

- **Top-Level Shared State (`App.tsx`):**
  - `graph: GraphDefinition | null` (loaded once via `GET /api/graph`)
  - `keyStatus: KeyStatusResponse` (loaded on mount via `GET /api/settings/key-status`, updated after Save/Revert)
  - `simulateError: "429" | "503" | null` (toggled in `SettingsModal`, passed into `/api/extract` and `/api/route/baseline`)
  - `workflowStage: "IDLE" | "EXTRACTING" | "INVALID_INPUT" | "AWAITING_HITL" | "MANUAL_FALLBACK" | "ROUTED"`
  - `rawTranscript: string`, `extractedIntel: ExtractedIntelResponse | null`
  - `editableDraft: { start_node, target_node, asset_type, hazards }` + `isDraftEdited: boolean`
  - `hybridRoute: RouteResponse | null`
  - `baselineEnabled: boolean`, `baselineLoading: boolean`, `baselineResult: BaselineRouteResponse | null`
  - `telemetry: Telemetry | null`, `toast: { type, title, detail } | null`
  - `auditLogs: AuditLogRecord[]`
- **Local Component State Only:**
  - `SettingsModal`: `isOpen`, `apiKeyInput` (cleared immediately on Save), `saving`
  - `HitlReviewForm`: new-hazard draft row inputs before clicking `+ Add Hazard`
  - `DisasterGridMap`: hovered node/edge tooltip ID

### Required Interactive Controls & Demo States
- **Inflight Lock:** `Process Field Report` and `Baseline Overlay` toggle disable with spinner while API calls are active.
- **Invalid Input State:** Red banner `"More Intel Required"` listing exact `missing_requirements`; Approve button stays locked.
- **Manual Fallback State:** On exhausted 429/503/502 errors, toast displays exact retry count + unlocks `HitlReviewForm` with a `"Manual Fallback Active"` badge so operator can pick hazards and route via Dijkstra with zero AI.
- **Dead-End State:** High-contrast translucent red banner directly over the 600×600 SVG reading **`NO FEASIBLE ROUTE AVAILABLE.`** while keeping blocked nodes/edges visible.
- **Baseline Overlay State:** Solid Blue line (`#3b82f6`, `strokeWidth=5`) for Hybrid route + Dashed Red/Orange line (`#f97316`, `strokeDasharray="8 5"`, `strokeWidth=4`) for AI-Only route + circular red **`X`** SVG badges at the midpoint of every segment in `violation_segments`, paired with a side-by-side verdict card showing exact time gap and violation tags.

---

## 8. Phased Build Roadmap (Antigravity-Ready)

### Phase 0: Repository Scaffold, Environment & Configuration
- **Objective:** Initialize the clean monorepo layout, `.gitignore` security rules, Python dependencies, `.env.example`, and locked `config.py` / `schemas.py` contracts.
- **Files to Create / Modify:**
  - `.gitignore`
  - `backend/.env.example`
  - `backend/requirements.txt`
  - `backend/config.py`
  - `backend/schemas.py`
- **Implementation Checklist:**
  - Configure `.gitignore` to strictly ignore `.env`, `backend/.env`, `backend/.agnes_key.local`, `backend/red_route_logs.db`, `*.db`, `__pycache__/`, `.venv/`, `frontend/node_modules/`, `frontend/dist/`.
  - Pin `fastapi`, `uvicorn[standard]`, `networkx`, `openai`, `tenacity`, `pydantic>=2.0`, `python-dotenv`, `pytest`, `httpx` in `backend/requirements.txt`.
  - Write `backend/config.py` with all Section 3 constants (timeouts, retry limits, `OPENAI_SDK_MAX_RETRIES=0`, `GRID_SEED=101`, cost constants, CORS origins, file paths).
  - Implement all Pydantic v2 schemas in `backend/schemas.py` matching Section 4 exactly.
- **Exit Criteria & Verification Commands:**
  ```bash
  cd backend
  pip install -r requirements.txt
  python -c "import config, schemas; print(config.AGNES_MODEL, config.OPENAI_SDK_MAX_RETRIES, config.GRID_SEED)"
  ```
- **Suggested Builder Effort:** `Hydrogen High`

---

### Phase 1: Canonical 25-Node Graph, Landmark Map, Physics & Dijkstra Engine + Unit Tests
- **Objective:** Build the 100% deterministic graph topology, unified node/edge Landmark Alias Map, vehicle-aware physics filter, exact `NetworkX` Dijkstra router, and AI-Only baseline validator with full unit test coverage.
- **Files to Create / Modify:**
  - `backend/grid_config.py`
  - `backend/routing_engine.py`
  - `backend/tests/conftest.py`
  - `backend/tests/test_routing_engine.py`
- **Implementation Checklist:**
  - Implement `build_canonical_graph()` (`GRID_SEED=101`, 25 nodes `S1`–`S25`, 600×600 SVG coords, non-uniform weights 4–18, diagonals 6–20 at 35% density) and `get_graph_definition()` for `/api/graph`.
  - Implement `EDGE_LANDMARKS`, `NODE_LANDMARKS`, `resolve_location_alias()`, and `get_prompt_landmark_guide()`.
  - Implement `compute_hybrid_route()` enforcing `ambulance`/`truck` (`blocks_ground`) vs. `drone` (`blocks_air`), edge removal vs. node removal, `compute_latency_ms`, and `NO FEASIBLE ROUTE AVAILABLE.` on disconnected/removed start or target.
  - Implement `validate_baseline_path()` detecting `HALLUCINATED_EDGE`, `CROSSED_BLOCKED_ROAD`, `MATH_ERROR`, `SUBOPTIMAL (+N mins)`, `INVALID_ENDPOINTS_OR_EMPTY`, and populating `violation_segments` for SVG red `X` badges.
  - Write unit tests covering: deterministic seed reproducibility, edge vs. node alias resolution, ambulance blocked by flood vs. drone flying over same flood, drone blocked by `blocks_air=True`, dead-end detection, and every baseline validator violation case.
- **Exit Criteria & Verification Commands:**
  ```bash
  cd backend
  pytest tests/test_routing_engine.py -v
  ```
- **Suggested Builder Effort:** `Hydrogen Extra High`

---

### Phase 2: SQLite Audit Storage, Persistent BYOK Store & Resilient Agnes Wrapper + Mocked Tests
- **Objective:** Implement SQLite mission persistence, server-side persistent BYOK file management, and the resilient `agnes_client.py` wrapper with bounded retries, zero-overhead token usage guard, and fault injection—all verified with zero live API calls.
- **Files to Create / Modify:**
  - `backend/database.py`
  - `backend/key_store.py`
  - `backend/agnes_client.py`
  - `backend/tests/conftest.py`
  - `backend/tests/test_agnes_client.py`
- **Implementation Checklist:**
  - Implement `database.py` using stdlib `sqlite3`: `init_db()`, `insert_log()`, `list_logs(limit=50)` with the exact `mission_audit_logs` DDL from Section 4.
  - Implement `key_store.py`: `get_active_api_key()` (`.agnes_key.local` → `.env`), `save_custom_key()`, `delete_custom_key()`, and `get_key_status()` returning masked hint (`••••XXXX`) and never exposing the raw key.
  - Implement `agnes_client.py`:
    - Extraction system prompt injecting valid landmark aliases + `S1`–`S25`, requiring verbatim `evidence_quote`, separating `confirmed_hazards`, `unconfirmed_rumors`, and `retracted_false_alarms`, and enforcing `status: "invalid_input"` + `missing_requirements` on vague chatter.
    - Baseline system prompt serializing the 25-node weighted graph and blocked edges/nodes for strict `{"path": [...], "total_time": int}` JSON output.
    - `OpenAI(max_retries=0, timeout=15.0|20.0)` wrapped in `tenacity.Retrying` (`stop_after_attempt(3) | stop_after_delay(25)`), capturing exact `retries_attempted = attempt_number - 1`.
    - Zero-overhead `response.usage` reader with `len // 4` fallback (`token_source: "local_estimate"`).
    - `simulate_error` (`"429"` / `"503"`) fault-injection hook exercising the real retry loop.
  - Write mocked `pytest` tests verifying: valid extraction + alias enrichment, `invalid_input`, `429` retry recovery on attempt 2 (`retries_attempted == 1`), exhausted `429`/`503` error reporting, malformed JSON handling, `usage=None` fallback, BYOK save/persist/revert, and SQLite CRUD.
- **Exit Criteria & Verification Commands:**
  ```bash
  cd backend
  pytest tests/test_agnes_client.py -v
  ```
- **Suggested Builder Effort:** `Hydrogen Extra High`

---

### Phase 3: FastAPI REST Layer & Backend Integration Tests
- **Objective:** Expose all 10 REST endpoints in `backend/main.py` with `CORSMiddleware`, strict error envelopes, on-demand baseline execution, and full `TestClient` integration tests.
- **Files to Create / Modify:**
  - `backend/main.py`
  - `backend/tests/test_api.py`
- **Implementation Checklist:**
  - Configure FastAPI lifespan to run `init_db()` on startup and attach `CORSMiddleware` allowing `http://localhost:5173`.
  - Implement all 10 endpoints from Section 6: `/api/health`, `/api/graph`, `/api/extract`, `/api/route`, `/api/route/baseline`, `GET/POST /api/logs`, `GET /api/settings/key-status`, `POST/DELETE /api/settings/key`.
  - Map `RateLimitError` → HTTP `429`, `InternalServerError`/`APITimeoutError`/`APIConnectionError` → HTTP `503`, `JSONDecodeError`/`ValidationError` → HTTP `502` (`LLM_PARSE_ERROR`), all returning `{"error_code", "message", "retries_attempted", "manual_fallback_available": true}`.
  - Ensure `/api/extract` enriches each extracted `confirmed_hazard` with resolved `graph_ref_type` and `graph_ref` from `grid_config.py`.
  - Write `test_api.py` exercising the entire mocked workflow end-to-end: health → graph → extract → revise & route (ambulance vs. drone) → on-demand baseline overlay → dead end → invalid input → simulated 429 → BYOK save/status/delete (asserting raw key never appears in responses or SQLite) → log persistence.
- **Exit Criteria & Verification Commands:**
  ```bash
  cd backend
  pytest -v
  # Start server in one terminal and verify health & graph endpoints:
  uvicorn main:app --host 127.0.0.1 --port 8000
  curl -s [http://127.0.0.1:8000/api/health](http://127.0.0.1:8000/api/health)
  curl -s [http://127.0.0.1:8000/api/settings/key-status](http://127.0.0.1:8000/api/settings/key-status)
  ```
- **Suggested Builder Effort:** `Hydrogen High`

---

### Phase 4: Frontend Shell, Typed API Client, Settings Modal & Custom 600×600 SVG Map
- **Objective:** Scaffold the React + Vite + TypeScript + Tailwind frontend, mirror all backend types 1:1, build the Header + Settings modal (persistent BYOK + fault injection), and render the interactive 600×600 custom SVG 25-node disaster grid.
- **Files to Create / Modify:**
  - `frontend/package.json`, `frontend/tsconfig.json`, `frontend/vite.config.ts`, `frontend/tailwind.config.js`, `frontend/postcss.config.js`, `frontend/index.html`
  - `frontend/src/main.tsx`, `frontend/src/index.css`
  - `frontend/src/types.ts`, `frontend/src/api.ts`, `frontend/src/presets.ts`
  - `frontend/src/components/HeaderBar.tsx`
  - `frontend/src/components/SettingsModal.tsx`
  - `frontend/src/components/ToastBanner.tsx`
  - `frontend/src/components/DisasterGridMap.tsx`
  - `frontend/src/App.tsx` (initial layout shell wiring Graph, Header, Settings, and SVG Map)
- **Implementation Checklist:**
  - Initialize Vite React-TS project with Tailwind CSS and dark tactical Commander Dashboard styling.
  - Implement `types.ts` mirroring `backend/schemas.py` and `api.ts` targeting `http://127.0.0.1:8000`.
  - Build `HeaderBar.tsx` displaying `RED Route` branding, non-sensitive key status pill (`Key: Server (.env)` vs `Key: Custom Override (••••XXXX)`), and `⚙ Settings` trigger.
  - Build `SettingsModal.tsx` with masked `type="password"` key input (`Save Key Locally` clears field immediately, `Revert to .env Default` deletes override) and the `Simulate API 429 / 503` selector. Zero `localStorage`/`sessionStorage` usage.
  - Build `DisasterGridMap.tsx` as a responsive 600×600 custom SVG drawing: all 25 nodes (`S1`–`S25`), bidirectional edges + diagonal edges with minute weight labels, named landmark labels, red blocked edges/nodes, yellow rumor rings, start/target badges, Solid Blue Hybrid path, Dashed Red/Orange AI-Only overlay path, red `X` badges on `violation_segments`, and the `NO FEASIBLE ROUTE AVAILABLE.` overlay.
- **Exit Criteria & Verification Commands:**
  ```bash
  cd frontend
  npm install
  npm run build
  ```
  *(Manual UI check: launch `npm run dev` with backend running; confirm `http://localhost:5173` renders all 25 nodes, weighted edges, landmark labels, and Settings key-status pill with zero console/CORS errors.)*
- **Suggested Builder Effort:** `Hydrogen Extra High`

---

### Phase 5: Report Input, Provenance Highlighter, HITL Form, Baseline Overlay, Telemetry & Audit Log Export
- **Objective:** Complete the full interactive Commander Dashboard workflow: 4 demo presets, verbatim `evidence_quote` provenance highlighting, editable Review & Revise HITL gate, Manual Entry Fallback, on-demand Baseline Comparison Overlay, Live Telemetry Strip, and SQLite Mission Audit Log Window with `.txt`/`.csv` export.
- **Files to Create / Modify:**
  - `frontend/src/components/ReportInputPanel.tsx`
  - `frontend/src/components/ProvenanceViewer.tsx`
  - `frontend/src/components/HitlReviewForm.tsx`
  - `frontend/src/components/TelemetryStrip.tsx`
  - `frontend/src/components/AuditLogWindow.tsx`
  - `frontend/src/utils/exportLogs.ts`
  - `frontend/src/App.tsx` (complete state machine wiring)
- **Implementation Checklist:**
  - Build `ReportInputPanel.tsx` with 4 quick-load presets (*Contradictory Flood & Drone/Ambulance*, *Vague Invalid Intel*, *Total Dead-End Blockade*, *Multi-Hazard Peak Load*) and inflight button lock.
  - Build `ProvenanceViewer.tsx` highlighting exact `evidence_quote` matches inside `rawTranscript` (red = confirmed hazard, yellow = rumor, gray strikethrough = retracted false alarm, blue = target/asset), with graceful fallback if punctuation drifts.
  - Build `HitlReviewForm.tsx` with editable `asset_requested`, `start_node`, `target_node`, editable/addable/deletable `confirmed_hazards` rows (dropdown of canonical landmarks + `S1`–`S25`, `blocks_ground`, `blocks_air`), isolated read-only rumor & retraction lists, `confidence_score` meter, **Approve & Calculate Route**, **Recalculate**, **Reject**, and **Manual Entry Fallback** activation on API failure.
  - Wire the **AI-Only Baseline Overlay Toggle** in `DisasterGridMap.tsx` + `App.tsx` so flipping ON fires `POST /api/route/baseline` on-demand, renders the side-by-side verdict card (Hybrid vs. AI time, violations, latency), and logs `HYBRID_PLUS_BASELINE`.
  - Build `TelemetryStrip.tsx` displaying Agnes latency (s), Python Dijkstra latency (ms), prompt/completion tokens + source tag, `$0.00` Free Tier actual cost, Estimated Commercial reference cost, retries attempted, and speedup vs. 180s manual baseline.
  - Build `AuditLogWindow.tsx` + `exportLogs.ts` rendering persisted SQLite logs with one-click client-side `.txt` and `.csv` Blob downloads.
- **Exit Criteria & Verification Commands:**
  ```bash
  cd frontend
  npx tsc --noEmit
  npm run build
  ```
  *(Manual UI check: run through Presets 1–3, edit a hazard, toggle `ambulance` → `drone` + Recalculate, flip Baseline Overlay ON, trigger simulated 429 → use Manual Fallback, refresh browser and confirm SQLite logs + custom key status persist, and download both `.txt` and `.csv` logs.)*
- **Suggested Builder Effort:** `Hydrogen Extra High`

---

### Phase 6: 18-Scenario Offline Evaluation Suite (`eval.py`), Live Smoke Test & `README.md`
- **Objective:** Build the reproducible 18-scenario benchmark script (`eval.py`), execute a single paced live run to capture real Hybrid vs. AI-Only metrics (including honest failure/retry stats), and write the submission-ready `README.md`.
- **Files to Create / Modify:**
  - `backend/seed_scenarios.py`
  - `backend/eval.py`
  - `README.md`
- **Implementation Checklist:**
  - Populate `backend/seed_scenarios.py` with the exact 18 scenarios: 6 multi-hazard ground, 4 contradictory/rumor/retraction, 3 air-vs-ground physics, 3 unreachable dead-ends, and 2 vague `invalid_input` reports.
  - Build `backend/eval.py` importing `grid_config.py`, `routing_engine.py`, and `agnes_client.py` directly, pacing calls sequentially by `EVAL_PACING_SECONDS = 1.25`, measuring all Section 7 blueprint metrics (optimal %, suboptimal %, blocked-road crossings, hallucinated edges, math errors, invalid-input catch %, dead-end accuracy %, latencies, token counts, retries/failures), and saving `eval_results.json` + printing a clean Markdown scorecard table.
  - Write `README.md` meeting every CODERED'26 deliverable requirement: problem statement, exact Agnes model mapping (`agnes-3.0-flash` in `/api/extract` and on-demand `/api/route/baseline`), local setup & run commands, architecture diagram, reproducible test inputs, empirical Hybrid vs. AI-Only scorecard, honest limitations/failures/retries log, and explicit statement of assumptions (synthetic 25-node grid, 180s manual reference, free-tier vs. commercial reference cost).
- **Exit Criteria & Verification Commands:**
  ```bash
  cd backend
  pytest -v
  python eval.py --limit 3   # Quick 3-scenario live smoke check first (stays well under 429 wall)
  python eval.py             # Full 18-scenario paced benchmark (~45-60s)
  cd ../frontend
  npm run build
  ```
- **Suggested Builder Effort:** `Hydrogen High`

---

## 9. Testing & Live-Demo Hardening Strategy

### 3-Tier Testing Protocol
1. **Tier 1 — Fast Mocked Unit & API Tests (`pytest -v` in `backend/`):**
   - Runs in <2 seconds with **zero** network/API calls.
   - Guarantees deterministic `NetworkX` physics, alias resolution, baseline validator accuracy, `tenacity` backoff counts, SQLite persistence, and BYOK security never regress between phases.
2. **Tier 2 — Paced Live API Smoke & Benchmark (`eval.py`):**
   - First run `python eval.py --limit 3` to verify live Agnes credentials and JSON schema compliance using minimal RPM budget.
   - Wait 60 seconds after any heavy testing before running full `python eval.py` (18 scenarios, sequential `1.25s` pacing) to keep request rate well below the empirical 12-concurrent-request queue cliff and 17/35 HTTP 429 wall.
3. **Tier 3 — End-to-End "Killer Demo" Dry Run (Live Browser + Backend):**
   - Execute all 6 steps of the `PROJECT_BLUEPRINT.md` Killer Demo sequentially:
     1. Preset 1 (Contradictory radio report) → verify verbatim `evidence_quote` highlighting + rumor/retraction separation.
     2. Edit/add one hazard in HITL form → click **Approve & Calculate Route** → verify Solid Blue Hybrid path (`<1 ms`) and `REVISED_AND_APPROVED` audit log entry.
     3. Flip **AI-Only Baseline Overlay** ON → verify Dashed Red/Orange AI route + red `X` violation badge + time/violation comparison card.
     4. Switch `ambulance` → `drone` and click **Recalculate** → verify drone flies over ground-only flooded `Highway 9` while respecting `blocks_air`.
     5. Preset 2 (Vague report) → verify `"More Intel Required"`; Preset 3 (Blocked target) → verify **`NO FEASIBLE ROUTE AVAILABLE.`**.
     6. Open `⚙ Settings` → demonstrate BYOK persistence (refresh page and confirm masked status pill stays active) + toggle `Simulate API 429` → verify bounded retry toast, clean failure state, and **Manual Entry Fallback** routing → click **Export `.txt` / `.csv`** in Mission Audit Log Window.

### Live-Demo Safety Nets (If Agnes Throttles or Wi-Fi Drops During Judging)
- **Hot-Swap Team API Keys in 2 Seconds:** Open `⚙ Settings`, paste a teammate's unused Agnes API key (each of the 4 members has an independent account/quota), click **Save Key Locally**, and continue without restarting FastAPI.
- **Zero-AI Manual Fallback Mode:** If all Agnes endpoints are unreachable, let the bounded retry ceiling (`stop_after_delay(25)`) fail over cleanly (or toggle `Simulate 503`), demonstrating the **Manual Entry Fallback** routing live on the deterministic `NetworkX` engine—turning an outage into proof of resilient engineering.
- **Pre-Verified Backup Recording:** Record one clean, clearly labeled end-to-end screen capture of the full 6-step Killer Demo (plus `eval.py` scorecard output) prior to judging, explicitly permitted under CODERED'26 deliverables rules if live API latency stalls.