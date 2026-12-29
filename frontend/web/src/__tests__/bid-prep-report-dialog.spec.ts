import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { mount } from "@vue/test-utils";
import { createI18n } from "vue-i18n";
import zh from "@/locales/langs/zh.json";
import BidPrepReportDialog from "@/views/module_bid/components/BidPrepReportDialog.vue";
import PrepReportAPI from "@/api/module_bid/prepReport";
import type { DocumentChapter, DocumentChapterChild, SkeletonNode, SkeletonResponse, WritingChecklistResponse } from "@/api/module_bid/prepReport";

vi.mock("@/api/module_bid/prepReport", () => ({
  default: { summary: vi.fn(), skeleton: vi.fn(), chain: vi.fn(), confirm: vi.fn(), batchConfirmDoubts: vi.fn(), writingChecklist: vi.fn() },
}));
vi.mock("@/views/module_bid/components/BidLegacyReportView.vue", () => ({
  default: { name: "BidLegacyReportView", props: ["snapshotId"], template: "<div class='legacy-view-stub' />" },
}));
/** 入口开关真实默认为关闭（生产只剩写作清单）；复核视图相关用例在此把开关拨回 true，持续验证休眠视图未被改坏。 */
const prepReportFlags = vi.hoisted(() => ({ reviewEntries: true }));
vi.mock("@/views/module_bid/components/prepReportFlags", () => ({
  get PREP_REPORT_REVIEW_ENTRIES() {
    return prepReportFlags.reviewEntries;
  },
}));

