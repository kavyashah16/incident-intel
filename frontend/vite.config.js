import { defineConfig } from "vite";

const target = "http://127.0.0.1:3000";
// Keep the browser's Host header for the dashboard's same-origin check.
const proxy = {
  "/dashboard/api": { target, changeOrigin: false },
  "/v1": { target, changeOrigin: false },
};

export default defineConfig({
  base: "/dashboard/",
  esbuild: { jsx: "automatic" },
  server: { host: "127.0.0.1", port: 5173, strictPort: true, proxy },
  preview: { host: "127.0.0.1", proxy },
});
