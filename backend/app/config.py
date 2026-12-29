"""Limits and paths in one place."""
from pathlib import Path

MAX_TABLES = 10
MAX_CSV_BYTES = 10 * 1024 * 1024
TTL_SECONDS = 3600
SWEEP_INTERVAL_SECONDS = 60
SEEDS_DIR = Path(__file__).resolve().parent / "seeds"
