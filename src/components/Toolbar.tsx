import { ArrowUpDown, Search, X } from "lucide-react";
import { cn } from "@/lib/cn";

export type SortKey =
  | "default"
  | "latency"
  | "cpu"
  | "traffic"
  | "expire"
  | "speed";

export type StatusFilter = "all" | "online" | "offline";

export function Toolbar({
  groups,
  selectedGroup,
  onSelectGroup,
  search,
  onSearchChange,
  statusFilter,
  onStatusFilterChange,
  sortBy,
  onSortChange,
  totalMatched,
}: {
  groups: string[];
  selectedGroup: string;
  onSelectGroup: (group: string) => void;
  search: string;
  onSearchChange: (value: string) => void;
  statusFilter: StatusFilter;
  onStatusFilterChange: (value: StatusFilter) => void;
  sortBy: SortKey;
  onSortChange: (value: SortKey) => void;
  totalMatched: number;
}) {
  return (
    <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
      {/* Left: Group Pills */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => onSelectGroup("ALL")}
          className={cn(
            "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
            selectedGroup === "ALL"
              ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
              : "border-[var(--border)] bg-[var(--surface)] text-fg-muted hover:text-fg"
          )}
        >
          全部节点 ({totalMatched})
        </button>

        {groups.map((group) => (
          <button
            key={group}
            type="button"
            onClick={() => onSelectGroup(group)}
            className={cn(
              "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
              selectedGroup === group
                ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                : "border-[var(--border)] bg-[var(--surface)] text-fg-muted hover:text-fg"
            )}
          >
            {group}
          </button>
        ))}
      </div>

      {/* Right: Search + Status Filter + Sort */}
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative flex min-w-[170px] flex-1 items-center sm:w-48 sm:flex-initial">
          <Search className="pointer-events-none absolute left-2.5 size-3.5 text-fg-subtle" />
          <input
            type="text"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="搜索节点 / 地区 / 标签"
            className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] py-1.5 pl-8 pr-7 text-xs text-fg placeholder:text-fg-subtle focus:border-[var(--accent)] focus:outline-none"
          />
          {search ? (
            <button
              type="button"
              onClick={() => onSearchChange("")}
              className="absolute right-2 text-fg-subtle hover:text-fg"
              aria-label="清空搜索"
            >
              <X className="size-3.5" />
            </button>
          ) : null}
        </label>

        <div className="flex items-center rounded-xl border border-[var(--border)] bg-[var(--surface)] p-0.5 text-xs">
          {(
            [
              ["all", "全部"],
              ["online", "在线"],
              ["offline", "离线"],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => onStatusFilterChange(val)}
              className={cn(
                "rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors",
                statusFilter === val
                  ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                  : "text-fg-muted hover:text-fg"
              )}
            >
              {label}
            </button>
          ))}
        </div>

        <label className="flex items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs text-fg-muted">
          <ArrowUpDown className="size-3.5 text-fg-subtle" />
          <select
            value={sortBy}
            onChange={(e) => onSortChange(e.target.value as SortKey)}
            className="bg-transparent text-xs text-fg focus:outline-none"
          >
            <option value="default">默认权重</option>
            <option value="latency">平均延迟</option>
            <option value="cpu">CPU 占用</option>
            <option value="traffic">流量占比</option>
            <option value="speed">实时带宽</option>
            <option value="expire">即将到期</option>
          </select>
        </label>
      </div>
    </div>
  );
}
