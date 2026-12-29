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

## 后端对接

前端通过 Vite 将 `/api/v1/*` 和 `/api/chat/*` 代理到 `http://127.0.0.1:8000`。当前后端已接入平台登录/菜单、制度检索会话与流式问答、知识库参数读写、Embedding/Rerank/生成模型连通性检查，以及通用问答接口。

本地登录账号在项目根目录 `.env` 中由 `PLATFORM_USERNAME` 和 `PLATFORM_PASSWORD` 设置；示例配置见根目录 `.env.example`。配置页的检索条数、切片长度、重叠比例和 Rerank 开关接入了当前 RAG 设置，保存内容写入 `storage/platform_knowledge_config.json`。

材料管理、分类、审核、审计等迁入页面还需要对应的数据模型和业务接口，当前未放入登录菜单，也未接入当前后端。
