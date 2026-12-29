import type { TableMeta } from "../types";

function typeMark(type: string): { mark: string; label: string } {
  const t = type.toLowerCase();
  if (/int|double|float|decimal|numeric|real/.test(t)) return { mark: "#", label: "number" };
  if (/date|time/.test(t)) return { mark: "◷", label: "date or time" };
  if (/bool/.test(t)) return { mark: "◑", label: "true or false" };
  return { mark: "Aa", label: "text" };
}

export function SchemaPanel({ tables, onSelect }: { tables: TableMeta[]; onSelect: (name: string) => void }) {
  return (
    <section className="panel overflow-hidden">
      <div className="flex items-baseline justify-between px-4 pt-3.5 pb-2">
        <h2 className="text-sm font-semibold">Tables</h2>
        <span className="text-xs text-muted tabular-nums">{tables.length} of 10</span>
      </div>

      {tables.length === 0 ? (
        <p className="px-4 pb-4 text-[13px] text-muted">No tables yet. Add a CSV below to start querying.</p>
      ) : (
        <ul className="border-t border-line">
          {tables.map((t) => (
            <li key={t.table_name} className="border-b border-line last:border-b-0">
              <details className="group">
                <summary className="flex list-none items-center gap-2 px-4 py-2.5 hover:bg-sunken [&::-webkit-details-marker]:hidden">
                  <svg viewBox="0 0 12 12" className="h-3 w-3 shrink-0 text-muted transition-transform group-open:rotate-90" aria-hidden="true">
                    <path d="M4 2l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.6" />
                  </svg>
                  <span className="min-w-0 flex-1 truncate font-mono text-[13px] font-semibold" title={t.table_name}>
                    {t.table_name}
                  </span>
                  <span className="shrink-0 text-xs text-muted tabular-nums">{t.row_count.toLocaleString()} rows</span>
                </summary>
                <div className="px-4 pb-3">
                  <ul>
                    {t.columns.map((c) => {
                      const { mark, label } = typeMark(c.type);
                      return (
                        <li key={c.name} className="flex items-center gap-2 py-1 pl-5 font-mono text-xs">
                          <span className="w-5 shrink-0 text-center text-accent" title={label} aria-hidden="true">
                            {mark}
                          </span>
                          <span className="min-w-0 flex-1 truncate" title={c.name}>
                            {c.name}
                          </span>
                          <span className="shrink-0 text-[11px] text-muted lowercase">{c.type}</span>
                        </li>
                      );
                    })}
                  </ul>
                  <button type="button" onClick={() => onSelect(t.table_name)} className="btn-quiet mt-2 w-full">
                    Preview 100 rows
                  </button>
                </div>
              </details>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
