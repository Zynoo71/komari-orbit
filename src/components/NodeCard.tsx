import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  CalendarDays,
  ChevronDown,
  ChevronUp,
  Coins,
} from "lucide-react";
import { useApp } from "@/contexts/AppContext";
import {
  formatMoney,
  formatPriceCycle,
  getDaysUntilExpired,
  getRemainingValue,
  isPaidPrice,
  normalizeCurrency,
} from "@/lib/billing";
import { cn } from "@/lib/cn";
import {
  clampPercent,
  formatBytes,
  formatBytesCompact,
  formatBytesPerSecond,
  formatOfflineTime,
  formatShortTime,
  formatSpeedCompact,
  safeDiv,
} from "@/lib/format";
import {
  formatTemperature,
  getGpuFullLabel,
  getGpuMaxTemp,
  getGpuMemoryTotals,
  getGpuSummaryLabel,
  getTempColorClass,
  hasGpuDisplay,
  hasLiveGpuTelemetry,
} from "@/lib/gpu";
import {
  getTrafficUsed,
  getTrafficUsedPercentage,
  hasTrafficLimit,
} from "@/lib/metrics";
import type { DisplayNode, ResolvedPingSlot } from "@/types/komari";
import { AnimatedNumber } from "./AnimatedNumber";
import { FlagBadge } from "./FlagBadge";
import { OsIcon } from "./OsIcon";
import { PingSparkline } from "./PingSparkline";

const fmtPct1 = (v: number) => `${clampPercent(v).toFixed(1)}%`;
const fmtPct0 = (v: number) => `${clampPercent(v).toFixed(0)}%`;
const fmtTemp0 = (v: number) => `${Math.max(0, Math.round(v))}°`;
const fmtLoad2 = (v: number) => Math.max(0, v).toFixed(2);
const fmtMsSpaced = (v: number) => `${Math.max(0, Math.round(v))} ms`;
const fmtMsTight = (v: number) => `${Math.max(0, Math.round(v))}ms`;
const fmtLoss1 = (v: number) => `${Math.max(0, v).toFixed(1)}%`;
const fmtLoss0 = (v: number) => `${Math.max(0, v).toFixed(0)}%`;
const fmtSpeedUpCompact = (v: number) => `↑${formatSpeedCompact(Math.max(0, v))}`;
const fmtSpeedDownCompact = (v: number) => `↓${formatSpeedCompact(Math.max(0, v))}`;
const fmtBytesUpCompact = (v: number) => `↑${formatBytesCompact(Math.max(0, v))}`;
const fmtBytesDownCompact = (v: number) => `↓${formatBytesCompact(Math.max(0, v))}`;

function getBarColorClass(percent: number): string {
  if (percent >= 85) return "bg-bad";
  if (percent >= 65) return "bg-warn";
  return "bg-ok";
}

function FluidBar({
  percent,
  minVisible = 3,
  heightClass = "h-[5px]",
  className,
}: {
  percent: number;
  minVisible?: number;
  heightClass?: string;
  className?: string;
}) {
  const p = clampPercent(percent);
  const visual = p > 0 ? Math.max(minVisible, p) : 0;
  return (
    <div
      className={cn(
        "w-full overflow-hidden rounded-full bg-[var(--track)]",
        heightClass,
        className
      )}
    >
      <div
        className={cn("orbit-bar-fill h-full w-full rounded-full", getBarColorClass(p))}
        style={{ transform: `translate3d(${-(100 - visual)}%, 0, 0)` }}
      />
    </div>
  );
}

function PresenceDot({
  presence,
  size = "md",
}: {
  presence: DisplayNode["presence"];
  size?: "sm" | "md";
}) {
  const isSyncing = presence === "syncing";
  const isOnline = presence === "online";

  if (size === "sm") {
    return (
      <span className="relative flex size-4 shrink-0 items-center justify-center rounded-full bg-[var(--well)]">
        {isSyncing ? (
          <span className="animate-sync-dot size-2 rounded-full bg-info" />
        ) : (
          <span
            className={cn(
              "size-2 rounded-full transition-colors duration-500",
              isOnline ? "bg-ok" : "bg-bad"
            )}
          />
        )}
      </span>
    );
  }

  return (
    <span className="relative flex size-5 shrink-0 items-center justify-center rounded-full bg-[var(--well)]">
      {isSyncing ? (
        <span className="animate-sync-dot size-2.5 rounded-full bg-info" />
      ) : (
        <>
          <span
            className={cn(
              "size-2.5 rounded-full transition-colors duration-500",
              isOnline ? "bg-ok" : "bg-bad"
            )}
          />
          {isOnline ? (
            <span className="absolute inset-0 rounded-full bg-ok/20 transition-opacity duration-500" />
          ) : null}
        </>
      )}
    </span>
  );
}

