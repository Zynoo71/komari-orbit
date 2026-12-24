import {
  ASSET_CURRENCIES,
  type AssetCurrency,
  type CardLayout,
  type PingMetricMode,
  type RawThemeSettings,
  type ResolvedThemeSettings,
} from "@/types/komari";

export const APPEARANCE_STORAGE_KEY = "komari-orbit-appearance";
export const CARD_LAYOUT_STORAGE_KEY = "komari-orbit-card-layout";

const DEFAULT_SETTINGS: ResolvedThemeSettings = {
  defaultAppearance: "dark",
  defaultCardLayout: "standard",
  enableBlur: true,
  backgroundImage: "",
  assetCurrency: "CNY",
  showGlobe: true,
  globeAutoRotate: true,
  globeDefaultHub: "Shanghai",
  ipGeoAutoLocate: false,
  nodeGeoJson: "",
  pingWindowHours: 1,
  pingMetricMode: "latest",
  pingRulesJson: "",
  showStatsBar: true,
  showAssets: true,
};

function parseBool(v: unknown, fallback: boolean): boolean {
  if (typeof v === "boolean") return v;
  if (v === "true") return true;
  if (v === "false") return false;
  return fallback;
}

function parseHours(v: unknown, fallback: number): number {
  const n = Number(v);
  if ([1, 3, 6, 12, 24].includes(n)) return n;
  return fallback;
}

function parseMetricMode(v: unknown, fallback: PingMetricMode): PingMetricMode {
  if (v === "latest" || v === "avg" || v === "p95") return v;
  return fallback;
}

function parseCurrency(v: unknown, fallback: AssetCurrency): AssetCurrency {
  if (typeof v === "string" && (ASSET_CURRENCIES as readonly string[]).includes(v)) {
    return v as AssetCurrency;
  }
  return fallback;
}

function parseCardLayout(v: unknown, fallback: CardLayout): CardLayout {
  if (v === "standard" || v === "compact" || v === "list") return v;
  return fallback;
}

export function mergeThemeSettings(raw?: RawThemeSettings | null): ResolvedThemeSettings {
  if (!raw) return { ...DEFAULT_SETTINGS };
  const appearance =
    raw.defaultAppearance === "light" ||
    raw.defaultAppearance === "dark" ||
    raw.defaultAppearance === "system"
      ? raw.defaultAppearance
      : DEFAULT_SETTINGS.defaultAppearance;

  return {
    defaultAppearance: appearance,
    defaultCardLayout: parseCardLayout(
      raw.defaultCardLayout,
      DEFAULT_SETTINGS.defaultCardLayout
    ),
    enableBlur: parseBool(raw.enableBlur, DEFAULT_SETTINGS.enableBlur),
    backgroundImage:
      typeof raw.backgroundImage === "string" ? raw.backgroundImage.trim() : "",
    assetCurrency: parseCurrency(raw.assetCurrency, DEFAULT_SETTINGS.assetCurrency),
    showGlobe: parseBool(raw.showGlobe, DEFAULT_SETTINGS.showGlobe),
    globeAutoRotate: parseBool(raw.globeAutoRotate, DEFAULT_SETTINGS.globeAutoRotate),
    globeDefaultHub:
      typeof raw.globeDefaultHub === "string" && raw.globeDefaultHub.trim()
        ? raw.globeDefaultHub.trim()
        : DEFAULT_SETTINGS.globeDefaultHub,
    ipGeoAutoLocate: parseBool(raw.ipGeoAutoLocate, DEFAULT_SETTINGS.ipGeoAutoLocate),
    nodeGeoJson: typeof raw.nodeGeoJson === "string" ? raw.nodeGeoJson.trim() : "",
    pingWindowHours: parseHours(raw.pingWindowHours, DEFAULT_SETTINGS.pingWindowHours),
    pingMetricMode: parseMetricMode(raw.pingMetricMode, DEFAULT_SETTINGS.pingMetricMode),
    pingRulesJson:
      typeof raw.pingRulesJson === "string" ? raw.pingRulesJson.trim() : "",
    showStatsBar: parseBool(raw.showStatsBar, DEFAULT_SETTINGS.showStatsBar),
    showAssets: parseBool(raw.showAssets, DEFAULT_SETTINGS.showAssets),
  };
}

export function resolveBackground(raw: string, isDark: boolean): string {
  if (!raw.trim()) return "";
  const parts = raw.split("|").map((s) => s.trim());
  if (parts.length === 1) return parts[0];
  return isDark ? parts[1] || parts[0] : parts[0] || parts[1];
}
