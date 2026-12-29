"""Suggest chart types from the shape of a query result."""
import math
from typing import Any


def _is_number(value: Any) -> bool:
    if isinstance(value, bool):
        return False
    if isinstance(value, (int, float)):
        return math.isfinite(value)
    if isinstance(value, str) and value.strip():
        try:
            return math.isfinite(float(value))
        except ValueError:
            return False
    return False


def recommend_charts(columns: list[str], rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    if not columns or not rows:
        return []

    numeric: list[str] = []
    categorical: list[str] = []
    for col in columns:
        values = [
            row[col]
            for row in rows
            if row.get(col) is not None
            and not (isinstance(row[col], str) and not row[col].strip())
        ]
        is_number = bool(values) and all(_is_number(value) for value in values)
        (numeric if is_number else categorical).append(col)

    recs: list[dict[str, Any]] = []
    if numeric and categorical:
        recs.append({
            "type": "bar",
            "params": {"category": categorical[0], "value": numeric[0]},
        })
    if numeric and len(columns) >= 2:
        x = categorical[0] if categorical else numeric[0]
        y = numeric[0] if categorical else numeric[1]
        recs.append({"type": "line", "params": {"x": x, "y": y}})
    if len(numeric) >= 2:
        recs.append({"type": "scatter", "params": {"x": numeric[0], "y": numeric[1]}})
    if numeric:
        recs.append({"type": "histogram", "params": {"field": numeric[0], "bins": 10}})
        recs.append({"type": "boxplot", "params": {"field": numeric[0]}})
    return recs[:5]
