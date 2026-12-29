"""The contract every SQL engine follows, plus the behaviour they all share."""
from __future__ import annotations

from abc import ABC, abstractmethod
from decimal import Decimal
from pathlib import Path
import re
import threading
import time
from typing import Any


def sanitize_identifier(raw: str, fallback: str = "table") -> str:
    """Turn any text into a safe table or column name."""
    cleaned = re.sub(r"[^a-zA-Z0-9_]+", "_", raw.strip().lower()).strip("_") or fallback
    if cleaned[0].isdigit():
        cleaned = f"t_{cleaned}"
    return cleaned


def unique_names(names: list[str]) -> list[str]:
    """Rename repeated columns (a, a -> a, a_2) so no value is lost in a row dict."""
    result: list[str] = []
    for name in names:
        candidate, n = name, 2
        while candidate in result:
            candidate, n = f"{name}_{n}", n + 1
        result.append(candidate)
    return result


def _json_value(value: Any) -> Any:
    # DECIMAL must stay a number, otherwise charts treat it as text.
    return float(value) if isinstance(value, Decimal) else value


class SqlEngineAdapter(ABC):
    """Public methods lock the workspace, then call the engine-specific hooks.

    One database connection cannot safely serve two threads at once, so requests
    for the same workspace take turns. Different workspaces still run in parallel.
    """

    engine_name: str

    def __init__(self) -> None:
        self._locks: dict[str, threading.Lock] = {}
        self._locks_guard = threading.Lock()

    def _lock_for(self, workspace_id: str) -> threading.Lock:
        with self._locks_guard:
            return self._locks.setdefault(workspace_id, threading.Lock())

    def register_csv(self, workspace_id: str, csv_path: Path, table_name: str) -> dict[str, Any]:
        """Load a CSV into the workspace and return table metadata."""
        with self._lock_for(workspace_id):
            return self._register_csv(workspace_id, csv_path, sanitize_identifier(table_name))

    def list_tables(self, workspace_id: str) -> list[dict[str, Any]]:
        """List tables and column schemas in the workspace."""
        with self._lock_for(workspace_id):
            return self._list_tables(workspace_id)

    def execute(self, workspace_id: str, sql: str, max_rows: int = 1000) -> dict[str, Any]:
        """Run SQL and return the same result shape for every engine."""
        with self._lock_for(workspace_id):
            started = time.perf_counter()
            names, fetched = self._run(workspace_id, sql, max_rows + 1)
            elapsed_ms = round((time.perf_counter() - started) * 1000.0, 2)

        columns = unique_names(names)
        rows = [dict(zip(columns, map(_json_value, row))) for row in fetched[:max_rows]]
        return {
            "columns": columns,
            "rows": rows,
            "row_count": len(rows),
            "truncated": len(fetched) > max_rows,
            "execution_time_ms": elapsed_ms,
            "engine": self.engine_name,
        }

    def drop_workspace(self, workspace_id: str) -> None:
        """Destroy all session data for the workspace."""
        with self._lock_for(workspace_id):
            self._drop_workspace(workspace_id)
        with self._locks_guard:
            self._locks.pop(workspace_id, None)

    @abstractmethod
    def _register_csv(self, workspace_id: str, csv_path: Path, table: str) -> dict[str, Any]: ...

    @abstractmethod
    def _list_tables(self, workspace_id: str) -> list[dict[str, Any]]: ...

    @abstractmethod
    def _run(self, workspace_id: str, sql: str, limit: int) -> tuple[list[str], list[tuple]]:
        """Return column names and at most `limit` rows."""

    @abstractmethod
    def _drop_workspace(self, workspace_id: str) -> None: ...
