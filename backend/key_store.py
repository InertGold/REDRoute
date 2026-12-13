from __future__ import annotations

import os
from pathlib import Path
from typing import Optional, Union

import config
from schemas import KeySourceType, KeyStatusResponse

_INITIAL_KEY_FILE = config.LOCAL_KEY_FILE
LOCAL_KEY_FILE = config.LOCAL_KEY_FILE


def _resolve_key_file(key_file: Optional[Union[Path, str]] = None) -> Path:
    """Resolve explicit key_file or fall back to module/config LOCAL_KEY_FILE."""
    if key_file is not None:
        return Path(key_file)
    if LOCAL_KEY_FILE != _INITIAL_KEY_FILE:
        return Path(LOCAL_KEY_FILE)
    return Path(config.LOCAL_KEY_FILE)


def _resolve_key_and_source(
    key_file: Optional[Union[Path, str]] = None,
) -> tuple[str, KeySourceType]:
    """Return `(active_key, source)` checking override file first, then env default."""
    resolved_path = _resolve_key_file(key_file)
    if resolved_path.is_file():
        override = resolved_path.read_text(encoding="utf-8").strip()
        if override:
            return override, "custom_override"

    env_key = os.getenv("AGNES_API_KEY", "").strip()
    if env_key:
        return env_key, "env_default"

    return "", "none"


def get_active_api_key(key_file: Optional[Union[Path, str]] = None) -> str:
    """Return active Agnes API key from override file first, else AGNES_API_KEY env."""
    key, _ = _resolve_key_and_source(key_file)
    return key


def get_key_status(
    key_file: Optional[Union[Path, str]] = None,
) -> KeyStatusResponse:
    """Return non-sensitive key presence, source, and last-4 masked hint."""
    key, source = _resolve_key_and_source(key_file)
    if not key:
        return KeyStatusResponse(has_key=False, source="none", masked_hint=None)
    return KeyStatusResponse(
        has_key=True,
        source=source,
        masked_hint=f"••••{key[-4:]}",
    )


def save_custom_key(
    api_key: str,
    key_file: Optional[Union[Path, str]] = None,
) -> KeyStatusResponse:
    """Validate, strip, and persist a custom Agnes API key override to disk."""
    if not isinstance(api_key, str):
        raise ValueError("API key must be a non-empty string.")
    cleaned = api_key.strip()
    if not cleaned:
        raise ValueError("API key must not be empty.")

    resolved_path = _resolve_key_file(key_file)
    resolved_path.parent.mkdir(parents=True, exist_ok=True)
    resolved_path.write_text(cleaned, encoding="utf-8")
    return get_key_status(resolved_path)


def delete_custom_key(
    key_file: Optional[Union[Path, str]] = None,
) -> KeyStatusResponse:
    """Remove any saved local API key override and return the reverted status."""
    resolved_path = _resolve_key_file(key_file)
    if resolved_path.is_file():
        resolved_path.unlink(missing_ok=True)
    return get_key_status(resolved_path)