const counts = (pendingMandatory: number, pendingDoubt: number) => ({ total: 6, must_review: 2, doubt: 2, pre_cleared: 2, confirmed_mandatory: 1, confirmed_doubt: 0, pending_mandatory: pendingMandatory, pending_doubt: pendingDoubt });
const summary = {
  snapshot_id: 60,
  basic_info: { project_name: "办公设备采购项目", budget: "120万元", deadline: "2026-12-20 09:30", bond: "2万元" },
  meta: { item_count: 337, entity_count: 21, batch: { total: 3, succeeded: 3, failed: 0 }, marker_count: 24 },
  metrics: { item_count: 337, marker_count: 24, must_review: 11, doubt: 8, score_total: 100, attention_count: 19, batch_total: 3, batch_failed: 0, qualification_count: 13, substantive_count: 29 },
  review_hints: [{ title: "时间节点", detail: "核对时区、地点与最新澄清" }, { title: "资格条件", detail: "核对原件、有效期与证明形式" }, { title: "评分细则", detail: "核对分值、证明与响应位置" }, { title: "实质性条款", detail: "逐项满足并留存凭证" }],
  attention: { marker_omissions_count: 6, must_review_count: 11, self_check_count: 8, examples: [] },
};
const documentSection = (nodeId: string, title: string, ordinal: number, titleLevel: number, page: number): DocumentChapterChild => ({
  node_id: nodeId,
  kind: "section",
  title,
  ordinal,
  title_level: titleLevel,
  anchor: { node_id: nodeId, locator: null, page, heading_path: ["第六章、合同条款及格式", title] },
  meta: {},
  counts: {},
  children: [],
});
const documentChapter = (input: {
  nodeId: string;
  chapterNo: number;
  title: string;
  sectionCount: number;
  startOrdinal: number | null;
  endOrdinal: number | null;
  completedFromToc?: boolean;
  children?: DocumentChapterChild[];
}): DocumentChapter => ({
  node_id: input.nodeId,
  kind: "document_chapter",
  title: input.title,
  ordinal: input.chapterNo,
  anchor: { node_id: input.nodeId, locator: null, page: null, heading_path: [input.title] },
  meta: {
    chapter_no: input.chapterNo,
    section_count: input.sectionCount,
    start_ordinal: input.startOrdinal,
    end_ordinal: input.endOrdinal,
    completed_from_toc: input.completedFromToc === true,
    detection: input.completedFromToc === true ? "文档目录行补全（正文未识别出该章标题，可能未使用标题样式）" : "正文标题",
  },
  counts: {},
  children: input.children ?? [],
});
/** 真实询比文件的「第 X 章」结构：前 6 章取自正文标题，另加 1 条仅来自目录行的章节。 */
const documentChapters: DocumentChapter[] = [
  documentChapter({ nodeId: "doc-chapter-1", chapterNo: 1, title: "第一章 询比公告", sectionCount: 8, startOrdinal: 42, endOrdinal: 92 }),
  documentChapter({ nodeId: "doc-chapter-2", chapterNo: 2, title: "第二章、询比响应文件", sectionCount: 21, startOrdinal: 93, endOrdinal: 346 }),
  documentChapter({ nodeId: "doc-chapter-3", chapterNo: 3, title: "第三章 技术、服务、商务及其他要求", sectionCount: 6, startOrdinal: 347, endOrdinal: 395 }),
  documentChapter({ nodeId: "doc-chapter-4", chapterNo: 4, title: "第四章、评审方法", sectionCount: 4, startOrdinal: 396, endOrdinal: 436 }),
  documentChapter({ nodeId: "doc-chapter-5", chapterNo: 5, title: "第五章、询比纪律和注意事项", sectionCount: 0, startOrdinal: 437, endOrdinal: 449 }),
  documentChapter({
    nodeId: "doc-chapter-6",
    chapterNo: 6,
    title: "第六章、合同条款及格式",
    sectionCount: 16,
    startOrdinal: 450,
    endOrdinal: 581,
    children: [documentSection("doc-section-1", "一、合同条款", 451, 2, 566), documentSection("doc-section-2", "二、合同格式", 460, 2, 570)],
  }),
  documentChapter({ nodeId: "doc-chapter-toc", chapterNo: 4, title: "第四章合同条款", sectionCount: 0, startOrdinal: null, endOrdinal: null, completedFromToc: true }),
];
const tree: SkeletonResponse = {
  snapshot_id: 60, degraded: false, degraded_hint: null,
  stats: { point_count: 337, entity_count: 21, unassigned_count: 2, chapter_count: 4, material_count: 10 },
  document_chapters: documentChapters,
  nodes: [
    { node_id: "chapter-1", kind: "chapter", title: "第一章 投标函及报价一览表", ordinal: 1, anchor: { node_id: "n1", page: 2, heading_path: "第一章" }, meta: { point_count: 2, entity_count: 1, material_count: 1 }, counts: counts(1, 1), children: [{ node_id: "letter-quote", kind: "letter", title: "报价函", ordinal: 2, anchor: { node_id: "n2", page: 3, heading_path: "第一章 / 报价函" }, meta: { row_count: 2, factor_count: 0, points_total: 0 }, counts: counts(1, 1), children: [] }] },
    { node_id: "score-table", kind: "table", title: "评分表对照", ordinal: 3, anchor: { node_id: "n3", page: 8, heading_path: "第四章 / 评分办法" }, meta: { row_count: 2, factor_count: 5, points_total: 100 }, counts: counts(0, 0), children: [] },
    { node_id: "unassigned", kind: "unassigned", title: "未归位", ordinal: 4, anchor: null, meta: { point_count: 2, gap_count: 2, need_count: 0 }, counts: counts(0, 0), children: [] },
  ],
};
const makeChain = (nodeId: string) => ({
  snapshot_id: 60,
  node: { ...tree.nodes.flatMap((node) => [node, ...(node.children ?? [])]).find((node) => node.node_id === nodeId)!, entity: { kind: "letter", title: nodeId, header: ["项目", "响应"], rows: [{ node_id: `${nodeId}-row1`, cells: ["投标人", "填写名称"] }, { node_id: `${nodeId}-row2`, cells: ["报价", "填写金额"] }], score_factors: [], needs: [], chapter_node_ids: [] } },
  requirements: [{ point_id: `${nodeId}-req`, text: `${nodeId}关联的报价要求`, category: "qualification", level: null, substantive: false, quotes: [{ node_id: "n2", quote: "提供有效报价函", anchor: { node_id: "n2", page: 3, heading_path: "第一章 / 报价函" } }], materials_hint: false }],
  responses: [
    { item_kind: "point", item_ref: `${nodeId}-m1`, tier: "mandatory", text: "提供有效签章", review_reason: "资格要求", needs_review: true, confirmed: false, confirmed_at: null, confirmed_by: null, quote: "提供有效签章", anchor: { node_id: "n2", page: 3, heading_path: "第一章 / 报价函" } },
    { item_kind: "point", item_ref: `${nodeId}-m2`, tier: "mandatory", text: "确认报价有效期", review_reason: null, needs_review: true, confirmed: true, confirmed_at: "2026-12-06T10:00:00Z", confirmed_by: 1, quote: "报价有效期", anchor: { node_id: "n2", page: 3, heading_path: "第一章 / 报价函" } },
    { item_kind: "gap", item_ref: `${nodeId}-d1`, tier: "doubt", text: "编号条目尚未引用", review_reason: null, needs_review: true, confirmed: false, confirmed_at: null, confirmed_by: null, quote: "", anchor: { node_id: "n2", page: 3, heading_path: "第一章 / 报价函" } },
    { item_kind: "gap", item_ref: `${nodeId}-d2`, tier: "doubt", text: "另有一条对账差口", review_reason: null, needs_review: true, confirmed: false, confirmed_at: null, confirmed_by: null, quote: "", anchor: { node_id: "n2", page: 3, heading_path: "第一章 / 报价函" } },
    { item_kind: "point", item_ref: `${nodeId}-p1`, tier: "pre_cleared", text: "系统已核验的普通响应", review_reason: null, needs_review: false, confirmed: false, confirmed_at: null, confirmed_by: null, quote: "普通响应", anchor: { node_id: "n2", page: 3, heading_path: "第一章 / 报价函" } },
    { item_kind: "point", item_ref: `${nodeId}-p2`, tier: "pre_cleared", text: "系统已通过逐字引文校验", review_reason: null, needs_review: false, confirmed: false, confirmed_at: null, confirmed_by: null, quote: "逐字引文", anchor: { node_id: "n2", page: 3, heading_path: "第一章 / 报价函" } },
  ],
  materials: [{ name: "报价函原件", point_id: `${nodeId}-req`, quote: "按格式提交报价函", anchor: { node_id: "n2", page: 3, heading_path: "第一章 / 报价函" }, library_state: "unmatched" }, { name: "签章证明材料", point_id: `${nodeId}-req`, quote: "加盖公章", anchor: { node_id: "n2", page: 3, heading_path: "第一章 / 报价函" }, library_state: "unmatched" }],
  location: { response_sections: ["第一章 投标函及报价一览表"], score_factors: [], target: "报价函" },
});
/** 写作清单：章节（章锚函件实体并入章节点）→ 评分表 → 根级证明材料汇总桶 → 未归位，共 6 条待准备事项。 */
const writingChecklist: WritingChecklistResponse = {
  snapshot_id: 60,
  project_name: "办公设备采购项目",
  basic_info: {
    project_name: "办公设备采购项目",
    budget: "120万元",
    price_cap: "120万元",
    deadline: "2027-01-15 14:30",
    bond: "2万元",
    opening_time: "2027-01-15 14:30",
    opening_location: "市公共资源交易中心 第三开标厅",
    submission_method: "现场递交",
    validity: "90 日历天",
    copies: "正本 1 · 副本 4",
  },
  degraded: false,
  degraded_hint: null,
  progress: { total: 6, pending: 6, prepared: 0, needs_verification: 0 },
  sections: [
    {
      node_id: "chapter-1",
      title: "第一章 投标函及报价一览表",
      kind: "chapter",
      entity_kind: "letter",
      placeholder: false,
      anchor: { node_id: "n1", page: 2, heading_path: "第一章" },
      meta: { point_count: 2, entity_count: 1, material_count: 1 },
      counts: counts(1, 1),
      points: [
        {
          point_id: "point-1",
          text: "投标函须加盖单位公章并由法定代表人签字",
          category: "qualification",
          status: "pending",
          needs_review: true,
          review_reason: "资格要求",
          materials: ["营业执照复印件"],
          response_section: "第一章 投标函及报价一览表",
          unassigned_reason: null,
          quotes: [{ node_id: "n2", quote: "提供有效签章的报价函", anchor: { node_id: "n2", page: 3, heading_path: "第一章 / 报价函" } }],
        },
        {
          point_id: "point-2",
          text: "报价函须整块复制原文格式",
          category: "substantive",
          status: "pending",
          needs_review: false,
          review_reason: null,
          materials: [],
          response_section: "第一章 投标函及报价一览表",
          unassigned_reason: null,
          quotes: [],
        },
      ],
      children: [
        {
          node_id: "letter-quote",
          title: "报价函",
          kind: "letter",
          entity_kind: "letter",
          placeholder: false,
          anchor: { node_id: "n2", page: 3, heading_path: "第一章 / 报价函" },
          meta: { row_count: 2, factor_count: 0, points_total: 0 },
          counts: counts(1, 1),
          points: [],
          children: [],
        },
      ],
    },
    {
      node_id: "score-table",
      title: "评分表对照",
      kind: "table",
      entity_kind: "scoring_table",
      placeholder: false,
      anchor: { node_id: "n3", page: 8, heading_path: "第四章 / 评分办法" },
      meta: { row_count: 2, factor_count: 5, points_total: 100 },
      counts: counts(0, 0),
      points: [
        {
          point_id: "point-3",
          text: "技术评分须按评分表逐项响应",
          category: "scoring",
          status: "pending",
          needs_review: false,
          review_reason: null,
          materials: [],
          response_section: "第四章、评审方法",
          unassigned_reason: null,
          quotes: [],
        },
      ],
      children: [],
    },
    {
      node_id: "materials",
      title: "证明材料",
      kind: "materials_bucket",
      entity_kind: null,
      placeholder: false,
      anchor: null,
      meta: { point_count: 1, material_count: 2 },
      counts: counts(1, 0),
      points: [
        {
          point_id: "point-6",
          text: "资格证明文件须齐备并加盖公章",
          category: "qualification",
          status: "pending",
          needs_review: true,
          review_reason: "资格要求",
          materials: ["营业执照复印件", "法定代表人身份证明"],
          response_section: "第一章 投标函及报价一览表",
          unassigned_reason: null,
          quotes: [],
        },
      ],
      children: [],
    },
    {
      node_id: "unassigned",
      title: "未归位",
      kind: "unassigned",
      entity_kind: null,
      placeholder: false,
      anchor: null,
      meta: { point_count: 2, gap_count: 2, need_count: 0 },
      counts: counts(0, 0),
      points: [
        {
          point_id: "point-4",
          text: "售后服务承诺未匹配到章节",
          category: null,
          status: "pending",
          needs_review: false,
          review_reason: null,
          materials: [],
          response_section: null,
          unassigned_reason: "未找到建议写入章节",
          quotes: [{ node_id: "n9", quote: "承诺 7 天内响应", anchor: { node_id: "n9", page: 12, heading_path: "第三章 / 技术要求" } }],
        },
        {
          point_id: "point-5",
          text: "第二项未归位要求",
          category: null,
          status: "pending",
          needs_review: false,
          review_reason: null,
          materials: [],
          response_section: "第三章 技术、服务、商务及其他要求",
          unassigned_reason: "建议章节标题缺失",
          quotes: [],
        },
      ],
      children: [],
    },
  ],
  materials: [
    { name: "营业执照复印件", point_ids: ["point-1", "point-6"], point_count: 2 },
    { name: "法定代表人身份证明", point_ids: ["point-6"], point_count: 1 },
  ],
  /** 施工图报警条：红=结构性丢失，黄=提示项；红在前。 */
  gaps: [
    { level: "red", kind: "scoring_unstructured", section_id: "rule:2", message: "价格分未匹配到评分表原文", count: 1 },
    { level: "yellow", kind: "empty_section", section_id: null, message: "格式附件缺少附件清单", count: null },
  ],
  /** 大纲 = 评分办法镜像：主观评分项成章节（带小节与分值），客观评分项成逐项响应章节。 */
  outline: {
    sections: [
      {
        id: "rule:1",
        title: "技术方案",
        source: "scoring_rule",
        nature: "subjective",
        points_total: 45,
        required_subsections: ["技术参数响应", "实施方案"],
        requirement_points: [
          { point_id: "point-3", title: "技术评分须按评分表逐项响应", tier: "important", status: "pending" },
        ],
        materials: [{ name: "技术参数证明文件", when: "投标时盖章", form: "复印件加盖公章" }],
      },
      {
        id: "rule:2",
        title: "价格分",
        source: "scoring_rule",
        nature: "objective",
        points_total: 30,
        required_subsections: [],
        requirement_points: [
          { point_id: "point-7", title: "价格分须不超过预算", tier: "normal", status: "prepared" },
        ],
        materials: [],
      },
      {
        id: "format:letter-quote",
        title: "报价函",
        source: "format_attachment",
        nature: null,
        points_total: null,
        required_subsections: [],
        requirement_points: [],
        materials: [],
      },
      {
        id: "group:qualification",
        title: "资格要求",
        source: "requirement_group",
        nature: null,
        points_total: null,
        required_subsections: [],
        requirement_points: [
          { point_id: "point-1", title: "投标函须加盖单位公章并由法定代表人签字", tier: "critical", status: "pending" },
          { point_id: "point-6", title: "资格证明文件须齐备并加盖公章", tier: "critical", status: "needs_verification" },
          // 档位缺省：回落到 writing.tiers 映射。
          { point_id: "point-10", title: "资格证明材料须在有效期内", tier: null, status: "pending" },
        ],
        materials: [
          { name: "营业执照复印件", when: null, form: null, point_id: "point-1" },
          { name: "法定代表人身份证明", when: null, form: null, point_id: "point-6" },
          { name: "法定代表人授权委托书", when: "投标时携带原件", form: "原件", point_id: "point-1" },
        ],
      },
      {
        // 「其他」来源的兜底桶：不进施工图章节，也不进附录行。
        id: "other:rest",
        title: "其他要求",
        source: "other",
        nature: null,
        points_total: null,
        required_subsections: [],
        requirement_points: [{ point_id: "point-9", title: "兜底要求", tier: "normal", status: "pending" }],
        materials: [],
      },
    ],
  },
  /** 评分总览：总分 + 规则明细（旧快照无 scoring_rules 时后端不下发该键）。 */
  scoring_summary: {
    total_points: 75,
    rules: [
      {
        name: "技术方案",
        points: 45,
        nature: "subjective",
        formula: null,
        deduction_rules: [],
        required_subsections: ["技术参数响应", "实施方案"],
        defect_definition: null,
        proofs: [{ what: "技术参数证明文件", form: "复印件加盖公章", when: "投标时盖章" }],
        row_node_id: "row-1",
        row_quote: "技术方案 45 分",
        entity_node_id: "score-table",
      },
      {
        name: "价格分",
        points: 30,
        nature: "objective",
        formula: "价格分 = (最低评标价 / 投标报价) × 30",
        deduction_rules: ["每有一项负偏离扣 0.5 分，扣完为止"],
        required_subsections: [],
        defect_definition: null,
        proofs: [],
        row_node_id: "row-2",
        row_quote: "价格 30 分",
        entity_node_id: "score-table",
      },
    ],
  },
  /** 要求点三档：缺了会废标 / 碰了扣分 / 一般。 */
  tiers: { "point-1": "critical", "point-6": "critical", "point-3": "important", "point-7": "normal", "point-10": "important" },
};
let doubtsBatchConfirmed = false;
let mandatoryConfirmed = false;
/** 报警条跳转打桩：记录被滚入视口的章节元素。 */
const scrollIntoViewMock = vi.fn();

