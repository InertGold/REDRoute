# PROJECT_BLUEPRINT.md — RED Route (v2.1 — Final Locked Spec)

## 1. Project Title, Subtitle & Hackathon Context

- **Project Name:** RED Route
- **Subtitle:** Extraction, Not Execution — An AI-Assisted, Human-in-the-Loop Deterministic Disaster Response & Rescue Planning Dashboard
- **Hackathon:** CODERED'26
- **Track:** Track 3 — Agnes AI
- **Objective / Theme:** AI for Science and Physical AI
- **Focused Direction:** Disaster Response & Rescue Planning
- **Team Name:** Laal Rang
- **Team Roster:**
  - **Ojas Kumar** (Team Leader) — Phone: `+91 9992982029` | Email: `ojas0645@gmail.com`
  - **Pratyush Raj**
  - **Prakhar Maheshwari**
  - **Chiraag Mittal**
- **Core Value Proposition:** Decouples unstructured disaster-intelligence extraction (`agnes-3.0-flash`) from deterministic mathematical pathfinding (`NetworkX` Dijkstra), enforced by a mandatory Human-in-the-Loop (HITL) review, revision, and approval gate. Guarantees 100% mathematically safe, optimal, explainable rescue routes with zero LLM spatial hallucinations.
- **Hackathon Rules & Budget Constraints:**
  - **API Budget:** Rounds 1 & 2 run on the Agnes free tier; top 10 finalist teams receive US$10 per registered member credited individually (US$40 across 4 members; non-pooled, non-expiring).
  - **Mandatory Requirements:** Meaningful in-product Agnes AI integration (coding assistance alone does not qualify), working end-to-end workflow, traceable inputs/outputs with human review/revision/approval, reproducible baseline comparison, explicit invalid-input and API-failure handling, and server-side protected credentials.
  - **Permitted Scope:** Small datasets and synthetic incident simulations with stated assumptions are explicitly accepted.
  - **Prohibited Scope:** Generic chat wrappers, non-functional concept decks, unsupported claims of autonomous rescue or production readiness, and exposed API keys in repositories or demos.

---

## 2. Problem Statement & Measurable Objectives

### Core Problem
Emergency control rooms must route rescue assets (`ambulance`, `truck`, `drone`) rapidly through disaster zones using chaotic, incomplete, contradictory, and rapidly changing field reports.

### Why Naive & Existing Approaches Fail
1. **Unstructured, Contradictory, and Noisy Field Intel:** Emergency radio chatter mixes real hazards with panic, irrelevant talk, unconfirmed rumors, and mid-message retractions. Manual triage creates dispatch bottlenecks and transcription errors.
2. **LLM Spatial & Mathematical Hallucinations (Empirically Proven):** Asking an LLM to compute routes directly on a realistic cyclic road network fails dangerously. In our 5-trial empirical stress test of `agnes-3.0-flash` (`temperature=0.0`) on a 25-node bidirectional cyclic grid:
   - **0% (0/5)** optimal routes found.
   - **40% (2/5)** hallucinated non-existent road edges.
   - **20% (1/5)** routed an ambulance directly across an impassable blocked road.
   - **60% (3/5)** committed basic arithmetic errors when summing travel times.
   - **40% (2/5)** produced valid but severely suboptimal detours (+32 to +53 minutes).
3. **Lack of Human Control, Provenance & Fail-Safes:** Autonomous AI dispatch eliminates operator accountability. Generic wrappers do not trace extracted hazards back to verbatim source text, fail to reject vague/non-actionable reports, and invent routes even when no safe corridor exists.
4. **Physics-Blind Navigation & API Fragility:** Standard routers do not parse free-text hazards or apply asset-specific physics (e.g., flooded roads block ambulances but not drones). Unguarded API calls fail under burst traffic (empirical queue spike at ~12 concurrent calls; HTTP 429 rate-limit wall observed at 17/35 concurrent hits on the free tier).

### Concrete, Measurable Objectives & Judging Metrics
1. **100% Routing Safety & Optimality (Technical Evidence):** Achieve 100% valid, hazard-free, shortest-path routing (0 hallucinated edges, 0 blocked-road crossings, 0 math errors) in Hybrid mode across a reproducible 18-scenario offline benchmark (`eval.py`), compared directly against the AI-Only baseline on identical inputs.
2. **Sub-Second Extraction + Sub-Millisecond Pathfinding & Transparent Cost (Cost & Feasibility):** Deliver ~0.5–0.8s Agnes extraction latency paired with <1 ms `NetworkX` routing latency (~0.03–0.07 ms observed), while surfacing live per-task latency, token usage, actual free-tier cost (`$0.00`), and estimated commercial reference cost in the dashboard.
3. **100% Human-in-the-Loop Governance & Traceability (Responsible Design):** Enforce mandatory operator **Review, Revise, Approve, or Reject** before routing; highlight verbatim `evidence_quote` substrings in the raw transcript; isolate confirmed hazards from unconfirmed rumors and retracted false alarms; and persist every run in SQLite with one-click `.txt`/`.csv` Mission Audit Log export.
4. **Verified Resilience to Bad Inputs & API Failures (Functional Result):** Reject vague reports via `"status": "invalid_input"` ("More Intel Required"), explicitly detect dead ends (`NO FEASIBLE ROUTE AVAILABLE.`), survive HTTP 429/503/timeout failures via bounded `tenacity` retries with zero hidden SDK double-retrying, support persistent server-side BYOK hot-swapping and a Settings fault-injection switch, and unlock a manual-entry fallback if the API fails.

---

## 3. System Architecture & End-to-End Data Flow

### System Architecture Diagram

