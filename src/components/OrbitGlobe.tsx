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

const DEG = Math.PI / 180;
const ARC_STEPS = 48;
const TRAIL_SEGMENTS = 8;

interface GlobeNodePoint {
  node: DisplayNode;
  coord: [number, number];
  /** Precomputed unit-sphere coordinates (lon=0 at +z, lat=90 at +y) */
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
  /** Packed [ux, uy, uz, elevFactor] * (ARC_STEPS + 1) */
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

  useEffect(() => {
    setAutoRotate(settings.globeAutoRotate);
  }, [settings.globeAutoRotate]);

  // Precompute unit-sphere node positions once per node/ping update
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

  // Precompute great-circle elevated 3D samples ONCE per ping update (zero per-frame d3 overhead)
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
        const maxLift = Math.min(0.25, 0.055 + dist * 0.115);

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
            ? Math.max(0.18, Math.min(0.46, 0.42 - slot.latencyMs / 850))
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

  // Refs read by the single persistent RAF loop (never tears down canvas on hover/focus)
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

  // Physics & rotation refs
  const rotationRef = useRef<[number, number, number]>([-112, -22, 0]);
  const velocityRef = useRef<[number, number]>([0, 0]); // deg/sec inertial coast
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

  // Smoothly spin globe toward focused node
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

