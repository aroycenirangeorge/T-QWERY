export interface ColumnMeta {
  name: string;
  type: string;
  nullable: boolean;
}

export interface TableMeta {
  table_name: string;
  row_count: number;
  columns: ColumnMeta[];
}

export interface WorkspaceResponse {
  workspace_id: string;
  engine: string;
  tables: TableMeta[];
}

export type ChartType = "bar" | "line" | "scatter" | "histogram" | "boxplot";

export interface ChartRecommendation {
  type: ChartType;
  params: Record<string, string | number>;
}

export interface QueryResponse {
  columns: string[];
  rows: Record<string, unknown>[];
  row_count: number;
  truncated: boolean;
  execution_time_ms: number;
  engine: string;
  recommended_charts: ChartRecommendation[];
}
