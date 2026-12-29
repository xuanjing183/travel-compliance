import { defineConfig } from "vite";
const proxy = {
  "/api": {
    target: process.env.DESK_API || "http://127.0.0.1:8011",
    changeOrigin: true,
  },
};
export default defineConfig({ server: { proxy }, preview: { proxy } });
