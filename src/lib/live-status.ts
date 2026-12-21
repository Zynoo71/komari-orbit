import { parseLiveGpu } from "./gpu";
import type { LiveStatus, LiveStatusMap } from "@/types/komari";

/**
 * Komari ships live node stats in two shapes:
 *   - WebSocket `/api/clients`:            nested (`cpu.usage`, `network.down`, …)
 *   - RPC `common:getNodesLatestStatus`:   flat   (`cpu`, `net_in`, …)
 *
 * Instead of branching on the shape, every LiveStatus field declares the paths it
 * may be read from; the first path holding a valid value wins. Supporting a new
 * shape means adding a path here, not a new code path.
 */
type NumericField = {
  [K in keyof LiveStatus]-?: LiveStatus[K] extends number ? K : never;
}[keyof LiveStatus];

const NUMERIC_FIELD_PATHS: Record<NumericField, readonly string[]> = {
  cpu: ["cpu.usage", "cpu"],
  ram: ["ram.used", "ram"],
  load: ["load.load1", "load"],
  load5: ["load.load5", "load5"],
  load15: ["load.load15", "load15"],
  disk: ["disk.used", "disk"],
  net_in: ["network.down", "net_in"],
  net_out: ["network.up", "net_out"],
  net_total_up: ["network.totalUp", "net_total_up"],
  net_total_down: ["network.totalDown", "net_total_down"],
  process: ["process"],
  connections: ["connections.tcp", "connections"],
  connections_udp: ["connections.udp", "connections_udp"],
  uptime: ["uptime"],
};

const TIME_PATHS = ["updated_at", "time"] as const;
const MESSAGE_PATHS = ["message"] as const;

type RawRecord = Record<string, unknown>;

const isRecord = (value: unknown): value is RawRecord =>
  typeof value === "object" && value !== null;

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

const isString = (value: unknown): value is string => typeof value === "string";

function readPath(source: unknown, path: string): unknown {
  return path
    .split(".")
    .reduce<unknown>((node, key) => (isRecord(node) ? node[key] : undefined), source);
}

function readFirst<T>(
  source: unknown,
  paths: readonly string[],
  accept: (value: unknown) => value is T
): T | undefined {
  return paths.map((path) => readPath(source, path)).find(accept);
}

/** Normalize one node's stats, in either Komari shape, into a LiveStatus. */
export function toLiveStatus(raw: unknown, online: boolean): LiveStatus {
  const numbers = Object.fromEntries(
    Object.entries(NUMERIC_FIELD_PATHS).map(([field, paths]) => [
      field,
      readFirst(raw, paths, isFiniteNumber) ?? 0,
    ])
  ) as Record<NumericField, number>;

  const gpu = parseLiveGpu(raw);

  return {
    ...numbers,
    time: readFirst(raw, TIME_PATHS, isString) ?? "",
    message: readFirst(raw, MESSAGE_PATHS, isString) ?? "",
    online,
    ...(gpu ? { gpu } : {}),
  };
}

/**
 * RPC snapshot → LiveStatusMap. Each record carries its own `online` flag; records
 * without one are left out so they stay `syncing` until the WS stream decides,
 * instead of being rendered offline.
 */
export function snapshotToLiveMap(raw: unknown): LiveStatusMap {
  const hasOnlineFlag = (entry: [string, unknown]): entry is [string, RawRecord & { online: boolean }] =>
    isRecord(entry[1]) && typeof entry[1].online === "boolean";

  return Object.fromEntries(
    Object.entries(isRecord(raw) ? raw : {})
      .filter(hasOnlineFlag)
      .map(([uuid, stats]) => [uuid, toLiveStatus(stats, stats.online)])
  );
}

const readingTime = (status: LiveStatus | undefined): number =>
  status ? Date.parse(status.time) || 0 : Number.NEGATIVE_INFINITY;

/**
 * Merge a frame into the live map, keeping the newer reading of each node, so a
 * late HTTP snapshot can never roll back fresher WS data.
 * On equal timestamps, keep existing detailed GPU entries when the incoming frame
 * only carries a flat scalar or omits GPU telemetry.
 */
export function mergeFresher(
  current: LiveStatusMap | null,
  incoming: LiveStatusMap
): LiveStatusMap {
  const next: LiveStatusMap = { ...current };
  for (const [uuid, status] of Object.entries(incoming)) {
    const prev = current?.[uuid];
    const prevTime = readingTime(prev);
    const nextTime = readingTime(status);
    if (nextTime < prevTime) continue;

    const keepPrevGpu =
      prev?.gpu &&
      nextTime === prevTime &&
      (!status.gpu || (status.gpu.devices.length === 0 && prev.gpu.devices.length > 0));

    next[uuid] = keepPrevGpu ? { ...status, gpu: prev.gpu } : status;
  }
  return next;
}
