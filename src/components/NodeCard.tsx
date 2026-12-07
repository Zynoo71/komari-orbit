import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  CalendarDays,
  ChevronDown,
  ChevronUp,
  Coins,
  SlidersHorizontal,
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
  formatBytesPerSecond,
  formatOfflineTime,
  formatShortTime,
  safeDiv,
} from "@/lib/format";
import {
  getTrafficUsed,
  getTrafficUsedPercentage,
  hasTrafficLimit,
} from "@/lib/metrics";
import type { DisplayNode, ResolvedPingSlot } from "@/types/komari";
import { FlagBadge } from "./FlagBadge";
import { OsIcon } from "./OsIcon";

function getBarColorClass(percent: number): string {
  if (percent >= 85) return "bg-bad";
  if (percent >= 65) return "bg-warn";
  return "bg-ok";
}

function MetricRow({
  label,
  percent,
  sub,
  highlightValue = false,
}: {
  label: string;
  percent: number;
  sub: string;
  highlightValue?: boolean;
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
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[12.5px] text-fg-muted">{label}</span>
        <span
          className={cn(
            "text-[13.5px] font-semibold tracking-tight tabular-nums",
            valueColor
          )}
        >
          {p.toFixed(1)}%
        </span>
      </div>
      <div className="mt-1.5 h-[5px] w-full overflow-hidden rounded-full bg-[var(--track)]">
        <div
          className={cn(
            "h-full rounded-full transition-all duration-300",
            getBarColorClass(p)
          )}
          style={{ width: `${p > 0 ? Math.max(3, p) : 0}%` }}
        />
      </div>
      <div className="mt-1.5 truncate text-[11.5px] text-fg-muted tabular-nums">
        {sub}
      </div>
    </div>
  );
}

