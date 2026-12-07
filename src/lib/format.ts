export function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value));
}

export function safeDiv(numerator: number, denominator: number): number {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) {
    return 0;
  }
  return clampPercent((numerator / denominator) * 100);
}

const BYTE_UNITS = ["B", "KB", "MB", "GB", "TB", "PB"] as const;

export function formatBytesSplit(bytes: number): { value: string; unit: string } {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return { value: "0", unit: "B" };
  }
  let size = bytes;
  let unitIndex = 0;
  while (size >= 1024 && unitIndex < BYTE_UNITS.length - 1) {
    size /= 1024;
    unitIndex += 1;
  }
  const value =
    size >= 100 ? size.toFixed(0) : size >= 10 ? size.toFixed(1) : size.toFixed(2);
  return { value, unit: BYTE_UNITS[unitIndex] };
}

export function formatBytesInUnit(bytes: number, unit: string): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0";
  const idx = BYTE_UNITS.indexOf(unit as (typeof BYTE_UNITS)[number]);
  if (idx < 0) return formatBytesSplit(bytes).value;
  const size = bytes / 1024 ** idx;
  return size >= 100 ? size.toFixed(0) : size >= 10 ? size.toFixed(1) : size.toFixed(2);
}

export function formatBytes(bytes: number): string {
  const { value, unit } = formatBytesSplit(bytes);
  return `${value} ${unit}`;
}

export function formatBytesPerSecond(bytesPerSecond: number): string {
  const { value, unit } = formatBytesSplit(bytesPerSecond);
  return `${value} ${unit}/s`;
}

const COMPACT_UNITS = ["B", "K", "M", "G", "T", "P"] as const;

export function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0B";
  let size = bytes;
  let idx = 0;
  while (size >= 1024 && idx < COMPACT_UNITS.length - 1) {
    size /= 1024;
    idx += 1;
  }
  const num =
    size >= 100 ? size.toFixed(0) : size >= 10 ? size.toFixed(0) : size.toFixed(1).replace(/\.0$/, "");
  return `${num}${COMPACT_UNITS[idx]}`;
}

export function formatSpeedCompact(bytesPerSecond: number): string {
  return `${formatBytesCompact(bytesPerSecond)}/s`;
}

export function formatUptime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "-";
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  if (days > 0) return `${days}天 ${hours}小时`;
  if (hours > 0) return `${hours}小时 ${mins}分`;
  return `${mins}分钟`;
}

export function formatShortTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "--:--";
  return d.toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

export function formatOfflineTime(iso?: string): string {
  if (!iso) return "暂无心跳";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "暂无心跳";
  return new Intl.DateTimeFormat("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
}
