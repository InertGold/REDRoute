# RED Route — Rescue Operations Console

![Python](https://img.shields.io/badge/Python-3.10%2B-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-0.115%2B-009688?logo=fastapi&logoColor=white)
![React](https://img.shields.io/badge/React-18.3-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?logo=typescript&logoColor=white)
![MapLibre GL JS](https://img.shields.io/badge/MapLibre%20GL%20JS-v6.22-396CB2)
![NetworkX](https://img.shields.io/badge/NetworkX-3.3%2B-4B8BBE)
![Tests](https://img.shields.io/badge/tests-77%20passing-2EA44F)

RED Route is a hybrid disaster-response routing console for Bengaluru that decouples unstructured radio intelligence extraction from deterministic graph pathfinding. An LLM (`agnes-3.0-flash`) parses noisy, contradictory emergency transcripts into strict JSON with verbatim provenance quotes, while exact route computation runs via NetworkX Dijkstra over a pre-baked 28-hub, 57-corridor OSRM street graph. All automated extractions pause at a mandatory Human-in-the-Loop (HITL) verification gate before any dispatch path is calculated or logged.

![RED Route optimal hybrid routing and AI-only baseline comparison](docs/Screenshots/Suggesting%20Optimal%20Route%20with%20AI%20Comparison.png)

---

## Core Thesis: Decoupling Extraction from Execution

Delegating shortest-path computation directly to an LLM introduces structural failure modes—nonexistent edges, ignored road closures, incorrect edge-weight arithmetic, and non-deterministic latency. RED Route restricts the model to language parsing and delegates topology, physics, and graph search to deterministic Python (`backend/grid_config.py` and `backend/routing_engine.py`).

| Dimension | Standalone LLM Routing | RED Route Hybrid Architecture |
| :--- | :--- | :--- |
| **LLM Responsibility** | Parses report *and* invents path/ETA | Strict JSON extraction only (`POST /api/extract`) |
| **Graph & Edge Validity** | Can invent nonexistent links (`HALLUCINATED_EDGE`) | Pathfinding constrained to canonical NetworkX graph (`B01`–`B28`) |
| **Hazard & Physics Enforcement** | Can route across closed roads (`CROSSED_BLOCKED_ROAD`) | Pre-filters graph by `blocks_ground` vs. `blocks_air` per vehicle |
| **Travel-Time Arithmetic** | Prone to summation errors (`MATH_ERROR`) and detours (`SUBOPTIMAL`) | Exact integer-minute Dijkstra sums and Haversine air telemetry |
| **Severed Network Behavior** | May hallucinate a path when target is unreachable | Explicitly returns `NO FEASIBLE ROUTE AVAILABLE.` |
| **Routing Execution Latency** | ~1–4+ seconds per query | `< 1 ms` deterministic NetworkX computation |

### Pre-Build Empirical Stress Test (Why Hybrid + Failover)

Pre-build feasibility benchmarks on `agnes-3.0-flash` (`temperature=0.0`) against an initial 25-node bidirectional cyclic grid motivated decoupling extraction from routing and scaling to the final 28-hub, 57-corridor Bengaluru arterial graph:

| Benchmark | Observed Result (`agnes-3.0-flash`) | Engineering Decision Driven |
| :--- | :--- | :--- |
| **Standalone Graph Pathfinding (25-node cyclic grid, 5 trials)** | `0%` (`0/5`) optimal paths: `40%` (`2/5`) hallucinated edges, `20%` (`1/5`) blocked-road crossings, `60%` (`3/5`) ETA arithmetic errors, and `+32` to `+53` min detours (`533–4484 ms`) | Moved 100% of pathfinding to deterministic NetworkX Dijkstra (`< 1 ms`) and built the on-demand AI-Only baseline validator |
| **High-Density Structured Extraction** | Valid JSON extraction in `0.49–0.72 s` on contradictory transcripts and `1.79 s` (`100/100` roads, `1,519` chars, zero truncation) on bulk payloads | Scoped `agnes-3.0-flash` strictly to `/api/extract` with verbatim `evidence_quote` grounding and HITL review |
| **Concurrency & Rate-Limit Sweep** | `~6×` latency spike (`4.54–4.69 s`) past `12` concurrent requests; HTTP `429` wall at `17/35` simultaneous hits (`18/35` failed) | Set `OPENAI_SDK_MAX_RETRIES = 0`, bounded `tenacity` backoff (`max_attempts=3`, `15.0s`/`20.0s` timeouts), added `429`/`503` fault toggles, and built **Zero-AI Manual Entry Mode** |

### Why a 28-Hub, 57-Corridor Arterial Emergency Backbone

Routing operates over 28 vetted emergency hubs (`hq`, `hospital`, `junction`, `shelter`, `hub` from `B01` to `B28`) connected by 57 bidirectional arterial corridors (`backend/data/regions/bengaluru_graph.json`) rather than unmonitored residential side streets:

- **Emergency Clearance:** Heavy rescue trucks and ambulances require arterial roads, flyovers, and verified hospital/command junctions rather than narrow residential lanes prone to unmapped bottlenecks.
- **Deterministic Alias Grounding:** A compact canonical graph fits directly inside the extraction prompt (`get_prompt_landmark_guide`) and supports 3-tier alias resolution (`resolve_location_alias`: exact match, abbreviation normalization, and token-overlap fuzzy matching) across colloquial Bengaluru road names (`ORR`, `MG Rd`, `100ft Rd`, `Manipal`, `Command HQ`).
- **Pluggable Region Packs:** Graph loading is decoupled via `RED_ROUTE_REGION` (`backend/config.py`, defaulting to `bengaluru`) reading `backend/data/regions/<region_id>_graph.json`. Swapping cities or increasing corridor density requires only a new region pack JSON—no routing engine or UI rewrite.

---

## Key Features

- **Structured Radio Extraction & Source Provenance:** `agnes_client.py` enforces JSON-mode extraction (`temperature=0.0`) with character-for-character `evidence_quote` and `target_evidence_quote` spans. `ProvenanceViewer.tsx` highlights confirmed hazards, unconfirmed rumors (excluded from blocking), strikethrough retracted false alarms, and destination targets directly on the raw transcript. Vague non-actionable reports return `status="invalid_input"` with `missing_requirements` and lock dispatch.
- **Human-in-the-Loop (HITL) Verification Gate:** Extracted drafts stage in `HitlReviewForm.tsx` for dispatcher review and editing (start/target hubs, vehicle type, hazard locations, and `blocks_ground` / `blocks_air` flags) before triggering `POST /api/route`. Operators can also click any corridor directly on the map to toggle ground blocks (`Block Ground` / `Clear Block`).
- **Vehicle-Aware Physics Engine:** `compute_hybrid_route()` evaluates `blocks_ground` for `ambulance` and `truck`, and `blocks_air` for `drone`. When airspace is unobstructed, drones fly a direct great-circle vector (`55.0 km/h`); when air-blocking hazards exist, drones run Dijkstra over Haversine `air_weight`. Ground paths stitch oriented OSRM polylines and prune U-turn backtracking spurs (`_trim_uturn_spurs`).
- **Live AI-Only Baseline Audit Overlay:** An on-demand switch in `TacticalGlobeMap.tsx` calls `POST /api/route/baseline` to run direct LLM routing over the same 57-edge weighted graph and hazards, then audits the response in `validate_baseline_path()`. Violations (`HALLUCINATED_EDGE`, `CROSSED_BLOCKED_ROAD`, `MATH_ERROR`, `SUBOPTIMAL (+N mins)`, `IGNORED_UNREACHABLE_TARGET`, `INVALID_ENDPOINTS_OR_EMPTY`, `BAD_JSON`) render in the Verdict Comparison card and as interactive red `X` markers at segment midpoints.
- **3D Globe-to-Street Tactical Map:** Built on MapLibre GL JS v6 (`maplibre-gl`) over the OpenFreeMap Fiord vector style (`globe` projection with sky atmosphere and automatic offline canvas fallback). Renders OSRM-baked curved street polylines (7–30 coordinates per corridor), WebGL-anchored amber rumor halos/`!` badges, hospital rings, pulsing blocked-hub halos, layer toggles, live cursor coordinates, and a `3D Globe` / `City` camera switcher.
- **Zero-AI Offline Manual Entry Mode:** Operators can bypass extraction manually at any time—or fall back automatically on missing API keys, parse errors, or exhausted retries—to configure hubs, asset types, and hazards directly against the deterministic NetworkX solver.
- **Fault Tolerance, Telemetry & Auditability:** Disables OpenAI SDK retries (`max_retries=0`) in favor of bounded `tenacity` exponential backoff (`max_attempts=3`, `max_delay=25.0s`, wait `1.0s`–`6.0s`) with `15.0s` extract and `20.0s` baseline timeouts; supports synthetic `429`/`503` fault injection in Settings; logs token counts (`api_usage` or `local_estimate`), commercial cost estimates, retries, and speedup vs. a `180s` manual baseline; persists all operator actions to SQLite (`backend/red_route_logs.db`) with client-side `.txt` and RFC-4180 `.csv` export; and stores runtime API key overrides server-side in `backend/.agnes_key.local` without leaking raw keys to the browser or database.

---

## System Architecture

```mermaid
flowchart TD
    subgraph S1["1. Intake & LLM Extraction"]
        T["Unstructured Radio Transcript"] --> E["POST /api/extract<br/>agnes-3.0-flash"]
        E -->|"invalid_input"| LOCK["Dispatch Locked<br/>More Intel Required"]
        E -->|"API Fault / Retries Exhausted"| MAN["Manual Entry Mode<br/>Zero-AI Offline Fallback"]
        LOCK -.->|"Operator Override"| MAN
    end

    subgraph S2["2. Human-in-the-Loop Gate"]
        E -->|"valid_intel"| HITL["Verbatim Provenance & HITL Gate<br/>Verify Hubs, Assets & Hazards"]
        MAN --> HITL
        CLICK["Map Corridor Click<br/>Direct Block Override"] --> HITL
    end

    subgraph S3["3. Deterministic Routing Engine"]
        HITL -->|"Approve & Route"| PHYS["Vehicle Physics Filter<br/>Ground vs. Air"]
        PHYS -->|"POST /api/route"| DIJK["NetworkX Dijkstra<br/>28-Hub / 57-Edge OSRM Graph"]
    end

    subgraph S4["4. Tactical Console & Safety Audit"]
        DIJK --> MAP["MapLibre 3D Console<br/>Fiord + OSRM Corridors"]
        DIJK --> LOG["SQLite Audit Log<br/>red_route_logs.db"]
        DIJK -.->|"On-Demand Audit Toggle"| BASE["AI-Only Baseline Validator<br/>POST /api/route/baseline"]
        BASE -.->|"Violation Pins & Verdict"| MAP
        BASE -.-> LOG
    end

    classDef llm fill:#2e1065,stroke:#a855f7,color:#f3e8ff,stroke-width:1.5px
    classDef fallback fill:#451a03,stroke:#f59e0b,color:#fef3c7,stroke-width:1.5px
    classDef hitl fill:#172554,stroke:#3b82f6,color:#dbeafe,stroke-width:1.5px
    classDef engine fill:#083344,stroke:#06b6d4,color:#cffafe,stroke-width:1.5px
    classDef output fill:#064e3b,stroke:#10b981,color:#d1fae5,stroke-width:1.5px
    classDef audit fill:#450a0a,stroke:#ef4444,color:#fee2e2,stroke-width:1.5px

    class T,E llm
    class LOCK,MAN fallback
    class HITL,CLICK hitl
    class PHYS,DIJK engine
    class MAP,LOG output
    class BASE audit

    style S1 fill:none,stroke:#475569,stroke-dasharray:4 4
    style S2 fill:none,stroke:#475569,stroke-dasharray:4 4
    style S3 fill:none,stroke:#475569,stroke-dasharray:4 4
    style S4 fill:none,stroke:#475569,stroke-dasharray:4 4
```

---

## Console Walkthrough

<table>
  <tr>
    <td width="50%" valign="top">
      <strong>1. 3D Globe Landing &amp; Tactical Console</strong><br />
      <img src="docs/Screenshots/Landing_page.png" alt="3D Globe landing view centered on Bengaluru beacon" />
      <br /><sub>MapLibre GL JS v6 globe projection with Bengaluru sector beacon, 4 scenario presets, and locked HITL dispatch gate on standby.</sub>
    </td>
    <td width="50%" valign="top">
      <strong>2. Verbatim Provenance &amp; HITL Verification Gate</strong><br />
      <img src="docs/Screenshots/Human%20in%20the%20loop%20implementation.png" alt="HITL review form with physics toggles, rumors, and retracted alarms" />
      <br /><sub>Dispatcher review form showing vehicle physics filters, editable hazard flags with verbatim quotes, excluded rumors, and retracted alarms.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong>3. Severed-Graph Dead-End Safety</strong><br />
      <img src="docs/Screenshots/when%20No%20Feasible%20Route.png" alt="Dead-end blockade around Bellandur returning no feasible route" />
      <br /><sub>Total blockade of neighboring hubs around Bellandur (<code>B28</code>) triggers deterministic <code>NO FEASIBLE ROUTE AVAILABLE.</code> enforcement.</sub>
    </td>
    <td width="50%" valign="top">
      <strong>4. SQLite Mission Audit Log &amp; CSV/TXT Export</strong><br />
      <img src="docs/Screenshots/Mission%20Audit%20Log%20with%20Export%20Option.png" alt="SQLite Mission Audit Log Dock with CSV and TXT export actions" />
      <br /><sub>Persisted <code>red_route_logs.db</code> dock tracking operator actions, hybrid vs. baseline modes, violation badges, latencies, costs, and <code>.txt</code>/<code>.csv</code> exports.</sub>
    </td>
  </tr>
  <tr>
    <td colspan="2" valign="top">
      <strong>5. Runtime Key Isolation &amp; Synthetic 429/503 Fault Injection</strong><br />
      <img src="docs/Screenshots/Custom%20API%20Key%20and%20Error%20Simulation.png" alt="Settings modal showing server-side API key override and 429/503 fault simulation" />
      <br /><sub>Server-side BYOK hot-swap (<code>backend/.agnes_key.local</code>) with masked key status and synthetic <code>429</code>/<code>503</code> chaos toggles for retry testing.</sub>
    </td>
  </tr>
</table>

---

## Engineering Highlights

- **On-Demand Proof-by-Falsification Benchmark:** Runs live `agnes-3.0-flash` direct routing (`POST /api/route/baseline`) against the exact same 57-edge graph and hazard set as the `< 1 ms` NetworkX solver, flagging `HALLUCINATED_EDGE`, `CROSSED_BLOCKED_ROAD`, `MATH_ERROR`, `SUBOPTIMAL (+N mins)`, `IGNORED_UNREACHABLE_TARGET`, `INVALID_ENDPOINTS_OR_EMPTY`, and `BAD_JSON` violations directly on segment midpoints.
- **57/57 OSRM-Baked Polylines & Spur Pruning:** `backend/scripts/build_bengaluru_graph.py` bakes curved driving geometries (`7–30` vertices per corridor) with CBD `via` waypoint anchoring (`Residency Road`) and `--offline-fallback` support, while `_trim_uturn_spurs()` (`backend/routing_engine.py`) strips backtracking lollipop spikes when stitching route polylines.
- **3-Tier Deterministic Alias Grounding:** `resolve_location_alias()` (`backend/grid_config.py`) normalizes colloquial hubs and multi-segment arterials through exact lookup, abbreviation expansion (`Rd`, `Hosp`, `100ft`, `ORR`), and token-overlap-guarded fuzzy matching (`SequenceMatcher >= 0.84`), rejecting unmapped names into `unmapped_locations` instead of guessing.
- **Explicit Retry Ownership & Dual Offline Fallbacks:** Disables OpenAI SDK retries (`OPENAI_SDK_MAX_RETRIES = 0`) so `tenacity` (`stop_after_attempt(3) | stop_after_delay(25.0)`) controls bounded backoff across `15.0s`/`20.0s` timeouts and `429`/`503` fault injection; paired with Zero-AI Manual Entry Mode and MapLibre's offline vector canvas (`OFFLINE_FALLBACK_STYLE`).
- **Zero-Leak Key Isolation & Sub-Second Test Suite:** Runtime API keys persist strictly in gitignored `backend/.agnes_key.local` (never echoed to responses, browser storage, or `red_route_logs.db`), verified alongside a `77`-test zero-network `pytest` suite completing in `< 1 s`.

---

## Tech Stack

| Layer | Technology | Role |
| :--- | :--- | :--- |
| **API Server** | FastAPI (`>=0.115.0`), Uvicorn (`>=0.30.0`), Pydantic (`>=2.0`) | REST endpoints, CORS middleware, schema validation, error envelopes |
| **Routing & Graph** | NetworkX (`>=3.3`), OSRM-baked JSON (`bengaluru_graph.json`) | Canonical 28-hub / 57-corridor graph, 3-tier alias map, Dijkstra, baseline auditor |
| **LLM & Resilience** | OpenAI SDK (`>=1.50.0`), Tenacity (`>=9.0.0`), HTTPX (`>=0.27.0`), `python-dotenv` (`>=1.0.1`) | OpenAI-compatible `agnes-3.0-flash` client, bounded retries, fault injection |
| **Persistence** | SQLite (`sqlite3` Python stdlib) | `mission_audit_logs` table in `backend/red_route_logs.db` |
| **Backend Testing** | `pytest` (`>=8.3.0`) | 77 mocked-LLM unit and FastAPI `TestClient` integration tests |
| **Frontend UI** | React (`^18.3.1`), TypeScript (`^5.7.2`), Vite (`^6.0.3`), Tailwind CSS (`^3.4.17`), Lucide React (`^0.468.0`) | Operations console layout, provenance highlighter, HITL controls, telemetry, log export |
| **Tactical Map** | MapLibre GL JS (`^6.22.0`), OpenFreeMap Fiord | 3D globe projection, street-level curved GeoJSON layers, WebGL rumor markers |

---

## Built-In Disaster Scenarios

Defined in `frontend/src/presets.ts` (`DEMO_PRESETS`):

| Preset | Badge | What It Stress-Tests | Expected System Behavior |
| :--- | :--- | :--- | :--- |
| **Preset 1: Contradictory Flood** | `Retraction + Rumor + Physics` | Mid-sentence MG Road retraction, confirmed Domlur/Silk Board/ORR hazards, unconfirmed Koramangala rumor, and ground vs. air physics | Retracts MG Road, blocks Domlur Flyover, Silk Board Flyover & Outer Ring Road on ground, isolates Koramangala rumor, routes ambulance `B01` → `B27` while a drone flies directly over flooded links |
| **Preset 2: Vague Invalid Intel** | `Invalid Input Gate` | Ambiguous weather chatter (`"Heavy rain near Indiranagar, visibility is really low, please advise."`) lacking destination, asset, and hazard | Sets `status="invalid_input"`, locks **Approve & Calculate Route**, displays **More Intel Required** with missing fields, and logs `INVALID_INPUT` |
| **Preset 3: Dead-End Blockade** | `Severed Graph Safety` | Complete ground and air perimeter failure around all neighbors of Bellandur / ORR (`B28`): Manipal Hospital (`B13`), Koramangala Sony Signal (`B14`), and HSR Layout (`B27`) | Removes all incident corridors to `B28` and returns `NO FEASIBLE ROUTE AVAILABLE.` without inventing a path |
| **Preset 4: Multi-Hazard Peak** | `6-Arterial Detour Stress` | Heavy rescue truck dispatch from Majestic (`B01`) to Bellandur (`B28`) with 6 major arterials blocked (`MG Road`, `Residency Road`, `Domlur Flyover`, `Old Airport Road`, `Silk Board Flyover`, `Outer Ring Road`) | Computes a valid multi-hop detour via surviving northern/southern corridors with zero blocked-road crossings |

---

## API Reference

All endpoints are exposed by `backend/main.py`:

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Returns service status (`"ok"`), active `AGNES_MODEL`, and boolean `key_configured` |
| `GET` | `/api/graph` | Returns region metadata, 28 Bengaluru hubs, 57 curved OSRM corridors, and `landmark_aliases` |
| `POST` | `/api/extract` | Parses transcript via `agnes-3.0-flash` into structured intel + provenance + telemetry; supports `simulate_error` (`"429"` \| `"503"`) |
| `POST` | `/api/route` | Runs deterministic vehicle-aware NetworkX Dijkstra (`ambulance`, `truck`, `drone`) with zero LLM calls |
| `POST` | `/api/route/baseline` | Runs on-demand AI-only baseline routing and validates path/ETA/blocks against deterministic NetworkX truth |
| `GET` | `/api/logs` | Lists persisted SQLite audit log records ordered newest-first (`limit` query param `1`–`200`, default `50`) |
| `POST` | `/api/logs` | Inserts one `AuditLogCreate` mission record into `mission_audit_logs` |
| `GET` | `/api/settings/key-status` | Returns non-sensitive key state (`has_key`, `source`: `custom_override` \| `env_default` \| `none`, `masked_hint`) |
| `POST` | `/api/settings/key` | Persists a custom Agnes API key override to `backend/.agnes_key.local` without echoing the secret |
| `DELETE` | `/api/settings/key` | Deletes `backend/.agnes_key.local` and reverts to `AGNES_API_KEY` from `backend/.env` |

---

## Project Structure

```text
REDRoute/
├── .gitignore
├── README.md
├── backend/
│   ├── .env.example
│   ├── requirements.txt
│   ├── config.py
│   ├── schemas.py
│   ├── grid_config.py
│   ├── routing_engine.py
│   ├── agnes_client.py
│   ├── key_store.py
│   ├── database.py
│   ├── main.py
│   ├── data/
│   │   └── regions/
│   │       └── bengaluru_graph.json
│   ├── scripts/
│   │   └── build_bengaluru_graph.py
│   └── tests/
│       ├── conftest.py
│       ├── test_agnes_client.py
│       ├── test_api.py
│       └── test_routing_engine.py
├── docs/
│   ├── REDRoute_bengaluru_map_blueprint.md
│   ├── REDRoute_blueprint_v2.md
│   ├── REDRoute_implementation.md
│   └── Screenshots/
│       ├── Custom API Key and Error Simulation.png
│       ├── Human in the loop implementation.png
│       ├── Landing_page.png
│       ├── Mission Audit Log with Export Option.png
│       ├── Suggesting Optimal Route with AI Comparison.png
│       └── when No Feasible Route.png
└── frontend/
    ├── index.html
    ├── package.json
    ├── package-lock.json
    ├── postcss.config.js
    ├── tailwind.config.js
    ├── tsconfig.json
    ├── vite.config.ts
    └── src/
        ├── api.ts
        ├── App.tsx
        ├── index.css
        ├── main.tsx
        ├── presets.ts
        ├── types.ts
        ├── utils/
        │   └── exportLogs.ts
        └── components/
            ├── AuditLogWindow.tsx
            ├── HeaderBar.tsx
            ├── HitlReviewForm.tsx
            ├── ProvenanceViewer.tsx
            ├── ReportInputPanel.tsx
            ├── SettingsModal.tsx
            ├── TacticalGlobeMap.tsx
            ├── TelemetryStrip.tsx
            └── ToastBanner.tsx
```

---

## Local Development Setup

### Prerequisites

- **Python:** 3.10+ (verified on Python 3.13)
- **Node.js & npm:** Node.js 18+ (verified on Node.js 24 / npm 11)
- **Agnes API Key:** Required for live `/api/extract` and `/api/route/baseline` calls (optional for offline Manual Entry Mode)

### 1. Clone the Repository

```bash
git clone https://github.com/InertGold/REDRoute.git
cd REDRoute
```

### 2. Backend Setup (`FastAPI` on `127.0.0.1:8000`)

Create and activate a virtual environment, install dependencies, configure `backend/.env` from `backend/.env.example`, and start Uvicorn:

```bash
cd backend
python -m venv .venv
```

Activate the virtual environment:

- **macOS / Linux:**
  ```bash
  source .venv/bin/activate
  ```
- **Windows (PowerShell):**
  ```powershell
  .\.venv\Scripts\Activate.ps1
  ```

Install dependencies and configure environment variables:

```bash
pip install -r requirements.txt
cp .env.example .env
```

Edit `backend/.env` with your configuration (all supported environment variables verified in `backend/config.py` and `backend/key_store.py`):

```dotenv
AGNES_API_KEY=your_agnes_api_key_here
AGNES_BASE_URL=https://apihub.agnes-ai.com/v1
AGNES_MODEL=agnes-3.0-flash
BACKEND_HOST=127.0.0.1
BACKEND_PORT=8000
FRONTEND_ORIGIN=http://localhost:5173
# Optional: region pack ID in backend/data/regions/<region_id>_graph.json
# RED_ROUTE_REGION=bengaluru
```

Start the backend server from `backend/`:

```bash
uvicorn main:app --host 127.0.0.1 --port 8000 --reload
```

### 3. Frontend Setup (`Vite` on `http://localhost:5173`)

In a second terminal:

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173` in your browser. The frontend targets `http://127.0.0.1:8000` (`frontend/src/api.ts`), and `vite.config.ts` locks the dev server to `localhost:5173`. You can also set or hot-swap the Agnes API key at runtime via the **Settings** modal (`POST /api/settings/key`), which persists the override in `backend/.agnes_key.local`.

### 4. Optional: Regenerate the Bengaluru OSRM Graph

The repository includes a pre-baked `backend/data/regions/bengaluru_graph.json`. To re-fetch driving polylines from OSRM (`router.project-osrm.org`, 1.0s pacing) and re-run graph connectivity/scenario proofs:

```bash
cd backend
python scripts/build_bengaluru_graph.py
```

To rebuild with deterministic curved geometry when offline:

```bash
python scripts/build_bengaluru_graph.py --offline-fallback
```

---

## Testing & Verification

### Backend Test Suite (`77` tests)

All backend tests mock the OpenAI/Agnes client and use isolated temporary SQLite databases and key files (`backend/tests/conftest.py`), requiring zero network access or live API credits:

```bash
cd backend
pytest -v
```

Coverage breakdown:

- `backend/tests/test_agnes_client.py` (**13 tests**): Structured JSON extraction with 3-tier alias enrichment, `invalid_input` detection, `response.usage` token tracking with `local_estimate` fallback, `tenacity` retry recovery on `429` and exhaustion on `429`/`503`, `NO_API_KEY` and malformed JSON error handling, AI-only baseline comparison (`BAD_JSON`, `CROSSED_BLOCKED_ROAD`, `MATH_ERROR`), server-side key lifecycle (`key_store.py`), and SQLite persistence (`database.py`).
- `backend/tests/test_api.py` (**17 tests**): FastAPI `TestClient` integration tests across all 10 REST endpoints (`/api/health` + CORS headers, `/api/graph`, `/api/extract` error envelopes `400`/`429`/`502`/`503`, `/api/route` ground vs. drone physics and dead-end blockade, `/api/route/baseline`, `/api/settings/key*` persistence/revert without leaking secrets, and `/api/logs` query limits, ordering, and zero-credential hygiene).
- `backend/tests/test_routing_engine.py` (**47 tests**): Graph determinism (`28` hubs, `57` curved corridors, connectivity), schema validation, prompt landmark guide coverage, 3-tier alias resolution and unknown-location rejection, `ambulance`/`truck` vs. `drone` physics (`blocks_ground` vs. `blocks_air`), U-turn spur pruning (`_append_segment_coords`), dead-end severing (`NO FEASIBLE ROUTE AVAILABLE.`), 6-arterial detour routing, and baseline path validator (`HALLUCINATED_EDGE`, `CROSSED_BLOCKED_ROAD`, `MATH_ERROR`, `SUBOPTIMAL`, `IGNORED_UNREACHABLE_TARGET`, `INVALID_ENDPOINTS_OR_EMPTY`).

### Frontend Type-Check & Build

```bash
cd frontend
npx tsc --noEmit
npm run build
```