function PingBarStrip({
  slot,
  kind,
  tall = false,
}: {
  slot: ResolvedPingSlot;
  kind: "latency" | "loss";
  tall?: boolean;
}) {
  return (
    <div className="grid grid-cols-18 gap-[2.5px]">
      {slot.bars.map((bar) => {
        // For loss column, color purely by packet loss health so 0% loss always shows crisp emerald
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
            className={cn(
              "rounded-[2px] transition-transform duration-150 hover:scale-y-115",
              tall ? "h-[18px]" : "h-[7px]",
              `health-bg-${level}`
            )}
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
  // Single slot -> exact iconic tall-bar twin wells (Latency | Loss)
  if (slots.length === 1) {
    const s = slots[0];
    return (
      <div className="mt-3 grid grid-cols-2 gap-2.5">
        <div className="orbit-well rounded-xl px-3 py-2.5">
          <div className="mb-2 flex items-baseline justify-between gap-2 text-[12px]">
            <span className="truncate text-fg-muted" title={s.taskName}>
              延迟 · {s.label}
            </span>
            <span className="shrink-0 font-semibold text-fg tabular-nums">
              {s.latencyMs !== null ? `${Math.round(s.latencyMs)} ms` : "-"}
            </span>
          </div>
          <PingBarStrip slot={s} kind="latency" tall />
        </div>

        <div className="orbit-well rounded-xl px-3 py-2.5">
          <div className="mb-2 flex items-baseline justify-between gap-2 text-[12px]">
            <span className="text-fg-muted">丢包</span>
            <span className="shrink-0 font-semibold text-fg tabular-nums">
              {s.lossPercent.toFixed(1)}%
            </span>
          </div>
          <PingBarStrip slot={s} kind="loss" tall />
        </div>
      </div>
    );
  }

  // 2 to 3 slots -> refined twin wells (Latency column | Loss column), matching the same visual weight
  if (slots.length > 1) {
    return (
      <div className="mt-3 grid grid-cols-2 gap-2.5">
        <div className="orbit-well rounded-xl px-3 py-2.5">
          <div className="mb-2 flex items-center justify-between text-[11px] text-fg-subtle">
            <span>延迟</span>
          </div>
          <div className="space-y-2">
            {slots.map((s) => (
              <div key={`lat-${s.taskId}`} className="space-y-1">
                <div className="flex items-center justify-between gap-1.5 text-[11.5px] leading-none">
                  <span
                    className="flex min-w-0 items-center gap-1.5 text-fg-muted"
                    title={`${s.taskName} → ${s.targetLabel}`}
                  >
                    <i
                      className="size-1.5 shrink-0 rounded-full"
                      style={{ backgroundColor: s.color }}
                    />
                    <span className="truncate">{s.label}</span>
                  </span>
                  <span className="shrink-0 font-semibold text-fg tabular-nums">
                    {s.latencyMs !== null ? `${Math.round(s.latencyMs)} ms` : "-"}
                  </span>
                </div>
                <PingBarStrip slot={s} kind="latency" />
              </div>
            ))}
          </div>
        </div>

        <div className="orbit-well rounded-xl px-3 py-2.5">
          <div className="mb-2 flex items-center justify-between text-[11px] text-fg-subtle">
            <span>丢包</span>
          </div>
          <div className="space-y-2">
            {slots.map((s) => (
              <div key={`loss-${s.taskId}`} className="space-y-1">
                <div className="flex items-center justify-between gap-1.5 text-[11.5px] leading-none">
                  <span className="flex min-w-0 items-center gap-1.5 text-fg-muted">
                    <i
                      className="size-1.5 shrink-0 rounded-full"
                      style={{ backgroundColor: s.color }}
                    />
                    <span className="truncate">{s.label}</span>
                  </span>
                  <span className="shrink-0 font-semibold text-fg tabular-nums">
                    {s.lossPercent.toFixed(1)}%
                  </span>
                </div>
                <PingBarStrip slot={s} kind="loss" />
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // Empty / loading state
  return (
    <div className="mt-3 grid grid-cols-2 gap-2.5">
      {["延迟", "丢包"].map((title) => (
        <div key={title} className="orbit-well rounded-xl px-3 py-2.5">
          <div className="mb-2 flex items-baseline justify-between text-[12px]">
            <span className="text-fg-muted">{title}</span>
            <span className="text-fg-subtle tabular-nums">
              {loading ? "..." : "-"}
            </span>
          </div>
          <div className="grid grid-cols-18 gap-[2.5px]">
            {Array.from({ length: 18 }, (_, i) => (
              <span key={i} className="health-bg-0 h-[18px] rounded-[2px]" />
            ))}
          </div>
        </div>
      ))}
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
  const { pingBundles, focusedNodeUuid, setFocusedNodeUuid, goInstance } = useApp();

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
        "orbit-glass orbit-glass-interactive group relative flex cursor-pointer flex-col rounded-2xl p-4 sm:p-[18px]",
        isFocused && "orbit-glass-focused",
        isOffline && "opacity-75"
      )}
    >
      {/* Row 1: Presence Glow Dot + Crisp Title + OS Icon & Flag */}
      <header className="flex items-center justify-between gap-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="relative flex size-5 shrink-0 items-center justify-center rounded-full bg-[var(--well)]">
            {isSyncing ? (
              <span className="animate-sync-dot size-2.5 rounded-full bg-info" />
            ) : (
              <>
                <span
                  className={cn(
                    "size-2.5 rounded-full",
                    node.online ? "bg-ok" : "bg-bad"
                  )}
                />
                {node.online ? (
                  <span className="absolute inset-0 rounded-full bg-ok/20" />
                ) : null}
              </>
            )}
          </span>

          <h3 className="truncate text-[15px] font-semibold tracking-tight text-fg transition-colors group-hover:text-[var(--accent)]">
            {node.name}
          </h3>

          {node.message?.trim() ? (
            <span title={node.message.trim()} className="shrink-0 text-warn">
              <AlertTriangle className="size-3.5" />
            </span>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenPingConfig(node.uuid);
            }}
            className="flex size-6 items-center justify-center rounded-lg text-fg-subtle opacity-0 transition-all hover:bg-[var(--well)] hover:text-fg focus:opacity-100 group-hover:opacity-100"
            title="配置该机 Ping 检测（最多 3 条）"
            aria-label={`配置 ${node.name} 的 Ping 检测`}
          >
            <SlidersHorizontal className="size-3.5" />
          </button>

          <OsIcon os={node.os} className="size-[17px]" />
          <FlagBadge region={node.region} />
        </div>
      </header>

      {/* Row 2: Symmetric Pill Strip (Uptime left | Billing right) */}
      <div className="mt-2.5 flex items-center justify-between gap-2">
        <span
          className={cn(
            "orbit-pill tabular-nums",
            isSyncing && "text-info",
            isOffline && "text-bad"
          )}
        >
          {uptimeBadge}
        </span>

        {priceLabel ? (
          <span className="orbit-pill tabular-nums">{priceLabel}</span>
        ) : null}
      </div>

      {/* Row 3: Borderless 2x2 Metrics Grid (CPU / RAM / Disk / Traffic) */}
      <div className="mt-4 grid grid-cols-2 gap-x-5 gap-y-3.5">
        <MetricRow
          label="CPU"
          percent={isOffline ? 0 : node.cpu}
          sub={`${node.load.toFixed(2)}, ${node.load5.toFixed(2)}, ${node.load15.toFixed(2)}`}
        />
        <MetricRow
          label="内存"
          percent={isOffline ? 0 : memPct}
          sub={`${formatBytes(node.ram)} / ${formatBytes(node.mem_total)}`}
        />
        <MetricRow
          label="硬盘"
          percent={diskPct}
          sub={`${formatBytes(node.disk)} / ${formatBytes(node.disk_total)}`}
        />
        <MetricRow
          label="流量"
          percent={limited ? trafficPct : 0}
          highlightValue={limited}
          sub={
            limited
              ? `${formatBytes(trafficUsed)} / ${formatBytes(node.traffic_limit)}`
              : `${formatBytes(node.net_total_up + node.net_total_down)} 累计`
          }
        />
      </div>

      {/* Row 4: 3 Borderless Recessed Wells (Speed | Total Traffic | Expiry & Remaining Value) */}
      <div className="mt-4 grid grid-cols-3 gap-2">
        <div className="orbit-well flex flex-col justify-center gap-1 rounded-xl px-2.5 py-2 text-[11.5px] tabular-nums">
          <div className="flex items-center gap-1 truncate text-ok">
            <ChevronUp className="size-3.5 shrink-0" />
            <span className="truncate">
              {isOffline ? "0 B/s" : formatBytesPerSecond(node.net_out)}
            </span>
          </div>
          <div className="flex items-center gap-1 truncate text-info">
            <ChevronDown className="size-3.5 shrink-0" />
            <span className="truncate">
              {isOffline ? "0 B/s" : formatBytesPerSecond(node.net_in)}
            </span>
          </div>
        </div>

        <div className="orbit-well flex flex-col justify-center gap-1 rounded-xl px-2.5 py-2 text-[11.5px] text-fg-muted tabular-nums">
          <div className="flex items-center gap-1.5 truncate">
            <ArrowUpFromLine className="size-3 shrink-0 opacity-75" />
            <span className="truncate">{formatBytes(node.net_total_up)}</span>
          </div>
          <div className="flex items-center gap-1.5 truncate">
            <ArrowDownToLine className="size-3 shrink-0 opacity-75" />
            <span className="truncate">{formatBytes(node.net_total_down)}</span>
          </div>
        </div>

        <div className="orbit-well flex flex-col justify-center gap-1 rounded-xl px-2.5 py-2 text-[11.5px] text-fg-muted tabular-nums">
          <div className="flex items-center gap-1.5 truncate">
            <CalendarDays className="size-3 shrink-0 opacity-75" />
            <span
              className={cn(
                "truncate",
                daysLeft !== null && daysLeft !== Infinity && daysLeft <= 7 && "text-bad",
                daysLeft !== null && daysLeft !== Infinity && daysLeft > 7 && daysLeft <= 30 && "text-warn"
              )}
            >
              {remainingDaysText}
            </span>
          </div>
          <div className="flex items-center gap-1.5 truncate">
            <Coins className="size-3 shrink-0 opacity-75" />
            <span className="truncate">
              {paid ? formatMoney(remValue, nodeCurrency) : "-"}
            </span>
          </div>
        </div>
      </div>

      {/* Row 5: Iconic Twin Wells for Ping Latency & Packet Loss (1 to 3 configurable slots) */}
      <PingDualWells slots={slots} loading={Boolean(bundle?.loading)} />
    </article>
  );
}
