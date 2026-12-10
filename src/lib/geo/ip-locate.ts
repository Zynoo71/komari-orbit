import type { AdminClientInfo } from "@/types/komari";
import { matchCity, type GeoHit } from "./matcher";
import { roundCoord, type NodeGeoOverride, type NodeGeoOverrides } from "./overrides";
import type { LonLat } from "./places";

/**
 * IP → city lookup, run only in an admin's browser. IPs go to the provider and
 * nowhere else; only the resulting city-level position is kept.
 */

export interface IpGeoRecord {
  ip: string;
  city: string;
  cc: string;
  lat: number;
  lon: number;
  accuracyKm: number;
}

export interface IpGeoProvider {
  name: string;
  /** Max IPs per request */
  batchSize: number;
  lookup: (ips: string[]) => Promise<IpGeoRecord[]>;
}

// ── providers ──────────────────────────────────────────────────

interface GeojsRecord {
  ip?: string;
  city?: string;
  country_code?: string;
  latitude?: string;
  longitude?: string;
  accuracy?: number;
}

/** get.geojs.io: no key, CORS *, comma-separated batch. Missing values come back as "nil" or absent. */
export const geojsProvider: IpGeoProvider = {
  name: "geojs.io",
  batchSize: 50,
  lookup: async (ips) => {
    const res = await fetch(`https://get.geojs.io/v1/ip/geo.json?ip=${ips.join(",")}`);
    if (!res.ok) throw new Error(`geojs.io HTTP ${res.status}`);
    const body: unknown = await res.json();
    return [body].flat().map((raw) => {
      const record = raw as GeojsRecord;
      return {
        ip: String(record.ip ?? ""),
        city: String(record.city ?? "").trim(),
        cc: String(record.country_code ?? "").toUpperCase(),
        lat: parseFloat(String(record.latitude)),
        lon: parseFloat(String(record.longitude)),
        accuracyKm: Number(record.accuracy ?? Number.POSITIVE_INFINITY),
      };
    });
  },
};

// ── reliability ────────────────────────────────────────────────

/** Country-only answers sit at the country's centroid with ~1000 km accuracy */
const MAX_ACCURACY_KM = 100;

const RELIABILITY_CHECKS: ReadonlyArray<(record: IpGeoRecord) => boolean> = [
  (record) => record.city !== "",
  (record) => record.accuracyKm <= MAX_ACCURACY_KM,
  (record) => Math.abs(record.lat) <= 90 && Math.abs(record.lon) <= 180,
];

const isReliable = (record: IpGeoRecord) => RELIABILITY_CHECKS.every((check) => check(record));

// ── record → override ──────────────────────────────────────────

/** Within ~1° (~110 km) */
const isNear = ([lonA, latA]: LonLat, [lonB, latB]: LonLat) =>
  Math.hypot((lonA - lonB) * Math.cos((latA * Math.PI) / 180), latA - latB) < 1;

/** Prefer the gazetteer's (localized) name when it is the same place */
const labelFor = (record: IpGeoRecord): string => {
  const coord: LonLat = [record.lon, record.lat];
  const samePlace = (hit: GeoHit | null): hit is GeoHit =>
    hit !== null && hit.cc === record.cc && isNear(hit.coord, coord);
  return [matchCity(record.city, record.cc)].find(samePlace)?.label ?? record.city;
};

const toOverride = (record: IpGeoRecord, at: string): NodeGeoOverride => ({
  label: labelFor(record),
  coord: [roundCoord(record.lon), roundCoord(record.lat)],
  source: "ip",
  at,
});

// ── public ─────────────────────────────────────────────────────

const ipOf = (client: AdminClientInfo) => client.ipv4 || client.ipv6 || "";

const chunk = <T>(items: T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));

/** Locate clients by IP; nodes whose lookup is missing or unreliable are left out. */
export async function locateClientsByIp(
  clients: AdminClientInfo[],
  provider: IpGeoProvider = geojsProvider
): Promise<NodeGeoOverrides> {
  const uuidsByIp = new Map<string, string[]>();
  clients
    .filter((client) => ipOf(client))
    .forEach((client) => uuidsByIp.set(ipOf(client), [...(uuidsByIp.get(ipOf(client)) ?? []), client.uuid]));

  const batches = chunk([...uuidsByIp.keys()], provider.batchSize);
  const records = (await Promise.all(batches.map(provider.lookup))).flat();
  const at = new Date().toISOString();

  return Object.fromEntries(
    records
      .filter(isReliable)
      .flatMap((record) => (uuidsByIp.get(record.ip) ?? []).map((uuid) => [uuid, toOverride(record, at)]))
  );
}
