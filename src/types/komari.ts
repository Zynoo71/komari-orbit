export type Appearance = "light" | "dark" | "system";
export type CardLayout = "standard" | "compact" | "list";

export const ASSET_CURRENCIES = [
  "CNY",
  "USD",
  "HKD",
  "EUR",
  "GBP",
  "JPY",
  "RUB",
  "CHF",
  "INR",
  "VND",
  "THB",
  "CAD",
] as const;

export type AssetCurrency = (typeof ASSET_CURRENCIES)[number];
export type TrafficLimitType = "sum" | "max" | "min" | "up" | "down";
export type PingMetricMode = "latest" | "avg" | "p95";

export type NodePresence = "syncing" | "online" | "offline";

export interface RawThemeSettings {
  defaultAppearance?: Appearance;
  defaultCardLayout?: CardLayout;
  enableBlur?: boolean;
  backgroundImage?: string;
  assetCurrency?: AssetCurrency;
  showGlobe?: boolean;
  globeAutoRotate?: boolean;
  globeDefaultHub?: string;
  ipGeoAutoLocate?: boolean;
  nodeGeoJson?: string;
  pingWindowHours?: number | string;
  pingMetricMode?: PingMetricMode;
  pingRulesJson?: string;
  showStatsBar?: boolean;
  showAssets?: boolean;
}

export interface ResolvedThemeSettings {
  defaultAppearance: Appearance;
  defaultCardLayout: CardLayout;
  enableBlur: boolean;
  backgroundImage: string;
  assetCurrency: AssetCurrency;
  showGlobe: boolean;
  globeAutoRotate: boolean;
  globeDefaultHub: string;
  ipGeoAutoLocate: boolean;
  nodeGeoJson: string;
  pingWindowHours: number;
  pingMetricMode: PingMetricMode;
  pingRulesJson: string;
  showStatsBar: boolean;
  showAssets: boolean;
}

export interface PublicInfo {
  sitename: string;
  description: string;
  theme_settings?: RawThemeSettings;
}

export interface MetricDefinition {
  name: string;
  retention_days: number;
}

export interface NodeData {
  uuid: string;
  name: string;
  cpu_name: string;
  virtualization: string;
  arch: string;
  cpu_cores: number;
  os: string;
  kernel_version: string;
  gpu_name: string;
  region: string;
  mem_total: number;
  disk_total: number;
  weight: number;
  price: number;
  billing_cycle: number;
  currency: string;
  expired_at: string | null;
  group: string;
  tags: string;
  public_remark?: string;
  traffic_limit: number;
  traffic_limit_type: TrafficLimitType;
  updated_at: string;
}

export interface NodeStats {
  cpu: { usage: number };
  ram: { used: number };
  load: { load1: number; load5: number; load15: number };
  disk: { used: number };
  network: {
    up: number;
    down: number;
    totalUp: number;
    totalDown: number;
  };
  connections: { tcp: number; udp: number };
  uptime: number;
  process: number;
  message: string;
  updated_at: string;
}

export interface GpuDeviceLive {
  index: number;
  name: string;
  utilization: number;
  memory_used: number;
  memory_total: number;
  temperature: number | null;
}

export interface GpuLiveStatus {
  count: number;
  average_usage: number;
  devices: GpuDeviceLive[];
}

export interface LiveStatus {
  time: string;
  cpu: number;
  ram: number;
  load: number;
  load5: number;
  load15: number;
  disk: number;
  net_in: number;
  net_out: number;
  net_total_up: number;
  net_total_down: number;
  process: number;
  connections: number;
  connections_udp: number;
  online: boolean;
  uptime: number;
  message: string;
  gpu?: GpuLiveStatus;
}

export type LiveStatusMap = Record<string, LiveStatus>;

