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

## 专利方法演示

开发环境启动后可打开 [指标总览](http://localhost:5182/#/patent/dashboard) 和 [单次问答过程](http://localhost:5182/#/patent/trace)。两页通过顶部导航切换，生产环境仍需登录。

- 离线评测可导入 `tests/rag_eval/run_eval.py --fact` 生成的 `eval_*.json` 或 `RAGEvalReport.save_json` 生成的详细报告。没有参考锚点的样本不参与保留率统计。
- 在线追踪需先配置现有问答依赖和 Redis，在根目录 `.env` 设置 `PATENT_TRACE_ENABLED=1` 后启动 FastAPI。追踪含原文，仅在可信本机演示时开启，建议前后端均绑定 `127.0.0.1`。
- 报告和问答追踪仅在当前前端页面内存中保存，刷新后清空。每次演示问答使用独立会话，后端仍沿用原有记忆及检查点机制。

录屏时打开单次问答过程，右侧默认展开折叠前后对照。点击保留事实可展开原叶子并高亮原句。橙色提示仅表示摘要没有逐字包含该句。点击回答里的有效编号可查看父摘要（S）、保留事实（F）、补充线索（C）或其他证据（E）。编号由模型引用，需人工核实是否支持对应陈述。

演示请求会重新执行主索引检索以采集排名和折叠判断，耗时包含重新检索开销。降级总结使用的原文与最终生成接收的任务结果分开展示。普通问答不启用演示引用。

## 后端对接

前端通过 Vite 将 `/api/v1/*` 和 `/api/chat/*` 代理到 `http://127.0.0.1:8000`。当前后端已接入平台登录/菜单、制度检索会话与流式问答、知识库参数读写、Embedding/Rerank/生成模型连通性检查，以及通用问答接口。

本地登录账号在项目根目录 `.env` 中由 `PLATFORM_USERNAME` 和 `PLATFORM_PASSWORD` 设置；示例配置见根目录 `.env.example`。配置页的检索条数、切片长度、重叠比例和 Rerank 开关接入了当前 RAG 设置，保存内容写入 `storage/platform_knowledge_config.json`。

材料管理、分类、审核、审计等迁入页面还需要对应的数据模型和业务接口，当前未放入登录菜单，也未接入当前后端。
