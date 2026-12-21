import { clampPercent } from "./format";
import type {
  DisplayNode,
  GpuDeviceHistory,
  GpuDeviceLive,
  GpuHistoryPoint,
  GpuLiveStatus,
  HistoryRecord,
  LoadHistoryResponse,
} from "@/types/komari";

type RawRecord = Record<string, unknown>;

const isRecord = (value: unknown): value is RawRecord =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

function pickNumber(obj: RawRecord, keys: readonly string[]): number | undefined {
  for (const key of keys) {
    const val = obj[key];
    if (isFiniteNumber(val)) return val;
  }
  return undefined;
}

function pickString(obj: RawRecord, keys: readonly string[]): string {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === "string" && val.trim()) return val.trim();
  }
  return "";
}

const INVALID_GPU_NAME_RE =
  /^(none|null|n\/a|na|unknown|undefined|-+|--|0|false|no\s*gpu|not\s*available)$/i;

const VIRTUAL_GPU_NAME_RE =
  /-drm\b|\b(virtio|qxl|bochs|qemu|cirrus|vmware|svga|vmwgfx|aspeed|matrox|mgag200|stdvga|simpledrm|efifb|vesafb|vga\s+compatible|microsoft\s+basic\s+display|basic\s+render|llvmpipe|softpipe|hyper-v\s+video|parallels\s+display|vboxvideo|virtualbox|remote\s+display|indirect\s+display|parsec\s+virtual)\b/i;

/** Returns false for empty placeholders ("None", "N/A") and virtual/BMC display adapters. */
export function isRealGpuName(name: string | null | undefined): boolean {
  const trimmed = name?.trim() ?? "";
  if (!trimmed) return false;
  if (INVALID_GPU_NAME_RE.test(trimmed)) return false;
  if (VIRTUAL_GPU_NAME_RE.test(trimmed)) return false;
  return true;
}

function parseDeviceLive(raw: unknown, fallbackIndex: number): GpuDeviceLive | null {
  if (!isRecord(raw)) return null;
  const index = pickNumber(raw, ["index", "device_index"]) ?? fallbackIndex;
  const rawName = pickString(raw, ["name", "device_name"]);
  const utilization = clampPercent(pickNumber(raw, ["utilization", "usage", "gpu"]) ?? 0);
  const memory_used = Math.max(0, pickNumber(raw, ["memory_used", "mem_used"]) ?? 0);
  const memory_total = Math.max(0, pickNumber(raw, ["memory_total", "mem_total"]) ?? 0);
  const temp = pickNumber(raw, ["temperature", "temp"]);
  const temperature = temp !== undefined && temp > 0 ? temp : null;

  if (
    rawName &&
    !isRealGpuName(rawName) &&
    memory_total === 0 &&
    temperature === null &&
    utilization === 0
  ) {
    return null;
  }

  return {
    index,
    name: rawName || `GPU #${index}`,
    utilization,
    memory_used,
    memory_total,
    temperature,
  };
}

function averageUtilization(devices: readonly GpuDeviceLive[]): number {
  if (devices.length === 0) return 0;
  const sum = devices.reduce((acc, d) => acc + d.utilization, 0);
  return clampPercent(sum / devices.length);
}

/**
 * Normalizes GPU telemetry across Komari's payload variants:
 * - WS nested object: `{ count, average_usage, detailed_info: [...] }`
 * - Direct device array: `[{ name, usage/utilization, memory_used, memory_total, temperature }]`
 * - Flat RPC scalar: `gpu: number` (only returned when > 0 so headless nodes stay undefined)
 */
