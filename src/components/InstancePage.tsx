import { useEffect, useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ArrowLeft, SlidersHorizontal } from "lucide-react";
import { useApp } from "@/contexts/AppContext";
import { fetchLoadHistory, fetchPingHistory } from "@/lib/api";
import { formatPriceCycle, getDaysUntilExpired } from "@/lib/billing";
import { cn } from "@/lib/cn";
import {
  clampPercent,
  formatBytes,
  formatBytesPerSecond,
  formatShortTime,
  formatUptime,
  safeDiv,
} from "@/lib/format";
import {
  formatTemperature,
  getGpuFullLabel,
  getGpuMaxTemp,
  getGpuMemoryTotals,
  getTempColorClass,
  hasGpuDisplay,
} from "@/lib/gpu";
import { SLOT_PALETTE } from "@/lib/ping-config";
import { getRegionLabel } from "@/lib/region";
import type { LoadHistoryResponse, PingHistoryResponse } from "@/types/komari";
import { AnimatedNumber } from "./AnimatedNumber";
import { FlagBadge } from "./FlagBadge";
import { OsIcon } from "./OsIcon";

const fmtLoad2 = (v: number) => Math.max(0, v).toFixed(2);
const fmtPct1 = (v: number) => `${Math.max(0, v).toFixed(1)}%`;
const fmtInt = (v: number) => String(Math.max(0, Math.round(v)));
const fmtMsSpaced = (v: number) => `${Math.max(0, Math.round(v))} ms`;
const fmtMsTight = (v: number) => `${Math.max(0, Math.round(v))}ms`;
const fmtLoss1 = (v: number) => `${Math.max(0, v).toFixed(1)}%`;

const HOURS_OPTIONS = [1, 6, 12, 24] as const;

const EMPTY_LOAD_HISTORY: LoadHistoryResponse = {
  records: [],
  has_gpu_data: false,
  gpu_devices: [],
};

function getBarColorClass(percent: number): string {
  if (percent >= 85) return "bg-bad";
  if (percent >= 65) return "bg-warn";
  return "bg-ok";
}

function formatChartAxisTime(iso: string, spanHours: number): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "--:--";
  if (spanHours >= 24) {
    return `${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${formatShortTime(iso)}`;
  }
  return formatShortTime(iso);
}

