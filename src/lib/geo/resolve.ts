import { getRegionCode } from "../region";
import { countryHub, matchCity, matchCountry, matchPlace, type GeoMatcher, type GeoPoint } from "./matcher";

/**
 * Resolution flow: an ordered list of resolvers, first hit wins.
 * Reordering priorities or adding a source (e.g. admin overrides) is an edit to
 * one of the tables below — the runner never changes.
 */

export type GeoSource =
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

type ResolverHit = GeoPoint & { matched?: string };

interface GeoResolver<S> {
  source: GeoSource;
  resolve: (subject: S) => ResolverHit | null;
}

const FALLBACK: GeoPoint = { label: "未知", coord: [114.17, 22.32] };

function runResolvers<S>(resolvers: readonly GeoResolver<S>[], subject: S): ResolvedGeo {
  for (const { source, resolve } of resolvers) {
    const hit = resolve(subject);
    if (hit) return { label: hit.label, coord: hit.coord, matched: hit.matched, source };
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
  name: string;
  region: string;
  group?: string;
  tags?: string;
}

/** Cities in a node's own text, preferring ones in the country of its region flag */
const cityIn = textResolver<NodeGeoSubject>(matchCity, (node) => getRegionCode(node.region));

const NODE_RESOLVERS: readonly GeoResolver<NodeGeoSubject>[] = [
  cityIn("name", (node) => node.name),
  cityIn("tags", (node) => node.tags),
  cityIn("group", (node) => node.group),
  { source: "region", resolve: (node) => countryHub(getRegionCode(node.region)) },
  { source: "country", resolve: (node) => matchCountry([node.name, node.tags, node.group].join(" ")) },
];

export const resolveNodeGeo = (node: NodeGeoSubject): ResolvedGeo =>
  runResolvers(NODE_RESOLVERS, node);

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

export const resolvePingTargetGeo = (target: PingTargetGeoSubject): ResolvedGeo =>
  runResolvers(PING_TARGET_RESOLVERS, target);
