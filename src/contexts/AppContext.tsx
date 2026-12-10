import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  enableMockMode,
  fetchMe,
  fetchMetricDefinitions,
  fetchNodes,
  fetchPingHistory,
  fetchPingMetricStats,
  fetchPublicInfo,
  isMockMode,
  saveThemeSettingsToServer,
  tryFetchLatestStatusSnapshot,
} from "@/lib/api";
import { calcOverview, mergeNodes } from "@/lib/metrics";
import {
  createDefaultPingConfig,
  loadLocalPingConfig,
  parsePingConfigJson,
  saveLocalPingConfig,
} from "@/lib/ping-config";
import { computeNodePingBundle } from "@/lib/ping-stats";
import { parsePath, pushRoute } from "@/lib/router";
import {
  APPEARANCE_STORAGE_KEY,
  mergeThemeSettings,
  resolveBackground,
} from "@/lib/theme-settings";
import { mergeFresher } from "@/lib/live-status";
import type { GeoContext } from "@/lib/geo";
import { useNodeGeo, type ThemeSettingsPatcher } from "./useNodeGeo";
import { getLiveWebSocket, readSessionLiveCache } from "@/lib/websocket";
import type {
  Appearance,
  DisplayNode,
  LiveStatusMap,
  MetricDefinition,
  NodeData,
  NodePingBundle,
  OrbitPingConfig,
  PingHistoryResponse,
  PingMetricTaskStats,
  PublicInfo,
  RawThemeSettings,
  ResolvedThemeSettings,
  Route,
} from "@/types/komari";

interface RawPingCacheItem {
  history: PingHistoryResponse;
  metricStats: PingMetricTaskStats[];
  hours: number;
  at: number;
}

interface AppContextValue {
  loading: boolean;
  liveReady: boolean;
  mockActive: boolean;
  isAdmin: boolean;
  error: string | null;
  sitename: string;
  publicInfo: PublicInfo | null;
  settings: ResolvedThemeSettings;
  nodes: DisplayNode[];
  overview: ReturnType<typeof calcOverview>;
  pingRetentionHours: number;
  loadRetentionHours: number;
  pingConfig: OrbitPingConfig;
  hasLocalPingOverride: boolean;
  savingPingConfig: boolean;
  updatePingConfig: (next: OrbitPingConfig) => void;
  resetLocalPingConfig: () => void;
  savePingConfigToServer: () => Promise<void>;
  pingBundles: Record<string, NodePingBundle>;
  /** Node positions from theme_settings, for resolveNodeGeo */
  geoContext: GeoContext;
  pingRefreshNonce: number;
  refreshPingForNode: (nodeUuid?: string) => Promise<void>;
  appearance: Appearance;
  resolvedTheme: "light" | "dark";
  setAppearance: (a: Appearance) => void;
  route: Route;
  goHome: () => void;
  goInstance: (uuid: string) => void;
  focusedNodeUuid: string | null;
  setFocusedNodeUuid: (uuid: string | null) => void;
  refresh: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used inside AppProvider");
  return ctx;
}

