import { describe, expect, it, vi, beforeEach } from "vitest";
import { mount } from "@vue/test-utils";
import { createI18n } from "vue-i18n";
import { ElAlert, ElButton, ElTag } from "element-plus";
import BidLegacyReportView from "@/views/module_bid/components/BidLegacyReportView.vue";
import BidRequirementAPI from "@/api/module_bid/requirement";

vi.mock("@/api/module_bid/requirement", () => ({
  default: {
    report: vi.fn(),
    documentNodes: vi.fn(),
  },
}));

const report = {
  snapshot_id: 7,
  basic_info: {
    project_name: "景区票务系统建设及运维服务（询比采购）",
    budget: "98万元",
    deadline: "2026年12月20日09:30",
  },
  metrics: {
    item_count: 4,
    marker_count: 2,
    needs_review: 2,
    marker_omissions: 1,
    batch_total: 3,
    batch_failed: 0,
  },
  sections: {
    qualification: {
      count: 1,
      items: [{
        point_id: "candidate-b1-i1", title: "提供有效的营业执照复印件", category: "qualification",
        status: "pending", materials: ["营业执照复印件"], response_section: null,
        needs_review: true, review_reason: "必审：资格/实质性条款", score: null,
        source_node_ids: ["n1"], source_quotes: ["提供营业执照"], section_label: "符合性",
      }],
    },
    substantive: {
      count: 1,
      items: [{
        point_id: "candidate-b1-i2", title: "不得提供虚假资料", category: "substantive",
        status: "pending", materials: [], response_section: null,
        needs_review: true, review_reason: "必审：资格/实质性条款", score: null,
        source_node_ids: ["n2"], source_quotes: ["不得在响应文件中提供虚假资料"], section_label: "实质性",
      }],
    },
    scoring: {
      count: 1,
      items: [{
        point_id: "candidate-b2-i1", title: "技术方案", category: "scoring",
        status: "pending", materials: [], response_section: "技术方案",
        needs_review: false, review_reason: null,
        score: { dimension: "技术方案", points: 45, criteria: "满足要求得 45 分" },
        source_node_ids: ["n3"], source_quotes: ["技术方案 45 分"], section_label: "评分办法",
      }],
    },
    requirements: {
      count: 1,
      items: [{
        point_id: "candidate-b2-i2", title: "按第三章服务要求编制响应内容", category: "technical_commercial",
        status: "pending", materials: [], response_section: null,
        needs_review: false, review_reason: null, score: null,
        source_node_ids: ["n4"], source_quotes: ["按第三章服务要求编制"], section_label: "技术要求",
      }],
    },
  },
  materials: [{ name: "营业执照复印件", count: 1 }],
  self_checks: {
    total: 3,
    summary: [{ explanation: "可能漏项：清单未引用此重点标记原文", count: 3 }],
    gaps: [],
  },
  reconciliation: [],
};

/** 整篇原文：document 根 + 章节 + 段落，节点带 data-node-id。 */
const nodes = {
  snapshot_id: 7,
  nodes: [
    { node_id: "root", parent_node_id: null, ordinal: 0, node_type: "document", title_level: null, text: "", xml_path: null, attributes: {}, warning_codes: [], needs_review: false },
    { node_id: "n0", parent_node_id: "root", ordinal: 1, node_type: "chapter", title_level: 1, text: "第一章 采购公告", xml_path: null, attributes: {}, warning_codes: [], needs_review: false },
    { node_id: "n1", parent_node_id: "root", ordinal: 2, node_type: "paragraph", title_level: null, text: "供应商须提供营业执照。", xml_path: null, attributes: {}, warning_codes: [], needs_review: false },
    { node_id: "n2", parent_node_id: "root", ordinal: 3, node_type: "paragraph", title_level: null, text: "供应商不得在响应文件中提供虚假资料。", xml_path: null, attributes: {}, warning_codes: [], needs_review: false },
    { node_id: "n3", parent_node_id: "root", ordinal: 4, node_type: "paragraph", title_level: null, text: "技术方案 45 分，满足要求得满分。", xml_path: null, attributes: {}, warning_codes: [], needs_review: false },
    { node_id: "n4", parent_node_id: "root", ordinal: 5, node_type: "paragraph", title_level: null, text: "按第三章服务要求编制响应内容。", xml_path: null, attributes: {}, warning_codes: [], needs_review: false },
  ],
};

const mountView = () => mount(BidLegacyReportView, {
  props: { snapshotId: 7 },
  global: {
    stubs: { ElAlert, ElButton, ElTag },
    plugins: [createI18n({ legacy: false, locale: "zh", messages: { zh: {} } })],
  },
});

