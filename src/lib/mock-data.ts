import type {
  AdminClientInfo,
  AdminPingProtocol,
  AdminPingTask,
  GpuDeviceHistory,
  GpuLiveStatus,
  HistoryRecord,
  LiveStatusMap,
  LoadHistoryResponse,
  MetricDefinition,
  NodeData,
  PingHistoryResponse,
  PingMetricStatsResponse,
  PingRecord,
  PingTask,
  PublicInfo,
} from "@/types/komari";

const GiB = 1024 ** 3;
const TiB = 1024 ** 4;
const now = Date.now();
const daysFromNow = (d: number) => new Date(now + d * 86_400_000).toISOString();

export const MOCK_PUBLIC_INFO: PublicInfo = {
  sitename: "Komari Orbit",
  description: "Global Edge Telemetry & Ping Topology",
  theme_settings: {
    defaultAppearance: "dark",
    enableBlur: true,
    assetCurrency: "CNY",
    showGlobe: true,
    globeAutoRotate: true,
    globeDefaultHub: "上海",
    pingWindowHours: 1,
    pingMetricMode: "latest",
    showStatsBar: true,
    showAssets: true,
  },
};

export const MOCK_METRIC_DEFINITIONS: MetricDefinition[] = [
  { name: "cpu.usage", retention_days: 30 },
  { name: "memory.used", retention_days: 30 },
  { name: "disk.used", retention_days: 30 },
  { name: "net.in.rate", retention_days: 30 },
  { name: "net.out.rate", retention_days: 30 },
  { name: "ping.latency_ms", retention_days: 7 },
];

export const MOCK_NODES: NodeData[] = [
  {
    uuid: "mock-hk-01",
    name: "HK-TKO-CN2",
    cpu_name: "AMD EPYC 7763",
    virtualization: "KVM",
    arch: "amd64",
    cpu_cores: 2,
    os: "Debian 12",
    kernel_version: "6.1.0-25",
    gpu_name: "",
    region: "🇭🇰",
    mem_total: 2 * GiB,
    disk_total: 40 * GiB,
    weight: 1,
    price: 36,
    billing_cycle: 30,
    currency: "CNY",
    expired_at: daysFromNow(18),
    group: "亚太精品",
    tags: "CN2 GIA;三网直连",
    traffic_limit: 1 * TiB,
    traffic_limit_type: "max",
    updated_at: new Date().toISOString(),
  },
  {
    uuid: "mock-jp-01",
    name: "JP-Tokyo-IIJ",
    cpu_name: "AMD EPYC 9654",
    virtualization: "KVM",
    arch: "amd64",
    cpu_cores: 4,
    os: "Ubuntu 24.04",
    kernel_version: "6.8.0-45",
    gpu_name: "NVIDIA GeForce RTX 4090",
    region: "🇯🇵",
    mem_total: 4 * GiB,
    disk_total: 60 * GiB,
    weight: 2,
    price: 9.9,
    billing_cycle: 30,
    currency: "USD",
    expired_at: daysFromNow(24),
    group: "亚太精品",
    tags: "IIJ;解锁流媒体",
    traffic_limit: 2 * TiB,
    traffic_limit_type: "sum",
    updated_at: new Date().toISOString(),
  },
  {
    uuid: "mock-sg-01",
    name: "SG-Equinix-01",
    cpu_name: "Intel Xeon Gold 6338",
    virtualization: "KVM",
    arch: "amd64",
    cpu_cores: 2,
    os: "Debian 12",
    kernel_version: "6.1.0-22",
    gpu_name: "NVIDIA L40S",
    region: "🇸🇬",
    mem_total: 4 * GiB,
    disk_total: 80 * GiB,
    weight: 3,
    price: 49,
    billing_cycle: 365,
    currency: "USD",
    expired_at: daysFromNow(142),
    group: "亚太精品",
    tags: "新加坡;落地",
    traffic_limit: 4 * TiB,
    traffic_limit_type: "max",
    updated_at: new Date().toISOString(),
  },
  {
    uuid: "mock-us-lax",
    name: "US-LAX-9929",
    cpu_name: "AMD Ryzen 9 7950X",
    virtualization: "KVM",
    arch: "amd64",
    cpu_cores: 4,
    os: "Ubuntu 24.04",
    kernel_version: "6.8.0-41",
    gpu_name: "",
    region: "🇺🇸",
    mem_total: 8 * GiB,
    disk_total: 120 * GiB,
    weight: 4,
    price: 58,
    billing_cycle: 365,
    currency: "USD",
    expired_at: daysFromNow(6),
    group: "美西优化",
    tags: "AS9929;CMIN2",
    traffic_limit: 3 * TiB,
    traffic_limit_type: "sum",
    updated_at: new Date().toISOString(),
  },
  {
    uuid: "mock-de-fra",
    name: "DE-Frankfurt-Core",
    cpu_name: "AMD EPYC 7502P",
    virtualization: "KVM",
    arch: "amd64",
    cpu_cores: 4,
    os: "AlmaLinux 9",
    kernel_version: "5.14.0-427",
    gpu_name: "",
    region: "🇩🇪",
    mem_total: 8 * GiB,
    disk_total: 160 * GiB,
    weight: 5,
    price: 4.5,
    billing_cycle: 30,
    currency: "EUR",
    expired_at: daysFromNow(85),
    group: "欧洲骨干",
    tags: "DE-CIX;大盘",
    traffic_limit: 20 * TiB,
    traffic_limit_type: "out" as "up",
    updated_at: new Date().toISOString(),
  },
  {
    uuid: "mock-uk-lon",
    name: "UK-London-Edge",
    cpu_name: "Intel Xeon Platinum 8358",
    virtualization: "KVM",
    arch: "amd64",
    cpu_cores: 2,
    os: "Debian 12",
    kernel_version: "6.1.0-25",
    gpu_name: "",
    region: "🇬🇧",
    mem_total: 2 * GiB,
    disk_total: 40 * GiB,
    weight: 6,
    price: 22,
    billing_cycle: 365,
    currency: "GBP",
    expired_at: daysFromNow(210),
    group: "欧洲骨干",
    tags: "原生IP",
    traffic_limit: 2 * TiB,
    traffic_limit_type: "max",
    updated_at: new Date().toISOString(),
  },
  {
    uuid: "mock-us-nyc",
    name: "US-NYC-Backup",
    cpu_name: "Intel Xeon E5-2699",
    virtualization: "KVM",
    arch: "amd64",
    cpu_cores: 2,
    os: "Ubuntu 22.04",
    kernel_version: "5.15.0-112",
    gpu_name: "",
    region: "🇺🇸",
    mem_total: 2 * GiB,
    disk_total: 50 * GiB,
    weight: 7,
    price: 15,
    billing_cycle: 365,
    currency: "USD",
    expired_at: daysFromNow(45),
    group: "美东节点",
    tags: "备用",
    traffic_limit: 1 * TiB,
    traffic_limit_type: "max",
    updated_at: new Date(now - 3600_000).toISOString(),
  },
];

