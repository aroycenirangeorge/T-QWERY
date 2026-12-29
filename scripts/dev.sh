#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKEND_DIR="$ROOT_DIR/backend"
FRONTEND_DIR="$ROOT_DIR/frontend"
VENV_PYTHON="$ROOT_DIR/.venv/bin/python"

# Auto-load .env if present
if [[ -f "$ROOT_DIR/.env" ]]; then
  set -a
  source "$ROOT_DIR/.env"
  set +a
fi

if [[ ! -x "$VENV_PYTHON" ]]; then
  echo "Missing virtualenv python at $VENV_PYTHON" >&2
  exit 1
fi

API_HOST="${API_HOST:-127.0.0.1}"
API_PORT="${API_PORT:-8000}"
VITE_PORT="${VITE_PORT:-5173}"

pids=()
cleanup() {
  for pid in "${pids[@]:-}"; do
    if kill -0 "$pid" 2>/dev/null; then
      kill "$pid" 2>/dev/null || true
    fi
  done
  for pid in "${pids[@]:-}"; do
    wait "$pid" 2>/dev/null || true
  done
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

if [[ -n "${MYSQL_DSN:-}" ]]; then
  echo "Starting T-QWERY API on http://${API_HOST}:${API_PORT} (MySQL configured; DuckDB fallback enabled)"
else
  echo "Starting T-QWERY API on http://${API_HOST}:${API_PORT} (using DuckDB)"
fi
(
  cd "$ROOT_DIR"
  export PYTHONPATH="$BACKEND_DIR"
  exec "$VENV_PYTHON" -m uvicorn app.main:app \
    --reload \
    --host "$API_HOST" \
    --port "$API_PORT"
) &
pids+=("$!")

if [[ -d "$FRONTEND_DIR" ]]; then
  echo "Starting Vite frontend on http://localhost:${VITE_PORT}"
  (
    cd "$FRONTEND_DIR"
    exec npm run dev -- --port "$VITE_PORT"
  ) &
  pids+=("$!")
fi

while true; do
  for pid in "${pids[@]}"; do
    if ! kill -0 "$pid" 2>/dev/null; then
      wait "$pid"
      exit 1
    fi
  done
  sleep 1
done