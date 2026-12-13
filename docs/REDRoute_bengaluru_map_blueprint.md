# RED Route — Real-World Bengaluru Map & 3D Globe Upgrade Blueprint

**Branch:** `feat/bengaluru-real-map`  
**Target Stack:** FastAPI + NetworkX + SQLite (Backend) · React 18 + TypeScript + Tailwind CSS v3 + MapLibre GL JS + OpenFreeMap Fiord (Frontend)

---

## 1. Upgrade Objective & Preservation Boundary

This blueprint upgrades **RED Route** from the synthetic 25-node SVG grid (`S1`–`S25`) to an **interactive, rotating 3D Globe → Bengaluru street-level tactical map** powered by **MapLibre GL JS** and **OpenFreeMap Fiord**, backed by a real-world **Bengaluru Arterial Road Graph** with baked curved street geometry.

| Layer | Preserved Unchanged | Upgraded in This Feature |
| :--- | :--- | :--- |
| **Core Architecture** | FastAPI REST contract (all 10 `/api/*` endpoints), SQLite `mission_audit_logs`, BYOK `key_store.py`, `tenacity` retries + `429`/`503` fault injection, Provenance Highlighter, HITL Gate, Telemetry Strip, `.txt`/`.csv` Export | Pluggable region loader (`backend/data/regions/bengaluru_graph.json`), curved GeoJSON polylines, real `km` + `mins`, real `[lng, lat]` violation midpoints |
| **Routing Engine** | Deterministic NetworkX Dijkstra, vehicle-aware physics (`ambulance`/`truck` vs. `drone`), dead-end safety (`NO FEASIBLE ROUTE AVAILABLE.`), adversarial AI-Only Baseline validator | 28 real Bengaluru hubs (`B01`–`B28`) + ~56 named arterial roads (`MG Road`, `Silk Board Flyover`, `Outer Ring Road`, `Hosur Road`, `Residency Road`, etc.) with 3-tier alias & street-name resolution |
| **Frontend Map & Layout** | `types.ts` contract discipline, zero browser-storage API keys, `SettingsModal`, `ToastBanner`, `ProvenanceViewer`, `HitlReviewForm`, `AuditLogWindow` | Replaces `DisasterGridMap.tsx` with `TacticalGlobeMap.tsx` (Fiord 3D Globe ↔ Street Map), upgrades `App.tsx` to a map-first Palantir-style Command Console, adds click-on-road HITL blocking, updates `presets.ts` to Bengaluru scenarios |

---

## 2. Backend Upgrade Blueprint (Phase A)

### 2.1 Pluggable Region Pack (`backend/data/regions/bengaluru_graph.json`)
Geographic data is structured as a pluggable region pack so expanding to future cities (Mumbai, Delhi, global zones) requires only dropping in another JSON file without modifying `routing_engine.py`.

* **One-Time Builder Script (`backend/scripts/build_bengaluru_graph.py`):**
  * Defines **28 canonical Bengaluru hubs** (`B01`–`B28`) with verified WGS-84 `[lng, lat]` coordinates, `name`, `category` (`hq` | `hospital` | `junction` | `shelter` | `hub`), and common `aliases`:
    * **Central / HQ:** `B01` Majestic / Command HQ (`[77.5713, 12.9767]`, `hq`), `B02` Cubbon Park, `B03` MG Road, `B04` Church Street, `B05` Shivajinagar, `B06` Richmond Circle, `B07` Lalbagh, `B08` Victoria Hospital (KR Market, `hospital`), `B09` Shantinagar.
    * **East / Hospitals:** `B10` Ulsoor, `B11` Indiranagar 100ft Rd, `B12` Domlur Flyover, `B13` Manipal Hospital (Old Airport Rd, `hospital`), `B14` Koramangala Sony Signal, `B15` St. John's Hospital (`hospital`).
    * **South / Outer Ring:** `B16` Silk Board Junction, `B17` BTM Layout, `B18` Jayanagar 4th Block, `B19` Dairy Circle, `B26` Banashankari, `B27` HSR Layout, `B28` Bellandur / ORR.
    * **North / West:** `B20` Mekhri Circle, `B21` Hebbal Flyover, `B22` Yeshwanthpur, `B23` Malleswaram, `B24` Rajajinagar, `B25` Vijayanagar.
  * Defines **~54–60 bidirectional arterial corridors** connecting adjacent hubs with authentic road names (`Silk Board Flyover`, `Outer Ring Road`, `Hosur Road`, `MG Road`, `Residency Road`, `Kasturba Road`, `100ft Road`, `Old Airport Road`, `Domlur Flyover`, `Bannerghatta Road`, `JC Road`, `Ballari Road`, `Sarjapur Road`, `Mysore Road`, etc.) plus alias lists (`ORR`, `MG Rd`, `100 Feet Road`).
  * Calls public OSRM (`https://router.project-osrm.org/route/v1/driving/{lng1},{lat1};{lng2},{lat2}?overview=simplified&geometries=geojson`) **once during generation** to bake curved real street `coords: [[lng, lat], ...]`, real `distance_km`, and travel `weight` (minutes) into `bengaluru_graph.json`, with a multi-waypoint fallback if OSRM rate-limits any segment.
  * Runtime routing reads **only** the local JSON file (`< 1 ms`, 100% offline-capable).

