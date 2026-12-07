import { useEffect, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  ExternalLink,
  RotateCcw,
  Save,
  Trash2,
  X,
} from "lucide-react";
import { useApp } from "@/contexts/AppContext";
import { cn } from "@/lib/cn";
import { PRESET_GEO_OPTIONS } from "@/lib/geo";
import {
  MAX_NODE_PING_SLOTS,
  SLOT_PALETTE,
  inferDefaultLabel,
  selectPingTasksForNode,
} from "@/lib/ping-config";
import { findMatchedPeerNode } from "@/lib/ping-stats";
import { getRegionEmoji } from "@/lib/region";
import type {
  NodePingSlotOverride,
  OrbitPingConfig,
  PingMetricMode,
} from "@/types/komari";

type TargetMode = "auto" | "city" | "node";

function getSlotTargetMode(slot: NodePingSlotOverride): TargetMode {
  if (slot.targetNodeUuid) return "node";
  if (slot.targetGeo) return "city";
  return "auto";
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
    savingPingConfig,
    mockActive,
    updatePingConfig,
    resetLocalPingConfig,
    savePingConfigToServer,
  } = useApp();

  const [tab, setTab] = useState<"node" | "global">(
    initialNodeUuid ? "node" : "global"
  );
  const [selectedUuid, setSelectedUuid] = useState<string>(
    initialNodeUuid || nodes[0]?.uuid || ""
  );
  const [saveNotice, setSaveNotice] = useState<{
    kind: "ok" | "err";
    text: string;
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    setSaveNotice(null);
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

  const effectiveSlots: NodePingSlotOverride[] = selectedNode
    ? currentOverride?.slots ??
      selectPingTasksForNode(
        availableTasks,
        pingConfig,
        selectedNode.uuid,
        selectedNode.name
      ).map((p) => ({
        taskId: p.task.id,
        taskName: p.task.name,
        label: p.label,
        color: p.color,
        targetGeo: p.targetGeo,
        targetNodeUuid: p.targetNodeUuid,
      }))
    : [];

  const peerNodes = selectedNode
    ? nodes.filter((n) => n.uuid !== selectedNode.uuid)
    : [];

  const patchConfig = (mutator: (draft: OrbitPingConfig) => OrbitPingConfig) => {
    setSaveNotice(null);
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
      setNodeSlots(effectiveSlots.filter((_, i) => i !== existsIdx));
      return;
    }
    if (effectiveSlots.length >= MAX_NODE_PING_SLOTS) return;
    const color = SLOT_PALETTE[effectiveSlots.length % SLOT_PALETTE.length];
    setNodeSlots([
      ...effectiveSlots,
      {
        taskId,
        taskName,
        label: inferDefaultLabel(taskName),
        color,
      },
    ]);
  };

  const updateSlotField = (
    idx: number,
    patch: Partial<NodePingSlotOverride>
  ) => {
    setNodeSlots(
      effectiveSlots.map((slot, i) => (i === idx ? { ...slot, ...patch } : slot))
    );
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

  const handleSave = async () => {
    setSaveNotice(null);
    try {
      await savePingConfigToServer();
      setSaveNotice({
        kind: "ok",
        text: mockActive
          ? "预览模式已保存"
          : "已保存到 Komari 服务端，全站生效",
      });
    } catch (err) {
      setSaveNotice({
        kind: "err",
        text: err instanceof Error ? err.message : "保存失败，请确认管理员登录状态",
      });
    }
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
            <h2 className="text-base font-semibold">Ping 检测与飞线设置</h2>
            <p className="text-xs text-fg-muted">
              单机最多展示 3 条 Komari 后台 Ping 任务 · 保存后对所有访客生效
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="orbit-icon-btn"
            aria-label="关闭设置抽屉"
          >
            <X className="size-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] px-5 py-2.5">
          <div className="flex items-center gap-1 rounded-xl border border-[var(--border)] bg-[var(--well)] p-0.5 text-xs">
            {(
              [
                ["node", "单机定制 (≤3条)"],
                ["global", "全局默认"],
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

          <a
            href="/admin"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex shrink-0 items-center gap-1 text-xs text-fg-muted transition-colors hover:text-fg"
            title="去 Komari 后台添加或管理 Ping 监控任务"
          >
            <span>管理 Ping 任务</span>
            <ExternalLink className="size-3" />
          </a>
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
                        {pingConfig.nodes[n.uuid] ? " ★已定制" : ""}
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

              {/* Real Bound Komari Tasks Checklist */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-fg-muted">
                    该节点在 Komari 后台绑定的 Ping 任务
                  </span>
                  <span className="shrink-0 tabular-nums text-[var(--accent)]">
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
                  <div className="orbit-well rounded-xl p-3 text-xs text-fg-muted">
                    该节点暂未检测到 Ping 采样数据。如需监控新线路，请先在{" "}
                    <a
                      href="/admin"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[var(--accent)] underline"
                    >
                      Komari 后台
                    </a>{" "}
                    为其添加 Ping 监控任务。
                  </div>
                )}
              </div>

              {/* Selected Slots Fine-tuning */}
              <div className="space-y-2.5">
                <span className="text-xs font-medium text-fg-muted">
                  已选展示槽位（排序 / 显示简称 / 飞线终点）
                </span>

                {effectiveSlots.length > 0 ? (
                  effectiveSlots.map((slot, idx) => {
                    const mode = getSlotTargetMode(slot);
                    const resolvedSlot = selectedBundle?.slots.find(
                      (s) =>
                        (slot.taskId !== undefined && s.taskId === slot.taskId) ||
                        (slot.taskName && s.taskName === slot.taskName)
                    );
                    const unmatched = !availableTasks.some(
                      (t) =>
                        (slot.taskId !== undefined && t.id === slot.taskId) ||
                        (slot.taskName && t.name === slot.taskName)
                    );

                    return (
                      <div
                        key={`${slot.taskId ?? slot.taskName}-${idx}`}
                        className="orbit-subpanel space-y-2.5 rounded-xl p-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="truncate text-xs font-medium">
                              #{idx + 1} · {slot.taskName || `任务 ${slot.taskId}`}
                            </span>
                            {unmatched ? (
                              <span className="shrink-0 rounded bg-bad/15 px-1.5 py-0.5 text-[10px] text-bad">
                                后台无此任务
                              </span>
                            ) : null}
                          </div>

                          <div className="flex shrink-0 items-center gap-1">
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

                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-[0.85fr_1.15fr]">
                          <label className="space-y-1 text-[11px] text-fg-muted">
                            <span>显示简称</span>
                            <input
                              type="text"
                              value={slot.label ?? ""}
                              onChange={(e) =>
                                updateSlotField(idx, { label: e.target.value })
                              }
                              placeholder="如 电信 / DE 9929"
                              className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs text-fg focus:border-[var(--accent)] focus:outline-none"
                            />
                          </label>

                          <div className="space-y-1 text-[11px] text-fg-muted">
                            <span>飞线终点模式</span>
                            <div className="grid grid-cols-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-0.5 text-[11px]">
                              {(
                                [
                                  ["auto", "自动识别"],
                                  ["city", "外部城市"],
                                  ["node", "其他机器"],
                                ] as const
                              ).map(([mKey, mLabel]) => (
                                <button
                                  key={mKey}
                                  type="button"
                                  disabled={mKey === "node" && peerNodes.length === 0}
                                  onClick={() => {
                                    if (mKey === "auto") {
                                      updateSlotField(idx, {
                                        targetGeo: undefined,
                                        targetNodeUuid: undefined,
                                      });
                                    } else if (mKey === "city") {
                                      updateSlotField(idx, {
                                        targetNodeUuid: undefined,
                                        targetGeo:
                                          slot.targetGeo ||
                                          (resolvedSlot?.targetKind === "external"
                                            ? resolvedSlot.targetLabel
                                            : "上海"),
                                      });
                                    } else {
                                      const matched =
                                        findMatchedPeerNode(
                                          selectedNode.uuid,
                                          slot.taskName ?? "",
                                          undefined,
                                          undefined,
                                          nodes
                                        ) ?? peerNodes[0];
                                      if (!matched) return;
                                      updateSlotField(idx, {
                                        targetNodeUuid: matched.uuid,
                                        targetGeo: undefined,
                                      });
                                    }
                                  }}
                                  className={cn(
                                    "rounded-md py-1 transition-colors disabled:opacity-40",
                                    mode === mKey
                                      ? "bg-[var(--accent-soft)] font-medium text-[var(--accent)]"
                                      : "text-fg-muted hover:text-fg"
                                  )}
                                >
                                  {mLabel}
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>

                        {mode === "auto" ? (
                          <div className="text-[11px] text-fg-subtle">
                            当前自动识别终点：
                            <span className="ml-1 text-fg-muted">
                              {resolvedSlot
                                ? `${resolvedSlot.targetKind === "node" ? "↗ 主机 " : "城市 "}${resolvedSlot.targetLabel}`
                                : "根据任务名自动解析城市或探针内主机"}
                            </span>
                          </div>
                        ) : mode === "city" ? (
                          <label className="block space-y-1 text-[11px] text-fg-muted">
                            <span>指定城市名或经纬度（lat,lon）</span>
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
                              placeholder="如 上海、法兰克福、35.69,139.69"
                              className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs text-fg focus:border-[var(--accent)] focus:outline-none"
                            />
                          </label>
                        ) : (
                          <label className="block space-y-1 text-[11px] text-fg-muted">
                            <span>指定目标机器（地球飞线直连该机）</span>
                            <select
                              value={slot.targetNodeUuid ?? ""}
                              onChange={(e) =>
                                updateSlotField(idx, {
                                  targetNodeUuid: e.target.value || undefined,
                                  targetGeo: undefined,
                                })
                              }
                              className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs text-fg focus:border-[var(--accent)] focus:outline-none"
                            >
                              {peerNodes.map((peer) => (
                                <option key={peer.uuid} value={peer.uuid}>
                                  {getRegionEmoji(peer.region)} {peer.name}
                                </option>
                              ))}
                            </select>
                          </label>
                        )}
                      </div>
                    );
                  })
                ) : (
                  <p className="text-xs text-fg-subtle">
                    当前未选择任何检测槽位，请点击上方已绑定的任务进行添加。
                  </p>
                )}
              </div>

              {/* Per-node custom latency/loss thresholds */}
              <div className="space-y-2 border-t border-[var(--border)] pt-4">
                <div className="text-xs font-medium text-fg-muted">
                  该节点专属延迟/丢包阈值（留空继承全局默认）
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      ["latencyGood", "绿色 ≤ (ms)", pingConfig.thresholds.latencyGood],
                      ["latencyWarn", "黄色 ≤ (ms)", pingConfig.thresholds.latencyWarn],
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
                        className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs text-fg tabular-nums focus:border-[var(--accent)] focus:outline-none"
                      />
                    </label>
                  ))}
                </div>
              </div>
            </>
          ) : null}

          {tab === "global" ? (
            <div className="space-y-5">
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1.5 text-xs text-fg-muted">
                  <span>卡片统计时间窗口</span>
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
                  <span>卡片延迟数值口径</span>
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

              <div className="space-y-2.5 border-t border-[var(--border)] pt-4">
                <div>
                  <div className="text-xs font-medium text-fg-muted">
                    全局延迟与丢包健康阈值
                  </div>
                  <div className="mt-0.5 text-[11px] text-fg-subtle">
                    卡片曲线、数字与地球飞线共用同一套颜色阈值
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  {(
                    [
                      ["latencyGood", "绿色正常 ≤ (ms)"],
                      ["latencyWarn", "黄色偏高 ≤ (ms)"],
                      ["latencyHigh", "橙色较高 ≤ (ms)"],
                      ["lossGood", "绿色丢包 ≤ (%)"],
                      ["lossWarn", "红色丢包 ≥ (%)"],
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
            </div>
          ) : null}

          <datalist id="orbit-geo-presets">
            {PRESET_GEO_OPTIONS.map((city) => (
              <option key={city} value={city} />
            ))}
          </datalist>
        </div>

        {/* Sticky Footer Action Bar — Direct Save to Komari Server */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] px-5 py-3.5">
          <div className="min-w-0 flex-1 text-xs">
            {saveNotice ? (
              <span
                className={cn(
                  "inline-flex items-center gap-1",
                  saveNotice.kind === "ok" ? "text-ok" : "text-bad"
                )}
              >
                {saveNotice.kind === "ok" ? <Check className="size-3.5" /> : null}
                {saveNotice.text}
              </span>
            ) : hasLocalPingOverride ? (
              <span className="text-warn">有未保存的预览改动</span>
            ) : (
              <span className="text-fg-subtle">已与服务端配置同步</span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {hasLocalPingOverride ? (
              <button
                type="button"
                onClick={resetLocalPingConfig}
                className="orbit-btn px-2.5 py-1.5 text-xs text-fg-muted"
              >
                <RotateCcw className="size-3.5" />
                放弃改动
              </button>
            ) : null}

            <button
              type="button"
              disabled={savingPingConfig}
              onClick={() => void handleSave()}
              className="orbit-btn orbit-btn-primary px-3.5 py-1.5 text-xs disabled:opacity-50"
            >
              <Save className="size-3.5" />
              {savingPingConfig ? "保存中..." : "保存到 Komari"}
            </button>
          </div>
        </div>
      </aside>
    </div>
  );
}
