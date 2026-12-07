import { convertNodeStatsToLiveStatus } from "./metrics";
import {
  createMockLoadHistory,
  createMockPingHistory,
  MOCK_METRIC_DEFINITIONS,
  MOCK_NODES,
  MOCK_PUBLIC_INFO,
} from "./mock-data";
import type {
  HistoryRecord,
  LiveStatusMap,
  MetricDefinition,
  NodeData,
  NodeStats,
  PingHistoryResponse,
  PingMetricStatsResponse,
  PublicInfo,
} from "@/types/komari";

interface RpcResponse<T> {
  jsonrpc: "2.0";
  id: number;
  result?: T;
  error?: { code: number; message: string };
}

let requestId = 0;
let mockMode = false;

export function isMockMode(): boolean {
  if (mockMode) return true;
  if (typeof window !== "undefined") {
    const params = new URLSearchParams(window.location.search);
    if (params.get("mock") === "1") {
      mockMode = true;
      return true;
    }
  }
  return false;
}

export function enableMockMode(): void {
  mockMode = true;
}

async function callRpc<T>(
  method: string,
  params: Record<string, unknown> = {}
): Promise<T> {
  const id = ++requestId;
  const res = await fetch("/api/rpc2", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
    credentials: "same-origin",
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`RPC HTTP ${res.status}`);
  }
  const contentType = res.headers.get("content-type") || "";
  if (!contentType.includes("application/json")) {
    throw new Error("Non-JSON response from /api/rpc2");
  }
  const payload = (await res.json()) as RpcResponse<T>;
  if (payload.error) {
    throw new Error(payload.error.message || `RPC error (${payload.error.code})`);
  }
  if (!("result" in payload)) {
    throw new Error("RPC response missing result");
  }
  return payload.result as T;
}

export async function fetchPublicInfo(): Promise<PublicInfo> {
  if (isMockMode()) return MOCK_PUBLIC_INFO;
  return callRpc<PublicInfo>("public:getPublicSettings");
}

export async function fetchNodes(): Promise<NodeData[]> {
  if (isMockMode()) return MOCK_NODES;
  const data = await callRpc<NodeData[]>("public:getNodesInformation");
  return Array.isArray(data) ? data : [];
}

export async function fetchMetricDefinitions(): Promise<MetricDefinition[]> {
  if (isMockMode()) return MOCK_METRIC_DEFINITIONS;
  const data = await callRpc<MetricDefinition[]>("public:listMetricDefinitions");
  return Array.isArray(data) ? data : [];
}

/**
 * Optional fast snapshot for Komari builds exposing common:getNodesLatestStatus.
 * Fails silently if unsupported so WS remains the primary live transport.
 */
export async function tryFetchLatestStatusSnapshot(): Promise<LiveStatusMap | null> {
  if (isMockMode()) return null;
  try {
    const raw = await callRpc<Record<string, NodeStats & { online?: boolean }>>(
      "common:getNodesLatestStatus"
    );
    if (!raw || typeof raw !== "object") return null;
    const map: LiveStatusMap = {};
    for (const [uuid, stats] of Object.entries(raw)) {
      if (!stats || typeof stats !== "object") continue;
      map[uuid] = convertNodeStatsToLiveStatus(stats, Boolean(stats.online));
    }
    return Object.keys(map).length > 0 ? map : null;
  } catch {
    return null;
  }
}

export async function fetchLoadHistory(
  uuid: string,
  hours = 24
): Promise<{ records: HistoryRecord[] }> {
  if (isMockMode()) {
    return { records: createMockLoadHistory(uuid, hours) };
  }
  const data = await callRpc<{ records?: HistoryRecord[] } | null>(
    "public:getRecordsByUUID",
    { uuid, hours: String(hours) }
  );
  return { records: Array.isArray(data?.records) ? data.records : [] };
}

export async function fetchPingHistory(
  uuid: string,
  hours = 1
): Promise<PingHistoryResponse> {
  if (isMockMode()) {
    return createMockPingHistory(uuid, hours).history;
  }
  const data = await callRpc<Partial<PingHistoryResponse> | null>(
    "public:getPingRecords",
    { uuid, hours: String(hours) }
  );
  return {
    records: Array.isArray(data?.records) ? data.records : [],
    tasks: Array.isArray(data?.tasks) ? data.tasks : [],
  };
}

export async function fetchPingMetricStats(
  uuid: string,
  hours = 1,
  maxPoints = 6000
): Promise<PingMetricStatsResponse> {
  if (isMockMode()) {
    return createMockPingHistory(uuid, hours).stats;
  }
  const data = await callRpc<Partial<PingMetricStatsResponse> | null>(
    "public:getPingMetricStats",
    { entity_id: uuid, hours, max_points: maxPoints }
  );
  return {
    stats: Array.isArray(data?.stats) ? data.stats : [],
  };
}

export interface MeInfo {
  logged_in: boolean;
  username?: string;
}

/** Checks whether the current browser session is logged into Komari admin. */
export async function fetchMe(): Promise<MeInfo> {
  if (isMockMode()) {
    return { logged_in: true, username: "demo" };
  }
  try {
    const res = await fetch("/api/me", {
      credentials: "same-origin",
      cache: "no-store",
    });
    if (!res.ok) return { logged_in: false };
    const data = (await res.json()) as Partial<MeInfo>;
    return {
      logged_in: Boolean(data?.logged_in),
      username: typeof data?.username === "string" ? data.username : undefined,
    };
  } catch {
    return { logged_in: false };
  }
}

/**
 * Persists merged theme_settings directly to Komari backend for all visitors.
 * Requires an authenticated Komari admin session cookie.
 */
export async function saveThemeSettingsToServer(
  themeShort: string,
  settingsPayload: Record<string, unknown>
): Promise<void> {
  if (isMockMode()) return;

  const res = await fetch(
    `/api/admin/theme/settings?theme=${encodeURIComponent(themeShort)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify(settingsPayload),
    }
  );
  if (!res.ok) {
    throw new Error(`保存失败 (HTTP ${res.status})`);
  }
  const ct = res.headers.get("content-type") || "";
  if (ct.includes("application/json")) {
    const body = (await res.json()) as { status?: string; message?: string };
    if (body?.status === "error") {
      throw new Error(body.message || "保存主题设置失败");
    }
  }
}
