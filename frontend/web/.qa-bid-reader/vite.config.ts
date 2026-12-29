import { fileURLToPath } from "node:url";
import path from "node:path";
import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";

const web = fileURLToPath(new URL("..", import.meta.url));
const src = path.join(web, "src");

export default defineConfig({
  plugins: [vue()],
  resolve: {
    alias: [
      { find: "@/api/module_bid/requirement", replacement: path.join(fileURLToPath(new URL(".", import.meta.url)), "mock-requirement.ts") },
      { find: "@", replacement: src },
    ],
  },
  server: { host: "127.0.0.1", port: 5196, strictPort: true, open: false },
});
