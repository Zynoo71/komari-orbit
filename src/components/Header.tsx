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
    isAdmin,
    hasLocalPingOverride,
    resolvedTheme,
    setAppearance,
    goHome,
  } = useApp();

  const isDark = resolvedTheme === "dark";

  return (
    <header className="sticky top-0 z-30 border-b border-[color-mix(in_srgb,var(--border)_55%,transparent)] bg-[color-mix(in_srgb,var(--bg)_90%,transparent)]">
      <div className="mx-auto flex h-14 w-full max-w-[1400px] items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
        <button
          type="button"
          onClick={goHome}
          className="flex min-w-0 items-center gap-2.5 text-left transition-opacity hover:opacity-80"
        >
          <Orbit className="size-[18px] shrink-0 text-[var(--accent)]" />
          <span className="truncate text-[15px] font-semibold tracking-tight text-fg">
            {sitename}
          </span>
          {mockActive ? (
            <span className="rounded-full bg-[var(--well)] px-2 py-0.5 text-[10px] font-medium text-fg-muted">
              Demo
            </span>
          ) : null}
        </button>

        <div className="flex shrink-0 items-center gap-1">
          {isAdmin ? (
            <button
              type="button"
              onClick={() => onOpenPingConfig()}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-fg-muted transition-colors hover:bg-[var(--well)] hover:text-fg"
              title="自定义延迟与丢包检测配置"
            >
              <SlidersHorizontal className="size-3.5" />
              <span className="hidden sm:inline">Ping 配置</span>
              {hasLocalPingOverride ? (
                <span className="size-1.5 rounded-full bg-warn" title="有未保存改动" />
              ) : null}
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => setAppearance(isDark ? "light" : "dark")}
            className="orbit-icon-btn"
            aria-label={isDark ? "切换浅色模式" : "切换深色模式"}
            title={isDark ? "浅色模式" : "深色模式"}
          >
            {isDark ? <Sun className="size-[16px]" /> : <Moon className="size-[16px]" />}
          </button>

          <a
            href="/admin"
            target="_blank"
            rel="noopener noreferrer"
            className="orbit-icon-btn"
            aria-label="进入 Komari 后台"
            title="进入 Komari 后台"
          >
            <UserCircle className="size-[16px]" />
          </a>
        </div>
      </div>
    </header>
  );
}