beforeEach(() => {
  // jsdom 未实现 Element.scrollTo，报告页定位滚动需要手动补齐。
  if (typeof Element !== "undefined" && !Element.prototype.scrollTo) {
    Element.prototype.scrollTo = () => {};
  }
  vi.mocked(BidRequirementAPI.report).mockResolvedValue({ data: { data: report } } as never);
  vi.mocked(BidRequirementAPI.documentNodes).mockResolvedValue({ data: { data: nodes } } as never);
});

describe("BidLegacyReportView 解析报告", () => {
  it("按风险优先级渲染板块：资格与废标在前", async () => {
    const wrapper = mountView();
    await vi.waitFor(() => expect(wrapper.vm.report).toBeTruthy());
    const sections = wrapper.findAll(".report-section");
    const keys = sections.map((node) => node.attributes("data-section"));
    expect(keys.indexOf("qualification")).toBeLessThan(keys.indexOf("substantive"));
    expect(keys.indexOf("substantive")).toBeLessThan(keys.indexOf("scoring"));
    expect(keys.indexOf("scoring")).toBeLessThan(keys.indexOf("requirements"));
  });

  it("指标条展示事项数、标记数、建议关注与批次", async () => {
    const wrapper = mountView();
    await vi.waitFor(() => expect(wrapper.vm.report).toBeTruthy());
    const labels = wrapper.findAll(".report-metric-label").map((node) => node.text());
    const values = wrapper.findAll(".report-metric-value").map((node) => node.text());
    expect(labels).toEqual(["应标事项", "重点标记", "建议人工关注", "批次"]);
    expect(values).toEqual(["4", "2", "2", "3/3"]);
  });

  it("资格与废标条款默认展开，评分项与服务需求默认收起", async () => {
    const wrapper = mountView();
    await vi.waitFor(() => expect(wrapper.vm.report).toBeTruthy());
    expect(wrapper.find('[data-point-id="candidate-b1-i1"]').exists()).toBe(true);
    expect(wrapper.find('[data-point-id="candidate-b1-i2"]').exists()).toBe(true);
    expect(wrapper.find('[data-point-id="candidate-b2-i1"]').exists()).toBe(false);
    expect(wrapper.find('[data-point-id="candidate-b2-i2"]').exists()).toBe(false);
  });

  it("点击板块标题行可切换展开/收起", async () => {
    const wrapper = mountView();
    await vi.waitFor(() => expect(wrapper.vm.report).toBeTruthy());
    const scoring = wrapper.find('[data-section="scoring"] .report-section-heading');
    await scoring.trigger("click");
    expect(wrapper.find('[data-point-id="candidate-b2-i1"]').exists()).toBe(true);
    await scoring.trigger("click");
    expect(wrapper.find('[data-point-id="candidate-b2-i1"]').exists()).toBe(false);
  });

  it("右栏渲染整篇招标文件原文", async () => {
    const wrapper = mountView();
    await vi.waitFor(() => expect(wrapper.vm.report).toBeTruthy());
    await vi.waitFor(() => expect(wrapper.findAll("[data-node-id]").length).toBeGreaterThan(0));
    const content = wrapper.find(".report-source-content");
    expect(content.text()).toContain("供应商须提供营业执照。");
    expect(content.text()).toContain("按第三章服务要求编制响应内容。");
  });

  it("点击事项后右侧原文高亮引文并标记当前对照", async () => {
    const wrapper = mountView();
    await vi.waitFor(() => expect(wrapper.vm.report).toBeTruthy());
    await vi.waitFor(() => expect(wrapper.findAll("[data-node-id]").length).toBeGreaterThan(0));
    await wrapper.find('[data-point-id="candidate-b1-i1"]').trigger("click");
    expect(wrapper.find(".report-source-selected").text()).toContain("提供有效的营业执照复印件");
    const marks = wrapper.findAll(".bid-quote-text__mark");
    expect(marks.map((node) => node.text())).toContain("提供营业执照");
  });

  it("点选事项后渲染连接线，连接左栏条目与右侧原文节点", async () => {
    const wrapper = mountView();
    await vi.waitFor(() => expect(wrapper.vm.report).toBeTruthy());
    await vi.waitFor(() => expect(wrapper.findAll("[data-node-id]").length).toBeGreaterThan(0));
    expect(wrapper.find(".report-connector").exists()).toBe(false);
    await wrapper.find('[data-point-id="candidate-b1-i1"]').trigger("click");
    // 连接线经 rAF 异步刷新，等待时间盒内至少一帧。
    await new Promise((resolve) => setTimeout(resolve, 300));
    const svg = wrapper.find(".report-connector");
    expect(svg.exists()).toBe(true);
    expect(svg.find("path").attributes("d")).toMatch(/^M /);
  });

  it("板块事项单行紧凑展示，分值与需关注标签保留", async () => {
    const wrapper = mountView();
    await vi.waitFor(() => expect(wrapper.vm.report).toBeTruthy());
    const scoringHeading = wrapper.find('[data-section="scoring"] .report-section-heading');
    await scoringHeading.trigger("click");
    const scoring = wrapper.find('[data-point-id="candidate-b2-i1"]');
    expect(scoring.text()).toContain("45 分");
    const qualification = wrapper.find('[data-point-id="candidate-b1-i1"]');
    expect(qualification.text()).toContain("需关注");
  });

  it("条目标题超长截断为 18 字，悬停提示保留全文", async () => {
    const longReport = JSON.parse(JSON.stringify(report)) as typeof report;
    longReport.sections.qualification.items[0]!.title = "这是一条特别特别特别特别特别长的资格要求标题需要被截断处理";
    vi.mocked(BidRequirementAPI.report).mockResolvedValue({ data: { data: longReport } } as never);
    const wrapper = mountView();
    await vi.waitFor(() => expect(wrapper.vm.report).toBeTruthy());
    const item = wrapper.find('[data-point-id="candidate-b1-i1"] .report-item-text');
    expect(item.text()).toBe("这是一条特别特别特别特别特别长的资格…");
    expect(item.attributes("title")).toBe("这是一条特别特别特别特别特别长的资格要求标题需要被截断处理");
    wrapper.unmount();
  });

  it("空板块不渲染：other 无事项时不出现在页面上", async () => {
    const wrapper = mountView();
    await vi.waitFor(() => expect(wrapper.vm.report).toBeTruthy());
    expect(wrapper.find('[data-section="other"]').exists()).toBe(false);
  });

  it("自检提示默认折叠，标注引擎自检语义", async () => {
    const wrapper = mountView();
    await vi.waitFor(() => expect(wrapper.vm.report).toBeTruthy());
    const selfChecks = wrapper.find('[data-section="self-checks"]');
    expect(selfChecks.exists()).toBe(true);
    expect(selfChecks.text()).toContain("引擎自检，非待办");
    expect(selfChecks.find(".report-checks").exists()).toBe(false);
  });

  it("基本信息头部展示项目名/预算/截止时间，空值不渲染", async () => {
    const wrapper = mountView();
    await vi.waitFor(() => expect(wrapper.vm.report).toBeTruthy());
    const basicInfo = wrapper.find('[data-section="basic-info"]');
    expect(basicInfo.exists()).toBe(true);
    expect(basicInfo.text()).toContain("景区票务系统建设及运维服务（询比采购）");
    expect(basicInfo.text()).toContain("98万元");
    expect(basicInfo.text()).toContain("2026年12月20日09:30");
    const labels = basicInfo.findAll(".report-basic-info-label").map((node) => node.text());
    expect(labels).not.toContain("最高限价");
    expect(labels).not.toContain("保证金");
    expect(labels).not.toContain("联系方式");
  });

  it("basic_info 为空时头部整块不渲染", async () => {
    vi.mocked(BidRequirementAPI.report).mockResolvedValue({
      data: { data: { ...report, basic_info: null } },
    } as never);
    const wrapper = mountView();
    await vi.waitFor(() => expect(wrapper.vm.report).toBeTruthy());
    expect(wrapper.find('[data-section="basic-info"]').exists()).toBe(false);
    wrapper.unmount();
  });

  it("应答文件清单默认收起，点开后聚合展示材料与出现次数", async () => {
    const wrapper = mountView();
    await vi.waitFor(() => expect(wrapper.vm.report).toBeTruthy());
    const materials = wrapper.find('[data-section="materials"]');
    expect(materials.exists()).toBe(true);
    expect(materials.text()).not.toContain("营业执照复印件");
    await materials.find(".report-section-heading").trigger("click");
    expect(materials.text()).toContain("营业执照复印件");
  });

  it("加载失败展示错误提示，不渲染报告主体", async () => {
    vi.mocked(BidRequirementAPI.report).mockRejectedValue(new Error("boom") as never);
    const wrapper = mountView();
    await vi.waitFor(() => expect(wrapper.vm.error).toBeTruthy());
    expect(wrapper.find(".report-error").exists()).toBe(true);
    expect(wrapper.find(".report-metrics").exists()).toBe(false);
  });
});
