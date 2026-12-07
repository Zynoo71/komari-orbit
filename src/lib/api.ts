import { convertNodeStatsToLiveStatus } from "./metrics";
import {
  addMockAdminPingTask,
  createMockLoadHistory,
  createMockPingHistory,
  editMockAdminPingTask,
  getMockAdminClients,
  getMockAdminPingTasks,
  MOCK_METRIC_DEFINITIONS,
  MOCK_NODES,
  MOCK_PUBLIC_INFO,
} from "./mock-data";
import type {
  AdminClientInfo,
  AdminPingProtocol,
  AdminPingTask,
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

function unwrapAdminData<T>(raw: unknown): T {
  if (raw && typeof raw === "object" && "status" in raw) {
    const env = raw as { status?: string; message?: string; data?: T };
    if (env.status === "error") {
      throw new Error(env.message || "Komari 后台接口返回错误");
    }
    if ("data" in env) return env.data as T;
  }
  if (raw && typeof raw === "object" && "data" in raw && !Array.isArray(raw)) {
    return (raw as { data: T }).data;
  }
  return raw as T;
}

function normalizeAdminTask(raw: Partial<AdminPingTask>): AdminPingTask | null {
  const id = Number(raw?.id);
  if (!Number.isFinite(id) || id <= 0) return null;
  return {
    id,
    name: String(raw?.name ?? `Task #${id}`),
    target: String(raw?.target ?? ""),
    type: String(raw?.type ?? "icmp").toLowerCase(),
    interval: Number(raw?.interval) > 0 ? Number(raw.interval) : 60,
    clients: Array.isArray(raw?.clients)
      ? raw.clients.map((c) => String(c)).filter(Boolean)
      : [],
    ...(typeof raw?.weight === "number" ? { weight: raw.weight } : {}),
    ...(typeof raw?.default_on === "boolean" ? { default_on: raw.default_on } : {}),
  };
}

function normalizeAdminClient(raw: Record<string, unknown>): AdminClientInfo | null {
  const uuid = typeof raw?.uuid === "string" ? raw.uuid : "";
  if (!uuid) return null;
  return {
    uuid,
    name: typeof raw?.name === "string" ? raw.name : uuid,
    ipv4: typeof raw?.ipv4 === "string" && raw.ipv4.trim() ? raw.ipv4.trim() : undefined,
    ipv6: typeof raw?.ipv6 === "string" && raw.ipv6.trim() ? raw.ipv6.trim() : undefined,
    region: typeof raw?.region === "string" ? raw.region : undefined,
  };
}

/**
 * Fetches all Komari backend Ping tasks (including real `target`, `type`, `interval`, `clients`).
 * Uses official admin JSON-RPC first, with automatic REST fallback for compatibility across 1.3.x builds.
 */
export async function fetchAdminPingTasks(): Promise<AdminPingTask[]> {
  if (isMockMode()) return getMockAdminPingTasks();

  try {
    const rpcData = await callRpc<unknown>("admin:getAllPingTasks");
    const list = Array.isArray(rpcData)
      ? rpcData
      : Array.isArray((rpcData as { tasks?: unknown[] })?.tasks)
        ? (rpcData as { tasks: unknown[] }).tasks
        : [];
    return list
      .map((item) => normalizeAdminTask(item as Partial<AdminPingTask>))
      .filter((t): t is AdminPingTask => t !== null);
  } catch {
    const res = await fetch("/api/admin/ping", {
      credentials: "same-origin",
      cache: "no-store",
    });
    if (!res.ok) {
      throw new Error(`读取 Ping 任务失败 (HTTP ${res.status})`);
    }
    const unwrapped = unwrapAdminData<unknown>(await res.json());
    const list = Array.isArray(unwrapped)
      ? unwrapped
      : Array.isArray((unwrapped as { tasks?: unknown[] })?.tasks)
        ? (unwrapped as { tasks: unknown[] }).tasks
        : [];
    return list
      .map((item) => normalizeAdminTask(item as Partial<AdminPingTask>))
      .filter((t): t is AdminPingTask => t !== null);
  }
}

/**
 * Fetches admin client metadata including real IPv4/IPv6 for peer-node ping creation.
 * Never persisted into public theme_settings.
 */
export async function fetchAdminClients(): Promise<AdminClientInfo[]> {
  if (isMockMode()) return getMockAdminClients();

  try {
    const res = await fetch("/api/admin/client/list", {
      credentials: "same-origin",
      cache: "no-store",
    });
    if (res.ok) {
      const unwrapped = unwrapAdminData<unknown>(await res.json());
      const list = Array.isArray(unwrapped)
        ? unwrapped
        : unwrapped && typeof unwrapped === "object"
          ? Object.values(unwrapped as Record<string, unknown>)
          : [];
      return list
        .map((item) =>
          item && typeof item === "object"
            ? normalizeAdminClient(item as Record<string, unknown>)
            : null
        )
        .filter((c): c is AdminClientInfo => c !== null);
    }
  } catch {
    /* fallback to RPC */
  }

  try {
    const rpcData = await callRpc<unknown>("admin:listClients");
    const list = Array.isArray(rpcData)
      ? rpcData
      : rpcData && typeof rpcData === "object"
        ? Object.values(rpcData as Record<string, unknown>)
        : [];
    return list
      .map((item) =>
        item && typeof item === "object"
          ? normalizeAdminClient(item as Record<string, unknown>)
          : null
      )
      .filter((c): c is AdminClientInfo => c !== null);
  } catch {
    return [];
  }
}

/** Creates a real Komari backend Ping monitoring task. */
export async function addAdminPingTask(payload: {
  name: string;
  target: string;
  type: AdminPingProtocol;
  interval: number;
  clients: string[];
}): Promise<{ task_id: number }> {
  if (isMockMode()) return addMockAdminPingTask(payload);

  try {
    const rpcRes = await callRpc<{ task_id?: number; id?: number }>("admin:addPingTask", payload);
    const id = Number(rpcRes?.task_id ?? rpcRes?.id ?? 0);
    if (Number.isFinite(id) && id > 0) return { task_id: id };
  } catch {
    /* fallback to REST */
  }

  const res = await fetch("/api/admin/ping/add", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error(`创建 Ping 任务失败 (HTTP ${res.status})`);
  }
  const unwrapped = unwrapAdminData<{ task_id?: number; id?: number } | number>(await res.json());
  const id =
    typeof unwrapped === "number"
      ? unwrapped
      : Number(unwrapped?.task_id ?? unwrapped?.id ?? 0);
  return { task_id: Number.isFinite(id) ? id : 0 };
}

/** Updates an existing Komari backend Ping task (e.g. binding/unbinding a node in `clients[]`). */
export async function editAdminPingTask(task: AdminPingTask): Promise<void> {
  if (isMockMode()) {
    editMockAdminPingTask(task);
    return;
  }

  try {
    await callRpc("admin:editPingTask", { tasks: [task] });
    return;
  } catch {
    /* fallback to REST */
  }

  const res = await fetch("/api/admin/ping/edit", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify({ tasks: [task] }),
  });
  if (!res.ok) {
    throw new Error(`更新 Ping 任务失败 (HTTP ${res.status})`);
  }
  const ct = res.headers.get("content-type") || "";
  if (ct.includes("application/json")) {
    unwrapAdminData(await res.json());
  }
}
