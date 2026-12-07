import { useEffect, useId, useLayoutEffect, useRef } from "react";
import { formatShortTime } from "@/lib/format";
import { easeOutCubic, prefersReducedMotion, scheduleTween } from "@/lib/tween";
import type { ResolvedPingSlot } from "@/types/komari";

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

interface Point {
  x: number;
  y: number;
}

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

function buildSmoothPaths(
  pts: Point[],
  height: number
): { linePath: string; areaPath: string } {
  if (!pts.length) return { linePath: "", areaPath: "" };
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
  return { linePath, areaPath };
}

function pointsDiffer(a: Point[], b: Point[]): boolean {
  if (a.length !== b.length) return true;
  for (let i = 0; i < a.length; i++) {
    if (Math.abs(a[i].x - b[i].x) > 0.15 || Math.abs(a[i].y - b[i].y) > 0.15) {
      return true;
    }
  }
  return false;
}

/**
 * Smooth minimalist SVG sparkline for ping latency history.
 * Morphs seamlessly between updates via shared RAF without React re-renders.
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
  const hasCurve = validValues.length >= 2;

  const pts: Point[] = [];
  let rawMin = 0;
  let rawMax = 0;

  if (hasCurve) {
    rawMin = Math.min(...validValues);
    rawMax = Math.max(...validValues);
    // Keep flat low-jitter lines looking calm instead of artificially amplifying 1ms noise
    const span = Math.max(rawMax - rawMin, Math.max(8, rawMin * 0.25));
    const minVal = rawMin - span * 0.12;
    const maxVal = rawMin + span * 1.12;

    const n = slot.bars.length;
    for (let i = 0; i < n; i++) {
      const bar = slot.bars[i];
      if (bar.latency === null) continue;
      const x = n > 1 ? (i / (n - 1)) * width : width / 2;
      const ratio = (bar.latency - minVal) / (maxVal - minVal);
      const y = padY + (1 - Math.max(0, Math.min(1, ratio))) * (height - padY * 2);
      pts.push({ x, y });
    }
  }

  const targetPaths = hasCurve ? buildSmoothPaths(pts, height) : { linePath: "", areaPath: "" };
  const ptsKey = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(";");

  const lineRef = useRef<SVGPathElement>(null);
  const areaRef = useRef<SVGPathElement>(null);
  const initialPathsRef = useRef<{ linePath: string; areaPath: string } | null>(null);
  if (hasCurve && !initialPathsRef.current) {
    initialPathsRef.current = targetPaths;
  }
  const currentPtsRef = useRef<Point[] | null>(hasCurve ? pts : null);
  const cancelRef = useRef<(() => void) | null>(null);

  useIsomorphicLayoutEffect(() => {
    if (cancelRef.current) {
      cancelRef.current();
      cancelRef.current = null;
    }

    if (!hasCurve) {
      currentPtsRef.current = null;
      initialPathsRef.current = null;
      return;
    }

    const lineEl = lineRef.current;
    const areaEl = areaRef.current;
    if (!lineEl || !areaEl) {
      currentPtsRef.current = pts;
      return;
    }

    const from = currentPtsRef.current;
    const to = pts;

    if (
      !from ||
      from.length !== to.length ||
      !pointsDiffer(from, to) ||
      prefersReducedMotion() ||
      (typeof document !== "undefined" && document.hidden)
    ) {
      currentPtsRef.current = to;
      lineEl.setAttribute("d", targetPaths.linePath);
      areaEl.setAttribute("d", targetPaths.areaPath);
      return;
    }

    const snapshotFrom = from.map((p) => ({ x: p.x, y: p.y }));
    const startTime = performance.now();
    const duration = 480;

    cancelRef.current = scheduleTween((now) => {
      if (typeof document !== "undefined" && document.hidden) {
        currentPtsRef.current = to;
        lineEl.setAttribute("d", targetPaths.linePath);
        areaEl.setAttribute("d", targetPaths.areaPath);
        cancelRef.current = null;
        return false;
      }

      const progress = Math.min(1, (now - startTime) / duration);
      const eased = easeOutCubic(progress);
      const interp: Point[] =
        progress >= 1
          ? to
          : to.map((tp, idx) => ({
              x: snapshotFrom[idx].x + (tp.x - snapshotFrom[idx].x) * eased,
              y: snapshotFrom[idx].y + (tp.y - snapshotFrom[idx].y) * eased,
            }));

      currentPtsRef.current = interp;
      const paths = progress >= 1 ? targetPaths : buildSmoothPaths(interp, height);
      lineEl.setAttribute("d", paths.linePath);
      areaEl.setAttribute("d", paths.areaPath);

      if (progress >= 1) {
        cancelRef.current = null;
        return false;
      }
      return true;
    });

    return () => {
      if (cancelRef.current) {
        cancelRef.current();
        cancelRef.current = null;
      }
    };
  }, [hasCurve, ptsKey, height]);

  if (!hasCurve) {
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

  const n = slot.bars.length;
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

  const initPaths = initialPathsRef.current ?? targetPaths;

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
          <stop
            offset="0%"
            stopColor={strokeColor}
            stopOpacity="0.22"
            style={{ transition: "stop-color 450ms ease" }}
          />
          <stop
            offset="100%"
            stopColor={strokeColor}
            stopOpacity="0"
            style={{ transition: "stop-color 450ms ease" }}
          />
        </linearGradient>
      </defs>
      <path ref={areaRef} d={initPaths.areaPath} fill={`url(#${gradId})`} />
      <path
        ref={lineRef}
        d={initPaths.linePath}
        fill="none"
        stroke={strokeColor}
        strokeWidth="1.35"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeOpacity="0.82"
        vectorEffect="non-scaling-stroke"
        style={{ transition: "stroke 450ms ease" }}
      />
    </svg>
  );
}
