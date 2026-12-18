/**
 * Fast orthographic vector renderer for static globe geometry (land, graticule).
 *
 * Geometry is converted ONCE into packed unit vectors; every frame we only run the
 * same 2-axis rotation the ping arcs use, so land, nodes and arcs share one transform
 * and stay pixel-locked while spinning. This replaces per-frame d3 `geoPath`
 * (adaptive resampling + spherical clipping), which dominated frame cost.
 *
 * Horizon handling:
 * - Strokes are cut exactly at the horizon (no limb outline).
 * - Fills project back-side vertices radially onto the limb and join them with
 *   limb arcs. That traces the correct clipped outline for every polygon except one
 *   that contains the antipode of the view centre: it gains one extra full turn
 *   around the disk, which is cancelled with a reversed limb circle (nonzero rule).
 */

const DEG = Math.PI / 180;
const TWO_PI = Math.PI * 2;
/** Limb gaps wider than this (rad) are bridged with a true arc instead of a chord */
const LIMB_ARC_MIN = 0.02;
/**
 * GeoJSON edges are great-circle arcs (d3 resamples them adaptively); we draw chords, so long
 * edges are pre-subdivided. 2° keeps the chord sagitta < 0.1px even at a 600px radius.
 * (d3 graticule meridians carry only 3 vertices each.)
 */
const MAX_EDGE_RAD = 2 * DEG;

export interface SphereRings {
  /** Packed unit vectors [x, y, z] per vertex */
  xyz: Float32Array;
  /** Vertex offset of ring i is starts[i]; length = ringCount + 1 */
  starts: Uint32Array;
  /** Closed polygon rings (fill + closing edge) vs open polylines */
  closed: boolean;
  /** Per-ring bounding cap: centre unit vector packed [x, y, z] */
  capXyz: Float32Array;
  /** sin / cos of the cap's angular radius; NaN when the cap is a hemisphere or larger */
  capSin: Float32Array;
  capCos: Float32Array;
  /** Longest ring, to size scratch buffers */
  maxRingLength: number;
}

export interface SphereView {
  cosLon: number;
  sinLon: number;
  cosLat: number;
  sinLat: number;
  cx: number;
  cy: number;
  r: number;
}

type Position = number[];

/** Same lon/lat -> unit vector convention as the arc samples in OrbitGlobe */
export function toUnitVec(lonDeg: number, latDeg: number): [number, number, number] {
  const lon = lonDeg * DEG;
  const lat = latDeg * DEG;
  const cosLat = Math.cos(lat);
  return [cosLat * Math.sin(lon), Math.sin(lat), cosLat * Math.cos(lon)];
}

/** View for a d3-style rotation `[lambda, phi]` in degrees */
export function makeSphereView(
  rotLonDeg: number,
  rotLatDeg: number,
  cx: number,
  cy: number,
  r: number
): SphereView {
  const rLon = rotLonDeg * DEG;
  const rLat = rotLatDeg * DEG;
  return {
    cosLon: Math.cos(rLon),
    sinLon: Math.sin(rLon),
    cosLat: Math.cos(rLat),
    sinLat: Math.sin(rLat),
    cx,
    cy,
    r,
  };
}

/** Unit vectors of one ring, with every edge longer than MAX_EDGE_RAD split along its great circle */
function densifyRing(ring: Position[], closed: boolean): number[] {
  const out: number[] = [];
  const n = ring.length;
  const edges = closed ? n : n - 1;
  let a = toUnitVec(ring[0][0], ring[0][1]);
  out.push(a[0], a[1], a[2]);
  for (let e = 0; e < edges; e++) {
    const b = toUnitVec(ring[(e + 1) % n][0], ring[(e + 1) % n][1]);
    const dot = Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]));
    const omega = Math.acos(dot);
    const steps = Math.ceil(omega / MAX_EDGE_RAD);
    const sinOmega = Math.sin(omega);
    // Antipodal edges have no unique great circle; leave them as-is
    if (steps > 1 && sinOmega > 1e-6) {
      for (let k = 1; k < steps; k++) {
        const t = k / steps;
        const wa = Math.sin((1 - t) * omega) / sinOmega;
        const wb = Math.sin(t * omega) / sinOmega;
        out.push(a[0] * wa + b[0] * wb, a[1] * wa + b[1] * wb, a[2] * wa + b[2] * wb);
      }
    }
    // The closing edge ends on the first vertex, which is already stored
    if (!closed || e < edges - 1) out.push(b[0], b[1], b[2]);
    a = b;
  }
  return out;
}

/**
 * Pack rings (polygon rings or polylines, lon/lat degrees) into unit vectors.
 * The duplicated closing vertex of GeoJSON polygon rings is dropped.
 */
