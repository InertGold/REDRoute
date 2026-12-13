import os
from pathlib import Path
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")

# --- External Agnes API ---
AGNES_BASE_URL: str = os.getenv("AGNES_BASE_URL", "https://apihub.agnes-ai.com/v1")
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

# --- Canonical 25-Node Synthetic Grid (Legacy Reference) ---
GRID_ROWS: int = 5
GRID_COLS: int = 5
GRID_SEED: int = 101
SVG_SIZE: int = 600
SVG_PADDING: int = 60
SVG_STEP: int = 120  # Produces coordinates 60, 180, 300, 420, 540

# --- Pluggable Region Pack Configuration ---
DATA_DIR: Path = BASE_DIR / "data"
REGIONS_DIR: Path = DATA_DIR / "regions"
DEFAULT_REGION_ID: str = os.getenv("RED_ROUTE_REGION", "bengaluru")
DRONE_SPEED_KMH: float = 55.0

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
