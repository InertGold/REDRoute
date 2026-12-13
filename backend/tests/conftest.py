import sys
from pathlib import Path

import pytest

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from grid_config import build_canonical_graph  # noqa: E402
from schemas import HazardInput  # noqa: E402


@pytest.fixture
def canonical_graph():
    """Return a fresh deterministic copy of the canonical 25-node disaster grid."""
    return build_canonical_graph()


@pytest.fixture
def highway9_flood_hazards() -> list[HazardInput]:
    """Return a ground-only flood on Highway 9 (S8 <-> S9)."""
    return [
        HazardInput(
            location="Highway 9",
            hazard="knee-deep flood water",
            blocks_ground=True,
            blocks_air=False,
            evidence_quote="Highway 9 is flooded; ambulances cannot pass.",
        )
    ]


@pytest.fixture
def highway9_air_and_ground_hazards() -> list[HazardInput]:
    """Return a severe hazard on Highway 9 that blocks both ground and air assets."""
    return [
        HazardInput(
            location="Highway 9",
            hazard="downed power lines and chemical smoke plume",
            blocks_ground=True,
            blocks_air=True,
            evidence_quote="Power lines and toxic smoke block Highway 9 air and ground.",
        )
    ]
