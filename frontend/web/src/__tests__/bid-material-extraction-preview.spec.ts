/**
 * 标书素材库 · 分流对照预览（只读）测试
 *
 * 覆盖：只读拉取预览接口、三组计数与分组筛选、按 baseline_ordinals 的双向联动、
 * 原文块范围 / 理由 / 摘录展示、加载失败与重试，以及「预览不写任何数据」的约束。
 *
 * 接口全部 mock，子组件用 stub 打桩，不发真实请求。
 */

import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "vue-i18n";
import zh from "@/locales/langs/zh.json";
import type { BidMaterialExtractionPreview, BidMaterialOut } from "@/api/module_bid/types";

const api = vi.hoisted(() => ({
  page: vi.fn(),
  detail: vi.fn(),
  upload: vi.fn(),
  remove: vi.fn(),
  reextract: vi.fn(),
  update: vi.fn(),
  chaptersPage: vi.fn(),
  chapterDetail: vi.fn(),
  updateChapter: vi.fn(),
  extractionPreview: vi.fn(),
  previewSource: vi.fn(),
  confirmExtraction: vi.fn(),
  undoExtraction: vi.fn(),
}));
vi.mock("@/api/module_bid/material", () => ({ default: api }));

import BidMaterialExtractionPreviewDialog from "@/views/module_bid/materials/components/BidMaterialExtractionPreviewDialog.vue";

const material: BidMaterialOut = {
  id: 5,
  title: "2023 年度投标文件",
  filename: "2023-bid.docx",
  file_format: "docx",
  file_size: 2048,
  content_hash: "sha256-abc",
  source_project_name: "某某信息化项目",
  remark: null,
  extract_status: "parsed",
  extract_error: null,
  chapter_count: 3,
  parsed_at: "2024-01-01 10:00:00",
  status: 0,
  created_time: "2024-01-01 10:00:00",
};

/** 与后端 GET /bid/materials/{id}/extraction-preview 的契约一致的样例。 */
const preview: BidMaterialExtractionPreview = {
  material_id: 5,
  source_hash: "sha256-abc",
  parser_version: "parser-2026.03",
  rule_version: "rule-2026.04",
  baseline: [
    { ordinal: 1, title: "第一章 投标函", start_block: 1, end_block: 12 },
    { ordinal: 2, title: "第二章 技术方案", start_block: 13, end_block: 40 },
    { ordinal: 3, title: "第三章 报价表", start_block: 41, end_block: 55 },
  ],
  items: [
    {
      id: "item-tech",
      title: "技术方案（合并第二章）",
      group: "technical",
      reasons: ["整章为技术内容，含父章、正文与表格"],
      start_block: 13,
      end_block: 40,
      baseline_ordinals: [2],
      excerpt: "第二章 技术方案正文摘录",
      char_count: 1200,
    },
    {
      id: "item-excluded",
      title: "投标函与报价表",
      group: "excluded",
      reasons: ["导航目录与报价函件", "已有充分结构证据"],
      start_block: 1,
      end_block: 12,
      baseline_ordinals: [1, 3],
      excerpt: "第一章 投标函正文摘录",
      char_count: 300,
    },
    {
      id: "item-review",
      title: "资质附件（图像）",
      group: "review",
      reasons: ["商务与技术混在一起", "图像内容未读清"],
      start_block: 56,
      end_block: 70,
      baseline_ordinals: [],
      excerpt: "资质扫描件说明",
      char_count: 0,
    },
  ],
  counts: { technical: 1, excluded: 1, review: 1 },
  decisions: [],
};

const i18n = createI18n({
  legacy: false,
  locale: "zh",
  fallbackLocale: "zh",
  messages: { zh },
});