export function parseLiveGpu(raw: unknown): GpuLiveStatus | undefined {
  if (!isRecord(raw)) return undefined;
  const gpu = raw.gpu;

  if (Array.isArray(gpu)) {
    const devices = gpu
      .map((item, idx) => parseDeviceLive(item, idx))
      .filter((d): d is GpuDeviceLive => d !== null);
    if (devices.length === 0) return undefined;
    return {
      count: devices.length,
      average_usage: averageUtilization(devices),
      devices,
    };
  }

  if (isRecord(gpu)) {
    const rawList = Array.isArray(gpu.detailed_info)
      ? gpu.detailed_info
      : Array.isArray(gpu.devices)
        ? gpu.devices
        : [];
    const devices = rawList
      .map((item, idx) => parseDeviceLive(item, idx))
      .filter((d): d is GpuDeviceLive => d !== null);

    const declaredCount = pickNumber(gpu, ["count"]);
    const declaredUsage = pickNumber(gpu, ["average_usage", "usage"]);
    const hadRawDevices = rawList.length > 0;
    const count = hadRawDevices
      ? devices.length
      : declaredCount !== undefined && declaredCount > 0
        ? Math.round(declaredCount)
        : declaredUsage !== undefined && declaredUsage > 0
          ? 1
          : 0;

    if (count === 0 && devices.length === 0) return undefined;

    const average_usage =
      declaredUsage !== undefined ? clampPercent(declaredUsage) : averageUtilization(devices);

    return { count, average_usage, devices };
  }

  if (isFiniteNumber(gpu) && gpu > 0) {
    return {
      count: 1,
      average_usage: clampPercent(gpu),
      devices: [],
    };
  }

  return undefined;
}

function parseHistoryPoint(raw: unknown): GpuHistoryPoint | null {
  if (!isRecord(raw)) return null;
  const time = pickString(raw, ["time", "updated_at"]);
  if (!time) return null;
  const utilization = clampPercent(pickNumber(raw, ["utilization", "usage", "gpu"]) ?? 0);
  const memory_used = Math.max(0, pickNumber(raw, ["memory_used", "mem_used"]) ?? 0);
  const memory_total = Math.max(0, pickNumber(raw, ["memory_total", "mem_total"]) ?? 0);
  const temp = pickNumber(raw, ["temperature", "temp"]);
  return {
    time,
    utilization,
    memory_used,
    memory_total,
    temperature: temp !== undefined && temp > 0 ? temp : null,
  };
}

function sortByTime<T extends { time: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
}

function parseGpuDevicesHistory(rawDevices: unknown): GpuDeviceHistory[] {
  const result: GpuDeviceHistory[] = [];

  if (Array.isArray(rawDevices)) {
    rawDevices.forEach((entry, idx) => {
      if (!isRecord(entry) || !Array.isArray(entry.records)) return;
      const device_index = pickNumber(entry, ["device_index", "index"]) ?? idx;
      const device_name =
        pickString(entry, ["device_name", "name"]) || `GPU #${device_index}`;
      const records = sortByTime(
        entry.records
          .map(parseHistoryPoint)
          .filter((p): p is GpuHistoryPoint => p !== null)
      );
      if (records.length > 0) {
        result.push({ device_index, device_name, records });
      }
    });
  } else if (isRecord(rawDevices)) {
    Object.entries(rawDevices).forEach(([key, entry], idx) => {
      if (!isRecord(entry) || !Array.isArray(entry.records)) return;
      const parsedKey = Number(key);
      const device_index =
        pickNumber(entry, ["device_index", "index"]) ??
        (Number.isFinite(parsedKey) ? parsedKey : idx);
      const device_name =
        pickString(entry, ["device_name", "name"]) || `GPU #${device_index}`;
      const records = sortByTime(
        entry.records
          .map(parseHistoryPoint)
          .filter((p): p is GpuHistoryPoint => p !== null)
      );
      if (records.length > 0) {
        result.push({ device_index, device_name, records });
      }
    });
  }

  return result.sort((a, b) => a.device_index - b.device_index);
}

