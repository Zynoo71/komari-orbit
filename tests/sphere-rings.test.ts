import { describe, expect, test } from "bun:test";
import { geoGraticule } from "d3-geo";
import { feature } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import worldAtlas from "world-atlas/land-110m.json";
import {
  buildSphereRings,
  createSphereTracer,
  geometryRings,
  makeSphereView,
} from "../src/lib/sphere-rings";

const atlas = worldAtlas as unknown as Topology<{ land: GeometryCollection }>;
const land = feature(atlas, atlas.objects.land);
const landRings = buildSphereRings(
  land.features.flatMap((f) => (f.geometry ? geometryRings(f.geometry) : [])),
  true
);
const graticuleRings = buildSphereRings(
  geometryRings(
    geoGraticule()
      .step([20, 20])
      .extentMajor([
        [-180, -80],
        [180, 80],
      ])()
  ),
  false
);

/** Records path commands; arc() reports its end point like a canvas would */
function recordingCtx() {
  const points: Array<{ x: number; y: number; cmd: string }> = [];
  const ctx = {
    moveTo: (x: number, y: number) => points.push({ x, y, cmd: "M" }),
    lineTo: (x: number, y: number) => points.push({ x, y, cmd: "L" }),
    closePath: () => {},
    arc: (cx: number, cy: number, r: number, _a0: number, a1: number) =>
      points.push({ x: cx + r * Math.cos(a1), y: cy + r * Math.sin(a1), cmd: "A" }),
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, points };
}

let seed = 42;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const VIEWS = Array.from({ length: 60 }, () => [rnd() * 360 - 180, rnd() * 124 - 62]);

describe("buildSphereRings", () => {
  test("subdivides long great-circle edges (graticule meridians ship with 3 vertices)", () => {
    const { xyz, starts } = graticuleRings;
    let maxEdge = 0;
    for (let r = 0; r < starts.length - 1; r++) {
      for (let k = starts[r] + 1; k < starts[r + 1]; k++) {
        const dot =
          xyz[k * 3] * xyz[(k - 1) * 3] +
          xyz[k * 3 + 1] * xyz[(k - 1) * 3 + 1] +
          xyz[k * 3 + 2] * xyz[(k - 1) * 3 + 2];
        maxEdge = Math.max(maxEdge, Math.acos(Math.min(1, dot)));
      }
    }
    expect(maxEdge).toBeLessThanOrEqual((2.001 * Math.PI) / 180);
  });

  test("every land ring fits inside a cap smaller than a hemisphere", () => {
    for (const c of landRings.capCos) expect(c).toBeGreaterThan(0);
  });
});

describe("createSphereTracer", () => {
  const cx = 500;
  const cy = 400;
  const r = 300;

  test("fill outline never leaves the planet disk", () => {
    const tracer = createSphereTracer(landRings);
    for (const [lon, lat] of VIEWS) {
      const { ctx, points } = recordingCtx();
      tracer.trace(ctx, makeSphereView(lon, lat, cx, cy, r), "fill");
      expect(points.length).toBeGreaterThan(0);
      for (const p of points) expect(Math.hypot(p.x - cx, p.y - cy)).toBeLessThanOrEqual(r + 0.01);
    }
  });

  test("strokes are cut at the horizon and never draw limb arcs", () => {
    const tracer = createSphereTracer(graticuleRings);
    for (const [lon, lat] of VIEWS) {
      const { ctx, points } = recordingCtx();
      tracer.trace(ctx, makeSphereView(lon, lat, cx, cy, r), "stroke");
      expect(points.some((p) => p.cmd === "A")).toBe(false);
      for (const p of points) expect(Math.hypot(p.x - cx, p.y - cy)).toBeLessThanOrEqual(r + 0.01);
    }
  });
});
