from __future__ import annotations

import csv
import logging
from pathlib import Path
import re
from typing import Any
from urllib.parse import unquote, urlsplit
import uuid

from app.adapters.base import SqlEngineAdapter, sanitize_identifier, unique_names

try:
    import pymysql
except ImportError:  # pragma: no cover
    pymysql = None  # type: ignore[assignment]


logger = logging.getLogger(__name__)


def _schema_name(workspace_id: str) -> str:
    try:
        hex_part = uuid.UUID(workspace_id).hex
    except ValueError:
        hex_part = re.sub(r"[^a-zA-Z0-9]+", "_", workspace_id).strip("_").lower()[:48] or "session"
    return f"ws_{hex_part}"[:64]


def _parse_dsn(dsn: str) -> dict[str, Any]:
    normalized = dsn.strip()
    if normalized.startswith("mysql+pymysql://"):
        normalized = "mysql://" + normalized[len("mysql+pymysql://") :]
    parsed = urlsplit(normalized)
    if parsed.scheme != "mysql" or not parsed.hostname:
        raise ValueError("MYSQL_DSN must use mysql:// or mysql+pymysql:// with a host")
    return {
        "host": parsed.hostname,
        "port": parsed.port or 3306,
        "user": unquote(parsed.username or ""),
        "password": unquote(parsed.password or ""),
        "database": parsed.path.lstrip("/") or None,
    }


def is_mysql_reachable(dsn: str | None, connect_timeout: float = 1.5) -> bool:
    if not dsn or not dsn.strip() or pymysql is None:
        return False
    conn = None
    try:
        cfg = _parse_dsn(dsn)
        conn = pymysql.connect(
            host=cfg["host"],
            port=cfg["port"],
            user=cfg["user"],
            password=cfg["password"],
            connect_timeout=connect_timeout,
            read_timeout=connect_timeout,
            write_timeout=connect_timeout,
            autocommit=True,
        )
        with conn.cursor() as cur:
            cur.execute("SELECT 1")
            cur.fetchone()
        return True
    except Exception:
        return False
    finally:
        if conn is not None:
            try:
                conn.close()
            except Exception:
                pass


def _infer_mysql_type(values: list[str]) -> str:
    non_empty = [v.strip() for v in values if v is not None and v.strip() != ""]
    if not non_empty:
        return "VARCHAR(255)"
    if all(re.fullmatch(r"[+-]?\d+", v) for v in non_empty):
        return "BIGINT"
    try:
        for v in non_empty:
            float(v)
        return "DOUBLE"
    except ValueError:
        pass
    max_len = max(len(v) for v in non_empty)
    return "TEXT" if max_len > 255 else "VARCHAR(255)"


def _coerce_value(val: str, col_type: str) -> Any:
    trimmed = val.strip() if isinstance(val, str) else val
    if trimmed == "" or trimmed is None:
        return None
    if col_type == "BIGINT":
        return int(trimmed)
    if col_type == "DOUBLE":
        return float(trimmed)
    return trimmed