export function InstancePage({
  uuid,
  onOpenPingConfig,
}: {
  uuid: string;
  onOpenPingConfig: (nodeUuid: string) => void;
}) {
  const {
    nodes,
    pingBundles,
    pingRefreshNonce,
    hasLocalPingOverride,
    isAdmin,
    goHome,
    resolvedTheme,
  } = useApp();
  const node = nodes.find((n) => n.uuid === uuid);
  const bundle = pingBundles[uuid];

  const [hours, setHours] = useState<number>(6);
  const [loadHistory, setLoadHistory] = useState<LoadHistoryResponse>(EMPTY_LOAD_HISTORY);
  const [selectedGpuIdx, setSelectedGpuIdx] = useState<number>(0);
  const [pingHistory, setPingHistory] = useState<PingHistoryResponse | null>(null);
  const [chartLoading, setChartLoading] = useState(true);

  const isDark = resolvedTheme === "dark";
  const gridStroke = isDark ? "rgba(255,255,255,0.07)" : "rgba(15,23,42,0.07)";
  const tickColor = isDark ? "#8b95a5" : "#5d6775";
  const tooltipStyle = {
    backgroundColor: isDark ? "rgba(13,16,22,0.95)" : "rgba(255,255,255,0.96)",
    borderColor: isDark ? "rgba(255,255,255,0.12)" : "rgba(15,23,42,0.12)",
    borderRadius: 12,
    fontSize: 12,
  };

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "auto" });
    setSelectedGpuIdx(0);
  }, [uuid]);

  useEffect(() => {
    let cancelled = false;
    setChartLoading(true);
    void Promise.all([
      fetchLoadHistory(uuid, hours).catch(() => EMPTY_LOAD_HISTORY),
      fetchPingHistory(uuid, hours).catch(() => ({ records: [], tasks: [] })),
    ]).then(([loadRes, pingRes]) => {
      if (cancelled) return;
      setLoadHistory(loadRes);
      setPingHistory(pingRes);
      setChartLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [uuid, hours, pingRefreshNonce]);

  const loadSeries = useMemo(() => {
    if (!node) return [];
    return [...loadHistory.records]
      .sort((a, b) => new Date(a.time).getTime() - new Date(b.time).getTime())
      .map((r) => ({
        time: formatChartAxisTime(r.time, hours),
        cpu: Number(r.cpu.toFixed(1)),
        ram: Number(safeDiv(r.ram, node.mem_total).toFixed(1)),
        netInMb: Number((r.net_in / (1024 * 1024)).toFixed(2)),
        netOutMb: Number((r.net_out / (1024 * 1024)).toFixed(2)),
        gpu: typeof r.gpu === "number" ? Number(r.gpu.toFixed(1)) : null,
      }));
  }, [loadHistory.records, node, hours]);

  const activeGpuHistory =
    loadHistory.gpu_devices[selectedGpuIdx] ?? loadHistory.gpu_devices[0] ?? null;

  const gpuDeviceSeries = useMemo(() => {
    if (!activeGpuHistory) return [];
    return activeGpuHistory.records.map((r) => ({
      time: formatChartAxisTime(r.time, hours),
      utilization: Number(r.utilization.toFixed(1)),
      memPct:
        r.memory_total > 0 ? Number(safeDiv(r.memory_used, r.memory_total).toFixed(1)) : null,
      temperature: r.temperature !== null ? Number(r.temperature.toFixed(1)) : null,
    }));
  }, [activeGpuHistory, hours]);

  const hasGpuTempSeries = useMemo(
    () => gpuDeviceSeries.some((p) => p.temperature !== null),
    [gpuDeviceSeries]
  );

  const hasGpuMemSeries = useMemo(
    () => gpuDeviceSeries.some((p) => p.memPct !== null),
    [gpuDeviceSeries]
  );

  const hasAggregateGpuSeries = useMemo(
    () => loadHistory.has_gpu_data && loadSeries.some((p) => p.gpu !== null),
    [loadHistory.has_gpu_data, loadSeries]
  );

  // Bucket by epoch minute (prevents 24h cross-midnight HH:mm collisions)
  const pingSeries = useMemo(() => {
    if (!pingHistory || !pingHistory.records.length) return [];
    const byMinute = new Map<
      number,
      { ts: number; time: string; [key: string]: number | string | null }
    >();

    for (const r of pingHistory.records) {
      const ts = new Date(r.time).getTime();
      if (!Number.isFinite(ts)) continue;
      const minuteBucket = Math.floor(ts / 60_000) * 60_000;
      const row = byMinute.get(minuteBucket) ?? {
        ts: minuteBucket,
        time: formatChartAxisTime(new Date(minuteBucket).toISOString(), hours),
      };
      row[`t_${r.task_id}`] = r.value >= 0 ? Number(r.value.toFixed(1)) : null;
      byMinute.set(minuteBucket, row);
    }

    return [...byMinute.values()].sort((a, b) => a.ts - b.ts);
  }, [pingHistory, hours]);

  if (!node) {
    return (
      <div className="orbit-glass rounded-2xl p-8 text-center">
        <p className="text-sm text-fg-muted">未找到该服务器节点</p>
        <button type="button" onClick={goHome} className="orbit-btn mt-4">
          <ArrowLeft className="size-4" />
          返回总览
        </button>
      </div>
    );
  }

  const daysLeft = getDaysUntilExpired(node.expired_at);
  const priceText = formatPriceCycle(node.price, node.billing_cycle, node.currency);
  const tasks = pingHistory?.tasks ?? [];
  const isOffline = node.presence === "offline";
  const showGpu = hasGpuDisplay(node);
  const gpu = node.gpu;
  const gpuDevices = gpu?.devices ?? [];
  const gpuMemTotals = getGpuMemoryTotals(gpu);
  const gpuMaxTemp = isOffline ? null : getGpuMaxTemp(gpu);

  return (
    <div className="orbit-view-enter space-y-4">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button type="button" onClick={goHome} className="orbit-btn px-3 py-1.5 text-xs">
            <ArrowLeft className="size-3.5" />
            返回
          </button>

          <div className="flex items-center gap-2.5">
            <FlagBadge region={node.region} className="h-4 w-6" />
            <OsIcon os={node.os} className="size-4.5" />
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-semibold tracking-tight">{node.name}</h1>
                <span
                  className={cn(
                    "orbit-pill",
                    node.presence === "online"
                      ? "text-ok"
                      : node.presence === "syncing"
                        ? "text-info"
                        : "text-bad"
                  )}
                >
                  {node.presence === "online"
                    ? "在线"
                    : node.presence === "syncing"
                      ? "同步中"
                      : "离线"}
                </span>
              </div>
              <p className="text-xs text-fg-muted">
                {getRegionLabel(node.region)} · {node.os} · {node.virtualization || "VM"} ·{" "}
                {node.arch}
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center rounded-lg bg-[var(--well)] p-0.5 text-xs">
            {HOURS_OPTIONS.map((h) => (
              <button
                key={h}
                type="button"
                onClick={() => setHours(h)}
                className={cn(
                  "rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors",
                  hours === h
                    ? "bg-[var(--surface-strong)] text-fg shadow-xs"
                    : "text-fg-muted hover:text-fg"
                )}
              >
                {h}h
              </button>
            ))}
          </div>

          {isAdmin ? (
            <button
              type="button"
              onClick={() => onOpenPingConfig(node.uuid)}
              className="orbit-btn px-3 py-1.5 text-xs"
            >
              <SlidersHorizontal className="size-3.5 text-[var(--accent)]" />
              Ping 配置
              {hasLocalPingOverride ? (
                <span className="size-1.5 rounded-full bg-warn" title="有未保存展示修改" />
              ) : null}
            </button>
          ) : null}
        </div>
      </div>

      {/* Hardware & Runtime Specs (borderless recessed wells) */}
      <section
        className={cn(
          "orbit-glass grid grid-cols-2 gap-3 rounded-2xl p-4",
          showGpu ? "sm:grid-cols-3 lg:grid-cols-5" : "sm:grid-cols-4"
        )}
      >
        <SpecBox
          label="处理器"
          value={node.cpu_name || `${node.cpu_cores} 核`}
          valueTitle={node.cpu_name || `${node.cpu_cores} 核`}
          sub={
            <>
              {node.cpu_cores} vCPU · 负载 <AnimatedNumber value={node.load} format={fmtLoad2} />,{" "}
              <AnimatedNumber value={node.load5} format={fmtLoad2} />,{" "}
              <AnimatedNumber value={node.load15} format={fmtLoad2} />
            </>
          }
        />
        <SpecBox
          label="内存 / 硬盘"
          value={`${formatBytes(node.mem_total)} / ${formatBytes(node.disk_total)}`}
          sub={
            <>
              当前已用{" "}
              <AnimatedNumber value={safeDiv(node.ram, node.mem_total)} format={fmtPct1} /> /{" "}
              <AnimatedNumber value={safeDiv(node.disk, node.disk_total)} format={fmtPct1} />
            </>
          }
        />
        <SpecBox
          label="实时速率"
          value={
            <>
              ↑ <AnimatedNumber value={node.net_out} format={formatBytesPerSecond} />
            </>
          }
          sub={
            <>
              ↓ <AnimatedNumber value={node.net_in} format={formatBytesPerSecond} /> · TCP{" "}
              <AnimatedNumber value={node.connections} format={fmtInt} />
            </>
          }
        />
        <SpecBox
          label="运行时长 / 账单"
          value={formatUptime(node.uptime)}
          sub={
            priceText
              ? `${priceText}${daysLeft !== null && daysLeft !== Infinity ? ` · 剩 ${daysLeft} 天` : ""}`
              : "未设置账单"
          }
        />
        {showGpu ? (
          <SpecBox
            label="GPU"
            value={getGpuFullLabel(node)}
            valueTitle={getGpuFullLabel(node)}
            sub={
              gpu && (gpu.count > 0 || gpuDevices.length > 0) ? (
                <>
                  占用{" "}
                  <AnimatedNumber
                    value={isOffline ? 0 : gpu.average_usage}
                    format={fmtPct1}
                  />
                  {gpuMemTotals.total > 0 ? (
                    <>
                      {" "}
                      · 显存{" "}
                      <AnimatedNumber
                        value={isOffline ? 0 : gpuMemTotals.used}
                        format={formatBytes}
                      />{" "}
                      / {formatBytes(gpuMemTotals.total)}
                    </>
                  ) : null}
                  {gpuMaxTemp !== null ? (
                    <>
                      {" "}
                      ·{" "}
                      <span className={getTempColorClass(gpuMaxTemp)}>
                        <AnimatedNumber value={gpuMaxTemp} format={formatTemperature} />
                      </span>
                    </>
                  ) : null}
                </>
              ) : (
                "未开启实时 GPU 监控"
              )
            }
          />
        ) : null}
      </section>

      {/* Per-GPU Live Devices */}
      {gpuDevices.length > 0 ? (
        <section className="orbit-glass rounded-2xl p-4 sm:p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">GPU 实时状态</h2>
            <span className="text-xs text-fg-muted">{gpuDevices.length} 张显卡</span>
          </div>
          <div
            className={cn(
              "grid grid-cols-1 gap-3",
              gpuDevices.length >= 2 && "md:grid-cols-2",
              gpuDevices.length >= 3 && "xl:grid-cols-3"
            )}
          >
            {gpuDevices.map((dev) => {
              const util = isOffline ? 0 : clampPercent(dev.utilization);
              const memPct =
                isOffline || dev.memory_total <= 0
                  ? 0
                  : safeDiv(dev.memory_used, dev.memory_total);
              const temp = isOffline ? null : dev.temperature;
              return (
                <div
                  key={dev.index}
                  className="orbit-well min-w-0 space-y-2.5 rounded-xl px-3.5 py-3 tabular-nums"
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-xs font-semibold text-fg" title={dev.name}>
                      <span className="mr-1.5 font-normal text-fg-subtle">#{dev.index}</span>
                      {dev.name}
                    </span>
                    {temp !== null ? (
                      <AnimatedNumber
                        value={temp}
                        format={formatTemperature}
                        className={cn("shrink-0 text-xs font-medium", getTempColorClass(temp))}
                      />
                    ) : null}
                  </div>

                  <div>
                    <div className="flex items-baseline justify-between text-[11px]">
                      <span className="text-fg-muted">核心利用率</span>
                      <AnimatedNumber value={util} format={fmtPct1} className="font-semibold text-fg" />
                    </div>
                    <div className="mt-1 h-[5px] w-full overflow-hidden rounded-full bg-[var(--track)]">
                      <div
                        className={cn("orbit-bar-fill h-full w-full rounded-full", getBarColorClass(util))}
                        style={{
                          transform: `translate3d(${-(100 - (util > 0 ? Math.max(3, util) : 0))}%, 0, 0)`,
                        }}
                      />
                    </div>
                  </div>

                  {dev.memory_total > 0 ? (
                    <div>
                      <div className="flex items-baseline justify-between gap-2 text-[11px]">
                        <span className="truncate text-fg-muted">
                          显存{" "}
                          <AnimatedNumber
                            value={isOffline ? 0 : dev.memory_used}
                            format={formatBytes}
                          />{" "}
                          / {formatBytes(dev.memory_total)}
                        </span>
                        <AnimatedNumber
                          value={memPct}
                          format={fmtPct1}
                          className="shrink-0 font-semibold text-fg"
                        />
                      </div>
                      <div className="mt-1 h-[5px] w-full overflow-hidden rounded-full bg-[var(--track)]">
                        <div
                          className={cn("orbit-bar-fill h-full w-full rounded-full", getBarColorClass(memPct))}
                          style={{
                            transform: `translate3d(${-(100 - (memPct > 0 ? Math.max(3, memPct) : 0))}%, 0, 0)`,
                          }}
                        />
                      </div>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* Active Ping Slots Summary (calm, dot-free cards) */}
      {bundle && bundle.slots.length > 0 ? (
        <section className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {bundle.slots.map((slot) => (
            <div key={slot.taskId} className="orbit-glass rounded-2xl p-4">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="truncate font-medium text-fg">
                  {slot.targetKind === "node" ? (
                    <span className="mr-1 text-info">↗</span>
                  ) : null}
                  {slot.label}
                  <span className="ml-1.5 font-normal text-fg-subtle">
                    → {slot.targetLabel}
                  </span>
                </span>
                <span
                  className={cn(
                    "shrink-0 tabular-nums transition-colors duration-400",
                    slot.lossPercent >= 5
                      ? "text-bad"
                      : slot.lossPercent > 1
                        ? "text-warn"
                        : "text-fg-muted"
                  )}
                >
                  丢包 <AnimatedNumber value={slot.lossPercent} format={fmtLoss1} />
                </span>
              </div>
              <div className="mt-2 flex items-baseline gap-3 tabular-nums">
                <AnimatedNumber
                  value={slot.latencyMs}
                  format={fmtMsSpaced}
                  className={cn(
                    "text-2xl font-semibold transition-colors duration-400",
                    `health-text-${slot.healthLevel}`
                  )}
                />
                <span className="text-[11px] text-fg-muted">
                  均值 <AnimatedNumber value={slot.avgLatencyMs} format={fmtMsTight} /> · P95{" "}
                  <AnimatedNumber value={slot.p95LatencyMs} format={fmtMsTight} />
                </span>
              </div>
            </div>
          ))}
        </section>
      ) : null}

      {/* Ping History Chart */}
      <section className="orbit-glass rounded-2xl p-4 sm:p-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold">Ping 延迟趋势（最近 {hours} 小时）</h2>
          <span className="text-xs text-fg-muted">{tasks.length} 个监控任务</span>
        </div>

        <div className="h-64 w-full">
          {chartLoading ? (
            <div className="flex h-full items-center justify-center text-xs text-fg-muted">
              加载监控曲线中...
            </div>
          ) : pingSeries.length > 0 ? (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={pingSeries} margin={{ top: 6, right: 12, left: -12, bottom: 0 }}>
                <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="time" tick={{ fill: tickColor, fontSize: 11 }} minTickGap={34} />
                <YAxis tick={{ fill: tickColor, fontSize: 11 }} unit="ms" />
                <Tooltip contentStyle={tooltipStyle} />
                {tasks.map((task, idx) => (
                  <Line
                    key={task.id}
                    type="monotone"
                    dataKey={`t_${task.id}`}
                    name={task.name}
                    stroke={SLOT_PALETTE[idx % SLOT_PALETTE.length]}
                    strokeWidth={1.7}
                    dot={false}
                    connectNulls
                    animationDuration={420}
                    animationEasing="ease-out"
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          ) : (
            <div className="flex h-full items-center justify-center text-xs text-fg-muted">
              该时间窗口内暂无 Ping 采样记录
            </div>
          )}
        </div>
      </section>

      {/* CPU/Memory + Network Throughput side-by-side on desktop */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="orbit-glass rounded-2xl p-4 sm:p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold">CPU 与内存占用（最近 {hours} 小时）</h2>
            <span className="text-xs text-fg-muted">单位：%</span>
          </div>

          <div className="h-56 w-full">
            {loadSeries.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={loadSeries} margin={{ top: 6, right: 12, left: -14, bottom: 0 }}>
                  <defs>
                    <linearGradient id="orbitCpuGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#2dd49f" stopOpacity={0.32} />
                      <stop offset="95%" stopColor="#2dd49f" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="orbitRamGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#60a5fa" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#60a5fa" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="time" tick={{ fill: tickColor, fontSize: 11 }} minTickGap={34} />
                  <YAxis domain={[0, 100]} tick={{ fill: tickColor, fontSize: 11 }} unit="%" />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Area type="monotone" dataKey="cpu" name="CPU %" stroke="#2dd49f" fill="url(#orbitCpuGrad)" strokeWidth={1.7} animationDuration={420} animationEasing="ease-out" />
                  <Area type="monotone" dataKey="ram" name="内存 %" stroke="#60a5fa" fill="url(#orbitRamGrad)" strokeWidth={1.7} animationDuration={420} animationEasing="ease-out" />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex h-full items-center justify-center text-xs text-fg-muted">
                暂无历史负载记录
              </div>
            )}
          </div>
        </section>

        <section className="orbit-glass rounded-2xl p-4 sm:p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold">网络速率趋势（最近 {hours} 小时）</h2>
            <span className="text-xs text-fg-muted">单位：MB/s</span>
          </div>

          <div className="h-56 w-full">
            {loadSeries.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={loadSeries} margin={{ top: 6, right: 12, left: -14, bottom: 0 }}>
                  <defs>
                    <linearGradient id="orbitOutGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#2dd49f" stopOpacity={0.3} />
                      <stop offset="95%" stopColor="#2dd49f" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="orbitInGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#60a5fa" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#60a5fa" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="time" tick={{ fill: tickColor, fontSize: 11 }} minTickGap={34} />
                  <YAxis tick={{ fill: tickColor, fontSize: 11 }} unit="M" />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Area type="monotone" dataKey="netOutMb" name="上传 MB/s" stroke="#2dd49f" fill="url(#orbitOutGrad)" strokeWidth={1.7} animationDuration={420} animationEasing="ease-out" />
                  <Area type="monotone" dataKey="netInMb" name="下载 MB/s" stroke="#60a5fa" fill="url(#orbitInGrad)" strokeWidth={1.7} animationDuration={420} animationEasing="ease-out" />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex h-full items-center justify-center text-xs text-fg-muted">
                暂无历史网络记录
              </div>
            )}
          </div>
        </section>
      </div>

      {/* GPU History Charts */}
      {gpuDeviceSeries.length > 0 ? (
        <div
          className={cn(
            "grid grid-cols-1 gap-4",
            hasGpuTempSeries && "lg:grid-cols-2"
          )}
        >
          <section className="orbit-glass rounded-2xl p-4 sm:p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold">
                  GPU 利用率{hasGpuMemSeries ? "与显存" : ""}（最近 {hours} 小时）
                </h2>
                {loadHistory.gpu_devices.length > 1 ? (
                  <div className="flex items-center rounded-lg bg-[var(--well)] p-0.5 text-[11px]">
                    {loadHistory.gpu_devices.map((dev, idx) => (
                      <button
                        key={dev.device_index}
                        type="button"
                        onClick={() => setSelectedGpuIdx(idx)}
                        title={dev.device_name}
                        className={cn(
                          "rounded-md px-2 py-0.5 font-medium transition-colors",
                          idx === (selectedGpuIdx < loadHistory.gpu_devices.length ? selectedGpuIdx : 0)
                            ? "bg-[var(--surface-strong)] text-fg shadow-xs"
                            : "text-fg-muted hover:text-fg"
                        )}
                      >
                        #{dev.device_index}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
              <span className="truncate text-xs text-fg-muted" title={activeGpuHistory?.device_name}>
                {activeGpuHistory?.device_name}
              </span>
            </div>

            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={gpuDeviceSeries} margin={{ top: 6, right: 12, left: -14, bottom: 0 }}>
                  <defs>
                    <linearGradient id="orbitGpuUtilGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#a78bfa" stopOpacity={0.32} />
                      <stop offset="95%" stopColor="#a78bfa" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="orbitGpuMemGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#38bdf8" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#38bdf8" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="time" tick={{ fill: tickColor, fontSize: 11 }} minTickGap={34} />
                  <YAxis domain={[0, 100]} tick={{ fill: tickColor, fontSize: 11 }} unit="%" />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Area
                    type="monotone"
                    dataKey="utilization"
                    name="GPU %"
                    stroke="#a78bfa"
                    fill="url(#orbitGpuUtilGrad)"
                    strokeWidth={1.7}
                    animationDuration={420}
                    animationEasing="ease-out"
                  />
                  {hasGpuMemSeries ? (
                    <Area
                      type="monotone"
                      dataKey="memPct"
                      name="显存 %"
                      stroke="#38bdf8"
                      fill="url(#orbitGpuMemGrad)"
                      strokeWidth={1.7}
                      connectNulls
                      animationDuration={420}
                      animationEasing="ease-out"
                    />
                  ) : null}
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </section>

          {hasGpuTempSeries ? (
            <section className="orbit-glass rounded-2xl p-4 sm:p-5">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">GPU 温度趋势（最近 {hours} 小时）</h2>
                <span className="text-xs text-fg-muted">单位：°C</span>
              </div>

              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={gpuDeviceSeries} margin={{ top: 6, right: 12, left: -14, bottom: 0 }}>
                    <defs>
                      <linearGradient id="orbitGpuTempGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#fb923c" stopOpacity={0.3} />
                        <stop offset="95%" stopColor="#fb923c" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="time" tick={{ fill: tickColor, fontSize: 11 }} minTickGap={34} />
                    <YAxis tick={{ fill: tickColor, fontSize: 11 }} unit="°" />
                    <Tooltip contentStyle={tooltipStyle} />
                    <Area
                      type="monotone"
                      dataKey="temperature"
                      name="温度 °C"
                      stroke="#fb923c"
                      fill="url(#orbitGpuTempGrad)"
                      strokeWidth={1.7}
                      connectNulls
                      animationDuration={420}
                      animationEasing="ease-out"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </section>
          ) : null}
        </div>
      ) : hasAggregateGpuSeries ? (
        <section className="orbit-glass rounded-2xl p-4 sm:p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold">GPU 平均利用率（最近 {hours} 小时）</h2>
            <span className="text-xs text-fg-muted">单位：%</span>
          </div>

          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={loadSeries} margin={{ top: 6, right: 12, left: -14, bottom: 0 }}>
                <defs>
                  <linearGradient id="orbitGpuAvgGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#a78bfa" stopOpacity={0.32} />
                    <stop offset="95%" stopColor="#a78bfa" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="time" tick={{ fill: tickColor, fontSize: 11 }} minTickGap={34} />
                <YAxis domain={[0, 100]} tick={{ fill: tickColor, fontSize: 11 }} unit="%" />
                <Tooltip contentStyle={tooltipStyle} />
                <Area
                  type="monotone"
                  dataKey="gpu"
                  name="GPU %"
                  stroke="#a78bfa"
                  fill="url(#orbitGpuAvgGrad)"
                  strokeWidth={1.7}
                  connectNulls
                  animationDuration={420}
                  animationEasing="ease-out"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>
      ) : null}
    </div>
  );
}

function SpecBox({
  label,
  value,
  valueTitle,
  sub,
}: {
  label: string;
  value: React.ReactNode;
  valueTitle?: string;
  sub: React.ReactNode;
}) {
  return (
    <div className="orbit-well min-w-0 rounded-xl px-3.5 py-2.5">
      <div className="text-[11px] text-fg-muted">{label}</div>
      <div
        className="mt-1 truncate text-sm font-semibold tabular-nums"
        title={valueTitle ?? (typeof value === "string" ? value : undefined)}
      >
        {value}
      </div>
      <div
        className="mt-0.5 truncate text-[11px] text-fg-subtle tabular-nums"
        title={typeof sub === "string" ? sub : undefined}
      >
        {sub}
      </div>
    </div>
  );
}