```text
+--------------------------------------------------------------------------------------------+
|                 FRONTEND: Commander Dashboard (React + Vite + TS + Tailwind)               |
|                                  http://localhost:5173                                     |
|  +--------------------------------------------------------------------------------------+  |
|  | Top Header: Brand | Key Status Pill (Server .env / Custom ••••XXXX) | [⚙ Settings]   |  |
|  |   Settings Modal: (a) Persistent BYOK Input [Save Locally | Revert to .env]          |  |
|  |                   (b) Fault Injection Toggle [Simulate API 429 / 503]                |  |
|  +--------------------------------------------------------------------------------------+  |
|  +------------------------+  +--------------------------+  +----------------------------+  |
|  | 1. Field Report Input  |  | 2. HITL Review & Revise  |  | 3. Custom 600x600 SVG Map  |  |
|  | - Raw transcript box   |  | - Verbatim quote source  |  | - 25-node cyclic grid      |  |
|  | - Demo preset buttons  |  |   provenance highlighter |  |   (S1..S25 + diagonals)    |  |
|  | - [Process Report]     |  | - Editable asset, start, |  | - Red: Blocked node/edge   |  |
|  |   (disabled inflight)  |  |   target & hazards form  |  | - Yellow: Rumor caution    |  |
|  |                        |  | - Rumors / Retractions   |  | - Solid Blue: Hybrid path  |  |
|  |                        |  | - [Approve & Route] /    |  | - Dashed Red/Orange:       |  |
|  +-----------+------------+  |   [Reject] / [Recalc]    |  |   AI-Only overlay + red X  |  |
|              |               | - Manual-entry fallback  |  |   on exact violation       |  |
|              |               +------------+-------------+  +-------------+--------------+  |
|  +-----------+----------------------------+------------------------------+--------------+  |
|  | 4. Telemetry Bar: Agnes Latency | Py ms | Tokens | $0.00 Free / Est. Cost | Retries  |  |
|  | 5. Mission Audit Log Window (SQLite-backed) + One-Click [.txt] / [.csv] Export       |  |
|  | 6. Status Toast Banner (429 Backoff, Invalid Input, No Feasible Route, API Fallback) |  |
|  +----------------------------------------+---------------------------------------------+  |
+-------------------------------------------|------------------------------------------------+
                                            | Stateless REST JSON + CORS (http://localhost:5173)
                                            v
+--------------------------------------------------------------------------------------------+
|                  BACKEND: Python + FastAPI + Pydantic v2 + python-dotenv                   |
|                                   [http://127.0.0.1:8000](http://127.0.0.1:8000)                                    |
|                                                                                            |
|  +----------------------------------------+   +-----------------------------------------+  |
|  | PROBABILISTIC / AI LAYER               |   | DETERMINISTIC LOGIC LAYER               |  |
|  |                                        |   |                                         |  |
|  | POST /api/extract                      |   | grid_config.py (Single Source of Truth) |  |
|  | - Dynamic key resolver (.agnes_key     |   | - Canonical 25-node weighted graph      |  |
|  |   .local -> .env AGNES_API_KEY)        |   | - Landmark Alias Map (edges & nodes)    |  |
|  | - OpenAI(max_retries=0, timeout=15.0)  |   |                                         |  |
|  | - tenacity: 3 attempts | 25s cap       |   | GET  /api/graph                         |  |
|  | - Strict JSON prompt (temp=0.0)        |   | POST /api/route                         |  |
|  | - Exact evidence_quote extraction      |   | - Vehicle-Aware Physics Filter          |  |
|  | - Zero-overhead response.usage reader  |   |   (blocks_ground vs blocks_air)         |  |
|  |                                        |   | - NetworkX nx.dijkstra_path             |  |
|  | POST /api/route/baseline (ON-DEMAND)   |   | - Dead-End Detector                     |  |
|  | - Triggered ONLY when Baseline Toggle  |   | - Baseline Path Validator (detects      |  |
|  |   is flipped ON (timeout=20.0)         |   |   hallucinations, blocks, math errors)  |  |
|  | - Passes AI path to Validator -------->|   +--------------------+--------------------+  |
|  +-------------------+--------------------+                        |                       |
|                      |                                             v                       |
|  +-------------------+--------------------+   +-----------------------------------------+  |
|  | SERVER-SIDE KEY SETTINGS               |   | STORAGE: Local Disk (Gitignored)        |  |
|  | GET/POST/DELETE /api/settings/key*     |-->| - backend/.agnes_key.local (BYOK file)  |  |
|  | - Writes/deletes .agnes_key.local      |   | - red_route_logs.db (stdlib sqlite3)    |  |
|  | - NEVER echoes raw key to client       |   |   GET /api/logs | POST /api/logs        |  |
|  +-------------------+--------------------+   +-----------------------------------------+  |
+----------------------|---------------------------------------------------------------------+
                       v
+--------------------------------------------------------------------------------------------+
|              EXTERNAL API: Agnes AI Hub ([https://apihub.agnes-ai.com/v1](https://apihub.agnes-ai.com/v1))                   |
|              Model: agnes-3.0-flash | OpenAI-Compatible SDK | JSON Mode                    |
+--------------------------------------------------------------------------------------------+
```

### End-to-End Data Flow

- **STEP 1 — Bootstrap Graph, Logs & Key Status:** On page load, the React dashboard calls `GET /api/graph` (fetching the 25-node coordinates, weighted edges, and landmark alias map from `grid_config.py`), `GET /api/logs` (restoring persisted SQLite Mission Audit Logs), and `GET /api/settings/key-status` (rendering the non-sensitive header status pill, e.g., `Key: Server (.env)` or `Key: Custom Override (••••XXXX)`).
- **STEP 2 — Optional Settings Configuration (BYOK & Fault Injection):** At any time (never upfront), the operator can open the header `⚙ Settings` modal to:
  - Save a custom Agnes API key via `POST /api/settings/key` (persisted server-side in gitignored `backend/.agnes_key.local`, surviving browser refreshes and full backend restarts) or reset via `DELETE /api/settings/key`.
  - Toggle **"Simulate API 429/503"** for live resilience demonstrations.
