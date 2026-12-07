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
  ArrowDown,
  ArrowUp,
  Compass,
  Pause,
  Play,
  SlidersHorizontal,
} from "lucide-react";
import { useApp } from "@/contexts/AppContext";
import { formatMoney } from "@/lib/billing";
import { cn } from "@/lib/cn";
import {
  formatBytes,
  formatBytesPerSecond,
  formatBytesSplit,
} from "@/lib/format";
import { resolveNodeGeo } from "@/lib/geo";
import { healthLevelToHex } from "@/lib/ping-stats";
import type { DisplayNode, ResolvedPingSlot } from "@/types/komari";
import { FlagBadge } from "./FlagBadge";

const DEG = Math.PI / 180;
const ARC_STEPS = 48;
const TRAIL_SEGMENTS = 9;

interface GlobeNodePoint {
  node: DisplayNode;
  coord: [number, number];
  ux: number;
  uy: number;
  uz: number;
  cityLabel: string;
  slots: ResolvedPingSlot[];
  phase: number;
}

interface PrecomputedArc {
  id: string;
  nodeUuid: string;
  label: string;
  latencyMs: number | null;
  lossPercent: number;
  healthLevel: 0 | 1 | 2 | 3 | 4;
  phaseOffset: number;
  speed: number;
  samples: Float32Array;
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

function toUnitSphere(lonDeg: number, latDeg: number): [number, number, number] {
  const lon = lonDeg * DEG;
  const lat = latDeg * DEG;
  const cosLat = Math.cos(lat);
  return [cosLat * Math.sin(lon), Math.sin(lat), cosLat * Math.cos(lon)];
}

function hashPhase(str: string): number {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = (h * 31 + str.charCodeAt(i)) % 1000;
  }
  return h / 1000;
}

function shortestAngleDelta(from: number, to: number): number {
  let diff = ((to - from + 540) % 360) - 180;
  if (diff < -180) diff += 360;
  return diff;
}

