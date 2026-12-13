import sys
import time
from pathlib import Path
from types import SimpleNamespace
from typing import Any, Callable, Optional

import pytest

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import agnes_client  # noqa: E402
import config  # noqa: E402
import database  # noqa: E402
import key_store  # noqa: E402
from grid_config import build_canonical_graph  # noqa: E402
from schemas import HazardInput  # noqa: E402


@pytest.fixture
def canonical_graph():
    """Return a fresh deterministic copy of the 28-hub Bengaluru arterial road network."""
    return build_canonical_graph()


@pytest.fixture
def scenario1_flood_hazards() -> list[HazardInput]:
    """Scenario 1 hazards: Domlur Flyover collapsed + Silk Board Flyover & ORR flooded."""
    return [
        HazardInput(
            location="Domlur Flyover",
            hazard="flyover structural collapse",
            blocks_ground=True,
            blocks_air=False,
            evidence_quote="Domlur Flyover has collapsed; no ground traffic.",
        ),
        HazardInput(
            location="Silk Board Flyover",
            hazard="knee-deep flood water",
            blocks_ground=True,
            blocks_air=False,
            evidence_quote="Silk Board Flyover is flooded; ground vehicles blocked.",
        ),
        HazardInput(
            location="Outer Ring Road",
            hazard="waterlogging across ORR carriageway",
            blocks_ground=True,
            blocks_air=False,
            evidence_quote="Outer Ring Road is flooded; drones can still fly over.",
        ),
    ]


@pytest.fixture
def silk_board_air_and_ground_hazards() -> list[HazardInput]:
    """Return a severe hazard on Silk Board Flyover & Koramangala blocking ground and air."""
    return [
        HazardInput(
            location="Silk Board Flyover",
            hazard="downed high-voltage lines and chemical smoke plume",
            blocks_ground=True,
            blocks_air=True,
            evidence_quote="High-voltage wires and chemical smoke block Silk Board Flyover air and ground.",
        )
    ]


def make_mock_chat_completion(
    content: str,
    prompt_tokens: Optional[int] = 318,
    completion_tokens: Optional[int] = 146,
    include_usage: bool = True,
) -> SimpleNamespace:
    """Create a mock OpenAI ChatCompletion response object without network calls."""
    usage = (
        SimpleNamespace(
            prompt_tokens=prompt_tokens,
            completion_tokens=completion_tokens,
        )
        if include_usage
        else None
    )
    return SimpleNamespace(
        choices=[SimpleNamespace(message=SimpleNamespace(content=content))],
        usage=usage,
    )


class MockOpenAIController:
    """Configurable mock for agnes_client.OpenAI recording init & create calls."""

    def __init__(self) -> None:
        self.init_calls: list[dict[str, Any]] = []
        self.create_calls: list[dict[str, Any]] = []
        self._outcomes: list[Any] = []
        self._default_handler: Optional[Callable[[dict[str, Any]], Any]] = None

    def set_outcomes(self, *outcomes: Any) -> None:
        self._outcomes = list(outcomes)

    def set_handler(self, handler: Callable[[dict[str, Any]], Any]) -> None:
        self._default_handler = handler

    def next_response(self, kwargs: dict[str, Any]) -> Any:
        self.create_calls.append(kwargs)
        if self._outcomes:
            outcome = self._outcomes.pop(0)
            if isinstance(outcome, BaseException):
                raise outcome
            if callable(outcome):
                return outcome(kwargs)
            return outcome
        if self._default_handler is not None:
            return self._default_handler(kwargs)
        raise AssertionError("MockOpenAIController has no configured outcome.")


@pytest.fixture
def temp_db_path(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """Provide an isolated temporary SQLite database path and initialize its schema."""
    db_path = tmp_path / "test_red_route_logs.db"
    monkeypatch.setattr(config, "SQLITE_DB_PATH", db_path)
    monkeypatch.setattr(database, "SQLITE_DB_PATH", db_path)
    database.init_db(db_path)
    return db_path


@pytest.fixture
def temp_key_file(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """Provide an isolated temporary local key override file with clean env."""
    key_path = tmp_path / ".agnes_key.local"
    monkeypatch.setattr(config, "LOCAL_KEY_FILE", key_path)
    monkeypatch.setattr(key_store, "LOCAL_KEY_FILE", key_path)
    monkeypatch.delenv("AGNES_API_KEY", raising=False)
    return key_path


@pytest.fixture
def agnes_env_key(temp_key_file: Path, monkeypatch: pytest.MonkeyPatch) -> str:
    """Configure a deterministic test AGNES_API_KEY in the isolated environment."""
    test_key = "sk-test-env-key-9876"
    monkeypatch.setenv("AGNES_API_KEY", test_key)
    return test_key


@pytest.fixture
def fast_tenacity_sleep(monkeypatch: pytest.MonkeyPatch) -> list[float]:
    """Patch time.sleep so tenacity retries execute instantly while recording wait intervals."""
    sleep_calls: list[float] = []
    monkeypatch.setattr(time, "sleep", lambda seconds: sleep_calls.append(seconds))
    return sleep_calls


@pytest.fixture
def mock_agnes_openai(
    monkeypatch: pytest.MonkeyPatch,
    agnes_env_key: str,
) -> MockOpenAIController:
    """Patch agnes_client.OpenAI with a controllable zero-network mock client."""
    controller = MockOpenAIController()

    class _FakeCompletions:
        def create(self, **kwargs: Any) -> Any:
            return controller.next_response(kwargs)

    class _FakeChat:
        def __init__(self) -> None:
            self.completions = _FakeCompletions()

    class _FakeOpenAI:
        def __init__(self, **kwargs: Any) -> None:
            controller.init_calls.append(kwargs)
            self.chat = _FakeChat()

    monkeypatch.setattr(agnes_client, "OpenAI", _FakeOpenAI)
    return controller