function mountPreview() {
  return mount(BidMaterialExtractionPreviewDialog, {
    props: { modelValue: true, material },
    global: {
      plugins: [i18n],
      directives: { loading: () => undefined },
      stubs: {
        FaDialog: {
          name: "FaDialog",
          props: ["modelValue"],
          template: "<div class='dialog-stub'><slot /></div>",
        },
        FaSvgIcon: { name: "FaSvgIcon", template: "<i />" },
        FaStatusTag: {
          name: "FaStatusTag",
          props: ["label"],
          template: "<span class='status-tag-stub'>{{ label }}</span>",
        },
        FaEmptyState: {
          name: "FaEmptyState",
          props: ["title"],
          template: "<p class='empty-stub'>{{ title }}</p>",
        },
        ElButton: {
          name: "ElButton",
          // 显式声明 emits：不声明时父级 onClick 会作为原生监听落到根元素上，
          // 与组件自身 $emit("click") 叠加成一次点击触发两次。
          emits: ["click"],
          template: "<button type='button' @click='$emit(\"click\", $event)'><slot /></button>",
        },
        ElAlert: {
          name: "ElAlert",
          props: ["title", "description"],
          template: "<p class='alert-stub'>{{ title }} {{ description }}</p>",
        },
        ElInput: {
          props: ["modelValue", "placeholder"],
          emits: ["update:modelValue"],
          template: "<textarea :placeholder='placeholder' :value='modelValue' @input='$emit(\"update:modelValue\", $event.target.value)' />",
        },
        ElSelect: {
          props: ["modelValue"],
          emits: ["update:modelValue"],
          template: "<select :value='modelValue' @change='$emit(\"update:modelValue\", $event.target.value)'><slot /></select>",
        },
        ElOption: { props: ["value", "label"], template: "<option :value='value'>{{ label }}</option>" },
        ElCheckbox: {
          props: ["modelValue", "disabled"],
          emits: ["update:modelValue"],
          template: "<label><input type='checkbox' :checked='modelValue' :disabled='disabled' @change='$emit(\"update:modelValue\", $event.target.checked)' /><slot /></label>",
        },
      },
    },
  });
}

