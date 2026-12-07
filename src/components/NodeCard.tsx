import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CalendarClock,
  Cpu,
  HardDrive,
  MemoryStick,
  SlidersHorizontal,
} from "lucide-react";
import { useApp } from "@/contexts/AppContext";
import {
  formatPriceCycle,
  getDaysUntilExpired,
  isPaidPrice,
} from "@/lib/billing";
import { cn } from "@/lib/cn";
import {
  clampPercent,
  formatBytes,
  formatBytesPerSecond,
  formatOfflineTime,
  formatShortTime,
  formatUptime,
  safeDiv,
} from "@/lib/format";
import {
  getTrafficUsed,
  getTrafficUsedPercentage,
  hasTrafficLimit,
} from "@/lib/metrics";
import { getRegionEmoji, getRegionLabel } from "@/lib/region";
import type { DisplayNode } from "@/types/komari";

function MetricBar({
  label,
  icon,
  percent,
  detail,
}: {
  label: string;
  icon: React.ReactNode;
  percent: number;
  detail: string;
}) {
  const p = clampPercent(percent);
  const barColor =
    p >= 85 ? "bg-bad" : p >= 65 ? "bg-warn" : "bg-[var(--accent)]";

  return (
    <div className="orbit-subpanel rounded-xl px-2.5 py-2">
      <div className="flex items-center justify-between gap-1 text-[11px]">
        <span className="inline-flex items-center gap-1 text-fg-muted">
          {icon}
          {label}
        </span>
        <span className="font-semibold tabular-nums">{p.toFixed(0)}%</span>
      </div>
      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[color-mix(in_srgb,var(--fg-subtle)_20%,transparent)]">
        <div
          className={cn("h-full rounded-full transition-all duration-300", barColor)}
          style={{ width: `${Math.max(p > 0 ? 3 : 0, p)}%` }}
        />
      </div>
      <div className="mt-1 truncate text-[10px] text-fg-subtle tabular-nums">
        {detail}
      </div>
    </div>
  );
}