function TrafficSplitBar({
  upBytes,
  downBytes,
  heightClass = "h-[5px]",
}: {
  upBytes: number;
  downBytes: number;
  heightClass?: string;
}) {
  const total = Math.max(0, upBytes) + Math.max(0, downBytes);
  const upPct = total > 0 ? (Math.max(0, upBytes) / total) * 100 : 0;
  const downPct = total > 0 ? 100 - upPct : 0;

  return (
    <div
      className={cn(
        "flex w-full gap-[2px] overflow-hidden rounded-full bg-[var(--track)]",
        heightClass
      )}
    >
      {total > 0 ? (
        <>
          {upPct > 0 ? (
            <div
              className="h-full rounded-full bg-ok/50 transition-[width] duration-700 ease-out"
              style={{ width: `${Math.max(4, upPct)}%` }}
            />
          ) : null}
          {downPct > 0 ? (
            <div
              className="h-full rounded-full bg-info/45 transition-[width] duration-700 ease-out"
              style={{ width: `${Math.max(4, downPct)}%` }}
            />
          ) : null}
        </>
      ) : null}
    </div>
  );
}

function MetricRow({
  label,
  percent,
  sub,
  title,
  highlightValue = false,
  valueNode,
  customBar,
}: {
  label: string;
  percent: number;
  sub: React.ReactNode;
  title?: string;
  highlightValue?: boolean;
  valueNode?: React.ReactNode;
  customBar?: React.ReactNode;
}) {
  const p = clampPercent(percent);
  const valueColor = highlightValue
    ? p >= 90
      ? "text-bad"
      : p >= 70
        ? "text-warn"
        : "text-ok"
    : "text-fg";

  return (
    <div className="min-w-0" title={title}>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[12.5px] text-fg-muted">{label}</span>
        {valueNode ?? (
          <AnimatedNumber
            value={p}
            format={fmtPct1}
            className={cn(
              "text-[13.5px] font-semibold tracking-tight tabular-nums transition-colors duration-400",
              valueColor
            )}
          />
        )}
      </div>
      {customBar ?? <FluidBar percent={p} minVisible={3} heightClass="mt-1.5 h-[5px]" />}
      <div className="mt-1.5 truncate text-[11.5px] text-fg-muted tabular-nums">
        {sub}
      </div>
    </div>
  );
}

function CompactMetric({
  label,
  percent,
  sub,
  title,
  highlight = false,
  valueNode,
  customBar,
}: {
  label: string;
  percent: number;
  sub: React.ReactNode;
  title: string;
  highlight?: boolean;
  valueNode?: React.ReactNode;
  customBar?: React.ReactNode;
}) {
  const p = clampPercent(percent);
  const valueColor = highlight
    ? p >= 90
      ? "text-bad"
      : p >= 70
        ? "text-warn"
        : "text-ok"
    : "text-fg";

  return (
    <div className="min-w-0" title={title}>
      <div className="flex items-baseline justify-between gap-1 leading-tight">
        <span className="text-[11px] text-fg-muted">{label}</span>
        {valueNode ?? (
          <AnimatedNumber
            value={p}
            format={fmtPct1}
            className={cn(
              "text-[12px] font-semibold tabular-nums transition-colors duration-400",
              valueColor
            )}
          />
        )}
      </div>
      {customBar ?? <FluidBar percent={p} minVisible={3} heightClass="mt-1 h-[4px]" />}
      <div className="mt-1 truncate text-[10px] leading-tight text-fg-subtle tabular-nums">
        {sub}
      </div>
    </div>
  );
}

function PingBarStrip({
  slot,
  kind,
}: {
  slot: ResolvedPingSlot;
  kind: "latency" | "loss";
}) {
  return (
    <div className="ping-strip grid grid-cols-18 gap-[2.5px]">
      {slot.bars.map((bar) => {
        let level = bar.level;
        if (kind === "loss" && bar.loss !== null) {
          level =
            bar.loss <= 1
              ? 1
              : bar.loss <= 3
                ? 2
                : bar.loss <= 8
                  ? 3
                  : 4;
        }
        return (
          <span
            key={`${kind}-${bar.key}`}
            className={cn("ping-bar h-[16px] rounded-[2px]", `health-bg-${level}`)}
            title={
              bar.latency !== null
                ? `${formatShortTime(bar.time)}\n延迟 ${Math.round(bar.latency)} ms · 丢包 ${(bar.loss ?? 0).toFixed(1)}%`
                : "无采样数据"
            }
          />
        );
      })}
    </div>
  );
}

