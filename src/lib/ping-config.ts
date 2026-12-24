import type {
  NodePingOverride,
  OrbitPingConfig,
  PingMetricMode,
  PingTask,
  PingThresholds,
  ResolvedThemeSettings,
} from "@/types/komari";

export const MAX_NODE_PING_SLOTS = 3;
export const LOCAL_PING_CONFIG_KEY = "komari-orbit-ping-config-v1";

export const SLOT_PALETTE = [
  "#2dd49f",
  "#60a5fa",
  "#f472b6",
  "#eab308",
  "#a78bfa",
  "#fb923c",
] as const;

export const DEFAULT_THRESHOLDS: PingThresholds = {
  latencyGood: 150,
  latencyWarn: 250,
  latencyHigh: 350,
  lossGood: 1,
  lossWarn: 5,
};

const BUILTIN_CARRIER_HINTS: Array<{
  label: string;
  match: RegExp;
  defaultGeo: string;
}> = [
  { label: "电信", match: /电信|telecom|ctcc|\bct\b/i, defaultGeo: "Shanghai" },
  { label: "联通", match: /联通|unicom|cucc|\bcu\b/i, defaultGeo: "Beijing" },
  { label: "移动", match: /移动|mobile|cmcc|\bcm\b/i, defaultGeo: "Guangzhou" },
  { label: "CF", match: /cloudflare|1\.1\.1\.1|\bcf\b/i, defaultGeo: "San Jose" },
  { label: "Google", match: /google|8\.8\.8\.8/i, defaultGeo: "San Jose" },
];

export function createDefaultPingConfig(
  settings?: Pick<ResolvedThemeSettings, "pingWindowHours" | "pingMetricMode">
): OrbitPingConfig {
  return {
    version: 1,
    windowHours: settings?.pingWindowHours ?? 1,
    metricMode: settings?.pingMetricMode ?? "latest",
    thresholds: { ...DEFAULT_THRESHOLDS },
    nodes: {},
  };
}

function sanitizeThresholds(
  raw: Partial<PingThresholds> | undefined,
  base: PingThresholds
): PingThresholds {
  const num = (v: unknown, fb: number) => {
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? n : fb;
  };
  return {
    latencyGood: num(raw?.latencyGood, base.latencyGood),
    latencyWarn: num(raw?.latencyWarn, base.latencyWarn),
    latencyHigh: num(raw?.latencyHigh, base.latencyHigh),
    lossGood: num(raw?.lossGood, base.lossGood),
    lossWarn: num(raw?.lossWarn, base.lossWarn),
  };
}

export function parsePingConfigJson(
  jsonText: string | undefined | null,
  fallback: OrbitPingConfig
): OrbitPingConfig | null {
  if (!jsonText?.trim()) return null;
  try {
    const parsed = JSON.parse(jsonText) as Partial<OrbitPingConfig>;
    if (!parsed || typeof parsed !== "object") return null;

    const windowHours = [1, 3, 6, 12, 24].includes(Number(parsed.windowHours))
      ? Number(parsed.windowHours)
      : fallback.windowHours;

    const metricMode: PingMetricMode =
      parsed.metricMode === "latest" ||
      parsed.metricMode === "avg" ||
      parsed.metricMode === "p95"
        ? parsed.metricMode
        : fallback.metricMode;

    const nodes: Record<string, NodePingOverride> = {};
    if (parsed.nodes && typeof parsed.nodes === "object") {
      for (const [key, val] of Object.entries(parsed.nodes)) {
        if (!val || typeof val !== "object") continue;
        const slots = Array.isArray(val.slots)
          ? val.slots.slice(0, MAX_NODE_PING_SLOTS).map((s) => ({
              ...(typeof s.taskId === "number" ? { taskId: s.taskId } : {}),
              ...(typeof s.taskName === "string" && s.taskName.trim()
                ? { taskName: s.taskName.trim() }
                : {}),
              ...(typeof s.label === "string" && s.label.trim()
                ? { label: s.label.trim() }
                : {}),
              ...(typeof s.color === "string" && s.color.trim()
                ? { color: s.color.trim() }
                : {}),
              ...(typeof s.targetGeo === "string" && s.targetGeo.trim()
                ? { targetGeo: s.targetGeo.trim() }
                : {}),
              ...(typeof s.targetNodeUuid === "string" && s.targetNodeUuid.trim()
                ? { targetNodeUuid: s.targetNodeUuid.trim() }
                : {}),
            }))
          : [];
        nodes[key] = {
          slots,
          ...(val.thresholds ? { thresholds: val.thresholds } : {}),
        };
      }
    }

    const thresholds = sanitizeThresholds(parsed.thresholds, fallback.thresholds);
    if (
      thresholds.latencyGood === 70 &&
      thresholds.latencyWarn === 150 &&
      thresholds.latencyHigh === 240
    ) {
      thresholds.latencyGood = DEFAULT_THRESHOLDS.latencyGood;
      thresholds.latencyWarn = DEFAULT_THRESHOLDS.latencyWarn;
      thresholds.latencyHigh = DEFAULT_THRESHOLDS.latencyHigh;
    }

    return {
      version: 1,
      windowHours,
      metricMode,
      thresholds,
      nodes,
    };
  } catch {
    return null;
  }
}

