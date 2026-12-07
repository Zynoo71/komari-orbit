import { useEffect, useMemo, useState } from "react";
import { useApp } from "@/contexts/AppContext";
import { getDaysUntilExpired } from "@/lib/billing";
import { getTrafficUsedPercentage } from "@/lib/metrics";
import { getRegionLabel } from "@/lib/region";
import { CARD_LAYOUT_STORAGE_KEY } from "@/lib/theme-settings";
import type { CardLayout } from "@/types/komari";
import { CompactNodeCard, NodeCard, NodeListView } from "./NodeCard";
import { OrbitGlobe } from "./OrbitGlobe";
import { StatsBar } from "./StatsBar";
import { Toolbar, type SortKey, type StatusFilter } from "./Toolbar";

function readStoredLayout(fallback: CardLayout): CardLayout {
  if (typeof window === "undefined") return fallback;
  try {
    const val = localStorage.getItem(CARD_LAYOUT_STORAGE_KEY);
    if (val === "standard" || val === "compact" || val === "list") return val;
  } catch {
    /* ignore */
  }
  return fallback;
}

export function HomePage({
  onOpenPingConfig,
}: {
  onOpenPingConfig: (nodeUuid?: string) => void;
}) {
  const { nodes, pingBundles, settings, error, loading, refresh } = useApp();

  const [selectedGroup, setSelectedGroup] = useState("ALL");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [sortBy, setSortBy] = useState<SortKey>("default");
  const [cardLayout, setCardLayoutState] = useState<CardLayout>(() =>
    readStoredLayout(settings.defaultCardLayout)
  );

  useEffect(() => {
    setCardLayoutState(readStoredLayout(settings.defaultCardLayout));
  }, [settings.defaultCardLayout]);

  const setCardLayout = (next: CardLayout) => {
    setCardLayoutState(next);
    try {
      localStorage.setItem(CARD_LAYOUT_STORAGE_KEY, next);
    } catch {
      /* ignore */
    }
  };

  const groups = useMemo(() => {
    const set = new Set<string>();
    for (const n of nodes) {
      if (n.group?.trim()) set.add(n.group.trim());
    }
    return [...set];
  }, [nodes]);

  const filteredNodes = useMemo(() => {
    const keyword = search.trim().toLowerCase();

    const matched = nodes.filter((node) => {
      if (selectedGroup !== "ALL" && node.group?.trim() !== selectedGroup) {
        return false;
      }
      if (statusFilter === "online" && node.presence !== "online") return false;
      if (statusFilter === "offline" && node.presence !== "offline") return false;
      if (keyword) {
        const hay = [
          node.name,
          node.group,
          node.tags,
          node.region,
          getRegionLabel(node.region),
          node.os,
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(keyword)) return false;
      }
      return true;
    });

    if (sortBy === "default") return matched;

    return [...matched].sort((a, b) => {
      switch (sortBy) {
        case "latency": {
          const la = pingBundles[a.uuid]?.avgLatencyMs ?? Number.POSITIVE_INFINITY;
          const lb = pingBundles[b.uuid]?.avgLatencyMs ?? Number.POSITIVE_INFINITY;
          return la - lb;
        }
        case "cpu":
          return b.cpu - a.cpu;
        case "traffic":
          return getTrafficUsedPercentage(b) - getTrafficUsedPercentage(a);
        case "speed":
          return b.net_in + b.net_out - (a.net_in + a.net_out);
        case "expire": {
          const da = getDaysUntilExpired(a.expired_at) ?? Number.POSITIVE_INFINITY;
          const db = getDaysUntilExpired(b.expired_at) ?? Number.POSITIVE_INFINITY;
          return da - db;
        }
        default:
          return a.weight - b.weight;
      }
    });
  }, [nodes, selectedGroup, statusFilter, search, sortBy, pingBundles]);

  if (loading && nodes.length === 0) {
    return (
      <div className="space-y-5">
        <div className="orbit-glass h-80 animate-pulse rounded-3xl" />
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="orbit-glass h-72 animate-pulse rounded-2xl" />
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="orbit-glass rounded-2xl p-10 text-center">
        <p className="text-sm text-bad">{error}</p>
        <button
          type="button"
          onClick={() => void refresh()}
          className="orbit-btn orbit-btn-primary mt-4"
        >
          重试连接
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {settings.showGlobe ? <OrbitGlobe /> : <StatsBar />}

      <Toolbar
        groups={groups}
        selectedGroup={selectedGroup}
        onSelectGroup={setSelectedGroup}
        search={search}
        onSearchChange={setSearch}
        statusFilter={statusFilter}
        onStatusFilterChange={setStatusFilter}
        sortBy={sortBy}
        onSortChange={setSortBy}
        cardLayout={cardLayout}
        onCardLayoutChange={setCardLayout}
        totalMatched={filteredNodes.length}
      />

      {filteredNodes.length > 0 ? (
        cardLayout === "list" ? (
          <div key="layout-list" className="orbit-view-enter">
            <NodeListView
              nodes={filteredNodes}
              onOpenPingConfig={(uuid) => onOpenPingConfig(uuid)}
            />
          </div>
        ) : cardLayout === "compact" ? (
          <div
            key="layout-compact"
            className="orbit-view-enter grid grid-cols-1 gap-2.5 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5"
          >
            {filteredNodes.map((node) => (
              <CompactNodeCard
                key={node.uuid}
                node={node}
                onOpenPingConfig={(uuid) => onOpenPingConfig(uuid)}
              />
            ))}
          </div>
        ) : (
          <div
            key="layout-standard"
            className="orbit-view-enter grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
          >
            {filteredNodes.map((node) => (
              <NodeCard
                key={node.uuid}
                node={node}
                onOpenPingConfig={(uuid) => onOpenPingConfig(uuid)}
              />
            ))}
          </div>
        )
      ) : (
        <div className="orbit-glass rounded-2xl p-12 text-center">
          <p className="text-sm font-medium">没有符合条件的节点</p>
          <p className="mt-1 text-xs text-fg-muted">
            可尝试清空关键词或切换回“全部”
          </p>
        </div>
      )}
    </div>
  );
}