const MOCK_TASKS_BY_NODE: Record<
  string,
  Array<{ id: number; name: string; baseMs: number; jitter: number; lossRate: number }>
> = {
  "mock-hk-01": [
    { id: 101, name: "香港 HKIX", baseMs: 2, jitter: 1, lossRate: 0 },
    { id: 102, name: "广州移动", baseMs: 14, jitter: 3, lossRate: 0.001 },
    { id: 103, name: "深圳电信", baseMs: 11, jitter: 2, lossRate: 0.002 },
    { id: 104, name: "上海电信", baseMs: 28, jitter: 4, lossRate: 0.004 },
    { id: 105, name: "北京联通", baseMs: 42, jitter: 5, lossRate: 0.005 },
  ],
  "mock-jp-01": [
    { id: 201, name: "上海电信", baseMs: 56, jitter: 8, lossRate: 0.008 },
    { id: 202, name: "北京联通", baseMs: 68, jitter: 7, lossRate: 0.004 },
    { id: 203, name: "广州移动", baseMs: 74, jitter: 9, lossRate: 0.012 },
    { id: 204, name: "新加坡 SG", baseMs: 72, jitter: 4, lossRate: 0 },
  ],
  "mock-sg-01": [
    { id: 301, name: "广州移动", baseMs: 45, jitter: 6, lossRate: 0.006 },
    { id: 302, name: "→ HK-TKO-CN2", baseMs: 34, jitter: 3, lossRate: 0 },
    { id: 303, name: "→ JP-Tokyo-IIJ", baseMs: 69, jitter: 4, lossRate: 0.002 },
    { id: 304, name: "→ DE-Frankfurt-Core", baseMs: 164, jitter: 10, lossRate: 0.003 },
  ],
  "mock-us-lax": [
    { id: 401, name: "上海电信", baseMs: 142, jitter: 11, lossRate: 0.012 },
    { id: 402, name: "北京联通", baseMs: 156, jitter: 14, lossRate: 0.018 },
    { id: 403, name: "广州移动", baseMs: 168, jitter: 15, lossRate: 0.024 },
    { id: 404, name: "Cloudflare 1.1.1.1", baseMs: 12, jitter: 2, lossRate: 0 },
  ],
  "mock-de-fra": [
    { id: 501, name: "伦敦 London", baseMs: 14, jitter: 2, lossRate: 0 },
    { id: 502, name: "北京联通", baseMs: 188, jitter: 16, lossRate: 0.028 },
    { id: 503, name: "纽约 NYC", baseMs: 88, jitter: 6, lossRate: 0.004 },
    { id: 504, name: "上海电信", baseMs: 235, jitter: 24, lossRate: 0.068 },
  ],
  "mock-uk-lon": [
    { id: 601, name: "法兰克福 FRA", baseMs: 15, jitter: 2, lossRate: 0 },
    { id: 602, name: "纽约 NYC", baseMs: 74, jitter: 5, lossRate: 0.002 },
    { id: 603, name: "上海电信", baseMs: 252, jitter: 22, lossRate: 0.082 },
  ],
  "mock-us-nyc": [
    { id: 701, name: "洛杉矶 LAX", baseMs: 65, jitter: 4, lossRate: 0 },
    { id: 702, name: "伦敦 London", baseMs: 74, jitter: 5, lossRate: 0.01 },
  ],
};