- **STEP 3 — Report Ingestion:** The operator enters a raw unstructured disaster transcript (or selects a quick-load demo preset) and clicks **Process Field Report**. The submit button disables immediately while the request is inflight to prevent concurrent burst hits.
- **STEP 4 — Resilient Agnes Extraction (`POST /api/extract`):** FastAPI resolves the active key (`backend/.agnes_key.local` → fallback to `.env` `AGNES_API_KEY`) and sends the transcript + canonical landmark list to `agnes-3.0-flash` (`temperature=0.0`, `response_format={"type": "json_object"}`, `timeout=15.0`, `max_retries=0`) inside the `tenacity` retry loop (up to 3 attempts or 25s total delay cap). If the Settings fault-injection toggle sets `simulate_error` to `"429"` or `"503"`, FastAPI triggers the exact same retry/error path.
- **STEP 5 — Zero-Overhead Telemetry & Fallback Check:** FastAPI reads `response.usage.prompt_tokens` / `completion_tokens` directly from the returned completion payload (falling back to local `len(text) // 4` estimation if `usage` is `None`), computes `retries_attempted = attempt_number - 1`, and returns the `ExtractedIntelResponse` payload. If retries are exhausted, FastAPI returns a structured error; the UI displays a red failure toast and unlocks the **Manual Entry Fallback** form so routing remains operational without AI.
- **STEP 6 — Invalid Input Gate:** If `status == "invalid_input"`, the UI halts routing, renders a red **"More Intel Required"** banner listing `missing_requirements`, and persists an `INVALID_INPUT` audit record via `POST /api/logs`.
- **STEP 7 — HITL Review, Provenance Highlighting & Revision:** If `status == "valid_intel"`, the workflow pauses before routing. React:
  - Highlights every `evidence_quote` verbatim inside the raw transcript panel (color-coded for confirmed hazards, unconfirmed rumors, and retracted false alarms).
  - Populates the editable **Review & Revise Form** (`start_node`, `target_node`, `asset_requested`, and editable `confirmed_hazards` rows with location/landmark selector, hazard description, `blocks_ground`, and `blocks_air`).
  - Isolates `unconfirmed_rumors` (yellow caution flags on the SVG map) and `retracted_false_alarms` (strikethrough badges) so neither corrupts the routing graph unless the operator manually promotes them.
  - Waits for explicit operator action: **Approve & Calculate Route** (recording `APPROVED` or `REVISED_AND_APPROVED` if fields were edited) or **Reject** (logging `REJECTED` and clearing the draft).
- **STEP 8 — Deterministic Physics & Pathfinding (`POST /api/route`):** Upon approval, React sends the human-verified payload to `POST /api/route`. FastAPI clones the canonical `NetworkX` graph from `grid_config.py`, resolves each hazard via the Landmark Alias Map (supporting both edge removal and node isolation), applies the **Vehicle-Aware Physics Filter**, and runs `nx.dijkstra_path` / `nx.dijkstra_path_length`.
- **STEP 9 — On-Demand AI-Only Baseline Overlay (`POST /api/route/baseline`):** Strictly when the operator flips the **AI-Only Baseline Overlay** switch ON, React calls `POST /api/route/baseline` with the identical verified graph constraints. FastAPI asks `agnes-3.0-flash` (`timeout=20.0`, `temperature=0.0`) using the active server-resolved key to route directly on the 25-node cyclic graph, then runs the deterministic Baseline Path Validator to detect hallucinated edges, blocked-road crossings, math errors, and suboptimal time penalties.
- **STEP 10 — SVG Map Rendering, Telemetry & Audit Persistence:**
  - The 600×600 Custom SVG Grid renders all 25 nodes, weighted corridors, red blocked edges/nodes, yellow rumor markers, and the **Solid Blue Hybrid Route** (or a high-visibility **`NO FEASIBLE ROUTE AVAILABLE.`** overlay if unreachable).
  - When Baseline Overlay is active, the SVG simultaneously draws the **Dashed Red/Orange AI-Only Route** on top of the Solid Blue Hybrid route and pins a red **`X` Violation Badge** directly on any crossed blocked road or hallucinated jump.
  - The Telemetry Bar updates with Agnes latency (s), Python Dijkstra latency (ms), tokens, Free Tier actual cost (`$0.00`) + Estimated Commercial cost, retries attempted, and time saved vs. manual baseline.
  - React persists the completed mission record via `POST /api/logs` into SQLite (`red_route_logs.db`), updates the scrollable **Mission Audit Log Window**, and provides one-click client-side **Export `.txt`** and **Export `.csv`** browser downloads.

---

## 4. Core Methodology, Algorithms & Data Contracts

### Responsibility Split: LLM vs. Deterministic Code

| Concern | Owner | Exact Rule / Mechanism |
| :--- | :--- | :--- |
| Natural-language parsing of chaotic radio chatter | **Agnes 3.0 Flash** | Strict JSON extraction (`temperature=0.0`, `json_object` mode) |
| Verbatim provenance capture | **Agnes 3.0 Flash** | Copies exact `evidence_quote` substrings from input transcript |
| Separating confirmed hazards, rumors, and retractions | **Agnes 3.0 Flash** + **Human Operator** | Segregated arrays; operator verifies/revises before routing |
| Detecting vague/non-actionable reports | **Agnes 3.0 Flash** | Emits `"status": "invalid_input"` + `missing_requirements` |
| Setting physical hazard blockage flags | **Agnes 3.0 Flash** + **Human Operator** | Sets `blocks_ground: bool` and `blocks_air: bool` |
| Canonical 25-node topology, weights & landmark mapping | **Deterministic Python (`grid_config.py`)** | Fixed seeded 5×5 cyclic weighted graph + deterministic alias dict |
| Vehicle-aware physics filtering | **Deterministic Python (`NetworkX`)** | `drone` filters `blocks_air`; `ambulance`/`truck` filters `blocks_ground` |
| Shortest safe path computation | **Deterministic Python (`NetworkX`)** | Exact `nx.dijkstra_path` + `nx.dijkstra_path_length` |
| Dead-end detection | **Deterministic Python (`NetworkX`)** | Catches `nx.NetworkXNoPath` / `nx.NodeNotFound` → `NO FEASIBLE ROUTE AVAILABLE.` |
| Ground-truth validation of AI-Only baseline routes | **Deterministic Python** | Checks edge existence, blocked-road avoidance, exact weight sum, and optimality |

### Canonical 25-Node Graph & Landmark Alias Map (`grid_config.py`)
- **Topology:** Fixed 5×5 bidirectional weighted `nx.Graph` (`S1` through `S25`, row-major: `S1` top-left at `(0,0)` to `S25` bottom-right at `(4,4)`).
- **Non-Uniform Weights & Diagonals (Mandatory for Baseline Validity):** Generated deterministically with a fixed seed (`GRID_SEED = 101`) matching `XtraaRigorousStressTest.py` Test A complexity:
  - Horizontal & vertical edges: integer weights in `[4, 18]` minutes.
  - Diagonal edges (`(r, c) <-> (r+1, c+1)`): included at `35%` probability with integer weights in `[6, 20]` minutes.
  - **Never** use uniform weights (`10`) or a small DAG—the non-uniform cyclic grid guarantees the AI-Only baseline exhibits genuine, reproducible spatial and arithmetic failures.
