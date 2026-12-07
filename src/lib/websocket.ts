import { isMockMode } from "./api";
import { convertNodeStatsToLiveStatus } from "./metrics";
import { createMockLiveMap } from "./mock-data";
import type { LiveStatusMap, NodeStats } from "@/types/komari";

type Listener = (data: LiveStatusMap) => void;

type LivePayload =
  | {
      status: "success";
      data: {
        online: string[];
        data: Record<string, NodeStats>;
      };
    }
  | {
      status: "error";
      error: string;
    };

const SESSION_CACHE_KEY = "komari-orbit-live-cache-v1";
const SESSION_CACHE_TTL_MS = 45_000;

export function readSessionLiveCache(): LiveStatusMap | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(SESSION_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { at: number; map: LiveStatusMap };
    if (!parsed?.map || Date.now() - parsed.at > SESSION_CACHE_TTL_MS) {
      return null;
    }
    return parsed.map;
  } catch {
    return null;
  }
}

export function writeSessionLiveCache(map: LiveStatusMap): void {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.setItem(
      SESSION_CACHE_KEY,
      JSON.stringify({ at: Date.now(), map })
    );
  } catch {
    /* ignore */
  }
}

class LiveWebSocketClient {
  private ws: WebSocket | null = null;
  private listeners = new Set<Listener>();
  private reconnectAttempts = 0;
  private maxReconnectAttempts = 15;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private mockTimer: ReturnType<typeof setInterval> | null = null;
  private intentionalClose = false;

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  connect(): void {
    if (typeof window === "undefined") return;
    if (isMockMode()) {
      this.startMockStream();
      return;
    }
    if (this.ws && this.ws.readyState < WebSocket.CLOSING) return;

    this.intentionalClose = false;
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const url = `${protocol}//${window.location.host}/api/clients`;

    try {
      const socket = new WebSocket(url);
      this.ws = socket;

      socket.onopen = () => {
        if (this.ws !== socket || this.intentionalClose) {
          socket.close();
          return;
        }
        this.reconnectAttempts = 0;
        this.requestUpdate();
        this.startPolling();
      };

      socket.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data as string) as LivePayload;
          if (payload.status !== "success") return;

          const onlineSet = new Set(payload.data.online ?? []);
          const map: LiveStatusMap = {};
          for (const [uuid, stats] of Object.entries(payload.data.data ?? {})) {
            map[uuid] = convertNodeStatsToLiveStatus(stats, onlineSet.has(uuid));
          }
          // Ensure nodes present in online list without data entry are still marked online
          for (const uuid of onlineSet) {
            if (!map[uuid]) {
              map[uuid] = {
                time: new Date().toISOString(),
                cpu: 0,
                ram: 0,
                load: 0,
                load5: 0,
                load15: 0,
                disk: 0,
                net_in: 0,
                net_out: 0,
                net_total_up: 0,
                net_total_down: 0,
                process: 0,
                connections: 0,
                connections_udp: 0,
                online: true,
                uptime: 0,
                message: "",
              };
            }
          }
          writeSessionLiveCache(map);
          this.emit(map);
        } catch (err) {
          console.error("[orbit-ws] parse error:", err);
        }
      };

      socket.onclose = () => {
        this.stopPolling();
        if (this.ws === socket) {
          this.ws = null;
          if (!this.intentionalClose) this.scheduleReconnect();
        }
      };

      socket.onerror = () => {
        /* handled by onclose */
      };
    } catch {
      this.scheduleReconnect();
    }
  }

  startMockStream(): void {
    this.disconnect();
    this.intentionalClose = false;
    const push = () => {
      const map = createMockLiveMap();
      writeSessionLiveCache(map);
      this.emit(map);
    };
    push();
    this.mockTimer = setInterval(push, 2000);
  }

  disconnect(): void {
    this.intentionalClose = true;
    this.stopPolling();
    if (this.mockTimer) {
      clearInterval(this.mockTimer);
      this.mockTimer = null;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      const socket = this.ws;
      this.ws = null;
      if (socket.readyState === WebSocket.CONNECTING) {
        socket.onopen = () => socket.close();
        socket.onmessage = null;
        socket.onclose = null;
        socket.onerror = null;
      } else if (socket.readyState < WebSocket.CLOSING) {
        socket.close();
      }
    }
  }

  private emit(map: LiveStatusMap): void {
    this.listeners.forEach((fn) => fn(map));
  }

  private requestUpdate(): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send("get");
    }
  }

  private startPolling(): void {
    this.stopPolling();
    this.pollTimer = setInterval(() => this.requestUpdate(), 2000);
  }

  private stopPolling(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  private scheduleReconnect(): void {
    if (isMockMode()) return;
    if (this.reconnectAttempts >= this.maxReconnectAttempts) return;
    this.reconnectAttempts += 1;
    const delay = Math.min(800 * 1.6 ** (this.reconnectAttempts - 1), 12_000);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }
}

let singleton: LiveWebSocketClient | null = null;

export function getLiveWebSocket(): LiveWebSocketClient {
  if (!singleton) singleton = new LiveWebSocketClient();
  return singleton;
}
