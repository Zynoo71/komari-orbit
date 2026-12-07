import { useEffect, useMemo, useRef, useState } from "react";
import {
  geoDistance,
  geoGraticule10,
  geoInterpolate,
  geoOrthographic,
  geoPath,
} from "d3-geo";
import { feature } from "topojson-client";
import type { Topology, GeometryCollection } from "topojson-specification";
import worldAtlas from "world-atlas/countries-110m.json";
import {
  ChevronDown,
  ChevronUp,
  Compass,
  Pause,
  Play,
  Radar,
  SlidersHorizontal,
} from "lucide-react";
import { useApp } from "@/contexts/AppContext";
import { cn } from "@/lib/cn";
import { resolveNodeGeo } from "@/lib/geo";
import { healthLevelToHex } from "@/lib/ping-stats";
import { getRegionEmoji } from "@/lib/region";
import type { DisplayNode, ResolvedPingSlot } from "@/types/komari";

interface GlobeNodePoint {
  node: DisplayNode;
  coord: [number, number];
  cityLabel: string;
  slots: ResolvedPingSlot[];
}

interface GlobeArc {
  id: string;
  nodeUuid: string;
  nodeName: string;
  from: [number, number];
  to: [number, number];
  label: string;
  targetLabel: string;
  latencyMs: number | null;
  lossPercent: number;
  healthLevel: 0 | 1 | 2 | 3 | 4;
  phaseOffset: number;
}

interface ProjectedHit {
  node: DisplayNode;
  x: number;
  y: number;
  cityLabel: string;
  slots: ResolvedPingSlot[];
}

const countriesFeature = feature(
  worldAtlas as unknown as Topology<{ countries: GeometryCollection }>,
  (worldAtlas as unknown as Topology<{ countries: GeometryCollection }>).objects.countries
);

const graticule = geoGraticule10();

function isPointVisible(
  coord: [number, number],
  rotation: [number, number, number]
): boolean {
  const center: [number, number] = [-rotation[0], -rotation[1]];
  return geoDistance(coord, center) < Math.PI / 2 - 0.02;
}

function hashPhase(str: string): number {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = (h * 31 + str.charCodeAt(i)) % 1000;
  }
  return h / 1000;
}

/** Normalize angle delta into [-180, 180] for shortest-path globe spin */
function shortestAngleDelta(from: number, to: number): number {
  let diff = ((to - from + 540) % 360) - 180;
  if (diff < -180) diff += 360;
  return diff;
}