function setRect(element: Element, left: number, top: number, width: number, height: number): void {
  Object.defineProperty(element, "getBoundingClientRect", {
    configurable: true,
    value: () => ({
      x: left, y: top, left, top, right: left + width, bottom: top + height,
      width, height, toJSON: () => ({}),
    }),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  api.extractionPreview.mockResolvedValue({ data: { data: preview } });
  api.previewSource.mockResolvedValue({
    data: { data: { blocks: [{ index: 13, text: "来源正文", rows: [], has_unrendered_content: false }], next_block: null } },
  });
  api.confirmExtraction.mockResolvedValue({ data: { data: null } });
  api.undoExtraction.mockResolvedValue({ data: { data: null } });
});

describe("分流对照预览 — 只读加载", () => {
  it("打开后只调用只读预览接口，并带上素材 ID", async () => {
    const wrapper = mountPreview();
    await flushPromises();

    expect(api.extractionPreview).toHaveBeenCalledTimes(1);
    expect(api.extractionPreview).toHaveBeenCalledWith(5);
    wrapper.unmount();
  });

  it("预览加载阶段不调用章节编辑、重切或删除接口", async () => {
    const wrapper = mountPreview();
    await flushPromises();

    await wrapper.find("[data-item='item-tech'] .preview__item-head").trigger("click");
    await flushPromises();

    expect(api.updateChapter).not.toHaveBeenCalled();
    expect(api.update).not.toHaveBeenCalled();
    expect(api.reextract).not.toHaveBeenCalled();
    expect(api.remove).not.toHaveBeenCalled();
    wrapper.unmount();
  });

  it("展示原件哈希、解析版本与分流规则版本", async () => {
    const wrapper = mountPreview();
    await flushPromises();

    const meta = wrapper.find(".preview__meta").text();
    expect(meta).toContain("sha256-abc");
    expect(meta).toContain("parser-2026.03");
    expect(meta).toContain("rule-2026.04");
    wrapper.unmount();
  });
});

describe("分流对照预览 — 三组与计数", () => {
  it("展示技术 / 排除 / 待核三组计数", async () => {
    const wrapper = mountPreview();
    await flushPromises();

    expect(
      wrapper.find(".preview__counter[data-group='technical'] .preview__counter-value").text()
    ).toBe("1");
    expect(
      wrapper.find(".preview__counter[data-group='excluded'] .preview__counter-value").text()
    ).toBe("1");
    expect(
      wrapper.find(".preview__counter[data-group='review'] .preview__counter-value").text()
    ).toBe("1");
    wrapper.unmount();
  });

  it("确认计数来自决定状态，重新加载后更新", async () => {
    api.extractionPreview.mockResolvedValueOnce({
      data: { data: { ...preview, decisions: [{
        id: 91, item_id: "item-tech", decision: "technical", method: "single",
        status: "active", chapter_id: 101, note: null,
      }] } },
    });
    const wrapper = mountPreview();
    await flushPromises();
    expect(wrapper.text()).toContain("已确认 1");
    expect(wrapper.text()).toContain("技术素材");
    wrapper.unmount();
  });

  it("单条确认成功后重新加载并显示已确认计数变化", async () => {
    api.extractionPreview
      .mockResolvedValueOnce({ data: { data: preview } })
      .mockResolvedValueOnce({
        data: { data: { ...preview, decisions: [{
          id: 92, item_id: "item-tech", decision: "technical", method: "single",
          status: "active", chapter_id: 102, note: null,
        }] } },
      });
    const wrapper = mountPreview();
    await flushPromises();
    expect(wrapper.find(".preview__counter[data-group='technical']").text()).toContain("已确认 0");
    await wrapper.find("[data-item='item-tech'] .preview__decision-controls button").trigger("click");
    await flushPromises();
    expect(api.extractionPreview).toHaveBeenCalledTimes(2);
    expect(wrapper.find(".preview__counter[data-group='technical']").text()).toContain("已确认 1");
    wrapper.unmount();
  });

  it("单条确认后重新请求并更新分组确认计数", async () => {
    api.extractionPreview
      .mockResolvedValueOnce({ data: { data: preview } })
      .mockResolvedValueOnce({
        data: { data: { ...preview, decisions: [{
          id: 92, item_id: "item-tech", decision: "technical", method: "single",
          status: "active", chapter_id: 102, note: null,
        }] } },
      });
    const wrapper = mountPreview();
    await flushPromises();
    await wrapper.find("[data-item='item-tech'] .preview__decision-controls button").trigger("click");
    await flushPromises();

    expect(api.confirmExtraction).toHaveBeenCalledOnce();
    expect(api.extractionPreview).toHaveBeenCalledTimes(2);
    expect(wrapper.find(".preview__counter[data-group='technical']").text()).toContain("已确认 1");
    wrapper.unmount();
  });

  it("按分组筛选只显示该组条目", async () => {
    const wrapper = mountPreview();
    await flushPromises();

    await wrapper.find(".preview__counter[data-group='review']").trigger("click");
    await flushPromises();

    expect(wrapper.find("[data-item='item-review']").exists()).toBe(true);
    expect(wrapper.find("[data-item='item-tech']").exists()).toBe(false);
    expect(wrapper.find("[data-item='item-excluded']").exists()).toBe(false);

    await wrapper.find(".preview__counter[data-group='all']").trigger("click");
    await flushPromises();
    expect(wrapper.findAll(".preview__item")).toHaveLength(3);
    wrapper.unmount();
  });

  it("条目展示原文块范围、判定理由与原文摘录", async () => {
    const wrapper = mountPreview();
    await flushPromises();

    const item = wrapper.find("[data-item='item-tech']");
    expect(item.text()).toContain("原文块 13~40");
    expect(item.text()).toContain("整章为技术内容，含父章、正文与表格");
    expect(item.text()).toContain("第二章 技术方案正文摘录");
    expect(item.text()).toContain("1,200 字");
    wrapper.unmount();
  });

  it("没有匹配基线的条目标出需人工定位", async () => {
    const wrapper = mountPreview();
    await flushPromises();

    expect(wrapper.find("[data-item='item-review']").text()).toContain("未匹配到基线条目");
    wrapper.unmount();
  });
});

describe("分流对照预览 — baseline_ordinals 联动", () => {
  it("选中条目后按 baseline_ordinals 高亮左侧基线", async () => {
    const wrapper = mountPreview();
    await flushPromises();

    await wrapper.find("[data-item='item-excluded'] .preview__item-head").trigger("click");
    await flushPromises();

    expect(wrapper.find(".preview__baseline[data-ordinal='1']").classes()).toContain("is-linked--excluded");
    expect(wrapper.find(".preview__baseline[data-ordinal='3']").classes()).toContain("is-linked--excluded");
    expect(wrapper.find(".preview__counter[data-group='excluded']").classes()).toContain("is-linked--excluded");
    expect(wrapper.find(".preview__baseline[data-ordinal='2']").classes().some((name) => name.startsWith("is-linked--"))).toBe(false);
    wrapper.unmount();
  });

  it("选中基线后按 baseline_ordinals 高亮右侧条目", async () => {
    const wrapper = mountPreview();
    await flushPromises();

    await wrapper.find(".preview__baseline[data-ordinal='2']").trigger("click");
    await flushPromises();

    expect(wrapper.find("[data-item='item-tech']").classes()).toContain("is-linked--technical");
    expect(wrapper.find("[data-item='item-excluded']").classes().some((name) => name.startsWith("is-linked--"))).toBe(false);
    expect(wrapper.find(".preview__baseline[data-ordinal='2']").classes()).toContain("is-active");
    wrapper.unmount();
  });

  it("点选基线后绘制连线并自动定位到关联分流项", async () => {
    const wrapper = mountPreview();
    await flushPromises();
    const body = wrapper.find(".preview__body").element;
    const lists = wrapper.findAll(".preview__list");
    const baseline = wrapper.find(".preview__baseline[data-ordinal='2']").element;
    const item = wrapper.find("[data-item='item-tech'] .preview__item-head").element;
    setRect(body, 0, 0, 1200, 600);
    const baselineList = lists.at(0);
    const resultList = lists.at(1);
    if (!baselineList || !resultList) throw new Error("Expected both linked lists");
    setRect(baselineList.element, 0, 0, 380, 600);
    setRect(resultList.element, 420, 0, 380, 600);
    setRect(baseline, 20, 80, 340, 48);
    setRect(item, 440, 120, 340, 48);
    Object.defineProperty(body, "clientWidth", { configurable: true, value: 1200 });
    Object.defineProperty(body, "clientHeight", { configurable: true, value: 600 });

    await wrapper.find(".preview__baseline[data-ordinal='2']").trigger("click");
    await flushPromises();

    const connector = wrapper.find(".preview__connector path");
    expect(connector.exists()).toBe(true);
    expect(connector.attributes("d")).toMatch(/^M /);
    const coordinates = [...(connector.attributes("d") ?? "").matchAll(/-?\d+(?:\.\d+)?/g)].map((match) => Number(match[0]));
    expect(Math.min(...coordinates)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...coordinates)).toBeLessThanOrEqual(1200);
    expect(coordinates.at(-2)).toBe(440);
    expect(wrapper.find("[data-item='item-tech']").exists()).toBe(true);
    wrapper.unmount();
  });

  it("滚动中间分流栏时重算连线并将离屏端点钉在列表边缘", async () => {
    const wrapper = mountPreview();
    await flushPromises();

    const baseline = wrapper.find(".preview__baseline[data-ordinal='2']").element;
    const item = wrapper.find("[data-item='item-tech'] .preview__item-head").element;
    const body = wrapper.find(".preview__body").element;
    let itemTop = 120;
    setRect(body, 0, 0, 1200, 600);
    const lists = wrapper.findAll(".preview__list");
    const baselineList = lists.at(0);
    const resultList = lists.at(1);
    if (!baselineList || !resultList) throw new Error("Expected both linked lists");
    setRect(baselineList.element, 0, 0, 380, 600);
    setRect(resultList.element, 420, 0, 380, 600);
    setRect(baseline, 20, 80, 360, 48);
    vi.spyOn(item, "getBoundingClientRect").mockImplementation(() => ({
      x: 440, y: itemTop, left: 440, top: itemTop, right: 800, bottom: itemTop + 48,
      width: 360, height: 48, toJSON: () => ({}),
    }));
    Object.defineProperty(body, "clientWidth", { configurable: true, value: 1200 });
    Object.defineProperty(body, "clientHeight", { configurable: true, value: 600 });

    await wrapper.find(".preview__baseline[data-ordinal='2']").trigger("click");
    await flushPromises();
    const path = wrapper.find(".preview__connector path");
    const before = path.attributes("d");

    itemTop = 320;
    await resultList.trigger("scroll");
    await new Promise((resolve) => setTimeout(resolve, 25));
    await flushPromises();

    expect(wrapper.find(".preview__connector path").attributes("d")).not.toBe(before);
    itemTop = -500;
    await resultList.trigger("scroll");
    await new Promise((resolve) => setTimeout(resolve, 25));
    await flushPromises();
    const pinnedPath = wrapper.find(".preview__connector path");
    expect(pinnedPath.exists()).toBe(true);
    const values = [...(pinnedPath.attributes("d") ?? "").matchAll(/-?\d+(?:\.\d+)?/g)].map((match) => Number(match[0]));
    const yValues = values.filter((_, index) => index % 2 === 1);
    expect(Math.min(...yValues)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...yValues)).toBeLessThanOrEqual(600);
    wrapper.unmount();
  });

  it("已有有效确认的关联基线显示绿色", async () => {
    api.extractionPreview.mockResolvedValueOnce({
      data: { data: { ...preview, decisions: [{
        id: 93, item_id: "item-tech", decision: "technical", method: "single",
        status: "active", chapter_id: 103, note: null,
      }] } },
    });
    const wrapper = mountPreview();
    await flushPromises();

    expect(wrapper.find(".preview__baseline[data-ordinal='2']").classes()).toContain("is-confirmed");
    expect(wrapper.find(".preview__baseline[data-ordinal='1']").classes()).not.toContain("is-confirmed");
    wrapper.unmount();
  });

  it("再次点击同一条基线取消联动", async () => {
    const wrapper = mountPreview();
    await flushPromises();

    await wrapper.find(".preview__baseline[data-ordinal='2']").trigger("click");
    await flushPromises();
    await wrapper.find(".preview__baseline[data-ordinal='2']").trigger("click");
    await flushPromises();

    expect(wrapper.find("[data-item='item-tech']").classes().some((name) => name.startsWith("is-linked--"))).toBe(false);
    expect(wrapper.find(".preview__baseline[data-ordinal='2']").classes()).not.toContain(
      "is-active"
    );
    wrapper.unmount();
  });
});

