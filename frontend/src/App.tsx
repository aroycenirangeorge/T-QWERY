import { useCallback, useEffect, useRef, useState } from "react";
import { createWorkspace, deleteWorkspace, executeSql, fetchTables } from "./api";
import { ChartSelector } from "./components/ChartSelector";
import { ResultsTable } from "./components/ResultsTable";
import { SchemaPanel } from "./components/SchemaPanel";
import { SqlEditor } from "./components/SqlEditor";
import { UploadPanel } from "./components/UploadPanel";
import { readableError } from "./lib/format";
import type { QueryResponse, TableMeta, WorkspaceResponse } from "./types";

const DEFAULT_SQL = `SELECT department, SUM(salary) AS total_salary
FROM employee
GROUP BY department
ORDER BY total_salary DESC`;

function ErrorNote({ message, onDismiss }: { message: string; onDismiss: () => void }) {
  return (
    <div role="alert" className="flex items-start gap-3 rounded-xl bg-danger-soft px-4 py-3 text-danger">
      <p className="max-h-32 min-w-0 flex-1 overflow-auto font-mono text-xs leading-5 break-words whitespace-pre-wrap">
        {message}
      </p>
      <button type="button" onClick={onDismiss} className="shrink-0 text-xs font-semibold underline">
        Dismiss
      </button>
    </div>
  );
}

