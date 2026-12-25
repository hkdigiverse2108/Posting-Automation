import { defineConfig, loadEnv } from "vite";
export default defineConfig(({ mode }) => ({
  server: {
    port: 5173,
    strictPort: true,
    allowedHosts: true,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:8001",
        rewrite: (p: string) => p.replace(/^\/api/, ""),
      },
    },
  },
}));