### 2.2 Schema Extensions (`backend/schemas.py`)
Extend existing Pydantic v2 models while keeping all 10 endpoint URLs and error envelopes identical:

* `GraphNode`: add `name: str`, `lat: float`, `lng: float`, `category: str = "junction"`, `aliases: list[str]`. Keep `x`/`y` mapped to `lng`/`lat` for clean compatibility.
* `GraphEdge`: add `distance_km: float`, `coords: list[list[float]]` (`[[lng, lat], ...]`), `aliases: list[str]`, keeping `u`, `v`, `weight` (minutes), and `label` (primary street name).
* `GraphDefinitionResponse`: add `region_id: str = "bengaluru"`, `region_name: str = "Bengaluru, India"`, `center: list[float] = [77.5946, 12.9716]`.
* `RouteResponse`: add `total_distance_km: Optional[float] = None`, `route_geometry: list[list[float]]`, `excluded_edges_count: int = 0`, `route_street_names: list[str]`.
* `ViolationSegment`: add `midpoint_lng: Optional[float] = None`, `midpoint_lat: Optional[float] = None`.
* `BaselineRouteResponse`: add `ai_route_geometry: list[list[float]]`.
* Update default `start_node` from `"S1"` to `"B01"` (Majestic / Command HQ) in `ExtractedIntelResponse`, `RouteRequest`, and `BaselineRouteRequest`.

### 2.3 Resolution, Physics & Baseline Validation (`grid_config.py`, `routing_engine.py`, `agnes_client.py`)
* **3-Tier Location Alias Resolver (`resolve_location_alias`):**
  1. Exact normalized match on hub ID (`B01`..`B28`), hub name/alias (`"Majestic"`, `"Command HQ"`, `"Manipal Hospital"`), or corridor street name/alias (`"Silk Board Flyover"`, `"ORR"`, `"Residency Road"`).
  2. Multi-edge street support: if a road name spans multiple consecutive segments (e.g., `"Outer Ring Road"` or `"Hosur Road"`), blocking that street returns and blocks **all** segments carrying that street name/alias.
  3. Case/punctuation-normalized fuzzy fallback (`"mg rd"` → `MG Road`); genuinely unknown places return `None` and surface transparently in `unmapped_locations`.
* **Vehicle-Aware Geometry:**
  * `ambulance` / `truck`: filters out edges/nodes where `blocks_ground=True`, stitches the exact directional curved `coords` of every traversed corridor into `route_geometry`, sums `total_distance_km` and `weight` (`mins`), and populates `excluded_edges_count` and `route_street_names`.
  * `drone`: filters out **only** hazards where `blocks_air=True`, computes aerial Haversine-based travel time and distance over valid air corridors, and outputs direct hub-to-hub aerial `route_geometry` so the map visibly shows the drone flying straight over flooded streets.
* **Real-World Baseline Midpoints:** `validate_baseline_path()` computes exact `[midpoint_lng, midpoint_lat]` along the real road polyline for `CROSSED_BLOCKED_ROAD` (or geographic midpoint between hubs for `HALLUCINATED_EDGE`) so MapLibre drops red `X` violation pins directly onto the offending Bengaluru street.
* **Prompt Sync (`agnes_client.py`):** `get_prompt_landmark_guide()` automatically feeds Agnes the 28 Bengaluru hubs and named arterial corridors so extraction and baseline prompts stay 100% synchronized with `bengaluru_graph.json`.

