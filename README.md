# Komari Orbit

![Komari Orbit Preview](public/preview.png)

A lightweight, luminous glass theme for [Komari Monitor](https://github.com/komari-monitor/komari) (v1.3.0+), featuring:

- **Zero-flash online state**: Parallel WebSocket bootstrap + `syncing / online / offline` tri-state + short-TTL session continuity so refreshing the page never flashes all nodes offline.
- **Luminous Vector Globe + Ping Arcs**: Built with `d3-geo` (orthographic projection) + `world-atlas` TopoJSON + HiDPI Canvas 2D. Lightweight, WebGL-free, light/dark adaptive, with animated great-circle ping arcs colored by real latency/packet loss and bidirectional node focus.
- **Per-node Configurable Ping (up to 3 slots)**: Breaks free from hardcoded carrier slots. Supports auto-selection, global keyword/regex rules, custom labels/colors/thresholds/time windows (`1h`–`24h`), latency aggregation (`latest` / `avg` / `p95`), and per-node override drawer with one-click JSON export for Komari admin `theme_settings`.

## Development

```bash
bun install

# Preview locally with built-in mock nodes & ping arcs
bun run dev

# Proxy live Komari instance for real-data development
VITE_KOMARI_TARGET=https://your-komari.example.com bun run dev
```

## Build & Package

```bash
bun run build
```

Outputs:
- `dist/` — static SPA assets
- `release/komari-theme-orbit-v*.zip` — uploadable Komari theme package (`komari-theme.json`, `preview.png`, `dist/`)

Upload the zip in Komari Admin: **Theme -> Upload ZIP -> Enable**.

## Node Positioning

Each node is placed on the globe by the first rule that matches:

0. A stored position in theme setting **Node Positions** (`nodeGeoJson`) — set by hand, or by IP auto-locate
1. A city in the node **name** (`US-LAX-01`, `Tokyo-2`, `aws us-west-2`)
2. A city in its **tags** (`Oregon;IPv6`)
3. A city in its **group**
4. The default city of its **region flag** (🇺🇸 → Los Angeles)
5. A country name in name / tags / group

City names are recognised in English, Chinese and as IATA codes. A city in the
same country as the node's flag is preferred when several match. The city table
lives in `src/lib/geo/places.ts`.

**IP auto-locate** (theme setting `ipGeoAutoLocate`, off by default): when an admin
opens the theme, IPs of nodes without a stored position are looked up once via
`get.geojs.io`. Only answers with a city and ≤100 km accuracy are kept, rounded to
0.1°, and saved to `nodeGeoJson` on the Komari server. IPs are never stored, and
visitors never make lookups. Existing positions are never overwritten — delete an
entry to have it re-located.

## Compatibility

- Target Komari version: **1.3.0+**
- Data endpoints: `/api/rpc2`, `/api/clients` (WebSocket)
- Admin/terminal paths (`/admin`, `/terminal`) are left untouched for Komari core.
- Retains `Powered by Komari Monitor.` in footer.

## License

MIT
