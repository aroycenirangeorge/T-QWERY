"""HTTP layer: routes only. The work happens in the modules it calls."""
from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager
import logging
import os
from pathlib import Path
from typing import Any

from fastapi import FastAPI, File, Form, Request, UploadFile, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.adapters.factory import build_adapter
from app.charts import recommend_charts
from app.config import MAX_CSV_BYTES, SWEEP_INTERVAL_SECONDS
from app.csv_cleaner import clean_csv
from app.errors import AppError
from app.schemas import PasteUploadRequest, QueryRequest
from app.workspaces import WorkspaceStore

logger = logging.getLogger(__name__)

adapter = build_adapter()
store = WorkspaceStore(adapter)


async def _sweep_forever() -> None:
    while True:
        await asyncio.sleep(SWEEP_INTERVAL_SECONDS)
        try:
            # In a thread, so waiting for a busy workspace never freezes the server.
            await asyncio.to_thread(store.sweep_expired)
        except Exception:
            logger.exception("Sweeping expired workspaces failed")


@asynccontextmanager
async def lifespan(app: FastAPI):
    sweeper = asyncio.create_task(_sweep_forever())
    try:
        yield
    finally:
        sweeper.cancel()
        store.close()


app = FastAPI(title="T-QWERY API", version="0.1.0", lifespan=lifespan)

raw_origins = os.getenv(
    "CORS_ORIGINS",
    "http://localhost:5173,http://127.0.0.1:5173",
)
allow_origins = [origin.strip().rstrip("/") for origin in raw_origins.split(",") if origin.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=allow_origins,
    allow_credentials=False if "*" in allow_origins else True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(AppError)
def handle_app_error(request: Request, error: AppError) -> JSONResponse:
    return JSONResponse(status_code=error.status_code, content={"detail": error.detail})


@app.get("/healthz")
def healthz() -> dict[str, str]:
    return {"status": "ok", "engine": adapter.engine_name}


@app.post("/api/v1/workspaces", status_code=status.HTTP_201_CREATED)
def create_workspace() -> dict[str, Any]:
    return store.create()


@app.get("/api/v1/workspaces/{workspace_id}/tables")
def list_tables(workspace_id: str) -> dict[str, Any]:
    store.touch_or_404(workspace_id)
    return {"workspace_id": workspace_id, "tables": adapter.list_tables(workspace_id)}


@app.post("/api/v1/workspaces/{workspace_id}/uploads", status_code=status.HTTP_201_CREATED)
def upload_csv(
    workspace_id: str,
    file: UploadFile = File(...),
    table_name: str | None = Form(default=None),
) -> dict[str, Any]:
    filename = file.filename or ""
    if not filename.lower().endswith(".csv"):
        raise AppError(400, "Only .csv files are allowed")
    # Read one byte past the limit: enough to know the file is too big.
    cleaned = clean_csv(file.file.read(MAX_CSV_BYTES + 1))
    meta = store.add_table(workspace_id, cleaned, table_name or Path(filename).stem)
    return {"workspace_id": workspace_id, "source": "file", **meta}


@app.post("/api/v1/workspaces/{workspace_id}/uploads/paste", status_code=status.HTTP_201_CREATED)
def paste_csv(workspace_id: str, payload: PasteUploadRequest) -> dict[str, Any]:
    cleaned = clean_csv(payload.csv_text.encode("utf-8"))
    meta = store.add_table(workspace_id, cleaned, payload.table_name)
    return {"workspace_id": workspace_id, "source": "paste", **meta}


@app.post("/api/v1/workspaces/{workspace_id}/query")
def run_query(workspace_id: str, payload: QueryRequest) -> dict[str, Any]:
    store.touch_or_404(workspace_id)
    try:
        result = adapter.execute(workspace_id, payload.sql, payload.max_rows)
    except Exception as exc:
        raise AppError(400, str(exc)) from exc
    result["recommended_charts"] = recommend_charts(result["columns"], result["rows"])
    return result


@app.delete("/api/v1/workspaces/{workspace_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_workspace(workspace_id: str) -> None:
    store.delete(workspace_id)