- **Deterministic Landmark Alias Map (Unified Node + Edge Blocking):**
  - **Edge Aliases (Roads & Bridges — block single edge `(u, v)`):**
    - `"Bridge A"` → `("S2", "S7")`
    - `"Bridge B"` → `("S7", "S12")`
    - `"Highway 4"` → `("S6", "S7")`
    - `"Highway 9"` → `("S8", "S9")`
    - `"Underpass"` → `("S13", "S14")`
    - `"North Causeway"` → `("S3", "S4")`
    - `"River Crossing"` → `("S17", "S18")`
    - `"East Bypass"` → `("S14", "S19")`
  - **Node Aliases (Sectors & Facilities — block all incident edges of node `n`):**
    - `"Sector 1"` .. `"Sector 25"` (and `"S1"` .. `"S25"`) → `"S1"` .. `"S25"`
    - `"Base"` / `"Command HQ"` → `"S1"`
    - `"Greenwood Community Center"` → `"S19"`
    - `"Central Hospital"` → `"S25"`
  - *Prompt Alignment:* The system prompt explicitly injects the list of valid landmark names + `S1`–`S25` so Agnes normalizes location names cleanly while preserving the raw phrasing in `evidence_quote`.
- **Vehicle-Aware Physics Filter (`NetworkX`):**
  ```python
  def apply_physics_filter(G: nx.Graph, asset_type: str, hazards: list[Hazard]):
      active = G.copy()
      blocked_edges, blocked_nodes = [], []
      for h in hazards:
          is_blocked = (
              (asset_type == "drone" and h.blocks_air) or
              (asset_type in ("ambulance", "truck") and h.blocks_ground)
          )
          if not is_blocked:
              continue
          ref = resolve_location_alias(h.location)  # returns ("edge", (u, v)) or ("node", "S12")
          if ref and ref[0] == "edge" and active.has_edge(*ref[1]):
              active.remove_edge(*ref[1])
              blocked_edges.append(list(ref[1]))
          elif ref and ref[0] == "node" and active.has_node(ref[1]):
              active.remove_node(ref[1])
              blocked_nodes.append(ref[1])
      return active, blocked_edges, blocked_nodes
  ```

### Persistent BYOK Override (Settings Modal — Server-Side Local Config)
- **Default Behavior:** Backend loads `AGNES_API_KEY` from server-side `.env` automatically; zero upfront key prompt on the main screen.
- **Persistence Mechanism:** Custom keys entered via the UI are stored strictly server-side in a gitignored override file (`backend/.agnes_key.local`), persisting across browser refreshes and full backend/system restarts without modifying `.env`.
- **Key Resolution Order:**
  ```python
  def get_active_api_key() -> str:
      if LOCAL_KEY_FILE.exists():
          override = LOCAL_KEY_FILE.read_text(encoding="utf-8").strip()
          if override:
              return override
      return os.getenv("AGNES_API_KEY", "").strip()
  ```
- **Backend Settings Endpoints:**
  - `GET /api/settings/key-status`: Returns `{"has_key": bool, "source": "custom_override" | "env_default" | "none", "masked_hint": "••••XXXX" | null}`. **NEVER** returns the raw key.
  - `POST /api/settings/key`: Accepts `{"api_key": string}`, validates non-empty, writes to `backend/.agnes_key.local`, and returns updated key status.
  - `DELETE /api/settings/key`: Deletes `backend/.agnes_key.local` and immediately reverts to `.env` default, returning updated key status.
- **Security & Git Hygiene:**
  - `.gitignore` MUST explicitly ignore `.env`, `backend/.agnes_key.local`, and `red_route_logs.db`.
  - Backend binds to localhost (`127.0.0.1:8000`) and NEVER logs, prints, returns, or writes any API key into `red_route_logs.db` or `.txt`/`.csv` exports.
  - Frontend clears the password input field immediately after saving and NEVER stores keys in `localStorage` or `sessionStorage`.

### Exact JSON Data Contracts

#### 1. `GET /api/graph` — Canonical Map Definition
```json
{
  "nodes": [
    {"id": "S1", "row": 0, "col": 0, "x": 60, "y": 60, "aliases": ["Sector 1", "Base", "Command HQ"]}
  ],
  "edges": [
    {"u": "S1", "v": "S2", "weight": 11, "label": null},
    {"u": "S7", "v": "S12", "weight": 9, "label": "Bridge B"}
  ],
  "landmark_aliases": {
    "Bridge A": {"type": "edge", "ref": ["S2", "S7"]},
    "Bridge B": {"type": "edge", "ref": ["S7", "S12"]},
    "Highway 9": {"type": "edge", "ref": ["S8", "S9"]},
    "Greenwood Community Center": {"type": "node", "ref": "S19"}
  }
}
```

#### 2. `POST /api/extract` — Request (`IntelReport`)
```json
{
  "transcript": "Unit 4 to Base: Bridge A is completely washed out, wait—hold on—Unit 2 just drove across Bridge A, it's totally fine! It's Bridge B that collapsed. Highway 9 has knee-deep water so ambulances can't pass, though a drone could fly over it. Someone on Twitter said Sector 12 might be on fire, unconfirmed. We need an ambulance to Sector 19 ASAP.",
  "simulate_error": null
}
```
*(Allowed values for `simulate_error`: `null` | `"429"` | `"503"`.)*

#### 3. `POST /api/extract` — Response (`ExtractedIntelResponse`)
```json
{
  "incident_id": "INC-8492",
  "status": "valid_intel",
  "missing_requirements": [],
  "asset_requested": "ambulance",
  "start_node": "S1",
  "target": "S19",
  "target_evidence_quote": "ambulance to Sector 19 ASAP",
  "confirmed_hazards": [
    {
      "location": "Bridge B",
      "graph_ref_type": "edge",
      "graph_ref": ["S7", "S12"],
      "hazard": "collapsed",
      "blocks_ground": true,
      "blocks_air": false,
      "evidence_quote": "It's Bridge B that collapsed."
    },
    {
      "location": "Highway 9",
      "graph_ref_type": "edge",
      "graph_ref": ["S8", "S9"],
      "hazard": "knee-deep water",
      "blocks_ground": true,
      "blocks_air": false,
      "evidence_quote": "Highway 9 has knee-deep water so ambulances can't pass, though a drone could fly over it."
    }
  ],
  "unconfirmed_rumors": [
    {
      "location": "S12",
      "summary": "Sector 12 might be on fire",
      "evidence_quote": "Someone on Twitter said Sector 12 might be on fire, unconfirmed."
    }
  ],
  "retracted_false_alarms": [
    {
      "location": "Bridge A",
      "summary": "Bridge A washout retracted; passable",
      "evidence_quote": "Unit 2 just drove across Bridge A, it's totally fine!"
    }
  ],
  "confidence_score": 0.92,
  "telemetry": {
    "extraction_latency_s": 0.72,
    "prompt_tokens": 318,
    "completion_tokens": 146,
    "token_source": "api_usage",
    "actual_cost_usd": 0.0,
    "estimated_commercial_cost_usd": 0.00011,
    "retries_attempted": 0
  }
}
```
*Invalid-input variant (`status == "invalid_input"`):* returns `"missing_requirements": ["target", "asset_requested", "hazard_location"]`, empty hazard arrays, and low `confidence_score`.

