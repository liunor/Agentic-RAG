import { createApp, defineComponent, h } from "vue";
import ElementPlus from "element-plus";
import "element-plus/dist/index.css";
import Reader from "../src/views/module_bid/components/BidDocumentReader.vue";
import FaDialog from "../src/components/modal/fa-dialog/index.vue";
import "../src/styles/core/_brand-tokens.generated.scss";
import "../src/styles/core/_fa-tokens.scss";
import "./style.css";

const t = (key: string, values?: Record<string, unknown>) => {
  if (key.endsWith("markerSummary")) return `${values?.uncovered ?? 0} / ${values?.total ?? 0} 未覆盖`;
  if (key.endsWith("sourceNode")) return `来源节点 ${values?.nodeId ?? ""}`;
  if (key.endsWith("multiNodeHint")) return `跨越 ${values?.count ?? 0} 个节点`;
  const labels: Record<string, string> = {
    "common.bid.documentReader.title": "招标文件阅读器",
    "common.bid.documentReader.subtitle": "在原文中核对章节与要求",
    "common.bid.documentReader.openReader": "打开阅读器",
    "common.bid.documentReader.refresh": "刷新",
    "common.bid.documentReader.tocTitle": "章节目录",
    "common.bid.documentReader.markerTitle": "重点标记检查",
    "common.bid.documentReader.selectionAction": "新增应标事项",
    "common.bid.documentReader.dialogTitle": "新增应标事项",
    "common.bid.documentReader.quoteTitle": "原文引用",
    "common.bid.documentReader.requirementText": "应答要求",
    "common.bid.documentReader.requirementPlaceholder": "请输入应答要求",
    "common.bid.documentReader.category": "事项类别",
    "common.bid.documentReader.categoryPlaceholder": "请选择类别",
    "common.bid.documentReader.note": "备注",
    "common.bid.documentReader.notePlaceholder": "补充备注",
    "common.bid.documentReader.submit": "登记事项",
    "common.bid.documentReader.submitSuccess": "事项已登记",
    "common.bid.documentReader.textRequired": "请输入应答要求",
    "common.bid.documentReader.markerCritical": "关键",
    "common.bid.documentReader.markerImportant": "重要",
    "common.bid.documentReader.markerSubstantive": "实质",
    "common.bid.documentReader.markerUncovered": "未覆盖",
    "common.bid.documentReader.markerCovered": "已覆盖",
    "common.bid.documentReader.categories.qualification": "资格要求",
    "common.bid.documentReader.categories.substantive": "实质性要求",
    "common.bid.documentReader.categories.scoring": "评分项",
    "common.bid.documentReader.categories.technical_commercial": "技术/商务",
    "common.bid.documentReader.categories.format_attachment": "格式/附件",
    "common.bid.documentReader.categories.other": "其他",
    "common.cancel": "取消",
  };
  return labels[key] ?? key;
};

const EmptyState = defineComponent({
  props: { title: String, description: String },
  setup: (props) => () => h("div", [h("h3", props.title), h("p", props.description)]),
});
const SvgIcon = defineComponent({ setup: () => () => h("span", { "aria-hidden": "true" }) });

const app = createApp({
  setup() {
    return () => h("main", { class: "fixture" }, [
      h("h1", "BidDocumentReader · local mock QA"),
      h(Reader, { projectId: 741, onChanged: () => {} }),
    ]);
  },
});
app.use(ElementPlus);
app.config.globalProperties.$t = t;
app.provide("i18n", { global: { t, te: () => false } });
app.component("FaDialog", FaDialog);
app.component("FaEmptyState", EmptyState);
app.component("FaSvgIcon", SvgIcon);
app.mount("#app");