export function buildSphereRings(rings: Position[][], closed: boolean): SphereRings {
  const cleaned: number[][] = [];
  let total = 0;
  for (const ring of rings) {
    let n = ring.length;
    if (
      closed &&
      n > 1 &&
      ring[0][0] === ring[n - 1][0] &&
      ring[0][1] === ring[n - 1][1]
    ) {
      n -= 1;
    }
    if (n < 2) continue;
    const packed = densifyRing(ring.slice(0, n), closed);
    cleaned.push(packed);
    total += packed.length / 3;
  }

  const xyz = new Float32Array(total * 3);
  const starts = new Uint32Array(cleaned.length + 1);
  const capXyz = new Float32Array(cleaned.length * 3);
  const capSin = new Float32Array(cleaned.length);
  const capCos = new Float32Array(cleaned.length);
  let maxRingLength = 0;
  let offset = 0;

  cleaned.forEach((packed, ri) => {
    starts[ri] = offset;
    const count = packed.length / 3;
    maxRingLength = Math.max(maxRingLength, count);
    let sx = 0;
    let sy = 0;
    let sz = 0;
    for (let k = 0; k < count; k++) {
      const x = packed[k * 3];
      const y = packed[k * 3 + 1];
      const z = packed[k * 3 + 2];
      xyz[offset * 3] = x;
      xyz[offset * 3 + 1] = y;
      xyz[offset * 3 + 2] = z;
      sx += x;
      sy += y;
      sz += z;
      offset++;
    }

    const len = Math.hypot(sx, sy, sz);
    const cx = len > 1e-9 ? sx / len : 0;
    const cy = len > 1e-9 ? sy / len : 1;
    const cz = len > 1e-9 ? sz / len : 0;
    let minDot = 1;
    for (let k = starts[ri]; k < offset; k++) {
      const d = xyz[k * 3] * cx + xyz[k * 3 + 1] * cy + xyz[k * 3 + 2] * cz;
      if (d < minDot) minDot = d;
    }
    capXyz[ri * 3] = cx;
    capXyz[ri * 3 + 1] = cy;
    capXyz[ri * 3 + 2] = cz;
    // Small safety margin so float error never culls a grazing vertex
    const cosR = minDot - 1e-4;
    if (cosR > 0) {
      capCos[ri] = cosR;
      capSin[ri] = Math.sqrt(1 - cosR * cosR);
    } else {
      capCos[ri] = Number.NaN;
      capSin[ri] = Number.NaN;
    }
  });
  starts[cleaned.length] = offset;

  return { xyz, starts, closed, capXyz, capSin, capCos, maxRingLength };
}

/** Flatten GeoJSON Polygon / MultiPolygon / LineString / MultiLineString coordinates */
export function geometryRings(geometry: {
  type: string;
  coordinates?: unknown;
  geometries?: unknown[];
}): Position[][] {
  switch (geometry.type) {
    case "Polygon":
      return geometry.coordinates as Position[][];
    case "MultiPolygon":
      return (geometry.coordinates as Position[][][]).flat();
    case "LineString":
      return [geometry.coordinates as Position[]];
    case "MultiLineString":
      return geometry.coordinates as Position[][];
    case "GeometryCollection":
      return (geometry.geometries as Parameters<typeof geometryRings>[0][]).flatMap(
        geometryRings
      );
    default:
      return [];
  }
}

export interface SphereTracer {
  /**
   * Append the projected rings to the current canvas path (caller does
   * beginPath / fill / stroke). `mode` decides horizon handling.
   */
  trace(ctx: CanvasRenderingContext2D, view: SphereView, mode: "fill" | "stroke"): void;
}

