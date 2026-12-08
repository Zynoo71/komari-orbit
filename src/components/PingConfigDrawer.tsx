import { useEffect, useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  CloudUpload,
  ExternalLink,
  Globe,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Server,
  Trash2,
  X,
} from "lucide-react";
import { useApp } from "@/contexts/AppContext";
import {
  addAdminPingTask,
  editAdminPingTask,
  fetchAdminClients,
  fetchAdminPingTasks,
} from "@/lib/api";
import { cn } from "@/lib/cn";
import {
  DEFAULT_THRESHOLDS,
  inferDefaultLabel,
  MAX_NODE_PING_SLOTS,
  SLOT_PALETTE,
} from "@/lib/ping-config";
import { findMatchedPeerNode } from "@/lib/ping-stats";
import type {
  AdminClientInfo,
  AdminPingProtocol,
  AdminPingTask,
  NodePingSlotOverride,
  OrbitPingConfig,
  PingMetricMode,
  PingThresholds,
} from "@/types/komari";
import { FlagBadge } from "./FlagBadge";

type DrawerTab = "node" | "global";
type CreateTargetKind = "node" | "url";

const WINDOW_OPTIONS = [1, 3, 6, 12, 24] as const;
const INTERVAL_PRESETS = [30, 60, 120, 300] as const;

function cloneConfig(cfg: OrbitPingConfig): OrbitPingConfig {
  return JSON.parse(JSON.stringify(cfg)) as OrbitPingConfig;
}

function extractTargetHost(rawTarget: string): string {
  const s = rawTarget.trim();
  if (!s) return "";
  if (/^https?:\/\//i.test(s)) {
    try {
      return new URL(s).hostname.replace(/^\[|\]$/g, "").toLowerCase();
    } catch {
      return s.toLowerCase();
    }
  }
  // Bracketed IPv6 with optional port: [2001:db8::1]:443
  const v6Bracket = s.match(/^\[([^\]]+)\](?::\d+)?$/);
  if (v6Bracket) return v6Bracket[1].toLowerCase();
  // Raw IPv6 (multiple colons, no brackets)
  if ((s.match(/:/g)?.length ?? 0) >= 2) return s.toLowerCase();
  // IPv4 or domain with optional :port
  return s.replace(/:\d+$/, "").toLowerCase();
}

function formatPeerTarget(ip: string, protocol: AdminPingProtocol, port: string): string {
  const cleanIp = ip.trim();
  if (protocol === "tcp") {
    const cleanPort = port.trim() || "443";
    const isV6 = cleanIp.includes(":") && !cleanIp.startsWith("[");
    return isV6 ? `[${cleanIp}]:${cleanPort}` : `${cleanIp}:${cleanPort}`;
  }
  return cleanIp;
}