function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

let tick = 0;

export function createMockLiveMap(): LiveStatusMap {
  tick += 1;
  const map: LiveStatusMap = {};

  MOCK_NODES.forEach((node, idx) => {
    const isOffline = node.uuid === "mock-us-nyc";
    const wave = Math.sin(tick * 0.4 + idx * 1.3);
    const cpu = isOffline ? 0 : Math.max(4, Math.min(92, 18 + idx * 9 + wave * 12));
    const ramRatio = isOffline ? 0 : Math.min(0.86, 0.34 + idx * 0.07 + wave * 0.03);
    const diskRatio = Math.min(0.82, 0.28 + idx * 0.08);
    const netIn = isOffline ? 0 : Math.max(120_000, (1.8 + idx * 1.4 + wave) * 1024 * 1024);
    const netOut = isOffline ? 0 : Math.max(250_000, (3.2 + idx * 2.1 - wave) * 1024 * 1024);

    let gpu: GpuLiveStatus | undefined;
    if (!isOffline && node.uuid === "mock-jp-01") {
      const util = Math.max(8, Math.min(96, 62 + wave * 18));
      const total = 24 * GiB;
      const used = Math.round(total * Math.min(0.92, 0.54 + wave * 0.08));
      gpu = {
        count: 1,
        average_usage: Number(util.toFixed(1)),
        devices: [
          {
            index: 0,
            name: "NVIDIA GeForce RTX 4090",
            utilization: Number(util.toFixed(1)),
            memory_used: used,
            memory_total: total,
            temperature: Number((58.4 + wave * 6.2).toFixed(1)),
          },
        ],
      };
    } else if (!isOffline && node.uuid === "mock-sg-01") {
      const u0 = Math.max(12, Math.min(98, 76 + wave * 11));
      const u1 = Math.max(10, Math.min(95, 48 - wave * 14));
      const total = 48 * GiB;
      gpu = {
        count: 2,
        average_usage: Number(((u0 + u1) / 2).toFixed(1)),
        devices: [
          {
            index: 0,
            name: "NVIDIA L40S",
            utilization: Number(u0.toFixed(1)),
            memory_used: Math.round(total * (0.68 + wave * 0.05)),
            memory_total: total,
            temperature: Number((66.2 + wave * 4.5).toFixed(1)),
          },
          {
            index: 1,
            name: "NVIDIA L40S",
            utilization: Number(u1.toFixed(1)),
            memory_used: Math.round(total * (0.36 - wave * 0.04)),
            memory_total: total,
            temperature: Number((52.8 - wave * 3.1).toFixed(1)),
          },
        ],
      };
    }

    map[node.uuid] = {
      time: new Date().toISOString(),
      cpu,
      ram: Math.round(node.mem_total * ramRatio),
      disk: Math.round(node.disk_total * diskRatio),
      load: Number((cpu / 40).toFixed(2)),
      load5: Number((cpu / 44).toFixed(2)),
      load15: Number((cpu / 48).toFixed(2)),
      net_in: Math.round(netIn),
      net_out: Math.round(netOut),
      net_total_up: Math.round(node.traffic_limit * (0.18 + idx * 0.09)),
      net_total_down: Math.round(node.traffic_limit * (0.14 + idx * 0.07)),
      uptime: isOffline ? 0 : (14 + idx * 19) * 86400 + tick * 2,
      process: isOffline ? 0 : 92 + idx * 14,
      connections: isOffline ? 0 : 120 + idx * 45 + Math.round(wave * 20),
      connections_udp: isOffline ? 0 : 18 + idx * 6,
      online: !isOffline,
      message: node.uuid === "mock-us-lax" ? "流量使用接近阈值" : "",
      ...(gpu ? { gpu } : {}),
    };
  });

  return map;
}

