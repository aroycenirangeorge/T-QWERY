"""Workspace lifecycle: create, keep alive, add tables, expire, delete."""
from __future__ import annotations

from pathlib import Path
import tempfile
import time
from typing import Any
import uuid

from app.adapters.base import SqlEngineAdapter, sanitize_identifier
from app.config import MAX_TABLES, SEEDS_DIR, TTL_SECONDS
from app.errors import AppError


class WorkspaceStore:
    def __init__(self, adapter: SqlEngineAdapter) -> None:
        self.adapter = adapter  # any engine that follows the contract
        self.workspaces: dict[str, float] = {}  # workspace id -> expiry time

    def create(self) -> dict[str, Any]:
        ws_id = str(uuid.uuid4())
        self.workspaces[ws_id] = time.time() + TTL_SECONDS
        tables = [self.adapter.register_csv(ws_id, seed, seed.stem) for seed in sorted(SEEDS_DIR.glob("*.csv"))]
        return {"workspace_id": ws_id, "engine": self.adapter.engine_name, "tables": tables}

    def touch_or_404(self, ws_id: str) -> None:
        """Check the workspace is alive and restart its countdown."""
        expires = self.workspaces.get(ws_id)
        if expires is None:
            raise AppError(404, "Workspace not found")
        if time.time() > expires:
            self.delete(ws_id)
            raise AppError(410, "Workspace expired")
        self.workspaces[ws_id] = time.time() + TTL_SECONDS

    def add_table(self, ws_id: str, csv_text: str, table_name: str) -> dict[str, Any]:
        self.touch_or_404(ws_id)
        name = sanitize_identifier(table_name)
        existing = {t["table_name"] for t in self.adapter.list_tables(ws_id)}
        if name not in existing and len(existing) >= MAX_TABLES:
            raise AppError(409, f"Max {MAX_TABLES} tables per workspace")

        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "upload.csv"
            path.write_text(csv_text, encoding="utf-8")
            try:
                return self.adapter.register_csv(ws_id, path, name)
            except Exception as exc:
                raise AppError(400, f"Could not load CSV: {exc}") from exc

    def delete(self, ws_id: str) -> None:
        if self.workspaces.pop(ws_id, None) is not None:
            self.adapter.drop_workspace(ws_id)

    def sweep_expired(self) -> int:
        now = time.time()
        # list() takes a snapshot, because requests may change the dict meanwhile.
        expired = [ws_id for ws_id, expires in list(self.workspaces.items()) if now > expires]
        for ws_id in expired:
            self.delete(ws_id)
        return len(expired)

    def close(self) -> None:
        for ws_id in list(self.workspaces):
            self.delete(ws_id)
