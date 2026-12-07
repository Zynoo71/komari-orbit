import { useEffect, useRef } from "react";
import {
  ArrowUpDown,
  Grid3X3,
  LayoutGrid,
  Rows3,
  Search,
  X,
} from "lucide-react";
import { cn } from "@/lib/cn";
import type { CardLayout } from "@/types/komari";

export type SortKey =
  | "default"
  | "latency"
  | "cpu"
  | "traffic"
  | "expire"
  | "speed";

export type StatusFilter = "all" | "online" | "offline";

const LAYOUT_OPTIONS: Array<{
  value: CardLayout;
  label: string;
  icon: typeof LayoutGrid;
}> = [
  { value: "standard", label: "标准方卡 (4 列)", icon: LayoutGrid },
  { value: "compact", label: "紧凑方卡 (5 列)", icon: Grid3X3 },
  { value: "list", label: "极简列表", icon: Rows3 },
];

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
  cardLayout,
  onCardLayoutChange,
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
  cardLayout: CardLayout;
  onCardLayoutChange: (value: CardLayout) => void;
  totalMatched: number;
}) {
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

      if (e.key === "/" && !inInput && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === "Escape" && document.activeElement === searchInputRef.current) {
        if (search) onSearchChange("");
        searchInputRef.current?.blur();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [search, onSearchChange]);

  return (
    <div className="flex flex-col gap-3 pt-1 sm:flex-row sm:items-center sm:justify-between">
      {/* Left: Minimal text tabs */}
      <div className="flex flex-wrap items-center gap-1">
        <button
          type="button"
          onClick={() => onSelectGroup("ALL")}
          className={cn(
            "rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors",
            selectedGroup === "ALL"
              ? "bg-[var(--well)] text-fg"
              : "text-fg-muted hover:text-fg"
          )}
        >
          全部 <span className="ml-0.5 text-fg-subtle tabular-nums">{totalMatched}</span>
        </button>

        {groups.map((group) => (
          <button
            key={group}
            type="button"
            onClick={() => onSelectGroup(group)}
            className={cn(
              "rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors",
              selectedGroup === group
                ? "bg-[var(--well)] text-fg"
                : "text-fg-muted hover:text-fg"
            )}
          >
            {group}
          </button>
        ))}
      </div>

      {/* Right: Search + Status + Sort + Card Layout Size Switcher */}
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative flex min-w-[150px] flex-1 items-center sm:w-44 sm:flex-initial">
          <Search className="pointer-events-none absolute left-2.5 size-3.5 text-fg-subtle" />
          <input
            ref={searchInputRef}
            type="text"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="筛选节点..."
            className="w-full rounded-lg bg-[var(--well)] py-1.5 pl-8 pr-7 text-xs text-fg placeholder:text-fg-subtle transition-colors focus:bg-[var(--surface-hover)] focus:outline-none focus:ring-1 focus:ring-[var(--border-hover)]"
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
          ) : (
            <kbd className="pointer-events-none absolute right-2 hidden rounded border border-[var(--border)] px-1 text-[10px] font-mono text-fg-subtle sm:inline">
              /
            </kbd>
          )}
        </label>

        <div className="flex items-center rounded-lg bg-[var(--well)] p-0.5 text-xs">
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
                "rounded-md px-2 py-1 text-[11px] font-medium transition-colors",
                statusFilter === val
                  ? "bg-[var(--surface-strong)] text-fg shadow-xs"
                  : "text-fg-muted hover:text-fg"
              )}
            >
              {label}
            </button>
          ))}
        </div>

        <label className="flex items-center gap-1.5 rounded-lg bg-[var(--well)] px-2.5 py-1.5 text-xs text-fg-muted">
          <ArrowUpDown className="size-3 text-fg-subtle" />
          <select
            value={sortBy}
            onChange={(e) => onSortChange(e.target.value as SortKey)}
            className="bg-transparent text-xs text-fg focus:outline-none"
          >
            <option value="default">默认排序</option>
            <option value="latency">延迟最低</option>
            <option value="cpu">CPU 最高</option>
            <option value="traffic">流量占比</option>
            <option value="speed">实时带宽</option>
            <option value="expire">即将到期</option>
          </select>
        </label>

        {/* Card Layout Size Switcher */}
        <div
          className="flex items-center rounded-lg bg-[var(--well)] p-0.5"
          role="group"
          aria-label="卡片排布尺寸"
        >
          {LAYOUT_OPTIONS.map(({ value, label, icon: Icon }) => {
            const active = cardLayout === value;
            return (
              <button
                key={value}
                type="button"
                onClick={() => onCardLayoutChange(value)}
                title={label}
                aria-label={label}
                aria-pressed={active}
                className={cn(
                  "flex size-6.5 items-center justify-center rounded-md transition-colors",
                  active
                    ? "bg-[var(--surface-strong)] text-fg shadow-xs"
                    : "text-fg-muted hover:text-fg"
                )}
              >
                <Icon className="size-3.5" />
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