export function createMockPingHistory(
  uuid: string,
  hours = 1
): { history: PingHistoryResponse; stats: PingMetricStatsResponse } {
  const defs = MOCK_TASKS_BY_NODE[uuid] ?? MOCK_TASKS_BY_NODE["mock-hk-01"];
  const tasks: PingTask[] = defs.map((d) => ({ id: d.id, name: d.name }));
  const records: PingRecord[] = [];
  const stats = [];

  const pointsPerTask = Math.min(180, Math.max(36, hours * 36));
  const stepMs = (hours * 3600_000) / pointsPerTask;
  const end = Date.now();

  for (const def of defs) {
    const rand = seededRandom(def.id * 97 + hours * 13);
    let validCount = 0;
    for (let i = 0; i < pointsPerTask; i++) {
      const ts = new Date(end - (pointsPerTask - 1 - i) * stepMs).toISOString();
      const lost = rand() < def.lossRate;
      if (lost) {
        records.push({ task_id: def.id, time: ts, value: -1 });
      } else {
        validCount += 1;
        const drift = Math.sin(i * 0.25) * def.jitter * 0.6;
        const spike = rand() > 0.94 ? def.jitter * 1.8 : 0;
        const ms = Math.max(1, def.baseMs + drift + (rand() - 0.5) * def.jitter + spike);
        records.push({ task_id: def.id, time: ts, value: Number(ms.toFixed(1)) });
      }
    }
    stats.push({
      entity_id: uuid,
      task_id: String(def.id),
      total: pointsPerTask,
      valid: validCount,
      loss: Number((((pointsPerTask - validCount) / pointsPerTask) * 100).toFixed(2)),
      loss_approximate: false,
    });
  }

  return {
    history: { tasks, records },
    stats: { stats },
  };
}

export function createMockLoadHistory(uuid: string, hours = 24): LoadHistoryResponse {
  const node = MOCK_NODES.find((n) => n.uuid === uuid) ?? MOCK_NODES[0];
  const rand = seededRandom(node.weight * 313 + hours * 17);
  const count = Math.min(144, Math.max(36, hours * 6));
  const stepMs = (hours * 3600_000) / count;
  const end = Date.now();
  const out: HistoryRecord[] = [];

  const gpuSpecs =
    node.uuid === "mock-jp-01"
      ? [{ index: 0, name: "NVIDIA GeForce RTX 4090", total: 24 * GiB, base: 58 }]
      : node.uuid === "mock-sg-01"
        ? [
            { index: 0, name: "NVIDIA L40S", total: 48 * GiB, base: 72 },
            { index: 1, name: "NVIDIA L40S", total: 48 * GiB, base: 44 },
          ]
        : [];
  const gpuDevices: GpuDeviceHistory[] = gpuSpecs.map((s) => ({
    device_index: s.index,
    device_name: s.name,
    records: [],
  }));

  for (let i = 0; i < count; i++) {
    const time = new Date(end - (count - 1 - i) * stepMs).toISOString();
    const wave = Math.sin(i * 0.18) * 14;
    const cpu = Math.max(3, Math.min(95, 24 + node.weight * 5 + wave + (rand() - 0.5) * 12));
    const ram = Math.round(node.mem_total * Math.min(0.9, 0.38 + node.weight * 0.04 + (rand() - 0.5) * 0.08));
    const disk = Math.round(node.disk_total * Math.min(0.85, 0.3 + node.weight * 0.06));

    let avgGpu: number | undefined;
    if (gpuSpecs.length > 0) {
      let sum = 0;
      gpuSpecs.forEach((spec, sIdx) => {
        const gWave = Math.sin(i * 0.15 + sIdx * 1.6) * 18;
        const util = Math.max(4, Math.min(98, spec.base + gWave + (rand() - 0.5) * 10));
        const memRatio = Math.max(0.15, Math.min(0.94, spec.base / 100 + gWave / 180));
        const temp = Math.max(32, Math.min(89, 38 + util * 0.42 + (rand() - 0.5) * 2.5));
        sum += util;
        gpuDevices[sIdx].records.push({
          time,
          utilization: Number(util.toFixed(1)),
          memory_used: Math.round(spec.total * memRatio),
          memory_total: spec.total,
          temperature: Number(temp.toFixed(1)),
        });
      });
      avgGpu = Number((sum / gpuSpecs.length).toFixed(1));
    }

    out.push({
      time,
      cpu: Number(cpu.toFixed(1)),
      ram,
      disk,
      net_in: Math.round((1.5 + rand() * 5) * 1024 * 1024),
      net_out: Math.round((2.2 + rand() * 7) * 1024 * 1024),
      ...(avgGpu !== undefined ? { gpu: avgGpu } : {}),
    });
  }
  return {
    records: out,
    has_gpu_data: gpuDevices.length > 0,
    gpu_devices: gpuDevices,
  };
}

