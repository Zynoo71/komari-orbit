import { Moon, Orbit, SlidersHorizontal, Sun, UserCircle } from "lucide-react";
import { useApp } from "@/contexts/AppContext";

export function Header({
  onOpenPingConfig,
}: {
  onOpenPingConfig: (nodeUuid?: string) => void;
}) {
  const {
    sitename,
    mockActive,
    hasLocalPingOverride,
    resolvedTheme,
    setAppearance,
    goHome,
  } = useApp();

  const isDark = resolvedTheme === "dark";

  return (
    <header className="sticky top-0 z-30 border-b border-[var(--border)] bg-[color-mix(in_srgb,var(--bg)_78%,transparent)] backdrop-blur-xl">
      <div className="mx-auto flex h-15 w-full max-w-[1440px] items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
        <button
          type="button"
          onClick={goHome}
          className="flex min-w-0 items-center gap-2.5 text-left transition-opacity hover:opacity-85"
        >
          <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] ring-1 ring-[color-mix(in_srgb,var(--accent)_28%,transparent)]">
            <Orbit className="size-4.5" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="truncate text-[16px] font-semibold tracking-tight">
                {sitename}
              </span>
              {mockActive ? (
                <span className="rounded-full border border-[var(--border)] bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-medium text-[var(--accent)]">
                  预览数据
                </span>
              ) : null}
            </div>
          </div>
        </button>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => onOpenPingConfig()}
            className="orbit-btn relative px-2.5 py-1.5 text-xs"
            title="自定义延迟与丢包检测配置"
          >
            <SlidersHorizontal className="size-3.5 text-[var(--accent)]" />
            <span className="hidden sm:inline">Ping 配置</span>
            {hasLocalPingOverride ? (
              <span
                className="size-1.5 rounded-full bg-[var(--accent)]"
                title="已应用本地配置预览"
              />
            ) : null}
          </button>

          <button
            type="button"
            onClick={() => setAppearance(isDark ? "light" : "dark")}
            className="orbit-icon-btn"
            aria-label={isDark ? "切换浅色模式" : "切换深色模式"}
            title={isDark ? "切换雾白瓷光" : "切换深空微光"}
          >
            {isDark ? <Sun className="size-4" /> : <Moon className="size-4" />}
          </button>

          <a
            href="/admin"
            target="_blank"
            rel="noopener noreferrer"
            className="orbit-icon-btn"
            aria-label="进入 Komari 后台"
            title="进入 Komari 后台"
          >
            <UserCircle className="size-4" />
          </a>
        </div>
      </div>
    </header>
  );
}
