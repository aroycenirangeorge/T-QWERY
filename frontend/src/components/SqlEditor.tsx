import { useRef, type ReactNode } from "react";

const KEYWORDS = new Set(
  ("select from where group by order having limit offset join left right inner outer full cross on using as and or not " +
    "in is null like ilike between case when then else end distinct union all except intersect with asc desc insert " +
    "into values update set delete create table view drop alter over partition window qualify exists true false").split(" "),
);

const TOKEN = /(--[^\n]*|\/\*[\s\S]*?(?:\*\/|$))|('(?:[^']|'')*'?|"[^"]*"?)|(\b\d+(?:\.\d+)?\b)|([A-Za-z_]\w*)/g;

function highlight(sql: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  for (const match of sql.matchAll(TOKEN)) {
    const [text, comment, str, num, word] = match;
    const start = match.index;
    let kind = "";
    if (comment) kind = "tok-comment";
    else if (str) kind = "tok-string";
    else if (num) kind = "tok-number";
    else if (word && KEYWORDS.has(word.toLowerCase())) kind = "tok-keyword";
    else if (word && sql[start + text.length] === "(") kind = "tok-fn";
    if (!kind) continue;
    out.push(sql.slice(last, start));
    out.push(
      <span key={start} className={kind}>
        {text}
      </span>,
    );
    last = start + text.length;
  }
  out.push(sql.slice(last));
  return out;
}

interface Props {
  value: string;
  onChange: (sql: string) => void;
  onRun: () => void;
  running: boolean;
  disabled: boolean;
}

export function SqlEditor({ value, onChange, onRun, running, disabled }: Props) {
  const highlightRef = useRef<HTMLPreElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);
  const lines = value.split("\n").length;
  const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

  return (
    <div className="editor panel overflow-hidden text-ink">
      <div className="query-editor-header flex items-center justify-between gap-3 border-b border-white/20 py-2.5 pr-2.5 pl-4">
        <h2 className="text-sm font-semibold">Query</h2>
        <div className="flex items-center gap-3">
          <span className="shortcut hidden text-xs sm:inline">{isMac ? "⌘" : "Ctrl"} + Enter</span>
          <button
            type="button"
            onClick={onRun}
            disabled={disabled}
            className="rounded-lg bg-run px-4 py-1.5 text-[13px] font-semibold text-run-ink transition hover:brightness-110 disabled:opacity-50"
          >
            {running ? "Running…" : "Run query"}
          </button>
        </div>
      </div>

      <div className="h-0.5 overflow-hidden">
        {running && <div className="running-bar h-full w-1/3 bg-run" />}
      </div>

      <div className="flex h-52 resize-y overflow-hidden">
        <div
          ref={gutterRef}
          aria-hidden="true"
          className="shrink-0 overflow-hidden py-[14px] pr-1 pl-4 text-right font-mono text-xs leading-[22px] text-code-muted select-none"
        >
          {Array.from({ length: lines }, (_, i) => (
            <div key={i}>{i + 1}</div>
          ))}
          <div className="h-10" />
        </div>
        <div className="relative min-w-0 flex-1">
          <pre ref={highlightRef} aria-hidden="true" className="code-layer pointer-events-none absolute inset-0 overflow-hidden">
            {highlight(value)}
            {/* extra space so the layer can always scroll as far as the textarea */}
            {"\n\n "}
          </pre>
          <textarea
            aria-label="SQL query"
            value={value}
            wrap="off"
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                if (!disabled) onRun();
              }
            }}
            onScroll={(e) => {
              const { scrollTop, scrollLeft } = e.currentTarget;
              if (highlightRef.current) {
                highlightRef.current.scrollTop = scrollTop;
                highlightRef.current.scrollLeft = scrollLeft;
              }
              if (gutterRef.current) gutterRef.current.scrollTop = scrollTop;
            }}
            className="code-layer code-input absolute inset-0 h-full w-full overflow-auto border-0"
          />
        </div>
      </div>
    </div>
  );
}