export default function App() {
  const activeId = useRef("");
  const [wsId, setWsId] = useState<string>("");
  const [engine, setEngine] = useState<string>("duckdb");
  const [tables, setTables] = useState<TableMeta[]>([]);
  const [sql, setSql] = useState<string>(DEFAULT_SQL);
  const [result, setResult] = useState<QueryResponse | null>(null);
  const [error, setError] = useState<string>("");
  const [uploadError, setUploadError] = useState<string>("");
  const [running, setRunning] = useState<boolean>(false);
  const [view, setView] = useState<"table" | "chart">("table");
  const [dark, setDark] = useState(() => document.documentElement.classList.contains("dark"));

  function toggleTheme() {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    try {
      localStorage.setItem("tq-theme", next ? "dark" : "light");
    } catch {
      /* storage unavailable: theme lasts for this visit only */
    }
  }

  const adoptWorkspace = useCallback((ws: WorkspaceResponse) => {
    activeId.current = ws.workspace_id;
    setWsId(ws.workspace_id);
    setEngine(ws.engine);
    setTables(ws.tables);
  }, []);

  async function initWorkspace() {
    setError("");
    setUploadError("");
    try {
      const previous = activeId.current;
      const ws = await createWorkspace();
      adoptWorkspace(ws);
      setResult(null);
      if (previous) void deleteWorkspace(previous);
    } catch (e) {
      setError(readableError(e, "Could not start a new workspace."));
    }
  }

  useEffect(() => {
    let cancelled = false;
    createWorkspace()
      .then((ws) => {
        if (cancelled) void deleteWorkspace(ws.workspace_id);
        else adoptWorkspace(ws);
      })
      .catch((e) => setError(readableError(e, "Could not reach the server.")));

    return () => {
      cancelled = true;
      if (activeId.current) void deleteWorkspace(activeId.current);
    };
  }, [adoptWorkspace]);

  async function refreshTables() {
    if (!wsId) return;
    setTables(await fetchTables(wsId));
  }

  async function handleRunSql() {
    if (!wsId) return;
    setRunning(true);
    setError("");
    try {
      const res = await executeSql(wsId, sql);
      setResult(res);
      try {
        await refreshTables();
      } catch (e) {
        setError(readableError(e, "Query succeeded, but the table list could not be refreshed."));
      }
    } catch (e) {
      setError(readableError(e, "Query failed"));
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-surface px-4 py-3 sm:px-6">
        <div className="flex items-center gap-4">
          <h1 className="flex items-center gap-2.5 text-[17px] font-extrabold tracking-tight">
            <svg viewBox="0 0 24 24" className="h-6 w-6" aria-hidden="true">
              <rect width="24" height="24" rx="6" fill="var(--accent)" />
              <path d="M6 7h12M6 12h5M6 17h5M15 12h3M15 17h3" stroke="var(--accent-ink)" strokeWidth="2" strokeLinecap="round" />
            </svg>
            T-QWERY
          </h1>
          <p className="flex items-center gap-2 text-xs text-muted" title={wsId ? `Workspace ${wsId}` : undefined}>
            <span className={`h-2 w-2 rounded-full ${wsId ? "bg-emerald-500" : "bg-muted/50"}`} />
            {wsId ? (
              <span>
                {engine} <span className="ml-2 hidden font-mono sm:inline">{wsId.slice(0, 8)}</span>
              </span>
            ) : (
              <span>Not connected</span>
            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={toggleTheme} className="btn-quiet" aria-pressed={dark}>
            {dark ? "Light paper" : "Carbon paper"}
          </button>
          <button type="button" onClick={() => void initWorkspace()} className="btn-quiet">
            Reset workspace
          </button>
        </div>
      </header>

      <main className="mx-auto grid w-full max-w-[1800px] flex-1 grid-cols-1 content-start gap-4 p-4 sm:p-6 lg:grid-cols-[300px_minmax(0,1fr)]">
        <aside className="order-2 min-w-0 space-y-4 lg:order-1">
          <SchemaPanel tables={tables} onSelect={(name) => setSql(`SELECT *\nFROM ${name}\nLIMIT 100`)} />
          {uploadError && <ErrorNote message={uploadError} onDismiss={() => setUploadError("")} />}
          {wsId && <UploadPanel wsId={wsId} onUploaded={refreshTables} onError={setUploadError} />}
        </aside>

        <div className="order-1 flex min-w-0 flex-col gap-4 lg:order-2">
          <SqlEditor
            value={sql}
            onChange={setSql}
            onRun={() => void handleRunSql()}
            running={running}
            disabled={running || !wsId}
          />

          {error && <ErrorNote message={error} onDismiss={() => setError("")} />}

          <section className="panel overflow-hidden" aria-label="Results">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
              <div className="segmented" role="group" aria-label="Result view">
                <button type="button" aria-pressed={view === "table"} onClick={() => setView("table")}>
                  Table
                </button>
                <button type="button" aria-pressed={view === "chart"} onClick={() => setView("chart")}>
                  Chart
                </button>
              </div>
              {result && (
                <div className="flex items-center gap-4 text-xs text-muted tabular-nums" aria-live="polite">
                  <span>{result.row_count.toLocaleString()} rows</span>
                  <span>{result.execution_time_ms} ms</span>
                  <span>{result.engine}</span>
                  {result.truncated && <span className="font-semibold text-danger">Results truncated</span>}
                </div>
              )}
            </div>

            {!result || (view === "chart" && result.rows.length === 0) ? (
              <div className="px-4 py-16 text-center">
                <p className="text-[15px] font-semibold">{result ? "Nothing to chart" : "No results yet"}</p>
                <p className="mt-1 text-[13px] text-muted">
                  {result ? "This query returned no rows." : "Write a query above and run it to see rows and charts here."}
                </p>
              </div>
            ) : (
              view === "table" && <ResultsTable result={result} />
            )}
            {/* stays mounted so chart choices survive switching tabs */}
            <div hidden={view !== "chart"}>
              <ChartSelector result={result} />
            </div>
          </section>
        </div>
      </main>
      <footer className="grid grid-cols-1 items-center gap-3 border-t border-line px-4 py-4 text-xs text-muted sm:grid-cols-[1fr_auto_1fr]">
        <span className="hidden sm:block" aria-hidden="true" />
        <p className="text-center">Forged with all love, no hate. N!RA</p>
        <div className="flex items-center justify-center gap-4 sm:justify-self-end">
          <span>AJ Royce Niran George</span>
          <a
            href="https://github.com/aroycenirangeorge"
            target="_blank"
            rel="noreferrer"
            aria-label="GitHub"
            className="transition-colors hover:text-accent"
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current" aria-hidden="true">
              <path d="M12 .9a11.1 11.1 0 0 0-3.51 21.63c.56.1.76-.24.76-.54v-2.08c-3.1.68-3.76-1.31-3.76-1.31-.5-1.29-1.24-1.63-1.24-1.63-1.01-.69.08-.68.08-.68 1.12.08 1.71 1.15 1.71 1.15 1 1.7 2.61 1.21 3.25.92.1-.72.39-1.21.71-1.49-2.48-.28-5.09-1.24-5.09-5.52 0-1.22.44-2.22 1.15-3-.11-.28-.5-1.42.11-2.96 0 0 .94-.3 3.05 1.14a10.6 10.6 0 0 1 5.55 0c2.11-1.44 3.05-1.14 3.05-1.14.61 1.54.22 2.68.11 2.96.72.78 1.15 1.78 1.15 3 0 4.29-2.62 5.23-5.12 5.51.4.35.76 1.03.76 2.08v3.05c0 .3.2.65.77.54A11.1 11.1 0 0 0 12 .9Z" />
            </svg>
          </a>
          <a
            href="https://www.linkedin.com/in/ajroycenirangeorge"
            target="_blank"
            rel="noreferrer"
            aria-label="LinkedIn"
            className="transition-colors hover:text-accent"
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current" aria-hidden="true">
              <path d="M20.45 2H3.55C2.69 2 2 2.68 2 3.52v16.96c0 .84.69 1.52 1.55 1.52h16.9c.86 0 1.55-.68 1.55-1.52V3.52c0-.84-.69-1.52-1.55-1.52ZM7.93 18.5H4.96V9h2.97v9.5ZM6.45 7.7a1.72 1.72 0 1 1 0-3.44 1.72 1.72 0 0 1 0 3.44Zm12.05 10.8h-2.97v-4.62c0-1.1-.02-2.52-1.54-2.52-1.55 0-1.79 1.2-1.79 2.44v4.7H9.23V9h2.85v1.3h.04c.4-.75 1.37-1.54 2.82-1.54 3.01 0 3.56 1.98 3.56 4.55v5.19Z" />
            </svg>
          </a>
        </div>
      </footer>
    </div>
  );
}
