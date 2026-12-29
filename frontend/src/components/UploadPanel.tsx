import { useState, type FormEvent } from "react";
import { pasteCsvText, uploadCsvFile } from "../api";
import { readableError } from "../lib/format";

interface Props {
  wsId: string;
  onUploaded: () => Promise<void>;
  onError: (msg: string) => void;
}

export function UploadPanel({ wsId, onUploaded, onError }: Props) {
  const [mode, setMode] = useState<"paste" | "file">("paste");
  const [tableName, setTableName] = useState("sales_q4");
  const [csvText, setCsvText] = useState("region,revenue\nNorth,120000\nSouth,85000\nWest,105000");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    onError("");
    try {
      if (mode === "paste") {
        await pasteCsvText(wsId, tableName, csvText);
      } else {
        if (!file) throw new Error("Choose a .csv file first.");
        await uploadCsvFile(wsId, file, tableName);
      }
      await onUploaded();
    } catch (err) {
      onError(readableError(err, "Upload failed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="panel space-y-3 p-4">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold">Add data</h2>
        <div className="segmented">
          <button type="button" aria-pressed={mode === "paste"} onClick={() => setMode("paste")}>
            Paste
          </button>
          <button type="button" aria-pressed={mode === "file"} onClick={() => setMode("file")}>
            File
          </button>
        </div>
      </div>

      <label className="block space-y-1">
        <span className="text-xs text-muted">Table name{mode === "file" && " (optional)"}</span>
        <input value={tableName} onChange={(e) => setTableName(e.target.value)} className="field font-mono" />
      </label>

      {mode === "paste" ? (
        <label className="block space-y-1">
          <span className="text-xs text-muted">CSV text, header row first</span>
          <textarea
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            rows={5}
            spellCheck={false}
            className="field block resize-y font-mono text-xs leading-5"
          />
        </label>
      ) : (
        <label
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            const dropped = e.dataTransfer.files[0];
            if (!dropped) return;
            if (!/\.csv$/i.test(dropped.name)) return onError("That file is not a .csv file.");
            onError("");
            setFile(dropped);
          }}
          className={`flex cursor-pointer flex-col items-center gap-1 rounded-lg border border-dashed px-3 py-6 text-center focus-within:outline-2 focus-within:outline-accent ${
            dragging ? "border-accent bg-accent-soft" : "border-muted/50 bg-sunken"
          }`}
        >
          <span className="max-w-full truncate text-[13px] font-medium">{file ? file.name : "Drop a CSV here"}</span>
          <span className="text-xs text-muted">{file ? "Click to choose another" : "or click to browse"}</span>
          <input
            type="file"
            accept=".csv,text/csv"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="sr-only"
          />
        </label>
      )}

      <button
        type="submit"
        disabled={busy}
        className="w-full rounded-lg bg-accent px-3 py-2 text-[13px] font-semibold text-accent-ink transition hover:brightness-110 disabled:opacity-50"
      >
        {busy ? "Adding table…" : "Add table"}
      </button>
    </form>
  );
}
