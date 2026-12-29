export function isNumericColumn(rows: Record<string, unknown>[], col: string): boolean {
  const values = rows
    .map((row) => row[col])
    .filter((value) => value !== null && value !== undefined && !(typeof value === "string" && !value.trim()));
  if (!values.length) return false;
  return values.every((value) => {
    if (typeof value === "boolean") return false;
    if (typeof value === "number") return Number.isFinite(value);
    return typeof value === "string" && Number.isFinite(Number(value));
  });
}

/** Turns a raw API error body such as {"detail":"..."} into a readable sentence. */
export function readableError(e: unknown, fallback: string): string {
  const raw = e instanceof Error ? e.message : typeof e === "string" ? e : "";
  if (!raw) return fallback;
  try {
    const { detail } = JSON.parse(raw);
    if (typeof detail === "string") return detail;
    if (Array.isArray(detail)) return detail.map((d) => d?.msg ?? String(d)).join("; ");
  } catch {
    /* not JSON: show as is */
  }
  return raw;
}
