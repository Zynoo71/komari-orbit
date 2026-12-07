# komari-orbit 开发约定

本仓库是 Komari Monitor (1.3.0+) 的第三方主题项目 **Komari Orbit**。

## 技术栈
- Vite + React 19 + TypeScript + Tailwind CSS v4
- 地球可视化：`d3-geo` + `topojson-client` + `world-atlas` + HiDPI Canvas 2D（不引入 `three.js` / `globe.gl` 等重型 3D 包，保持主题轻量化）
- 图表：`recharts`
- 包管理与打包：`bun`

## 核心约束
1. **改代码走分支**：所有改动在特性分支开发，通过 `bun run typecheck` 和 `bun run build` 验证后再合并回 `main`。
2. **绝不产生刷新离线闪烁**：首屏 WS 与 HTTP RPC 必须并行启动；未拿到实时帧前保持 `syncing` 态，不能渲染为 `offline`。
3. **Ping 卡片上限 3 条**：单台机器在首页卡片最多展示 3 条延迟/丢包检测行，确保卡片整齐；所有配置项同时支持前台调试导出与 Komari 后台 `theme_settings` 持久化。
4. **Komari 路径兼容**：`/admin`、`/terminal` 交由 Komari 服务端处理；页脚保留 `Powered by Komari Monitor.`。
