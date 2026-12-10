import type { GeoPoint } from "./matcher";

/**
 * Per-node positions persisted on the Komari server in `theme_settings.nodeGeoJson`.
 * theme_settings is public, so only a city-level position is stored — never an IP.
 */

export type NodeGeoOverrideSource = "ip" | "manual";

export interface NodeGeoOverride extends GeoPoint {
  source: NodeGeoOverrideSource;
  /** ISO time the position was set */
  at: string;
}

export type NodeGeoOverrides = Record<string, NodeGeoOverride>;

interface StoredNodeGeo {
  version: 1;
  nodes: NodeGeoOverrides;
}

/** ~10 km: enough to place a city on the globe, no finer */
export const roundCoord = (value: number): number => Math.round(value * 10) / 10;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const isValidOverride = (value: unknown): value is NodeGeoOverride =>
  isObject(value) &&
  typeof value.label === "string" &&
  Array.isArray(value.coord) &&
  Math.abs(Number(value.coord[0])) <= 180 &&
  Math.abs(Number(value.coord[1])) <= 90 &&
  (value.source === "ip" || value.source === "manual");

/** Tolerant parse: malformed entries are dropped, never thrown */
export function parseNodeGeoJson(raw: string | undefined): NodeGeoOverrides {
  try {
    const parsed: unknown = JSON.parse(raw || "{}");
    const nodes = isObject(parsed) && isObject(parsed.nodes) ? parsed.nodes : {};
    return Object.fromEntries(Object.entries(nodes).filter(([, entry]) => isValidOverride(entry))) as NodeGeoOverrides;
  } catch {
    return {};
  }
}

export const serializeNodeGeo = (nodes: NodeGeoOverrides): string =>
  JSON.stringify({ version: 1, nodes } satisfies StoredNodeGeo);
