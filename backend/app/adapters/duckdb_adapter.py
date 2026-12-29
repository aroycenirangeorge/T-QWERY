"""One private in-memory DuckDB database per workspace."""
from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
import shutil
import tempfile
from typing import Any

import duckdb

from app.adapters.base import SqlEngineAdapter


@dataclass
class _Session:
    conn: duckdb.DuckDBPyConnection
    folder: Path  # the only directory this connection is allowed to read


def _quote(name: str) -> str:
    return '"' + name.replace('"', '""') + '"'


class DuckDBAdapter(SqlEngineAdapter):
    engine_name = "duckdb"

    def __init__(self) -> None:
        super().__init__()
        self._sessions: dict[str, _Session] = {}

    def _session(self, workspace_id: str) -> _Session:
        session = self._sessions.get(workspace_id)
        if session is None:
            folder = Path(tempfile.mkdtemp(prefix="tqwery_")).resolve()
            conn = duckdb.connect(":memory:")
            # Users type their own SQL, so block access to the server's files and network.
            conn.execute(f"SET allowed_directories = ['{folder.as_posix()}/']")
            conn.execute("SET enable_external_access = false")
            conn.execute("SET lock_configuration = true")
            session = self._sessions[workspace_id] = _Session(conn, folder)
        return session

    def _describe(self, conn: duckdb.DuckDBPyConnection, table: str) -> dict[str, Any]:
        row_count = conn.execute(f"SELECT COUNT(*) FROM {_quote(table)}").fetchone()[0]
        columns = [
            {"name": r[0], "type": r[1], "nullable": True}
            for r in conn.execute(f"DESCRIBE {_quote(table)}").fetchall()
        ]
        return {"table_name": table, "row_count": int(row_count), "columns": columns}

    def _register_csv(self, workspace_id: str, csv_path: Path, table: str) -> dict[str, Any]:
        session = self._session(workspace_id)
        staged = session.folder / "upload.csv"
        shutil.copyfile(csv_path, staged)
        try:
            session.conn.execute(
                f"CREATE OR REPLACE TABLE {_quote(table)} AS "
                "SELECT * FROM read_csv_auto(?, header=True)",
                [staged.as_posix()],
            )
        finally:
            staged.unlink(missing_ok=True)
        return self._describe(session.conn, table)

    def _list_tables(self, workspace_id: str) -> list[dict[str, Any]]:
        conn = self._session(workspace_id).conn
        names = [r[0] for r in conn.execute("SHOW TABLES").fetchall()]
        return [self._describe(conn, name) for name in names]

    def _run(self, workspace_id: str, sql: str, limit: int) -> tuple[list[str], list[tuple]]:
        cursor = self._session(workspace_id).conn.execute(sql)
        names = [d[0] for d in (cursor.description or [])]
        return names, cursor.fetchmany(limit) if names else []

    def _drop_workspace(self, workspace_id: str) -> None:
        session = self._sessions.pop(workspace_id, None)
        if session is not None:
            session.conn.close()
            shutil.rmtree(session.folder, ignore_errors=True)