const emptyMessages = {} as typeof zh;
/** 组件源码：jsdom 没有排版引擎，悬挂式布局这类约束只能读样式表断言。
 *  路径必须走变量传入：写成字面量会被 Vite 当成资源引用改写成 dev server 地址。 */
const readSource = (relative: string) => readFileSync(new URL(relative, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const dialogSource = readSource("../views/module_bid/components/BidPrepReportDialog.vue");
/** 取出选择器对应的 CSS 声明块（支持嵌套花括号）。 */
function cssBlock(source: string, selector: string) {
  const index = source.indexOf(selector);
  if (index < 0) return "";
  const start = source.indexOf("{", index);
  if (start < 0) return "";
  let depth = 0;
  for (let i = start; i < source.length; i += 1) {
    if (source[i] === "{") depth += 1;
    if (source[i] === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(start + 1, i);
    }
  }
  return "";
}
const mountDialog = (messages?: typeof zh) => mount(BidPrepReportDialog, {
  props: { modelValue: true, snapshotId: 60 },
  global: {
    stubs: {
      FaDialog: { name: "FaDialog", props: ["modelValue"], template: "<div class='dialog-stub' @keydown.esc='$emit(\"update:modelValue\", false)'><slot /><slot name='footer' /></div>" },
      FaSvgIcon: { template: "<i />" },
      ElDialog: { props: ["modelValue"], template: "<div v-if='modelValue' class='legacy-dialog-stub'><slot /></div>" },
      BidLegacyReportView: { name: "BidLegacyReportView", props: ["snapshotId"], template: "<div class='legacy-view-stub' />" },
      ElTag: { template: "<span class='el-tag'><slot /></span>" },
      ElButton: { template: "<button @click='$emit(\"click\")'><slot /></button>" },
      ElIcon: { template: "<i><slot /></i>" },
      ElAlert: { props: ["title"], template: "<p class='alert'><slot>{{ title }}</slot></p>" },
      ElEmpty: { props: ["description"], template: "<p>{{ description }}</p>" },
    },
    plugins: [createI18n({ legacy: false, locale: "zh", messages: { zh: messages ?? emptyMessages }, missingWarn: false, fallbackWarn: false })],
  },
});
const mounted: ReturnType<typeof mount>[] = [];
const mountTrackedDialog = (messages?: typeof zh) => {
  const wrapper = mountDialog(messages);
  mounted.push(wrapper);
  return wrapper;
};
/** 视图切换：默认写作清单，复核视图需显式切换（开关拨回 true 的休眠视图路径）。 */
const switchView = async (wrapper: ReturnType<typeof mount>, view: "writing" | "review") => {
  await wrapper.find(`.view-toggle-btn[data-view="${view}"]`).trigger("click");
};
const switchToReview = (wrapper: ReturnType<typeof mount>) => switchView(wrapper, "review");
const switchToWriting = (wrapper: ReturnType<typeof mount>) => switchView(wrapper, "writing");
/** 展开一张章节卡：标题行即折叠开关。 */
const openChapter = async (wrapper: ReturnType<typeof mount>, outlineId: string) => {
  await wrapper.find(`[data-outline-id="${outlineId}"] .chapter-head`).trigger("click");
};

beforeEach(() => {
  vi.clearAllMocks();
  doubtsBatchConfirmed = false;
  mandatoryConfirmed = false;
  if (typeof Element !== "undefined" && !Element.prototype.scrollTo) Element.prototype.scrollTo = () => {};
  // jsdom 未实现 scrollIntoView：报警条跳转需要它，单独打桩以便断言目标章节。
  if (typeof Element !== "undefined") Element.prototype.scrollIntoView = scrollIntoViewMock;
  vi.mocked(PrepReportAPI.summary).mockResolvedValue({ data: { data: summary } } as never);
  vi.mocked(PrepReportAPI.skeleton).mockResolvedValue({ data: { data: tree } } as never);
  vi.mocked(PrepReportAPI.writingChecklist).mockImplementation(async () => ({ data: { data: structuredClone(writingChecklist) } } as never));
  vi.mocked(PrepReportAPI.chain).mockImplementation(async (_snapshot, nodeId) => {
    const result = makeChain(nodeId);
    if (mandatoryConfirmed) {
      const row = result.responses.find((response) => response.tier === "mandatory" && !response.confirmed);
      if (row) { row.confirmed = true; row.confirmed_at = "2026-12-06T10:00:00Z"; }
      result.node.counts = counts(0, 1);
    }
    if (doubtsBatchConfirmed) {
      result.responses.filter((row) => row.tier === "doubt").forEach((row) => { row.confirmed = true; row.confirmed_at = "2026-12-06T10:00:00Z"; });
      result.node.counts = counts(1, 0);
    }
    return { data: { data: result } } as never;
  });
  vi.mocked(PrepReportAPI.confirm).mockImplementation(async () => {
    mandatoryConfirmed = true;
    return { data: { data: { item_kind: "point", item_ref: "letter-quote-m1", confirm_kind: "mandatory", method: "single", confirmed_by: 1, confirmed_at: "2026-12-06T10:00:00Z", created: true } } } as never;
  });
  vi.mocked(PrepReportAPI.batchConfirmDoubts).mockImplementation(async () => {
    doubtsBatchConfirmed = true;
    return { data: { data: { node_id: "letter-quote", confirmed: 2, already: 0, total_doubt: 2 } } } as never;
  });
});
afterEach(() => {
  prepReportFlags.reviewEntries = true;
  mounted.splice(0).forEach((wrapper) => wrapper.unmount());
});

describe("BidPrepReportDialog", () => {
  it("closes the review and legacy entries and keeps only the writing view", async () => {
    prepReportFlags.reviewEntries = false;
    const wrapper = mountTrackedDialog(zh);
    await vi.waitFor(() => expect(wrapper.find(".writing-view").exists()).toBe(true));
    // 入口关闭：视图切换按钮与旧版报告按钮不渲染，写作清单（施工图）是唯一视图。
    expect(wrapper.find(".view-toggle").exists()).toBe(false);
    expect(wrapper.find(".legacy-report-btn").exists()).toBe(false);
    expect(wrapper.find(".report-body").exists()).toBe(false);
    expect(wrapper.find(".blueprint-heading").text()).toContain("标书施工图");
  });

  it("opens the legacy report for the current snapshot", async () => {
    const wrapper = mountTrackedDialog();
    await switchToReview(wrapper);
    await vi.waitFor(() => expect(wrapper.find(".detail-title h3").text()).toBe("报价函"));
    expect(wrapper.find(".legacy-dialog-stub").exists()).toBe(false);
    await wrapper.find(".legacy-report-btn").trigger("click");
    expect(wrapper.find(".legacy-dialog-stub .legacy-view-stub").exists()).toBe(true);
    expect(wrapper.findComponent({ name: "BidLegacyReportView" }).props("snapshotId")).toBe(60);
    wrapper.findComponent({ name: "FaDialog" }).vm.$emit("closed");
    await vi.waitFor(() => expect(wrapper.find(".legacy-dialog-stub").exists()).toBe(false));
  });

  it("shows loading feedback while the report is opening", async () => {
    const wrapper = mountTrackedDialog();
    expect(wrapper.find(".report-shell").attributes("aria-busy")).toBe("true");
    await switchToReview(wrapper);
    expect(wrapper.find(".detail-pane").text()).not.toContain("common.bid.prepReport.selectNode");
    await vi.waitFor(() => expect(wrapper.find(".report-shell").attributes("aria-busy")).toBe("false"));
  });

  it("keeps the chain loading until the selected node resolves", async () => {
    const wrapper = mountTrackedDialog();
    await switchToReview(wrapper);
    await vi.waitFor(() => expect(wrapper.find(".detail-title h3").text()).toBe("报价函"));
    type ChainResult = Awaited<ReturnType<typeof PrepReportAPI.chain>>;
    const previousResult = await PrepReportAPI.chain(60, "score-table");
    const selectedResult = await PrepReportAPI.chain(60, "unassigned");
    let resolvePrevious!: (result: ChainResult) => void;
    let resolveSelected!: (result: ChainResult) => void;
    vi.mocked(PrepReportAPI.chain)
      .mockImplementationOnce(() => new Promise((resolve) => { resolvePrevious = resolve; }))
      .mockImplementationOnce(() => new Promise((resolve) => { resolveSelected = resolve; }));
    await wrapper.findAll(".tree-row").find((row) => row.text().includes("评分表对照"))!.trigger("click");
    await wrapper.findAll(".tree-row").find((row) => row.text().includes("未归位"))!.trigger("click");
    expect(wrapper.find(".detail-pane").attributes("aria-busy")).toBe("true");
    expect(wrapper.find(".detail-pane").text()).not.toContain("common.bid.prepReport.selectNode");
    resolvePrevious(previousResult);
    await Promise.resolve();
    expect(wrapper.find(".detail-pane").attributes("aria-busy")).toBe("true");
    expect(wrapper.find(".detail-title").exists()).toBe(false);
    resolveSelected(selectedResult);
    await vi.waitFor(() => expect(wrapper.find(".detail-pane").attributes("aria-busy")).toBe("false"));
    expect(wrapper.find(".detail-title h3").text()).toBe("未归位");
  });

  it("shows the decision metrics and response groups in the required order with pre-clear collapsed", async () => {
    const wrapper = mountTrackedDialog();
    await switchToReview(wrapper);
    await vi.waitFor(() => expect(wrapper.text()).toContain("报价函"));
    expect(wrapper.text()).toContain("337");
    expect(wrapper.text()).toContain("24");
    expect(wrapper.text()).toContain("19");
    expect(wrapper.text()).toContain("100");
    expect(wrapper.findAll(".material-card")).toHaveLength(2);
    expect(wrapper.findAll(".material-card .el-tag")[0]!.text()).toContain("common.bid.prepReport.unmatched");
    expect(wrapper.find(".group-subtitle").text()).toContain("common.bid.prepReport.mandatorySubtitle");
    const groups = wrapper.findAll(".review-groups > section");
    expect(groups.map((group) => group.classes()[0])).toEqual(["review-group", "review-group", "auto-group"]);
    expect(groups[2]!.find("button").attributes("aria-expanded")).toBe("false");
    expect(groups[2]!.findAll(".response-row")).toHaveLength(0);
  });

  it("opens the highlighted source for a mandatory row and refreshes it after confirmation", async () => {
    const wrapper = mountTrackedDialog();
    await switchToReview(wrapper);
    await vi.waitFor(() => expect(wrapper.findAll(".response-row").length).toBeGreaterThan(0));
    await wrapper.findAll(".response-row")[0]!.trigger("click");
    expect(wrapper.find(".source-drawer").exists()).toBe(true);
    expect(wrapper.find(".highlighted").text()).toContain("提供有效签章");
    await wrapper.find(".confirm-bar button").trigger("click");
    await vi.waitFor(() => expect(PrepReportAPI.confirm).toHaveBeenCalledWith(60, "letter-quote-m1", "mandatory"));
    expect(wrapper.find(".source-drawer").exists()).toBe(false);
    expect(wrapper.findAll(".response-row")[0]!.text()).toContain("common.bid.prepReport.confirmedAt");
    expect(wrapper.findAll(".response-row")[0]!.find("small").exists()).toBe(true);
  });

  it("batch confirms doubts, reloads skeleton and refreshes pending badges and footer", async () => {
    const wrapper = mountTrackedDialog();
    await switchToReview(wrapper);
    await vi.waitFor(() => expect(wrapper.find(".doubt-group").exists()).toBe(true));
    const skeletonCallsBefore = vi.mocked(PrepReportAPI.skeleton).mock.calls.length;
    const clearDoubts = (node: SkeletonNode): SkeletonNode => ({
      ...node,
      counts: counts(node.counts.pending_mandatory, 0),
      children: (node.children ?? []).map(clearDoubts),
    });
    const updatedTree = { ...tree, nodes: tree.nodes.map(clearDoubts) };
    vi.mocked(PrepReportAPI.skeleton).mockImplementation(async () => ({ data: { data: updatedTree } }) as never);
    await wrapper.find(".doubt-group button + button").trigger("click");
    await vi.waitFor(() => expect(PrepReportAPI.batchConfirmDoubts).toHaveBeenCalledWith(60, "letter-quote"));
    await vi.waitFor(() => expect(vi.mocked(PrepReportAPI.skeleton).mock.calls.length).toBeGreaterThan(skeletonCallsBefore));
    expect(wrapper.find(".doubt-group .group-head").text()).toContain("0");
    expect(wrapper.find(".report-footer .el-tag").exists()).toBe(true);
    expect(wrapper.findAll(".tree-badge.warning").map((badge) => badge.text())).toEqual([]);
  });

  it("switches across three skeleton nodes without leaking data and Escape closes drawer before dialog", async () => {
    const wrapper = mountTrackedDialog();
    await switchToReview(wrapper);
    await vi.waitFor(() => expect(wrapper.find(".detail-title h3").text()).toBe("报价函"));
    await wrapper.findAll(".tree-row").find((row) => row.text().includes("评分表对照"))!.trigger("click");
    await vi.waitFor(() => expect(wrapper.find(".detail-title h3").text()).toBe("评分表对照"));
    await wrapper.findAll(".tree-row").find((row) => row.text().includes("未归位"))!.trigger("click");
    await vi.waitFor(() => expect(wrapper.find(".detail-title h3").text()).toBe("未归位"));
    await wrapper.findAll(".response-row")[0]!.trigger("click");
    await window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(wrapper.find(".source-drawer").exists()).toBe(false);
    expect(wrapper.find(".dialog-stub").exists()).toBe(true);
    await wrapper.find(".dialog-stub").trigger("keydown", { key: "Escape" });
    expect(wrapper.emitted("update:modelValue")?.at(-1)).toEqual([false]);
  });

  it("renders the document chapter structure above the skeleton tree with detection annotations", async () => {
    const wrapper = mountTrackedDialog(zh);
    await switchToReview(wrapper);
    await vi.waitFor(() => expect(wrapper.find(".doc-structure").exists()).toBe(true));
    const paneChildren = Array.from(wrapper.find(".skeleton-pane").element.children).map((child) => child.className);
    expect(paneChildren.indexOf("doc-structure")).toBeGreaterThan(-1);
    expect(paneChildren.indexOf("doc-structure")).toBeLessThan(paneChildren.indexOf("tree"));
    const chapters = wrapper.findAll(".doc-chapter");
    expect(chapters).toHaveLength(7);
    expect(wrapper.findAll(".doc-chapter:not(.doc-chapter-toc)")).toHaveLength(6);
    expect(wrapper.find(".doc-chapter-no").text()).toBe("第 1 章");
    expect(wrapper.find(".doc-structure").text()).toContain("第一章 询比公告");
    expect(wrapper.find(".doc-structure").text()).toContain("第六章、合同条款及格式");
    expect(wrapper.find(".doc-structure").text()).toContain("子标题 8");
    expect(wrapper.find(".doc-structure").text()).toContain("原文块 42~92");
    expect(chapters[0]!.find(".doc-chapter-tag").text()).toBe("正文标题");
    const tocChapter = wrapper.find(".doc-chapter-toc");
    expect(tocChapter.text()).toContain("第四章合同条款");
    expect(tocChapter.find(".doc-chapter-tag").text()).toBe("目录行补全");
    expect(tocChapter.find(".doc-chapter-note").text()).toContain("正文未识别出该章标题");
    expect(tocChapter.text()).not.toContain("原文块");
  });

  it("expands the document chapter sub-headings on demand", async () => {
    const wrapper = mountTrackedDialog(zh);
    await switchToReview(wrapper);
    await vi.waitFor(() => expect(wrapper.find(".doc-structure").exists()).toBe(true));
    const toggles = wrapper.findAll(".doc-children-toggle");
    expect(toggles).toHaveLength(1);
    expect(wrapper.find(".doc-chapter-children").exists()).toBe(false);
    await toggles[0]!.trigger("click");
    const children = wrapper.find(".doc-chapter-children");
    expect(children.exists()).toBe(true);
    expect(children.text()).toContain("一、合同条款");
    expect(children.text()).toContain("二、合同格式");
  });

  it("collapses the document structure block", async () => {
    const wrapper = mountTrackedDialog(zh);
    await switchToReview(wrapper);
    await vi.waitFor(() => expect(wrapper.find(".doc-structure").exists()).toBe(true));
    const toggle = wrapper.find(".doc-structure-toggle");
    expect(toggle.attributes("aria-expanded")).toBe("true");
    await toggle.trigger("click");
    expect(wrapper.find(".doc-structure").exists()).toBe(true);
    expect(wrapper.find(".doc-structure-list").exists()).toBe(false);
  });

  it("hides the document structure block when the snapshot has no document chapters", async () => {
    vi.mocked(PrepReportAPI.skeleton).mockResolvedValue({ data: { data: { ...tree, document_chapters: [] } } } as never);
    const emptyWrapper = mountTrackedDialog();
    await switchToReview(emptyWrapper);
    await vi.waitFor(() => expect(emptyWrapper.find(".report-shell").attributes("aria-busy")).toBe("false"));
    expect(emptyWrapper.find(".doc-structure").exists()).toBe(false);
    vi.mocked(PrepReportAPI.skeleton).mockResolvedValue({ data: { data: { ...tree, document_chapters: undefined } } } as never);
    const missingWrapper = mountTrackedDialog();
    await switchToReview(missingWrapper);
    await vi.waitFor(() => expect(missingWrapper.find(".report-shell").attributes("aria-busy")).toBe("false"));
    expect(missingWrapper.find(".doc-structure").exists()).toBe(false);
  });

  it("renders the bid blueprint header with the total points and the rule count", async () => {
    const wrapper = mountTrackedDialog(zh);
    await vi.waitFor(() => expect(wrapper.find(".writing-view").exists()).toBe(true));
    expect(wrapper.find(".report-body").exists()).toBe(false);
    const heading = wrapper.find(".blueprint-heading");
    expect(heading.text()).toContain("办公设备采购项目");
    expect(heading.text()).toContain("标书施工图");
    const total = wrapper.find(".blueprint-total");
    expect(total.text()).toContain("总分 75 分");
    expect(total.text()).toContain("2 条评分规则");
  });

  it("sorts the scoring chapters by points and numbers them in reading order", async () => {
    const wrapper = mountTrackedDialog(zh);
    await vi.waitFor(() => expect(wrapper.find(".writing-view").exists()).toBe(true));
    const chapters = wrapper.findAll(".blueprint-chapter:not(.blueprint-group)");
    expect(chapters).toHaveLength(2);
    expect(chapters[0]!.find(".chapter-title").text()).toBe("技术方案");
    expect(chapters[0]!.find(".chapter-no").text()).toBe("1.");
    expect(chapters[1]!.find(".chapter-title").text()).toBe("价格分");
    expect(chapters[1]!.find(".chapter-no").text()).toBe("2.");
    expect(chapters[0]!.find(".chapter-meta").text()).toContain("45 分");
    expect(chapters[0]!.find(".chapter-meta").text()).toContain("按方案评审");
    expect(chapters[1]!.find(".chapter-meta").text()).toContain("30 分");
    expect(chapters[1]!.find(".chapter-meta").text()).toContain("逐项响应");
    // 章节带大纲 id，报警条按它定位。
    expect(chapters[0]!.attributes("data-outline-id")).toBe("rule:1");
  });

  it("lists the required subsections and the materials of a subjective chapter", async () => {
    const wrapper = mountTrackedDialog(zh);
    await vi.waitFor(() => expect(wrapper.find(".writing-view").exists()).toBe(true));
    await openChapter(wrapper, "rule:1");
    const chapter = wrapper.find('[data-outline-id="rule:1"]');
    const subsections = chapter.findAll(".subsection-list li");
    expect(subsections).toHaveLength(2);
    expect(subsections[0]!.find(".subsection-no").text()).toBe("①");
    expect(subsections[0]!.text()).toContain("技术参数响应");
    expect(subsections[1]!.text()).toContain("实施方案");
    const materials = chapter.findAll(".chapter-materials li");
    expect(materials).toHaveLength(1);
    expect(materials[0]!.find(".chapter-material-name").text()).toBe("技术参数证明文件");
    expect(materials[0]!.find(".chapter-material-meta").text()).toBe("复印件加盖公章 · 投标时盖章");
  });

  it("shows the tier summary and the scoring formula for an objective chapter", async () => {
    const wrapper = mountTrackedDialog(zh);
    await vi.waitFor(() => expect(wrapper.find(".writing-view").exists()).toBe(true));
    await openChapter(wrapper, "rule:2");
    const chapter = wrapper.find('[data-outline-id="rule:2"]');
    expect(chapter.find(".chapter-tier-stat").text()).toBe("一般 1 项");
    expect(chapter.find(".chapter-formula").text()).toBe("价格分 = (最低评标价 / 投标报价) × 30");
    // 客观章的扣分口径就是写作指引。
    const deductions = chapter.findAll(".chapter-deductions li");
    expect(deductions).toHaveLength(1);
    expect(deductions[0]!.find(".item-no").text()).toBe("1.");
    expect(deductions[0]!.find(".item-text").text()).toBe("每有一项负偏离扣 0.5 分，扣完为止");
    // 客观章没有必须写到的小节。
    expect(chapter.find(".subsection-list").exists()).toBe(false);
  });

  it("numbers the blueprint list items with arabic numerals", async () => {
    const wrapper = mountTrackedDialog(zh);
    await vi.waitFor(() => expect(wrapper.find(".writing-view").exists()).toBe(true));
    await openChapter(wrapper, "rule:1");
    await openChapter(wrapper, "rule:2");
    await wrapper.find(".blueprint-group .chapter-head").trigger("click");
    // 材料清单：序号从 1 连续递增，弱化色单独成列，不打断材料名。
    const groupNumbers = wrapper.findAll(".blueprint-group .chapter-materials .item-no").map((no) => no.text());
    expect(groupNumbers).toEqual(["1.", "2.", "3."]);
    const groupNames = wrapper.findAll(".blueprint-group .chapter-material-name").map((name) => name.text());
    expect(groupNames).toEqual(["营业执照复印件", "法定代表人身份证明", "法定代表人授权委托书"]);
    // 评分章节的材料同样带序号。
    const chapterNumbers = wrapper.findAll('[data-outline-id="rule:1"] .chapter-materials .item-no').map((no) => no.text());
    expect(chapterNumbers).toEqual(["1."]);
    // 扣分规则也是阿拉伯序号。
    const deductionNumbers = wrapper.findAll('[data-outline-id="rule:2"] .chapter-deductions .item-no').map((no) => no.text());
    expect(deductionNumbers).toEqual(["1."]);
    // 必备子项仍用带圈序号，不改成阿拉伯数字。
    const circled = wrapper.findAll('[data-outline-id="rule:1"] .subsection-no').map((no) => no.text());
    expect(circled).toEqual(["①", "②"]);
  });

  it("renders the requirement groups after the scoring chapters with their materials", async () => {
    const wrapper = mountTrackedDialog(zh);
    await vi.waitFor(() => expect(wrapper.find(".writing-view").exists()).toBe(true));
    const groups = wrapper.findAll(".blueprint-group");
    expect(groups).toHaveLength(1);
    const group = groups[0]!;
    expect(group.find(".chapter-title").text()).toBe("资格要求");
    // 标题行：要求条数 + 材料份数。
    expect(group.find(".chapter-meta").text()).toContain("3 条要求");
    expect(group.find(".chapter-meta").text()).toContain("材料 3 份");
    // 分组卡默认收起，展开后才有材料清单。
    expect(group.find(".chapter-materials").exists()).toBe(false);
    await group.find(".chapter-head").trigger("click");
    expect(group.findAll(".chapter-materials li")).toHaveLength(3);
    expect(group.text()).toContain("营业执照复印件");
    expect(group.text()).toContain("法定代表人身份证明");
    expect(group.text()).toContain("法定代表人授权委托书");
    // 要求分组排在评分章节之后。
    const layout = Array.from(wrapper.find(".blueprint-body").element.children).map((child) => child.className);
    expect(layout[layout.length - 1]).toContain("blueprint-group");
  });

  it("lists the requirement points of each blueprint card with sequential numbers", async () => {
    const wrapper = mountTrackedDialog(zh);
    await vi.waitFor(() => expect(wrapper.find(".writing-view").exists()).toBe(true));
    await openChapter(wrapper, "rule:1");
    await wrapper.find(".blueprint-group .chapter-head").trigger("click");
    // 分组卡：逐条列出要求，序号 1. 2. 3. 连续递增。
    const groupPoints = wrapper.findAll(".blueprint-group .chapter-points li");
    expect(groupPoints).toHaveLength(3);
    expect(groupPoints.map((item) => item.find(".item-no").text())).toEqual(["1.", "2.", "3."]);
    expect(groupPoints.map((item) => item.find(".chapter-point-title").text())).toEqual([
      "投标函须加盖单位公章并由法定代表人签字",
      "资格证明文件须齐备并加盖公章",
      "资格证明材料须在有效期内",
    ]);
    // 标题行的「N 条」与卡内列表同源，永远一致。
    expect(wrapper.find(".blueprint-group .chapter-meta").text()).toContain("3 条要求");
    // 材料份数与卡内材料清单同源。
    expect(wrapper.find(".blueprint-group .chapter-meta").text()).toContain("材料 3 份");
    // 评分章节卡同样逐条列出要求。
    const chapterPoints = wrapper.findAll('[data-outline-id="rule:1"] .chapter-points li');
    expect(chapterPoints).toHaveLength(1);
    expect(chapterPoints[0]!.find(".item-no").text()).toBe("1.");
    expect(chapterPoints[0]!.find(".chapter-point-title").text()).toBe("技术评分须按评分表逐项响应");
    // 块标题走 i18n。
    expect(wrapper.find(".blueprint-group .chapter-label").text()).toBe("要求条目");
  });

  it("marks only the critical and important requirements with a tier badge", async () => {
    const wrapper = mountTrackedDialog(zh);
    await vi.waitFor(() => expect(wrapper.find(".writing-view").exists()).toBe(true));
    await openChapter(wrapper, "rule:1");
    await openChapter(wrapper, "rule:2");
    await wrapper.find(".blueprint-group .chapter-head").trigger("click");
    // 评分章是重要档：警告色徽标。
    const important = wrapper.find('[data-outline-id="rule:1"] .chapter-point-tier');
    expect(important.exists()).toBe(true);
    expect(important.text()).toBe("重要");
    expect(important.attributes("type")).toBe("warning");
    // 客观章是一般档：不显示徽标。
    expect(wrapper.find('[data-outline-id="rule:2"] .chapter-point-tier').exists()).toBe(false);
    // 分组卡：两条关键 + 一条档位缺省、回落后为重要。
    const badges = wrapper.findAll(".blueprint-group .chapter-point-tier");
    expect(badges.map((badge) => badge.text())).toEqual(["关键", "关键", "重要"]);
    expect(badges.map((badge) => badge.attributes("type"))).toEqual(["danger", "danger", "warning"]);
  });

  it("opens the source drawer from a requirement point that carries a quote", async () => {
    const wrapper = mountTrackedDialog(zh);
    await vi.waitFor(() => expect(wrapper.find(".writing-view").exists()).toBe(true));
    await wrapper.find(".blueprint-group .chapter-head").trigger("click");
    const items = wrapper.findAll(".blueprint-group .chapter-points li");
    // 有引文的条目可点回查原文。
    expect(items[0]!.find("button.chapter-point-link").exists()).toBe(true);
    await items[0]!.find("button.chapter-point-link").trigger("click");
    expect(wrapper.find(".source-drawer").exists()).toBe(true);
    expect(wrapper.find(".source-paper").text()).toContain("提供有效签章的报价函");
    // 无引文的条目渲染为纯文本，不可点击。
    expect(items[1]!.find("button.chapter-point-link").exists()).toBe(false);
    expect(items[1]!.find("span.chapter-point-title").exists()).toBe(true);
    expect(items[2]!.find("button.chapter-point-link").exists()).toBe(false);
  });

  it("lays the requirement items out as a hanging two-column list", async () => {
    const wrapper = mountTrackedDialog(zh);
    await vi.waitFor(() => expect(wrapper.find(".writing-view").exists()).toBe(true));
    await wrapper.find(".blueprint-group .chapter-head").trigger("click");
    const item = wrapper.find(".blueprint-group .chapter-points li");
    // 两列：序号窄列 + 内容列。
    const columns = Array.from(item.element.children);
    expect(columns).toHaveLength(2);
    expect(columns[0]!.classList.contains("item-no")).toBe(true);
    expect(columns[1]!.classList.contains("point-main")).toBe(true);
    // 序号在内容容器外；标题与徽标同在内容容器内。
    const main = item.find(".point-main");
    expect(main.find(".item-no").exists()).toBe(false);
    expect(main.find(".chapter-point-title").exists()).toBe(true);
    expect(main.find(".chapter-point-tier").exists()).toBe(true);
    // 有引文的条目：徽标在可点按钮内，随标题一起排版，不会掉到文字下方单独一行。
    expect(main.find("button.chapter-point-link .chapter-point-tier").exists()).toBe(true);
    // 按钮里只放一个内容容器：浏览器才会把标题与徽标排在同一段文字流里，
    // 而不是把徽标当成独立的一列顶到右边。
    const link = main.find("button.chapter-point-link");
    expect(link.element.children).toHaveLength(1);
    expect(link.element.children[0]!.classList.contains("chapter-point-content")).toBe(true);
    expect(link.find(".chapter-point-content > .chapter-point-title").exists()).toBe(true);
    expect(link.find(".chapter-point-content > .chapter-point-tier").exists()).toBe(true);
    // 无引文的条目：纯文本容器，标题与徽标同样同在一个内容容器内。
    const items = wrapper.findAll(".blueprint-group .chapter-points li");
    const plainMain = items[1]!.find(".point-main");
    expect(plainMain.find("button.chapter-point-link").exists()).toBe(false);
    const plain = plainMain.find(".chapter-point-plain");
    expect(plain.exists()).toBe(true);
    expect(plain.find(".chapter-point-title").exists()).toBe(true);
    expect(plain.find(".chapter-point-tier").exists()).toBe(true);
  });

  it("keeps the requirement list hanging with a fixed number column", () => {
    const listRule = cssBlock(dialogSource, ".chapter-points li {");
    // 顶对齐而不是基线对齐：多行文本下基线会跑位。
    expect(listRule).toMatch(/display:\s*flex/);
    expect(listRule).toMatch(/align-items:\s*flex-start/);
    expect(listRule).not.toMatch(/align-items:\s*baseline/);
    // 不换行成多行 flex：徽标才不会掉到文字下方单独占一行。
    expect(listRule).not.toMatch(/flex-wrap:\s*wrap/);
    // 内容列占满剩余宽度并允许收缩，长句才能折行悬挂。
    const mainRule = cssBlock(dialogSource, ".point-main {");
    expect(mainRule).toMatch(/flex:\s*1/);
    expect(mainRule).toMatch(/min-width:\s*0/);
    // 徽标跟在文字流里，不是独立的 flex 列。
    expect(cssBlock(dialogSource, ".chapter-point-tier {")).not.toMatch(/flex/);
    // 可点标题自身是行内块，宽度随内容收缩，不会把徽标挤到下一行。
    expect(cssBlock(dialogSource, ".chapter-point-link {")).toMatch(/display:\s*inline-block/);
  });

  it("shows the material count on the requirement group header", async () => {
    const wrapper = mountTrackedDialog(zh);
    await vi.waitFor(() => expect(wrapper.find(".writing-view").exists()).toBe(true));
    const meta = wrapper.find(".blueprint-group .chapter-meta").text();
    // 要求条数 + 材料份数。
    expect(meta).toContain("3 条要求");
    expect(meta).toContain("材料 3 份");
    // 份数与卡内材料清单同源。
    await wrapper.find(".blueprint-group .chapter-head").trigger("click");
    const listed = wrapper.findAll(".blueprint-group .chapter-materials li").length;
    expect(listed).toBe(3);
    expect(meta).toContain(`材料 ${listed} 份`);
    // 评分章卡的头部维持「分值 · 性质」，不追加材料份数。
    const chapterMeta = wrapper.find('[data-outline-id="rule:1"] .chapter-meta').text();
    expect(chapterMeta).toContain("45 分");
    expect(chapterMeta).not.toContain("材料");
  });

  it("hides the material count on a requirement group without materials", async () => {
    const withoutMaterials = {
      ...writingChecklist,
      outline: {
        sections: writingChecklist.outline.sections.map((section) =>
          section.id === "group:qualification" ? { ...section, materials: [] } : section),
      },
    };
    vi.mocked(PrepReportAPI.writingChecklist).mockImplementation(async () => ({ data: { data: structuredClone(withoutMaterials) } } as never));
    const wrapper = mountTrackedDialog(zh);
    await vi.waitFor(() => expect(wrapper.find(".writing-view").exists()).toBe(true));
    const meta = wrapper.find(".blueprint-group .chapter-meta").text();
    // 没有材料就不显示材料份数，也不显示「材料 0 份」。
    expect(meta).toContain("3 条要求");
    expect(meta).not.toContain("材料");
  });

  it("aggregates the format attachments into a single appendix line", async () => {
    const wrapper = mountTrackedDialog(zh);
    await vi.waitFor(() => expect(wrapper.find(".writing-view").exists()).toBe(true));
    const appendix = wrapper.find(".blueprint-appendix");
    expect(appendix.exists()).toBe(true);
    expect(appendix.text()).toContain("格式附件 1 份");
    expect(appendix.text()).toContain("报价函");
    expect(appendix.text()).toContain("按原文格式填写");
    // 附录行是正文最后一块。
    const inner = Array.from(wrapper.find(".writing-inner").element.children).map((child) => child.className);
    expect(inner[inner.length - 1]).toContain("blueprint-appendix");
  });

  it("does not turn the other-source outline sections into chapters", async () => {
    const wrapper = mountTrackedDialog(zh);
    await vi.waitFor(() => expect(wrapper.find(".writing-view").exists()).toBe(true));
    expect(wrapper.text()).not.toContain("其他要求");
    expect(wrapper.find('[data-outline-id="other:rest"]').exists()).toBe(false);
  });

  it("keeps the alarm bar collapsed and lists every gap when it is expanded", async () => {
    const wrapper = mountTrackedDialog(zh);
    await vi.waitFor(() => expect(wrapper.find(".writing-view").exists()).toBe(true));
    const toggle = wrapper.find(".alarm-toggle");
    expect(toggle.attributes("aria-expanded")).toBe("false");
    expect(toggle.text()).toContain("报警 2");
    expect(toggle.text()).toContain("红 1");
    expect(toggle.text()).toContain("黄 1");
    expect(wrapper.find(".alarm-list").exists()).toBe(false);
    await toggle.trigger("click");
    const items = wrapper.findAll(".alarm-item");
    expect(items).toHaveLength(2);
    expect(items[0]!.text()).toContain("价格分未匹配到评分表原文");
    expect(items[0]!.find(".alarm-dot").classes()).toContain("red");
    expect(items[1]!.find(".alarm-dot").classes()).toContain("yellow");
    // 带 section_id 的缺口可点击定位，其余只作提示。
    expect(items[0]!.find(".alarm-link").exists()).toBe(true);
    expect(items[1]!.find(".alarm-link").exists()).toBe(false);
  });

  it("scrolls to the chapter of a gap that carries a section id", async () => {
    const wrapper = mountTrackedDialog(zh);
    await vi.waitFor(() => expect(wrapper.find(".writing-view").exists()).toBe(true));
    await wrapper.find(".alarm-toggle").trigger("click");
    scrollIntoViewMock.mockClear();
    await wrapper.find(".alarm-link").trigger("click");
    await vi.waitFor(() => expect(scrollIntoViewMock).toHaveBeenCalledTimes(1));
    const target = scrollIntoViewMock.mock.instances[0] as HTMLElement;
    expect(target.getAttribute("data-outline-id")).toBe("rule:2");
  });

  it("keeps every blueprint chapter collapsed until the user opens it", async () => {
    const wrapper = mountTrackedDialog(zh);
    await vi.waitFor(() => expect(wrapper.find(".writing-view").exists()).toBe(true));
    const chapters = wrapper.findAll(".blueprint-chapter");
    expect(chapters).toHaveLength(3);
    // 默认全收起：只剩标题行，正文不渲染。
    chapters.forEach((chapter) => {
      expect(chapter.find(".chapter-head").attributes("aria-expanded")).toBe("false");
      expect(chapter.find(".chapter-body").exists()).toBe(false);
    });
    // 收起时标题行的分值/性质/条数 meta 仍在。
    expect(wrapper.find('[data-outline-id="rule:1"] .chapter-meta').text()).toContain("45 分");
    expect(wrapper.find('[data-outline-id="rule:1"] .chapter-meta').text()).toContain("按方案评审");
    expect(wrapper.find(".blueprint-group .chapter-meta").text()).toContain("3 条要求");
  });

  it("expands and collapses a scoring chapter on demand", async () => {
    const wrapper = mountTrackedDialog(zh);
    await vi.waitFor(() => expect(wrapper.find(".writing-view").exists()).toBe(true));
    const head = () => wrapper.find('[data-outline-id="rule:1"] .chapter-head');
    expect(head().attributes("aria-expanded")).toBe("false");
    await head().trigger("click");
    expect(head().attributes("aria-expanded")).toBe("true");
    expect(wrapper.find('[data-outline-id="rule:1"] .subsection-list').exists()).toBe(true);
    expect(wrapper.find('[data-outline-id="rule:1"] .chapter-materials li').exists()).toBe(true);
    // 展开一章不影响其它章。
    expect(wrapper.find('[data-outline-id="rule:2"] .chapter-body').exists()).toBe(false);
    // 再点一次收起。
    await head().trigger("click");
    expect(head().attributes("aria-expanded")).toBe("false");
    expect(wrapper.find('[data-outline-id="rule:1"] .chapter-body').exists()).toBe(false);
  });

  it("expands the collapsed chapter before scrolling to it from the alarm bar", async () => {
    const wrapper = mountTrackedDialog(zh);
    await vi.waitFor(() => expect(wrapper.find(".writing-view").exists()).toBe(true));
    await wrapper.find(".alarm-toggle").trigger("click");
    expect(wrapper.find('[data-outline-id="rule:2"] .chapter-body').exists()).toBe(false);
    scrollIntoViewMock.mockClear();
    await wrapper.find(".alarm-link").trigger("click");
    // 目标章节自动展开，否则用户跳过去只看到标题。
    await vi.waitFor(() => expect(wrapper.find('[data-outline-id="rule:2"] .chapter-body').exists()).toBe(true));
    expect(wrapper.find('[data-outline-id="rule:2"] .chapter-head').attributes("aria-expanded")).toBe("true");
    await vi.waitFor(() => expect(scrollIntoViewMock).toHaveBeenCalledTimes(1));
    const target = scrollIntoViewMock.mock.instances[0] as HTMLElement;
    expect(target.getAttribute("data-outline-id")).toBe("rule:2");
  });

  it("returns every chapter to the collapsed state when the dialog is reopened", async () => {
    const wrapper = mountTrackedDialog(zh);
    await vi.waitFor(() => expect(wrapper.find(".writing-view").exists()).toBe(true));
    await openChapter(wrapper, "rule:1");
    expect(wrapper.find('[data-outline-id="rule:1"] .chapter-body').exists()).toBe(true);
    // 关闭再打开：写作数据重新加载，全部回到默认收起，不记住状态。
    const checklistCalls = vi.mocked(PrepReportAPI.writingChecklist).mock.calls.length;
    await wrapper.setProps({ modelValue: false });
    await wrapper.setProps({ modelValue: true });
    await vi.waitFor(() => expect(vi.mocked(PrepReportAPI.writingChecklist).mock.calls.length).toBeGreaterThan(checklistCalls));
    await vi.waitFor(() => expect(wrapper.find('[data-outline-id="rule:1"] .chapter-body').exists()).toBe(false));
    expect(wrapper.find('[data-outline-id="rule:1"] .chapter-head').attributes("aria-expanded")).toBe("false");
  });

  it("drops the retired writing panels from the blueprint", async () => {
    const wrapper = mountTrackedDialog(zh);
    await vi.waitFor(() => expect(wrapper.find(".writing-view").exists()).toBe(true));
    expect(wrapper.find(".writing-progress").exists()).toBe(false);
    expect(wrapper.find(".writing-bar").exists()).toBe(false);
    expect(wrapper.find(".writing-section").exists()).toBe(false);
    expect(wrapper.find(".writing-point").exists()).toBe(false);
    expect(wrapper.find(".status-box").exists()).toBe(false);
    expect(wrapper.find(".point-quote").exists()).toBe(false);
    expect(wrapper.find(".material-detail-table").exists()).toBe(false);
    expect(wrapper.find(".materials-panel").exists()).toBe(false);
    expect(wrapper.find(".unassigned-panel").exists()).toBe(false);
    expect(wrapper.find(".scoring-summary").exists()).toBe(false);
    expect(wrapper.find(".outline-tree").exists()).toBe(false);
    expect(wrapper.find(".outline-detail").exists()).toBe(false);
  });

  it("keeps the blueprint data when switching between the writing and review views", async () => {
    const wrapper = mountTrackedDialog(zh);
    await vi.waitFor(() => expect(wrapper.find(".writing-view").exists()).toBe(true));
    const checklistCalls = vi.mocked(PrepReportAPI.writingChecklist).mock.calls.length;
    await switchToReview(wrapper);
    expect(wrapper.find(".report-body").exists()).toBe(true);
    expect(wrapper.find(".writing-view").exists()).toBe(false);
    await switchToWriting(wrapper);
    expect(wrapper.find(".writing-view").exists()).toBe(true);
    expect(wrapper.findAll(".blueprint-chapter")).toHaveLength(3);
    expect(vi.mocked(PrepReportAPI.writingChecklist).mock.calls.length).toBe(checklistCalls);
  });

  it("shows the bid key information card with the deadline countdown", async () => {
    const wrapper = mountTrackedDialog(zh);
    await vi.waitFor(() => expect(wrapper.find(".writing-view").exists()).toBe(true));
    const card = wrapper.find(".key-info-card");
    expect(card.exists()).toBe(true);
    expect(card.find(".panel-head h4").text()).toBe("投标关键信息卡");
    // basic_info 全字段：新增的 5 个字段都要在卡里。
    expect(card.text()).toContain("开标时间");
    expect(card.text()).toContain("开标地点");
    expect(card.text()).toContain("递交方式");
    expect(card.text()).toContain("投标有效期");
    expect(card.text()).toContain("份数与密封");
    expect(card.text()).toContain("120万元");
    // 倒计时按开标时间算，只到天；离截止还远，不标红。
    const countdown = card.find(".countdown-cell");
    expect(countdown.exists()).toBe(true);
    expect(countdown.text()).toContain("距投标截止还有");
    expect(countdown.text()).toContain("天");
    expect(countdown.classes()).not.toContain("urgent");
  });

  it("marks the countdown as urgent when the deadline is within seven days", async () => {
    const soon = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);
    const nearDeadline = { ...writingChecklist, basic_info: { ...writingChecklist.basic_info, opening_time: soon.toISOString() } };
    vi.mocked(PrepReportAPI.writingChecklist).mockImplementation(async () => ({ data: { data: structuredClone(nearDeadline) } } as never));
    const wrapper = mountTrackedDialog(zh);
    await vi.waitFor(() => expect(wrapper.find(".writing-view").exists()).toBe(true));
    const countdown = wrapper.find(".countdown-cell");
    expect(countdown.classes()).toContain("urgent");
    expect(countdown.text()).toContain("距投标截止还有 3 天");
  });

  it("renders the scoring totals in the blueprint header instead of a separate panel", async () => {
    const wrapper = mountTrackedDialog(zh);
    await vi.waitFor(() => expect(wrapper.find(".writing-view").exists()).toBe(true));
    expect(wrapper.find(".scoring-summary").exists()).toBe(false);
    const header = wrapper.find(".blueprint-head");
    expect(header.text()).toContain("总分 75 分");
    expect(header.text()).toContain("2 条评分规则");
  });

  it("lists the requirement points of a scoring chapter as a tier summary", async () => {
    const wrapper = mountTrackedDialog(zh);
    await vi.waitFor(() => expect(wrapper.find(".writing-view").exists()).toBe(true));
    await openChapter(wrapper, "rule:1");
    const subjective = wrapper.find('[data-outline-id="rule:1"]');
    expect(subjective.find(".chapter-tier-stat").text()).toBe("重要 1 项");
    // 档位为 0 的档位不出现。
    expect(subjective.find(".chapter-tier-stat").text()).not.toContain("关键");
    expect(subjective.find(".chapter-tier-stat").text()).not.toContain("一般");
  });

  it("degrades gracefully when the snapshot has no scoring rules, tiers or scoring sections", async () => {
    const { scoring_summary: _summary, tiers: _tiers, gaps: _gaps, ...withoutNewKeys } = writingChecklist;
    const legacy = {
      ...withoutNewKeys,
      outline: {
        sections: [
          {
            id: "format:letter-quote",
            title: "报价函",
            source: "format_attachment",
            nature: null,
            points_total: null,
            required_subsections: [],
            requirement_points: [],
            materials: [{ name: "报价函模板", when: null, form: "按招标原文格式填写" }],
          },
          {
            id: "group:qualification",
            title: "资格要求",
            source: "requirement_group",
            nature: null,
            points_total: null,
            required_subsections: [],
            requirement_points: [{ point_id: "point-1", title: "投标函须加盖单位公章并由法定代表人签字", tier: null, status: "pending" }],
            materials: [{ name: "营业执照复印件", when: null, form: null, point_id: "point-1" }],
          },
        ],
      },
    };
    vi.mocked(PrepReportAPI.writingChecklist).mockImplementation(async () => ({ data: { data: structuredClone(legacy) } } as never));
    const wrapper = mountTrackedDialog(zh);
    await vi.waitFor(() => expect(wrapper.find(".writing-view").exists()).toBe(true));
    // 没有评分规则：抬头不显示总分，也不渲染评分章节。
    expect(wrapper.find(".blueprint-total").exists()).toBe(false);
    expect(wrapper.findAll(".blueprint-chapter:not(.blueprint-group)")).toHaveLength(0);
    // 没有 tiers：要求分组照常成章，只是不带档位统计。
    const group = wrapper.find(".blueprint-group");
    expect(group.find(".chapter-title").text()).toBe("资格要求");
    expect(group.find(".chapter-meta").text()).toContain("1 条要求");
    expect(group.find(".chapter-meta").text()).toContain("材料 1 份");
    expect(group.find(".chapter-materials").exists()).toBe(false);
    await group.find(".chapter-head").trigger("click");
    expect(group.findAll(".chapter-materials li")).toHaveLength(1);
    // 格式附件汇总进附录行，不单独成章。
    expect(wrapper.find(".blueprint-appendix").text()).toContain("格式附件 1 份");
    expect(wrapper.find(".blueprint-appendix").text()).toContain("报价函");
    // 旧快照没有 gaps：报警条整块不渲染。
    expect(wrapper.find(".alarm-bar").exists()).toBe(false);
  });
});