export function PingConfigDrawer({
  open,
  nodeUuid,
  onClose,
}: {
  open: boolean;
  nodeUuid: string | null;
  onClose: () => void;
}) {
  const {
    nodes,
    pingBundles,
    pingConfig,
    hasLocalPingOverride,
    savingPingConfig,
    updatePingConfig,
    resetLocalPingConfig,
    savePingConfigToServer,
    refreshPingForNode,
  } = useApp();

  const [tab, setTab] = useState<DrawerTab>("node");
  const [adminTasks, setAdminTasks] = useState<AdminPingTask[]>([]);
  const [adminClients, setAdminClients] = useState<AdminClientInfo[]>([]);
  const [loadingAdmin, setLoadingAdmin] = useState(false);
  const [adminError, setAdminError] = useState<string | null>(null);
  const [busyTaskId, setBusyTaskId] = useState<number | null>(null);

  // Create new backend task form state
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [createKind, setCreateKind] = useState<CreateTargetKind>("node");
  const [peerUuid, setPeerUuid] = useState("");
  const [peerIpVer, setPeerIpVer] = useState<"ipv4" | "ipv6">("ipv4");
  const [urlTarget, setUrlTarget] = useState("");
  const [protocol, setProtocol] = useState<AdminPingProtocol>("icmp");
  const [tcpPort, setTcpPort] = useState("443");
  const [intervalSec, setIntervalSec] = useState<number>(60);
  const [taskName, setTaskName] = useState("");
  const [creating, setCreating] = useState(false);

  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const selectedNode = useMemo(
    () => nodes.find((n) => n.uuid === nodeUuid) ?? null,
    [nodes, nodeUuid]
  );

  const peerNodes = useMemo(
    () => nodes.filter((n) => n.uuid !== selectedNode?.uuid),
    [nodes, selectedNode?.uuid]
  );

  const adminClientMap = useMemo(() => {
    const map = new Map<string, AdminClientInfo>();
    for (const c of adminClients) map.set(c.uuid, c);
    return map;
  }, [adminClients]);

  // Reverse lookup: normalized IP -> peer client info (for auto-recognizing existing peer tasks)
  const ipToPeerUuid = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of adminClients) {
      if (c.uuid === selectedNode?.uuid) continue;
      if (c.ipv4) map.set(c.ipv4.toLowerCase(), c.uuid);
      if (c.ipv6) map.set(c.ipv6.toLowerCase(), c.uuid);
    }
    return map;
  }, [adminClients, selectedNode?.uuid]);

  const adminTaskMap = useMemo(() => {
    const map = new Map<number, AdminPingTask>();
    for (const t of adminTasks) map.set(t.id, t);
    return map;
  }, [adminTasks]);

  const loadAdminResources = async () => {
    setLoadingAdmin(true);
    setAdminError(null);
    try {
      const [tasks, clients] = await Promise.all([
        fetchAdminPingTasks(),
        fetchAdminClients(),
      ]);
      setAdminTasks(tasks);
      setAdminClients(clients);
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : "读取 Komari 后台 Ping 任务失败");
    } finally {
      setLoadingAdmin(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    setTab("node");
    setNotice(null);
    void loadAdminResources();
  }, [open, nodeUuid]);

  // Initialize default peer selection when peer list loads
  useEffect(() => {
    if (!peerNodes.length) {
      setPeerUuid("");
      return;
    }
    if (!peerUuid || !peerNodes.some((p) => p.uuid === peerUuid)) {
      const first = peerNodes[0];
      setPeerUuid(first.uuid);
    }
  }, [peerNodes, peerUuid]);

  const selectedPeerNode = useMemo(
    () => peerNodes.find((p) => p.uuid === peerUuid) ?? null,
    [peerNodes, peerUuid]
  );
  const selectedPeerClient = selectedPeerNode
    ? adminClientMap.get(selectedPeerNode.uuid)
    : undefined;

  // Keep IPv4/IPv6 choice valid when switching peer machine
  useEffect(() => {
    if (!selectedPeerClient) return;
    if (peerIpVer === "ipv4" && !selectedPeerClient.ipv4 && selectedPeerClient.ipv6) {
      setPeerIpVer("ipv6");
    } else if (peerIpVer === "ipv6" && !selectedPeerClient.ipv6 && selectedPeerClient.ipv4) {
      setPeerIpVer("ipv4");
    }
  }, [selectedPeerClient, peerIpVer]);

  // Close on Escape
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const bundle = selectedNode ? pingBundles[selectedNode.uuid] : undefined;

  // Tasks bound to this host (prefer adminTasks so newly created tasks appear immediately)
  const { boundTasks, unboundTasks } = useMemo(() => {
    if (!selectedNode) return { boundTasks: [] as AdminPingTask[], unboundTasks: [] as AdminPingTask[] };
    if (adminTasks.length > 0) {
      const bound: AdminPingTask[] = [];
      const unbound: AdminPingTask[] = [];
      for (const t of adminTasks) {
        if (t.clients.includes(selectedNode.uuid)) bound.push(t);
        else unbound.push(t);
      }
      return { boundTasks: bound, unboundTasks: unbound };
    }
    // Graceful fallback to public task list if admin endpoint unavailable
    const fallbackBound: AdminPingTask[] = (bundle?.availableTasks ?? []).map((t) => ({
      id: t.id,
      name: t.name,
      target: "",
      type: "icmp",
      interval: 60,
      clients: [selectedNode.uuid],
    }));
    return { boundTasks: fallbackBound, unboundTasks: [] };
  }, [adminTasks, bundle?.availableTasks, selectedNode]);

  // Auto-open create form if host has zero bound tasks
  useEffect(() => {
    if (open && !loadingAdmin && boundTasks.length === 0) {
      setShowCreateForm(true);
    }
  }, [open, loadingAdmin, boundTasks.length]);

  if (!open || !selectedNode) return null;

  const nodeOverride =
    pingConfig.nodes[selectedNode.uuid] ?? pingConfig.nodes[selectedNode.name];

  const activeSlots: NodePingSlotOverride[] = nodeOverride
    ? nodeOverride.slots
    : (bundle?.slots ?? []).map((s) => ({
        taskId: s.taskId,
        taskName: s.taskName,
        label: s.label,
        color: s.color,
        targetNodeUuid: s.targetNodeUuid,
      }));

  const showNotice = (kind: "ok" | "err", text: string) => {
    setNotice({ kind, text });
    window.setTimeout(() => {
      setNotice((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  };

  const commit = (mutator: (draft: OrbitPingConfig) => void) => {
    const next = cloneConfig(pingConfig);
    mutator(next);
    updatePingConfig(next);
  };

  const updateNodeSlots = (slots: NodePingSlotOverride[]) => {
    commit((draft) => {
      const prev = draft.nodes[selectedNode.uuid] ?? draft.nodes[selectedNode.name];
      delete draft.nodes[selectedNode.name];
      draft.nodes[selectedNode.uuid] = {
        ...prev,
        slots: slots.slice(0, MAX_NODE_PING_SLOTS),
      };
    });
  };

  const inferPeerUuidForTask = (task: AdminPingTask): string | undefined => {
    // 1. Exact IP match from Komari admin client list
    if (task.target) {
      const host = extractTargetHost(task.target);
      const matchedByIp = ipToPeerUuid.get(host);
      if (matchedByIp) return matchedByIp;
    }
    // 2. Fallback to name match against peer nodes
    const matchedByName = findMatchedPeerNode(
      selectedNode.uuid,
      task.name,
      undefined,
      undefined,
      nodes
    );
    return matchedByName?.uuid;
  };

  const toggleBoundTaskInDisplay = (task: AdminPingTask) => {
    const idx = activeSlots.findIndex(
      (s) => s.taskId === task.id || (s.taskName && s.taskName === task.name)
    );
    if (idx >= 0) {
      updateNodeSlots(activeSlots.filter((_, i) => i !== idx));
      return;
    }
    if (activeSlots.length >= MAX_NODE_PING_SLOTS) {
      showNotice("err", `每台机器卡片最多展示 ${MAX_NODE_PING_SLOTS} 条，请先移出一条再添加`);
      return;
    }
    const matchedPeer = inferPeerUuidForTask(task);
    updateNodeSlots([
      ...activeSlots,
      {
        taskId: task.id,
        taskName: task.name,
        label: inferDefaultLabel(task.name),
        color: SLOT_PALETTE[activeSlots.length % SLOT_PALETTE.length],
        ...(matchedPeer ? { targetNodeUuid: matchedPeer } : {}),
      },
    ]);
  };

  const bindAndSelectExistingTask = async (task: AdminPingTask) => {
    setBusyTaskId(task.id);
    try {
      const nextClients = task.clients.includes(selectedNode.uuid)
        ? task.clients
        : [...task.clients, selectedNode.uuid];
      const updatedTask: AdminPingTask = { ...task, clients: nextClients };
      await editAdminPingTask(updatedTask);
      setAdminTasks((prev) => prev.map((t) => (t.id === task.id ? updatedTask : t)));

      if (activeSlots.length < MAX_NODE_PING_SLOTS) {
        const matchedPeer = inferPeerUuidForTask(updatedTask);
        updateNodeSlots([
          ...activeSlots,
          {
            taskId: updatedTask.id,
            taskName: updatedTask.name,
            label: inferDefaultLabel(updatedTask.name),
            color: SLOT_PALETTE[activeSlots.length % SLOT_PALETTE.length],
            ...(matchedPeer ? { targetNodeUuid: matchedPeer } : {}),
          },
        ]);
      }
      await refreshPingForNode(selectedNode.uuid);
      showNotice("ok", `已将「${task.name}」绑定到 ${selectedNode.name}`);
    } catch (err) {
      showNotice("err", err instanceof Error ? err.message : "绑定后台任务失败");
    } finally {
      setBusyTaskId(null);
    }
  };

  const handleCreateBackendTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creating) return;

    let finalTarget = "";
    let finalName = taskName.trim();
    let linkedPeerUuid: string | undefined;

    if (createKind === "node") {
      if (!selectedPeerNode) {
        showNotice("err", "请先选择目标机器");
        return;
      }
      const chosenIp =
        peerIpVer === "ipv6"
          ? selectedPeerClient?.ipv6 || selectedPeerClient?.ipv4
          : selectedPeerClient?.ipv4 || selectedPeerClient?.ipv6;
      if (!chosenIp) {
        showNotice(
          "err",
          `未能读取到 ${selectedPeerNode.name} 的 IP 地址，请切换为「URL / IP」手动填写`
        );
        return;
      }
      finalTarget = formatPeerTarget(chosenIp, protocol, tcpPort);
      if (!finalName) finalName = selectedPeerNode.name;
      linkedPeerUuid = selectedPeerNode.uuid;
    } else {
      finalTarget = urlTarget.trim();
      if (!finalTarget) {
        showNotice("err", "请填写目标 IP、域名或 URL");
        return;
      }
      if (!finalName) {
        finalName = extractTargetHost(finalTarget) || finalTarget;
      }
      // If the manually typed IP happens to be one of our Komari machines, link it cleanly
      const host = extractTargetHost(finalTarget);
      linkedPeerUuid = ipToPeerUuid.get(host);
    }

    const safeInterval = Math.max(10, Math.min(3600, Math.round(Number(intervalSec) || 60)));

    setCreating(true);
    try {
      const { task_id } = await addAdminPingTask({
        name: finalName,
        target: finalTarget,
        type: protocol,
        interval: safeInterval,
        clients: [selectedNode.uuid],
      });

      const refreshedTasks = await fetchAdminPingTasks().catch(() => adminTasks);
      setAdminTasks(refreshedTasks);

      const resolvedId =
        task_id > 0
          ? task_id
          : refreshedTasks.find(
              (t) => t.name === finalName && t.target === finalTarget
            )?.id;

      if (activeSlots.length < MAX_NODE_PING_SLOTS) {
        updateNodeSlots([
          ...activeSlots,
          {
            ...(resolvedId ? { taskId: resolvedId } : {}),
            taskName: finalName,
            label: inferDefaultLabel(finalName),
            color: SLOT_PALETTE[activeSlots.length % SLOT_PALETTE.length],
            ...(linkedPeerUuid ? { targetNodeUuid: linkedPeerUuid } : {}),
          },
        ]);
      }

      await refreshPingForNode(selectedNode.uuid);
      setTaskName("");
      setUrlTarget("");
      setShowCreateForm(false);
      showNotice(
        "ok",
        activeSlots.length < MAX_NODE_PING_SLOTS
          ? `已在 Komari 后台创建「${finalName}」并加入展示，点底部保存即可同步给所有访客`
          : `已在 Komari 后台创建「${finalName}」（当前已满 3 条展示，可替换槽位）`
      );
    } catch (err) {
      showNotice("err", err instanceof Error ? err.message : "创建后台 Ping 任务失败");
    } finally {
      setCreating(false);
    }
  };

  const moveSlot = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= activeSlots.length) return;
    const copy = [...activeSlots];
    const [item] = copy.splice(index, 1);
    copy.splice(target, 0, item);
    updateNodeSlots(copy);
  };

  const patchSlot = (index: number, patch: Partial<NodePingSlotOverride>) => {
    const copy = [...activeSlots];
    copy[index] = { ...copy[index], ...patch };
    updateNodeSlots(copy);
  };

  const clearNodeOverride = () => {
    commit((draft) => {
      delete draft.nodes[selectedNode.uuid];
      delete draft.nodes[selectedNode.name];
    });
    showNotice("ok", `已恢复 ${selectedNode.name} 的默认展示`);
  };

  const updateGlobalThreshold = (key: keyof PingThresholds, raw: string) => {
    const num = Number(raw);
    if (!Number.isFinite(num) || num < 0) return;
    commit((draft) => {
      draft.thresholds[key] = num;
    });
  };

  const updateNodeThreshold = (key: keyof PingThresholds, raw: string) => {
    commit((draft) => {
      const prev = draft.nodes[selectedNode.uuid] ?? draft.nodes[selectedNode.name] ?? {
        slots: activeSlots,
      };
      const nextThresholds = { ...(prev.thresholds ?? {}) };
      if (!raw.trim()) {
        delete nextThresholds[key];
      } else {
        const num = Number(raw);
        if (Number.isFinite(num) && num >= 0) nextThresholds[key] = num;
      }
      delete draft.nodes[selectedNode.name];
      draft.nodes[selectedNode.uuid] = {
        ...prev,
        thresholds: Object.keys(nextThresholds).length ? nextThresholds : undefined,
      };
    });
  };

  const handleSaveToServer = async () => {
    try {
      await savePingConfigToServer();
      showNotice("ok", "已保存到 Komari 服务器，所有访客刷新即可生效");
    } catch (err) {
      showNotice("err", err instanceof Error ? err.message : "保存失败，请确认已登录 Komari 后台");
    }
  };

  const resolvedPeerIp =
    peerIpVer === "ipv6"
      ? selectedPeerClient?.ipv6 || selectedPeerClient?.ipv4
      : selectedPeerClient?.ipv4 || selectedPeerClient?.ipv6;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/55 backdrop-blur-xs">
      <div className="absolute inset-0" onClick={onClose} aria-hidden="true" />

      <aside
        role="dialog"
        aria-modal="true"
        aria-label={`${selectedNode.name} Ping 配置`}
        className="orbit-glass relative z-10 flex h-full w-full max-w-xl flex-col border-l border-[var(--border)] bg-[var(--surface-strong)] shadow-2xl"
      >
        {/* Header */}
        <header className="flex items-center justify-between gap-3 border-b border-[var(--border)] px-5 py-3.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <FlagBadge region={selectedNode.region} className="h-4 w-6 shrink-0" />
            <div className="min-w-0">
              <h2 className="truncate text-sm font-semibold tracking-tight text-fg">
                {selectedNode.name} · Ping 配置
              </h2>
              <p className="mt-0.5 text-[11px] text-fg-muted">
                选择或新建真实后台 Ping 任务（卡片最多展示 3 条）
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => void loadAdminResources()}
              className="orbit-icon-btn"
              title="重新同步后台任务"
              disabled={loadingAdmin}
            >
              <RefreshCw className={cn("size-3.5", loadingAdmin && "animate-spin")} />
            </button>
            <a
              href="/admin"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-[11px] text-fg-muted transition-colors hover:bg-[var(--well)] hover:text-fg"
              title="前往 Komari 原生后台管理"
            >
              后台
              <ExternalLink className="size-3" />
            </a>
            <button
              type="button"
              onClick={onClose}
              className="orbit-icon-btn"
              aria-label="关闭"
            >
              <X className="size-4" />
            </button>
          </div>
        </header>

        {/* Clean 2-Tab Navigation */}
        <nav className="flex items-center gap-1 border-b border-[var(--border)] px-5 py-2 text-xs">
          {(
            [
              ["node", "本机 Ping（≤3条）"],
              ["global", "全局窗口与阈值"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={cn(
                "rounded-lg px-3 py-1.5 font-medium transition-colors",
                tab === id
                  ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                  : "text-fg-muted hover:text-fg"
              )}
            >
              {label}
            </button>
          ))}
        </nav>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {notice ? (
            <div
              className={cn(
                "rounded-xl border px-3 py-2 text-xs",
                notice.kind === "ok"
                  ? "border-ok/30 bg-ok/10 text-ok"
                  : "border-bad/30 bg-bad/10 text-bad"
              )}
            >
              {notice.text}
            </div>
          ) : null}

          {adminError ? (
            <div className="rounded-xl border border-warn/30 bg-warn/10 px-3 py-2 text-[11px] text-warn">
              {adminError}（仍可调整已有任务的卡片显示顺序与简称）
            </div>
          ) : null}

          {tab === "node" ? (
            <>
              {/* Section 1: Selected Display Slots (up to 3) */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-fg">
                    卡片展示槽位（{activeSlots.length} / {MAX_NODE_PING_SLOTS}）
                  </span>
                  {nodeOverride ? (
                    <button
                      type="button"
                      onClick={clearNodeOverride}
                      className="text-[11px] text-fg-muted transition-colors hover:text-fg"
                    >
                      恢复默认选择
                    </button>
                  ) : null}
                </div>

                {activeSlots.length === 0 ? (
                  <div className="orbit-well rounded-xl px-4 py-5 text-center text-xs text-fg-muted">
                    尚未选择展示任务，请从下方勾选已有任务或新建目标
                  </div>
                ) : (
                  <div className="space-y-2">
                    {activeSlots.map((slot, idx) => {
                      const adminTask =
                        slot.taskId !== undefined
                          ? adminTaskMap.get(slot.taskId)
                          : adminTasks.find((t) => t.name === slot.taskName);

                      const ipMatchedPeerId = adminTask?.target
                        ? ipToPeerUuid.get(extractTargetHost(adminTask.target))
                        : undefined;
                      const ipMatchedPeer = ipMatchedPeerId
                        ? nodes.find((n) => n.uuid === ipMatchedPeerId)
                        : undefined;

                      const explicitPeer = slot.targetNodeUuid
                        ? nodes.find(
                            (n) =>
                              n.uuid === slot.targetNodeUuid ||
                              n.name === slot.targetNodeUuid
                          )
                        : undefined;

                      const matchedPeer =
                        explicitPeer ??
                        ipMatchedPeer ??
                        findMatchedPeerNode(
                          selectedNode.uuid,
                          slot.taskName ?? "",
                          undefined,
                          undefined,
                          nodes
                        );

                      const hasIpMismatch = Boolean(
                        ipMatchedPeer &&
                          explicitPeer &&
                          ipMatchedPeer.uuid !== explicitPeer.uuid
                      );

                      return (
                        <div
                          key={`${slot.taskId ?? slot.taskName ?? idx}-${idx}`}
                          className="orbit-well flex flex-col gap-2 rounded-xl px-3 py-2.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 text-xs font-medium text-fg">
                                <span className="text-fg-subtle tabular-nums">#{idx + 1}</span>
                                <span className="truncate">
                                  {slot.taskName || `任务 #${slot.taskId}`}
                                </span>
                                {matchedPeer ? (
                                  <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-[var(--accent-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--accent)]">
                                    ↗ {matchedPeer.name}
                                  </span>
                                ) : null}
                              </div>
                              {adminTask?.target ? (
                                <div className="mt-0.5 truncate font-mono text-[10.5px] text-fg-subtle">
                                  {adminTask.target} · {adminTask.type.toUpperCase()} ·{" "}
                                  {adminTask.interval}s
                                </div>
                              ) : null}
                            </div>

                            <div className="flex shrink-0 items-center gap-0.5">
                              <button
                                type="button"
                                onClick={() => moveSlot(idx, -1)}
                                disabled={idx === 0}
                                className="flex size-6 items-center justify-center rounded-md text-fg-muted hover:bg-[var(--surface)] hover:text-fg disabled:opacity-30"
                                title="上移"
                              >
                                <ArrowUp className="size-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => moveSlot(idx, 1)}
                                disabled={idx === activeSlots.length - 1}
                                className="flex size-6 items-center justify-center rounded-md text-fg-muted hover:bg-[var(--surface)] hover:text-fg disabled:opacity-30"
                                title="下移"
                              >
                                <ArrowDown className="size-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  updateNodeSlots(activeSlots.filter((_, i) => i !== idx))
                                }
                                className="flex size-6 items-center justify-center rounded-md text-fg-muted hover:bg-bad/15 hover:text-bad"
                                title="移出卡片展示（不删除后台任务）"
                              >
                                <Trash2 className="size-3.5" />
                              </button>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            <label className="flex items-center gap-1.5">
                              <span className="shrink-0 text-[11px] text-fg-muted">简称</span>
                              <input
                                type="text"
                                value={slot.label ?? ""}
                                onChange={(e) => patchSlot(idx, { label: e.target.value })}
                                placeholder={inferDefaultLabel(slot.taskName ?? "")}
                                className="h-7 min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 text-xs text-fg outline-none focus:border-[var(--accent)]"
                              />
                            </label>

                            <label className="flex items-center gap-1.5">
                              <span className="shrink-0 text-[11px] text-fg-muted">对端机器</span>
                              <select
                                value={explicitPeer?.uuid ?? ""}
                                onChange={(e) =>
                                  patchSlot(idx, {
                                    targetNodeUuid: e.target.value || undefined,
                                    targetGeo: undefined,
                                  })
                                }
                                className="h-7 min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 text-xs text-fg outline-none focus:border-[var(--accent)]"
                              >
                                <option value="">
                                  {ipMatchedPeer
                                    ? `自动（IP → ${ipMatchedPeer.name}）`
                                    : "外部地址 / 自动识别"}
                                </option>
                                {peerNodes.map((peer) => (
                                  <option key={peer.uuid} value={peer.uuid}>
                                    ↗ {peer.name}
                                  </option>
                                ))}
                              </select>
                            </label>
                          </div>

                          {hasIpMismatch && ipMatchedPeer ? (
                            <div className="flex items-center justify-between gap-2 rounded-lg border border-warn/30 bg-warn/10 px-2.5 py-1 text-[11px] text-warn">
                              <span className="truncate">
                                目标 IP 实际对应 {ipMatchedPeer.name}（当前指向 {explicitPeer?.name}）
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  patchSlot(idx, {
                                    targetNodeUuid: ipMatchedPeer.uuid,
                                    targetGeo: undefined,
                                  })
                                }
                                className="shrink-0 rounded-md bg-warn/20 px-2 py-0.5 font-medium text-warn hover:bg-warn/30"
                              >
                                一键修正
                              </button>
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Section 2: Create New Real Backend Ping Task (Machine OR URL/IP) */}
              <div className="rounded-xl border border-[var(--border)] bg-[var(--well)] p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-fg">
                    新建探测目标（写入 Komari 后台）
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowCreateForm((v) => !v)}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors",
                      showCreateForm
                        ? "bg-[var(--surface)] text-fg-muted hover:text-fg"
                        : "bg-[var(--accent-soft)] text-[var(--accent)] hover:brightness-110"
                    )}
                  >
                    {showCreateForm ? (
                      "收起"
                    ) : (
                      <>
                        <Plus className="size-3" />
                        新建 Ping 任务
                      </>
                    )}
                  </button>
                </div>

                {showCreateForm ? (
                  <form onSubmit={handleCreateBackendTask} className="mt-3 space-y-3 border-t border-[var(--border)] pt-3">
                    {/* Target Kind Switch: Peer Machine vs URL/IP */}
                    <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-[var(--surface)] p-1 text-xs">
                      <button
                        type="button"
                        onClick={() => {
                          setCreateKind("node");
                          if (protocol === "http") setProtocol("icmp");
                        }}
                        className={cn(
                          "inline-flex items-center justify-center gap-1.5 rounded-md py-1.5 font-medium transition-colors",
                          createKind === "node"
                            ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                            : "text-fg-muted hover:text-fg"
                        )}
                      >
                        <Server className="size-3.5" />
                        其他机器
                      </button>
                      <button
                        type="button"
                        onClick={() => setCreateKind("url")}
                        className={cn(
                          "inline-flex items-center justify-center gap-1.5 rounded-md py-1.5 font-medium transition-colors",
                          createKind === "url"
                            ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                            : "text-fg-muted hover:text-fg"
                        )}
                      >
                        <Globe className="size-3.5" />
                        URL / IP / 域名
                      </button>
                    </div>

                    {createKind === "node" ? (
                      <div className="space-y-2">
                        <label className="block space-y-1">
                          <span className="text-[11px] text-fg-muted">选择目标机器</span>
                          <select
                            value={peerUuid}
                            onChange={(e) => {
                              const nextUuid = e.target.value;
                              setPeerUuid(nextUuid);
                              const peer = peerNodes.find((p) => p.uuid === nextUuid);
                              if (peer && (!taskName.trim() || peerNodes.some((p) => p.name === taskName.trim()))) {
                                setTaskName(peer.name);
                              }
                            }}
                            className="h-8 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs text-fg outline-none focus:border-[var(--accent)]"
                          >
                            {peerNodes.map((peer) => {
                              const info = adminClientMap.get(peer.uuid);
                              const ipTag = info?.ipv4
                                ? info.ipv4
                                : info?.ipv6
                                  ? info.ipv6
                                  : "未读取到 IP";
                              return (
                                <option key={peer.uuid} value={peer.uuid}>
                                  {peer.name} ({ipTag})
                                </option>
                              );
                            })}
                          </select>
                        </label>

                        {selectedPeerClient ? (
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--surface)] px-2.5 py-1.5 text-[11px]">
                            <span className="truncate font-mono text-fg-muted">
                              目标地址：
                              <span className="text-fg">
                                {resolvedPeerIp
                                  ? formatPeerTarget(resolvedPeerIp, protocol, tcpPort)
                                  : "无可用 IP"}
                              </span>
                            </span>
                            {selectedPeerClient.ipv4 && selectedPeerClient.ipv6 ? (
                              <div className="flex items-center gap-1">
                                {(["ipv4", "ipv6"] as const).map((ver) => (
                                  <button
                                    key={ver}
                                    type="button"
                                    onClick={() => setPeerIpVer(ver)}
                                    className={cn(
                                      "rounded px-1.5 py-0.5 text-[10px] font-medium uppercase transition-colors",
                                      peerIpVer === ver
                                        ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                                        : "text-fg-muted hover:text-fg"
                                    )}
                                  >
                                    {ver}
                                  </button>
                                ))}
                              </div>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    ) : (
                      <label className="block space-y-1">
                        <span className="text-[11px] text-fg-muted">目标地址（IP / 域名 / URL）</span>
                        <input
                          type="text"
                          value={urlTarget}
                          onChange={(e) => setUrlTarget(e.target.value)}
                          placeholder={
                            protocol === "http"
                              ? "https://www.cloudflare.com"
                              : protocol === "tcp"
                                ? "1.1.1.1:443 或 example.com:443"
                                : "1.1.1.1 或 example.com"
                          }
                          className="h-8 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 font-mono text-xs text-fg outline-none focus:border-[var(--accent)]"
                        />
                      </label>
                    )}

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <label className="space-y-1 sm:col-span-2">
                        <span className="text-[11px] text-fg-muted">任务名称（可选）</span>
                        <input
                          type="text"
                          value={taskName}
                          onChange={(e) => setTaskName(e.target.value)}
                          placeholder={
                            createKind === "node"
                              ? selectedPeerNode?.name || "自动使用目标机名"
                              : "如 Cloudflare / 上海电信"
                          }
                          className="h-8 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs text-fg outline-none focus:border-[var(--accent)]"
                        />
                      </label>

                      <label className="space-y-1">
                        <span className="text-[11px] text-fg-muted">探测协议</span>
                        <select
                          value={protocol}
                          onChange={(e) => setProtocol(e.target.value as AdminPingProtocol)}
                          className="h-8 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 text-xs text-fg outline-none focus:border-[var(--accent)]"
                        >
                          <option value="icmp">ICMP</option>
                          <option value="tcp">TCP</option>
                          {createKind === "url" ? <option value="http">HTTP</option> : null}
                        </select>
                      </label>
                    </div>

                    <div className="flex flex-wrap items-end justify-between gap-2">
                      <div className="flex flex-wrap items-end gap-2">
                        {createKind === "node" && protocol === "tcp" ? (
                          <label className="space-y-1">
                            <span className="block text-[11px] text-fg-muted">TCP 端口</span>
                            <input
                              type="number"
                              min={1}
                              max={65535}
                              value={tcpPort}
                              onChange={(e) => setTcpPort(e.target.value)}
                              className="h-7 w-20 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 text-xs text-fg outline-none focus:border-[var(--accent)]"
                            />
                          </label>
                        ) : null}

                        <div className="space-y-1">
                          <span className="block text-[11px] text-fg-muted">探测间隔</span>
                          <div className="flex items-center gap-1">
                            {INTERVAL_PRESETS.map((sec) => (
                              <button
                                key={sec}
                                type="button"
                                onClick={() => setIntervalSec(sec)}
                                className={cn(
                                  "rounded-md px-2 py-1 text-[11px] tabular-nums transition-colors",
                                  intervalSec === sec
                                    ? "bg-[var(--accent-soft)] font-medium text-[var(--accent)]"
                                    : "bg-[var(--surface)] text-fg-muted hover:text-fg"
                                )}
                              >
                                {sec}s
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={creating}
                        className="orbit-btn orbit-btn-primary h-8 px-3 text-xs disabled:opacity-60"
                      >
                        {creating ? (
                          <Loader2 className="size-3.5 animate-spin" />
                        ) : (
                          <Plus className="size-3.5" />
                        )}
                        {creating ? "创建中..." : "创建并加入展示"}
                      </button>
                    </div>
                  </form>
                ) : null}
              </div>

              {/* Section 3: Existing Komari Tasks (Bound & Unbound) */}
              <div className="space-y-2.5">
                <span className="block text-xs font-medium text-fg">
                  本机已绑定的 Ping 任务（点击勾选展示）
                </span>

                {loadingAdmin && boundTasks.length === 0 ? (
                  <div className="flex items-center gap-2 text-xs text-fg-muted">
                    <Loader2 className="size-3.5 animate-spin" />
                    正在读取 Komari Ping 任务...
                  </div>
                ) : boundTasks.length === 0 ? (
                  <div className="orbit-well rounded-xl px-3.5 py-3 text-xs text-fg-muted">
                    当前机器尚未绑定任何 Ping 任务，可以直接在上方「新建 Ping 任务」或从下方绑定已有任务。
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {boundTasks.map((task) => {
                      const selected = activeSlots.some(
                        (s) => s.taskId === task.id || s.taskName === task.name
                      );
                      return (
                        <button
                          key={task.id}
                          type="button"
                          onClick={() => toggleBoundTaskInDisplay(task)}
                          className={cn(
                            "flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition-colors",
                            selected
                              ? "border-[color-mix(in_srgb,var(--accent)_45%,transparent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                              : "border-[var(--border)] bg-[var(--well)] text-fg hover:border-[var(--border-hover)]"
                          )}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-xs font-medium">{task.name}</div>
                            {task.target ? (
                              <div className="mt-0.5 truncate font-mono text-[10px] opacity-70">
                                {task.target} · {task.type.toUpperCase()}
                              </div>
                            ) : null}
                          </div>
                          {selected ? (
                            <Check className="size-3.5 shrink-0" />
                          ) : (
                            <Plus className="size-3.5 shrink-0 opacity-50" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}

                {unboundTasks.length > 0 ? (
                  <div className="pt-2">
                    <span className="mb-2 block text-[11px] font-medium text-fg-muted">
                      面板中其他已有任务（点击自动绑定到本机）
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {unboundTasks.map((task) => {
                        const busy = busyTaskId === task.id;
                        return (
                          <button
                            key={task.id}
                            type="button"
                            disabled={busy}
                            onClick={() => void bindAndSelectExistingTask(task)}
                            title={
                              task.target
                                ? `${task.name} (${task.target} · ${task.type.toUpperCase()})`
                                : task.name
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-dashed border-[var(--border-hover)] px-2.5 py-1 text-[11px] text-fg-muted transition-colors hover:border-[var(--accent)] hover:text-fg disabled:opacity-50"
                          >
                            {busy ? (
                              <Loader2 className="size-3 animate-spin" />
                            ) : (
                              <Plus className="size-3" />
                            )}
                            <span>{task.name}</span>
                            {task.target ? (
                              <span className="font-mono text-[10px] opacity-60">
                                {task.target}
                              </span>
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : null}
              </div>

              {/* Section 4: Optional per-node thresholds (collapsed by default) */}
              <details className="rounded-xl border border-[var(--border)] bg-[var(--well)] px-3 py-2">
                <summary className="cursor-pointer select-none text-xs font-medium text-fg-muted hover:text-fg">
                  本机专属告警阈值（留空则继承全局）
                </summary>
                <div className="mt-3 grid grid-cols-3 gap-2 pb-1">
                  {(
                    [
                      ["latencyGood", "绿色 ≤ ms"],
                      ["latencyWarn", "黄色 ≤ ms"],
                      ["latencyHigh", "橙色 ≤ ms"],
                    ] as const
                  ).map(([key, label]) => (
                    <label key={key} className="space-y-1">
                      <span className="block text-[10px] text-fg-subtle">{label}</span>
                      <input
                        type="number"
                        min={0}
                        value={nodeOverride?.thresholds?.[key] ?? ""}
                        placeholder={String(pingConfig.thresholds[key])}
                        onChange={(e) => updateNodeThreshold(key, e.target.value)}
                        className="h-7 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 text-xs text-fg outline-none focus:border-[var(--accent)]"
                      />
                    </label>
                  ))}
                </div>
              </details>
            </>
          ) : (
            <div className="space-y-5">
              <div className="space-y-2">
                <span className="text-xs font-medium text-fg">卡片统计窗口</span>
                <div className="flex flex-wrap gap-1.5">
                  {WINDOW_OPTIONS.map((h) => (
                    <button
                      key={h}
                      type="button"
                      onClick={() =>
                        commit((draft) => {
                          draft.windowHours = h;
                        })
                      }
                      className={cn(
                        "rounded-lg px-3 py-1.5 text-xs font-medium transition-colors",
                        pingConfig.windowHours === h
                          ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                          : "bg-[var(--well)] text-fg-muted hover:text-fg"
                      )}
                    >
                      最近 {h} 小时
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <span className="text-xs font-medium text-fg">主延迟口径</span>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      ["latest", "最新采样"],
                      ["avg", "窗口均值"],
                      ["p95", "P95 延迟"],
                    ] as Array<[PingMetricMode, string]>
                  ).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() =>
                        commit((draft) => {
                          draft.metricMode = mode;
                        })
                      }
                      className={cn(
                        "rounded-xl px-3 py-2 text-xs font-medium transition-colors",
                        pingConfig.metricMode === mode
                          ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                          : "bg-[var(--well)] text-fg-muted hover:text-fg"
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-fg">全局颜色阈值</span>
                  <button
                    type="button"
                    onClick={() =>
                      commit((draft) => {
                        draft.thresholds = { ...DEFAULT_THRESHOLDS };
                      })
                    }
                    className="text-[11px] text-fg-muted hover:text-fg"
                  >
                    恢复默认
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  {(
                    [
                      ["latencyGood", "健康 ≤ ms"],
                      ["latencyWarn", "偏高 ≤ ms"],
                      ["latencyHigh", "拥堵 ≤ ms"],
                      ["lossGood", "低丢包 ≤ %"],
                      ["lossWarn", "高丢包 > %"],
                    ] as const
                  ).map(([key, label]) => (
                    <label
                      key={key}
                      className="orbit-well flex flex-col gap-1 rounded-xl px-3 py-2"
                    >
                      <span className="text-[11px] text-fg-muted">{label}</span>
                      <input
                        type="number"
                        min={0}
                        step={key.startsWith("loss") ? "0.5" : "10"}
                        value={pingConfig.thresholds[key]}
                        onChange={(e) => updateGlobalThreshold(key, e.target.value)}
                        className="h-7 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 text-xs text-fg outline-none focus:border-[var(--accent)]"
                      />
                    </label>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Sticky Footer */}
        <footer className="flex items-center justify-between gap-3 border-t border-[var(--border)] px-5 py-3">
          <div className="flex items-center gap-2 text-[11px] text-fg-muted">
            {hasLocalPingOverride ? (
              <>
                <span className="size-1.5 rounded-full bg-warn" />
                <span>展示配置待保存</span>
                <button
                  type="button"
                  onClick={() => {
                    resetLocalPingConfig();
                    showNotice("ok", "已撤销本地未保存修改");
                  }}
                  className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-fg-muted hover:bg-[var(--well)] hover:text-fg"
                >
                  <RotateCcw className="size-3" />
                  撤销
                </button>
              </>
            ) : (
              <span>已与 Komari 后台同步</span>
            )}
          </div>

          <button
            type="button"
            onClick={() => void handleSaveToServer()}
            disabled={savingPingConfig}
            className="orbit-btn orbit-btn-primary h-8 px-3.5 text-xs disabled:opacity-60"
          >
            {savingPingConfig ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <CloudUpload className="size-3.5" />
            )}
            {savingPingConfig ? "保存中..." : "保存到 Komari"}
          </button>
        </footer>
      </aside>
    </div>
  );
}