function PingDualWells({
  slots,
  loading,
}: {
  slots: ResolvedPingSlot[];
  loading: boolean;
}) {
  // 1 slot -> classic twin wells (Latency | Loss) with calmed soft bars, height-matched to 3-row panel
  if (slots.length === 1) {
    const s = slots[0];
    return (
      <div className="mt-2.5 grid min-h-[72px] grid-cols-2 gap-2.5">
        <div className="orbit-well flex flex-col justify-center rounded-xl px-3 py-2.5">
          <div className="mb-2 flex items-baseline justify-between gap-2 text-[12px]">
            <span className="truncate text-fg-muted" title={s.taskName}>
              {s.targetKind === "node" ? "↗ " : ""}
              {s.label}
            </span>
            <AnimatedNumber
              value={s.latencyMs}
              format={fmtMsSpaced}
              className={cn(
                "shrink-0 font-semibold tabular-nums transition-colors duration-400",
                `health-text-${s.healthLevel}`
              )}
            />
          </div>
          <PingBarStrip slot={s} kind="latency" />
        </div>

        <div className="orbit-well flex flex-col justify-center rounded-xl px-3 py-2.5">
          <div className="mb-2 flex items-baseline justify-between gap-2 text-[12px]">
            <span className="text-fg-muted">丢包</span>
            <AnimatedNumber
              value={s.lossPercent}
              format={fmtLoss1}
              className={cn(
                "shrink-0 font-semibold tabular-nums transition-colors duration-400",
                s.lossPercent >= 5
                  ? "text-bad"
                  : s.lossPercent > 1
                    ? "text-warn"
                    : "text-fg"
              )}
            />
          </div>
          <PingBarStrip slot={s} kind="loss" />
        </div>
      </div>
    );
  }

  // 2–3 slots -> unified calm well with crisp SVG sparkline per probe
  if (slots.length > 1) {
    return (
      <div className="orbit-well mt-2.5 flex min-h-[72px] flex-col justify-center gap-1.5 rounded-xl px-3 py-2">
        {slots.map((s) => (
          <div
            key={s.taskId}
            className="grid grid-cols-[minmax(64px,92px)_1fr_auto_auto] items-center gap-2.5 text-[11.5px] leading-none"
            title={`${s.taskName} → ${s.targetLabel}`}
          >
            <span className="truncate text-fg-muted">
              {s.targetKind === "node" ? (
                <span className="mr-0.5 text-info">↗</span>
              ) : null}
              {s.label}
            </span>

            <PingSparkline slot={s} height={15} />

            <AnimatedNumber
              value={s.latencyMs}
              format={fmtMsSpaced}
              className={cn(
                "w-12 text-right font-semibold tabular-nums transition-colors duration-400",
                `health-text-${s.healthLevel}`
              )}
            />

            <AnimatedNumber
              value={s.lossPercent}
              format={fmtLoss1}
              className={cn(
                "w-9 text-right text-[11px] tabular-nums transition-colors duration-400",
                s.lossPercent >= 5
                  ? "text-bad"
                  : s.lossPercent > 1
                    ? "text-warn"
                    : "text-fg-subtle"
              )}
            />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="mt-3 grid min-h-[78px] grid-cols-2 gap-2.5">
      {["延迟", "丢包"].map((title) => (
        <div key={title} className="orbit-well flex flex-col justify-center rounded-xl px-3 py-2.5">
          <div className="mb-2 flex items-baseline justify-between text-[12px]">
            <span className="text-fg-muted">{title}</span>
            <span className="text-fg-subtle tabular-nums">
              {loading ? "..." : "-"}
            </span>
          </div>
          <div className="grid grid-cols-18 gap-[2.5px]">
            {Array.from({ length: 18 }, (_, i) => (
              <span key={i} className="health-bg-0 h-[16px] rounded-[2px]" />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function useNodeViewMetrics(node: DisplayNode) {
  const memPct = safeDiv(node.ram, node.mem_total);
  const diskPct = safeDiv(node.disk, node.disk_total);
  const trafficUsed = getTrafficUsed(
    node.net_total_up,
    node.net_total_down,
    node.traffic_limit_type
  );
  const trafficPct = getTrafficUsedPercentage(node);
  const limited = hasTrafficLimit(node);

  const paid = isPaidPrice(node.price);
  const daysLeft = getDaysUntilExpired(node.expired_at);
  const remValue = paid
    ? getRemainingValue(node.price, node.billing_cycle, node.expired_at)
    : 0;
  const priceLabel = formatPriceCycle(node.price, node.billing_cycle, node.currency);
  const nodeCurrency = normalizeCurrency(node.currency);

  const uptimeDays = Math.floor(node.uptime / 86400);
  const uptimeHours = Math.floor((node.uptime % 86400) / 3600);
  const uptimeBadge =
    node.presence === "syncing"
      ? "同步中"
      : node.presence === "offline"
        ? `离线 · ${formatOfflineTime(node.updated_at_live || node.updated_at)}`
        : uptimeDays > 0
          ? `在线 ${uptimeDays} 天`
          : `在线 ${uptimeHours} 小时`;

  const remainingDaysText =
    node.price === -1
      ? "长期"
      : paid
        ? daysLeft === null
          ? "未设置"
          : daysLeft === Infinity
            ? "长期"
            : daysLeft <= 0
              ? "已过期"
              : `${daysLeft} 天`
        : "-";

  return {
    memPct,
    diskPct,
    trafficUsed,
    trafficPct,
    limited,
    paid,
    daysLeft,
    remValue,
    priceLabel,
    nodeCurrency,
    uptimeBadge,
    remainingDaysText,
    isSyncing: node.presence === "syncing",
    isOffline: node.presence === "offline",
  };
}

function GpuStatusPill({
  node,
  isOffline,
  compact = false,
  hasPrice = false,
}: {
  node: DisplayNode;
  isOffline: boolean;
  compact?: boolean;
  hasPrice?: boolean;
}) {
  if (!hasLiveGpuTelemetry(node)) return null;

  const gpu = node.gpu!;
  const label = getGpuSummaryLabel(node);
  const fullLabel = getGpuFullLabel(node);
  const usage = isOffline ? 0 : gpu.average_usage;
  const mem = getGpuMemoryTotals(gpu);
  const maxTemp = isOffline ? null : getGpuMaxTemp(gpu);

  const titleParts = [fullLabel, `利用率 ${usage.toFixed(1)}%`];
  if (mem.total > 0) titleParts.push(`显存 ${formatBytes(mem.used)} / ${formatBytes(mem.total)}`);
  if (maxTemp !== null) titleParts.push(`温度 ${formatTemperature(maxTemp)}`);

  const showTemp = !hasPrice && maxTemp !== null;
  const nameText = compact && hasPrice ? "GPU" : label;

  return (
    <span
      title={titleParts.join(" · ")}
      className={cn(
        "inline-flex min-w-0 items-center gap-1 tabular-nums",
        compact
          ? "rounded-full bg-[var(--pill-bg)] px-2 py-0.5 text-[10px] leading-tight text-fg-muted"
          : "orbit-pill"
      )}
    >
      <span className="truncate">{nameText}</span>
      <span className="shrink-0 text-fg-subtle">·</span>
      <AnimatedNumber
        value={usage}
        format={fmtPct0}
        className="shrink-0 font-medium text-fg"
      />
      {showTemp ? (
        <>
          <span className="shrink-0 text-fg-subtle">·</span>
          <AnimatedNumber
            value={maxTemp}
            format={compact ? fmtTemp0 : formatTemperature}
            className={cn("shrink-0", getTempColorClass(maxTemp))}
          />
        </>
      ) : null}
    </span>
  );
}

/** 1. Standard Card (4-column near-square layout) */
export function NodeCard({ node }: { node: DisplayNode }) {
  const { pingBundles, focusedNodeUuid, setFocusedNodeUuid, goInstance } = useApp();
  const bundle = pingBundles[node.uuid];
  const slots = bundle?.slots ?? [];
  const isFocused = focusedNodeUuid === node.uuid;
  const m = useNodeViewMetrics(node);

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
        "orbit-glass orbit-glass-interactive group relative flex cursor-pointer flex-col rounded-2xl px-4 py-3.5",
        isFocused && "orbit-glass-focused",
        m.isOffline && "opacity-75"
      )}
    >
      <div>
        <header className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <PresenceDot presence={node.presence} />
            <h3 className="truncate text-[14.5px] font-semibold tracking-tight text-fg transition-colors group-hover:text-[var(--accent)]">
              {node.name}
            </h3>
            {node.message?.trim() ? (
              <span title={node.message.trim()} className="shrink-0 text-warn">
                <AlertTriangle className="size-3.5" />
              </span>
            ) : null}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <OsIcon os={node.os} className="size-[16px]" />
            <FlagBadge region={node.region} />
          </div>
        </header>

        <div className="mt-2 flex items-center justify-between gap-2">
          <span
            className={cn(
              "orbit-pill shrink-0 tabular-nums",
              m.isSyncing && "text-info",
              m.isOffline && "text-bad"
            )}
          >
            {m.uptimeBadge}
          </span>

          <div className="flex min-w-0 items-center gap-1.5">
            <GpuStatusPill
              node={node}
              isOffline={m.isOffline}
              hasPrice={Boolean(m.priceLabel)}
            />
            {m.priceLabel ? (
              <span className="orbit-pill shrink-0 tabular-nums">{m.priceLabel}</span>
            ) : null}
          </div>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2.5">
          <MetricRow
            label="CPU"
            percent={m.isOffline ? 0 : node.cpu}
            sub={
              <>
                <AnimatedNumber value={node.load} format={fmtLoad2} />,{" "}
                <AnimatedNumber value={node.load5} format={fmtLoad2} />,{" "}
                <AnimatedNumber value={node.load15} format={fmtLoad2} />
              </>
            }
          />
          <MetricRow
            label="内存"
            percent={m.isOffline ? 0 : m.memPct}
            sub={
              <>
                <AnimatedNumber value={node.ram} format={formatBytes} /> /{" "}
                {formatBytes(node.mem_total)}
              </>
            }
          />
          <MetricRow
            label="硬盘"
            percent={m.diskPct}
            sub={
              <>
                <AnimatedNumber value={node.disk} format={formatBytes} /> /{" "}
                {formatBytes(node.disk_total)}
              </>
            }
          />
          <MetricRow
            label="流量"
            percent={m.limited ? m.trafficPct : 0}
            highlightValue={m.limited}
            valueNode={
              m.limited ? undefined : (
                <AnimatedNumber
                  value={node.net_total_up + node.net_total_down}
                  format={formatBytes}
                  className="text-[13.5px] font-semibold tracking-tight text-fg tabular-nums"
                />
              )
            }
            customBar={
              m.limited ? undefined : (
                <TrafficSplitBar
                  upBytes={node.net_total_up}
                  downBytes={node.net_total_down}
                  heightClass="mt-1.5 h-[5px]"
                />
              )
            }
            sub={
              m.limited ? (
                <>
                  <AnimatedNumber value={m.trafficUsed} format={formatBytes} /> /{" "}
                  {formatBytes(node.traffic_limit)}
                </>
              ) : (
                <span className="inline-block text-[13px] leading-none" aria-label="不限流量">
                  ∞
                </span>
              )
            }
          />
        </div>
      </div>

      <div>
        <div className="mt-3 grid grid-cols-3 gap-1.5">
          <div className="orbit-well flex flex-col justify-center gap-1 rounded-xl px-2 py-2 text-[11px] tabular-nums">
            <div className="flex items-center gap-0.5 truncate text-ok">
              <ChevronUp className="size-3 shrink-0" />
              <AnimatedNumber
                value={m.isOffline ? 0 : node.net_out}
                format={formatBytesPerSecond}
                className="truncate"
              />
            </div>
            <div className="flex items-center gap-0.5 truncate text-info">
              <ChevronDown className="size-3 shrink-0" />
              <AnimatedNumber
                value={m.isOffline ? 0 : node.net_in}
                format={formatBytesPerSecond}
                className="truncate"
              />
            </div>
          </div>

          <div className="orbit-well flex flex-col justify-center gap-1 rounded-xl px-2 py-2 text-[11px] text-fg-muted tabular-nums">
            <div className="flex items-center gap-1 truncate">
              <ArrowUpFromLine className="size-3 shrink-0 opacity-75" />
              <AnimatedNumber
                value={node.net_total_up}
                format={formatBytes}
                className="truncate"
              />
            </div>
            <div className="flex items-center gap-1 truncate">
              <ArrowDownToLine className="size-3 shrink-0 opacity-75" />
              <AnimatedNumber
                value={node.net_total_down}
                format={formatBytes}
                className="truncate"
              />
            </div>
          </div>

          <div className="orbit-well flex flex-col justify-center gap-1 rounded-xl px-2 py-2 text-[11px] text-fg-muted tabular-nums">
            <div className="flex items-center gap-1 truncate">
              <CalendarDays className="size-3 shrink-0 opacity-75" />
              <span
                className={cn(
                  "truncate",
                  m.daysLeft !== null && m.daysLeft !== Infinity && m.daysLeft <= 7 && "text-bad",
                  m.daysLeft !== null && m.daysLeft !== Infinity && m.daysLeft > 7 && m.daysLeft <= 30 && "text-warn"
                )}
              >
                {m.remainingDaysText}
              </span>
            </div>
            <div className="flex items-center gap-1 truncate">
              <Coins className="size-3 shrink-0 opacity-75" />
              <span className="truncate">
                {m.paid ? formatMoney(m.remValue, m.nodeCurrency) : "-"}
              </span>
            </div>
          </div>
        </div>

        <PingDualWells slots={slots} loading={Boolean(bundle?.loading)} />
      </div>
    </article>
  );
}

/** 2. Compact Square Card (5-column layout, mirrors all 5 sections of Standard Card in scaled-down form) */
export function CompactNodeCard({ node }: { node: DisplayNode }) {
  const { pingBundles, focusedNodeUuid, setFocusedNodeUuid, goInstance } = useApp();
  const bundle = pingBundles[node.uuid];
  const slots = bundle?.slots ?? [];
  const isFocused = focusedNodeUuid === node.uuid;
  const m = useNodeViewMetrics(node);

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
        "orbit-glass orbit-glass-interactive group relative flex cursor-pointer flex-col rounded-2xl px-3 py-2.5",
        isFocused && "orbit-glass-focused",
        m.isOffline && "opacity-75"
      )}
    >
      <div>
        {/* Row 1: Presence + Name + OS & Flag */}
        <header className="flex items-center justify-between gap-1.5">
          <div className="flex min-w-0 items-center gap-1.5">
            <PresenceDot presence={node.presence} size="sm" />
            <h3 className="truncate text-[13px] font-semibold tracking-tight text-fg transition-colors group-hover:text-[var(--accent)]">
              {node.name}
            </h3>
            {node.message?.trim() ? (
              <span title={node.message.trim()} className="shrink-0 text-warn">
                <AlertTriangle className="size-3" />
              </span>
            ) : null}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <OsIcon os={node.os} className="size-3.5" />
            <FlagBadge region={node.region} className="h-3 w-4.5" />
          </div>
        </header>

        {/* Row 2: Symmetric Uptime & Price Pills */}
        <div className="mt-1.5 flex items-center justify-between gap-1.5">
          <span
            className={cn(
              "shrink-0 rounded-full bg-[var(--pill-bg)] px-2 py-0.5 text-[10px] leading-tight text-fg-muted tabular-nums",
              m.isSyncing && "text-info",
              m.isOffline && "text-bad"
            )}
          >
            {m.uptimeBadge}
          </span>

          <div className="flex min-w-0 items-center gap-1">
            <GpuStatusPill
              node={node}
              isOffline={m.isOffline}
              compact
              hasPrice={Boolean(m.priceLabel)}
            />
            {m.priceLabel ? (
              <span className="shrink-0 rounded-full bg-[var(--pill-bg)] px-2 py-0.5 text-[10px] leading-tight text-fg-muted tabular-nums">
                {m.priceLabel}
              </span>
            ) : null}
          </div>
        </div>

        {/* Row 3: Identical 2x2 Metrics Grid with concise secondary values */}
        <div className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-2">
          <CompactMetric
            label="CPU"
            percent={m.isOffline ? 0 : node.cpu}
            sub={
              <>
                负载 <AnimatedNumber value={node.load} format={fmtLoad2} />
              </>
            }
            title={`负载 ${node.load.toFixed(2)}, ${node.load5.toFixed(2)}, ${node.load15.toFixed(2)}`}
          />
          <CompactMetric
            label="内存"
            percent={m.isOffline ? 0 : m.memPct}
            sub={
              <>
                <AnimatedNumber value={node.ram} format={formatBytesCompact} />/
                {formatBytesCompact(node.mem_total)}
              </>
            }
            title={`${formatBytes(node.ram)} / ${formatBytes(node.mem_total)}`}
          />
          <CompactMetric
            label="硬盘"
            percent={m.diskPct}
            sub={
              <>
                <AnimatedNumber value={node.disk} format={formatBytesCompact} />/
                {formatBytesCompact(node.disk_total)}
              </>
            }
            title={`${formatBytes(node.disk)} / ${formatBytes(node.disk_total)}`}
          />
          <CompactMetric
            label="流量"
            percent={m.limited ? m.trafficPct : 0}
            highlight={m.limited}
            valueNode={
              m.limited ? undefined : (
                <AnimatedNumber
                  value={node.net_total_up + node.net_total_down}
                  format={formatBytesCompact}
                  className="text-[12px] font-semibold text-fg tabular-nums"
                />
              )
            }
            customBar={
              m.limited ? undefined : (
                <TrafficSplitBar
                  upBytes={node.net_total_up}
                  downBytes={node.net_total_down}
                  heightClass="mt-1 h-[4px]"
                />
              )
            }
            sub={
              m.limited ? (
                <>
                  <AnimatedNumber value={m.trafficUsed} format={formatBytesCompact} />/
                  {formatBytesCompact(node.traffic_limit)}
                </>
              ) : (
                <span className="inline-block text-[12px] leading-none" aria-label="不限流量">
                  ∞
                </span>
              )
            }
            title={
              m.limited
                ? `${formatBytes(m.trafficUsed)} / ${formatBytes(node.traffic_limit)}`
                : `不限流量 · 累计 ${formatBytes(node.net_total_up + node.net_total_down)}（↑ ${formatBytes(node.net_total_up)} / ↓ ${formatBytes(node.net_total_down)}）`
            }
          />
        </div>
      </div>

      <div>
        {/* Row 4: Identical 3 Recessed Wells (Speed | Total Traffic | Expiry & Value) with clean unit formatting */}
        <div className="mt-2.5 grid grid-cols-3 gap-1.5 text-[10px] leading-snug tabular-nums">
          <div className="orbit-well flex flex-col justify-center gap-0.5 rounded-lg px-2 py-1">
            <AnimatedNumber
              value={m.isOffline ? 0 : node.net_out}
              format={fmtSpeedUpCompact}
              className="truncate text-ok"
            />
            <AnimatedNumber
              value={m.isOffline ? 0 : node.net_in}
              format={fmtSpeedDownCompact}
              className="truncate text-info"
            />
          </div>

          <div className="orbit-well flex flex-col justify-center gap-0.5 rounded-lg px-2 py-1 text-fg-muted">
            <AnimatedNumber
              value={node.net_total_up}
              format={fmtBytesUpCompact}
              className="truncate"
            />
            <AnimatedNumber
              value={node.net_total_down}
              format={fmtBytesDownCompact}
              className="truncate"
            />
          </div>

          <div className="orbit-well flex flex-col justify-center gap-0.5 rounded-lg px-2 py-1 text-fg-muted">
            <span
              className={cn(
                "truncate",
                m.daysLeft !== null && m.daysLeft !== Infinity && m.daysLeft <= 7 && "text-bad",
                m.daysLeft !== null && m.daysLeft !== Infinity && m.daysLeft > 7 && m.daysLeft <= 30 && "text-warn"
              )}
            >
              {m.remainingDaysText}
            </span>
            <span className="truncate">
              {m.paid ? formatMoney(m.remValue, m.nodeCurrency) : "-"}
            </span>
          </div>
        </div>

        {/* Row 5: Fixed-height Ping Well so neighboring cards stay 100% horizontally aligned */}
        <div className="orbit-well mt-2 flex min-h-[54px] flex-col justify-center gap-0.5 rounded-lg px-2.5 py-1.5">
          {slots.length === 1 ? (
            (() => {
              const s = slots[0];
              return (
                <div
                  className="space-y-1.5 text-[10.5px] leading-tight tabular-nums"
                  title={`${s.taskName} → ${s.targetLabel}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-fg-muted">
                      {s.targetKind === "node" ? (
                        <span className="mr-0.5 text-info">↗</span>
                      ) : null}
                      {s.label}
                    </span>
                    <div className="flex shrink-0 items-center gap-2">
                      <AnimatedNumber
                        value={s.latencyMs}
                        format={fmtMsSpaced}
                        className={cn(
                          "font-semibold transition-colors duration-400",
                          `health-text-${s.healthLevel}`
                        )}
                      />
                      <AnimatedNumber
                        value={s.lossPercent}
                        format={fmtLoss0}
                        className={cn(
                          "text-[10px] transition-colors duration-400",
                          s.lossPercent >= 5
                            ? "text-bad"
                            : s.lossPercent > 1
                              ? "text-warn"
                              : "text-fg-subtle"
                        )}
                      />
                    </div>
                  </div>
                  <PingSparkline slot={s} height={18} />
                </div>
              );
            })()
          ) : slots.length > 1 ? (
            slots.map((s) => (
              <div
                key={s.taskId}
                className="grid grid-cols-[minmax(48px,68px)_1fr_auto_auto] items-center gap-1.5 text-[10px] leading-tight tabular-nums"
                title={`${s.taskName} → ${s.targetLabel}`}
              >
                <span className="truncate text-fg-muted">
                  {s.targetKind === "node" ? (
                    <span className="mr-0.5 text-info">↗</span>
                  ) : null}
                  {s.label}
                </span>

                <PingSparkline slot={s} height={11} />

                <AnimatedNumber
                  value={s.latencyMs}
                  format={fmtMsTight}
                  className={cn(
                    "w-9 text-right font-semibold transition-colors duration-400",
                    `health-text-${s.healthLevel}`
                  )}
                />

                <AnimatedNumber
                  value={s.lossPercent}
                  format={fmtLoss0}
                  className={cn(
                    "w-7 text-right text-[9.5px] transition-colors duration-400",
                    s.lossPercent >= 5
                      ? "text-bad"
                      : s.lossPercent > 1
                        ? "text-warn"
                        : "text-fg-subtle"
                  )}
                />
              </div>
            ))
          ) : (
            <div className="text-center text-[10px] text-fg-subtle">
              {bundle?.loading ? "读取延迟..." : "无 Ping 任务"}
            </div>
          )}
        </div>
      </div>
    </article>
  );
}

/** 3. List View (high-density scannable table inside a unified glass container) */
export function NodeListView({ nodes }: { nodes: DisplayNode[] }) {
  const anyGpu = nodes.some(hasLiveGpuTelemetry);
  return (
    <div className="orbit-glass overflow-hidden rounded-2xl">
      {/* Desktop Table Header */}
      <div className="hidden grid-cols-[minmax(185px,1.4fr)_minmax(170px,1.15fr)_minmax(115px,0.8fr)_minmax(110px,0.75fr)_minmax(260px,1.85fr)_minmax(68px,0.45fr)] items-center gap-4 border-b border-[var(--border)] px-5 py-2.5 text-[11px] font-medium text-fg-subtle lg:grid">
        <span>节点</span>
        <span>{anyGpu ? "CPU / 内存 / 硬盘 / GPU" : "CPU / 内存 / 硬盘"}</span>
        <span>实时速率</span>
        <span>流量</span>
        <span>延迟与丢包</span>
        <span className="text-right">到期</span>
      </div>

      <div className="divide-y divide-[var(--border)]">
        {nodes.map((node) => (
          <NodeListRow key={node.uuid} node={node} />
        ))}
      </div>
    </div>
  );
}

function MiniInlineBar({
  label,
  percent,
}: {
  label: string;
  percent: number;
}) {
  const p = clampPercent(percent);
  return (
    <div className="flex items-center gap-1.5 text-[11px] tabular-nums">
      <span className="w-6 shrink-0 text-fg-subtle">{label}</span>
      <FluidBar percent={p} minVisible={4} heightClass="h-[4px]" className="flex-1" />
      <AnimatedNumber
        value={p}
        format={fmtPct0}
        className="w-8 shrink-0 text-right font-medium text-fg"
      />
    </div>
  );
}

function NodeListRow({ node }: { node: DisplayNode }) {
  const { pingBundles, focusedNodeUuid, setFocusedNodeUuid, goInstance } = useApp();
  const bundle = pingBundles[node.uuid];
  const slots = bundle?.slots ?? [];
  const isFocused = focusedNodeUuid === node.uuid;
  const m = useNodeViewMetrics(node);
  const showGpu = hasGpuDisplay(node);
  const hasLiveGpu = hasLiveGpuTelemetry(node);

  return (
    <div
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
        "group grid cursor-pointer grid-cols-1 items-center gap-3 px-4 py-3 transition-colors hover:bg-[var(--well)] sm:px-5 lg:grid-cols-[minmax(185px,1.4fr)_minmax(170px,1.15fr)_minmax(115px,0.8fr)_minmax(110px,0.75fr)_minmax(260px,1.85fr)_minmax(68px,0.45fr)] lg:gap-4",
        isFocused && "bg-[var(--well)]",
        m.isOffline && "opacity-70"
      )}
    >
      {/* Col 1: Identity */}
      <div className="flex min-w-0 items-center gap-2.5">
        <PresenceDot presence={node.presence} size="sm" />
        <FlagBadge region={node.region} className="h-3.5 w-5" />
        <OsIcon os={node.os} className="size-3.5 shrink-0" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13.5px] font-semibold text-fg transition-colors group-hover:text-[var(--accent)]">
            {node.name}
          </div>
          <div
            className="truncate text-[11px] text-fg-subtle tabular-nums"
            title={showGpu ? getGpuFullLabel(node) : undefined}
          >
            {m.uptimeBadge}
            {m.priceLabel ? ` · ${m.priceLabel}` : ""}
            {showGpu ? ` · ${getGpuSummaryLabel(node)}` : ""}
          </div>
        </div>
      </div>

      {/* Col 2: CPU / RAM / Disk (/ GPU) */}
      <div
        className={cn(
          "grid gap-2 lg:grid-cols-1 lg:gap-1",
          hasLiveGpu ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-3"
        )}
      >
        <MiniInlineBar label="CPU" percent={m.isOffline ? 0 : node.cpu} />
        <MiniInlineBar label="内存" percent={m.isOffline ? 0 : m.memPct} />
        <MiniInlineBar label="硬盘" percent={m.diskPct} />
        {hasLiveGpu ? (
          <MiniInlineBar
            label="GPU"
            percent={m.isOffline ? 0 : node.gpu!.average_usage}
          />
        ) : null}
      </div>

      {/* Col 3: Realtime Speed */}
      <div className="flex items-center gap-3 text-[11.5px] tabular-nums lg:flex-col lg:items-start lg:gap-0.5">
        <span className="inline-flex items-center gap-0.5 text-ok">
          <ChevronUp className="size-3" />
          <AnimatedNumber
            value={m.isOffline ? 0 : node.net_out}
            format={formatBytesPerSecond}
          />
        </span>
        <span className="inline-flex items-center gap-0.5 text-info">
          <ChevronDown className="size-3" />
          <AnimatedNumber
            value={m.isOffline ? 0 : node.net_in}
            format={formatBytesPerSecond}
          />
        </span>
      </div>

      {/* Col 4: Traffic */}
      <div className="min-w-0 text-[11.5px] tabular-nums">
        {m.limited ? (
          <>
            <div className="flex items-center justify-between gap-1">
              <AnimatedNumber
                value={m.trafficUsed}
                format={formatBytes}
                className="truncate text-fg-muted"
              />
              <AnimatedNumber
                value={m.trafficPct}
                format={fmtPct0}
                className={cn(
                  "font-semibold transition-colors duration-400",
                  m.trafficPct >= 90
                    ? "text-bad"
                    : m.trafficPct >= 70
                      ? "text-warn"
                      : "text-ok"
                )}
              />
            </div>
            <FluidBar percent={m.trafficPct} minVisible={3} heightClass="mt-1 h-[4px]" />
          </>
        ) : (
          <div className="text-fg-muted">
            ↑<AnimatedNumber value={node.net_total_up} format={formatBytes} />
            <div className="text-[10.5px] text-fg-subtle">
              ↓<AnimatedNumber value={node.net_total_down} format={formatBytes} />
            </div>
          </div>
        )}
      </div>

      {/* Col 5: Up to 3 vertically stacked, borderless aligned rows (mirrors CPU/RAM/Disk rhythm) */}
      <div className="space-y-1">
        {slots.length > 0 ? (
          slots.map((s) => (
            <div
              key={s.taskId}
              title={`${s.taskName} → ${s.targetLabel} · 丢包 ${s.lossPercent.toFixed(1)}%`}
              className="grid grid-cols-[minmax(68px,92px)_1fr_48px_36px] items-center gap-2 text-[11px] leading-none tabular-nums"
            >
              <span className="truncate text-fg-muted">
                {s.targetKind === "node" ? (
                  <span className="mr-0.5 text-info">↗</span>
                ) : null}
                {s.label}
              </span>

              <PingSparkline slot={s} height={13} />

              <AnimatedNumber
                value={s.latencyMs}
                format={fmtMsSpaced}
                className={cn(
                  "text-right font-semibold transition-colors duration-400",
                  `health-text-${s.healthLevel}`
                )}
              />

              <AnimatedNumber
                value={s.lossPercent}
                format={fmtLoss1}
                className={cn(
                  "text-right text-[10.5px] transition-colors duration-400",
                  s.lossPercent >= 5
                    ? "text-bad"
                    : s.lossPercent > 1
                      ? "text-warn"
                      : "text-fg-subtle"
                )}
              />
            </div>
          ))
        ) : (
          <span className="text-[11px] text-fg-subtle">-</span>
        )}
      </div>

      {/* Col 6: Expiry */}
      <div className="flex items-center justify-end">
        <span
          className={cn(
            "text-[11.5px] tabular-nums text-fg-muted",
            m.daysLeft !== null && m.daysLeft !== Infinity && m.daysLeft <= 7 && "text-bad",
            m.daysLeft !== null && m.daysLeft !== Infinity && m.daysLeft > 7 && m.daysLeft <= 30 && "text-warn"
          )}
        >
          {m.remainingDaysText}
        </span>
      </div>
    </div>
  );
}