class MySQLAdapter(SqlEngineAdapter):
    """One MySQL schema (ws_<hex>) per workspace."""

    engine_name = "mysql"

    def __init__(self, dsn: str, connect_timeout: float = 3.0) -> None:
        if pymysql is None:
            raise RuntimeError("pymysql is required for MySQLAdapter")
        super().__init__()
        self.dsn = dsn
        self._cfg = _parse_dsn(dsn)
        self._connect_timeout = connect_timeout
        self._conns: dict[str, Any] = {}

    def _connect(self) -> Any:
        return pymysql.connect(
            host=self._cfg["host"],
            port=self._cfg["port"],
            user=self._cfg["user"],
            password=self._cfg["password"],
            connect_timeout=self._connect_timeout,
            autocommit=True,
            charset="utf8mb4",
        )

    def _ensure_schema(self, workspace_id: str) -> tuple[Any, str]:
        schema = _schema_name(workspace_id)
        conn = self._conns.get(workspace_id)
        if conn is None or not conn.open:
            conn = self._conns[workspace_id] = self._connect()
            with conn.cursor() as cur:
                cur.execute(
                    f"CREATE DATABASE IF NOT EXISTS `{schema}` "
                    "CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
                )
        with conn.cursor() as cur:
            cur.execute(f"USE `{schema}`")
        return conn, schema

    def _register_csv(self, workspace_id: str, csv_path: Path, safe_table: str) -> dict[str, Any]:
        conn, schema = self._ensure_schema(workspace_id)

        with csv_path.open("r", encoding="utf-8-sig", newline="") as f:
            reader = list(csv.reader(f))
        if not reader:
            raise ValueError(f"CSV file is empty: {csv_path}")

        raw_headers = reader[0]
        col_names = unique_names(
            [sanitize_identifier(h, fallback=f"col_{i}") for i, h in enumerate(raw_headers)]
        )
        data_rows = [r for r in reader[1:] if any(c.strip() for c in r)]

        col_types = [
            _infer_mysql_type([r[i] if i < len(r) else "" for r in data_rows])
            for i in range(len(col_names))
        ]
        col_defs = ", ".join(f"`{name}` {ctype} NULL" for name, ctype in zip(col_names, col_types))

        with conn.cursor() as cur:
            cur.execute(f"DROP TABLE IF EXISTS `{safe_table}`")
            cur.execute(f"CREATE TABLE `{safe_table}` ({col_defs})")

            if data_rows:
                placeholders = ", ".join(["%s"] * len(col_names))
                col_list = ", ".join(f"`{name}`" for name in col_names)
                payload = [
                    tuple(
                        _coerce_value(r[i] if i < len(r) else "", col_types[i])
                        for i in range(len(col_names))
                    )
                    for r in data_rows
                ]
                cur.executemany(
                    f"INSERT INTO `{safe_table}` ({col_list}) VALUES ({placeholders})",
                    payload,
                )

        return {
            "table_name": safe_table,
            "row_count": len(data_rows),
            "columns": [
                {"name": name, "type": ctype, "nullable": True}
                for name, ctype in zip(col_names, col_types)
            ],
        }

    def _list_tables(self, workspace_id: str) -> list[dict[str, Any]]:
        conn, schema = self._ensure_schema(workspace_id)
        out: list[dict[str, Any]] = []
        with conn.cursor() as cur:
            cur.execute(
                "SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = %s ORDER BY TABLE_NAME",
                (schema,),
            )
            table_names = [r[0] for r in cur.fetchall()]
            for tname in table_names:
                quoted = tname.replace("`", "``")
                cur.execute(f"SELECT COUNT(*) FROM `{schema}`.`{quoted}`")
                row_count = int(cur.fetchone()[0])
                cur.execute(
                    "SELECT COLUMN_NAME, DATA_TYPE, IS_NULLABLE "
                    "FROM information_schema.COLUMNS "
                    "WHERE TABLE_SCHEMA = %s AND TABLE_NAME = %s "
                    "ORDER BY ORDINAL_POSITION",
                    (schema, tname),
                )
                cols = [
                    {
                        "name": r[0],
                        "type": str(r[1]).upper(),
                        "nullable": str(r[2]).upper() == "YES",
                    }
                    for r in cur.fetchall()
                ]
                out.append({"table_name": tname, "row_count": row_count, "columns": cols})
        return out

    def _run(self, workspace_id: str, sql: str, limit: int) -> tuple[list[str], list[tuple]]:
        conn, _ = self._ensure_schema(workspace_id)
        with conn.cursor() as cur:
            cur.execute(sql)
            names = [d[0] for d in (cur.description or [])]
            return names, list(cur.fetchmany(limit)) if names else []

    def _drop_workspace(self, workspace_id: str) -> None:
        schema = _schema_name(workspace_id)
        conn = self._conns.pop(workspace_id, None)
        try:
            if conn is None or not conn.open:
                conn = self._connect()
            try:
                with conn.cursor() as cur:
                    cur.execute(f"DROP SCHEMA IF EXISTS `{schema}`")
            finally:
                conn.close()
        except Exception:
            logger.warning("Could not drop schema %s", schema, exc_info=True)
