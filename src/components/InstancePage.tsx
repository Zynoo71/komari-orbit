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
  formatBytes,
  formatBytesPerSecond,
  formatShortTime,
  formatUptime,
  safeDiv,
} from "@/lib/format";
import { SLOT_PALETTE } from "@/lib/ping-config";
import { getRegionEmoji, getRegionLabel } from "@/lib/region";
import type { HistoryRecord, PingHistoryResponse } from "@/types/komari";

const HOURS_OPTIONS = [1, 6, 12, 24] as const;

export function InstancePage({
  uuid,
  onOpenPingConfig,
}: {
  uuid: string;
  onOpenPingConfig: (nodeUuid: string) => void;
}) {
  const { nodes, pingBundles, goHome, resolvedTheme } = useApp();
  const node = nodes.find((n) => n.uuid === uuid);
  const bundle = pingBundles[uuid];

  const [hours, setHours] = useState<number>(6);
  const [loadRecords, setLoadRecords] = useState<HistoryRecord[]>([]);
  const [pingHistory, setPingHistory] = useState<PingHistoryResponse | null>(null);
  const [chartLoading, setChartLoading] = useState(true);

  const isDark = resolvedTheme === "dark";
  const gridStroke = isDark ? "rgba(148,163,184,0.12)" : "rgba(15,23,42,0.08)";
  const tickColor = isDark ? "#8c9db5" : "#5b697c";

  useEffect(() => {
    let cancelled = false;
    setChartLoading(true);
    void Promise.all([
      fetchLoadHistory(uuid, hours).catch(() => ({ records: [] })),
      fetchPingHistory(uuid, hours).catch(() => ({ records: [], tasks: [] })),
    ]).then(([loadRes, pingRes]) => {
      if (cancelled) return;
      setLoadRecords(loadRes.records);
      setPingHistory(pingRes);
      setChartLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [uuid, hours]);

  const loadSeries = useMemo(() => {
    if (!node) return [];
    return loadRecords.map((r) => ({
      time: formatShortTime(r.time),
      cpu: Number(r.cpu.toFixed(1)),
      ram: Number(safeDiv(r.ram, node.mem_total).toFixed(1)),
      netInMb: Number((r.net_in / (1024 * 1024)).toFixed(2)),
      netOutMb: Number((r.net_out / (1024 * 1024)).toFixed(2)),
    }));
  }, [loadRecords, node]);

  const pingSeries = useMemo(() => {
    if (!pingHistory || !pingHistory.records.length) return [];
    // Group samples into minute buckets for clean multi-line rendering
    const byBucket = new Map<string, Record<string, number | string | null>>();
    for (const r of pingHistory.records) {
      const label = formatShortTime(r.time);
      const row = byBucket.get(label) ?? { time: label };
      row[`t_${r.task_id}`] = r.value >= 0 ? Number(r.value.toFixed(1)) : null;
      byBucket.set(label, row);
    }
    return [...byBucket.values()];
  }, [pingHistory]);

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

  return (
    <div className="space-y-4">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button type="button" onClick={goHome} className="orbit-btn px-3 py-1.5 text-xs">
            <ArrowLeft className="size-3.5" />
            返回
          </button>

          <div className="flex items-center gap-2">
            <span className="text-xl">{getRegionEmoji(node.region)}</span>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-semibold tracking-tight">{node.name}</h1>
                <span
                  className={cn(
                    "orbit-chip",
                    node.presence === "online"
                      ? "border-ok/30 text-ok"
                      : node.presence === "syncing"
                        ? "border-info/30 text-info"
                        : "border-bad/30 text-bad"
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
          <div className="flex items-center rounded-xl border border-[var(--border)] bg-[var(--surface)] p-0.5 text-xs">
            {HOURS_OPTIONS.map((h) => (
              <button
                key={h}
                type="button"
                onClick={() => setHours(h)}
                className={cn(
                  "rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors",
                  hours === h
                    ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                    : "text-fg-muted hover:text-fg"
                )}
              >
                {h}h
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => onOpenPingConfig(node.uuid)}
            className="orbit-btn px-3 py-1.5 text-xs"
          >
            <SlidersHorizontal className="size-3.5 text-[var(--accent)]" />
            定制该机 Ping
          </button>
        </div>
      </div>

      {/* Hardware & Runtime Specs */}
      <section className="orbit-glass grid grid-cols-2 gap-3 rounded-2xl p-4 sm:grid-cols-4">
        <SpecBox label="处理器" value={node.cpu_name || `${node.cpu_cores} 核`} sub={`${node.cpu_cores} vCPU · 负载 ${node.load.toFixed(2)}`} />
        <SpecBox label="内存 / 硬盘" value={`${formatBytes(node.mem_total)} / ${formatBytes(node.disk_total)}`} sub={`当前已用 ${safeDiv(node.ram, node.mem_total).toFixed(0)}% / ${safeDiv(node.disk, node.disk_total).toFixed(0)}%`} />
        <SpecBox label="实时速率" value={`↑ ${formatBytesPerSecond(node.net_out)}`} sub={`↓ ${formatBytesPerSecond(node.net_in)} · TCP ${node.connections}`} />
        <SpecBox
          label="运行时长 / 账单"
          value={formatUptime(node.uptime)}
          sub={
            priceText
              ? `${priceText}${daysLeft !== null && daysLeft !== Infinity ? ` · 剩 ${daysLeft} 天` : ""}`
              : "未设置账单"
          }
        />
      </section>

      {/* Active 3 Ping Slots Summary */}
      {bundle && bundle.slots.length > 0 ? (
        <section className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {bundle.slots.map((slot) => (
            <div key={slot.taskId} className="orbit-glass rounded-2xl p-4">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <i
                    className="size-2.5 rounded-full"
                    style={{ backgroundColor: slot.color }}
                  />
                  {slot.label}
                  <span className="text-fg-subtle">→ {slot.targetLabel}</span>
                </span>
                <span className="text-fg-muted tabular-nums">
                  丢包 {slot.lossPercent.toFixed(1)}%
                </span>
              </div>
              <div className="mt-2 flex items-baseline gap-3 tabular-nums">
                <span className={cn("text-2xl font-semibold", `health-text-${slot.healthLevel}`)}>
                  {slot.latencyMs !== null ? `${Math.round(slot.latencyMs)} ms` : "-"}
                </span>
                <span className="text-[11px] text-fg-muted">
                  均值 {slot.avgLatencyMs !== null ? `${Math.round(slot.avgLatencyMs)}ms` : "-"} · P95{" "}
                  {slot.p95LatencyMs !== null ? `${Math.round(slot.p95LatencyMs)}ms` : "-"}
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
                <XAxis dataKey="time" tick={{ fill: tickColor, fontSize: 11 }} minTickGap={28} />
                <YAxis tick={{ fill: tickColor, fontSize: 11 }} unit="ms" />
                <Tooltip
                  contentStyle={{
                    backgroundColor: isDark ? "rgba(13,19,30,0.94)" : "rgba(255,255,255,0.95)",
                    borderColor: isDark ? "rgba(148,179,214,0.2)" : "rgba(15,23,42,0.12)",
                    borderRadius: 12,
                    fontSize: 12,
                  }}
                />
                {tasks.map((task, idx) => (
                  <Line
                    key={task.id}
                    type="monotone"
                    dataKey={`t_${task.id}`}
                    name={task.name}
                    stroke={SLOT_PALETTE[idx % SLOT_PALETTE.length]}
                    strokeWidth={1.8}
                    dot={false}
                    connectNulls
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

      {/* CPU & Memory History Chart */}
      <section className="orbit-glass rounded-2xl p-4 sm:p-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold">CPU 与内存占用（最近 {hours} 小时）</h2>
          <span className="text-xs text-fg-muted">单位：%</span>
        </div>

        <div className="h-56 w-full">
          {loadSeries.length > 0 ? (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={loadSeries} margin={{ top: 6, right: 12, left: -12, bottom: 0 }}>
                <defs>
                  <linearGradient id="orbitCpuGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#38bdf8" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#38bdf8" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="orbitRamGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#34d399" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="#34d399" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="time" tick={{ fill: tickColor, fontSize: 11 }} minTickGap={28} />
                <YAxis domain={[0, 100]} tick={{ fill: tickColor, fontSize: 11 }} unit="%" />
                <Tooltip
                  contentStyle={{
                    backgroundColor: isDark ? "rgba(13,19,30,0.94)" : "rgba(255,255,255,0.95)",
                    borderColor: isDark ? "rgba(148,179,214,0.2)" : "rgba(15,23,42,0.12)",
                    borderRadius: 12,
                    fontSize: 12,
                  }}
                />
                <Area type="monotone" dataKey="cpu" name="CPU %" stroke="#38bdf8" fill="url(#orbitCpuGrad)" strokeWidth={1.8} />
                <Area type="monotone" dataKey="ram" name="内存 %" stroke="#34d399" fill="url(#orbitRamGrad)" strokeWidth={1.8} />
              </AreaChart>
            </ResponsiveContainer>
          ) : (
            <div className="flex h-full items-center justify-center text-xs text-fg-muted">
              暂无历史负载记录
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

function SpecBox({
  label,
  value,
  sub,
}: {
  label: string;
  value: string;
  sub: string;
}) {
  return (
    <div className="orbit-subpanel min-w-0 rounded-xl px-3 py-2.5">
      <div className="text-[11px] text-fg-muted">{label}</div>
      <div className="mt-1 truncate text-sm font-semibold tabular-nums" title={value}>
        {value}
      </div>
      <div className="mt-0.5 truncate text-[11px] text-fg-subtle tabular-nums" title={sub}>
        {sub}
      </div>
    </div>
  );
}