#### 4. `POST /api/route` — Request (`RouteRequest`, Human-Approved)
```json
{
  "start_node": "S1",
  "target_node": "S19",
  "asset_type": "ambulance",
  "hazards": [
    {
      "location": "Bridge B",
      "hazard": "collapsed",
      "blocks_ground": true,
      "blocks_air": false
    },
    {
      "location": "Highway 9",
      "hazard": "knee-deep water",
      "blocks_ground": true,
      "blocks_air": false
    }
  ]
}
```

#### 5. `POST /api/route` — Response (`RouteResponse`)
```json
{
  "route": ["S1", "S6", "S11", "S16", "S17", "S18", "S19"],
  "total_time_mins": 54,
  "compute_latency_ms": 0.04,
  "blocked_edges": [["S7", "S12"], ["S8", "S9"]],
  "blocked_nodes": [],
  "error": null
}
```
*Dead-end variant:* `{"route": null, "total_time_mins": null, "compute_latency_ms": 0.03, "blocked_edges": [...], "blocked_nodes": [...], "error": "NO FEASIBLE ROUTE AVAILABLE."}`

#### 6. `POST /api/route/baseline` — On-Demand AI-Only Baseline Request & Response
- **Request:** Same schema as `RouteRequest` + optional `"simulate_error": null | "429" | "503"`.
- **Raw Agnes Output Contract:** `{"path": ["S1", "...", "S19"], "total_time": 102}`
- **Backend Response (`BaselineRouteResponse`):**
```json
{
  "ai_route": ["S1", "S2", "S7", "S12", "S19"],
  "ai_claimed_time_mins": 102,
  "actual_time_mins": 100,
  "true_optimal_route": ["S1", "S6", "S11", "S16", "S17", "S18", "S19"],
  "true_optimal_time_mins": 54,
  "violations": ["CROSSED_BLOCKED_ROAD", "MATH_ERROR"],
  "violation_segments": [{"u": "S7", "v": "S12", "reason": "CROSSED_BLOCKED_ROAD"}],
  "is_optimal": false,
  "ai_latency_ms": 685.0,
  "py_latency_ms": 0.04,
  "telemetry": {
    "prompt_tokens": 520,
    "completion_tokens": 42,
    "token_source": "api_usage",
    "actual_cost_usd": 0.0,
    "estimated_commercial_cost_usd": 0.00014,
    "retries_attempted": 0
  }
}
```

#### 7. `GET /api/logs` & `POST /api/logs` — SQLite Mission Audit Log Entry (`red_route_logs.db`)
- Columns: `id` (PK), `timestamp`, `incident_id`, `raw_transcript`, `ai_extracted_json`, `operator_action` (`APPROVED` | `REVISED_AND_APPROVED` | `REJECTED` | `INVALID_INPUT` | `API_FALLBACK`), `routing_mode` (`HYBRID` | `HYBRID_PLUS_BASELINE`), `asset_type`, `start_node`, `target_node`, `final_route_json`, `total_time_mins`, `baseline_violations_json`, `extraction_latency_s`, `compute_latency_ms`, `actual_cost_usd`, `estimated_commercial_cost_usd`, `retries_attempted`.

### Empirical API Findings, Retry, Timeout & Cost Config (`config.py`)
- **Base URL & Model:** `https://apihub.agnes-ai.com/v1` | `agnes-3.0-flash` via `openai` Python SDK.
- **Empirical Benchmarks Observed:**
  - Simple extraction: `0.49s` (100% valid JSON).
  - Contradictory/rumor/physics extraction: `0.72s` (100% accurate).
  - 100-road bulk extraction: `1.79s`, `1,519` chars, `100/100` extracted without truncation.
  - 4-node toy graph & 12-node DAG (5 paths): passed (`0.89s`, `2.95s`).
  - 25-node cyclic grid (5 trials): `0/5` optimal, `2/5` hallucinated edge, `1/5` crossed blocked road, `3/5` math error, `2/5` valid suboptimal (+32–53 mins), `0/5` bad JSON; AI latency `533–4484 ms` vs. Python `0.03–0.07 ms`.
  - Concurrency / Rate Limit: queue cliff (~6× spike to `4.54–4.69s`) at ~12 concurrent calls; `17/35` OK vs. `18/35` failed at 35 concurrent calls with exact error:
    `openai.RateLimitError: Error code: 429 - {'error': {'code': '', 'message': 'You’ve reached the API rate limit for free users. Upgrade to an Agent Plan to unlock higher limits and continue using the API without interruption. (request id: ...)', 'type': 'AgnesAI_error'}}`
- **Locked Client & Tenacity Retry Configuration (Eliminates Double-Retrying & Stall Pileups):**
  ```python
  def get_agnes_client(timeout: float = 15.0) -> OpenAI:
      api_key = get_active_api_key()
      if not api_key:
          raise HTTPException(status_code=400, detail="No Agnes API key configured.")
      return OpenAI(
          api_key=api_key,
          base_url="[https://apihub.agnes-ai.com/v1](https://apihub.agnes-ai.com/v1)",
          timeout=timeout,  # 15.0s default (3x above 4.69s spike); 20.0s on baseline
          max_retries=0,    # CRITICAL: Disables hidden SDK retries so tenacity owns 100% of retries
      )
  ```
  - **Tenacity Policy:**
    - `retry=retry_if_exception_type((openai.RateLimitError, openai.APITimeoutError, openai.APIConnectionError, openai.InternalServerError))`
    - `wait=wait_exponential(multiplier=1, min=1, max=6)`
    - `stop=(stop_after_attempt(3) | stop_after_delay(25))`
    - `reraise=True`
    - Capture real retry count from `tenacity` via `attempt_number - 1` and return in `telemetry.retries_attempted`.