export function OrbitGlobe({
  onOpenPingConfig,
}: {
  onOpenPingConfig: (nodeUuid?: string) => void;
}) {
  const {
    nodes,
    overview,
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

  const [autoRotate, setAutoRotate] = useState(settings.globeAutoRotate);
  const [hoveredHit, setHoveredHit] = useState<ProjectedHit | null>(null);

  useEffect(() => {
    setAutoRotate(settings.globeAutoRotate);
  }, [settings.globeAutoRotate]);

  const globePoints = useMemo<GlobeNodePoint[]>(() => {
    return nodes.map((node) => {
      const geo = resolveNodeGeo(node);
      const [ux, uy, uz] = toUnitSphere(geo.coord[0], geo.coord[1]);
      const bundle = pingBundles[node.uuid];
      return {
        node,
        coord: geo.coord,
        ux,
        uy,
        uz,
        cityLabel: geo.label,
        slots: bundle?.slots ?? [],
        phase: hashPhase(node.uuid) * Math.PI * 2,
      };
    });
  }, [nodes, pingBundles]);

  const precomputedArcs = useMemo<PrecomputedArc[]>(() => {
    const list: PrecomputedArc[] = [];
    for (const pt of globePoints) {
      if (pt.node.presence === "offline") continue;
      for (const slot of pt.slots) {
        const rawDist = geoDistance(pt.coord, slot.targetCoord);
        const dest: [number, number] =
          rawDist < 0.025
            ? [slot.targetCoord[0] + 2.8, slot.targetCoord[1] + 1.6]
            : slot.targetCoord;

        const interp = geoInterpolate(pt.coord, dest);
        const dist = geoDistance(pt.coord, dest);
        const maxLift = Math.min(0.24, 0.055 + dist * 0.11);

        const samples = new Float32Array((ARC_STEPS + 1) * 4);
        for (let i = 0; i <= ARC_STEPS; i++) {
          const u = i / ARC_STEPS;
          const [lon, lat] = interp(u);
          const [ux, uy, uz] = toUnitSphere(lon, lat);
          const elev = 1 + Math.sin(u * Math.PI) * maxLift;
          const base = i * 4;
          samples[base] = ux;
          samples[base + 1] = uy;
          samples[base + 2] = uz;
          samples[base + 3] = elev;
        }

        const speed =
          slot.latencyMs !== null
            ? Math.max(0.18, Math.min(0.45, 0.41 - slot.latencyMs / 850))
            : 0.24;

        list.push({
          id: `${pt.node.uuid}:${slot.taskId}`,
          nodeUuid: pt.node.uuid,
          label: slot.label,
          latencyMs: slot.latencyMs,
          lossPercent: slot.lossPercent,
          healthLevel: slot.healthLevel,
          phaseOffset: hashPhase(`${pt.node.uuid}-${slot.taskId}`),
          speed,
          samples,
        });
      }
    }
    return list;
  }, [globePoints]);

  // Persistent Refs for smooth 60/120fps rendering without tearing down canvas
  const isDarkRef = useRef(isDark);
  isDarkRef.current = isDark;

  const autoRotateRef = useRef(autoRotate);
  autoRotateRef.current = autoRotate;

  const globePointsRef = useRef(globePoints);
  globePointsRef.current = globePoints;

  const arcsRef = useRef(precomputedArcs);
  arcsRef.current = precomputedArcs;

  const focusedUuidRef = useRef<string | null>(focusedNodeUuid);
  focusedUuidRef.current = focusedNodeUuid;

  const hoveredUuidRef = useRef<string | null>(hoveredHit?.node.uuid ?? null);
  hoveredUuidRef.current = hoveredHit?.node.uuid ?? null;

  const rotationRef = useRef<[number, number, number]>([-112, -22, 0]);
  const velocityRef = useRef<[number, number]>([0, 0]);
  const targetRotationRef = useRef<[number, number] | null>(null);
  const draggingRef = useRef(false);
  const dragMetaRef = useRef<{
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    lastTs: number;
  } | null>(null);
  const projectedHitsRef = useRef<ProjectedHit[]>([]);

  useEffect(() => {
    if (!focusedNodeUuid) {
      targetRotationRef.current = null;
      return;
    }
    const found = globePointsRef.current.find((p) => p.node.uuid === focusedNodeUuid);
    if (!found) return;
    velocityRef.current = [0, 0];
    targetRotationRef.current = [
      -found.coord[0],
      Math.max(-52, Math.min(52, -found.coord[1])),
    ];
  }, [focusedNodeUuid]);

  const activePoint = useMemo(() => {
    const id = hoveredHit?.node.uuid ?? focusedNodeUuid;
    if (id) return globePoints.find((p) => p.node.uuid === id) ?? null;
    return (
      globePoints.find((p) => p.slots.length > 0 && p.node.online) ??
      globePoints[0] ??
      null
    );
  }, [globePoints, hoveredHit, focusedNodeUuid]);

  useEffect(() => {
    if (!settings.showGlobe) return;
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return;

    let rafId = 0;
    let width = 360;
    let height = 320;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const mapProjection = geoOrthographic().clipAngle(90).precision(0.45);
    const mapPath = geoPath(mapProjection, ctx);

    const arcX = new Float32Array(ARC_STEPS + 1);
    const arcY = new Float32Array(ARC_STEPS + 1);
    const arcZ = new Float32Array(ARC_STEPS + 1);

    let cachedGradKey = "";
    let haloGrad: CanvasGradient | null = null;
    let sphereGrad: CanvasGradient | null = null;
    let rimGrad: CanvasGradient | null = null;

    const rebuildGradients = (cx: number, cy: number, radius: number, dark: boolean) => {
      const key = `${cx.toFixed(1)}:${cy.toFixed(1)}:${radius.toFixed(1)}:${dark ? 1 : 0}`;
      if (key === cachedGradKey) return;
      cachedGradKey = key;

      haloGrad = ctx.createRadialGradient(cx, cy, radius * 0.88, cx, cy, radius * 1.28);
      if (dark) {
        haloGrad.addColorStop(0, "rgba(45, 212, 159, 0.12)");
        haloGrad.addColorStop(0.5, "rgba(148, 163, 184, 0.035)");
        haloGrad.addColorStop(1, "rgba(45, 212, 159, 0)");
      } else {
        haloGrad.addColorStop(0, "rgba(15, 118, 110, 0.09)");
        haloGrad.addColorStop(0.55, "rgba(15, 23, 42, 0.02)");
        haloGrad.addColorStop(1, "rgba(15, 118, 110, 0)");
      }

      // Refined obsidian / porcelain glass sphere (never garish blue)
      sphereGrad = ctx.createRadialGradient(
        cx - radius * 0.36,
        cy - radius * 0.34,
        radius * 0.06,
        cx,
        cy,
        radius
      );
      if (dark) {
        sphereGrad.addColorStop(0, "rgba(38, 45, 58, 0.56)");
        sphereGrad.addColorStop(0.62, "rgba(15, 19, 27, 0.82)");
        sphereGrad.addColorStop(1, "rgba(8, 10, 15, 0.96)");
      } else {
        sphereGrad.addColorStop(0, "rgba(255, 255, 255, 0.98)");
        sphereGrad.addColorStop(0.68, "rgba(241, 245, 249, 0.94)");
        sphereGrad.addColorStop(1, "rgba(222, 230, 240, 0.9)");
      }

      rimGrad = ctx.createRadialGradient(cx, cy, radius * 0.82, cx, cy, radius);
      if (dark) {
        rimGrad.addColorStop(0, "rgba(255, 255, 255, 0)");
        rimGrad.addColorStop(1, "rgba(203, 213, 225, 0.16)");
      } else {
        rimGrad.addColorStop(0, "rgba(15, 23, 42, 0)");
        rimGrad.addColorStop(1, "rgba(15, 23, 42, 0.08)");
      }
    };

    const resize = () => {
      const rect = container.getBoundingClientRect();
      const nextW = Math.max(260, Math.floor(rect.width));
      const nextH = Math.max(260, Math.floor(rect.height));
      const nextDpr = Math.min(window.devicePixelRatio || 1, 2);
      if (nextW === width && nextH === height && nextDpr === dpr && canvas.width > 0) {
        return;
      }
      width = nextW;
      height = nextH;
      dpr = nextDpr;
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      cachedGradKey = "";
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);

    let lastNow = performance.now();

    const draw = (nowMs: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastNow) / 1000));
      lastNow = nowMs;
      const t = nowMs * 0.001;

      const dark = isDarkRef.current;
      const points = globePointsRef.current;
      const arcs = arcsRef.current;
      const focusId = hoveredUuidRef.current ?? focusedUuidRef.current;

      if (!draggingRef.current) {
        const target = targetRotationRef.current;
        if (target) {
          const cur = rotationRef.current;
          const ease = 1 - Math.exp(-7.5 * dt);
          const dLon = shortestAngleDelta(cur[0], target[0]);
          const dLat = target[1] - cur[1];
          rotationRef.current = [cur[0] + dLon * ease, cur[1] + dLat * ease, 0];
        } else {
          const vel = velocityRef.current;
          const speedMag = Math.hypot(vel[0], vel[1]);
          if (speedMag > 0.4) {
            const nextLon = rotationRef.current[0] + vel[0] * dt;
            const nextLat = Math.max(-62, Math.min(62, rotationRef.current[1] + vel[1] * dt));
            rotationRef.current = [nextLon, nextLat, 0];
            const damping = Math.exp(-4.2 * dt);
            velocityRef.current = [vel[0] * damping, vel[1] * damping];
          } else {
            velocityRef.current = [0, 0];
            if (autoRotateRef.current && !hoveredUuidRef.current) {
              rotationRef.current = [
                (rotationRef.current[0] - 7.0 * dt) % 360,
                rotationRef.current[1],
                0,
              ];
            }
          }
        }
      }

      const cx = width * 0.5;
      const cy = height * 0.51;
      const radius = Math.min(width * 0.43, height * 0.44);
      rebuildGradients(cx, cy, radius, dark);

      const rot = rotationRef.current;
      mapProjection.translate([cx, cy]).scale(radius).rotate(rot);

      const rLon = rot[0] * DEG;
      const rLat = rot[1] * DEG;
      const cosLon = Math.cos(rLon);
      const sinLon = Math.sin(rLon);
      const cosLat = Math.cos(rLat);
      const sinLat = Math.sin(rLat);

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, width, height);

      // 1. Subtle halo
      if (haloGrad) {
        ctx.beginPath();
        ctx.arc(cx, cy, radius * 1.28, 0, Math.PI * 2);
        ctx.fillStyle = haloGrad;
        ctx.fill();
      }

      // 2. Sphere base
      if (sphereGrad) {
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.fillStyle = sphereGrad;
        ctx.fill();
      }

      // 3. Hairline silver graticule
      ctx.beginPath();
      mapPath(graticule);
      ctx.strokeStyle = dark
        ? "rgba(255, 255, 255, 0.045)"
        : "rgba(15, 23, 42, 0.05)";
      ctx.lineWidth = 0.6;
      ctx.stroke();

      // 4. Refined low-saturation vector continents
      ctx.beginPath();
      mapPath(countriesFeature);
      ctx.fillStyle = dark
        ? "rgba(226, 232, 240, 0.075)"
        : "rgba(15, 23, 42, 0.075)";
      ctx.fill();
      ctx.strokeStyle = dark
        ? "rgba(203, 213, 225, 0.24)"
        : "rgba(15, 23, 42, 0.2)";
      ctx.lineWidth = 0.7;
      ctx.stroke();

      // 5. Specular rim edge
      if (rimGrad) {
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.fillStyle = rimGrad;
        ctx.fill();
      }
      ctx.strokeStyle = dark
        ? "rgba(255, 255, 255, 0.14)"
        : "rgba(15, 23, 42, 0.14)";
      ctx.lineWidth = 0.9;
      ctx.stroke();

      // 6. Elevated great-circle Ping arcs with smooth comet trail
      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      for (let a = 0; a < arcs.length; a++) {
        const arc = arcs[a];
        const isFocusedArc = !focusId || arc.nodeUuid === focusId;
        const samples = arc.samples;

        let anyVisible = false;
        for (let i = 0; i <= ARC_STEPS; i++) {
          const base = i * 4;
          const ux = samples[base];
          const uy = samples[base + 1];
          const uz = samples[base + 2];
          const elev = samples[base + 3];

          const x1 = ux * cosLon + uz * sinLon;
          const z1 = -ux * sinLon + uz * cosLon;
          const y2 = uy * cosLat + z1 * sinLat;
          const z2 = z1 * cosLat - uy * sinLat;

          const s = radius * elev;
          arcX[i] = cx + s * x1;
          arcY[i] = cy - s * y2;
          arcZ[i] = z2;
          if (z2 > -0.05) anyVisible = true;
        }

        if (!anyVisible) continue;

        const arcColor = healthLevelToHex(arc.healthLevel, dark);

        ctx.beginPath();
        let drawing = false;
        for (let i = 0; i <= ARC_STEPS; i++) {
          if (arcZ[i] < -0.04) {
            drawing = false;
            continue;
          }
          if (!drawing) {
            ctx.moveTo(arcX[i], arcY[i]);
            drawing = true;
          } else {
            ctx.lineTo(arcX[i], arcY[i]);
          }
        }

        ctx.strokeStyle = arcColor;
        ctx.globalAlpha = isFocusedArc ? (focusId ? 0.72 : 0.32) : 0.06;
        ctx.lineWidth = isFocusedArc && focusId ? 1.55 : 1.0;
        if (arc.lossPercent >= 5) ctx.setLineDash([4, 4]);
        ctx.stroke();
        if (arc.lossPercent >= 5) ctx.setLineDash([]);

        if (isFocusedArc) {
          const headProgress = (t * arc.speed + arc.phaseOffset) % 1;
          const trailSpan = 0.18;

          const sampleAt = (u: number): [number, number, number] => {
            const clamped = u < 0 ? 0 : u > 1 ? 1 : u;
            const fIdx = clamped * ARC_STEPS;
            const i0 = Math.floor(fIdx);
            const i1 = i0 < ARC_STEPS ? i0 + 1 : ARC_STEPS;
            const frac = fIdx - i0;
            return [
              arcX[i0] + (arcX[i1] - arcX[i0]) * frac,
              arcY[i0] + (arcY[i1] - arcY[i0]) * frac,
              arcZ[i0] + (arcZ[i1] - arcZ[i0]) * frac,
            ];
          };

          for (let seg = 0; seg < TRAIL_SEGMENTS; seg++) {
            const u0 = headProgress - ((seg + 1) / TRAIL_SEGMENTS) * trailSpan;
            const u1 = headProgress - (seg / TRAIL_SEGMENTS) * trailSpan;
            if (u1 <= 0) continue;
            const [x0, y0, z0] = sampleAt(Math.max(0, u0));
            const [x1, y1, z1] = sampleAt(u1);
            if (z0 < -0.02 || z1 < -0.02) continue;

            const fade = 1 - seg / TRAIL_SEGMENTS;
            ctx.beginPath();
            ctx.moveTo(x0, y0);
            ctx.lineTo(x1, y1);
            ctx.strokeStyle = arcColor;
            ctx.globalAlpha = fade * fade * (focusId ? 0.92 : 0.65);
            ctx.lineWidth = (focusId ? 2.5 : 1.8) * (0.3 + 0.7 * fade);
            ctx.stroke();
          }

          const [hx, hy, hz] = sampleAt(headProgress);
          if (hz > -0.02) {
            ctx.beginPath();
            ctx.arc(hx, hy, focusId ? 5.0 : 3.4, 0, Math.PI * 2);
            ctx.fillStyle = arcColor;
            ctx.globalAlpha = focusId ? 0.28 : 0.18;
            ctx.fill();

            ctx.beginPath();
            ctx.arc(hx, hy, focusId ? 2.0 : 1.4, 0, Math.PI * 2);
            ctx.fillStyle = dark ? "#ffffff" : arcColor;
            ctx.globalAlpha = focusId ? 0.98 : 0.85;
            ctx.fill();
          }

          if (focusId && arcZ[ARC_STEPS] > 0.01) {
            const dx = arcX[ARC_STEPS];
            const dy = arcY[ARC_STEPS];

            ctx.beginPath();
            ctx.arc(dx, dy, 2.6, 0, Math.PI * 2);
            ctx.fillStyle = arcColor;
            ctx.globalAlpha = 0.95;
            ctx.fill();

            const badge = `${arc.label} ${
              arc.latencyMs !== null ? `${Math.round(arc.latencyMs)}ms` : "-"
            }`;
            ctx.font = '500 10px "Inter", -apple-system, sans-serif';
            const tw = ctx.measureText(badge).width;
            const bx = dx + 7;
            const by = dy - 9;

            ctx.globalAlpha = 0.92;
            ctx.fillStyle = dark
              ? "rgba(10, 13, 18, 0.9)"
              : "rgba(255, 255, 255, 0.95)";
            ctx.strokeStyle = dark
              ? "rgba(255, 255, 255, 0.16)"
              : "rgba(15, 23, 42, 0.14)";
            ctx.lineWidth = 0.8;
            ctx.beginPath();
            ctx.roundRect(bx, by, tw + 10, 17, 5);
            ctx.fill();
            ctx.stroke();

            ctx.fillStyle = dark ? "#f3f5f8" : "#11161d";
            ctx.fillText(badge, bx + 5, by + 11.5);
          }
        }
      }

      // 7. Server beacons
      ctx.globalAlpha = 1;
      const hits: ProjectedHit[] = [];

      for (let i = 0; i < points.length; i++) {
        const pt = points[i];
        const x1 = pt.ux * cosLon + pt.uz * sinLon;
        const z1 = -pt.ux * sinLon + pt.uz * cosLon;
        const y2 = pt.uy * cosLat + z1 * sinLat;
        const z2 = z1 * cosLat - pt.uy * sinLat;
        if (z2 < 0.02) continue;

        const x = cx + radius * x1;
        const y = cy - radius * y2;

        hits.push({
          node: pt.node,
          x,
          y,
          cityLabel: pt.cityLabel,
          slots: pt.slots,
        });

        const isFocused = focusId === pt.node.uuid;
        const dotColor =
          pt.node.presence === "offline"
            ? dark
              ? "#fb7185"
              : "#e11d48"
            : dark
              ? "#2dd49f"
              : "#059669";

        const pulse = (Math.sin(t * 2.2 + pt.phase) + 1) * 0.5;

        ctx.beginPath();
        ctx.arc(x, y, isFocused ? 9 + pulse * 3.6 : 5 + pulse * 2.2, 0, Math.PI * 2);
        ctx.fillStyle = dotColor;
        ctx.globalAlpha = isFocused ? 0.28 : 0.14;
        ctx.fill();

        ctx.beginPath();
        ctx.arc(x, y, isFocused ? 4.0 : 2.9, 0, Math.PI * 2);
        ctx.fillStyle = dotColor;
        ctx.globalAlpha = 0.96;
        ctx.fill();

        ctx.beginPath();
        ctx.arc(x, y, isFocused ? 1.6 : 1.1, 0, Math.PI * 2);
        ctx.fillStyle = "#ffffff";
        ctx.globalAlpha = 0.92;
        ctx.fill();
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
  }, [settings.showGlobe]);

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
    velocityRef.current = [0, 0];
    dragMetaRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      lastTs: performance.now(),
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (draggingRef.current && dragMetaRef.current) {
      const now = performance.now();
      const dt = Math.max(0.004, (now - dragMetaRef.current.lastTs) / 1000);
      const dx = e.clientX - dragMetaRef.current.lastX;
      const dy = e.clientY - dragMetaRef.current.lastY;

      const dLon = dx * 0.38;
      const dLat = -dy * 0.34;
      rotationRef.current = [
        rotationRef.current[0] + dLon,
        Math.max(-62, Math.min(62, rotationRef.current[1] + dLat)),
        0,
      ];

      const vx = Math.max(-220, Math.min(220, dLon / dt));
      const vy = Math.max(-160, Math.min(160, dLat / dt));
      velocityRef.current = [
        velocityRef.current[0] * 0.45 + vx * 0.55,
        velocityRef.current[1] * 0.45 + vy * 0.55,
      ];

      dragMetaRef.current.lastX = e.clientX;
      dragMetaRef.current.lastY = e.clientY;
      dragMetaRef.current.lastTs = now;
      return;
    }

    const hit = findNearestHit(e.clientX, e.clientY);
    setHoveredHit((prev) => (prev?.node.uuid === hit?.node.uuid ? prev : hit));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const meta = dragMetaRef.current;
    draggingRef.current = false;
    dragMetaRef.current = null;

    if (meta && Math.hypot(e.clientX - meta.startX, e.clientY - meta.startY) < 5) {
      velocityRef.current = [0, 0];
      const hit = findNearestHit(e.clientX, e.clientY);
      if (hit) {
        setFocusedNodeUuid(focusedNodeUuid === hit.node.uuid ? null : hit.node.uuid);
      } else {
        setFocusedNodeUuid(null);
      }
    }
  };

  const resetView = () => {
    setFocusedNodeUuid(null);
    velocityRef.current = [0, 0];
    targetRotationRef.current = [-112, -22];
  };

  const traffic = formatBytesSplit(overview.trafficTotal);

  return (
    <section className="orbit-glass relative overflow-hidden rounded-3xl">
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)]">
        {/* Left: Seamless Floating Luminous Vector Globe */}
        <div
          ref={containerRef}
          className="relative h-[290px] w-full select-none sm:h-[340px]"
        >
          {/* Minimal floating status tag */}
          <div className="pointer-events-none absolute left-5 top-4 z-10 flex items-center gap-2 text-[11px] font-medium tracking-wider text-fg-subtle uppercase">
            <span className="size-1.5 rounded-full bg-ok" />
            <span>Global Orbit · {precomputedArcs.length} Links</span>
          </div>

          {/* Minimal floating controls */}
          <div className="absolute right-4 top-3.5 z-10 flex items-center gap-1">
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
          </div>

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

          {/* Subtle bottom-left jump pills */}
          <div className="absolute bottom-3.5 left-4 right-4 z-10 flex flex-wrap items-center gap-1.5">
            {globePoints.slice(0, 7).map((pt) => {
              const selected = focusedNodeUuid === pt.node.uuid;
              return (
                <button
                  key={pt.node.uuid}
                  type="button"
                  onClick={() => setFocusedNodeUuid(selected ? null : pt.node.uuid)}
                  className={cn(
                    "rounded-full px-2.5 py-0.5 text-[11px] transition-colors backdrop-blur-md",
                    selected
                      ? "bg-[var(--accent-soft)] text-[var(--accent)] ring-1 ring-[color-mix(in_srgb,var(--accent)_40%,transparent)]"
                      : "bg-[var(--well)] text-fg-muted hover:text-fg"
                  )}
                >
                  {pt.cityLabel}
                </button>
              );
            })}
          </div>
        </div>

        {/* Right: Editorial Cluster Overview + Active Node Ping Arc HUD */}
        <div className="flex flex-col justify-between border-t border-[var(--border)] p-5 sm:p-6 lg:border-l lg:border-t-0">
          {/* Top: 2x2 Clean Editorial Metrics */}
          {settings.showStatsBar ? (
            <div className="grid grid-cols-2 gap-x-6 gap-y-5">
              <div>
                <div className="text-xs text-fg-muted">在线节点</div>
                <div className="mt-1 flex items-baseline gap-1.5">
                  <span
                    className={cn(
                      "text-2xl font-semibold tracking-[-0.02em] tabular-nums sm:text-[28px]",
                      !overview.liveReady && overview.online === 0
                        ? "text-info text-lg sm:text-xl"
                        : "text-ok"
                    )}
                  >
                    {!overview.liveReady && overview.online === 0
                      ? "同步中"
                      : overview.online}
                  </span>
                  <span className="text-xs text-fg-subtle tabular-nums">
                    / {overview.total}
                  </span>
                </div>
                <div className="mt-1 text-[11.5px] text-fg-muted">
                  {!overview.liveReady && overview.syncing > 0
                    ? "正在建立实时连接"
                    : overview.offline > 0
                      ? `${overview.offline} 台离线`
                      : "全部运行正常"}
                </div>
              </div>

              <div>
                <div className="text-xs text-fg-muted">实时带宽</div>
                <div className="mt-1 truncate text-2xl font-semibold tracking-[-0.02em] tabular-nums sm:text-[26px]">
                  {formatBytesPerSecond(overview.speedUp + overview.speedDown)}
                </div>
                <div className="mt-1 flex items-center gap-2.5 text-[11.5px] tabular-nums">
                  <span className="inline-flex items-center gap-0.5 text-ok">
                    <ArrowUp className="size-3" />
                    {formatBytesPerSecond(overview.speedUp)}
                  </span>
                  <span className="inline-flex items-center gap-0.5 text-info">
                    <ArrowDown className="size-3" />
                    {formatBytesPerSecond(overview.speedDown)}
                  </span>
                </div>
              </div>

              <div>
                <div className="text-xs text-fg-muted">累计流量</div>
                <div className="mt-1 flex items-baseline gap-1">
                  <span className="text-2xl font-semibold tracking-[-0.02em] tabular-nums sm:text-[26px]">
                    {traffic.value}
                  </span>
                  <span className="text-xs text-fg-subtle">{traffic.unit}</span>
                </div>
                <div className="mt-1 flex items-center gap-2.5 text-[11.5px] text-fg-muted tabular-nums">
                  <span>↑ {formatBytes(overview.trafficUp)}</span>
                  <span>↓ {formatBytes(overview.trafficDown)}</span>
                </div>
              </div>

              {settings.showAssets ? (
                <div>
                  <div className="text-xs text-fg-muted">节点资产</div>
                  <div className="mt-1 truncate text-2xl font-semibold tracking-[-0.02em] tabular-nums sm:text-[26px]">
                    {formatMoney(overview.totalValue, overview.currency)}
                  </div>
                  <div className="mt-1 truncate text-[11.5px] text-fg-muted tabular-nums">
                    剩余 {formatMoney(overview.remainingValue, overview.currency)} · 月均{" "}
                    {formatMoney(overview.monthlyEquivalent, overview.currency)}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {/* Bottom: Focused Node Live Ping Arc Summary */}
          {activePoint ? (
            <div className="mt-5 border-t border-[var(--border)] pt-4">
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <FlagBadge region={activePoint.node.region} />
                  <button
                    type="button"
                    onClick={() => goInstance(activePoint.node.uuid)}
                    className="truncate text-[13px] font-semibold text-fg hover:text-[var(--accent)]"
                  >
                    {activePoint.node.name}
                  </button>
                  <span className="text-[11px] text-fg-subtle">
                    · {activePoint.cityLabel}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => onOpenPingConfig(activePoint.node.uuid)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[11.5px] text-fg-muted transition-colors hover:bg-[var(--well)] hover:text-fg"
                >
                  <SlidersHorizontal className="size-3" />
                  自定义
                </button>
              </div>

              {activePoint.slots.length > 0 ? (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {activePoint.slots.map((slot) => (
                    <div
                      key={slot.taskId}
                      className="orbit-well rounded-xl px-3 py-2"
                    >
                      <div className="flex items-center justify-between gap-1 text-[11px] text-fg-muted">
                        <span className="flex min-w-0 items-center gap-1.5">
                          <i
                            className="size-1.5 shrink-0 rounded-full"
                            style={{ backgroundColor: slot.color }}
                          />
                          <span className="truncate">{slot.label}</span>
                        </span>
                        <span className="shrink-0 text-[10.5px] text-fg-subtle">
                          {slot.targetLabel}
                        </span>
                      </div>
                      <div className="mt-1 flex items-baseline justify-between gap-1 tabular-nums">
                        <span
                          className={cn(
                            "text-[15px] font-semibold tracking-tight",
                            `health-text-${slot.healthLevel}`
                          )}
                        >
                          {slot.latencyMs !== null
                            ? `${Math.round(slot.latencyMs)} ms`
                            : "-"}
                        </span>
                        <span className="text-[11px] text-fg-muted">
                          {slot.lossPercent.toFixed(1)}%
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="orbit-well rounded-xl px-3 py-2.5 text-center text-xs text-fg-subtle">
                  该节点暂无绑定的 Ping 监控任务
                </div>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
