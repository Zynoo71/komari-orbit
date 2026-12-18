import { useEffect, useMemo, useRef, useState } from "react";
import { geoDistance, geoGraticule, geoInterpolate } from "d3-geo";
import { feature } from "topojson-client";
import type { Topology, GeometryCollection } from "topojson-specification";
import worldAtlas from "world-atlas/land-110m.json";
import {
  ArrowDown,
  ArrowUp,
  Compass,
  Pause,
  Play,
} from "lucide-react";
import { useApp } from "@/contexts/AppContext";
import { formatMoney } from "@/lib/billing";
import { cn } from "@/lib/cn";
import {
  formatBytes,
  formatBytesInUnit,
  formatBytesPerSecond,
  formatBytesSplit,
} from "@/lib/format";
import { resolveNodeGeo } from "@/lib/geo";
import { healthLevelToHex } from "@/lib/ping-stats";
import {
  buildSphereRings,
  createSphereTracer,
  geometryRings,
  makeSphereView,
  type SphereView,
} from "@/lib/sphere-rings";
import type { DisplayNode, ResolvedPingSlot } from "@/types/komari";
import { AnimatedNumber } from "./AnimatedNumber";

const fmtInt = (v: number) => String(Math.max(0, Math.round(v)));

const DEG = Math.PI / 180;
const ARC_STEPS = 64;
/** Samples along each comet tail ribbon */
const TRAIL_POINTS = 14;
/** Cruise cap ~60fps (also on 120Hz ProMotion); drag/glide/focus run at native refresh */
const CRUISE_FRAME_MS = 1000 / 60;
/** Eco fallback once measured frame cost says the device is struggling */
const ECO_FRAME_MS = 1000 / 30;
/** rAF timestamps jitter around vsync; slack keeps the cap phase-locked to the display */
const FRAME_SLACK_MS = 3;
/** Main-thread frame cost (EMA, ms) to enter / leave eco pacing */
const ECO_ENTER_MS = 6;
const ECO_EXIT_MS = 3;
const MAX_DPR = 2; // Keep integer 2x Retina ratio so 10px canvas labels stay razor-sharp
/** < ~100 km on Earth radius (6371km) -> render as local orbital pulse loop */
const LOCAL_DIST_RAD = 0.016;
/** < ~900 km -> short-range arc gets elevated bridge + adaptive zoom */
const NEAR_DIST_RAD = 0.14;

type Vec3 = [number, number, number];

interface GlobeNodePoint {
  node: DisplayNode;
  coord: [number, number];
  ux: number;
  uy: number;
  uz: number;
  cityLabel: string;
  slots: ResolvedPingSlot[];
  phase: number;
  /** Maximum angular span (rad) among this node's active ping arcs */
  maxArcDist: number;
}

interface PrecomputedArc {
  id: string;
  nodeUuid: string;
  targetKind: "external" | "node";
  targetNodeUuid?: string;
  label: string;
  latencyMs: number | null;
  lossPercent: number;
  healthLevel: 0 | 1 | 2 | 3 | 4;
  phaseOffset: number;
  speed: number;
  isLocalLoop: boolean;
  angularDist: number;
  trailSpan: number;
  /** Packed [ux, uy, uz, elevFactor] * (ARC_STEPS + 1) */
  samples: Float32Array;
  /** Sample index used to anchor the endpoint latency pill when focused */
  labelSampleIdx: number;
}

interface ProjectedHit {
  node: DisplayNode;
  x: number;
  y: number;
  cityLabel: string;
  slots: ResolvedPingSlot[];
}

interface PendingLabel {
  anchorX: number;
  anchorY: number;
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
  color: string;
}

const landFeature = feature(
  worldAtlas as unknown as Topology<{ land: GeometryCollection }>,
  (worldAtlas as unknown as Topology<{ land: GeometryCollection }>).objects.land
);

// 20-degree graticule halves projection vertices while looking cleaner on compact globes.
// Meridians stop at ±80°: hairlines blend per segment, so 18 lines meeting at the pole would stack into a bright star.
const graticule = geoGraticule()
  .step([20, 20])
  .extentMajor([
    [-180, -80],
    [180, 80],
  ])();

// Packed once; every frame only rotates unit vectors (same transform as arcs & beacons)
const landTracer = createSphereTracer(
  buildSphereRings(
    landFeature.features.flatMap((f) => (f.geometry ? geometryRings(f.geometry) : [])),
    true
  )
);
const graticuleTracer = createSphereTracer(buildSphereRings(geometryRings(graticule), false));

const rgbCache = new Map<string, string>();
/** "#rrggbb" -> "r, g, b" for gradient stops */
function hexToRgbTriplet(hex: string): string {
  let rgb = rgbCache.get(hex);
  if (!rgb) {
    const v = parseInt(hex.slice(1), 16);
    rgb = `${(v >> 16) & 255}, ${(v >> 8) & 255}, ${v & 255}`;
    rgbCache.set(hex, rgb);
  }
  return rgb;
}

function toUnitSphere(lonDeg: number, latDeg: number): Vec3 {
  const lon = lonDeg * DEG;
  const lat = latDeg * DEG;
  const cosLat = Math.cos(lat);
  return [cosLat * Math.sin(lon), Math.sin(lat), cosLat * Math.cos(lon)];
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function normalize(v: Vec3): Vec3 {
  const len = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / len, v[1] / len, v[2] / len];
}

/**
 * Generates an inclined local orbital ring floating gently above a node
 * for same-city / <100km ping probes (avoids fake geographic offsets).
 */
function buildLocalOrbitLoop(origin: Vec3, loopIndex: number): Float32Array {
  const refAxis: Vec3 = Math.abs(origin[1]) > 0.92 ? [1, 0, 0] : [0, 1, 0];
  const t1 = normalize(cross(refAxis, origin));
  const t2 = normalize(cross(origin, t1));

  // Slightly vary ring radius & tilt angle when a node has multiple local probes
  const ringRadius = 0.032 + loopIndex * 0.011;
  const tiltAngle = (32 + loopIndex * 24) * DEG;
  const tiltAzimuth = loopIndex * 1.15;
  const cosAz = Math.cos(tiltAzimuth);
  const sinAz = Math.sin(tiltAzimuth);
  const a1: Vec3 = [
    t1[0] * cosAz + t2[0] * sinAz,
    t1[1] * cosAz + t2[1] * sinAz,
    t1[2] * cosAz + t2[2] * sinAz,
  ];
  const a2: Vec3 = [
    -t1[0] * sinAz + t2[0] * cosAz,
    -t1[1] * sinAz + t2[1] * cosAz,
    -t1[2] * sinAz + t2[2] * cosAz,
  ];

  const samples = new Float32Array((ARC_STEPS + 1) * 4);
  for (let i = 0; i <= ARC_STEPS; i++) {
    const theta = (i / ARC_STEPS) * Math.PI * 2;
    const c = Math.cos(theta);
    const s = Math.sin(theta);

    // Ring tangent offset + subtle radial wave for tilted orbital look
    const vx = origin[0] + ringRadius * (c * a1[0] + s * a2[0]);
    const vy = origin[1] + ringRadius * (c * a1[1] + s * a2[1]);
    const vz = origin[2] + ringRadius * (c * a1[2] + s * a2[2]);
    const unit = normalize([vx, vy, vz]);
    const elev = 1.032 + Math.sin(theta) * Math.sin(tiltAngle) * 0.028 + loopIndex * 0.008;

    const base = i * 4;
    samples[base] = unit[0];
    samples[base + 1] = unit[1];
    samples[base + 2] = unit[2];
    samples[base + 3] = elev;
  }
  return samples;
}

