import {
  Activity,
  ArrowDown,
  ArrowUp,
  Database,
  Server,
  WalletCards,
} from "lucide-react";
import { useApp } from "@/contexts/AppContext";
import { formatMoney } from "@/lib/billing";
import { cn } from "@/lib/cn";
import {
  formatBytes,
  formatBytesInUnit,
  formatBytesPerSecond,
  formatBytesSplit,
} from "@/lib/format";
import { AnimatedNumber } from "./AnimatedNumber";

const fmtInt = (v: number) => String(Math.max(0, Math.round(v)));

function StatCell({
  icon,
  label,
  value,
  unit,
  valueClass,
  sub,
}: {
  icon: React.ReactNode;
  label: string;
  value: React.ReactNode;
  unit?: string;
  valueClass?: string;
  sub: React.ReactNode;
}) {
  return (
    <div className="min-w-0 px-4 py-3.5 sm:px-5">
      <div className="mb-1.5 flex items-center justify-between text-xs text-fg-muted">
        <span className="font-medium">{label}</span>
        <span className="opacity-75">{icon}</span>
      </div>
      <div className="flex items-baseline gap-1.5">
        <span
          className={cn(
            "truncate text-2xl font-semibold leading-none tracking-tight tabular-nums sm:text-[26px]",
            valueClass
          )}
        >
          {value}
        </span>
        {unit ? (
          <span className="shrink-0 text-xs font-medium text-fg-muted">
            {unit}
          </span>
        ) : null}
      </div>
      <div className="mt-2 flex items-center gap-2.5 truncate text-[11px] text-fg-muted">
        {sub}
      </div>
    </div>
  );
}

export function StatsBar() {
  const { overview, settings } = useApp();
  if (!settings.showStatsBar) return null;

  const traffic = formatBytesSplit(overview.trafficTotal);
  const cols = settings.showAssets ? "lg:grid-cols-4" : "lg:grid-cols-3";

  return (
    <section
      className={cn(
        "orbit-glass grid grid-cols-2 divide-x divide-y divide-[var(--border)] overflow-hidden rounded-2xl lg:divide-y-0",
        cols
      )}
      aria-label="集群总览"
    >
      <StatCell
        icon={<Server className="size-4 text-[var(--accent)]" />}
        label="在线节点"
        value={
          !overview.liveReady && overview.online === 0 ? (
            "同步中"
          ) : (
            <AnimatedNumber value={overview.online} format={fmtInt} duration={420} />
          )
        }
        unit={
          !overview.liveReady && overview.online === 0
            ? `(${overview.total} 台)`
            : `/ ${overview.total} 台`
        }
        valueClass={
          !overview.liveReady && overview.online === 0
            ? "text-info text-lg sm:text-xl"
            : "text-ok"
        }
        sub={
          !overview.liveReady && overview.syncing > 0 ? (
            <span className="inline-flex items-center gap-1.5 text-info">
              <span className="animate-sync-dot size-1.5 rounded-full bg-info" />
              正在建立实时遥测连接...
            </span>
          ) : overview.offline > 0 ? (
            <span className="text-bad">{overview.offline} 台离线</span>
          ) : (
            <span className="text-ok">全部节点运行正常</span>
          )
        }
      />

      {settings.showAssets ? (
        <StatCell
          icon={<WalletCards className="size-4 text-warn" />}
          label="在线资产"
          value={
            <AnimatedNumber
              value={overview.totalValue}
              format={(v) => formatMoney(v, overview.currency)}
            />
          }
          sub={
            <>
              <span>
                剩余{" "}
                <AnimatedNumber
                  value={overview.remainingValue}
                  format={(v) => formatMoney(v, overview.currency)}
                />
              </span>
              <span className="text-fg-subtle">·</span>
              <span>
                月均{" "}
                <AnimatedNumber
                  value={overview.monthlyEquivalent}
                  format={(v) => formatMoney(v, overview.currency)}
                />
              </span>
            </>
          }
        />
      ) : null}

      <StatCell
        icon={<Database className="size-4 text-info" />}
        label="累计流量"
        value={
          <AnimatedNumber
            value={overview.trafficTotal}
            format={(v) => formatBytesInUnit(Math.max(0, v), traffic.unit)}
          />
        }
        unit={traffic.unit}
        sub={
          <>
            <span className="inline-flex items-center gap-0.5 text-ok tabular-nums">
              <ArrowUp className="size-3" />
              <AnimatedNumber value={overview.trafficUp} format={formatBytes} />
            </span>
            <span className="inline-flex items-center gap-0.5 text-info tabular-nums">
              <ArrowDown className="size-3" />
              <AnimatedNumber value={overview.trafficDown} format={formatBytes} />
            </span>
          </>
        }
      />

      <StatCell
        icon={<Activity className="size-4 text-ok" />}
        label="实时带宽"
        value={
          <AnimatedNumber
            value={overview.speedUp + overview.speedDown}
            format={formatBytesPerSecond}
          />
        }
        sub={
          <>
            <span className="inline-flex items-center gap-0.5 text-ok tabular-nums">
              <ArrowUp className="size-3" />
              <AnimatedNumber value={overview.speedUp} format={formatBytesPerSecond} />
            </span>
            <span className="inline-flex items-center gap-0.5 text-info tabular-nums">
              <ArrowDown className="size-3" />
              <AnimatedNumber value={overview.speedDown} format={formatBytesPerSecond} />
            </span>
          </>
        }
      />
    </section>
  );
}
