import { useMemo } from "react";
import { isNumericColumn } from "../lib/format";
import type { QueryResponse } from "../types";

export function ResultsTable({ result }: { result: QueryResponse }) {
  const numeric = useMemo(
    () => new Set(result.columns.filter((c) => isNumericColumn(result.rows, c))),
    [result],
  );

  if (result.rows.length === 0) {
    return <p className="px-4 py-12 text-center text-[13px] text-muted">The query ran and returned no rows.</p>;
  }

  return (
    <div className="max-h-[28rem] overflow-auto">
      <table className="greenbar w-full border-separate border-spacing-0 text-left text-[13px]">
        <thead>
          <tr>
            <th className="sticky top-0 left-0 z-20 w-12 border-b border-line bg-sunken px-3 py-2.5 text-right text-xs font-normal text-muted">
              <span className="sr-only">Row</span>
            </th>
            {result.columns.map((col) => (
              <th
                key={col}
                className={`sticky top-0 z-10 border-b border-line bg-sunken px-4 py-2.5 font-mono text-xs font-semibold whitespace-nowrap ${numeric.has(col) ? "text-right" : ""}`}
              >
                {col}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {result.rows.map((row, idx) => (
            <tr key={idx} className="group">
              <td className="sticky left-0 border-b border-line bg-surface px-3 py-2 text-right font-mono text-[11px] text-muted group-hover:bg-accent-soft">
                {idx + 1}
              </td>
              {result.columns.map((col) => {
                const v = row[col];
                return (
                  <td
                    key={col}
                    className={`border-b border-line px-4 py-2 font-mono whitespace-nowrap group-hover:bg-accent-soft ${numeric.has(col) ? "text-right tabular-nums" : ""}`}
                  >
                    {v === null || v === undefined ? <span className="text-muted italic">null</span> : String(v)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