export function OrbitGlobe({
  onSelectRegionFilter,
  onOpenPingConfig,
}: {
  onSelectRegionFilter?: (regionLabel: string | null) => void;
  onOpenPingConfig: (nodeUuid?: string) => void;
}) {
  const {
    nodes,
    pingBundles,
    resolvedTheme,
    settings,
    focusedNodeUuid,
    setFocusedNodeUuid,
    goInstance,
  } = useApp();

  const isDark = resolvedTheme === "dark";
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [collapsed, setCollapsed] = useState(false);
  const [autoRotate, setAutoRotate] = useState(settings.globeAutoRotate);
  const [hoveredHit, setHoveredHit] = useState<ProjectedHit | null>(null);

  // Mutable animation state stored in refs for 60fps canvas rendering without React churn
  const rotationRef = useRef<[number, number, number]>([-112, -22, 0]);
  const targetRotationRef = useRef<[number, number] | null>(null);
  const draggingRef = useRef(false);
  const dragStartRef = useRef<{ x: number; y: number; rot: [number, number, number] } | null>(null);
  const projectedHitsRef = useRef<ProjectedHit[]>([]);

  useEffect(() => {
    setAutoRotate(settings.globeAutoRotate);
  }, [settings.globeAutoRotate]);

  const globePoints = useMemo<GlobeNodePoint[]>(() => {
    return nodes.map((node) => {
      const geo = resolveNodeGeo(node);
      const bundle = pingBundles[node.uuid];
      return {
        node,
        coord: geo.coord,
        cityLabel: geo.label,
        slots: bundle?.slots ?? [],
      };
    });
  }, [nodes, pingBundles]);

  const arcs = useMemo<GlobeArc[]>(() => {
    const list: GlobeArc[] = [];
    for (const pt of globePoints) {
      if (pt.node.presence === "offline") continue;
      for (const slot of pt.slots) {
        // Avoid degenerate 0-length arc if target equals origin
        const dist = geoDistance(pt.coord, slot.targetCoord);
        const dest: [number, number] =
          dist < 0.025
            ? [slot.targetCoord[0] + 2.8, slot.targetCoord[1] + 1.6]
            : slot.targetCoord;

        list.push({
          id: `${pt.node.uuid}:${slot.taskId}`,
          nodeUuid: pt.node.uuid,
          nodeName: pt.node.name,
          from: pt.coord,
          to: dest,
          label: slot.label,
          targetLabel: slot.targetLabel,
          latencyMs: slot.latencyMs,
          lossPercent: slot.lossPercent,
          healthLevel: slot.healthLevel,
          phaseOffset: hashPhase(`${pt.node.uuid}-${slot.taskId}`),
        });
      }
    }
    return list;
  }, [globePoints]);

  // Smoothly spin globe toward focused node when user hovers/selects a node card
  useEffect(() => {
    if (!focusedNodeUuid) {
      targetRotationRef.current = null;
      return;
    }
    const found = globePoints.find((p) => p.node.uuid === focusedNodeUuid);
    if (!found) return;
    targetRotationRef.current = [-found.coord[0], Math.max(-52, Math.min(52, -found.coord[1]))];
  }, [focusedNodeUuid, globePoints]);

  // Active telemetry summary for the right-hand HUD rail
  const activePoint = useMemo(() => {
    const id = hoveredHit?.node.uuid ?? focusedNodeUuid;
    if (id) return globePoints.find((p) => p.node.uuid === id) ?? null;
    return globePoints.find((p) => p.slots.length > 0 && p.node.online) ?? globePoints[0] ?? null;
  }, [globePoints, hoveredHit, focusedNodeUuid]);

  // Main HiDPI Canvas 2D rendering loop
  useEffect(() => {
    if (collapsed || !settings.showGlobe) return;
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let rafId = 0;
    let width = 360;
    let height = 300;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      const rect = container.getBoundingClientRect();
      width = Math.max(260, Math.floor(rect.width));
      height = Math.max(250, Math.floor(rect.height));
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);

    const draw = (nowMs: number) => {
      const t = nowMs * 0.001;

      // Update rotation
      if (!draggingRef.current) {
        if (targetRotationRef.current) {
          const [tLon, tLat] = targetRotationRef.current;
          const cur = rotationRef.current;
          const dLon = shortestAngleDelta(cur[0], tLon);
          const dLat = tLat - cur[1];
          rotationRef.current = [cur[0] + dLon * 0.085, cur[1] + dLat * 0.085, 0];
        } else if (autoRotate && !hoveredHit) {
          rotationRef.current = [
            (rotationRef.current[0] - 0.14) % 360,
            rotationRef.current[1],
            0,
          ];
        }
      }

      const cx = width * 0.5;
      const cy = height * 0.51;
      const radius = Math.min(width * 0.43, height * 0.44);

      const projection = geoOrthographic()
        .translate([cx, cy])
        .scale(radius)
        .clipAngle(90)
        .rotate(rotationRef.current);

      const path = geoPath(projection, ctx);

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, width, height);

      // 1. Soft atmospheric halo behind globe
      const haloGrad = ctx.createRadialGradient(
        cx,
        cy,
        radius * 0.86,
        cx,
        cy,
        radius * 1.24
      );
      if (isDark) {
        haloGrad.addColorStop(0, "rgba(56, 189, 248, 0.18)");
        haloGrad.addColorStop(0.55, "rgba(56, 189, 248, 0.045)");
        haloGrad.addColorStop(1, "rgba(56, 189, 248, 0)");
      } else {
        haloGrad.addColorStop(0, "rgba(2, 132, 199, 0.12)");
        haloGrad.addColorStop(0.6, "rgba(2, 132, 199, 0.03)");
        haloGrad.addColorStop(1, "rgba(2, 132, 199, 0)");
      }
      ctx.beginPath();
      ctx.arc(cx, cy, radius * 1.24, 0, Math.PI * 2);
      ctx.fillStyle = haloGrad;
      ctx.fill();

      // 2. Luminous glass sphere fill
      const sphereGrad = ctx.createRadialGradient(
        cx - radius * 0.34,
        cy - radius * 0.34,
        radius * 0.08,
        cx,
        cy,
        radius
      );
      if (isDark) {
        sphereGrad.addColorStop(0, "rgba(32, 52, 79, 0.58)");
        sphereGrad.addColorStop(0.65, "rgba(13, 22, 36, 0.78)");
        sphereGrad.addColorStop(1, "rgba(8, 14, 24, 0.92)");
      } else {
        sphereGrad.addColorStop(0, "rgba(255, 255, 255, 0.95)");
        sphereGrad.addColorStop(0.68, "rgba(235, 243, 252, 0.92)");
        sphereGrad.addColorStop(1, "rgba(213, 228, 244, 0.88)");
      }
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fillStyle = sphereGrad;
      ctx.fill();

      // 3. Fine graticule lines
      ctx.beginPath();
      path(graticule);
      ctx.strokeStyle = isDark
        ? "rgba(148, 186, 224, 0.085)"
        : "rgba(15, 23, 42, 0.065)";
      ctx.lineWidth = 0.65;
      ctx.stroke();

      // 4. Vector continents (luminous fill + hairline outline)
      ctx.beginPath();
      path(countriesFeature);
      ctx.fillStyle = isDark
        ? "rgba(56, 189, 248, 0.11)"
        : "rgba(14, 116, 144, 0.1)";
      ctx.fill();
      ctx.strokeStyle = isDark
        ? "rgba(125, 211, 252, 0.32)"
        : "rgba(2, 132, 199, 0.28)";
      ctx.lineWidth = 0.75;
      ctx.stroke();

      // 5. Crisp Fresnel rim edge on sphere
      const rimGrad = ctx.createRadialGradient(cx, cy, radius * 0.82, cx, cy, radius);
      if (isDark) {
        rimGrad.addColorStop(0, "rgba(56, 189, 248, 0)");
        rimGrad.addColorStop(1, "rgba(125, 211, 252, 0.24)");
      } else {
        rimGrad.addColorStop(0, "rgba(2, 132, 199, 0)");
        rimGrad.addColorStop(1, "rgba(2, 132, 199, 0.14)");
      }
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fillStyle = rimGrad;
      ctx.fill();
      ctx.strokeStyle = isDark
        ? "rgba(125, 211, 252, 0.34)"
        : "rgba(2, 132, 199, 0.22)";
      ctx.lineWidth = 1;
      ctx.stroke();

      // 6. Elevated great-circle Ping arcs
      const focusId = hoveredHit?.node.uuid ?? focusedNodeUuid;
      const centerGeo: [number, number] = [-rotationRef.current[0], -rotationRef.current[1]];

      for (const arc of arcs) {
        const isFocusedArc = !focusId || arc.nodeUuid === focusId;
        const arcColor = healthLevelToHex(arc.healthLevel, isDark);
        const interp = geoInterpolate(arc.from, arc.to);
        const angularDist = geoDistance(arc.from, arc.to);
        const maxLift = Math.min(0.26, 0.055 + angularDist * 0.11);
        const steps = 32;

        const pts: Array<{ x: number; y: number; visible: boolean }> = [];
        for (let i = 0; i <= steps; i++) {
          const u = i / steps;
          const geoPt = interp(u);
          const vis = geoDistance(geoPt, centerGeo) < Math.PI / 2 + 0.06;
          const elevScale = radius * (1 + Math.sin(u * Math.PI) * maxLift);
          const p = geoOrthographic()
            .translate([cx, cy])
            .scale(elevScale)
            .rotate(rotationRef.current)(geoPt);
          if (p) {
            pts.push({ x: p[0], y: p[1], visible: vis });
          }
        }

        if (pts.length < 2) continue;

        ctx.save();
        ctx.beginPath();
        let started = false;
        for (const p of pts) {
          if (!p.visible) {
            started = false;
            continue;
          }
          if (!started) {
            ctx.moveTo(p.x, p.y);
            started = true;
          } else {
            ctx.lineTo(p.x, p.y);
          }
        }

        ctx.strokeStyle = arcColor;
        ctx.globalAlpha = isFocusedArc ? (focusId ? 0.85 : 0.44) : 0.1;
        ctx.lineWidth = isFocusedArc && focusId ? 1.85 : 1.15;
        if (arc.lossPercent >= 5) {
          ctx.setLineDash([4, 4]);
        }
        ctx.stroke();
        ctx.setLineDash([]);

        // Animated pulse packet traveling along the ping arc
        const speed =
          arc.latencyMs !== null
            ? Math.max(0.16, Math.min(0.42, 0.38 - arc.latencyMs / 950))
            : 0.22;
        const progress = (t * speed + arc.phaseOffset) % 1;
        const idx = Math.floor(progress * (pts.length - 1));
        const head = pts[idx];

        if (head?.visible && isFocusedArc) {
          // Soft glow halo around packet
          ctx.beginPath();
          ctx.arc(head.x, head.y, focusId ? 4.8 : 3.4, 0, Math.PI * 2);
          ctx.fillStyle = arcColor;
          ctx.globalAlpha = focusId ? 0.32 : 0.22;
          ctx.fill();

          // Bright core
          ctx.beginPath();
          ctx.arc(head.x, head.y, focusId ? 2.1 : 1.5, 0, Math.PI * 2);
          ctx.fillStyle = isDark ? "#ffffff" : arcColor;
          ctx.globalAlpha = focusId ? 0.96 : 0.78;
          ctx.fill();
        }

        // Destination beacon dot when focused
        const destPt = pts[pts.length - 1];
        if (focusId && isFocusedArc && destPt?.visible) {
          ctx.beginPath();
          ctx.arc(destPt.x, destPt.y, 2.8, 0, Math.PI * 2);
          ctx.fillStyle = arcColor;
          ctx.globalAlpha = 0.95;
          ctx.fill();

          // Compact inline latency badge at target end
          const badge = `${arc.label} ${
            arc.latencyMs !== null ? `${Math.round(arc.latencyMs)}ms` : "-"
          }`;
          ctx.font = '500 10px "Inter", system-ui, sans-serif';
          const tw = ctx.measureText(badge).width;
          const bx = destPt.x + 7;
          const by = destPt.y - 9;

          ctx.globalAlpha = 0.92;
          ctx.fillStyle = isDark ? "rgba(8, 12, 18, 0.86)" : "rgba(255, 255, 255, 0.92)";
          ctx.strokeStyle = arcColor;
          ctx.lineWidth = 0.8;
          ctx.beginPath();
          ctx.roundRect(bx, by, tw + 10, 17, 5);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = isDark ? "#eef4fb" : "#0f172a";
          ctx.fillText(badge, bx + 5, by + 11.5);
        }

        ctx.restore();
      }

      // 7. Server node beacons + hit-test cache
      const hits: ProjectedHit[] = [];
      for (const pt of globePoints) {
        if (!isPointVisible(pt.coord, rotationRef.current)) continue;
        const pos = projection(pt.coord);
        if (!pos) continue;

        const [x, y] = pos;
        hits.push({
          node: pt.node,
          x,
          y,
          cityLabel: pt.cityLabel,
          slots: pt.slots,
        });

        const isFocused = focusId === pt.node.uuid;
        const dotColor =
          pt.node.presence === "online"
            ? isDark
              ? "#38bdf8"
              : "#0284c7"
            : pt.node.presence === "syncing"
              ? "#38bdf8"
              : isDark
                ? "#fb7185"
                : "#e11d48";

        // Outer breathing ring
        const pulse = (Math.sin(t * 2.4 + hashPhase(pt.node.uuid) * 6.28) + 1) * 0.5;
        ctx.save();
        ctx.beginPath();
        ctx.arc(x, y, isFocused ? 9 + pulse * 4 : 5.5 + pulse * 2.5, 0, Math.PI * 2);
        ctx.fillStyle = dotColor;
        ctx.globalAlpha = isFocused ? 0.28 : 0.14;
        ctx.fill();

        // Inner crisp node dot
        ctx.beginPath();
        ctx.arc(x, y, isFocused ? 4.2 : 3.0, 0, Math.PI * 2);
        ctx.fillStyle = dotColor;
        ctx.globalAlpha = 0.96;
        ctx.fill();

        ctx.beginPath();
        ctx.arc(x, y, isFocused ? 1.8 : 1.2, 0, Math.PI * 2);
        ctx.fillStyle = "#ffffff";
        ctx.globalAlpha = 0.9;
        ctx.fill();
        ctx.restore();
      }

      projectedHitsRef.current = hits;
      ctx.restore();
      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [collapsed, settings.showGlobe, isDark, autoRotate, arcs, globePoints, focusedNodeUuid, hoveredHit]);

  if (!settings.showGlobe) return null;

  const findNearestHit = (clientX: number, clientY: number): ProjectedHit | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    let best: ProjectedHit | null = null;
    let bestDist = 18;
    for (const h of projectedHitsRef.current) {
      const d = Math.hypot(h.x - x, h.y - y);
      if (d < bestDist) {
        bestDist = d;
        best = h;
      }
    }
    return best;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    draggingRef.current = true;
    targetRotationRef.current = null;
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      rot: [...rotationRef.current] as [number, number, number],
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (draggingRef.current && dragStartRef.current) {
      const dx = e.clientX - dragStartRef.current.x;
      const dy = e.clientY - dragStartRef.current.y;
      rotationRef.current = [
        dragStartRef.current.rot[0] + dx * 0.42,
        Math.max(-62, Math.min(62, dragStartRef.current.rot[1] - dy * 0.38)),
        0,
      ];
      return;
    }
    const hit = findNearestHit(e.clientX, e.clientY);
    setHoveredHit(hit);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const start = dragStartRef.current;
    draggingRef.current = false;
    dragStartRef.current = null;

    if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 5) {
      const hit = findNearestHit(e.clientX, e.clientY);
      if (hit) {
        setFocusedNodeUuid(
          focusedNodeUuid === hit.node.uuid ? null : hit.node.uuid
        );
      } else {
        setFocusedNodeUuid(null);
      }
    }
  };

  const resetView = () => {
    setFocusedNodeUuid(null);
    targetRotationRef.current = [-112, -22];
    onSelectRegionFilter?.(null);
  };

  return (
    <section className="orbit-glass overflow-hidden rounded-2xl">
      {/* Compact Header Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-2.5 sm:px-5">
        <div className="flex items-center gap-2.5">
          <span className="flex size-7 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)]">
            <Radar className="size-4" />
          </span>
          <div>
            <h2 className="text-sm font-semibold leading-tight">
              全球轨道拓扑 · Ping 飞线
            </h2>
            <p className="text-[11px] text-fg-muted">
              拖拽旋转 · 点击节点聚焦该机延迟链路（最多 3 条/机）
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {/* Health Legend */}
          <div className="hidden items-center gap-2.5 pr-2 text-[11px] text-fg-muted md:flex">
            <span className="inline-flex items-center gap-1">
              <i className="health-bg-1 size-2 rounded-full" /> 极佳
            </span>
            <span className="inline-flex items-center gap-1">
              <i className="health-bg-2 size-2 rounded-full" /> 良好
            </span>
            <span className="inline-flex items-center gap-1">
              <i className="health-bg-3 size-2 rounded-full" /> 偏高
            </span>
            <span className="inline-flex items-center gap-1">
              <i className="health-bg-4 size-2 rounded-full" /> 拥堵/丢包
            </span>
          </div>

          <button
            type="button"
            onClick={() => setAutoRotate((v) => !v)}
            className="orbit-icon-btn"
            title={autoRotate ? "暂停自转" : "恢复自转"}
            aria-label={autoRotate ? "暂停自转" : "恢复自转"}
          >
            {autoRotate ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
          </button>

          <button
            type="button"
            onClick={resetView}
            className="orbit-icon-btn"
            title="重置视角"
            aria-label="重置视角"
          >
            <Compass className="size-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            className="orbit-icon-btn"
            title={collapsed ? "展开地球" : "收起地球"}
            aria-label={collapsed ? "展开地球" : "收起地球"}
          >
            {collapsed ? (
              <ChevronDown className="size-4" />
            ) : (
              <ChevronUp className="size-4" />
            )}
          </button>
        </div>
      </div>

      {!collapsed ? (
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.35fr)_minmax(280px,0.65fr)]">
          {/* Left: Vector Luminous Globe Canvas */}
          <div
            ref={containerRef}
            className="relative h-[270px] w-full select-none sm:h-[320px]"
          >
            <canvas
              ref={canvasRef}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerLeave={() => {
                draggingRef.current = false;
                setHoveredHit(null);
              }}
              className={cn(
                "block h-full w-full touch-none",
                hoveredHit ? "cursor-pointer" : "cursor-grab active:cursor-grabbing"
              )}
            />

            {/* Floating Hover Tooltip */}
            {hoveredHit ? (
              <div
                className="pointer-events-none absolute z-10 rounded-xl border border-[var(--border)] bg-[var(--surface-strong)] px-3 py-2 text-xs shadow-xl backdrop-blur-md"
                style={{
                  left: Math.min(Math.max(12, hoveredHit.x + 14), 260),
                  top: Math.max(12, hoveredHit.y - 24),
                }}
              >
                <div className="flex items-center gap-1.5 font-semibold">
                  <span>{getRegionEmoji(hoveredHit.node.region)}</span>
                  <span>{hoveredHit.node.name}</span>
                  <span className="text-[11px] font-normal text-fg-muted">
                    · {hoveredHit.cityLabel}
                  </span>
                </div>
                {hoveredHit.slots.length > 0 ? (
                  <div className="mt-1 space-y-0.5 text-[11px] tabular-nums">
                    {hoveredHit.slots.map((s) => (
                      <div key={s.taskId} className="flex items-center justify-between gap-4">
                        <span className="text-fg-muted">
                          → {s.label} ({s.targetLabel})
                        </span>
                        <span className={`font-medium health-text-${s.healthLevel}`}>
                          {s.latencyMs !== null ? `${Math.round(s.latencyMs)} ms` : "-"} ·{" "}
                          {s.lossPercent.toFixed(1)}%
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="mt-1 text-[11px] text-fg-muted">暂无延迟检测数据</p>
                )}
              </div>
            ) : null}
          </div>

          {/* Right: Live Ping Arc Telemetry Inspector */}
          <div className="flex flex-col justify-between border-t border-[var(--border)] p-4 lg:border-l lg:border-t-0">
            {activePoint ? (
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-base">{getRegionEmoji(activePoint.node.region)}</span>
                      <button
                        type="button"
                        onClick={() => goInstance(activePoint.node.uuid)}
                        className="truncate text-sm font-semibold hover:text-[var(--accent)]"
                      >
                        {activePoint.node.name}
                      </button>
                    </div>
                    <p className="mt-0.5 text-xs text-fg-muted">
                      节点坐标：{activePoint.cityLabel} ·{" "}
                      {focusedNodeUuid === activePoint.node.uuid ? "已锁定聚焦" : "悬浮卡片可实时切换"}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => onOpenPingConfig(activePoint.node.uuid)}
                    className="orbit-btn px-2.5 py-1 text-xs"
                    title="配置该节点的 Ping 检测项"
                  >
                    <SlidersHorizontal className="size-3.5" />
                    配置
                  </button>
                </div>

                {/* Up to 3 Ping Arcs of the active node */}
                <div className="space-y-2">
                  {activePoint.slots.length > 0 ? (
                    activePoint.slots.map((slot) => (
                      <div
                        key={slot.taskId}
                        className="orbit-subpanel rounded-xl px-3 py-2"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span
                              className="size-2 shrink-0 rounded-full"
                              style={{ backgroundColor: slot.color }}
                            />
                            <span className="truncate font-medium">{slot.label}</span>
                            <span className="truncate text-[11px] text-fg-subtle">
                              → {slot.targetLabel}
                            </span>
                          </div>
                          <div className="flex shrink-0 items-center gap-2 tabular-nums">
                            <span className={`font-semibold health-text-${slot.healthLevel}`}>
                              {slot.latencyMs !== null ? `${Math.round(slot.latencyMs)} ms` : "-"}
                            </span>
                            <span className="text-[11px] text-fg-muted">
                              丢包 {slot.lossPercent.toFixed(1)}%
                            </span>
                          </div>
                        </div>

                        <div className="mt-1.5 grid grid-cols-18 gap-0.5">
                          {slot.bars.map((bar) => (
                            <span
                              key={bar.key}
                              className={cn(
                                "h-1.5 rounded-[1px]",
                                `health-bg-${bar.level}`
                              )}
                              title={
                                bar.latency !== null
                                  ? `${bar.latency.toFixed(0)}ms · 丢包 ${(bar.loss ?? 0).toFixed(1)}%`
                                  : "无采样"
                              }
                            />
                          ))}
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="orbit-subpanel rounded-xl px-3 py-5 text-center text-xs text-fg-muted">
                      该节点暂无绑定的 Ping 监控任务
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex flex-1 items-center justify-center text-xs text-fg-muted">
                等待节点坐标同步...
              </div>
            )}

            {/* Quick Node Pills for effortless globe jump */}
            <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-[var(--border)] pt-3">
              {globePoints.slice(0, 8).map((pt) => {
                const selected = focusedNodeUuid === pt.node.uuid;
                return (
                  <button
                    key={pt.node.uuid}
                    type="button"
                    onClick={() =>
                      setFocusedNodeUuid(selected ? null : pt.node.uuid)
                    }
                    className={cn(
                      "rounded-full border px-2 py-0.5 text-[11px] transition-colors",
                      selected
                        ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                        : "border-[var(--border)] bg-[var(--surface-subtle)] text-fg-muted hover:text-fg"
                    )}
                  >
                    {getRegionEmoji(pt.node.region)} {pt.cityLabel}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