export function NodeCard({
  node,
  onOpenPingConfig,
}: {
  node: DisplayNode;
  onOpenPingConfig: (nodeUuid: string) => void;
}) {
  const {
    pingBundles,
    focusedNodeUuid,
    setFocusedNodeUuid,
    goInstance,
    pingConfig,
  } = useApp();

  const bundle = pingBundles[node.uuid];
  const slots = bundle?.slots ?? [];
  const isFocused = focusedNodeUuid === node.uuid;

  const memPct = safeDiv(node.ram, node.mem_total);
  const diskPct = safeDiv(node.disk, node.disk_total);
  const trafficUsed = getTrafficUsed(
    node.net_total_up,
    node.net_total_down,
    node.traffic_limit_type
  );
  const trafficPct = getTrafficUsedPercentage(node);
  const limited = hasTrafficLimit(node);

  const daysLeft = getDaysUntilExpired(node.expired_at);
  const priceLabel = formatPriceCycle(node.price, node.billing_cycle, node.currency);
  const tags = node.tags
    ? node.tags
        .split(/[;,，]/)
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 3)
    : [];

  const isSyncing = node.presence === "syncing";
  const isOffline = node.presence === "offline";

  return (
    <article
      role="link"
      tabIndex={0}
      onClick={() => goInstance(node.uuid)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          goInstance(node.uuid);
        }
      }}
      onMouseEnter={() => setFocusedNodeUuid(node.uuid)}
      onMouseLeave={() => {
        if (focusedNodeUuid === node.uuid) setFocusedNodeUuid(null);
      }}
      className={cn(
        "orbit-glass orbit-glass-interactive group relative flex cursor-pointer flex-col rounded-2xl p-4",
        isFocused && "orbit-glass-focused",
        isOffline && "opacity-75"
      )}
    >
      {/* Card Header */}
      <header className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          {/* Tri-state presence dot: syncing (cyan pulse) / online (green) / offline (red) */}
          <span className="relative flex size-2.5 shrink-0" aria-hidden="true">
            {isSyncing ? (
              <span className="animate-sync-dot size-2.5 rounded-full bg-info" />
            ) : (
              <>
                <span
                  className={cn(
                    "absolute inset-0 rounded-full",
                    node.online ? "bg-ok" : "bg-bad"
                  )}
                />
                {node.online ? (
                  <span className="absolute inset-0 animate-ping rounded-full bg-ok opacity-40" />
                ) : null}
              </>
            )}
          </span>

          <span className="text-base leading-none" title={getRegionLabel(node.region)}>
            {getRegionEmoji(node.region)}
          </span>

          <h3 className="truncate text-sm font-semibold tracking-tight group-hover:text-[var(--accent)]">
            {node.name}
          </h3>

          {node.message?.trim() ? (
            <span title={node.message.trim()} className="shrink-0 text-warn">
              <AlertTriangle className="size-3.5" />
            </span>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {isSyncing ? (
            <span className="orbit-chip border-info/30 text-info">同步中</span>
          ) : isOffline ? (
            <span className="orbit-chip border-bad/30 text-bad">
              离线 · {formatOfflineTime(node.updated_at_live || node.updated_at)}
            </span>
          ) : (
            <span className="text-[11px] text-fg-muted tabular-nums">
              {formatUptime(node.uptime)}
            </span>
          )}

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenPingConfig(node.uuid);
            }}
            className="flex size-6 items-center justify-center rounded-lg border border-transparent text-fg-subtle transition-colors hover:border-[var(--border)] hover:bg-[var(--surface-subtle)] hover:text-fg"
            title="自定义该节点的 Ping 检测（最多 3 条）"
            aria-label={`配置 ${node.name} 的 Ping 检测`}
          >
            <SlidersHorizontal className="size-3.5" />
          </button>
        </div>
      </header>

      {/* Tags + Billing Strip */}
      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
        {node.group ? <span className="orbit-chip">{node.group}</span> : null}
        {tags.map((tag) => (
          <span key={tag} className="orbit-chip">
            {tag}
          </span>
        ))}
        {priceLabel ? (
          <span className="orbit-chip ml-auto tabular-nums">
            {priceLabel}
            {isPaidPrice(node.price) && daysLeft !== null && daysLeft !== Infinity ? (
              <span
                className={cn(
                  "ml-1 inline-flex items-center gap-0.5",
                  daysLeft <= 7 ? "text-bad" : daysLeft <= 30 ? "text-warn" : "text-fg-subtle"
                )}
              >
                <CalendarClock className="size-2.5" />
                {daysLeft <= 0 ? "已到期" : `${daysLeft}天`}
              </span>
            ) : null}
          </span>
        ) : null}
      </div>

      {/* Resource Gauges: CPU / RAM / Disk */}
      <div className="mt-3 grid grid-cols-3 gap-2">
        <MetricBar
          label="CPU"
          icon={<Cpu className="size-3" />}
          percent={isOffline ? 0 : node.cpu}
          detail={`${node.cpu_cores} 核 · 负载 ${node.load.toFixed(2)}`}
        />
        <MetricBar
          label="内存"
          icon={<MemoryStick className="size-3" />}
          percent={isOffline ? 0 : memPct}
          detail={`${formatBytes(node.ram)} / ${formatBytes(node.mem_total)}`}
        />
        <MetricBar
          label="硬盘"
          icon={<HardDrive className="size-3" />}
          percent={diskPct}
          detail={`${formatBytes(node.disk)} / ${formatBytes(node.disk_total)}`}
        />
      </div>

      {/* Network Speed + Traffic Quota Strip */}
      <div className="orbit-subpanel mt-2 flex items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-[11px] tabular-nums">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex items-center gap-0.5 text-ok">
            <ArrowUp className="size-3" />
            {isOffline ? "0 B/s" : formatBytesPerSecond(node.net_out)}
          </span>
          <span className="inline-flex items-center gap-0.5 text-info">
            <ArrowDown className="size-3" />
            {isOffline ? "0 B/s" : formatBytesPerSecond(node.net_in)}
          </span>
        </div>

        <div className="truncate text-fg-muted">
          {limited ? (
            <span
              className={cn(
                trafficPct >= 90
                  ? "text-bad"
                  : trafficPct >= 70
                    ? "text-warn"
                    : "text-fg-muted"
              )}
            >
              流量 {formatBytes(trafficUsed)} / {formatBytes(node.traffic_limit)} (
              {trafficPct.toFixed(0)}%)
            </span>
          ) : (
            <span>
              ↑{formatBytes(node.net_total_up)} ↓{formatBytes(node.net_total_down)}
            </span>
          )}
        </div>
      </div>

      {/* Up to 3 Configurable Ping & Loss Detection Rows */}
      <div className="mt-2.5 space-y-1.5">
        <div className="flex items-center justify-between text-[10px] text-fg-subtle">
          <span>
            延迟与丢包检测（{pingConfig.windowHours}h ·{" "}
            {pingConfig.metricMode === "latest"
              ? "最新"
              : pingConfig.metricMode === "avg"
                ? "均值"
                : "P95"}
            ）
          </span>
          <span>最多 3 条</span>
        </div>

        {slots.length > 0 ? (
          <div className="space-y-1.5">
            {slots.map((slot) => (
              <div
                key={slot.taskId}
                className="orbit-subpanel flex items-center gap-2 rounded-xl px-2.5 py-1.5"
              >
                <span
                  className="size-2 shrink-0 rounded-full"
                  style={{ backgroundColor: slot.color }}
                />
                <span
                  className="w-16 shrink-0 truncate text-[11px] font-medium"
                  title={`${slot.taskName} → ${slot.targetLabel}`}
                >
                  {slot.label}
                </span>

                {/* 18-bucket mini health history bar */}
                <div className="grid min-w-0 flex-1 grid-cols-18 gap-0.5">
                  {slot.bars.map((bar) => (
                    <span
                      key={bar.key}
                      className={cn(
                        "h-2.5 rounded-[1.5px] transition-transform hover:scale-y-125",
                        `health-bg-${bar.level}`
                      )}
                      title={
                        bar.latency !== null
                          ? `${formatShortTime(bar.time)} · ${Math.round(bar.latency)} ms · 丢包 ${(bar.loss ?? 0).toFixed(1)}%`
                          : "无采样数据"
                      }
                    />
                  ))}
                </div>

                <span
                  className={cn(
                    "w-12 shrink-0 text-right text-[11px] font-semibold tabular-nums",
                    `health-text-${slot.healthLevel}`
                  )}
                >
                  {slot.latencyMs !== null ? `${Math.round(slot.latencyMs)}ms` : "-"}
                </span>

                <span
                  className={cn(
                    "w-11 shrink-0 text-right text-[10px] tabular-nums",
                    slot.lossPercent >= pingConfig.thresholds.lossWarn
                      ? "text-bad"
                      : slot.lossPercent > pingConfig.thresholds.lossGood
                        ? "text-warn"
                        : "text-fg-muted"
                  )}
                >
                  {slot.lossPercent.toFixed(1)}%
                </span>
              </div>
            ))}
          </div>
        ) : (
          <div className="orbit-subpanel rounded-xl px-3 py-2.5 text-center text-[11px] text-fg-subtle">
            {bundle?.loading ? "正在读取延迟采样..." : "暂无 Ping 检测任务"}
          </div>
        )}
      </div>
    </article>
  );
}
