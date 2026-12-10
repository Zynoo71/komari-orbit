import { EMPTY_GEO_CONTEXT, resolveNodeGeo, resolvePingTargetGeo, type GeoContext } from "./geo";
import {
  getEffectiveThresholds,
  selectPingTasksForNode,
} from "./ping-config";
import type {
  NodeData,
  NodePingBundle,
  OrbitPingConfig,
  PingBucketBar,
  PingHistoryResponse,
  PingMetricMode,
  PingMetricTaskStats,
  PingRecord,
  PingThresholds,
  ResolvedPingSlot,
} from "@/types/komari";

const BAR_BUCKETS = 18;

function average(nums: number[]): number {
  if (!nums.length) return 0;
  return nums.reduce((acc, n) => acc + n, 0) / nums.length;
}

function percentile(nums: number[], p: number): number {
  if (!nums.length) return 0;
  const sorted = [...nums].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

export function evaluateHealthLevel(
  latencyMs: number | null,
  lossPercent: number,
  thresholds: PingThresholds
): 0 | 1 | 2 | 3 | 4 {
  if (latencyMs === null && lossPercent >= 100) return 4;
  if (latencyMs === null) return 0;

  let level: 1 | 2 | 3 | 4 = 1;
  if (latencyMs > thresholds.latencyHigh) level = 4;
  else if (latencyMs > thresholds.latencyWarn) level = 3;
  else if (latencyMs > thresholds.latencyGood) level = 2;

  let lossLevel: 1 | 2 | 3 | 4 = 1;
  if (lossPercent > thresholds.lossWarn * 2) lossLevel = 4;
  else if (lossPercent > thresholds.lossWarn) lossLevel = 3;
  else if (lossPercent > thresholds.lossGood) lossLevel = 2;

  return Math.max(level, lossLevel) as 1 | 2 | 3 | 4;
}

export function healthLevelToHex(level: 0 | 1 | 2 | 3 | 4, isDark: boolean): string {
  switch (level) {
    case 1:
      return isDark ? "#2dd49f" : "#059669";
    case 2:
      return isDark ? "#eab308" : "#d97706";
    case 3:
      return isDark ? "#f97316" : "#ea580c";
    case 4:
      return isDark ? "#fb7185" : "#e11d48";
    default:
      return isDark ? "#5a6474" : "#8b95a5";
  }
}

function buildBuckets(
  records: PingRecord[],
  thresholds: PingThresholds
): PingBucketBar[] {
  const samples = records
    .map((r) => ({ ...r, ts: new Date(r.time).getTime() }))
    .filter((r) => Number.isFinite(r.ts))
    .sort((a, b) => a.ts - b.ts);

  if (!samples.length) {
    return Array.from({ length: BAR_BUCKETS }, (_, i) => ({
      key: `empty-${i}`,
      time: "",
      latency: null,
      loss: null,
      level: 0,
    }));
  }

  const first = samples[0].ts;
  const last = samples[samples.length - 1].ts;
  const span = Math.max(1, last - first);
  const bucketSize = span / BAR_BUCKETS;
  const result: PingBucketBar[] = [];

  let cursor = 0;
  for (let i = 0; i < BAR_BUCKETS; i++) {
    const start = first + bucketSize * i;
    const end = i === BAR_BUCKETS - 1 ? last + 1 : start + bucketSize;
    const bucket: typeof samples = [];
    while (cursor < samples.length && samples[cursor].ts < end) {
      if (samples[cursor].ts >= start) bucket.push(samples[cursor]);
      cursor += 1;
    }

    if (!bucket.length) {
      result.push({
        key: `b-${i}`,
        time: new Date(start).toISOString(),
        latency: null,
        loss: null,
        level: 0,
      });
      continue;
    }

    const valid = bucket.filter((s) => s.value >= 0);
    const lat = valid.length ? average(valid.map((s) => s.value)) : null;
    const loss = ((bucket.length - valid.length) / bucket.length) * 100;
    result.push({
      key: `b-${i}`,
      time: new Date(start).toISOString(),
      latency: lat,
      loss,
      level: evaluateHealthLevel(lat, loss, thresholds),
    });
  }

  return result;
}

function pickPrimaryLatency(
  mode: PingMetricMode,
  latest: number | null,
  avg: number | null,
  p95: number | null
): number | null {
  if (mode === "avg") return avg;
  if (mode === "p95") return p95;
  return latest;
}

export function findMatchedPeerNode<
  T extends Pick<NodeData, "uuid" | "name" | "region" | "group" | "tags">,
>(
  selfUuid: string,
  taskName: string,
  explicitNodeUuid: string | undefined,
  explicitGeo: string | undefined,
  allNodes: T[]
): T | null {
  if (explicitNodeUuid) {
    const exact = allNodes.find(
      (n) => n.uuid === explicitNodeUuid || n.name === explicitNodeUuid
    );
    if (exact && exact.uuid !== selfUuid) return exact;
  }

  // Respect explicit external city target chosen by admin
  if (explicitGeo?.trim()) return null;

  const lowerTask = taskName.trim().toLowerCase();
  if (!lowerTask) return null;

  // 1a. Task name contains the full candidate node name (most specific wins)
  let bestContained: T | null = null;
  for (const candidate of allNodes) {
    if (candidate.uuid === selfUuid) continue;
    const cname = candidate.name.trim().toLowerCase();
    if (cname.length < 3) continue;
    if (lowerTask.includes(cname)) {
      if (!bestContained || cname.length > bestContained.name.length) {
        bestContained = candidate;
      }
    }
  }
  if (bestContained) return bestContained;

  // 1b. Candidate node name contains the full task name — ONLY when task name is specific (>=4 chars) AND unique
  if (lowerTask.length >= 4) {
    const reverseMatches: T[] = [];
    for (const candidate of allNodes) {
      if (candidate.uuid === selfUuid) continue;
      const cname = candidate.name.trim().toLowerCase();
      if (cname.includes(lowerTask)) reverseMatches.push(candidate);
    }
    if (reverseMatches.length === 1) return reverseMatches[0];
  }

  // 2. Fuzzy token match (e.g. "YunYoo Fra 9929" matches "YunYoo FRA 9929", without ambiguous 2-char partial collisions)
  const taskTokens = lowerTask.split(/[\s\-_→↗.]+/).filter((t) => t.length >= 2);
  if (taskTokens.length < 2) return null;

  let bestFuzzy: T | null = null;
  let bestScore = 0;
  let tied = false;
  for (const candidate of allNodes) {
    if (candidate.uuid === selfUuid) continue;
    const cTokens = candidate.name
      .toLowerCase()
      .split(/[\s\-_.]+/)
      .filter((t) => t.length >= 2);
    if (!cTokens.length) continue;
    const hits = taskTokens.filter((t) =>
      cTokens.some((ct) =>
        ct === t || (t.length >= 3 && ct.length >= 3 && (ct.includes(t) || t.includes(ct)))
      )
    ).length;
    const ratio = hits / Math.max(taskTokens.length, cTokens.length);
    if (hits >= 2 && ratio >= 0.5) {
      const score = hits + ratio;
      if (score > bestScore + 1e-6) {
        bestScore = score;
        bestFuzzy = candidate;
        tied = false;
      } else if (Math.abs(score - bestScore) <= 1e-6) {
        tied = true;
      }
    }
  }
  return tied ? null : bestFuzzy;
}

export function computeNodePingBundle(
  uuid: string,
  nodeName: string,
  history: PingHistoryResponse | null,
  metricStats: PingMetricTaskStats[],
  config: OrbitPingConfig,
  defaultHub: string,
  loading: boolean,
  allNodes: Pick<NodeData, "uuid" | "name" | "region" | "group" | "tags">[] = [],
  geoContext: GeoContext = EMPTY_GEO_CONTEXT
): NodePingBundle {
  if (!history) {
    return {
      uuid,
      availableTasks: [],
      slots: [],
      avgLatencyMs: null,
      avgLossPercent: null,
      loading,
    };
  }

  const recordsByTask = new Map<number, PingRecord[]>();
  for (const r of history.records) {
    const arr = recordsByTask.get(r.task_id) ?? [];
    arr.push(r);
    recordsByTask.set(r.task_id, arr);
  }

  const exactLossMap = new Map<number, number>();
  for (const item of metricStats) {
    if (
      item.entity_id === uuid &&
      item.total > 0 &&
      !item.loss_approximate &&
      Number.isFinite(item.loss)
    ) {
      exactLossMap.set(Number(item.task_id), item.loss);
    }
  }

  const thresholds = getEffectiveThresholds(config, uuid, nodeName);
  const plans = selectPingTasksForNode(history.tasks, config, uuid, nodeName);

  const slots: ResolvedPingSlot[] = plans.map((plan) => {
    const records = recordsByTask.get(plan.task.id) ?? [];
    const valid = records.filter((r) => r.value >= 0);
    const validValues = valid.map((r) => r.value);

    const latestRecord = valid.length
      ? valid.reduce((a, b) =>
          new Date(b.time).getTime() > new Date(a.time).getTime() ? b : a
        )
      : null;

    const latestLatencyMs = latestRecord ? latestRecord.value : null;
    const avgLatencyMs = validValues.length ? average(validValues) : null;
    const p95LatencyMs = validValues.length ? percentile(validValues, 95) : null;
    const latencyMs = pickPrimaryLatency(
      config.metricMode,
      latestLatencyMs,
      avgLatencyMs,
      p95LatencyMs
    );

    const computedLoss = records.length
      ? ((records.length - valid.length) / records.length) * 100
      : 0;
    const lossPercent = exactLossMap.get(plan.task.id) ?? computedLoss;

    const peerNode = findMatchedPeerNode(
      uuid,
      plan.task.name,
      plan.targetNodeUuid,
      plan.targetGeo,
      allNodes
    );

    const targetKind: "external" | "node" = peerNode ? "node" : "external";
    const geo = peerNode
      ? resolveNodeGeo(peerNode, geoContext)
      : resolvePingTargetGeo({
          taskName: plan.task.name,
          explicitGeo: plan.targetGeo,
          labelHint: plan.label,
          defaultHub,
        }, geoContext);

    return {
      taskId: plan.task.id,
      taskName: plan.task.name,
      label: plan.label,
      color: plan.color,
      latencyMs,
      latestLatencyMs,
      avgLatencyMs,
      p95LatencyMs,
      lossPercent,
      healthLevel: evaluateHealthLevel(latencyMs, lossPercent, thresholds),
      bars: buildBuckets(records, thresholds),
      targetKind,
      targetNodeUuid: peerNode?.uuid,
      targetCoord: geo.coord,
      targetLabel: peerNode ? peerNode.name : geo.label,
    };
  });

  const validSlots = slots.filter((s) => s.latencyMs !== null);
  const avgLatencyMs = validSlots.length
    ? average(validSlots.map((s) => s.latencyMs as number))
    : null;
  const avgLossPercent = slots.length
    ? average(slots.map((s) => s.lossPercent))
    : null;

  return {
    uuid,
    availableTasks: history.tasks,
    slots,
    avgLatencyMs,
    avgLossPercent,
    loading,
  };
}
