import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, ".", "");
  const frontendPort = Number(env.FRONTEND_PORT || 5173);
  const backendPort = env.BACKEND_PORT || "8000";
  const backendTarget = (
    env.BACKEND_URL || `http://127.0.0.1:${backendPort}`
  ).replace(/\/$/, "");

  const apiProxy = {
    "/api": {
      target: backendTarget,
      rewrite: (p: string) => p.replace(/^\/api/, ""),
    },
  };

  return {
    server: {
      port: frontendPort,
      strictPort: true,
      allowedHosts: [".trycloudflare.com"],
      proxy: apiProxy,
    },
    preview: {
      port: frontendPort,
      strictPort: true,
      proxy: apiProxy,
    },
  };
});