- **Zero-Overhead Token Usage Guard:**
  ```python
  usage = getattr(response, "usage", None)
  if usage and usage.prompt_tokens is not None and usage.completion_tokens is not None:
      prompt_tokens, completion_tokens, token_source = usage.prompt_tokens, usage.completion_tokens, "api_usage"
  else:
      prompt_tokens, completion_tokens, token_source = len(prompt) // 4, len(raw_json) // 4, "local_estimate"
  ```
- **Cost Constants (`config.py`):**
  - `ACTUAL_TIER_COST_PER_1M_INPUT = 0.0` / `ACTUAL_TIER_COST_PER_1M_OUTPUT = 0.0` (Free Tier for Rounds 1 & 2).
  - `ESTIMATED_COMMERCIAL_INPUT_PER_1M = 0.15` / `ESTIMATED_COMMERCIAL_OUTPUT_PER_1M = 0.60` (configurable reference constants clearly labeled in UI as *Estimated Commercial Reference*).
  - `MANUAL_BASELINE_TIME_SECONDS = 180` (stated assumption: 3 minutes manual triage + plotting for effort comparison).

---

## 5. Locked Tech Stack

### Backend

| Component | Technology | Exact Endpoint / Config | Rationale |
| :--- | :--- | :--- | :--- |
| API Framework | Python 3.11+ + FastAPI + Uvicorn | `http://127.0.0.1:8000` (`GET /api/graph`, `POST /api/extract`, `POST /api/route`, `POST /api/route/baseline`, `GET/POST /api/logs`, `GET /api/settings/key-status`, `POST/DELETE /api/settings/key`) | Fast stateless REST orchestration, localhost-bound for credential safety |
| CORS & Env | `CORSMiddleware` + `python-dotenv` | Allow origin `http://localhost:5173`; `.env` + `backend/.agnes_key.local` server-side only | Prevents local CORS blocks and keeps keys out of Git and browser storage |
| Schema Validation | Pydantic v2 | Strict request/response models | Enforces clean contracts between Agnes JSON, React TS, and NetworkX |
| Routing Engine | `NetworkX` (`nx.dijkstra_path`) | Canonical 25-node cyclic weighted graph in `grid_config.py` | 100% deterministic, ~0.04 ms runtime, clean node & edge removal |
| API Resilience | `tenacity` + `openai` SDK | `max_retries=0`, `timeout=15.0` (20.0 baseline), `stop_after_attempt(3) \| stop_after_delay(25)` | Prevents hidden double-retries and survives HTTP 429/503 bursts cleanly |
| Persistence | Python stdlib `sqlite3` + Local Key File | `red_route_logs.db` + `backend/.agnes_key.local` (both gitignored) | Zero external DB dependencies; logs & BYOK key survive refreshes and restarts |

### Frontend

| Component | Technology | Exact Endpoint / Config | Rationale |
| :--- | :--- | :--- | :--- |
| Web Framework | React 18+ + Vite + TypeScript | `http://localhost:5173` | Instant HMR, zero Next.js SSR overhead, strict TS types mirroring Pydantic |
| Styling | Tailwind CSS | Dark tactical Commander Dashboard theme | Rapid, clean, high-contrast split-pane UI |
| 25-Node Map Visual | Custom 600×600 React SVG Component | Driven dynamically by `GET /api/graph` | Pixel-exact weighted edges, diagonals, hazard markers, and simultaneous Hybrid + AI-Only path overlay with red `X` badges |
| Settings Modal | Header `⚙ Settings` Modal/Drawer | Houses persistent BYOK input + `Simulate API 429/503` toggle | Keeps main dashboard uncluttered while enabling instant key hot-swap and demo fault injection |
| Audit Log Export | Native Browser JS Blob Download | `.txt` and `.csv` export from Log Window | Zero backend PDF formatting risk; instant downloadable operational trail |

### External APIs & Models

| Component | Technology | Exact Endpoint / Config | Rationale |
| :--- | :--- | :--- | :--- |
| AI Extraction & Baseline Subject | Agnes AI (`agnes-3.0-flash`) | `https://apihub.agnes-ai.com/v1` via `openai` SDK (`json_object` mode, `temp=0.0`) | Mandatory track model; empirically verified 0.49–0.72s structured extraction |

### Dev, Evaluation & Infrastructure

| Component | Technology | Exact Endpoint / Config | Rationale |
| :--- | :--- | :--- | :--- |
| Offline Benchmark | Python (`eval.py`) | 18 sequential synthetic scenarios (1.0–1.5s pacing) importing `grid_config.py` | Reproducible Hybrid vs. AI-Only scorecard without hitting 429 wall or burning quota |
| Repository & Docs | GitHub + `README.md` + `.gitignore` | Ignores `.env`, `backend/.agnes_key.local`, `red_route_logs.db`; documents Agnes usage, setup, baseline metrics, limitations & failed runs | Mandatory CODERED'26 reviewable deliverable & credential hygiene |

---

## 6. Minimum Viable Product (MVP) — Exact Deliverable

### What the MVP IS
1. **Header & `⚙ Settings` Modal (Persistent BYOK + Resilience Controls):**
   - Clean top bar with non-sensitive key status pill (`Key: Server (.env)` vs `Key: Custom Override (••••XXXX)`) and `⚙ Settings` button (never an upfront key wall).
   - Inside Settings modal: masked `type="password"` API key input with **Save Key Locally** (`POST /api/settings/key`) and **Revert to `.env` Default** (`DELETE /api/settings/key`), plus the clearly labeled **"Simulate API 429/503"** fault-injection selector.
2. **Field Report Input & Scenario Presets Panel:** Textarea for unstructured radio transcripts, 4 quick-load preset buttons (*Contradictory Flood & Drone/Ambulance*, *Vague Invalid Intel*, *Total Dead-End Blockade*, *Multi-Hazard Peak Load*), and **Process Field Report** button (disabled while inflight).
3. **Source Provenance Viewer:** Displays the raw transcript with verbatim `evidence_quote` substrings highlighted (red = confirmed hazard, yellow = unconfirmed rumor, gray strikethrough = retracted false alarm, blue = target/asset).
4. **Interactive HITL Review & Revise Form:**
   - Editable selectors for `asset_requested` (`ambulance`, `truck`, `drone`), `start_node`, and `target_node`.
   - Editable table of `confirmed_hazards` (add/edit/delete landmark/sector, hazard description, `blocks_ground`, `blocks_air`).
   - Isolated read-only panels for `unconfirmed_rumors` and `retracted_false_alarms`, plus `confidence_score` meter.
   - Explicit **Approve & Calculate Route**, **Recalculate**, and **Reject** buttons.
   - **Manual Entry Fallback:** Automatically unlocked if Agnes API retries exhaust, allowing full deterministic routing without AI.
