import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const target = env.VITE_KOMARI_TARGET?.trim();

  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
      },
    },
    build: {
      outDir: "dist",
      emptyOutDir: true,
      sourcemap: false,
      rollupOptions: {
        output: {
          manualChunks: {
            "vendor-charts": ["recharts"],
            "vendor-geo": ["d3-geo", "topojson-client", "world-atlas/countries-110m.json"],
          },
        },
      },
    },
    server: {
      port: 5174,
      ...(target
        ? {
            proxy: {
              "/api/clients": {
                target,
                changeOrigin: true,
                ws: true,
              },
              "/api": {
                target,
                changeOrigin: true,
              },
              "/images": {
                target,
                changeOrigin: true,
              },
              "/favicon.ico": {
                target,
                changeOrigin: true,
              },
            },
          }
        : {}),
    },
  };
});
