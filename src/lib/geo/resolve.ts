import { getRegionCode } from "../region";
import { countryHub, isNear, matchCity, matchCountry, matchPlace, type GeoMatcher, type GeoPoint } from "./matcher";
import type { NodeGeoOverride, NodeGeoOverrides } from "./overrides";

/**
 * Resolution flow: an ordered list of resolvers, first hit wins.
 * Reordering priorities or adding a source (e.g. admin overrides) is an edit to
 * one of the tables below — the runner never changes.
 */

export type GeoSource =
  | "ip"
  | "manual"
  | "name"
  | "tags"
  | "group"
  | "region"
  | "country"
  | "explicit"
  | "task"
  | "label"
  | "default"
  | "fallback";

export interface ResolvedGeo extends GeoPoint {
  /** Which resolver produced the position */
  source: GeoSource;
  /** The text fragment that matched, if any */
  matched?: string;
}

/** Data a resolver may consult besides the subject itself */
export interface GeoContext {
  /** Admin-set / IP-located positions from theme_settings, by node uuid */
  overrides: NodeGeoOverrides;
}

export const EMPTY_GEO_CONTEXT: GeoContext = { overrides: {} };

/** A hit may name its own source (an override knows whether it came from IP or by hand) */
type ResolverHit = GeoPoint & { matched?: string; source?: GeoSource };

interface GeoResolver<S> {
  source: GeoSource;
  resolve: (subject: S, ctx: GeoContext) => ResolverHit | null;
}

const FALLBACK: GeoPoint = { label: "Unknown", coord: [114.17, 22.32] };

function runResolvers<S>(resolvers: readonly GeoResolver<S>[], subject: S, ctx: GeoContext): ResolvedGeo {
  for (const { source, resolve } of resolvers) {
    const hit = resolve(subject, ctx);
    if (hit) return { label: hit.label, coord: hit.coord, matched: hit.matched, source: hit.source ?? source };
  }
  return { ...FALLBACK, source: "fallback" };
}

/** Resolver factory: runs `match` on one text field of a subject, with an optional country hint */
const textResolver =
  <S>(match: GeoMatcher, countryHintOf: (subject: S) => string = () => "") =>
  (source: GeoSource, pick: (subject: S) => string | undefined): GeoResolver<S> => ({
    source,
    resolve: (subject) => match(pick(subject), countryHintOf(subject)),
  });

// ── nodes ──────────────────────────────────────────────────────

export interface NodeGeoSubject {
  uuid: string;
  name: string;
  region: string;
  group?: string;
  tags?: string;
}

/** Cities in a node's own text, preferring ones in the country of its region flag */
const cityIn = textResolver<NodeGeoSubject>(matchCity, (node) => getRegionCode(node.region));

/** Normalize previously persisted IP-located labels (e.g. legacy Chinese names) to the gazetteer's canonical English label */
const normalizeIpOverride = (override: NodeGeoOverride): NodeGeoOverride => {
  if (override.source !== "ip") return override;
  const hit = matchCity(override.label);
  return hit && isNear(hit.coord, override.coord) ? { ...override, label: hit.label } : override;
};

const NODE_RESOLVERS: readonly GeoResolver<NodeGeoSubject>[] = [
  { source: "manual", resolve: (node, ctx) => (ctx.overrides[node.uuid] ? normalizeIpOverride(ctx.overrides[node.uuid]) : null) },
  cityIn("name", (node) => node.name),
  cityIn("tags", (node) => node.tags),
  cityIn("group", (node) => node.group),
  { source: "region", resolve: (node) => countryHub(getRegionCode(node.region)) },
  { source: "country", resolve: (node) => matchCountry([node.name, node.tags, node.group].join(" ")) },
];

export const resolveNodeGeo = (node: NodeGeoSubject, ctx: GeoContext = EMPTY_GEO_CONTEXT): ResolvedGeo =>
  runResolvers(NODE_RESOLVERS, node, ctx);

// ── ping targets ───────────────────────────────────────────────

export interface PingTargetGeoSubject {
  taskName: string;
  /** Position chosen in the ping config: a place name or "lat, lon" */
  explicitGeo?: string;
  labelHint?: string;
  defaultHub?: string;
}

const placeIn = textResolver<PingTargetGeoSubject>(matchPlace);

const PING_TARGET_RESOLVERS: readonly GeoResolver<PingTargetGeoSubject>[] = [
  placeIn("explicit", (target) => target.explicitGeo),
  placeIn("task", (target) => target.taskName),
  placeIn("label", (target) => target.labelHint),
  placeIn("default", (target) => target.defaultHub),
];

export const resolvePingTargetGeo = (target: PingTargetGeoSubject, ctx: GeoContext = EMPTY_GEO_CONTEXT): ResolvedGeo =>
  runResolvers(PING_TARGET_RESOLVERS, target, ctx);
