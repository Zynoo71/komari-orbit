import { useEffect, useMemo, useRef } from "react";
import { fetchAdminClients } from "@/lib/api";
import {
  locateClientsByIp,
  parseNodeGeoJson,
  serializeNodeGeo,
  type GeoContext,
  type NodeGeoOverrides,
} from "@/lib/geo";
import type { RawThemeSettings } from "@/types/komari";

export type ThemeSettingsPatcher = (
  patch: (latest: RawThemeSettings) => Partial<RawThemeSettings>
) => Promise<void>;

interface UseNodeGeoOptions {
  nodeUuids: string[];
  /** theme_settings.nodeGeoJson as currently loaded */
  nodeGeoJson: string;
  /** Admin session + `ipGeoAutoLocate` switch on + not mock mode */
  autoLocate: boolean;
  patchThemeSettings: ThemeSettingsPatcher;
}

/** Positions already stored win: auto-locate only fills gaps, never overwrites */
const fillGaps = (stored: NodeGeoOverrides, located: NodeGeoOverrides): NodeGeoOverrides => ({
  ...located,
  ...stored,
});

async function autoLocate(uuids: string[], patchThemeSettings: ThemeSettingsPatcher): Promise<void> {
  const wanted = new Set(uuids);
  const clients = (await fetchAdminClients()).filter((client) => wanted.has(client.uuid));
  const located = await locateClientsByIp(clients);
  if (Object.keys(located).length === 0) return;

  // Merge against the server's latest copy, not the one loaded at page open
  await patchThemeSettings((latest) => ({
    nodeGeoJson: serializeNodeGeo(fillGaps(parseNodeGeoJson(latest.nodeGeoJson), located)),
  }));
}

/**
 * Node positions from theme_settings, plus (for admins who opted in) a one-shot
 * IP lookup for nodes that have none yet. Each node is attempted once per page load.
 */
export function useNodeGeo({ nodeUuids, nodeGeoJson, autoLocate: enabled, patchThemeSettings }: UseNodeGeoOptions): GeoContext {
  const geoContext = useMemo<GeoContext>(() => ({ overrides: parseNodeGeoJson(nodeGeoJson) }), [nodeGeoJson]);
  const attempted = useRef(new Set<string>());

  useEffect(() => {
    if (!enabled) return;
    const pending = nodeUuids.filter((uuid) => !geoContext.overrides[uuid] && !attempted.current.has(uuid));
    if (pending.length === 0) return;

    pending.forEach((uuid) => attempted.current.add(uuid));
    autoLocate(pending, patchThemeSettings).catch((err) => console.warn("[orbit-geo] auto-locate failed:", err));
  }, [enabled, nodeUuids, geoContext, patchThemeSettings]);

  return geoContext;
}
