import type {
  NodePingOverride,
  OrbitPingConfig,
  PingMetricMode,
  PingRule,
  PingTask,
  PingThresholds,
  ResolvedThemeSettings,
} from "@/types/komari";

export const MAX_NODE_PING_SLOTS = 3;
export const LOCAL_PING_CONFIG_KEY = "komari-orbit-ping-config-v1";

export const SLOT_PALETTE = [
  "#38bdf8", // Glacier Cyan
  "#34d399", // Emerald Mint
  "#f472b6", // Rose Pink
  "#fbbf24", // Amber Gold
  "#a78bfa", // Violet Glow
  "#fb923c", // Coral Orange
] as const;

export const DEFAULT_THRESHOLDS: PingThresholds = {
  latencyGood: 150,
  latencyWarn: 250,
  latencyHigh: 350,
  lossGood: 1,
  lossWarn: 5,
};

export const DEFAULT_PING_RULES: PingRule[] = [
  {
    id: "rule-telecom",
    label: "电信",
    match: "电信|telecom|ctcc|ct",
    color: "#38bdf8",
    targetGeo: "上海",
  },
  {
    id: "rule-unicom",
    label: "联通",
    match: "联通|unicom|cucc|cu",
    color: "#fbbf24",
    targetGeo: "北京",
  },
  {
    id: "rule-mobile",
    label: "移动",
    match: "移动|mobile|cmcc|cm",
    color: "#34d399",
    targetGeo: "广州",
  },
  {
    id: "rule-cf",
    label: "CF",
    match: "cloudflare|1\\.1\\.1\\.1|cf",
    color: "#fb923c",
    targetGeo: "圣何塞",
  },
  {
    id: "rule-google",
    label: "Google",
    match: "google|8\\.8\\.8\\.8",
    color: "#a78bfa",
    targetGeo: "圣何塞",
  },
];

export function createDefaultPingConfig(
  settings?: Pick<ResolvedThemeSettings, "pingWindowHours" | "pingMetricMode">
): OrbitPingConfig {
  return {
    version: 1,
    windowHours: settings?.pingWindowHours ?? 1,
    metricMode: settings?.pingMetricMode ?? "latest",
    thresholds: { ...DEFAULT_THRESHOLDS },
    rules: DEFAULT_PING_RULES.map((r) => ({ ...r })),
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

    const rules: PingRule[] = Array.isArray(parsed.rules)
      ? parsed.rules
          .filter(
            (r): r is PingRule =>
              Boolean(r) &&
              typeof r.label === "string" &&
              typeof r.match === "string"
          )
          .map((r, idx) => ({
            id: r.id || `rule-${idx + 1}`,
            label: r.label.trim() || `规则${idx + 1}`,
            match: r.match.trim(),
            color: r.color || SLOT_PALETTE[idx % SLOT_PALETTE.length],
            targetGeo: r.targetGeo?.trim() || undefined,
          }))
      : fallback.rules;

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
    // Seamlessly migrate untouched v0.1 legacy defaults (70/150/240) to 150/250/350
    // while keeping every user-customized node slot and rule intact.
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
      rules,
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

export function matchRule(rule: PingRule, taskName: string): boolean {
  const expr = rule.match.trim();
  if (!expr) return false;

  // Support /regex/flags syntax
  const regexMatch = expr.match(/^\/(.+)\/([gimsuy]*)$/);
  if (regexMatch) {
    try {
      return new RegExp(regexMatch[1], regexMatch[2] || "i").test(taskName);
    } catch {
      return false;
    }
  }

  const lower = taskName.toLowerCase();
  const tokens = expr
    .split("|")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return tokens.some((token) => {
    if (token.length <= 2 && /^[a-z]+$/.test(token)) {
      return new RegExp(`(^|[^a-z])${token}($|[^a-z])`, "i").test(lower);
    }
    return lower.includes(token);
  });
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
 * Selects up to 3 ping tasks for a specific node:
 * 1. Per-node override slots (exact taskId or taskName) take full priority.
 * 2. Otherwise match against global PingRules in priority order.
 * 3. Fill remaining slots (up to 3) automatically from the node's bound tasks.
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

  // 1. Explicit per-node override (even empty slots list means user explicitly chose 0)
  if (override && Array.isArray(override.slots)) {
    const used = new Set<number>();
    const plans: MatchedTaskPlan[] = [];
    for (let i = 0; i < override.slots.length && plans.length < MAX_NODE_PING_SLOTS; i++) {
      const slot = override.slots[i];
      const slotNameLower = slot.taskName?.trim().toLowerCase() ?? "";
      const task =
        (slot.taskId !== undefined ? byId.get(slot.taskId) : undefined) ??
        (slot.taskName ? byName.get(slot.taskName.trim()) : undefined) ??
        (slotNameLower
          ? availableTasks.find(
              (t) =>
                !used.has(t.id) &&
                t.name.toLowerCase().includes(slotNameLower)
            )
          : undefined);
      if (!task || used.has(task.id)) continue;
      used.add(task.id);
      const matchedRule = config.rules.find((r) => matchRule(r, task.name));
      plans.push({
        task,
        label: slot.label?.trim() || matchedRule?.label || shortenTaskName(task.name),
        color:
          slot.color?.trim() ||
          matchedRule?.color ||
          SLOT_PALETTE[plans.length % SLOT_PALETTE.length],
        targetGeo: slot.targetGeo?.trim() || matchedRule?.targetGeo,
        targetNodeUuid:
          slot.targetNodeUuid?.trim() && slot.targetNodeUuid.trim() !== nodeUuid
            ? slot.targetNodeUuid.trim()
            : undefined,
      });
    }
    return plans;
  }

  // 2. Global rules priority match
  const used = new Set<number>();
  const plans: MatchedTaskPlan[] = [];
  for (const rule of config.rules) {
    if (plans.length >= MAX_NODE_PING_SLOTS) break;
    const task = availableTasks.find((t) => !used.has(t.id) && matchRule(rule, t.name));
    if (!task) continue;
    used.add(task.id);
    plans.push({
      task,
      label: rule.label || shortenTaskName(task.name),
      color: rule.color || SLOT_PALETTE[plans.length % SLOT_PALETTE.length],
      targetGeo: rule.targetGeo,
    });
  }

  // 3. Auto-fill remaining slots with any other bound tasks on this node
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
