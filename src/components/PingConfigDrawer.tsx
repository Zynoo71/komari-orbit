import { useEffect, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
import { useApp } from "@/contexts/AppContext";
import { cn } from "@/lib/cn";
import { PRESET_GEO_OPTIONS } from "@/lib/geo";
import {
  MAX_NODE_PING_SLOTS,
  SLOT_PALETTE,
  selectPingTasksForNode,
  shortenTaskName,
} from "@/lib/ping-config";
import { getRegionEmoji } from "@/lib/region";
import type {
  DisplayNode,
  NodePingSlotOverride,
  OrbitPingConfig,
  PingMetricMode,
  PingRule,
} from "@/types/komari";

function guessPeerNode(
  taskName: string | undefined,
  candidates: DisplayNode[]
): DisplayNode | undefined {
  if (!taskName?.trim() || !candidates.length) return undefined;
  const lower = taskName.trim().toLowerCase();
  // 1. Direct substring containment (case-insensitive)
  const exact = candidates.find(
    (n) => lower.includes(n.name.trim().toLowerCase()) || n.name.trim().toLowerCase().includes(lower)
  );
  if (exact) return exact;

  // 2. Token overlap score (e.g. "YunYoo Fra 9929" vs "YunYoo FRA 9929")
  const tokens = lower.split(/[\s\-_→↗]+/).filter((t) => t.length >= 2);
  let best: DisplayNode | undefined;
  let bestScore = 0;
  for (const c of candidates) {
    const cTokens = c.name.toLowerCase().split(/[\s\-_]+/).filter((t) => t.length >= 2);
    const hits = tokens.filter((t) => cTokens.some((ct) => ct.includes(t) || t.includes(ct))).length;
    if (hits > bestScore) {
      bestScore = hits;
      best = c;
    }
  }
  return bestScore > 0 ? best : undefined;
}

export function PingConfigDrawer({
  open,
  initialNodeUuid,
  onClose,
}: {
  open: boolean;
  initialNodeUuid?: string;
  onClose: () => void;
}) {
  const {
    nodes,
    pingBundles,
    pingConfig,
    hasLocalPingOverride,
    updatePingConfig,
    resetLocalPingConfig,
  } = useApp();

  const [tab, setTab] = useState<"node" | "global">(
    initialNodeUuid ? "node" : "global"
  );
  const [selectedUuid, setSelectedUuid] = useState<string>(
    initialNodeUuid || nodes[0]?.uuid || ""
  );

  useEffect(() => {
    if (!open) return;
    if (initialNodeUuid) {
      setSelectedUuid(initialNodeUuid);
      setTab("node");
    } else if (!selectedUuid && nodes[0]) {
      setSelectedUuid(nodes[0].uuid);
    }
  }, [open, initialNodeUuid, nodes, selectedUuid]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const selectedNode = nodes.find((n) => n.uuid === selectedUuid) ?? nodes[0];
  const selectedBundle = selectedNode ? pingBundles[selectedNode.uuid] : undefined;
  const availableTasks = selectedBundle?.availableTasks ?? [];
  const currentOverride = selectedNode
    ? pingConfig.nodes[selectedNode.uuid] ?? pingConfig.nodes[selectedNode.name]
    : undefined;

  // Materialize current effective slots (either explicit override or auto-resolved preview)
  const effectiveSlots: NodePingSlotOverride[] = selectedNode
    ? currentOverride?.slots ??
      selectPingTasksForNode(
        availableTasks,
        pingConfig,
        selectedNode.uuid,
        selectedNode.name
      ).map((p) => {
        const resolved = selectedBundle?.slots.find((s) => s.taskId === p.task.id);
        return {
          taskId: p.task.id,
          taskName: p.task.name,
          label: p.label,
          color: p.color,
          targetGeo: resolved?.targetKind === "node" ? undefined : p.targetGeo,
          targetNodeUuid: p.targetNodeUuid ?? resolved?.targetNodeUuid,
        };
      })
    : [];

  const peerNodes = selectedNode
    ? nodes.filter((n) => n.uuid !== selectedNode.uuid)
    : [];

  const patchConfig = (mutator: (draft: OrbitPingConfig) => OrbitPingConfig) => {
    const cloned = structuredClone(pingConfig);
    updatePingConfig(mutator(cloned));
  };

  const setNodeSlots = (nextSlots: NodePingSlotOverride[]) => {
    if (!selectedNode) return;
    patchConfig((draft) => {
      const existing = draft.nodes[selectedNode.uuid] ?? { slots: [] };
      draft.nodes[selectedNode.uuid] = {
        ...existing,
        slots: nextSlots.slice(0, MAX_NODE_PING_SLOTS),
      };
      return draft;
    });
  };

  const toggleTaskForNode = (taskId: number, taskName: string) => {
    const existsIdx = effectiveSlots.findIndex(
      (s) => s.taskId === taskId || s.taskName === taskName
    );
    if (existsIdx >= 0) {
      const next = effectiveSlots.filter((_, i) => i !== existsIdx);
      setNodeSlots(next);
      return;
    }
    if (effectiveSlots.length >= MAX_NODE_PING_SLOTS) return;
    const color = SLOT_PALETTE[effectiveSlots.length % SLOT_PALETTE.length];
    const guessedPeer = guessPeerNode(taskName, peerNodes);
    setNodeSlots([
      ...effectiveSlots,
      {
        taskId,
        taskName,
        label: shortenTaskName(taskName),
        color,
        ...(guessedPeer ? { targetNodeUuid: guessedPeer.uuid } : {}),
      },
    ]);
  };

  const updateSlotField = (
    idx: number,
    patch: Partial<NodePingSlotOverride>
  ) => {
    const next = effectiveSlots.map((slot, i) =>
      i === idx ? { ...slot, ...patch } : slot
    );
    setNodeSlots(next);
  };

  const moveSlot = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= effectiveSlots.length) return;
    const next = [...effectiveSlots];
    const [item] = next.splice(idx, 1);
    next.splice(target, 0, item);
    setNodeSlots(next);
  };

  const clearNodeOverride = () => {
    if (!selectedNode) return;
    patchConfig((draft) => {
      delete draft.nodes[selectedNode.uuid];
      delete draft.nodes[selectedNode.name];
      return draft;
    });
  };

  const updateNodeThreshold = (
    field: keyof OrbitPingConfig["thresholds"],
    raw: string
  ) => {
    if (!selectedNode) return;
    patchConfig((draft) => {
      const existing = draft.nodes[selectedNode.uuid] ?? {
        slots: effectiveSlots,
      };
      const thresholds = { ...(existing.thresholds ?? {}) };
      if (!raw.trim()) {
        delete thresholds[field];
      } else {
        const val = Number(raw);
        if (Number.isFinite(val) && val >= 0) thresholds[field] = val;
      }
      draft.nodes[selectedNode.uuid] = {
        ...existing,
        thresholds: Object.keys(thresholds).length ? thresholds : undefined,
      };
      return draft;
    });
  };

  const updateRule = (idx: number, patch: Partial<PingRule>) => {
    patchConfig((draft) => {
      draft.rules[idx] = { ...draft.rules[idx], ...patch };
      return draft;
    });
  };

  const addRule = (kind: "city" | "host") => {
    patchConfig((draft) => {
      const color = SLOT_PALETTE[draft.rules.length % SLOT_PALETTE.length];
      if (kind === "host" && nodes.length > 0) {
        const firstHost = nodes[0];
        draft.rules.push({
          id: `rule-${Date.now()}`,
          label: shortenTaskName(firstHost.name),
          match: firstHost.name,
          color,
          targetNodeUuid: firstHost.uuid,
        });
      } else {
        draft.rules.push({
          id: `rule-${Date.now()}`,
          label: "新线路",
          match: "关键词1|关键词2",
          color,
          targetGeo: "上海",
        });
      }
      return draft;
    });
  };

  const removeRule = (idx: number) => {
    patchConfig((draft) => {
      draft.rules.splice(idx, 1);
      return draft;
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-xs">
      <div
        className="absolute inset-0"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside className="relative z-10 flex h-full w-full max-w-xl flex-col border-l border-[var(--border)] bg-[var(--surface-strong)] shadow-2xl">
        {/* Drawer Header */}
        <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-4">
          <div>
            <h2 className="text-base font-semibold">Ping 检测与飞线配置</h2>
            <p className="text-xs text-fg-muted">
              单机最多 3 条检测项 · 修改自动保存并实时生效
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="orbit-icon-btn"
            aria-label="关闭配置抽屉"
          >
            <X className="size-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] px-5 py-2.5">
          <div className="flex items-center gap-1 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] p-0.5 text-xs">
            {(
              [
                ["node", "单机定制 (≤3条)"],
                ["global", "全局策略与规则"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={cn(
                  "rounded-lg px-3 py-1.5 font-medium transition-colors",
                  tab === key
                    ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                    : "text-fg-muted hover:text-fg"
                )}
              >
                {label}
              </button>
            ))}
          </div>

          {hasLocalPingOverride ? (
            <button
              type="button"
              onClick={resetLocalPingConfig}
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-xs text-fg-muted hover:text-bad"
              title="清除本地调试配置，恢复后台默认值"
            >
              <RotateCcw className="size-3.5" />
              还原默认
            </button>
          ) : null}
        </div>

        {/* Drawer Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {tab === "node" && selectedNode ? (
            <>
              {/* Node Selector */}
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-fg-muted">
                  选择服务器节点
                </label>
                <div className="flex items-center gap-2">
                  <select
                    value={selectedNode.uuid}
                    onChange={(e) => setSelectedUuid(e.target.value)}
                    className="min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-fg focus:border-[var(--accent)] focus:outline-none"
                  >
                    {nodes.map((n) => (
                      <option key={n.uuid} value={n.uuid}>
                        {getRegionEmoji(n.region)} {n.name}
                        {pingConfig.nodes[n.uuid] ? " ★已自定义" : ""}
                      </option>
                    ))}
                  </select>
                  {currentOverride ? (
                    <button
                      type="button"
                      onClick={clearNodeOverride}
                      className="orbit-btn shrink-0 whitespace-nowrap text-xs text-bad"
                    >
                      恢复自动
                    </button>
                  ) : null}
                </div>
              </div>

              {/* Available Tasks Checklist */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-fg-muted">
                    该节点已绑定的 Komari Ping 任务
                  </span>
                  <span className="tabular-nums text-[var(--accent)]">
                    已选 {effectiveSlots.length} / {MAX_NODE_PING_SLOTS}
                  </span>
                </div>

                {availableTasks.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {availableTasks.map((task) => {
                      const active = effectiveSlots.some(
                        (s) => s.taskId === task.id || s.taskName === task.name
                      );
                      const disabled =
                        !active && effectiveSlots.length >= MAX_NODE_PING_SLOTS;
                      return (
                        <button
                          key={task.id}
                          type="button"
                          disabled={disabled}
                          onClick={() => toggleTaskForNode(task.id, task.name)}
                          className={cn(
                            "rounded-xl border px-3 py-1.5 text-xs transition-colors",
                            active
                              ? "border-[var(--accent)] bg-[var(--accent-soft)] font-medium text-[var(--accent)]"
                              : disabled
                                ? "cursor-not-allowed border-[var(--border)] opacity-40"
                                : "border-[var(--border)] bg-[var(--surface)] text-fg-muted hover:text-fg"
                          )}
                        >
                          {active ? "✓ " : "+ "}
                          {task.name}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="orbit-subpanel rounded-xl p-3 text-xs text-fg-muted">
                    未检测到该节点的 Ping 任务（请先在 Komari 后台为该机绑定 Ping 监控）。
                  </div>
                )}
              </div>

              {/* Selected Slots Fine-tuning */}
              <div className="space-y-2.5">
                <span className="text-xs font-medium text-fg-muted">
                  已选检测槽位（排序 / 简称 / 飞线目标：外部城市或探针内其他机器）
                </span>

                {effectiveSlots.length > 0 ? (
                  effectiveSlots.map((slot, idx) => {
                    const isPeerMode = Boolean(slot.targetNodeUuid);
                    return (
                      <div
                        key={`${slot.taskId ?? slot.taskName}-${idx}`}
                        className="orbit-subpanel space-y-2.5 rounded-xl p-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-xs font-medium">
                            #{idx + 1} · {slot.taskName || `任务 ${slot.taskId}`}
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => moveSlot(idx, -1)}
                              disabled={idx === 0}
                              className="rounded-md p-1 text-fg-muted hover:bg-[var(--surface)] hover:text-fg disabled:opacity-30"
                              title="上移"
                            >
                              <ArrowUp className="size-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => moveSlot(idx, 1)}
                              disabled={idx === effectiveSlots.length - 1}
                              className="rounded-md p-1 text-fg-muted hover:bg-[var(--surface)] hover:text-fg disabled:opacity-30"
                              title="下移"
                            >
                              <ArrowDown className="size-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setNodeSlots(effectiveSlots.filter((_, i) => i !== idx))
                              }
                              className="rounded-md p-1 text-fg-muted hover:text-bad"
                              title="移除"
                            >
                              <Trash2 className="size-3.5" />
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-[0.9fr_0.9fr_1.2fr]">
                          <label className="space-y-1 text-[11px] text-fg-muted">
                            <span>显示简称</span>
                            <input
                              type="text"
                              value={slot.label ?? ""}
                              onChange={(e) =>
                                updateSlotField(idx, { label: e.target.value })
                              }
                              placeholder="如 电信 / 东京落地"
                              className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-xs text-fg focus:border-[var(--accent)] focus:outline-none"
                            />
                          </label>

                          <div className="space-y-1 text-[11px] text-fg-muted">
                            <span>目标类型</span>
                            <div className="grid grid-cols-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-0.5 text-[11px]">
                              <button
                                type="button"
                                onClick={() =>
                                  updateSlotField(idx, {
                                    targetNodeUuid: undefined,
                                  })
                                }
                                className={cn(
                                  "rounded-md py-0.5 transition-colors",
                                  !isPeerMode
                                    ? "bg-[var(--accent-soft)] font-medium text-[var(--accent)]"
                                    : "text-fg-muted hover:text-fg"
                                )}
                              >
                                外部城市
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const matched =
                                    guessPeerNode(slot.taskName, peerNodes) ??
                                    peerNodes[0];
                                  if (!matched) return;
                                  updateSlotField(idx, {
                                    targetNodeUuid: matched.uuid,
                                    targetGeo: undefined,
                                  });
                                }}
                                disabled={peerNodes.length === 0}
                                className={cn(
                                  "rounded-md py-0.5 transition-colors disabled:opacity-40",
                                  isPeerMode
                                    ? "bg-[var(--accent-soft)] font-medium text-[var(--accent)]"
                                    : "text-fg-muted hover:text-fg"
                                )}
                              >
                                其他机器
                              </button>
                            </div>
                          </div>

                          {isPeerMode ? (
                            <label className="space-y-1 text-[11px] text-fg-muted">
                              <span>目标机器（飞线互联）</span>
                              <select
                                value={slot.targetNodeUuid ?? ""}
                                onChange={(e) => {
                                  const peer = peerNodes.find(
                                    (n) => n.uuid === e.target.value
                                  );
                                  updateSlotField(idx, {
                                    targetNodeUuid: e.target.value || undefined,
                                    targetGeo: undefined,
                                    ...(peer && !slot.label?.trim()
                                      ? { label: peer.name }
                                      : {}),
                                  });
                                }}
                                className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-xs text-fg focus:border-[var(--accent)] focus:outline-none"
                              >
                                {peerNodes.map((peer) => (
                                  <option key={peer.uuid} value={peer.uuid}>
                                    {getRegionEmoji(peer.region)} {peer.name}
                                  </option>
                                ))}
                              </select>
                            </label>
                          ) : (
                            <label className="space-y-1 text-[11px] text-fg-muted">
                              <span>飞线城市 / 经纬度</span>
                              <input
                                type="text"
                                list="orbit-geo-presets"
                                value={slot.targetGeo ?? ""}
                                onChange={(e) =>
                                  updateSlotField(idx, {
                                    targetGeo: e.target.value,
                                    targetNodeUuid: undefined,
                                  })
                                }
                                placeholder="自动识别或填城市"
                                className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-xs text-fg focus:border-[var(--accent)] focus:outline-none"
                              />
                            </label>
                          )}
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <p className="text-xs text-fg-subtle">
                    当前未选择任何检测槽位，请从上方任务列表中点击添加。
                  </p>
                )}
              </div>

              {/* Per-node custom latency/loss thresholds */}
              <div className="space-y-2 border-t border-[var(--border)] pt-4">
                <div className="text-xs font-medium text-fg-muted">
                  该节点专属告警阈值（留空则继承全局阈值）
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      ["latencyGood", "极佳延迟 ≤ (ms)", pingConfig.thresholds.latencyGood],
                      ["latencyWarn", "偏高延迟 ≤ (ms)", pingConfig.thresholds.latencyWarn],
                      ["lossWarn", "丢包告警 ≥ (%)", pingConfig.thresholds.lossWarn],
                    ] as const
                  ).map(([field, label, fallback]) => (
                    <label key={field} className="space-y-1 text-[11px] text-fg-muted">
                      <span>{label}</span>
                      <input
                        type="number"
                        min={0}
                        value={currentOverride?.thresholds?.[field] ?? ""}
                        onChange={(e) => updateNodeThreshold(field, e.target.value)}
                        placeholder={`全局 ${fallback}`}
                        className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-xs text-fg tabular-nums focus:border-[var(--accent)] focus:outline-none"
                      />
                    </label>
                  ))}
                </div>
              </div>
            </>
          ) : null}

          {tab === "global" ? (
            <>
              {/* Window + Metric Mode */}
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1.5 text-xs text-fg-muted">
                  <span>统计时间窗口</span>
                  <select
                    value={pingConfig.windowHours}
                    onChange={(e) =>
                      patchConfig((d) => {
                        d.windowHours = Number(e.target.value);
                        return d;
                      })
                    }
                    className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs text-fg focus:border-[var(--accent)] focus:outline-none"
                  >
                    {[1, 3, 6, 12, 24].map((h) => (
                      <option key={h} value={h}>
                        最近 {h} 小时
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1.5 text-xs text-fg-muted">
                  <span>延迟显示口径</span>
                  <select
                    value={pingConfig.metricMode}
                    onChange={(e) =>
                      patchConfig((d) => {
                        d.metricMode = e.target.value as PingMetricMode;
                        return d;
                      })
                    }
                    className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs text-fg focus:border-[var(--accent)] focus:outline-none"
                  >
                    <option value="latest">最新一次采样 (Latest)</option>
                    <option value="avg">窗口平均值 (Avg)</option>
                    <option value="p95">95 分位延迟 (P95)</option>
                  </select>
                </label>
              </div>

              {/* Global Thresholds */}
              <div className="space-y-2">
                <div className="text-xs font-medium text-fg-muted">
                  全局颜色健康阈值（卡片色条与地球飞线共用）
                </div>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  {(
                    [
                      ["latencyGood", "绿色延迟 ≤ (ms)"],
                      ["latencyWarn", "黄色延迟 ≤ (ms)"],
                      ["latencyHigh", "橙色延迟 ≤ (ms)"],
                      ["lossGood", "绿色丢包 ≤ (%)"],
                      ["lossWarn", "橙/红丢包 ≥ (%)"],
                    ] as const
                  ).map(([field, label]) => (
                    <label key={field} className="space-y-1 text-[11px] text-fg-muted">
                      <span>{label}</span>
                      <input
                        type="number"
                        min={0}
                        step={field.startsWith("loss") ? 0.5 : 10}
                        value={pingConfig.thresholds[field]}
                        onChange={(e) =>
                          patchConfig((d) => {
                            const v = Number(e.target.value);
                            if (Number.isFinite(v) && v >= 0) {
                              d.thresholds[field] = v;
                            }
                            return d;
                          })
                        }
                        className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs text-fg tabular-nums focus:border-[var(--accent)] focus:outline-none"
                      />
                    </label>
                  ))}
                </div>
              </div>

              {/* Global Matching Rules */}
              <div className="space-y-2.5 border-t border-[var(--border)] pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-medium text-fg-muted">
                      全局自动匹配规则（支持 `|` 关键词或 `/正则/`）
                    </div>
                    <div className="text-[11px] text-fg-subtle">
                      未单独配置的机器会按以下优先级自动挑出最多 3 条任务，支持指向外部城市或探针主机
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => addRule("city")}
                      className="orbit-btn px-2.5 py-1 text-xs"
                    >
                      <Plus className="size-3.5" />
                      城市规则
                    </button>
                    <button
                      type="button"
                      onClick={() => addRule("host")}
                      disabled={nodes.length === 0}
                      className="orbit-btn px-2.5 py-1 text-xs disabled:opacity-40"
                    >
                      <Plus className="size-3.5 text-info" />
                      主机规则
                    </button>
                  </div>
                </div>

                <div className="space-y-2">
                  {pingConfig.rules.map((rule, idx) => {
                    const isHostRule = Boolean(rule.targetNodeUuid);
                    return (
                      <div
                        key={rule.id}
                        className="orbit-subpanel space-y-2 rounded-xl p-2.5"
                      >
                        <div className="grid grid-cols-[1fr_1.4fr_auto] items-center gap-2">
                          <input
                            type="text"
                            value={rule.label}
                            onChange={(e) => updateRule(idx, { label: e.target.value })}
                            placeholder="显示简称"
                            className="min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-xs text-fg focus:border-[var(--accent)] focus:outline-none"
                          />
                          <input
                            type="text"
                            value={rule.match}
                            onChange={(e) => updateRule(idx, { match: e.target.value })}
                            placeholder="匹配关键词|正则"
                            className="min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1 font-mono text-xs text-fg focus:border-[var(--accent)] focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => removeRule(idx)}
                            className="rounded-md p-1 text-fg-subtle hover:text-bad"
                            title="删除规则"
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        </div>

                        <div className="grid grid-cols-[auto_1fr] items-center gap-2">
                          <div className="grid grid-cols-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-0.5 text-[11px]">
                            <button
                              type="button"
                              onClick={() =>
                                updateRule(idx, {
                                  targetNodeUuid: undefined,
                                  targetGeo: rule.targetGeo || "上海",
                                })
                              }
                              className={cn(
                                "rounded-md px-2 py-0.5 transition-colors",
                                !isHostRule
                                  ? "bg-[var(--accent-soft)] font-medium text-[var(--accent)]"
                                  : "text-fg-muted hover:text-fg"
                              )}
                            >
                              外部城市
                            </button>
                            <button
                              type="button"
                              disabled={nodes.length === 0}
                              onClick={() => {
                                const guessed =
                                  guessPeerNode(rule.match || rule.label, nodes) ??
                                  nodes[0];
                                if (!guessed) return;
                                updateRule(idx, {
                                  targetNodeUuid: guessed.uuid,
                                  targetGeo: undefined,
                                });
                              }}
                              className={cn(
                                "rounded-md px-2 py-0.5 transition-colors disabled:opacity-40",
                                isHostRule
                                  ? "bg-[var(--accent-soft)] font-medium text-[var(--accent)]"
                                  : "text-fg-muted hover:text-fg"
                              )}
                            >
                              探针主机
                            </button>
                          </div>

                          {isHostRule ? (
                            <select
                              value={rule.targetNodeUuid ?? ""}
                              onChange={(e) => {
                                const host = nodes.find((n) => n.uuid === e.target.value);
                                updateRule(idx, {
                                  targetNodeUuid: e.target.value || undefined,
                                  targetGeo: undefined,
                                  ...(host
                                    ? {
                                        label: shortenTaskName(host.name),
                                        match: host.name,
                                      }
                                    : {}),
                                });
                              }}
                              className="min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-xs text-fg focus:border-[var(--accent)] focus:outline-none"
                            >
                              {nodes.map((n) => (
                                <option key={n.uuid} value={n.uuid}>
                                  {getRegionEmoji(n.region)} {n.name}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <input
                              type="text"
                              list="orbit-geo-presets"
                              value={rule.targetGeo ?? ""}
                              onChange={(e) =>
                                updateRule(idx, {
                                  targetGeo: e.target.value,
                                  targetNodeUuid: undefined,
                                })
                              }
                              placeholder="飞线城市 / 经纬度"
                              className="min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-xs text-fg focus:border-[var(--accent)] focus:outline-none"
                            />
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          ) : null}

          <datalist id="orbit-geo-presets">
            {PRESET_GEO_OPTIONS.map((city) => (
              <option key={city} value={city} />
            ))}
          </datalist>
        </div>
      </aside>
    </div>
  );
}
