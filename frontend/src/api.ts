import type { QueryResponse, TableMeta, WorkspaceResponse } from "./types";

const RAW_BASE = import.meta.env.VITE_API_BASE_URL?.trim();
export const API_BASE_URL = RAW_BASE ? RAW_BASE.replace(/\/+$/, "") : "";

function apiUrl(path: string): string {
  return `${API_BASE_URL}${path}`;
}

export async function createWorkspace(): Promise<WorkspaceResponse> {
  const res = await fetch(apiUrl("/api/v1/workspaces"), { method: "POST" });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

export async function deleteWorkspace(wsId: string): Promise<void> {
  await fetch(apiUrl(`/api/v1/workspaces/${wsId}`), { method: "DELETE" });
}

export async function fetchTables(wsId: string): Promise<TableMeta[]> {
  const res = await fetch(apiUrl(`/api/v1/workspaces/${wsId}/tables`));
  if (!res.ok) throw new Error(await res.text());
  const data = await res.json();
  return data.tables ?? [];
}

export async function uploadCsvFile(wsId: string, file: File, tableName?: string): Promise<void> {
  const form = new FormData();
  form.append("file", file);
  if (tableName?.trim()) form.append("table_name", tableName.trim());
  const res = await fetch(apiUrl(`/api/v1/workspaces/${wsId}/uploads`), {
    method: "POST",
    body: form,
  });
  if (!res.ok) throw new Error(await res.text());
}

export async function pasteCsvText(wsId: string, tableName: string, csvText: string): Promise<void> {
  const res = await fetch(apiUrl(`/api/v1/workspaces/${wsId}/uploads/paste`), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ table_name: tableName, csv_text: csvText }),
  });
  if (!res.ok) throw new Error(await res.text());
}

export async function executeSql(wsId: string, sql: string, maxRows = 1000): Promise<QueryResponse> {
  const res = await fetch(apiUrl(`/api/v1/workspaces/${wsId}/query`), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sql, max_rows: maxRows }),
  });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}