5. **Custom 600×600 Interactive SVG 25-Node Disaster Grid:**
   - Renders `S1`–`S25`, bidirectional edges with minute weights, named landmark tags, red blocked edges/nodes, yellow unconfirmed rumor rings, start/target badges, and **Solid Blue Hybrid Route**.
   - **On-Demand Baseline Overlay Toggle:** When switched ON, fires `POST /api/route/baseline` and simultaneously overlays the **Dashed Red/Orange AI-Only Route** directly on top of the Solid Blue Hybrid route, pinning red **`X` Violation Badges** on any crossed blocked road or hallucinated edge, plus a side-by-side comparison card (time, violations, latency).
   - Displays high-visibility **`NO FEASIBLE ROUTE AVAILABLE.`** overlay when `NetworkX` confirms graph disconnection.
6. **Vehicle-Aware Physics Engine:** Switching `asset_requested` between `ambulance`/`truck` and `drone` and clicking **Recalculate** immediately re-evaluates `blocks_ground` vs. `blocks_air` constraints on the same verified hazard list.
7. **Live Cost & Latency Telemetry Strip:** Displays Agnes extraction latency (s), Python Dijkstra latency (ms), prompt/completion tokens (`api_usage` or `local_estimate`), Actual Cost (`$0.00` Free Tier), Estimated Commercial Cost, Retries Attempted, and Speedup vs. 3-minute Manual Baseline.
8. **Error & Retry Toast Notifications:** Live alerts for `"status": "invalid_input"` (**"More Intel Required"** + missing fields), HTTP 429/503 retries and failure failover, and dead-end warnings.
9. **SQLite-Backed Mission Audit Log Window + Export:** Scrollable in-app log table showing every run's timestamp, incident ID, operator action, routing mode, final path/error, and telemetry, with one-click **Export `.txt`** and **Export `.csv`** download buttons.
10. **Reproducible Evaluation Suite (`eval.py`) & `README.md`:** 18-scenario offline benchmark + full reviewable documentation covering exact Agnes model usage, setup commands, baseline vs. hybrid metrics, limitations, retries, and failures.

### What the MVP is NOT (Strict Out-of-Scope Guardrails)
- **NO** Next.js / SSR / App Router (strictly React + Vite + TypeScript).
- **NO** Leaflet, Mapbox, OpenStreetMap, Google Maps, `react-flow`, or `react-simple-maps` (strictly Custom React SVG).
- **NO** browser `localStorage`/`sessionStorage` API key storage and **NO** direct browser-to-Agnes API calls (all keys and API calls stay strictly server-side).
- **NO** WebSockets or animated live mid-route crisis interruptions (strictly stateless REST + manual **Recalculate**).
- **NO** backend PDF generation (strictly client-side `.txt` / `.csv` export from the Mission Audit Log window).
- **NO** vector databases (strictly Python stdlib `sqlite3`).
- **NO** automatic baseline API call on every route request (strictly on-demand when the Baseline Toggle is enabled).
- **NO** autonomous dispatch without human approval, **NO** generic chat wrapper, and **NO** 100-scenario offline stress loop in `eval.py`.

### MVP Demo Script ("The Killer Demo")
1. **Contradictory Intel Parsing & Provenance:** Load Preset 1 (*Bridge A false alarm retracted, Bridge B collapsed, Highway 9 knee-deep water, Sector 12 unconfirmed fire rumor, ambulance to Sector 19*). Click **Process Field Report**. Show ~0.7s Agnes extraction isolating confirmed hazards, yellow rumor, and retracted false alarm, with exact verbatim `evidence_quote` highlighting in the raw transcript.
2. **Human-in-the-Loop Revision:** Manually edit or add a hazard in the Review & Revise form to demonstrate operator control, then click **Approve & Calculate Route**.
3. **Side-by-Side Baseline Mic Drop:** Flip the **AI-Only Baseline Overlay** switch ON. Show the **Dashed Red/Orange AI-Only Route** overlaid on the **Solid Blue Hybrid Route**—exposing `agnes-3.0-flash` crossing a blocked road, hallucinating an edge, or miscalculating travel time with a red **`X`** pinned directly on the failure, while NetworkX solved the exact optimal path in `0.04 ms`.
4. **Vehicle-Aware Physics Proof:** Switch `asset_requested` from `ambulance` to `drone` and hit **Recalculate**. Show the drone cutting straight across ground-only flooded corridors (`Highway 9`) while still avoiding any `blocks_air: true` hazards.
5. **Invalid Input & Dead-End Fail-Safes:** Load Preset 2 (*"It's raining really hard out here, please advise"*) → `"status": "invalid_input"` blocks routing with **"More Intel Required"**. Load Preset 3 (target completely boxed in) → **`NO FEASIBLE ROUTE AVAILABLE.`** instead of a hallucinated route.
6. **Resilience, Settings, Telemetry & Audit Export:** Open `⚙ Settings` → point out persistent server-side BYOK hot-swap support and flip **"Simulate API 429/503"** → show bounded retry handling, clear failure state, and instant **Manual Entry Fallback** routing. Highlight the Live Telemetry Strip (`$0.00` Free Tier + Estimated Cost, `0.04 ms` Python compute), open the Mission Audit Log Window, and click **Export `.txt` / `.csv`** to download the complete operational record.

---

## 7. Baseline & Validation Plan

### Synthetic Dataset & Benchmark Runner (`eval.py`)
- **Shared Graph Source:** Imports the exact canonical 25-node bidirectional cyclic weighted graph and Landmark Alias Map from `grid_config.py`.
- **18-Scenario Suite (Sequential, 1.0–1.5s pacing between API calls):**
  - 6× Multi-hazard ground routing scenarios (`ambulance`/`truck`, 6–8 blocked edges/nodes).
  - 4× Adversarial contradictory transcripts (mid-report retractions, unconfirmed rumors, irrelevant chatter).
  - 3× Vehicle-aware air vs. ground physics scenarios (`drone` crossing ground-only floods vs. blocked by `blocks_air` hazards).
  - 3× Unreachable / severed-graph dead-end scenarios (`NO FEASIBLE ROUTE AVAILABLE.`).
  - 2× Vague / non-actionable transcripts (`invalid_input`).
