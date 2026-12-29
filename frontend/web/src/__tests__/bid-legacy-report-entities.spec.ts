import { beforeEach, describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { createI18n } from "vue-i18n";
import { ElAlert, ElButton, ElTag } from "element-plus";
import BidLegacyReportView from "@/views/module_bid/components/BidLegacyReportView.vue";
import BidRequirementAPI from "@/api/module_bid/requirement";

vi.mock("@/api/module_bid/requirement", () => ({
  default: { report: vi.fn(), documentNodes: vi.fn() },
}));

const report = {
  snapshot_id: 7,
  basic_info: null,
  metrics: { item_count: 0, marker_count: 0, needs_review: 1, marker_omissions: 0, batch_total: 0, batch_failed: 0 },
  sections: {
    scoring: {
      count: 1,
      entity_count: 1,
      items: [{
        item_type: "entity", node_id: "score-node", entity_kind: "scoring_table", category: "scoring",
        title: "综合评分明细表", needs_review: false, row_count: 5, factor_count: 5, points_total: 100,
      }],
    },
    requirements: {
      count: 1,
      entity_count: 1,
      items: [{
        item_type: "entity", node_id: "letter-node", entity_kind: "letter", category: "format_attachment",
        title: "一、报价函", needs_review: true, row_count: 2, factor_count: 0, points_total: 0,
      }],
    },
    other: {
      count: 0,
      entity_count: 1,
      items: [{
        item_type: "entity", node_id: "sheet-node", entity_kind: "response_sheet", category: "format_attachment",
        title: "服务要求应答表", needs_review: false, row_count: 1, factor_count: 0, points_total: null,
      }],
    },
  },
  entities: [
    {
      kind: "scoring_table", category: "scoring", node_id: "score-node", title: "综合评分明细表",
      header: ["评分因素", "分值", "评分标准"],
      rows: ["价格", "技术", "服务", "履约", "业绩"].map((dimension, index) => ({
        node_id: `score-row-${index}`, cells: [dimension, String([10, 35, 20, 5, 30][index]), `${dimension}评分标准`],
      })),
      score_factors: ["价格", "技术", "服务", "履约", "业绩"].map((dimension, index) => ({
        dimension, points: [10, 35, 20, 5, 30][index]!, criteria: `${dimension}评分标准`, row_node_id: `score-row-${index}`,
      })),
      needs: [], needs_review: false, chapter_node_ids: ["score-node"],
    },
    {
      kind: "letter", category: "format_attachment", node_id: "letter-node", title: "一、报价函",
      header: [], rows: [{ node_id: "letter-row-1", cells: ["报价函正文", ""] }, { node_id: "letter-row-2", cells: ["报价金额", "人民币100元"] }],
      score_factors: [], needs: [], needs_review: true, chapter_node_ids: ["letter-node"],
    },
    {
      kind: "response_sheet", category: "format_attachment", node_id: "sheet-node", title: "服务要求应答表",
      header: ["序号", "服务要求", "应答"], rows: [{ node_id: "sheet-row-1", cells: ["1", "7×24 小时支持", "满足"] }],
      score_factors: [], needs: [], needs_review: false, chapter_node_ids: [],
    },
  ],
  materials: [], self_checks: { total: 0, summary: [], gaps: [] },
};

beforeEach(() => {
  vi.mocked(BidRequirementAPI.report).mockResolvedValue({ data: { data: report } } as never);
  vi.mocked(BidRequirementAPI.documentNodes).mockResolvedValue({ data: { data: { snapshot_id: 7, nodes: [] } } } as never);
});

function mountView() {
  return mount(BidLegacyReportView, {
    props: { snapshotId: 7 },
    global: {
      stubs: { ElAlert, ElButton, ElTag },
      plugins: [createI18n({ legacy: false, locale: "zh", messages: { zh: {} } })],
    },
  });
}

describe("BidLegacyReportView 实体条目", () => {
  it("展示评分表和函件实体，展开评分因素且标出待复核", async () => {
    const wrapper = mountView();
    await vi.waitFor(() => expect(wrapper.vm.report).toBeTruthy());

    const scoring = wrapper.find('[data-section="scoring"]');
    await scoring.find(".report-section-heading").trigger("click");
    const scoreCard = scoring.find('[data-entity-id="score-node"]');
    expect(scoreCard.text()).toContain("评分表（5 因素 / 100 分）");
    await scoreCard.find(".report-entity-toggle").trigger("click");
    expect(scoreCard.findAll("tbody tr")).toHaveLength(5);
    expect(scoreCard.text()).toContain("价格评分标准");

    const requirements = wrapper.find('[data-section="requirements"]');
    await requirements.find(".report-section-heading").trigger("click");
    const letter = wrapper.find('[data-entity-id="letter-node"]');
    expect(letter.text()).toContain("一、报价函");
    expect(letter.text()).toContain("待复核");
    await letter.find(".report-entity-toggle").trigger("click");
    expect(letter.text()).toContain("报价函正文");
    wrapper.unmount();
  });

  it("纯实体板块（count=0、entity_count>0）也渲染，计数含实体条目", async () => {
    const wrapper = mountView();
    await vi.waitFor(() => expect(wrapper.vm.report).toBeTruthy());

    const other = wrapper.find('[data-section="other"]');
    expect(other.exists()).toBe(true);
    expect(other.find(".report-section-count").text()).toContain("1 条");
    await other.find(".report-section-heading").trigger("click");
    const sheet = other.find('[data-entity-id="sheet-node"]');
    expect(sheet.text()).toContain("服务要求应答表");
    await sheet.find(".report-entity-toggle").trigger("click");
    expect(sheet.text()).toContain("7×24 小时支持");

    const scoring = wrapper.find('[data-section="scoring"]');
    expect(scoring.find(".report-section-count").text()).toContain("2 条");
    wrapper.unmount();
  });
});
