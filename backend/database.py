from __future__ import annotations

from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path
import sqlite3
from typing import Optional, Union

import config
from schemas import AuditLogCreate, AuditLogRecord

_INITIAL_DB_PATH = config.SQLITE_DB_PATH
SQLITE_DB_PATH = config.SQLITE_DB_PATH

CREATE_MISSION_AUDIT_LOGS_SQL = """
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
"""

_INSERT_AUDIT_LOG_SQL = """
INSERT INTO mission_audit_logs (
    timestamp,
    incident_id,
    raw_transcript,
    ai_extracted_json,
    operator_action,
    routing_mode,
    asset_type,
    start_node,
    target_node,
    final_route_json,
    total_time_mins,
    baseline_violations_json,
    extraction_latency_s,
    compute_latency_ms,
    actual_cost_usd,
    estimated_commercial_cost_usd,
    retries_attempted
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
"""

_SELECT_BY_ID_SQL = """
SELECT
    id,
    timestamp,
    incident_id,
    raw_transcript,
    ai_extracted_json,
    operator_action,
    routing_mode,
    asset_type,
    start_node,
    target_node,
    final_route_json,
    total_time_mins,
    baseline_violations_json,
    extraction_latency_s,
    compute_latency_ms,
    actual_cost_usd,
    estimated_commercial_cost_usd,
    retries_attempted
FROM mission_audit_logs
WHERE id = ?;
"""

_LIST_LOGS_SQL = """
SELECT
    id,
    timestamp,
    incident_id,
    raw_transcript,
    ai_extracted_json,
    operator_action,
    routing_mode,
    asset_type,
    start_node,
    target_node,
    final_route_json,
    total_time_mins,
    baseline_violations_json,
    extraction_latency_s,
    compute_latency_ms,
    actual_cost_usd,
    estimated_commercial_cost_usd,
    retries_attempted
FROM mission_audit_logs
ORDER BY id DESC
LIMIT ?;
"""


def _resolve_db_path(db_path: Optional[Union[Path, str]] = None) -> Path:
    """Resolve explicit db_path or fall back to module/config SQLITE_DB_PATH."""
    if db_path is not None:
        return Path(db_path)
    if SQLITE_DB_PATH != _INITIAL_DB_PATH:
        return Path(SQLITE_DB_PATH)
    return Path(config.SQLITE_DB_PATH)


def _connect(resolved_path: Path) -> sqlite3.Connection:
    """Open a SQLite connection configured with Row mapping and ensure parent dir exists."""
    resolved_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(resolved_path))
    conn.row_factory = sqlite3.Row
    return conn


def init_db(db_path: Optional[Union[Path, str]] = None) -> None:
    """Create the mission_audit_logs table if it does not already exist."""
    resolved_path = _resolve_db_path(db_path)
    with closing(_connect(resolved_path)) as conn:
        with conn:
            conn.execute(CREATE_MISSION_AUDIT_LOGS_SQL)


def insert_log(
    log: AuditLogCreate,
    db_path: Optional[Union[Path, str]] = None,
) -> AuditLogRecord:
    """Persist one AuditLogCreate entry with a generated UTC ISO-8601 timestamp."""
    resolved_path = _resolve_db_path(db_path)
    timestamp = datetime.now(timezone.utc).isoformat()

    with closing(_connect(resolved_path)) as conn:
        with conn:
            conn.execute(CREATE_MISSION_AUDIT_LOGS_SQL)
            cursor = conn.execute(
                _INSERT_AUDIT_LOG_SQL,
                (
                    timestamp,
                    log.incident_id,
                    log.raw_transcript,
                    log.ai_extracted_json,
                    log.operator_action,
                    log.routing_mode,
                    log.asset_type,
                    log.start_node,
                    log.target_node,
                    log.final_route_json,
                    log.total_time_mins,
                    log.baseline_violations_json,
                    log.extraction_latency_s,
                    log.compute_latency_ms,
                    log.actual_cost_usd,
                    log.estimated_commercial_cost_usd,
                    log.retries_attempted,
                ),
            )
            row = conn.execute(_SELECT_BY_ID_SQL, (cursor.lastrowid,)).fetchone()
            if row is None:
                raise RuntimeError("Inserted audit log record could not be read back.")
            return AuditLogRecord.model_validate(dict(row))


def list_logs(
    limit: int = 50,
    db_path: Optional[Union[Path, str]] = None,
) -> list[AuditLogRecord]:
    """Return persisted audit logs ordered newest-first up to `limit` rows."""
    if limit <= 0:
        return []

    resolved_path = _resolve_db_path(db_path)
    with closing(_connect(resolved_path)) as conn:
        with conn:
            conn.execute(CREATE_MISSION_AUDIT_LOGS_SQL)
        rows = conn.execute(_LIST_LOGS_SQL, (int(limit),)).fetchall()
        return [AuditLogRecord.model_validate(dict(row)) for row in rows]