### 2.4 Mathematical Verification of 4 Bengaluru Demo Scenarios
Unit tests must mathematically verify:
1. **Scenario 1 (Contradictory Flood & Drone Physics):** `MG Road` washout retracted, `Domlur Flyover` collapsed (`blocks_ground=True`), `Silk Board Flyover` / `Outer Ring Road` knee-deep flood (`blocks_ground=True, blocks_air=False`), `Koramangala` unconfirmed rumor, `Majestic (B01)` → `HSR Layout (B27)` or `Manipal Hospital (B13)`. Ambulance **must** detour with strictly higher travel time than Drone flying directly over the flooded corridor.
2. **Scenario 2 (Vague Intel):** Returns `invalid_input` with `missing_requirements`.
3. **Scenario 3 (Dead-End Blockade):** Blocking all immediate hubs/roads into `Bellandur (B28)` or `Victoria Hospital (B08)` returns `route=None` and `error="NO FEASIBLE ROUTE AVAILABLE."`.
4. **Scenario 4 (Multi-Hazard Peak Load):** Blocking 6 named Bengaluru arterials still finds a valid multi-hop detour across the city.

---

## 3. Frontend Upgrade Blueprint (Phase B)

### 3.1 MapLibre GL JS + OpenFreeMap Fiord Setup
* **Package:** Install `maplibre-gl` (single WebGL library handling both 3D Globe and street-level vector tiles; zero map API keys needed).
* **Vite Worker Registration:** Explicitly register MapLibre's worker URL before map initialization so Vite dev and production builds bundle cleanly:
  ```ts
  import { Map, setWorkerUrl } from 'maplibre-gl';
  import 'maplibre-gl/dist/maplibre-gl.css';
  import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
  setWorkerUrl(workerUrl);
  ```
