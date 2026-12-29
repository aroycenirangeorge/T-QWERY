import { useEffect, useMemo, useState } from "react";
import { isNumericColumn } from "../lib/format";
import type { ChartType, QueryResponse } from "../types";

const CHART_TYPES: { type: ChartType; label: string }[] = [
  { type: "bar", label: "Bar" },
  { type: "line", label: "Line" },
  { type: "scatter", label: "Scatter" },
  { type: "histogram", label: "Histogram" },
  { type: "boxplot", label: "Box plots" },
];

const WIDTH = 920;
const HEIGHT = 300;
const PAD_LEFT = 96;
const PAD_RIGHT = 48;
const PAD_TOP = 30;
const PAD_BOTTOM = 54;
const PLOT_WIDTH = WIDTH - PAD_LEFT - PAD_RIGHT;
const PLOT_HEIGHT = HEIGHT - PAD_TOP - PAD_BOTTOM;

function shortLabel(value: string, maxLength = 12): string {
  return value.length > maxLength ? `${value.slice(0, maxLength - 1)}…` : value;
}

function finiteNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value);
  return null;
}

function quantile(sorted: number[], fraction: number): number {
  const index = (sorted.length - 1) * fraction;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (index - lower);
}

function formatNumber(value: number): string {
  return value.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

export function ChartSelector({ result }: { result: QueryResponse | null }) {
  const recommendations = result?.recommended_charts ?? [];
  const numericCols = useMemo(() => {
    if (!result?.rows.length) return [];
    return result.columns.filter((column) => isNumericColumn(result.rows, column));
  }, [result]);
  const categoricalCols = useMemo(
    () => result?.columns.filter((column) => !numericCols.includes(column)) ?? [],
    [result, numericCols],
  );
  const categoryOptions = categoricalCols.length ? categoricalCols : result?.columns ?? [];

  const [chartType, setChartType] = useState<ChartType>("bar");
  const [categoryCol, setCategoryCol] = useState("");
  const [valueCol, setValueCol] = useState("");
  const [scatterXCol, setScatterXCol] = useState("");
  const [scatterYCol, setScatterYCol] = useState("");
  const [distributionCol, setDistributionCol] = useState("");
  const [groupCol, setGroupCol] = useState("");

  useEffect(() => {
    if (!result?.columns.length) return;
    const categories = result.columns.filter((column) => !numericCols.includes(column));
    const firstRecommendation = recommendations.find((item) =>
      CHART_TYPES.some(({ type }) => type === item.type),
    );
    const params = firstRecommendation?.params ?? {};
    const recommendedType = CHART_TYPES.find(({ type }) => type === firstRecommendation?.type)?.type;

    setChartType(recommendedType ?? "bar");
    setCategoryCol(String(params.category ?? params.x ?? categories[0] ?? result.columns[0]));
    setValueCol(String(params.value ?? params.y ?? numericCols[0] ?? ""));
    setScatterXCol(numericCols[0] ?? "");
    setScatterYCol(numericCols[1] ?? numericCols[0] ?? "");
    setDistributionCol(String(params.field ?? numericCols[0] ?? ""));
    setGroupCol("");
  }, [result, numericCols, recommendations]);

  if (!result || result.rows.length === 0) return null;

  const select = (
    label: string,
    value: string,
    onChange: (value: string) => void,
    options: string[],
    noneLabel?: string,
  ) => (
    <label className="flex items-center gap-2 text-xs text-muted">
      <span>{label}</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="field w-auto max-w-48 py-1 font-mono text-xs"
      >
        {noneLabel && <option value="">{noneLabel}</option>}
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    </label>
  );

  const renderInputs = () => {
    if (chartType === "bar" || chartType === "line") {
      return (
        <>
          {select("X", categoryCol, setCategoryCol, categoryOptions)}
          {select("Y", valueCol, setValueCol, numericCols)}
        </>
      );
    }
    if (chartType === "scatter") {
      return (
        <>
          {select("X", scatterXCol, setScatterXCol, numericCols)}
          {select("Y", scatterYCol, setScatterYCol, numericCols)}
        </>
      );
    }
    if (chartType === "boxplot") {
      return (
        <>
          {select("Value", distributionCol, setDistributionCol, numericCols)}
          {select("Group", groupCol, setGroupCol, categoricalCols, "No grouping")}
        </>
      );
    }
    return select("Value", distributionCol, setDistributionCol, numericCols);
  };

  const makeRange = (values: number[], includeZero = false) => {
    let min = Math.min(...values);
    let max = Math.max(...values);
    if (includeZero) {
      min = Math.min(min, 0);
      max = Math.max(max, 0);
    }
    if (min === max) {
      min -= 0.5;
      max += 0.5;
    }
    return { min, max, span: max - min };
  };

  const renderYAxis = (min: number, max: number, formatter = formatNumber) =>
    [0, 0.5, 1].map((step) => {
      const y = PAD_TOP + PLOT_HEIGHT * step;
      const value = max - (max - min) * step;
      return (
        <g key={step}>
          <line
            x1={PAD_LEFT}
            y1={y}
            x2={WIDTH - PAD_RIGHT}
            y2={y}
            stroke="var(--line)"
            strokeDasharray="3 3"
          />
          <text x={PAD_LEFT - 8} y={y + 3} textAnchor="end" className="fill-muted font-mono text-[10px]">
            {formatter(value)}
          </text>
        </g>
      );
    });

  const renderChart = () => {
    if (!numericCols.length) {
      return <p className="text-sm text-muted">This chart needs at least one numeric result column.</p>;
    }

    if (chartType === "scatter") {
      if (numericCols.length < 2) {
        return <p className="text-sm text-muted">Scatter plots need two numeric result columns.</p>;
      }
      const points = result.rows
        .map((row, index) => ({
          label: String(row[categoryCol] ?? `Row ${index + 1}`),
          x: finiteNumber(row[scatterXCol]),
          y: finiteNumber(row[scatterYCol]),
        }))
        .filter((point): point is { label: string; x: number; y: number } => point.x !== null && point.y !== null)
        .slice(0, 80);
      if (!points.length) return <p className="text-sm text-muted">No numeric values to plot.</p>;

      const xRange = makeRange(points.map((point) => point.x));
      const yRange = makeRange(points.map((point) => point.y));
      const toX = (value: number) => PAD_LEFT + ((value - xRange.min) / xRange.span) * PLOT_WIDTH;
      const toY = (value: number) => PAD_TOP + ((yRange.max - value) / yRange.span) * PLOT_HEIGHT;

      return (
        <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="h-auto w-full min-w-[34rem]">
          {renderYAxis(yRange.min, yRange.max)}
          <line x1={PAD_LEFT} y1={PAD_TOP + PLOT_HEIGHT} x2={WIDTH - PAD_RIGHT} y2={PAD_TOP + PLOT_HEIGHT} stroke="var(--muted)" />
          <line x1={PAD_LEFT} y1={PAD_TOP} x2={PAD_LEFT} y2={PAD_TOP + PLOT_HEIGHT} stroke="var(--muted)" />
          {[0, 0.5, 1].map((step) => {
            const x = PAD_LEFT + PLOT_WIDTH * step;
            return (
              <text
                key={step}
                x={x}
                y={PAD_TOP + PLOT_HEIGHT + 16}
                textAnchor="middle"
                className="fill-muted font-mono text-[10px]"
              >
                {formatNumber(xRange.min + xRange.span * step)}
              </text>
            );
          })}
          {points.map((point, index) => (
            <circle key={index} cx={toX(point.x)} cy={toY(point.y)} r="4.5" fill="var(--accent)" fillOpacity="0.85">
              <title>{`${point.label} — ${scatterXCol}: ${formatNumber(point.x)}, ${scatterYCol}: ${formatNumber(point.y)}`}</title>
            </circle>
          ))}
          <text x={PAD_LEFT + PLOT_WIDTH / 2} y={HEIGHT - 6} textAnchor="middle" className="fill-muted font-mono text-[11px]">
            {shortLabel(scatterXCol, 24)}
          </text>
          <text
            x={16}
            y={PAD_TOP + PLOT_HEIGHT / 2}
            textAnchor="middle"
            transform={`rotate(-90 16 ${PAD_TOP + PLOT_HEIGHT / 2})`}
            className="fill-muted font-mono text-[11px]"
          >
            {shortLabel(scatterYCol, 18)}
          </text>
        </svg>
      );
    }

    if (chartType === "histogram") {
      const values = result.rows
        .map((row) => finiteNumber(row[distributionCol]))
        .filter((value): value is number => value !== null);
      if (!values.length) return <p className="text-sm text-muted">No numeric values to group into bins.</p>;

      const binCount = 10;
      const min = Math.min(...values);
      const max = Math.max(...values);
      const binWidth = (max - min || 1) / binCount;
      const counts = Array.from({ length: binCount }, () => 0);
      values.forEach((value) => {
        const index = Math.min(binCount - 1, Math.floor((value - min) / binWidth));
        counts[index] += 1;
      });
      const yRange = makeRange(counts);
      const toY = (value: number) => PAD_TOP + ((yRange.max - value) / yRange.span) * PLOT_HEIGHT;
      const slotWidth = PLOT_WIDTH / binCount;
      const labelIndexes = [0, 3, 6, 9];

      return (
        <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="h-auto w-full min-w-[34rem]">
          {renderYAxis(yRange.min, yRange.max, (value) => Math.round(value).toString())}
          {counts.map((count, index) => {
            const x = PAD_LEFT + index * slotWidth + slotWidth * 0.12;
            const y = toY(count);
            return (
              <g key={index}>
                <rect
                  x={x}
                  y={y}
                  width={slotWidth * 0.76}
                  height={PAD_TOP + PLOT_HEIGHT - y}
                  fill="var(--accent)"
                >
                  <title>{`${formatNumber(min + index * binWidth)}–${formatNumber(min + (index + 1) * binWidth)}: ${count} rows`}</title>
                </rect>
                {labelIndexes.includes(index) && (
                  <text
                    x={x + slotWidth * 0.38}
                    y={HEIGHT - 24}
                    textAnchor="middle"
                    className="fill-muted font-mono text-[10px]"
                  >
                    {formatNumber(min + index * binWidth)}
                  </text>
                )}
              </g>
            );
          })}
          <text x={PAD_LEFT + PLOT_WIDTH / 2} y={HEIGHT - 6} textAnchor="middle" className="fill-muted font-mono text-[11px]">
            {shortLabel(distributionCol, 24)}
          </text>
        </svg>
      );
    }

    if (chartType === "boxplot") {
      const grouped = new Map<string, number[]>();
      result.rows.forEach((row) => {
        const value = finiteNumber(row[distributionCol]);
        if (value === null) return;
        const label = groupCol ? String(row[groupCol] ?? "(empty)") : "All values";
        const values = grouped.get(label) ?? [];
        values.push(value);
        grouped.set(label, values);
      });
      const groups = Array.from(grouped, ([label, values]) => ({ label, values: values.sort((a, b) => a - b) }))
        .sort((a, b) => b.values.length - a.values.length)
        .slice(0, 8)
        .map(({ label, values }) => {
          const q1 = quantile(values, 0.25);
          const median = quantile(values, 0.5);
          const q3 = quantile(values, 0.75);
          const iqr = q3 - q1;
          const inliers = values.filter((value) => value >= q1 - 1.5 * iqr && value <= q3 + 1.5 * iqr);
          return {
            label,
            count: values.length,
            q1,
            median,
            q3,
            low: Math.min(...inliers),
            high: Math.max(...inliers),
            outliers: values.filter((value) => value < q1 - 1.5 * iqr || value > q3 + 1.5 * iqr),
          };
        });
      if (!groups.length) return <p className="text-sm text-muted">No numeric values to summarize.</p>;

      const allValues = result.rows
        .map((row) => finiteNumber(row[distributionCol]))
        .filter((value): value is number => value !== null);
      const yRange = makeRange(allValues);
      const toY = (value: number) => PAD_TOP + ((yRange.max - value) / yRange.span) * PLOT_HEIGHT;
      const slotWidth = PLOT_WIDTH / groups.length;
      const boxWidth = Math.min(64, slotWidth * 0.55);

      return (
        <div>
          <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="h-auto w-full min-w-[34rem]">
            {renderYAxis(yRange.min, yRange.max)}
            {groups.map((group, index) => {
              const center = PAD_LEFT + (index + 0.5) * slotWidth;
              const capWidth = boxWidth * 0.45;
              return (
                <g key={group.label}>
                  <line x1={center} y1={toY(group.high)} x2={center} y2={toY(group.low)} stroke="var(--accent)" />
                  <line x1={center - capWidth / 2} y1={toY(group.high)} x2={center + capWidth / 2} y2={toY(group.high)} stroke="var(--accent)" />
                  <line x1={center - capWidth / 2} y1={toY(group.low)} x2={center + capWidth / 2} y2={toY(group.low)} stroke="var(--accent)" />
                  <rect
                    x={center - boxWidth / 2}
                    y={toY(group.q3)}
                    width={boxWidth}
                    height={Math.max(1, toY(group.q1) - toY(group.q3))}
                    fill="var(--accent-soft)"
                    stroke="var(--accent)"
                  />
                  <line
                    x1={center - boxWidth / 2}
                    y1={toY(group.median)}
                    x2={center + boxWidth / 2}
                    y2={toY(group.median)}
                    stroke="var(--accent)"
                    strokeWidth="2"
                  />
                  {group.outliers.map((value, outlierIndex) => (
                    <circle key={outlierIndex} cx={center} cy={toY(value)} r="3" fill="var(--run)">
                      <title>{`Outlier: ${formatNumber(value)}`}</title>
                    </circle>
                  ))}
                  <text x={center} y={HEIGHT - 24} textAnchor="middle" className="fill-muted font-mono text-[10px]">
                    {shortLabel(group.label)}
                    <title>{`${group.label}: ${group.count} values`}</title>
                  </text>
                </g>
              );
            })}
            <text x={PAD_LEFT + PLOT_WIDTH / 2} y={HEIGHT - 6} textAnchor="middle" className="fill-muted font-mono text-[11px]">
              {shortLabel(distributionCol, 24)}
            </text>
          </svg>
          {grouped.size > groups.length && (
            <p className="mt-2 text-xs text-muted">Showing the 8 groups with the most rows.</p>
          )}
        </div>
      );
    }

    const limit = chartType === "bar" ? 20 : 80;
    const points = result.rows
      .slice(0, limit)
      .map((row, index) => ({
        label: String(row[categoryCol] ?? `Row ${index + 1}`),
        value: finiteNumber(row[valueCol]),
      }))
      .filter((point): point is { label: string; value: number } => point.value !== null);
    if (!points.length) return <p className="text-sm text-muted">No numeric values to plot.</p>;

    const yRange = makeRange(points.map((point) => point.value), chartType === "bar");
    const toY = (value: number) => PAD_TOP + ((yRange.max - value) / yRange.span) * PLOT_HEIGHT;
    const slotWidth = PLOT_WIDTH / points.length;
    const baseline = chartType === "bar" ? toY(0) : PAD_TOP + PLOT_HEIGHT;

    return (
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="h-auto w-full min-w-[34rem]">
        {renderYAxis(yRange.min, yRange.max)}
        <line x1={PAD_LEFT} y1={baseline} x2={WIDTH - PAD_RIGHT} y2={baseline} stroke="var(--muted)" />
        {chartType === "bar" ? (
          points.map((point, index) => {
            const center = PAD_LEFT + (index + 0.5) * slotWidth;
            const valueY = toY(point.value);
            const barWidth = Math.min(48, slotWidth * 0.68);
            return (
              <g key={index}>
                <rect
                  x={center - barWidth / 2}
                  y={Math.min(valueY, baseline)}
                  width={barWidth}
                  height={Math.max(1, Math.abs(baseline - valueY))}
                  fill="var(--accent)"
                >
                  <title>{`${point.label}: ${formatNumber(point.value)}`}</title>
                </rect>
                {(points.length <= 10 || index % Math.ceil(points.length / 8) === 0) && (
                  <text x={center} y={HEIGHT - 24} textAnchor="middle" className="fill-muted font-mono text-[10px]">
                    {shortLabel(point.label)}
                  </text>
                )}
              </g>
            );
          })
        ) : (
          <>
            <path
              d={points
                .map((point, index) => {
                  const x = PAD_LEFT + (index + 0.5) * slotWidth;
                  return `${index === 0 ? "M" : "L"} ${x} ${toY(point.value)}`;
                })
                .join(" ")}
              fill="none"
              stroke="var(--accent)"
              strokeWidth="2.5"
            />
            {points.map((point, index) => {
              const x = PAD_LEFT + (index + 0.5) * slotWidth;
              return (
                <g key={index}>
                  <circle cx={x} cy={toY(point.value)} r="3.5" fill="var(--accent)">
                    <title>{`${point.label}: ${formatNumber(point.value)}`}</title>
                  </circle>
                  {(points.length <= 10 || index % Math.ceil(points.length / 8) === 0) && (
                    <text x={x} y={HEIGHT - 24} textAnchor="middle" className="fill-muted font-mono text-[10px]">
                      {shortLabel(point.label)}
                    </text>
                  )}
                </g>
              );
            })}
          </>
        )}
        <text x={PAD_LEFT + PLOT_WIDTH / 2} y={HEIGHT - 6} textAnchor="middle" className="fill-muted font-mono text-[11px]">
          {shortLabel(categoryCol, 24)}
        </text>
      </svg>
    );
  };

  const displayedLimit = chartType === "bar" ? 20 : chartType === "line" || chartType === "scatter" ? 80 : null;

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
        <div className="segmented flex-wrap" role="group" aria-label="Chart type">
          {CHART_TYPES.map(({ type, label }) => {
            const isRecommended = recommendations.some((recommendation) => recommendation.type === type);
            return (
              <button
                key={type}
                type="button"
                aria-pressed={chartType === type}
                onClick={() => setChartType(type)}
                title={isRecommended ? "Suggested for this result" : undefined}
              >
                {label}
                {isRecommended && <span className="ml-1.5 inline-block h-1.5 w-1.5 rounded-full bg-run align-middle" />}
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-3">{renderInputs()}</div>
      </div>

      <div className="overflow-x-auto p-4">{renderChart()}</div>

      {displayedLimit && result.rows.length > displayedLimit && (
        <p className="px-4 pb-3 text-xs text-muted">
          Showing the first {displayedLimit} of {result.rows.length.toLocaleString()} rows.
        </p>
      )}
    </div>
  );
}