export interface DisplayNode extends NodeData {
  presence: NodePresence;
  online: boolean;
  cpu: number;
  ram: number;
  disk: number;
  load: number;
  load5: number;
  load15: number;
  net_in: number;
  net_out: number;
  net_total_up: number;
  net_total_down: number;
  uptime: number;
  process: number;
  connections: number;
  connections_udp: number;
  message?: string;
  updated_at_live?: string;
  gpu?: GpuLiveStatus;
}

export interface HistoryRecord {
  time: string;
  cpu: number;
  ram: number;
  disk: number;
  net_in: number;
  net_out: number;
  gpu?: number;
}

export interface GpuHistoryPoint {
  time: string;
  utilization: number;
  memory_used: number;
  memory_total: number;
  temperature: number | null;
}

export interface GpuDeviceHistory {
  device_index: number;
  device_name: string;
  records: GpuHistoryPoint[];
}

export interface LoadHistoryResponse {
  records: HistoryRecord[];
  has_gpu_data: boolean;
  gpu_devices: GpuDeviceHistory[];
}

export interface PingRecord {
  task_id: number;
  time: string;
  value: number;
}

export interface PingTask {
  id: number;
  name: string;
}

export type AdminPingProtocol = "icmp" | "tcp" | "http";

export interface AdminPingTask {
  id: number;
  name: string;
  target: string;
  type: AdminPingProtocol | string;
  interval: number;
  clients: string[];
  weight?: number;
  default_on?: boolean;
}

export interface AdminClientInfo {
  uuid: string;
  name: string;
  ipv4?: string;
  ipv6?: string;
  region?: string;
}

export interface PingHistoryResponse {
  records: PingRecord[];
  tasks: PingTask[];
}

export interface PingMetricTaskStats {
  entity_id: string;
  task_id: string;
  total: number;
  valid: number;
  loss: number;
  loss_approximate: boolean;
}

export interface PingMetricStatsResponse {
  stats: PingMetricTaskStats[];
}

export interface PingThresholds {
  /** Good latency upper bound (ms) */
  latencyGood: number;
  /** Warn latency upper bound (ms) */
  latencyWarn: number;
  /** High latency upper bound (ms) */
  latencyHigh: number;
  /** Good loss upper bound (%) */
  lossGood: number;
  /** Warn loss upper bound (%) */
  lossWarn: number;
}

export interface NodePingSlotOverride {
  /** Match by task id or exact task name */
  taskId?: number;
  taskName?: string;
  label?: string;
  color?: string;
  /** External city/country or "lat,lon" */
  targetGeo?: string;
  /** Target another monitored node in Komari (Node-to-Node transit link) */
  targetNodeUuid?: string;
}

export interface NodePingOverride {
  /** Up to 3 custom slots for this node */
  slots: NodePingSlotOverride[];
  /** Optional custom thresholds for this node */
  thresholds?: Partial<PingThresholds>;
}

export interface OrbitPingConfig {
  version: 1;
  windowHours: number;
  metricMode: PingMetricMode;
  thresholds: PingThresholds;
  /** Keyed by node uuid or exact node name */
  nodes: Record<string, NodePingOverride>;
}

export interface PingBucketBar {
  key: string;
  time: string;
  latency: number | null;
  loss: number | null;
  level: 0 | 1 | 2 | 3 | 4;
}

export interface ResolvedPingSlot {
  taskId: number;
  taskName: string;
  label: string;
  color: string;
  latencyMs: number | null;
  latestLatencyMs: number | null;
  avgLatencyMs: number | null;
  p95LatencyMs: number | null;
  lossPercent: number;
  healthLevel: 0 | 1 | 2 | 3 | 4;
  bars: PingBucketBar[];
  targetKind: "external" | "node";
  targetNodeUuid?: string;
  targetCoord: [number, number];
  targetLabel: string;
}

export interface NodePingBundle {
  uuid: string;
  availableTasks: PingTask[];
  slots: ResolvedPingSlot[];
  avgLatencyMs: number | null;
  avgLossPercent: number | null;
  loading: boolean;
}

export type Route =
  | { name: "home" }
  | { name: "instance"; uuid: string };
