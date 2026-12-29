/**
 * 本地浏览器验收夹具（未跟踪文件，仅用于本地验证，不参与产品构建）。
 *
 * 在真实浏览器里挂载投标模块的真实组件（BidRunPanel / BidRequirementWorkbench），
 * 网络请求走同源 /api/v1，由本地 mock 后端应答。
 *
 * URL 参数：
 * - view=run|workbench     挂载哪个组件
 * - scenario=<名称>        mock 后端场景
 * - project=<项目 ID>
 */
import { createApp, defineComponent, h } from "vue";
import ElementPlus from "element-plus";
import zhCn from "element-plus/es/locale/lang/zh-cn";

import "element-plus/theme-chalk/base.css";
import "@styles/tailwind.css";
import "@styles/index.scss";

import { initI18n } from "@/locales";
import BidRunPanel from "@/views/module_bid/components/BidRunPanel.vue";
import BidRequirementWorkbench from "@/views/module_bid/components/BidRequirementWorkbench.vue";

const params = new URLSearchParams(window.location.search);
const view = params.get("view") ?? "run";
const scenario = params.get("scenario") ?? "happy";
const projectId = Number(params.get("project") ?? 42);

// 场景必须先于组件挂载生效（组件的 watch(..., {immediate:true}) 会立即拉数据）
await fetch("/api/v1/__harness__/scenario", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ scenario }),
});

const Root = defineComponent({
  name: "BidHarnessRoot",
  setup() {
    return () =>
      view === "workbench"
        ? h(BidRequirementWorkbench, { projectId })
        : h(BidRunPanel, { projectId });
  },
});

const app = createApp(Root);
initI18n(app);
app.use(ElementPlus, { locale: zhCn });
// v-hasPerm 在真实应用里依赖权限 store；夹具里放行，便于点击授权类按钮
app.directive("hasPerm", {
  mounted() {},
  updated() {},
});
app.mount("#app");

(window as unknown as Record<string, unknown>).__harness = { app, view, scenario, projectId };