  // Persistent 60/120fps HiDPI Canvas loop — mounts ONCE while expanded
  useEffect(() => {
    if (collapsed || !settings.showGlobe) return;
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return;

    let rafId = 0;
    let width = 360;
    let height = 300;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    // Reusable single d3 projection for continents + graticule
    const mapProjection = geoOrthographic().clipAngle(90).precision(0.45);
    const mapPath = geoPath(mapProjection, ctx);

    // Reusable typed buffers for projected arc points (zero GC per frame)
    const arcX = new Float32Array(ARC_STEPS + 1);
    const arcY = new Float32Array(ARC_STEPS + 1);
    const arcZ = new Float32Array(ARC_STEPS + 1);

    // Cached gradients rebuilt only on resize or theme change
    let cachedGradKey = "";
    let haloGrad: CanvasGradient | null = null;
    let sphereGrad: CanvasGradient | null = null;
    let rimGrad: CanvasGradient | null = null;

    const rebuildGradients = (cx: number, cy: number, radius: number, dark: boolean) => {
      const key = `${cx.toFixed(1)}:${cy.toFixed(1)}:${radius.toFixed(1)}:${dark ? 1 : 0}`;
      if (key === cachedGradKey) return;
      cachedGradKey = key;

      haloGrad = ctx.createRadialGradient(cx, cy, radius * 0.86, cx, cy, radius * 1.24);
      if (dark) {
        haloGrad.addColorStop(0, "rgba(56, 189, 248, 0.17)");
        haloGrad.addColorStop(0.55, "rgba(56, 189, 248, 0.045)");
        haloGrad.addColorStop(1, "rgba(56, 189, 248, 0)");
      } else {
        haloGrad.addColorStop(0, "rgba(2, 132, 199, 0.12)");
        haloGrad.addColorStop(0.6, "rgba(2, 132, 199, 0.03)");
        haloGrad.addColorStop(1, "rgba(2, 132, 199, 0)");
      }

      sphereGrad = ctx.createRadialGradient(
        cx - radius * 0.34,
        cy - radius * 0.34,
        radius * 0.08,
        cx,
        cy,
        radius
      );
      if (dark) {
        sphereGrad.addColorStop(0, "rgba(32, 52, 79, 0.58)");
        sphereGrad.addColorStop(0.65, "rgba(13, 22, 36, 0.78)");
        sphereGrad.addColorStop(1, "rgba(8, 14, 24, 0.92)");
      } else {
        sphereGrad.addColorStop(0, "rgba(255, 255, 255, 0.95)");
        sphereGrad.addColorStop(0.68, "rgba(235, 243, 252, 0.92)");
        sphereGrad.addColorStop(1, "rgba(213, 228, 244, 0.88)");
      }

      rimGrad = ctx.createRadialGradient(cx, cy, radius * 0.82, cx, cy, radius);
      if (dark) {
        rimGrad.addColorStop(0, "rgba(56, 189, 248, 0)");
        rimGrad.addColorStop(1, "rgba(125, 211, 252, 0.24)");
      } else {
        rimGrad.addColorStop(0, "rgba(2, 132, 199, 0)");
        rimGrad.addColorStop(1, "rgba(2, 132, 199, 0.14)");
      }
    };

    const resize = () => {
      const rect = container.getBoundingClientRect();
      const nextW = Math.max(260, Math.floor(rect.width));
      const nextH = Math.max(250, Math.floor(rect.height));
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

      // Frame-rate-independent rotation kinematics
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
              // Gentle 7.5 deg/sec continuous spin
              rotationRef.current = [
                (rotationRef.current[0] - 7.5 * dt) % 360,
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

      // Compute rotation matrix scalars ONCE for the entire frame
      const rLon = rot[0] * DEG;
      const rLat = rot[1] * DEG;
      const cosLon = Math.cos(rLon);
      const sinLon = Math.sin(rLon);
      const cosLat = Math.cos(rLat);
      const sinLat = Math.sin(rLat);

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, width, height);

      // 1. Atmospheric halo
      if (haloGrad) {
        ctx.beginPath();
        ctx.arc(cx, cy, radius * 1.24, 0, Math.PI * 2);
        ctx.fillStyle = haloGrad;
        ctx.fill();
      }

      // 2. Luminous glass sphere
      if (sphereGrad) {
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.fillStyle = sphereGrad;
        ctx.fill();
      }

      // 3. Subtle graticule
      ctx.beginPath();
      mapPath(graticule);
      ctx.strokeStyle = dark
        ? "rgba(148, 186, 224, 0.08)"
        : "rgba(15, 23, 42, 0.06)";
      ctx.lineWidth = 0.65;
      ctx.stroke();

      // 4. Vector continents
      ctx.beginPath();
      mapPath(countriesFeature);
      ctx.fillStyle = dark
        ? "rgba(56, 189, 248, 0.11)"
        : "rgba(14, 116, 144, 0.1)";
      ctx.fill();
      ctx.strokeStyle = dark
        ? "rgba(125, 211, 252, 0.3)"
        : "rgba(2, 132, 199, 0.26)";
      ctx.lineWidth = 0.75;
      ctx.stroke();

      // 5. Fresnel rim glow
      if (rimGrad) {
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.fillStyle = rimGrad;
        ctx.fill();
      }
      ctx.strokeStyle = dark
        ? "rgba(125, 211, 252, 0.34)"
        : "rgba(2, 132, 199, 0.22)";
      ctx.lineWidth = 1;
      ctx.stroke();

      // 6. Fast 3D projected elevated Ping arcs + continuous comet pulse
      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      for (let a = 0; a < arcs.length; a++) {
        const arc = arcs[a];
        const isFocusedArc = !focusId || arc.nodeUuid === focusId;
        const samples = arc.samples;

        // Project all ARC_STEPS+1 points with pure scalar multiply-add (0 allocations)
        let anyVisible = false;
        for (let i = 0; i <= ARC_STEPS; i++) {
          const base = i * 4;
          const ux = samples[base];
          const uy = samples[base + 1];
          const uz = samples[base + 2];
          const elev = samples[base + 3];

          // Rotate around Y by rLon, then tilt around X by rLat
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

        // Draw smooth elevated arc curve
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
        ctx.globalAlpha = isFocusedArc ? (focusId ? 0.78 : 0.36) : 0.08;
        ctx.lineWidth = isFocusedArc && focusId ? 1.65 : 1.05;
        if (arc.lossPercent >= 5) {
          ctx.setLineDash([4, 4]);
        }
        ctx.stroke();
        if (arc.lossPercent >= 5) {
          ctx.setLineDash([]);
        }

        // Sub-pixel continuous comet trail & luminous head
        if (isFocusedArc) {
          const headProgress = (t * arc.speed + arc.phaseOffset) % 1;
          const trailSpan = 0.16;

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

          // Smooth fading comet tail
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
            ctx.lineWidth = (focusId ? 2.6 : 1.9) * (0.35 + 0.65 * fade);
            ctx.stroke();
          }

          // Luminous packet head
          const [hx, hy, hz] = sampleAt(headProgress);
          if (hz > -0.02) {
            ctx.beginPath();
            ctx.arc(hx, hy, focusId ? 5.2 : 3.6, 0, Math.PI * 2);
            ctx.fillStyle = arcColor;
            ctx.globalAlpha = focusId ? 0.3 : 0.2;
            ctx.fill();

            ctx.beginPath();
            ctx.arc(hx, hy, focusId ? 2.1 : 1.5, 0, Math.PI * 2);
            ctx.fillStyle = dark ? "#ffffff" : arcColor;
            ctx.globalAlpha = focusId ? 0.98 : 0.84;
            ctx.fill();
          }

          // Destination endpoint dot + inline pill when focused
          if (focusId && arcZ[ARC_STEPS] > 0.01) {
            const dx = arcX[ARC_STEPS];
            const dy = arcY[ARC_STEPS];

            ctx.beginPath();
            ctx.arc(dx, dy, 2.8, 0, Math.PI * 2);
            ctx.fillStyle = arcColor;
            ctx.globalAlpha = 0.95;
            ctx.fill();

            const badge = `${arc.label} ${
              arc.latencyMs !== null ? `${Math.round(arc.latencyMs)}ms` : "-"
            }`;
            ctx.font = '500 10px "Inter", system-ui, sans-serif';
            const tw = ctx.measureText(badge).width;
            const bx = dx + 7;
            const by = dy - 9;

            ctx.globalAlpha = 0.92;
            ctx.fillStyle = dark
              ? "rgba(8, 12, 18, 0.88)"
              : "rgba(255, 255, 255, 0.94)";
            ctx.strokeStyle = arcColor;
            ctx.lineWidth = 0.85;
            ctx.beginPath();
            ctx.roundRect(bx, by, tw + 10, 17, 5);
            ctx.fill();
            ctx.stroke();

            ctx.fillStyle = dark ? "#eef4fb" : "#0f172a";
            ctx.fillText(badge, bx + 5, by + 11.5);
          }
        }
      }

      // 7. Server node beacons (also fast 3D projected)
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
              ? "#38bdf8"
              : "#0284c7";

        const pulse = (Math.sin(t * 2.2 + pt.phase) + 1) * 0.5;

        ctx.beginPath();
        ctx.arc(x, y, isFocused ? 9 + pulse * 3.8 : 5.2 + pulse * 2.2, 0, Math.PI * 2);
        ctx.fillStyle = dotColor;
        ctx.globalAlpha = isFocused ? 0.28 : 0.14;
        ctx.fill();

        ctx.beginPath();
        ctx.arc(x, y, isFocused ? 4.2 : 3.0, 0, Math.PI * 2);
        ctx.fillStyle = dotColor;
        ctx.globalAlpha = 0.96;
        ctx.fill();

        ctx.beginPath();
        ctx.arc(x, y, isFocused ? 1.8 : 1.2, 0, Math.PI * 2);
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
  }, [collapsed, settings.showGlobe]);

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

      // Low-pass filtered angular velocity for smooth inertial glide on release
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
    setHoveredHit((prev) =>
      prev?.node.uuid === hit?.node.uuid ? prev : hit
    );
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const meta = dragMetaRef.current;
    draggingRef.current = false;
    dragMetaRef.current = null;

    if (meta && Math.hypot(e.clientX - meta.startX, e.clientY - meta.startY) < 5) {
      velocityRef.current = [0, 0];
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
    velocityRef.current = [0, 0];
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
              拖拽旋转（带惯性）· 点击节点聚焦该机延迟链路（最多 3 条/机）
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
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
                      {focusedNodeUuid === activePoint.node.uuid
                        ? "已锁定聚焦"
                        : "悬浮卡片可实时切换"}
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