export function createSphereTracer(rings: SphereRings): SphereTracer {
  const { xyz, starts, closed, capXyz, capSin, capCos } = rings;
  const ringCount = starts.length - 1;
  const px = new Float32Array(rings.maxRingLength);
  const py = new Float32Array(rings.maxRingLength);
  const pz = new Float32Array(rings.maxRingLength);

  const trace = (
    ctx: CanvasRenderingContext2D,
    view: SphereView,
    mode: "fill" | "stroke"
  ) => {
    const { cosLon, sinLon, cosLat, sinLat, cx, cy, r } = view;
    const fill = mode === "fill" && closed;

    for (let ri = 0; ri < ringCount; ri++) {
      const s = starts[ri];
      const n = starts[ri + 1] - s;

      // Rotated z of the cap centre decides the cheap fully-visible / fully-hidden cases
      const ux = capXyz[ri * 3];
      const uy = capXyz[ri * 3 + 1];
      const uz = capXyz[ri * 3 + 2];
      const capZ = (-ux * sinLon + uz * cosLon) * cosLat - uy * sinLat;
      const sinR = capSin[ri];
      if (capZ < -sinR) continue; // whole cap behind the horizon
      const allVisible = capZ > sinR;

      let anyVisible = false;
      let firstVisible = -1;
      for (let k = 0; k < n; k++) {
        const b = (s + k) * 3;
        const vx = xyz[b];
        const vy = xyz[b + 1];
        const vz = xyz[b + 2];
        const x1 = vx * cosLon + vz * sinLon;
        const z1 = -vx * sinLon + vz * cosLon;
        px[k] = x1;
        py[k] = vy * cosLat + z1 * sinLat;
        const z = z1 * cosLat - vy * sinLat;
        pz[k] = allVisible ? 1 : z;
        if (!anyVisible && (allVisible || z >= 0)) {
          anyVisible = true;
          firstVisible = k;
        }
      }
      if (!anyVisible) continue;

      if (allVisible) {
        ctx.moveTo(cx + r * px[0], cy - r * py[0]);
        for (let k = 1; k < n; k++) ctx.lineTo(cx + r * px[k], cy - r * py[k]);
        if (closed) ctx.closePath();
        continue;
      }

      if (fill) {
        traceClippedFill(ctx, n, firstVisible, cx, cy, r);
        // Ring may contain the view antipode only if its cap reaches it
        const capCosR = capCos[ri];
        if (Number.isNaN(capCosR) || capZ < -capCosR) {
          const winding = ringWinding(n);
          if (Math.abs(winding) > Math.PI) {
            // Winding != 0 => ring holds exactly one of {view centre, antipode}.
            // Cap smaller than a hemisphere: holding the antipode means its centre faces away.
            if (capZ < 0) {
              ctx.moveTo(cx + r, cy);
              ctx.arc(cx, cy, r, 0, TWO_PI, winding > 0);
            }
          }
        }
      } else {
        traceClippedStroke(ctx, n, closed, cx, cy, r);
      }
    }
  };

  /** Signed screen-space angle swept around the disk centre by the whole ring */
  const ringWinding = (n: number): number => {
    let sum = 0;
    let prev = Math.atan2(-py[n - 1], px[n - 1]);
    for (let k = 0; k < n; k++) {
      const a = Math.atan2(-py[k], px[k]);
      let d = a - prev;
      if (d > Math.PI) d -= TWO_PI;
      else if (d < -Math.PI) d += TWO_PI;
      sum += d;
      prev = a;
    }
    return sum;
  };

  const traceClippedFill = (
    ctx: CanvasRenderingContext2D,
    n: number,
    start: number,
    cx: number,
    cy: number,
    r: number
  ) => {
    let limbAngle = 0;
    const limbTo = (angle: number) => {
      let d = angle - limbAngle;
      if (d > Math.PI) d -= TWO_PI;
      else if (d < -Math.PI) d += TWO_PI;
      if (Math.abs(d) > LIMB_ARC_MIN) {
        ctx.arc(cx, cy, r, limbAngle, limbAngle + d, d < 0);
      } else {
        ctx.lineTo(cx + r * Math.cos(angle), cy + r * Math.sin(angle));
      }
      limbAngle = angle;
    };

    ctx.moveTo(cx + r * px[start], cy - r * py[start]);
    let prev = start;
    for (let j = 1; j <= n; j++) {
      const k = (start + j) % n;
      const prevVis = pz[prev] >= 0;
      const curVis = pz[k] >= 0;
      if (prevVis && curVis) {
        ctx.lineTo(cx + r * px[k], cy - r * py[k]);
      } else if (prevVis) {
        const f = pz[prev] / (pz[prev] - pz[k]);
        limbAngle = Math.atan2(
          -(py[prev] + (py[k] - py[prev]) * f),
          px[prev] + (px[k] - px[prev]) * f
        );
        ctx.lineTo(cx + r * Math.cos(limbAngle), cy + r * Math.sin(limbAngle));
      } else if (curVis) {
        const f = pz[k] / (pz[k] - pz[prev]);
        limbTo(
          Math.atan2(-(py[k] + (py[prev] - py[k]) * f), px[k] + (px[prev] - px[k]) * f)
        );
        ctx.lineTo(cx + r * px[k], cy - r * py[k]);
      } else {
        limbTo(Math.atan2(-py[k], px[k]));
      }
      prev = k;
    }
    ctx.closePath();
  };

  const traceClippedStroke = (
    ctx: CanvasRenderingContext2D,
    n: number,
    isClosed: boolean,
    cx: number,
    cy: number,
    r: number
  ) => {
    const edges = isClosed ? n : n - 1;
    let pen = false;
    if (pz[0] >= 0) {
      ctx.moveTo(cx + r * px[0], cy - r * py[0]);
      pen = true;
    }
    for (let e = 0; e < edges; e++) {
      const a = e;
      const b = e + 1 === n ? 0 : e + 1;
      const aVis = pz[a] >= 0;
      const bVis = pz[b] >= 0;
      if (aVis && bVis) {
        if (!pen) ctx.moveTo(cx + r * px[a], cy - r * py[a]);
        ctx.lineTo(cx + r * px[b], cy - r * py[b]);
        pen = true;
      } else if (aVis) {
        const f = pz[a] / (pz[a] - pz[b]);
        if (!pen) ctx.moveTo(cx + r * px[a], cy - r * py[a]);
        ctx.lineTo(
          cx + r * (px[a] + (px[b] - px[a]) * f),
          cy - r * (py[a] + (py[b] - py[a]) * f)
        );
        pen = false;
      } else if (bVis) {
        const f = pz[b] / (pz[b] - pz[a]);
        ctx.moveTo(
          cx + r * (px[b] + (px[a] - px[b]) * f),
          cy - r * (py[b] + (py[a] - py[b]) * f)
        );
        ctx.lineTo(cx + r * px[b], cy - r * py[b]);
        pen = true;
      } else {
        pen = false;
      }
    }
  };

  return { trace };
}
