# Shiliu-Agent Web 前端

本目录迁入了标书平台项目的 Vue 3 + Vite + TypeScript + Element Plus 管理端框架，并保留了其知识库页面、公共组件、布局和样式。重点页面：

- `src/views/module_knowledge/regulation_search/`：制度检索
- `src/views/module_knowledge/config/`：知识库参数配置
- `src/views/module_knowledge/material/`、`qa/`、`review/`、`audit/`、`category/`：知识库材料、问答与管理页面

## 本地启动

需要 Node.js 20.19+ 和 pnpm 9。安装依赖后在此目录运行：

```powershell
pnpm install
pnpm dev
```

默认前端端口为 `5182`，API 代理目标为 `http://127.0.0.1:8000`。环境变量可在 `.env` 与 `.env.development` 中修改。

## 后端对接状态

迁入的知识库页面沿用参考平台接口契约（`/api/v1/knowledge/...`）和菜单/登录体系。当前 Shiliu-Agent 后端提供 `/api/chat/stream`，尚未实现这些知识库管理、会话及认证接口；因此迁入的是可继续接线的前端平台和原页面，不代表知识库管理已连通当前后端。
