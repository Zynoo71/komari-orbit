import { useId } from "react";
import { formatShortTime } from "@/lib/format";
import type { ResolvedPingSlot } from "@/types/komari";

function getStrokeVar(level: 0 | 1 | 2 | 3 | 4): string {
  switch (level) {
    case 1:
      return "var(--ok)";
    case 2:
      return "var(--warn)";
    case 3:
      return "var(--high)";
    case 4:
      return "var(--bad)";
    default:
      return "var(--fg-subtle)";
  }
}

/**
 * Smooth minimalist SVG sparkline for ping latency history.
 * Replaces noisy segmented pixel blocks with a crisp, calm telemetry curve.
 */
export function PingSparkline({
  slot,
  height = 14,
  className = "w-full",
}: {
  slot: ResolvedPingSlot;
  height?: number;
  className?: string;
}) {
  const gradId = useId();
  const width = 96;
  const padY = 2;

  const validValues = slot.bars
    .map((b) => b.latency)
    .filter((v): v is number => v !== null && Number.isFinite(v));

  const strokeColor = getStrokeVar(slot.healthLevel);

  if (validValues.length < 2) {
    return (
      <svg
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        className={className}
        style={{ height }}
        aria-hidden="true"
      >
        <line
          x1="0"
          y1={height / 2}
          x2={width}
          y2={height / 2}
          stroke="var(--track)"
          strokeWidth="1"
          strokeDasharray="2 3"
        />
      </svg>
    );
  }

  const rawMin = Math.min(...validValues);
  const rawMax = Math.max(...validValues);
  // Keep flat low-jitter lines looking calm instead of artificially amplifying 1ms noise
  const span = Math.max(rawMax - rawMin, Math.max(8, rawMin * 0.25));
  const minVal = rawMin - span * 0.12;
  const maxVal = rawMin + span * 1.12;

  const n = slot.bars.length;
  const pts: Array<{ x: number; y: number; loss: number }> = [];

  for (let i = 0; i < n; i++) {
    const bar = slot.bars[i];
    if (bar.latency === null) continue;
    const x = n > 1 ? (i / (n - 1)) * width : width / 2;
    const ratio = (bar.latency - minVal) / (maxVal - minVal);
    const y = padY + (1 - Math.max(0, Math.min(1, ratio))) * (height - padY * 2);
    pts.push({ x, y, loss: bar.loss ?? 0 });
  }

  // Smooth quadratic midpoint path
  let linePath = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 1; i < pts.length; i++) {
    const prev = pts[i - 1];
    const curr = pts[i];
    const mx = ((prev.x + curr.x) * 0.5).toFixed(1);
    const my = ((prev.y + curr.y) * 0.5).toFixed(1);
    linePath += ` Q ${prev.x.toFixed(1)} ${prev.y.toFixed(1)} ${mx} ${my}`;
  }
  const last = pts[pts.length - 1];
  linePath += ` L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`;

  const areaPath = `${linePath} L ${last.x.toFixed(1)} ${height} L ${pts[0].x.toFixed(1)} ${height} Z`;

  const firstTime = slot.bars[0]?.time ? formatShortTime(slot.bars[0].time) : "";
  const lastTime = slot.bars[n - 1]?.time ? formatShortTime(slot.bars[n - 1].time) : "";
  const summaryTitle = [
    `${slot.taskName} → ${slot.targetLabel}`,
    firstTime && lastTime ? `${firstTime} - ${lastTime}` : "",
    `最小 ${Math.round(rawMin)} ms · 均值 ${
      slot.avgLatencyMs !== null ? `${Math.round(slot.avgLatencyMs)} ms` : "-"
    } · 最大 ${Math.round(rawMax)} ms · 丢包 ${slot.lossPercent.toFixed(1)}%`,
  ]
    .filter(Boolean)
    .join("\n");

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      className={className}
      style={{ height, display: "block" }}
    >
      <title>{summaryTitle}</title>
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={strokeColor} stopOpacity="0.22" />
          <stop offset="100%" stopColor={strokeColor} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#${gradId})`} />
      <path
        d={linePath}
        fill="none"
        stroke={strokeColor}
        strokeWidth="1.35"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeOpacity="0.82"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}
