/**
 * 本地验收用的 vite 配置（未跟踪文件）。
 *
 * 复用项目配置的全部插件与别名，只覆盖两处：
 * - 端口改用 5199，避免与日常开发端口冲突；
 * - /api/v1 代理改指向本地 mock 后端 8099（不连接任何真实后端）。
 */
import base from "./vite.config";

export default (env: { mode: string }) => {
  const config = base(env) as Record<string, any>;
  return {
    ...config,
    server: {
      ...config.server,
      port: 5199,
      strictPort: true,
      open: false,
      proxy: {
        "/api/v1": {
          target: "http://127.0.0.1:8099",
          secure: false,
          changeOrigin: true,
        },
      },
    },
  };
};
