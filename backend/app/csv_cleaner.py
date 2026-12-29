"""Validate and tidy a CSV before any database sees it."""
import csv
import io

from app.config import MAX_CSV_BYTES
from app.errors import AppError


def clean_csv(raw: bytes) -> str:
    if not raw:
        raise AppError(400, "CSV is empty")
    if len(raw) > MAX_CSV_BYTES:
        raise AppError(413, "CSV exceeds 10 MB")
    try:
        text = raw.decode("utf-8-sig").strip()
        parsed = list(csv.reader(io.StringIO(text, newline="")))
    except UnicodeDecodeError as exc:
        raise AppError(400, "CSV must be UTF-8") from exc
    except csv.Error as exc:
        raise AppError(400, f"CSV could not be read: {exc}") from exc

    rows = [[cell.strip() for cell in row] for row in parsed if any(cell.strip() for cell in row)]
    if len(rows) < 2:
        raise AppError(400, "CSV needs a header and at least 1 row")

    width = len(rows[0])
    for number, row in enumerate(rows[1:], start=2):
        if len(row) != width:
            raise AppError(400, f"Row {number} has {len(row)} values but the header has {width}")

    out = io.StringIO()
    csv.writer(out, lineterminator="\n").writerows(rows)
    return out.getvalue()
