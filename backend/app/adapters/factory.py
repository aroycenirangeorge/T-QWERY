from __future__ import annotations

import logging
import os

from app.adapters.base import SqlEngineAdapter
from app.adapters.duckdb_adapter import DuckDBAdapter
from app.adapters.mysql_adapter import MySQLAdapter, is_mysql_reachable

logger = logging.getLogger(__name__)


def build_adapter(mysql_dsn: str | None = None) -> SqlEngineAdapter:
    dsn = (mysql_dsn if mysql_dsn is not None else os.getenv("MYSQL_DSN", "")).strip()
    if not dsn:
        logger.info("MYSQL_DSN not set; using DuckDBAdapter")
        return DuckDBAdapter()

    try:
        reachable = is_mysql_reachable(dsn)
    except Exception as exc:
        logger.warning("MySQL reachability check failed (%s); falling back to DuckDBAdapter", exc)
        return DuckDBAdapter()

    if not reachable:
        logger.warning("MySQL not reachable for configured DSN; falling back to DuckDBAdapter")
        return DuckDBAdapter()

    try:
        return MySQLAdapter(dsn=dsn)
    except Exception as exc:
        logger.warning("MySQLAdapter init failed (%s); falling back to DuckDBAdapter", exc)
        return DuckDBAdapter()