- **Baselines Compared Against:**
  1. **Automated AI-Only Baseline:** `agnes-3.0-flash` (`temperature=0.0`, JSON mode) given the identical 25-node weighted graph and blocked edges and asked to compute the shortest valid path directly.
  2. **Manual Dispatcher Reference Baseline:** Stated assumption of `180 seconds` (3 minutes) manual radio triage and grid plotting per incident (clearly documented as an assumed reference in both UI and `README.md`).

### Exact Metrics Logged & Reported
- **Routing Safety & Optimality:** Optimal Path Rate (%), Valid-but-Suboptimal Rate (%), Average Extra Minutes Penalty, Blocked-Road Crossing Count, Hallucinated Edge Count, Arithmetic Error Rate (%), Dead-End Detection Accuracy (%).
- **Extraction Quality:** Valid JSON Schema Rate (%), Contradiction/Rumor Isolation Accuracy (%), Invalid-Input Catch Rate (%).
- **Performance & Cost:** Mean/Max Agnes Extraction Latency (s), AI-Only Routing Latency (ms), Python Dijkstra Compute Latency (ms), Prompt/Completion Tokens, Actual Free-Tier Cost (`$0.00`), Estimated Commercial Cost (USD).
- **Reliability (Honest Failure Reporting):** Total Retries Attempted, HTTP 429/503/Timeout Failures, Recovery Rate, and documented failure case breakdowns in `README.md`.

---

## 8. Risk Mitigation & Failure Modes

| Risk / Failure Mode | Trigger / Empirical Evidence | Exact Engineering Mitigation |
| :--- | :--- | :--- |
| **Agnes API HTTP 429 Rate Limit** | Observed empirically at **17/35** concurrent calls (`RateLimitError: 429`); 6× queue latency spike begins at ~12 concurrent calls. | `tenacity` exponential backoff (`min=1s`, `max=6s`, `stop_after_attempt(3) \| stop_after_delay(25)`); UI disables Submit while inflight; `/api/route/baseline` fires strictly on-demand; `eval.py` runs sequentially with 1.0–1.5s pacing; Settings BYOK allows 2-second hot-swap across non-pooled $10 teammate accounts. |
| **Hidden SDK Double-Retrying** | `openai` Python SDK defaults to `max_retries=2`, multiplying with `tenacity` retries (up to 12 calls), exhausting RPM limits and distorting telemetry. | Explicitly initialize `OpenAI(..., max_retries=0)` so `tenacity` is the sole retry controller and `retries_attempted` is exact. |
| **Retry Timeout Pileup Freezing Demo** | Default `openai` SDK timeout is 600s; unguarded retries could stall a live demo for >70s. | Per-attempt `timeout=15.0` (3× worst observed 4.69s spike; `20.0` on baseline) combined with `stop_after_delay(25)` hard retry ceiling. |
| **Agnes API Outage / HTTP 503** | Platform queue-full errors or hackathon Wi-Fi drops. | Catch exhausted retries cleanly, display red UI failure toast, and immediately unlock **Manual Entry Fallback** in the Review & Revise form so deterministic routing works offline. |
| **Missing `response.usage` Payload** | Some OpenAI-compatible gateways occasionally return `usage: None`. | Defensive zero-overhead guard reads `response.usage` when present and falls back to local `len(text) // 4` estimation (`token_source: "local_estimate"`). |
| **LLM Spatial / Math Hallucinations** | Observed empirically in Test A: `0/5` optimal, `2/5` hallucinated edges, `1/5` crossed blocked road, `3/5` math errors. | Strict architectural isolation: Agnes never calculates routes in Hybrid mode; `NetworkX` Dijkstra owns 100% of pathfinding. |
| **Malformed / Non-JSON LLM Output** | Model returns truncated or schema-violating JSON. | Enforce `response_format={"type": "json_object"}` and `temperature=0.0`; validate with Pydantic v2; catch `JSONDecodeError`/`ValidationError` and route user to error banner + Manual Entry Fallback. |
| **Broken Provenance Highlighting** | LLM normalizes `"knee-deep water"` to `"flood"` so substring match fails in UI. | Require verbatim `evidence_quote` field on every hazard, rumor, and retraction; fall back gracefully to card-only display if a quote has minor punctuation drift. |
| **Unmapped Landmark Names (Node vs. Edge Mismatch)** | Transcripts name both roads/bridges (edges) and sectors (nodes). | Single `grid_config.py` Landmark Alias Map resolves both edge aliases (`Bridge B -> (S7, S12)`) and node aliases (`Sector 12 -> S12`), injected directly into the extraction system prompt. |
| **Vague / Non-Actionable Reports** | Incomplete chatter with no target or hazard. | Agnes emits `"status": "invalid_input"` + `missing_requirements`; frontend halts routing and displays red **"More Intel Required"** banner. |
| **Disconnected Graph (No Safe Route)** | Verified hazards sever all corridors to target. | Catch `nx.NetworkXNoPath` / `nx.NodeNotFound` and return `{"route": null, "error": "NO FEASIBLE ROUTE AVAILABLE."}` with clear SVG dead-end overlay. |
| **Baseline Accidentally Passes Live Demo** | Stage 2 proved Agnes solves a 12-node DAG accurately in 2.95s. | Lock `grid_config.py` to the seeded 25-node bidirectional cyclic weighted grid with diagonals so AI-Only baseline failures are genuine and reproducible. |
| **CORS Block or Leaked API Key** | React (`:5173`) calling FastAPI (`:8000`), browser storage leaks, or committing secrets to Git. | Configure FastAPI `CORSMiddleware` for `http://localhost:5173`; bind backend to `127.0.0.1:8000`; store `.env` and `backend/.agnes_key.local` strictly server-side and gitignored; never store keys in `localStorage`, never echo raw keys from APIs, and never write keys into SQLite or log exports. |
| **Live Demo API Stall During Judging** | Network hiccup during final demo slot. | Include `⚙ Settings` **"Simulate API 429/503"** switch to prove resilience on cue, keep SQLite audit history pre-testable, and prepare a clearly labeled backup recording of a live run (permitted by CODERED'26 rules). |