* **Basemap & 3D Globe Atmosphere:** Load `style: 'https://tiles.openfreemap.org/styles/fiord'`. Inside `map.on('style.load')`, call `map.setProjection({ type: 'globe' })` and `map.setSky({ 'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 1, 5, 1, 7, 0] })` (do not call Mapbox's `setFog()`). Style the map container with a deep radial space backdrop (`#050a14` → `#020409`) so the globe floats cleanly in dark space.
* **Offline Auditorium Failsafe:** Render all 28 Bengaluru hubs and ~56 curved arterial corridors as local GeoJSON sources from `GET /api/graph`. If venue Wi-Fi drops and OpenFreeMap tiles fail to load, the local vector road network, hazards, and routes still render crisply over the Fiord-toned dark canvas.

### 3.2 Zero-Fight Camera State Machine (`TacticalGlobeMap.tsx`)

| Trigger | Camera Action |
| :--- | :--- |
| **Initial Page Load** | Centered over India (`[77.5946, 18.0]`), `zoom: 2.1`, `pitch: 15`, gentle idle orbital longitude spin (`requestAnimationFrame`), pulsing red/cyan **`BENGALURU`** beacon visible on the globe. |
| **User Wheel / Drag / Touch** | **Immediately cancels idle spin** (`isSpinning = false`) so the user can freely zoom in/out with scroll wheel and pan anywhere on Earth without camera fight. |
| **Click `City` Pill or `BENGALURU` Beacon** | Stops spin and runs `map.flyTo({ center: [77.5946, 12.9716], zoom: 12.2, pitch: 25, duration: 2200 })`. |
| **Click `3D Globe` Pill** | Runs `map.flyTo({ center: [77.5946, 18.0], zoom: 2.1, pitch: 15, bearing: 0, duration: 2000 })` and resumes gentle orbital spin once settled. |
| **`Approve & Calculate Route` / `Recalculate`** | Stops spin, computes tight `LngLatBounds` covering `start`, `target`, `route_geometry`, and blocked hazards, and runs `map.fitBounds(bounds, { padding: 80, maxZoom: 14.2, duration: 1800 })` so Point A, Point B, and blocked Street C frame cleanly at readable street level. |

### 3.3 Map GeoJSON Layers & Click-to-Block HITL Override
1. **Base Arterial Web (Subtle):** Translucent slate-cyan lines (`#334155`, opacity `0.45`) tracing all ~56 Bengaluru corridors; widens on hover with pointer cursor.
2. **Click-on-Road Popup (Direct HITL Control):** Clicking any arterial corridor opens a compact dark MapLibre popup displaying road name, `distance_km`, `mins`, and a one-click **`Block Ground` / `Clear Hazard`** button wired directly into `HitlReviewForm` (flipping `isDraftEdited = true`).
3. **Confirmed Blocked Roads & Nodes:** Bold dashed red lines (`#ef4444`, `line-width: 5`) + glowing red hazard rings on blocked hubs.
4. **Unconfirmed Rumor Zones:** Dashed amber caution circles (`#f59e0b`) around rumored hubs (e.g., Koramangala).
5. **Hybrid Optimal Route:**
   * **Ground (`ambulance`/`truck`):** Multi-layer glowing solid cyan-blue curved street polyline (`#38bdf8` outer glow + `#0ea5e9` core, `width: 5`).
   * **Air (`drone`):** Glowing emerald dashed aerial corridor (`#10b981`) cutting straight across flooded streets.
6. **AI-Only Baseline Overlay (On-Demand):** Dashed orange line (`#f97316`, `line-dasharray: [2.5, 1.5]`) + HTML `Marker` circular red **`X`** badges pinned at `[midpoint_lng, midpoint_lat]` with hover tooltip showing `CROSSED_BLOCKED_ROAD` or `HALLUCINATED_EDGE`.
7. **Dead-End Safety Overlay:** High-contrast translucent crimson HUD banner (`NO FEASIBLE ROUTE AVAILABLE.`) over the map when `hybridRoute.error` is set.
8. **Floating Map HUD Controls:**
   * Top-left: **`3D Globe` / `City`** mode toggle + collapsible **Layers** checklist (`Corridors`, `Hubs`, `Hazards`, `Rumors`, `Hybrid Route`, `AI Baseline`).
   * Top-right: **AI-Only Baseline Overlay** toggle switch + compact side-by-side Verdict pill (Hybrid `km / mins / ms` vs. AI-Only violations).
   * Bottom-left: Live cursor `LAT / LNG` coordinates + `REGION: BENGALURU · GLOBAL PACKS READY` badge.

### 3.4 Palantir-Style Map-First Command Layout (`App.tsx`)
* **Top Command Header (`HeaderBar.tsx`) + Inline KPI Strip:** `RED ROUTE` mark, live telemetry pills (`BLOCKED CORRIDORS`, `AGNES LATENCY`, `DIJKSTRA ms`, `TOKENS / $0.00`, `SPEEDUP`), `Key Status`, fault-injection badge, and `Settings`.
* **Main Split Workspace (Viewport-Focused):**
  * **Left Rail (~36–38% width, independently scrollable):** Compact `ReportInputPanel` (with 4 Bengaluru preset chips) → `ProvenanceViewer` → `HitlReviewForm` (dropdowns showing real Bengaluru names like `B01 — Majestic / Command HQ`, `B13 — Manipal Hospital`, `B16 — Silk Board Junction`, `B27 — HSR Layout`).
  * **Right Canvas (~62–64% width, tall viewport-locked):** Full-bleed `TacticalGlobeMap.tsx` with floating glass HUDs.
* **Bottom Dock (Collapsible):** Compact `AuditLogWindow` drawer showing recent SQLite mission logs with one-click **Export `.txt`** and **Export `.csv`**.

---

## 4. Two-Phase Execution Map & Git Checkpoints

| Phase | Files Created / Modified | Verification Gate |
| :--- | :--- | :--- |
| **Phase A (Backend)** | Create `backend/scripts/build_bengaluru_graph.py`, `backend/data/regions/bengaluru_graph.json`; update `backend/schemas.py`, `backend/grid_config.py`, `backend/routing_engine.py`, `backend/agnes_client.py`, `backend/tests/*` | `pytest -v` passes 100% (0 live LLM calls) + verified curved polylines (`> 2` coords/edge) + ambulance-vs-drone math verified |
| **Phase B (Frontend)** | Update `frontend/package.json` (`maplibre-gl`), `frontend/src/types.ts`, `frontend/src/presets.ts`, `frontend/src/components/HitlReviewForm.tsx`, `frontend/src/App.tsx`; create `frontend/src/components/TacticalGlobeMap.tsx` (deprecate/remove `DisasterGridMap.tsx`) | `npm install`, `npx tsc --noEmit`, `npm run build` all exit 0; live Chrome test of 3D Globe spin → scroll zoom → Bengaluru route fly-in → AI Baseline overlay |