/** Normalizes `public:getRecordsByUUID` response with optional GPU series. */
export function normalizeLoadHistory(raw: unknown): LoadHistoryResponse {
  if (!isRecord(raw)) {
    return { records: [], has_gpu_data: false, gpu_devices: [] };
  }

  const rawRecords = Array.isArray(raw.records) ? raw.records : [];
  const records: HistoryRecord[] = rawRecords
    .filter(isRecord)
    .map((r) => {
      const gpuVal = pickNumber(r, ["gpu"]);
      return {
        time: typeof r.time === "string" ? r.time : "",
        cpu: pickNumber(r, ["cpu"]) ?? 0,
        ram: pickNumber(r, ["ram"]) ?? 0,
        disk: pickNumber(r, ["disk"]) ?? 0,
        net_in: pickNumber(r, ["net_in"]) ?? 0,
        net_out: pickNumber(r, ["net_out"]) ?? 0,
        ...(gpuVal !== undefined ? { gpu: clampPercent(gpuVal) } : {}),
      };
    })
    .filter((r) => r.time.length > 0);

  const gpu_devices = parseGpuDevicesHistory(raw.gpu_devices);
  const has_gpu_data =
    gpu_devices.length > 0 ||
    records.some((r) => typeof r.gpu === "number" && r.gpu > 0) ||
    (Boolean(raw.has_gpu_data) && records.some((r) => typeof r.gpu === "number"));

  return { records, has_gpu_data, gpu_devices };
}

export function hasLiveGpuTelemetry(node: Pick<DisplayNode, "gpu">): boolean {
  return Boolean(node.gpu && (node.gpu.count > 0 || node.gpu.devices.length > 0));
}

export function hasGpuDisplay(node: Pick<DisplayNode, "gpu_name" | "gpu">): boolean {
  return hasLiveGpuTelemetry(node) || isRealGpuName(node.gpu_name);
}

export function formatGpuShortName(name: string): string {
  return name
    .trim()
    .replace(/^NVIDIA\s+(GeForce|Tesla|Quadro|RTX\s+PRO)?\s*/i, (_, sub: string | undefined) =>
      sub && /^RTX\s+PRO$/i.test(sub) ? "RTX PRO " : ""
    )
    .replace(/^AMD\s+(Radeon|Instinct)\s*/i, "")
    .replace(/^Intel\(R\)\s*/i, "")
    .replace(/^Intel\s+/i, "")
    .trim();
}

export function getGpuFullLabel(node: Pick<DisplayNode, "gpu_name" | "gpu">): string {
  const count = node.gpu?.count || node.gpu?.devices.length || 1;
  const base = node.gpu?.devices[0]?.name || node.gpu_name?.trim() || "GPU";
  return count > 1 && !base.startsWith(`${count}×`) ? `${count}× ${base}` : base;
}

export function getGpuSummaryLabel(node: Pick<DisplayNode, "gpu_name" | "gpu">): string {
  const count = node.gpu?.count || node.gpu?.devices.length || 1;
  const rawBase = node.gpu?.devices[0]?.name || node.gpu_name?.trim() || "GPU";
  const short = formatGpuShortName(rawBase) || rawBase;
  return count > 1 && !short.startsWith(`${count}×`) ? `${count}× ${short}` : short;
}

export function getGpuMemoryTotals(gpu?: GpuLiveStatus): { used: number; total: number } {
  if (!gpu || gpu.devices.length === 0) return { used: 0, total: 0 };
  let used = 0;
  let total = 0;
  for (const d of gpu.devices) {
    used += d.memory_used;
    total += d.memory_total;
  }
  return { used, total };
}

export function getGpuMaxTemp(gpu?: GpuLiveStatus): number | null {
  if (!gpu || gpu.devices.length === 0) return null;
  let max: number | null = null;
  for (const d of gpu.devices) {
    if (d.temperature !== null && d.temperature > 0) {
      max = max === null ? d.temperature : Math.max(max, d.temperature);
    }
  }
  return max;
}

export function formatTemperature(celsius: number): string {
  return `${Math.max(0, celsius).toFixed(1)}°C`;
}

export function getTempColorClass(celsius: number | null): string {
  if (celsius === null) return "text-fg-muted";
  if (celsius >= 90) return "text-bad";
  if (celsius >= 80) return "text-warn";
  return "text-fg-muted";
}
