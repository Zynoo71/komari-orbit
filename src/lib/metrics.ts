import { calcAssetTotals } from "./billing";
import { clampPercent, safeDiv } from "./format";
import type {
  AssetCurrency,
  DisplayNode,
  LiveStatus,
  LiveStatusMap,
  NodeData,
  NodePresence,
  NodeStats,
  TrafficLimitType,
} from "@/types/komari";

export function convertNodeStatsToLiveStatus(
  stats: NodeStats,
  isOnline: boolean
): LiveStatus {
  return {
    time: stats.updated_at,
    cpu: stats.cpu?.usage ?? 0,
    ram: stats.ram?.used ?? 0,
    load: stats.load?.load1 ?? 0,
    load5: stats.load?.load5 ?? 0,
    load15: stats.load?.load15 ?? 0,
    disk: stats.disk?.used ?? 0,
    net_in: stats.network?.down ?? 0,
    net_out: stats.network?.up ?? 0,
    net_total_up: stats.network?.totalUp ?? 0,
    net_total_down: stats.network?.totalDown ?? 0,
    process: stats.process ?? 0,
    connections: stats.connections?.tcp ?? 0,
    connections_udp: stats.connections?.udp ?? 0,
    online: isOnline,
    uptime: stats.uptime ?? 0,
    message: stats.message ?? "",
  };
}

export function getTrafficUsed(
  up: number,
  down: number,
  limitType: TrafficLimitType | string = "max"
): number {
  switch (limitType) {
    case "sum":
      return up + down;
    case "min":
      return Math.min(up, down);
    case "up":
      return up;
    case "down":
      return down;
    case "max":
    default:
      return Math.max(up, down);
  }
}

export function getTrafficUsedPercentage(node: DisplayNode): number {
  if (!node.traffic_limit || node.traffic_limit <= 0) return 0;
  const used = getTrafficUsed(
    node.net_total_up,
    node.net_total_down,
    node.traffic_limit_type
  );
  return clampPercent(safeDiv(used, node.traffic_limit));
}

export function hasTrafficLimit(node: Pick<NodeData, "traffic_limit">): boolean {
  return (node.traffic_limit || 0) > 0;
}

/**
 * Tri-state node merge:
 * When liveReady is false and we have no cached live frame yet,
 * mark presence as "syncing" instead of falsely flashing "offline".
 */
export function mergeNodes(
  nodes: NodeData[],
  liveMap: LiveStatusMap | null,
  liveReady: boolean
): DisplayNode[] {
  return nodes.map((node) => {
    const live = liveMap?.[node.uuid];
    let presence: NodePresence;
    if (live) {
      presence = live.online ? "online" : "offline";
    } else if (!liveReady) {
      presence = "syncing";
    } else {
      presence = "offline";
    }

    return {
      ...node,
      presence,
      online: presence === "online",
      cpu: live?.cpu ?? 0,
      ram: live?.ram ?? 0,
      disk: live?.disk ?? 0,
      load: live?.load ?? 0,
      load5: live?.load5 ?? 0,
      load15: live?.load15 ?? 0,
      net_in: live?.net_in ?? 0,
      net_out: live?.net_out ?? 0,
      net_total_up: live?.net_total_up ?? 0,
      net_total_down: live?.net_total_down ?? 0,
      uptime: live?.uptime ?? 0,
      process: live?.process ?? 0,
      connections: live?.connections ?? 0,
      connections_udp: live?.connections_udp ?? 0,
      message: live?.message,
      updated_at_live: live?.time,
    };
  });
}

export function calcOverview(
  nodes: DisplayNode[],
  assetCurrency: AssetCurrency,
  liveReady: boolean
) {
  let online = 0;
  let offline = 0;
  let syncing = 0;
  let trafficUp = 0;
  let trafficDown = 0;
  let speedUp = 0;
  let speedDown = 0;

  for (const n of nodes) {
    trafficUp += n.net_total_up || 0;
    trafficDown += n.net_total_down || 0;
    if (n.presence === "online") {
      online += 1;
      speedUp += n.net_out || 0;
      speedDown += n.net_in || 0;
    } else if (n.presence === "syncing") {
      syncing += 1;
    } else {
      offline += 1;
    }
  }

  const assets = calcAssetTotals(nodes, assetCurrency);

  return {
    liveReady,
    online,
    offline,
    syncing,
    total: nodes.length,
    trafficUp,
    trafficDown,
    trafficTotal: trafficUp + trafficDown,
    speedUp,
    speedDown,
    ...assets,
  };
}