export function loadLocalPingConfig(
  fallback: OrbitPingConfig
): OrbitPingConfig | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(LOCAL_PING_CONFIG_KEY);
    return parsePingConfigJson(raw, fallback);
  } catch {
    return null;
  }
}

export function saveLocalPingConfig(config: OrbitPingConfig | null): void {
  if (typeof window === "undefined") return;
  try {
    if (!config) {
      localStorage.removeItem(LOCAL_PING_CONFIG_KEY);
    } else {
      localStorage.setItem(LOCAL_PING_CONFIG_KEY, JSON.stringify(config));
    }
  } catch {
    /* ignore storage quota errors */
  }
}

export function shortenTaskName(taskName: string): string {
  const cleaned = taskName
    .replace(/^(icmp|tcp|http|https|ping)\s*[-:_]?\s*/i, "")
    .replace(/^[→↗>-]+\s*/, "")
    .replace(/\s*\([^)]*\)\s*/g, " ")
    .trim();
  if (cleaned.length <= 12) return cleaned || taskName;
  return cleaned.slice(0, 12);
}

export function inferDefaultLabel(taskName: string): string {
  const hint = BUILTIN_CARRIER_HINTS.find((h) => h.match.test(taskName));
  if (hint) return hint.label;
  return shortenTaskName(taskName);
}

export interface MatchedTaskPlan {
  task: PingTask;
  label: string;
  color: string;
  targetGeo?: string;
  targetNodeUuid?: string;
}

export function getNodeOverride(
  config: OrbitPingConfig,
  nodeUuid: string,
  nodeName: string
): NodePingOverride | undefined {
  return config.nodes[nodeUuid] ?? config.nodes[nodeName];
}

export function getEffectiveThresholds(
  config: OrbitPingConfig,
  nodeUuid: string,
  nodeName: string
): PingThresholds {
  const override = getNodeOverride(config, nodeUuid, nodeName);
  if (!override?.thresholds) return config.thresholds;
  return sanitizeThresholds(override.thresholds, config.thresholds);
}

/**
 * Selects up to 3 ping tasks for a node:
 * 1. Explicit per-node selection takes full priority.
 * 2. Otherwise prioritize common carrier tasks, then auto-fill remaining bound Komari tasks up to 3.
 */
export function selectPingTasksForNode(
  availableTasks: PingTask[],
  config: OrbitPingConfig,
  nodeUuid: string,
  nodeName: string
): MatchedTaskPlan[] {
  if (!availableTasks.length) return [];

  const override = getNodeOverride(config, nodeUuid, nodeName);
  const byId = new Map(availableTasks.map((t) => [t.id, t]));
  const byName = new Map(availableTasks.map((t) => [t.name.trim(), t]));

  if (override && Array.isArray(override.slots)) {
    const used = new Set<number>();
    const plans: MatchedTaskPlan[] = [];
    for (let i = 0; i < override.slots.length && plans.length < MAX_NODE_PING_SLOTS; i++) {
      const slot = override.slots[i];
      const task =
        (slot.taskId !== undefined ? byId.get(slot.taskId) : undefined) ??
        (slot.taskName ? byName.get(slot.taskName.trim()) : undefined);
      if (!task || used.has(task.id)) continue;
      used.add(task.id);
      plans.push({
        task,
        label: slot.label?.trim() || inferDefaultLabel(task.name),
        color: slot.color?.trim() || SLOT_PALETTE[plans.length % SLOT_PALETTE.length],
        targetGeo: slot.targetGeo?.trim() || undefined,
        targetNodeUuid:
          slot.targetNodeUuid?.trim() && slot.targetNodeUuid.trim() !== nodeUuid
            ? slot.targetNodeUuid.trim()
            : undefined,
      });
    }
    return plans;
  }

  const used = new Set<number>();
  const plans: MatchedTaskPlan[] = [];

  for (const hint of BUILTIN_CARRIER_HINTS) {
    if (plans.length >= MAX_NODE_PING_SLOTS) break;
    const task = availableTasks.find((t) => !used.has(t.id) && hint.match.test(t.name));
    if (!task) continue;
    used.add(task.id);
    plans.push({
      task,
      label: hint.label,
      color: SLOT_PALETTE[plans.length % SLOT_PALETTE.length],
    });
  }

  for (const task of availableTasks) {
    if (plans.length >= MAX_NODE_PING_SLOTS) break;
    if (used.has(task.id)) continue;
    used.add(task.id);
    plans.push({
      task,
      label: shortenTaskName(task.name),
      color: SLOT_PALETTE[plans.length % SLOT_PALETTE.length],
    });
  }

  return plans;
}
