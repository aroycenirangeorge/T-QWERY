"""Shapes of the JSON request bodies. Pydantic validates them."""
from pydantic import BaseModel, Field


class PasteUploadRequest(BaseModel):
    table_name: str = Field(..., min_length=1, max_length=64)
    csv_text: str = Field(..., min_length=1)


class QueryRequest(BaseModel):
    sql: str = Field(..., min_length=1)
    max_rows: int = Field(default=1000, ge=1, le=5000)