const MOCK_CLIENT_IPS: Record<string, { ipv4: string; ipv6?: string }> = {
  "mock-hk-01": { ipv4: "45.134.212.18", ipv6: "2400:8902::f03c:93ff:fe11:2201" },
  "mock-jp-01": { ipv4: "103.152.220.44", ipv6: "2400:8902::f03c:93ff:fe11:2202" },
  "mock-sg-01": { ipv4: "172.104.188.91", ipv6: "2400:8902::f03c:93ff:fe11:2203" },
  "mock-us-lax": { ipv4: "154.17.24.83", ipv6: "2605:6400:20::18a4" },
  "mock-de-fra": { ipv4: "185.220.101.62", ipv6: "2a01:4f8:c010::42" },
  "mock-uk-lon": { ipv4: "194.36.144.27" },
  "mock-us-nyc": { ipv4: "104.244.72.115" },
};

let mockNextTaskId = 900;
const mockAdminTasks: AdminPingTask[] = Object.entries(MOCK_TASKS_BY_NODE).flatMap(
  ([uuid, defs]) =>
    defs.map((d) => ({
      id: d.id,
      name: d.name,
      target:
        d.name.includes("Cloudflare")
          ? "1.1.1.1"
          : d.name.includes("HK-TKO-CN2")
            ? MOCK_CLIENT_IPS["mock-hk-01"].ipv4
            : d.name.includes("JP-Tokyo-IIJ")
              ? MOCK_CLIENT_IPS["mock-jp-01"].ipv4
              : `probe-${d.id}.example.net`,
      type: "icmp",
      interval: 60,
      clients: [uuid],
    }))
);

export function getMockAdminClients(): AdminClientInfo[] {
  return MOCK_NODES.map((n) => ({
    uuid: n.uuid,
    name: n.name,
    region: n.region,
    ipv4: MOCK_CLIENT_IPS[n.uuid]?.ipv4,
    ipv6: MOCK_CLIENT_IPS[n.uuid]?.ipv6,
  }));
}

export function getMockAdminPingTasks(): AdminPingTask[] {
  return mockAdminTasks.map((t) => ({ ...t, clients: [...t.clients] }));
}

export function addMockAdminPingTask(payload: {
  name: string;
  target: string;
  type: AdminPingProtocol;
  interval: number;
  clients: string[];
}): { task_id: number } {
  const id = ++mockNextTaskId;
  const created: AdminPingTask = {
    id,
    name: payload.name,
    target: payload.target,
    type: payload.type,
    interval: payload.interval,
    clients: [...payload.clients],
  };
  mockAdminTasks.push(created);

  for (const uuid of payload.clients) {
    const list = MOCK_TASKS_BY_NODE[uuid] ?? (MOCK_TASKS_BY_NODE[uuid] = []);
    list.push({
      id,
      name: payload.name,
      baseMs: 28 + (id % 95),
      jitter: 4,
      lossRate: 0.004,
    });
  }
  return { task_id: id };
}

export function editMockAdminPingTask(updated: AdminPingTask): void {
  const idx = mockAdminTasks.findIndex((t) => t.id === updated.id);
  if (idx >= 0) {
    mockAdminTasks[idx] = { ...updated, clients: [...updated.clients] };
  }
  for (const uuid of updated.clients) {
    const list = MOCK_TASKS_BY_NODE[uuid] ?? (MOCK_TASKS_BY_NODE[uuid] = []);
    if (!list.some((d) => d.id === updated.id)) {
      list.push({
        id: updated.id,
        name: updated.name,
        baseMs: 36 + (updated.id % 80),
        jitter: 5,
        lossRate: 0.005,
      });
    }
  }
}