/**
 * Generates a great-circle elevated arc with optional lateral bowing so
 * multiple routes sharing nearby/identical endpoints fan apart cleanly.
 */
function buildElevatedArc(
  fromCoord: [number, number],
  toCoord: [number, number],
  dist: number,
  fanOffset: number
): Float32Array {
  const interp = geoInterpolate(fromCoord, toCoord);
  const fromVec = toUnitSphere(fromCoord[0], fromCoord[1]);
  const toVec = toUnitSphere(toCoord[0], toCoord[1]);
  const planeNormal = normalize(cross(fromVec, toVec));

  // Proportional arc lift tuned for the monumental rising dome (stays clear of top card border)
  const baseLift =
    dist < NEAR_DIST_RAD
      ? Math.max(0.068, 0.056 + dist * 0.12)
      : Math.min(0.155, 0.048 + dist * 0.075);
  const liftBonus = Math.abs(fanOffset) * 0.012;
  const maxLift = baseLift + liftBonus;

  // Lateral bowing fans parallel arcs cleanly apart while pinning true endpoints
  const bowScale = dist < NEAR_DIST_RAD ? 0.026 : 0.042;
  const samples = new Float32Array((ARC_STEPS + 1) * 4);

  for (let i = 0; i <= ARC_STEPS; i++) {
    const u = i / ARC_STEPS;
    const [lon, lat] = interp(u);
    let unit = toUnitSphere(lon, lat);

    if (fanOffset !== 0) {
      const bow = Math.sin(u * Math.PI) * fanOffset * bowScale;
      unit = normalize([
        unit[0] + planeNormal[0] * bow,
        unit[1] + planeNormal[1] * bow,
        unit[2] + planeNormal[2] * bow,
      ]);
    }

    const elev = 1 + Math.sin(u * Math.PI) * maxLift;
    const base = i * 4;
    samples[base] = unit[0];
    samples[base + 1] = unit[1];
    samples[base + 2] = unit[2];
    samples[base + 3] = elev;
  }

  return samples;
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

/**
 * Lightweight iterative AABB relaxation to guarantee up to 3 focused latency pills
 * never overlap even when endpoints sit within a few pixels of each other.
 */
function relaxLabels(labels: PendingLabel[], width: number, height: number): void {
  const padX = 10;
  const padTop = 30;
  const padBottom = 34;
  const gap = 5;

  for (let iter = 0; iter < 12; iter++) {
    let moved = false;
    for (let i = 0; i < labels.length; i++) {
      for (let j = i + 1; j < labels.length; j++) {
        const a = labels[i];
        const b = labels[j];
        const overlapX = (a.w + b.w) * 0.5 + gap - Math.abs(a.x - b.x);
        const overlapY = (a.h + b.h) * 0.5 + gap - Math.abs(a.y - b.y);
        if (overlapX > 0 && overlapY > 0) {
          moved = true;
          if (overlapY <= overlapX) {
            const dir = a.y <= b.y ? -1 : 1;
            const push = overlapY * 0.55;
            a.y += dir * push;
            b.y -= dir * push;
          } else {
            const dir = a.x <= b.x ? -1 : 1;
            const push = overlapX * 0.55;
            a.x += dir * push;
            b.x -= dir * push;
          }
        }
      }
    }

    // Keep inside canvas safe area (avoid overlapping top status tag & bottom city pills)
    for (const lb of labels) {
      lb.x = Math.max(padX + lb.w * 0.5, Math.min(width - padX - lb.w * 0.5, lb.x));
      lb.y = Math.max(padTop + lb.h * 0.5, Math.min(height - padBottom - lb.h * 0.5, lb.y));
    }
    if (!moved) break;
  }
}

export function OrbitGlobe() {
  const {
    nodes,
    overview,
    pingBundles,
    geoContext,
    resolvedTheme,
    settings,
    focusedNodeUuid,
    setFocusedNodeUuid,
  } = useApp();

  const isDark = resolvedTheme === "dark";
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [autoRotate, setAutoRotate] = useState(settings.globeAutoRotate);
  const [hoveredHit, setHoveredHit] = useState<ProjectedHit | null>(null);

  useEffect(() => {
    setAutoRotate(settings.globeAutoRotate);
  }, [settings.globeAutoRotate]);

  // Precompute nodes + proximity-aware 3D arcs/loops once per update
  const { globePoints, precomputedArcs } = useMemo(() => {
    const pts: GlobeNodePoint[] = [];
    const arcs: PrecomputedArc[] = [];

    for (const node of nodes) {
      const geo = resolveNodeGeo(node, geoContext);
      const originVec = toUnitSphere(geo.coord[0], geo.coord[1]);
      const bundle = pingBundles[node.uuid];
      const slots = bundle?.slots ?? [];

      let maxArcDist = 0;

      if (node.presence !== "offline" && slots.length > 0) {
        // Split into local loops (<100km) and cross-city/global arcs
        const localSlots: ResolvedPingSlot[] = [];
        const remoteSlots: Array<{ slot: ResolvedPingSlot; dist: number }> = [];

        for (const slot of slots) {
          const dist = geoDistance(geo.coord, slot.targetCoord);
          if (dist > maxArcDist) maxArcDist = dist;
          if (dist < LOCAL_DIST_RAD) {
            localSlots.push(slot);
          } else {
            remoteSlots.push({ slot, dist });
          }
        }

        // 1. Local orbital loops (stacked cleanly by ring radius & tilt)
        localSlots.forEach((slot, idx) => {
          const speed =
            slot.latencyMs !== null
              ? Math.max(0.24, Math.min(0.46, 0.42 - slot.latencyMs / 900))
              : 0.3;
          arcs.push({
            id: `${node.uuid}:${slot.taskId}`,
            nodeUuid: node.uuid,
            targetKind: slot.targetKind,
            targetNodeUuid: slot.targetNodeUuid,
            label: slot.label,
            latencyMs: slot.latencyMs,
            lossPercent: slot.lossPercent,
            healthLevel: slot.healthLevel,
            phaseOffset: hashPhase(`${node.uuid}-${slot.taskId}`),
            speed,
            isLocalLoop: true,
            angularDist: 0,
            trailSpan: 0.24,
            samples: buildLocalOrbitLoop(originVec, idx),
            // Anchor badge along distinct quadrants of the ring
            labelSampleIdx: Math.round(((idx * 0.33 + 0.12) % 1) * ARC_STEPS),
          });
        });

        // 2. Group remote arcs whose destinations sit within ~380km of each other to fan them out
        const assignedCluster = new Array<number>(remoteSlots.length).fill(-1);
        const clusters: number[][] = [];
        for (let i = 0; i < remoteSlots.length; i++) {
          if (assignedCluster[i] !== -1) continue;
          const group = [i];
          assignedCluster[i] = clusters.length;
          for (let j = i + 1; j < remoteSlots.length; j++) {
            if (assignedCluster[j] !== -1) continue;
            if (
              geoDistance(
                remoteSlots[i].slot.targetCoord,
                remoteSlots[j].slot.targetCoord
              ) < 0.06
            ) {
              assignedCluster[j] = clusters.length;
              group.push(j);
            }
          }
          clusters.push(group);
        }

        for (const group of clusters) {
          const count = group.length;
          group.forEach((slotIdx, rank) => {
            const { slot, dist } = remoteSlots[slotIdx];
            // Symmetric fan offsets: 1 -> [0], 2 -> [-0.6, +0.6], 3 -> [-1, 0, +1]
            const fanOffset =
              count === 1 ? 0 : count === 2 ? (rank === 0 ? -0.65 : 0.65) : rank - 1;

            const speed =
              slot.latencyMs !== null
                ? Math.max(0.18, Math.min(0.45, 0.41 - slot.latencyMs / 850))
                : 0.24;

            arcs.push({
              id: `${node.uuid}:${slot.taskId}`,
              nodeUuid: node.uuid,
              targetKind: slot.targetKind,
              targetNodeUuid: slot.targetNodeUuid,
              label: slot.label,
              latencyMs: slot.latencyMs,
              lossPercent: slot.lossPercent,
              healthLevel: slot.healthLevel,
              phaseOffset: hashPhase(`${node.uuid}-${slot.taskId}`),
              speed,
              isLocalLoop: false,
              angularDist: dist,
              trailSpan: dist < NEAR_DIST_RAD ? 0.15 : 0.19,
              samples: buildElevatedArc(geo.coord, slot.targetCoord, dist, fanOffset),
              labelSampleIdx: ARC_STEPS,
            });
          });
        }
      }

      pts.push({
        node,
        coord: geo.coord,
        ux: originVec[0],
        uy: originVec[1],
        uz: originVec[2],
        cityLabel: geo.label,
        slots,
        phase: hashPhase(node.uuid) * Math.PI * 2,
        maxArcDist,
      });
    }

    return { globePoints: pts, precomputedArcs: arcs };
  }, [nodes, pingBundles, geoContext]);

  // Persistent Refs for smooth 60/120fps rendering without restarting RAF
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

  const showStatsRef = useRef(settings.showStatsBar);
  showStatsRef.current = settings.showStatsBar;

  const rotationRef = useRef<[number, number, number]>([-106, -14, 0]);
  const velocityRef = useRef<[number, number]>([0, 0]);
  const targetRotationRef = useRef<[number, number] | null>(null);
  const zoomRef = useRef(1);
  const targetZoomRef = useRef(1);
  const draggingRef = useRef(false);
  const dragMetaRef = useRef<{
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    lastTs: number;
  } | null>(null);
  const projectedHitsRef = useRef<ProjectedHit[]>([]);

  // Focus kinematics: tilt node smoothly into the rising dome's upper-center sweet spot (+30° apparent lat)
  useEffect(() => {
    if (!focusedNodeUuid) {
      targetRotationRef.current = null;
      targetZoomRef.current = 1;
      return;
    }
    const found = globePointsRef.current.find((p) => p.node.uuid === focusedNodeUuid);
    if (!found) return;
    velocityRef.current = [0, 0];
    targetRotationRef.current = [
      -found.coord[0],
      Math.max(-56, Math.min(60, 30 - found.coord[1])),
    ];
    if (found.slots.length > 0 && found.maxArcDist < 0.08) {
      targetZoomRef.current = 1.12;
    } else if (found.slots.length > 0 && found.maxArcDist < 0.28) {
      targetZoomRef.current = 1.07;
    } else {
      targetZoomRef.current = 1.02;
    }
  }, [focusedNodeUuid, globePoints]);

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
    let dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);

    // Layer 1 (shellCanvas): rotation-invariant halo + glass sphere + rim glow (rebuilt only on resize/zoom/theme)
    const shellCanvas = document.createElement("canvas");
    const shellCtx = shellCanvas.getContext("2d", { alpha: true });

    // Layer 2 (baseCanvas): shell + graticule & land baked while the globe rests.
    // While it spins the land is drawn straight onto the main canvas (one less full-canvas copy).
    const baseCanvas = document.createElement("canvas");
    const baseCtx = baseCanvas.getContext("2d", { alpha: true });

    /**
     * Graticule + land in CSS px (caller applies the dpr transform).
     * Strokes are exactly one device pixel wide, which hits Skia's hairline fast path
     * (~6x cheaper than 0.72px strokes on 5k coastline vertices); alpha is scaled by the
     * old width so the ink weight on screen is unchanged.
     */
    const drawLandLayer = (target: CanvasRenderingContext2D, view: SphereView, dark: boolean) => {
      const hairline = 1 / dpr;
      target.lineWidth = hairline;

      target.beginPath();
      graticuleTracer.trace(target, view, "stroke");
      target.strokeStyle = dark
        ? `rgba(255, 255, 255, ${Math.min(1, 0.05 * 0.6 * dpr)})`
        : `rgba(15, 23, 42, ${Math.min(1, 0.055 * 0.6 * dpr)})`;
      target.stroke();

      target.beginPath();
      landTracer.trace(target, view, "fill");
      target.fillStyle = dark
        ? "rgba(226, 232, 240, 0.08)"
        : "rgba(15, 23, 42, 0.075)";
      target.fill();

      target.beginPath();
      landTracer.trace(target, view, "stroke");
      target.strokeStyle = dark
        ? `rgba(203, 213, 225, ${Math.min(1, 0.24 * 0.72 * dpr)})`
        : `rgba(15, 23, 42, ${Math.min(1, 0.2 * 0.72 * dpr)})`;
      target.stroke();
    };

    const arcX = new Float32Array(ARC_STEPS + 1);
    const arcY = new Float32Array(ARC_STEPS + 1);
    const arcZ = new Float32Array(ARC_STEPS + 1);
    const arcR2 = new Float32Array(ARC_STEPS + 1);
    const arcVis = new Uint8Array(ARC_STEPS + 1);
    const trailX = new Float32Array(TRAIL_POINTS);
    const trailY = new Float32Array(TRAIL_POINTS);
    const trailT = new Float32Array(TRAIL_POINTS);

    let cachedShellKey = "";
    let cachedBaseKey = "";
    let prevBaseKey = "";

    const ensureShellLayer = (cx: number, cy: number, radius: number, dark: boolean) => {
      if (!shellCtx) return;
      const key = `${width}:${height}:${dpr}:${Math.round(radius * 2)}:${dark ? 1 : 0}`;
      if (key === cachedShellKey) return;
      cachedShellKey = key;

      shellCtx.save();
      shellCtx.scale(dpr, dpr);
      shellCtx.clearRect(0, 0, width, height);

      const haloGrad = shellCtx.createRadialGradient(cx, cy, radius * 0.88, cx, cy, radius * 1.26);
      if (dark) {
        haloGrad.addColorStop(0, "rgba(45, 212, 159, 0.12)");
        haloGrad.addColorStop(0.5, "rgba(148, 163, 184, 0.035)");
        haloGrad.addColorStop(1, "rgba(45, 212, 159, 0)");
      } else {
        haloGrad.addColorStop(0, "rgba(15, 118, 110, 0.09)");
        haloGrad.addColorStop(0.55, "rgba(15, 23, 42, 0.02)");
        haloGrad.addColorStop(1, "rgba(15, 118, 110, 0)");
      }
      shellCtx.beginPath();
      shellCtx.arc(cx, cy, radius * 1.26, 0, Math.PI * 2);
      shellCtx.fillStyle = haloGrad;
      shellCtx.fill();

      const sphereGrad = shellCtx.createRadialGradient(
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
      shellCtx.beginPath();
      shellCtx.arc(cx, cy, radius, 0, Math.PI * 2);
      shellCtx.fillStyle = sphereGrad;
      shellCtx.fill();

      const rimGrad = shellCtx.createRadialGradient(cx, cy, radius * 0.82, cx, cy, radius);
      if (dark) {
        rimGrad.addColorStop(0, "rgba(255, 255, 255, 0)");
        rimGrad.addColorStop(1, "rgba(203, 213, 225, 0.16)");
      } else {
        rimGrad.addColorStop(0, "rgba(15, 23, 42, 0)");
        rimGrad.addColorStop(1, "rgba(15, 23, 42, 0.08)");
      }
      shellCtx.beginPath();
      shellCtx.arc(cx, cy, radius, 0, Math.PI * 2);
      shellCtx.fillStyle = rimGrad;
      shellCtx.fill();
      shellCtx.strokeStyle = dark
        ? "rgba(255, 255, 255, 0.14)"
        : "rgba(15, 23, 42, 0.14)";
      shellCtx.lineWidth = 0.9;
      shellCtx.stroke();

      shellCtx.restore();
    };

    const resize = () => {
      const rect = container.getBoundingClientRect();
      const nextW = Math.max(240, Math.floor(rect.width));
      const nextH = Math.max(196, Math.floor(rect.height));
      const nextDpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
      if (nextW === width && nextH === height && nextDpr === dpr && canvas.width > 0) {
        return;
      }
      width = nextW;
      height = nextH;
      dpr = nextDpr;
      const pxW = Math.round(width * dpr);
      const pxH = Math.round(height * dpr);
      canvas.width = pxW;
      canvas.height = pxH;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      shellCanvas.width = pxW;
      shellCanvas.height = pxH;
      baseCanvas.width = pxW;
      baseCanvas.height = pxH;
      cachedShellKey = "";
      cachedBaseKey = "";
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);

    let lastNow = performance.now();
    let lastDrawNow = 0;
    let frameCostEma = 0;
    let ecoPacing = false;
    // Window without focus (e.g. a wallboard on a second screen) cruises at eco rate
    let windowFocused = document.hasFocus();
    const onWindowFocus = () => {
      windowFocused = true;
    };
    const onWindowBlur = () => {
      windowFocused = false;
    };
    window.addEventListener("focus", onWindowFocus);
    window.addEventListener("blur", onWindowBlur);
    let tabVisible = document.visibilityState === "visible";
    let inViewport = true;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const scheduleNext = () => {
      if (rafId !== 0 || !tabVisible || !inViewport) return;
      lastNow = performance.now();
      rafId = requestAnimationFrame(draw);
    };

    const stopLoop = () => {
      if (rafId !== 0) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const onVisibilityChange = () => {
      tabVisible = document.visibilityState === "visible";
      if (tabVisible && inViewport) scheduleNext();
      else stopLoop();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    const io = new IntersectionObserver(
      (entries) => {
        inViewport = Boolean(entries[0]?.isIntersecting);
        if (inViewport && tabVisible) scheduleNext();
        else stopLoop();
      },
      { threshold: 0.02 }
    );
    io.observe(container);

    const draw = (nowMs: number) => {
      rafId = 0;
      if (!tabVisible || !inViewport) return;

      // Adaptive frame pacing: native refresh while dragging/gliding/focus-spinning,
      // vsync-aligned 60fps cruise (30fps eco on slow devices / reduced motion / unfocused window).
      const velNow = velocityRef.current;
      const targetRotNow = targetRotationRef.current;
      const focusDelta = targetRotNow
        ? Math.abs(shortestAngleDelta(rotationRef.current[0], targetRotNow[0])) +
          Math.abs(targetRotNow[1] - rotationRef.current[1])
        : 0;
      const zoomDelta = Math.abs(targetZoomRef.current - zoomRef.current);
      const isHighMotion =
        draggingRef.current ||
        Math.hypot(velNow[0], velNow[1]) > 0.5 ||
        focusDelta > 0.25 ||
        zoomDelta > 0.004;

      const cruiseMs =
        ecoPacing || reducedMotion || !windowFocused ? ECO_FRAME_MS : CRUISE_FRAME_MS;
      if (
        !isHighMotion &&
        lastDrawNow > 0 &&
        nowMs - lastDrawNow < cruiseMs - FRAME_SLACK_MS
      ) {
        rafId = requestAnimationFrame(draw);
        return;
      }
      lastDrawNow = nowMs;
      const frameStart = performance.now();

      const dt = Math.min(0.06, Math.max(0.001, (nowMs - lastNow) / 1000));
      lastNow = nowMs;
      const t = nowMs * 0.001;

      const dark = isDarkRef.current;
      const points = globePointsRef.current;
      const arcs = arcsRef.current;
      const focusId = hoveredUuidRef.current ?? focusedUuidRef.current;

      // Smooth exponential zoom interpolation
      const zoomEase = 1 - Math.exp(-6.2 * dt);
      zoomRef.current += (targetZoomRef.current - zoomRef.current) * zoomEase;
      if (Math.abs(targetZoomRef.current - zoomRef.current) < 0.0008) {
        zoomRef.current = targetZoomRef.current;
      }

      if (!draggingRef.current) {
        const target = targetRotationRef.current;
        if (target) {
          const cur = rotationRef.current;
          const ease = 1 - Math.exp(-7.5 * dt);
          const dLon = shortestAngleDelta(cur[0], target[0]);
          const dLat = target[1] - cur[1];
          if (Math.abs(dLon) < 0.04 && Math.abs(dLat) < 0.04) {
            rotationRef.current = [target[0], target[1], 0];
          } else {
            rotationRef.current = [cur[0] + dLon * ease, cur[1] + dLat * ease, 0];
          }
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
            if (autoRotateRef.current && !hoveredUuidRef.current && !reducedMotion) {
              rotationRef.current = [
                (rotationRef.current[0] - 7.0 * dt) % 360,
                rotationRef.current[1],
                0,
              ];
            }
          }
        }
      }

      const desktopSplit = showStatsRef.current && width >= 900;
      const cx = desktopSplit ? Math.min(width * 0.265, 360) : width * 0.5;
      const cy = height * 1.05;
      const baseRadius = desktopSplit
        ? Math.min(width * 0.22, height * 0.86)
        : Math.min(width * 0.46, height * 0.85);
      const radius = baseRadius * zoomRef.current;
      const labelBoundWidth = desktopSplit ? width * 0.54 : width;
      const rot = rotationRef.current;

      const view = makeSphereView(rot[0], rot[1], cx, cy, radius);
      const { cosLon, sinLon, cosLat, sinLat } = view;
      ensureShellLayer(cx, cy, radius, dark);

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, width, height);

      // Globe at rest (hover, reduced motion, settled focus): bake land once, then blit.
      // Spinning: draw land straight onto the main canvas in exact sync with arcs & beacons.
      const baseKey = `${width}:${height}:${dpr}:${dark ? 1 : 0}:${rot[0]}:${rot[1]}:${radius}`;
      if (baseCtx && baseKey === cachedBaseKey) {
        ctx.drawImage(baseCanvas, 0, 0, width, height);
      } else if (baseCtx && baseKey === prevBaseKey) {
        cachedBaseKey = baseKey;
        baseCtx.save();
        baseCtx.scale(dpr, dpr);
        baseCtx.clearRect(0, 0, width, height);
        baseCtx.drawImage(shellCanvas, 0, 0, width, height);
        drawLandLayer(baseCtx, view, dark);
        baseCtx.restore();
        ctx.drawImage(baseCanvas, 0, 0, width, height);
      } else {
        ctx.drawImage(shellCanvas, 0, 0, width, height);
        drawLandLayer(ctx, view, dark);
      }
      prevBaseKey = baseKey;

      // 6. Proximity-aware elevated Ping arcs + local orbital loops
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      const pendingLabels: PendingLabel[] = [];
      ctx.font = '500 10px "Inter", -apple-system, sans-serif';

      for (let a = 0; a < arcs.length; a++) {
        const arc = arcs[a];
        const isFocusedArc = !focusId || arc.nodeUuid === focusId;
        const samples = arc.samples;

        // True 3D orthographic sphere occlusion: a point is hidden ONLY when behind the sphere (z2 < 0)
        // AND its projected radial distance falls inside the planet disk (r2 < 0.992).
        const LIMB_R2 = 0.992;
        const limbFrac = (i0: number, i1: number): number => {
          const d0 = arcR2[i0] - LIMB_R2;
          const d1 = arcR2[i1] - LIMB_R2;
          const denom = d0 - d1;
          if (Math.abs(denom) < 1e-6) return 0.5;
          return Math.max(0, Math.min(1, d0 / denom));
        };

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

          const px = x1 * elev;
          const py = y2 * elev;
          const r2 = px * px + py * py;
          const visible = z2 >= 0 || r2 >= LIMB_R2;

          arcX[i] = cx + radius * px;
          arcY[i] = cy - radius * py;
          arcZ[i] = z2;
          arcR2[i] = r2;
          arcVis[i] = visible ? 1 : 0;
          if (visible) anyVisible = true;
        }

        if (!anyVisible) continue;

        const arcColor = healthLevelToHex(arc.healthLevel, dark);

        ctx.beginPath();
        let drawing = false;
        for (let i = 0; i <= ARC_STEPS; i++) {
          if (!arcVis[i]) {
            if (drawing && i > 0) {
              const f = limbFrac(i - 1, i);
              ctx.lineTo(
                arcX[i - 1] + (arcX[i] - arcX[i - 1]) * f,
                arcY[i - 1] + (arcY[i] - arcY[i - 1]) * f
              );
              drawing = false;
            }
            continue;
          }
          if (!drawing) {
            if (i > 0 && !arcVis[i - 1]) {
              const f = limbFrac(i - 1, i);
              ctx.moveTo(
                arcX[i - 1] + (arcX[i] - arcX[i - 1]) * f,
                arcY[i - 1] + (arcY[i] - arcY[i - 1]) * f
              );
              ctx.lineTo(arcX[i], arcY[i]);
            } else {
              ctx.moveTo(arcX[i], arcY[i]);
            }
            drawing = true;
          } else {
            ctx.lineTo(arcX[i], arcY[i]);
          }
        }

        ctx.strokeStyle = arcColor;
        ctx.globalAlpha = isFocusedArc
          ? focusId
            ? arc.isLocalLoop
              ? 0.62
              : 0.72
            : 0.32
          : 0.06;
        ctx.lineWidth = isFocusedArc && focusId ? 1.5 : 1.0;
        ctx.stroke();

        if (isFocusedArc) {
          const headProgress = (t * arc.speed + arc.phaseOffset) % 1;
          const trailSpan = arc.trailSpan;
          // High-loss routes stay smooth solid arcs; express instability via subtle pulse fade instead of jagged dashes
          const lossPulse =
            arc.lossPercent >= 5
              ? 0.42 + 0.58 * (0.5 + 0.5 * Math.sin(t * 7.5 + arc.phaseOffset * 12))
              : 1;

          // Non-allocating arc sampler: writes into sX/sY/sZ/sVis
          let sX = 0;
          let sY = 0;
          let sZ = 0;
          let sVis = false;
          const sampleAt = (u: number) => {
            const wrapped = arc.isLocalLoop
              ? ((u % 1) + 1) % 1
              : u < 0
                ? 0
                : u > 1
                  ? 1
                  : u;
            const fIdx = wrapped * ARC_STEPS;
            const i0 = Math.min(ARC_STEPS, Math.floor(fIdx));
            const i1 = i0 < ARC_STEPS ? i0 + 1 : ARC_STEPS;
            const frac = fIdx - i0;
            sX = arcX[i0] + (arcX[i1] - arcX[i0]) * frac;
            sY = arcY[i0] + (arcY[i1] - arcY[i0]) * frac;
            sZ = arcZ[i0] + (arcZ[i1] - arcZ[i0]) * frac;
            const sr2 = arcR2[i0] + (arcR2[i1] - arcR2[i0]) * frac;
            sVis = sZ >= 0 || sr2 >= LIMB_R2;
          };

          // Comet tail: one continuous tapered ribbon with a head->tail alpha gradient,
          // sampled from the head backwards until it hits the arc start or the horizon.
          let trailCount = 0;
          if (arc.isLocalLoop || headProgress > 0) {
            for (let k = 0; k < TRAIL_POINTS; k++) {
              const tFrac = k / (TRAIL_POINTS - 1);
              let u = headProgress - tFrac * trailSpan;
              let last = false;
              let tAt = tFrac;
              if (!arc.isLocalLoop && u <= 0) {
                tAt = trailSpan > 0 ? headProgress / trailSpan : 1;
                u = 0;
                last = true;
              }
              sampleAt(u);
              if (!sVis) break;
              trailX[trailCount] = sX;
              trailY[trailCount] = sY;
              trailT[trailCount] = tAt;
              trailCount++;
              if (last) break;
            }
          }
          let headZ = 0;
          if (trailCount > 0) {
            sampleAt(headProgress);
            headZ = sZ;
          }

          if (trailCount >= 2) {
            const headW = focusId ? 2.4 : 1.75;
            let nx = 0;
            let ny = 0;
            ctx.beginPath();
            // Left edge head -> tail, then right edge tail -> head
            for (let pass = 0; pass < 2; pass++) {
              for (let step = 0; step < trailCount; step++) {
                const k = pass === 0 ? step : trailCount - 1 - step;
                const kPrev = k > 0 ? k - 1 : k;
                const kNext = k < trailCount - 1 ? k + 1 : k;
                const tx = trailX[kNext] - trailX[kPrev];
                const ty = trailY[kNext] - trailY[kPrev];
                const tLen = Math.hypot(tx, ty);
                if (tLen > 1e-3) {
                  nx = -ty / tLen;
                  ny = tx / tLen;
                }
                const half = headW * (1 - 0.82 * trailT[k]) * 0.5 * (pass === 0 ? 1 : -1);
                const x = trailX[k] + nx * half;
                const y = trailY[k] + ny * half;
                if (pass === 0 && step === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
              }
            }
            ctx.closePath();

            const rgb = hexToRgbTriplet(arcColor);
            const tailT = trailT[trailCount - 1];
            const fadeAt = (tt: number) => (1 - tt) * (1 - tt);
            const grad = ctx.createLinearGradient(
              trailX[0],
              trailY[0],
              trailX[trailCount - 1],
              trailY[trailCount - 1]
            );
            grad.addColorStop(0, `rgba(${rgb}, 1)`);
            grad.addColorStop(0.5, `rgba(${rgb}, ${fadeAt(tailT * 0.5)})`);
            grad.addColorStop(1, `rgba(${rgb}, ${fadeAt(tailT)})`);
            ctx.fillStyle = grad;
            ctx.globalAlpha = (focusId ? 0.92 : 0.65) * lossPulse * (headZ < 0 ? 0.78 : 1);
            ctx.fill();
          }

          if (trailCount > 0) {
            const hx = trailX[0];
            const hy = trailY[0];
            const depthDim = headZ < 0 ? 0.8 : 1;
            ctx.beginPath();
            ctx.arc(hx, hy, focusId ? 4.8 : 3.4, 0, Math.PI * 2);
            ctx.fillStyle = arcColor;
            ctx.globalAlpha = (focusId ? 0.28 : 0.18) * lossPulse * depthDim;
            ctx.fill();

            ctx.beginPath();
            ctx.arc(hx, hy, focusId ? 1.9 : 1.4, 0, Math.PI * 2);
            ctx.fillStyle = dark ? "#ffffff" : arcColor;
            ctx.globalAlpha = (focusId ? 0.98 : 0.85) * lossPulse * depthDim;
            ctx.fill();
          }

          // Collect focused destination pill — anchor on exact planet horizon limb when target sits on far hemisphere
          if (focusId) {
            let anchorX = arcX[arc.labelSampleIdx];
            let anchorY = arcY[arc.labelSampleIdx];
            let hasAnchor = arcVis[arc.labelSampleIdx] === 1;
            let isHorizonAnchor = false;

            if (!hasAnchor) {
              for (let i = ARC_STEPS; i >= 1; i--) {
                if (!arcVis[i] && arcVis[i - 1]) {
                  const f = limbFrac(i - 1, i);
                  anchorX = arcX[i - 1] + (arcX[i] - arcX[i - 1]) * f;
                  anchorY = arcY[i - 1] + (arcY[i] - arcY[i - 1]) * f;
                  hasAnchor = true;
                  isHorizonAnchor = true;
                  break;
                }
              }
            }

            if (hasAnchor) {
              const ax = anchorX;
              const ay = anchorY;

              if (!arc.isLocalLoop) {
                ctx.beginPath();
                ctx.arc(ax, ay, isHorizonAnchor ? 2.8 : 2.6, 0, Math.PI * 2);
                if (isHorizonAnchor) {
                  // Subtle hollow beacon signals the route continues over the horizon to the far side
                  ctx.fillStyle = dark ? "#07090d" : "#f4f6f9";
                  ctx.globalAlpha = 0.95;
                  ctx.fill();
                  ctx.strokeStyle = arcColor;
                  ctx.lineWidth = 1.4;
                  ctx.stroke();
                } else {
                  ctx.fillStyle = arcColor;
                  ctx.globalAlpha = 0.95;
                  ctx.fill();
                }
              }

              const prefix = arc.targetKind === "node" ? "↗ " : "";
              const lossSuffix =
                arc.lossPercent >= 5 ? ` · ${arc.lossPercent.toFixed(1)}%` : "";
              const text = `${prefix}${arc.label} ${
                arc.latencyMs !== null ? `${Math.round(arc.latencyMs)}ms` : "-"
              }${lossSuffix}`;
              const w = ctx.measureText(text).width + 14;
              const h = 18;

              // Push initial label position radially away from the arc origin (or globe center on horizon)
              const refX = isHorizonAnchor ? cx : arcX[0];
              const refY = isHorizonAnchor ? cy : arcY[0];
              let dx = ax - refX;
              let dy = ay - refY;
              const dLen = Math.hypot(dx, dy);
              if (dLen < 4) {
                const ang = pendingLabels.length * 2.1 - 0.8;
                dx = Math.cos(ang);
                dy = Math.sin(ang);
              } else {
                dx /= dLen;
                dy /= dLen;
              }

              pendingLabels.push({
                anchorX: ax,
                anchorY: ay,
                x: ax + dx * (w * 0.45 + 14),
                y: ay + dy * 18,
                w,
                h,
                text,
                color: arcColor,
              });
            }
          }
        }
      }

      // 7. Server beacons (also softly highlight target peer nodes for active Node-to-Node ping links)
      const focusedPeerUuids = new Set<string>();
      if (focusId) {
        for (let a = 0; a < arcs.length; a++) {
          if (arcs[a].nodeUuid === focusId && arcs[a].targetNodeUuid) {
            focusedPeerUuids.add(arcs[a].targetNodeUuid as string);
          }
        }
      }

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
        if (y > height + 8) continue;

        hits.push({
          node: pt.node,
          x,
          y,
          cityLabel: pt.cityLabel,
          slots: pt.slots,
        });

        const isFocused = focusId === pt.node.uuid;
        const isPeerTarget = !isFocused && focusedPeerUuids.has(pt.node.uuid);
        const dotColor =
          pt.node.presence === "offline"
            ? dark
              ? "#fb7185"
              : "#e11d48"
            : isPeerTarget
              ? dark
                ? "#38bdf8"
                : "#0284c7"
              : dark
                ? "#2dd49f"
                : "#059669";

        const pulse = (Math.sin(t * 2.2 + pt.phase) + 1) * 0.5;

        ctx.beginPath();
        ctx.arc(
          x,
          y,
          isFocused
            ? 9 + pulse * 3.6
            : isPeerTarget
              ? 7.2 + pulse * 3.0
              : 5 + pulse * 2.2,
          0,
          Math.PI * 2
        );
        ctx.fillStyle = dotColor;
        ctx.globalAlpha = isFocused ? 0.28 : isPeerTarget ? 0.24 : 0.14;
        ctx.fill();

        ctx.beginPath();
        ctx.arc(x, y, isFocused ? 4.0 : isPeerTarget ? 3.5 : 2.9, 0, Math.PI * 2);
        ctx.fillStyle = dotColor;
        ctx.globalAlpha = 0.96;
        ctx.fill();

        ctx.beginPath();
        ctx.arc(x, y, isFocused ? 1.6 : isPeerTarget ? 1.4 : 1.1, 0, Math.PI * 2);
        ctx.fillStyle = "#ffffff";
        ctx.globalAlpha = 0.92;
        ctx.fill();
      }

      // 8. Draw collision-relaxed focused labels + hairline leader lines
      if (pendingLabels.length > 0) {
        relaxLabels(pendingLabels, labelBoundWidth, height);

        for (const lb of pendingLabels) {
          const distToAnchor = Math.hypot(lb.x - lb.anchorX, lb.y - lb.anchorY);
          if (distToAnchor > 10) {
            ctx.beginPath();
            ctx.moveTo(lb.anchorX, lb.anchorY);
            ctx.lineTo(lb.x, lb.y);
            ctx.strokeStyle = lb.color;
            ctx.globalAlpha = 0.45;
            ctx.lineWidth = 0.75;
            ctx.stroke();
          }

          const bx = Math.round(lb.x - lb.w * 0.5);
          const by = Math.round(lb.y - lb.h * 0.5);
          const cyLabel = by + lb.h * 0.5;

          ctx.globalAlpha = 0.94;
          ctx.fillStyle = dark
            ? "rgba(10, 13, 18, 0.92)"
            : "rgba(255, 255, 255, 0.96)";
          ctx.strokeStyle = dark
            ? "rgba(255, 255, 255, 0.16)"
            : "rgba(15, 23, 42, 0.14)";
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.roundRect(bx + 0.5, by + 0.5, Math.round(lb.w), lb.h, 5);
          ctx.fill();
          ctx.stroke();

          // Small status accent bar inside left edge of pill
          ctx.fillStyle = lb.color;
          ctx.globalAlpha = 0.95;
          ctx.beginPath();
          ctx.arc(bx + 6, cyLabel, 2, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = dark ? "#f3f5f8" : "#11161d";
          ctx.fillText(lb.text, bx + 11, Math.round(cyLabel + 3.5));
        }
      }

      projectedHitsRef.current = hits;
      ctx.restore();

      const frameCost = performance.now() - frameStart;
      frameCostEma = frameCostEma === 0 ? frameCost : frameCostEma * 0.92 + frameCost * 0.08;
      if (!ecoPacing && frameCostEma > ECO_ENTER_MS) ecoPacing = true;
      else if (ecoPacing && frameCostEma < ECO_EXIT_MS) ecoPacing = false;
      if (tabVisible && inViewport) {
        rafId = requestAnimationFrame(draw);
      }
    };

    scheduleNext();
    return () => {
      stopLoop();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("focus", onWindowFocus);
      window.removeEventListener("blur", onWindowBlur);
      io.disconnect();
      ro.disconnect();
    };
  }, [settings.showGlobe]);

  const cityGroups = useMemo(() => {
    const map = new Map<string, GlobeNodePoint[]>();
    for (const pt of globePoints) {
      const arr = map.get(pt.cityLabel) ?? [];
      arr.push(pt);
      map.set(pt.cityLabel, arr);
    }
    return [...map.entries()].map(([cityLabel, points]) => ({
      cityLabel,
      points,
    }));
  }, [globePoints]);

  const focusedInfo = useMemo(() => {
    if (!focusedNodeUuid) return null;
    for (const group of cityGroups) {
      const idx = group.points.findIndex((p) => p.node.uuid === focusedNodeUuid);
      if (idx >= 0) {
        return {
          node: group.points[idx].node,
          cityLabel: group.cityLabel,
          index: idx,
          total: group.points.length,
        };
      }
    }
    return null;
  }, [cityGroups, focusedNodeUuid]);

  const cycleFocusInPoints = (points: GlobeNodePoint[]) => {
    if (!points.length) return;
    const curIdx = points.findIndex((p) => p.node.uuid === focusedNodeUuid);
    if (curIdx < 0) {
      setFocusedNodeUuid(points[0].node.uuid);
    } else if (curIdx + 1 < points.length) {
      setFocusedNodeUuid(points[curIdx + 1].node.uuid);
    } else {
      setFocusedNodeUuid(null);
    }
  };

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
    targetZoomRef.current = 1;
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
        const sameSpot = globePoints.filter((p) => p.cityLabel === hit.cityLabel);
        cycleFocusInPoints(sameSpot.length ? sameSpot : [globePoints.find((p) => p.node.uuid === hit.node.uuid)!].filter(Boolean));
      } else {
        setFocusedNodeUuid(null);
      }
    }
  };

  const resetView = () => {
    setFocusedNodeUuid(null);
    velocityRef.current = [0, 0];
    targetZoomRef.current = 1;
    targetRotationRef.current = [-106, -14];
  };

  const traffic = formatBytesSplit(overview.trafficTotal);

  return (
    <section className="orbit-glass relative overflow-hidden rounded-3xl">
      <div className="relative flex flex-col lg:h-[246px] lg:flex-row">
        {/* Monumental Bleed Horizon Globe — fills unified canvas on desktop, top half on mobile */}
        <div
          ref={containerRef}
          className={cn(
            "relative h-[228px] w-full select-none sm:h-[246px]",
            settings.showStatsBar && "lg:absolute lg:inset-0 lg:h-full"
          )}
        >
          <div className="pointer-events-none absolute left-5 top-4 z-10 flex max-w-[60%] items-center gap-2 text-[11px] font-medium tracking-wider text-fg-subtle">
            <span className="size-1.5 shrink-0 rounded-full bg-ok" />
            {focusedInfo ? (
              <span className="truncate text-fg-muted">
                {focusedInfo.node.name}
                {focusedInfo.total > 1 ? (
                  <span className="ml-1.5 text-fg-subtle tabular-nums">
                    {focusedInfo.index + 1}/{focusedInfo.total}
                  </span>
                ) : null}
              </span>
            ) : (
              <span className="uppercase">
                Global Orbit · {precomputedArcs.length} Links
              </span>
            )}
          </div>

          <div
            className={cn(
              "absolute right-4 top-3.5 z-20 flex items-center gap-1",
              settings.showStatsBar && "lg:right-4"
            )}
          >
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

          <div
            className={cn(
              "absolute bottom-3.5 left-5 right-4 z-20 flex flex-wrap items-center gap-1.5",
              settings.showStatsBar && "lg:right-auto lg:max-w-[50%]"
            )}
          >
            {cityGroups.slice(0, 8).map((group) => {
              const activeIdx = group.points.findIndex(
                (p) => p.node.uuid === focusedNodeUuid
              );
              const selected = activeIdx >= 0;
              return (
                <button
                  key={group.cityLabel}
                  type="button"
                  onClick={() => cycleFocusInPoints(group.points)}
                  title={
                    group.points.length > 1
                      ? `${group.cityLabel}（点击循环切换 ${group.points.length} 台主机）`
                      : group.points[0].node.name
                  }
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full border border-[var(--border)] px-2.5 py-0.5 text-[11px] backdrop-blur-xs transition-colors",
                    selected
                      ? "border-[color-mix(in_srgb,var(--accent)_40%,transparent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                      : "bg-[color-mix(in_srgb,var(--surface-strong)_72%,transparent)] text-fg-muted hover:text-fg"
                  )}
                >
                  <span>{group.cityLabel}</span>
                  {group.points.length > 1 ? (
                    <span className="text-[10px] opacity-65 tabular-nums">
                      {selected
                        ? `${activeIdx + 1}/${group.points.length}`
                        : group.points.length}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>

        {/* Seamless atmospheric scrim on desktop (replaces hard vertical border) */}
        {settings.showStatsBar ? (
          <div
            aria-hidden="true"
            className="orbit-hero-scrim pointer-events-none hidden lg:absolute lg:inset-0 lg:z-[5] lg:block"
          />
        ) : null}

        {/* Right: Floating Global Cluster Overview */}
        {settings.showStatsBar ? (
          <div className="pointer-events-none relative z-10 flex flex-col justify-center border-t border-[var(--border)] px-6 py-4 sm:px-8 lg:ml-auto lg:w-[48%] lg:border-t-0 lg:pl-8 lg:pr-10">
            <div className="pointer-events-auto grid grid-cols-2 gap-x-8 gap-y-5">
              <div>
                <div className="text-xs text-fg-muted">在线节点</div>
                <div className="mt-1 flex items-baseline gap-1.5">
                  <span
                    className={cn(
                      "text-2xl font-semibold tracking-[-0.02em] tabular-nums transition-colors duration-400 sm:text-[28px]",
                      !overview.liveReady && overview.online === 0
                        ? "text-info text-lg sm:text-xl"
                        : "text-ok"
                    )}
                  >
                    {!overview.liveReady && overview.online === 0 ? (
                      "同步中"
                    ) : (
                      <AnimatedNumber value={overview.online} format={fmtInt} duration={420} />
                    )}
                  </span>
                  <span className="text-xs text-fg-subtle tabular-nums">
                    / {overview.total}
                  </span>
                </div>
                <div className="mt-1 text-[11px] text-fg-muted">
                  {!overview.liveReady && overview.syncing > 0
                    ? "正在建立实时连接"
                    : overview.offline > 0
                      ? `${overview.offline} 台离线`
                      : "全部运行正常"}
                </div>
              </div>

              <div>
                <div className="text-xs text-fg-muted">实时带宽</div>
                <div className="mt-1 truncate text-2xl font-semibold tracking-[-0.02em] tabular-nums sm:text-[27px]">
                  <AnimatedNumber
                    value={overview.speedUp + overview.speedDown}
                    format={formatBytesPerSecond}
                  />
                </div>
                <div className="mt-1 flex items-center gap-3 text-[11px] tabular-nums">
                  <span className="inline-flex items-center gap-0.5 text-ok">
                    <ArrowUp className="size-3" />
                    <AnimatedNumber value={overview.speedUp} format={formatBytesPerSecond} />
                  </span>
                  <span className="inline-flex items-center gap-0.5 text-info">
                    <ArrowDown className="size-3" />
                    <AnimatedNumber value={overview.speedDown} format={formatBytesPerSecond} />
                  </span>
                </div>
              </div>

              <div>
                <div className="text-xs text-fg-muted">累计流量</div>
                <div className="mt-1 flex items-baseline gap-1">
                  <AnimatedNumber
                    value={overview.trafficTotal}
                    format={(v) => formatBytesInUnit(Math.max(0, v), traffic.unit)}
                    className="text-2xl font-semibold tracking-[-0.02em] tabular-nums sm:text-[27px]"
                  />
                  <span className="text-xs text-fg-subtle">{traffic.unit}</span>
                </div>
                <div className="mt-1 flex items-center gap-3 text-[11px] text-fg-muted tabular-nums">
                  <span>
                    ↑ <AnimatedNumber value={overview.trafficUp} format={formatBytes} />
                  </span>
                  <span>
                    ↓ <AnimatedNumber value={overview.trafficDown} format={formatBytes} />
                  </span>
                </div>
              </div>

              {settings.showAssets ? (
                <div>
                  <div className="text-xs text-fg-muted">节点资产</div>
                  <div className="mt-1 truncate text-2xl font-semibold tracking-[-0.02em] tabular-nums sm:text-[27px]">
                    <AnimatedNumber
                      value={overview.totalValue}
                      format={(v) => formatMoney(v, overview.currency)}
                    />
                  </div>
                  <div className="mt-1 truncate text-[11px] text-fg-muted tabular-nums">
                    剩余{" "}
                    <AnimatedNumber
                      value={overview.remainingValue}
                      format={(v) => formatMoney(v, overview.currency)}
                    />{" "}
                    · 月均{" "}
                    <AnimatedNumber
                      value={overview.monthlyEquivalent}
                      format={(v) => formatMoney(v, overview.currency)}
                    />
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}