describe("分流对照预览 — 加载失败与重试", () => {
  it("加载失败时展示错误并可重试", async () => {
    api.extractionPreview.mockRejectedValueOnce(new Error("预览接口不可用"));
    const wrapper = mountPreview();
    await flushPromises();

    expect(wrapper.find(".preview__status-text--error").text()).toContain("预览接口不可用");

    const retry = wrapper.findAll("button").find((button) => button.text() === "重试");
    expect(retry).toBeDefined();
    await retry!.trigger("click");
    await flushPromises();

    expect(api.extractionPreview).toHaveBeenCalledTimes(2);
    expect(wrapper.find(".preview__status-text--error").exists()).toBe(false);
    expect(wrapper.find("[data-item='item-tech']").exists()).toBe(true);
    wrapper.unmount();
  });

  it("预览未加载时三栏都给出空状态而不是空白", async () => {
    api.extractionPreview.mockResolvedValueOnce({
      data: { data: { ...preview, baseline: [], items: [] } },
    });
    const wrapper = mountPreview();
    await flushPromises();

    expect(wrapper.findAll(".empty-stub")).toHaveLength(3);
    wrapper.unmount();
  });
});

describe("分流对照预览 — 人工确认", () => {
  it("读取指定原文范围并显示原文块", async () => {
    const wrapper = mountPreview();
    await flushPromises();
    const item = wrapper.find("[data-item='item-tech']");
    await item.findAll("button").find((button) => button.text() === "查看正文与表格")!.trigger("click");
    await flushPromises();
    expect(api.previewSource).toHaveBeenCalledWith(5, {
      source_hash: "sha256-abc", start_block: 13, end_block: 40,
    });
    expect(wrapper.find(".preview__source-body").text()).toContain("来源正文");
    expect(wrapper.find(".preview__source-pane").element.parentElement).toBe(wrapper.find(".preview__body").element);
    wrapper.unmount();
  });

  it("撤销有效确认后刷新预览", async () => {
    api.extractionPreview.mockResolvedValueOnce({
      data: { data: { ...preview, decisions: [{
        id: 91, item_id: "item-tech", decision: "technical", method: "single",
        status: "active", chapter_id: 101, note: null,
      }] } },
    });
    const wrapper = mountPreview();
    await flushPromises();
    const item = wrapper.find("[data-item='item-tech']");
    await item.findAll("button").find((button) => button.text() === "撤销本次确认")!.trigger("click");
    await flushPromises();
    expect(api.undoExtraction).toHaveBeenCalledWith(5, { decision_ids: [91] });
    expect(api.extractionPreview).toHaveBeenCalledTimes(2);
    wrapper.unmount();
  });

  it("批量确认只提交当前可见的未确认条目并刷新计数", async () => {
    const wrapper = mountPreview();
    await flushPromises();
    await wrapper.find(".preview__counter[data-group='technical']").trigger("click");
    const action = wrapper.findAll("button").find((button) => button.text().includes("批量确认当前未确认项"));
    await action!.trigger("click");
    await flushPromises();
    expect(api.confirmExtraction).toHaveBeenCalledWith(5, expect.objectContaining({
      method: "batch", source_hash: "sha256-abc",
      decisions: [{ item_id: "item-tech", decision: "technical" }],
    }));
    expect(api.extractionPreview).toHaveBeenCalledTimes(2);
    wrapper.unmount();
  });

  it("批量确认可同时提交勾选为技术与未勾选的条目", async () => {
    const wrapper = mountPreview();
    await flushPromises();
    await wrapper.find("[data-item='item-review'] input[type='checkbox']").setValue(true);
    const action = wrapper.findAll("button").find((button) => button.text().includes("批量确认当前未确认项"));
    await action!.trigger("click");
    await flushPromises();
    expect(api.confirmExtraction).toHaveBeenCalledWith(5, expect.objectContaining({
      method: "batch",
      decisions: [
        { item_id: "item-tech", decision: "technical" },
        { item_id: "item-excluded", decision: "excluded" },
        { item_id: "item-review", decision: "technical" },
      ],
    }));
    wrapper.unmount();
  });

  it("待核条目可用技术素材勾选直接单条确认且无需手写说明", async () => {
    const wrapper = mountPreview();
    await flushPromises();
    const item = wrapper.find("[data-item='item-review']");
    expect(item.find("button").exists()).toBe(true);
    await item.find("input[type='checkbox']").setValue(true);
    const action = item.findAll("button").find((button) => button.text() === "确认此条");
    await action!.trigger("click");
    await flushPromises();
    expect(api.confirmExtraction).toHaveBeenCalledWith(5, expect.objectContaining({
      method: "single",
      decisions: [{ item_id: "item-review", decision: "technical" }],
    }));
    wrapper.unmount();
  });

  it("取消技术素材勾选后可直接确认为非技术素材", async () => {
    const wrapper = mountPreview();
    await flushPromises();
    const item = wrapper.find("[data-item='item-tech']");
    await item.find("input[type='checkbox']").setValue(false);
    await item.findAll("button").find((button) => button.text() === "确认此条")!.trigger("click");
    await flushPromises();
    expect(api.confirmExtraction).toHaveBeenCalledWith(5, expect.objectContaining({
      method: "single",
      decisions: [{ item_id: "item-tech", decision: "excluded" }],
    }));
    wrapper.unmount();
  });
});