function getSystemDark(): boolean {
  if (typeof window === "undefined") return true;
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function readStoredAppearance(fallback: Appearance): Appearance {
  if (typeof window === "undefined") return fallback;
  try {
    const val = localStorage.getItem(APPEARANCE_STORAGE_KEY);
    if (val === "light" || val === "dark" || val === "system") return val;
  } catch {
    /* ignore */
  }
  return fallback;
}

function calcRetentionHours(defs: MetricDefinition[], keys: string[]): number {
  if (!defs.length) return 24;
  const map = new Map(defs.map((d) => [d.name, d.retention_days]));
  const values = keys.map((k) => map.get(k) ?? 0);
  return Math.min(...values) * 24;
}

export function AppProvider({ children }: { children: ReactNode }) {
  // Hydrate immediately from recent sessionStorage cache (<= 45s) so F5 refresh never flashes offline
  const initialCachedLive = useMemo(() => readSessionLiveCache(), []);

  const [loading, setLoading] = useState(true);
  const [liveReady, setLiveReady] = useState(Boolean(initialCachedLive));
  const [mockActive, setMockActive] = useState(isMockMode());
  const [isAdmin, setIsAdmin] = useState(false);
  const [savingPingConfig, setSavingPingConfig] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [publicInfo, setPublicInfo] = useState<PublicInfo | null>(null);
  const [rawNodes, setRawNodes] = useState<NodeData[]>([]);
  const [liveMap, setLiveMap] = useState<LiveStatusMap | null>(initialCachedLive);
  const [pingRetentionHours, setPingRetentionHours] = useState(24);
  const [loadRetentionHours, setLoadRetentionHours] = useState(24);
  const [route, setRoute] = useState<Route>(() =>
    typeof window === "undefined"
      ? { name: "home" }
      : parsePath(window.location.pathname)
  );
  const [focusedNodeUuid, setFocusedNodeUuid] = useState<string | null>(null);
  const [systemDark, setSystemDark] = useState(getSystemDark);
  const [appearance, setAppearanceState] = useState<Appearance>(() =>
    readStoredAppearance("dark")
  );
  const [localPingConfig, setLocalPingConfig] = useState<OrbitPingConfig | null>(null);
  const [rawPingMap, setRawPingMap] = useState<Record<string, RawPingCacheItem>>({});
  const rawPingRef = useRef(rawPingMap);
  rawPingRef.current = rawPingMap;
  const [pingLoadingSet, setPingLoadingSet] = useState<Set<string>>(() => new Set());
  const [pingRefreshNonce, setPingRefreshNonce] = useState(0);
  const inFlightPingRef = useRef<Set<string>>(new Set());
  const refreshSeqRef = useRef(0);

  const settings = useMemo(
    () => mergeThemeSettings(publicInfo?.theme_settings),
    [publicInfo]
  );

  // Base ping config comes from Komari admin theme_settings (pingRulesJson)
  const adminPingConfig = useMemo(() => {
    const base = createDefaultPingConfig(settings);
    return parsePingConfigJson(settings.pingRulesJson, base) ?? base;
  }, [settings]);

  // Load any local preview override once adminPingConfig is ready
  useEffect(() => {
    const stored = loadLocalPingConfig(adminPingConfig);
    if (stored) setLocalPingConfig(stored);
  }, [adminPingConfig]);

  const pingConfig = localPingConfig ?? adminPingConfig;

  const updatePingConfig = useCallback((next: OrbitPingConfig) => {
    setLocalPingConfig(next);
    saveLocalPingConfig(next);
  }, []);

  const resetLocalPingConfig = useCallback(() => {
    setLocalPingConfig(null);
    saveLocalPingConfig(null);
  }, []);

  /**
   * Read-modify-write of theme_settings on the Komari server. Always merges into
   * the server's latest copy so independent saves (ping config, node positions,
   * Komari's own settings page) never clobber each other.
   */
  const patchThemeSettings = useCallback<ThemeSettingsPatcher>(async (patch) => {
    const latest: RawThemeSettings = (await fetchPublicInfo()).theme_settings ?? {};
    const next = { ...latest, ...patch(latest) };
    await saveThemeSettingsToServer("orbit", next);
    setPublicInfo((prev) => (prev ? { ...prev, theme_settings: next } : prev));
  }, []);

  const savePingConfigToServer = useCallback(async () => {
    setSavingPingConfig(true);
    try {
      await patchThemeSettings(() => ({
        pingWindowHours: String(pingConfig.windowHours),
        pingMetricMode: pingConfig.metricMode,
        pingRulesJson: JSON.stringify(pingConfig),
      }));
      setLocalPingConfig(null);
      saveLocalPingConfig(null);
    } finally {
      setSavingPingConfig(false);
    }
  }, [patchThemeSettings, pingConfig]);

  const resolvedTheme: "light" | "dark" =
    appearance === "system" ? (systemDark ? "dark" : "light") : appearance;

  const setAppearance = useCallback((next: Appearance) => {
    setAppearanceState(next);
    try {
      localStorage.setItem(APPEARANCE_STORAGE_KEY, next);
    } catch {
      /* ignore */
    }
  }, []);

  const applyLiveFrame = useCallback((frame: LiveStatusMap) => {
    setLiveMap((prev) => mergeFresher(prev, frame));
    setLiveReady(true);
  }, []);

  const refresh = useCallback(async () => {
    const seq = ++refreshSeqRef.current;
    try {
      setError(null);
      const [pub, nodesData, defs, snapshot, me] = await Promise.all([
        fetchPublicInfo(),
        fetchNodes(),
        fetchMetricDefinitions().catch(() => [] as MetricDefinition[]),
        tryFetchLatestStatusSnapshot(),
        fetchMe(),
      ]);
      if (seq !== refreshSeqRef.current) return;

      setIsAdmin(Boolean(me?.logged_in));
      setPublicInfo(pub);
      setRawNodes(nodesData);
      if (defs.length) {
        setPingRetentionHours(calcRetentionHours(defs, ["ping.latency_ms"]));
        setLoadRetentionHours(
          calcRetentionHours(defs, [
            "cpu.usage",
            "memory.used",
            "disk.used",
            "net.in.rate",
            "net.out.rate",
          ])
        );
      }
      if (snapshot) {
        applyLiveFrame(snapshot);
      }
      const nextAppearance = readStoredAppearance(
        mergeThemeSettings(pub.theme_settings).defaultAppearance
      );
      setAppearanceState(nextAppearance);
    } catch (err) {
      if (seq !== refreshSeqRef.current) return;
      // In local Vite dev mode without a Komari proxy target, fall back smoothly to demo mock data
      // (also handles React StrictMode double-invoke where an earlier attempt already flipped mockMode)
      if (import.meta.env.DEV) {
        enableMockMode();
        setMockActive(true);
        setIsAdmin(true);
        setError(null);
        const [pub, nodesData, defs] = await Promise.all([
          fetchPublicInfo(),
          fetchNodes(),
          fetchMetricDefinitions(),
        ]);
        if (seq !== refreshSeqRef.current) return;
        setPublicInfo(pub);
        setRawNodes(nodesData);
        setPingRetentionHours(calcRetentionHours(defs, ["ping.latency_ms"]));
        setLoadRetentionHours(24);
        getLiveWebSocket().startMockStream();
      } else {
        setError(err instanceof Error ? err.message : "加载节点数据失败");
      }
    } finally {
      if (seq === refreshSeqRef.current) {
        setLoading(false);
      }
    }
  }, [applyLiveFrame]);

  // Bootstrap HTTP + WebSocket IN PARALLEL so WS first frame arrives as early as possible
  useEffect(() => {
    const ws = getLiveWebSocket();
    const unsub = ws.subscribe(applyLiveFrame);
    ws.connect();
    void refresh();

    // Safety fallback: if WS has not delivered after 4s, exit syncing state cleanly
    const liveTimeout = window.setTimeout(() => {
      setLiveReady(true);
    }, 4000);

    const onPop = () => setRoute(parsePath(window.location.pathname));
    window.addEventListener("popstate", onPop);

    const mql = window.matchMedia("(prefers-color-scheme: dark)");
    const onScheme = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mql.addEventListener("change", onScheme);

    return () => {
      window.clearTimeout(liveTimeout);
      unsub();
      ws.disconnect();
      window.removeEventListener("popstate", onPop);
      mql.removeEventListener("change", onScheme);
    };
  }, [applyLiveFrame, refresh]);

  // Sync dark mode, blur attribute, and custom background
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("dark", resolvedTheme === "dark");
    root.style.colorScheme = resolvedTheme;
    root.dataset.blur = settings.enableBlur ? "on" : "off";

    const bg = resolveBackground(settings.backgroundImage, resolvedTheme === "dark");
    root.dataset.hasBg = bg ? "on" : "off";
    const el = document.getElementById("theme-background");
    if (el) {
      if (bg) {
        el.style.backgroundImage = `url(${JSON.stringify(bg)})`;
        el.style.opacity = "1";
      } else {
        el.style.backgroundImage = "";
        el.style.opacity = "0";
      }
    }
  }, [resolvedTheme, settings.enableBlur, settings.backgroundImage]);

  const nodes = useMemo(
    () =>
      mergeNodes(rawNodes, liveMap, liveReady).sort((a, b) => a.weight - b.weight),
    [rawNodes, liveMap, liveReady]
  );

  const overview = useMemo(
    () => calcOverview(nodes, settings.assetCurrency, liveReady),
    [nodes, settings.assetCurrency, liveReady]
  );

  // Fetch & refresh ping records for all nodes using configured windowHours
  useEffect(() => {
    if (!rawNodes.length || pingRetentionHours < 1) return;
    let cancelled = false;
    const hours = Math.min(pingConfig.windowHours, Math.max(1, pingRetentionHours));

    const fetchNodePing = async (uuid: string, force = false) => {
      const existing = rawPingRef.current[uuid];
      if (!force && existing && existing.hours === hours && Date.now() - existing.at < 55_000) {
        return;
      }
      const key = `${uuid}:${hours}`;
      if (inFlightPingRef.current.has(key)) return;
      inFlightPingRef.current.add(key);

      setPingLoadingSet((prev) => {
        const next = new Set(prev);
        next.add(uuid);
        return next;
      });

      try {
        const [history, statsRes] = await Promise.all([
          fetchPingHistory(uuid, hours),
          fetchPingMetricStats(uuid, hours, 6000).catch(() => ({ stats: [] })),
        ]);
        if (cancelled) return;
        setRawPingMap((prev) => ({
          ...prev,
          [uuid]: {
            history,
            metricStats: statsRes.stats,
            hours,
            at: Date.now(),
          },
        }));
      } catch {
        /* keep previous ping cache */
      } finally {
        inFlightPingRef.current.delete(key);
        if (!cancelled) {
          setPingLoadingSet((prev) => {
            const next = new Set(prev);
            next.delete(uuid);
            return next;
          });
        }
      }
    };

    // Bounded concurrency (4 at a time) to stay gentle on Komari backend
    const runBatch = async (force = false) => {
      const queue = rawNodes.map((n) => n.uuid);
      const workers = Array.from({ length: Math.min(4, queue.length) }, async () => {
        while (queue.length && !cancelled) {
          const uuid = queue.shift();
          if (uuid) await fetchNodePing(uuid, force);
        }
      });
      await Promise.all(workers);
    };

    void runBatch(false);
    const timer = window.setInterval(() => {
      void runBatch(true);
    }, 60_000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [rawNodes, pingConfig.windowHours, pingRetentionHours]);

  const refreshPingForNode = useCallback(
    async (nodeUuid?: string) => {
      const hours = Math.min(pingConfig.windowHours, Math.max(1, pingRetentionHours));
      const targets = nodeUuid ? [nodeUuid] : rawNodes.map((n) => n.uuid);
      await Promise.all(
        targets.map(async (uuid) => {
          try {
            const [history, statsRes] = await Promise.all([
              fetchPingHistory(uuid, hours),
              fetchPingMetricStats(uuid, hours, 6000).catch(() => ({ stats: [] })),
            ]);
            setRawPingMap((prev) => ({
              ...prev,
              [uuid]: {
                history,
                metricStats: statsRes.stats,
                hours,
                at: Date.now(),
              },
            }));
          } catch {
            /* ignore transient fetch error */
          }
        })
      );
      setPingRefreshNonce((n) => n + 1);
    },
    [pingConfig.windowHours, pingRetentionHours, rawNodes]
  );

  const nodeUuids = useMemo(() => rawNodes.map((node) => node.uuid), [rawNodes]);
  const geoContext = useNodeGeo({
    nodeUuids,
    nodeGeoJson: settings.nodeGeoJson,
    autoLocate: isAdmin && !mockActive && settings.ipGeoAutoLocate,
    patchThemeSettings,
  });

  // Recompute resolved ping slots (max 3 per node) immediately when config changes
  const pingBundles = useMemo(() => {
    const out: Record<string, NodePingBundle> = {};
    for (const node of nodes) {
      const cached = rawPingMap[node.uuid];
      out[node.uuid] = computeNodePingBundle(
        node.uuid,
        node.name,
        cached?.history ?? null,
        cached?.metricStats ?? [],
        pingConfig,
        settings.globeDefaultHub,
        pingLoadingSet.has(node.uuid) && !cached,
        nodes,
        geoContext
      );
    }
    return out;
  }, [nodes, rawPingMap, pingConfig, settings.globeDefaultHub, pingLoadingSet, geoContext]);

  const goHome = useCallback(() => {
    pushRoute({ name: "home" });
  }, []);

  const goInstance = useCallback((uuid: string) => {
    pushRoute({ name: "instance", uuid });
  }, []);

  useEffect(() => {
    const baseTitle = publicInfo?.sitename || "Komari Orbit";
    if (route.name === "instance") {
      const found = nodes.find((n) => n.uuid === route.uuid);
      document.title = found ? `${found.name} · ${baseTitle}` : baseTitle;
    } else {
      document.title = baseTitle;
    }
  }, [publicInfo, route, nodes]);

  const value: AppContextValue = {
    loading,
    liveReady,
    mockActive,
    isAdmin,
    error,
    sitename: publicInfo?.sitename || "Komari Orbit",
    publicInfo,
    settings,
    nodes,
    overview,
    pingRetentionHours,
    loadRetentionHours,
    pingConfig,
    hasLocalPingOverride: Boolean(localPingConfig),
    savingPingConfig,
    updatePingConfig,
    resetLocalPingConfig,
    savePingConfigToServer,
    pingBundles,
    geoContext,
    pingRefreshNonce,
    refreshPingForNode,
    appearance,
    resolvedTheme,
    setAppearance,
    route,
    goHome,
    goInstance,
    focusedNodeUuid,
    setFocusedNodeUuid,
    refresh,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
