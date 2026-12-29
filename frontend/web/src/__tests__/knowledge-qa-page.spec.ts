import { flushPromises, mount } from "@vue/test-utils";
import { defineComponent } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import KnowledgeQA from "@/views/module_knowledge/qa/index.vue";
import type { AskResult } from "@/api/module_knowledge/qa";
import MetadataFieldsForm from "@/views/module_knowledge/material/components/MetadataFieldsForm.vue";

const { ask, list, fields, getInitDict } = vi.hoisted(() => ({ ask: vi.fn(), list: vi.fn(), fields: vi.fn(), getInitDict: vi.fn() }));
vi.mock("@/api/module_knowledge/qa", () => ({ default: { ask } }));
vi.mock("@/api/module_knowledge/base", () => ({ default: { list } }));
vi.mock("@/api/module_knowledge/metadata", () => ({ default: { fields } }));
vi.mock("@/api/module_system/dict", () => ({ default: { getInitDict } }));

const ScopeSelect = defineComponent({
  name: "ScopeSelect",
  props: ["modelValue", "multipleLimit", "multiple", "collapseTags"],
  template: "<div><slot /></div>",
});
const Input = defineComponent({
  props: ["modelValue"],
  emits: ["update:modelValue"],
  template:
    '<textarea :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />',
});
const Button = defineComponent({
  props: ["disabled"],
  template: '<button :disabled="disabled"><slot /></button>',
});
const Alert = defineComponent({
  props: ["title"],
  template: '<div role="alert">{{ title }}<slot /></div>',
});
const Empty = defineComponent({ props: ["description"], template: "<div>{{ description }}</div>" });

function renderPage() {
  return mount(KnowledgeQA, {
    global: {
      renderStubDefaultSlot: true,
      directives: { loading: () => undefined },
      stubs: {
        FaWorkbench: {
          template:
            "<div class='fa-workbench'><div class='fa-workbench__side'><slot name='side' /></div><div class='fa-workbench__main'><slot /></div></div>",
        },
        FaSidePanel: {
          template:
            "<aside class='fa-side-panel'><header><slot name='actions' /></header><div><slot /></div><footer><slot name='footer' /></footer></aside>",
        },
        ElCard: { template: "<div><slot name='header' /><slot /></div>" },
        ElSelect: ScopeSelect,
        ElInput: Input,
        ElButton: Button,
        ElAlert: Alert,
        ElEmpty: Empty,
        ElForm: true,
        ElFormItem: true,
        ElOption: true,
        ElTooltip: true,
        ElSwitch: true,
        ElSkeleton: true,
        ElTag: true,
        ElTimeline: true,
        ElTimelineItem: true,
        ElCollapse: true,
        ElCollapseItem: true,
      },
    },
  });
}

const KeepAliveHost = defineComponent({
  components: { KnowledgeQA },
  data: () => ({ visible: true }),
  template:
    '<button data-test="toggle" @click="visible = !visible">toggle</button><KeepAlive><KnowledgeQA v-if="visible" /></KeepAlive>',
});

const hit = {
  kb_id: 1,
  chunk_id: "shared",
  source_type: "material" as const,
  content: "候选内容",
  source_file: "手册.pdf",
  page: 2,
};
const selected = { ...hit, kb_id: 2, source_type: "qa" as const, content: "生成依据" };
const response: AskResult = {
  answer: "测试回答",
  hits: [hit, selected],
  selected: [selected],
  citations: [
    {
      kb_id: 2,
      source_type: "qa",
      chunk_id: "shared",
      quote: "生成依据",
      source_file: "手册.pdf",
      page: 2,
    },
  ],
};

beforeEach(() => {
  vi.resetAllMocks();
  list.mockResolvedValue({
    data: {
      data: [
        { id: 1, name: "文档库" },
        { id: 2, name: "问答库" },
      ],
    },
  });
  fields.mockResolvedValue({ data: { data: [] } });
  getInitDict.mockImplementation((type: string) => Promise.resolve({ data: { data: [
    { dict_value: type === "knowledge_content_type" ? "policy" : "guide", dict_label: type === "knowledge_content_type" ? "制度" : "指南", status: 0 },
  ] } }));
  ask.mockResolvedValue({ data: { data: response } });
});

describe("KnowledgeQA page state", () => {
  it("refreshes bases and common fields on reactivation without resetting the conversation", async () => {
    const page = mount(KeepAliveHost, {
      global: {
        renderStubDefaultSlot: true,
        directives: { loading: () => undefined },
        stubs: {
          FaWorkbench: { template: "<div><slot name='side' /><slot /></div>" },
          FaSidePanel: { template: "<div><slot name='actions' /><slot /><slot name='footer' /></div>" },
          ElCard: { template: "<div><slot name='header' /><slot /></div>" },
          ElSelect: ScopeSelect,
          ElInput: Input,
          ElButton: Button,
          ElAlert: Alert,
          ElEmpty: Empty,
          ElForm: true,
          ElFormItem: true,
          ElOption: true,
          ElTooltip: true,
          ElSwitch: true,
          ElSkeleton: true,
          ElTag: true,
          ElTimeline: true,
          ElTimelineItem: true,
        },
      },
    });
    await flushPromises();
    expect(list).toHaveBeenCalledTimes(1);
    expect(fields).toHaveBeenCalledWith(1);
    await page.get("textarea").setValue("保留的会话问题");
    await page
      .findAll("button")
      .find((button) => button.text() === "生成回答")!
      .trigger("click");
    await flushPromises();
    expect(page.text()).toContain("测试回答");

    await page.get('[data-test="toggle"]').trigger("click");
    await flushPromises();
    list.mockResolvedValueOnce({
      data: { data: [{ id: 1, name: "文档库" }, { id: 2, name: "新知识库" }] },
    });
    await page.get('[data-test="toggle"]').trigger("click");
    await flushPromises();

    expect(list).toHaveBeenCalledTimes(2);
    expect(fields).toHaveBeenCalledWith(1);
    expect(page.text()).toContain("文档库");
    expect(page.text()).toContain("当前会话 2 条");
    expect(page.text()).toContain("保留的会话问题");
    expect(page.text()).toContain("测试回答");
    expect(ask).toHaveBeenCalledTimes(1);
    page.unmount();
  });

  it("defaults to all visible KBs up to the selection limit and generates an answer with evidence", async () => {
    const page = renderPage();
    await flushPromises();
    expect(page.find(".qa-page").exists()).toBe(true);
    const scope = page.findComponent(ScopeSelect);
    expect(scope.props()).toMatchObject({
      modelValue: [1, 2],
      multipleLimit: 5,
      multiple: "",
      collapseTags: "",
    });
    scope.vm.$emit("update:modelValue", [1, 2]);
    await page.get("textarea").setValue("测试问题");
    await page
      .findAll("button")
      .find((button) => button.text() === "生成回答")!
      .trigger("click");
    await flushPromises();
    expect(ask).toHaveBeenCalledWith(
      expect.objectContaining({ kb_ids: [1, 2], mode: "ask", question: "测试问题" })
    );
    expect(ask.mock.calls[0]?.[0]).not.toHaveProperty("kb_id");
    expect(page.text()).toContain("已选 2 / 5：文档库、问答库");
    const rows = page.findAll(".evidence-item");
    expect(rows).toHaveLength(1);
    expect(rows[0]?.text()).toContain("问答库");
    expect(rows[0]?.text()).toContain("已用于生成");
    expect(page.text()).toContain("测试回答");
    page.unmount();
  });

  it("keeps fixed classification filters visible with no custom KB fields and forwards them independently", async () => {
    const page = renderPage();
    await flushPromises();
    expect(page.findAllComponents(ScopeSelect)).toHaveLength(3);
    expect(page.findComponent(MetadataFieldsForm).exists()).toBe(false);
    const selectors = page.findAllComponents(ScopeSelect);
    selectors[1]!.vm.$emit("update:modelValue", ["policy"]);
    selectors[2]!.vm.$emit("update:modelValue", ["guide"]);
    await page.get("textarea").setValue("过滤问题");
    await page.findAll("button").find((button) => button.text() === "生成回答")!.trigger("click");
    await flushPromises();
    expect(ask).toHaveBeenCalledWith(expect.objectContaining({ content_types: ["policy"], tags: ["guide"] }));
    page.unmount();
  });

  it("omits empty classification filters so the selected KB scope is searched without type or tag limits", async () => {
    const page = renderPage();
    await flushPromises();
    await page.get("textarea").setValue("查全部类型和标签");
    await page.findAll("button").find((button) => button.text() === "生成回答")!.trigger("click");
    await flushPromises();
    expect(ask).toHaveBeenCalledWith(expect.objectContaining({ kb_ids: [1, 2] }));
    expect(ask.mock.calls[0]?.[0]).not.toHaveProperty("content_types");
    expect(ask.mock.calls[0]?.[0]).not.toHaveProperty("tags");
    expect(page.text()).toContain("不选择类型或标签时不限制该条件");
    page.unmount();
  });

  it("combines fixed OR filters with the existing custom metadata filter payload", async () => {
    fields.mockResolvedValue({ data: { data: [{
      id: 7, field_code: "audience", label: "受众", applies_to: "both", selection_mode: "multiple",
      required: false, filterable: true, is_enabled: true,
      options: [{ value: "staff", label: "员工", is_enabled: true }],
    }] } });
    const page = renderPage();
    await flushPromises();
    page.findAllComponents(ScopeSelect)[1]!.vm.$emit("update:modelValue", ["policy", "standard"]);
    page.findAllComponents(ScopeSelect)[2]!.vm.$emit("update:modelValue", ["guide"]);
    (page.vm as unknown as { metadataFilters: Record<string, string[]> }).metadataFilters = { audience: ["staff"] };
    await page.get("textarea").setValue("组合检索");
    await page.findAll("button").find((button) => button.text() === "生成回答")!.trigger("click");
    await flushPromises();
    expect(ask).toHaveBeenCalledWith(expect.objectContaining({
      content_types: ["policy", "standard"],
      tags: ["guide"],
      metadata_filters: { audience: ["staff"] },
    }));
    page.unmount();
  });

  it("shows the generated answer, evidence and KB-labelled citations together", async () => {
    const page = renderPage();
    await flushPromises();
    await page.get("textarea").setValue("测试问题");
    await page
      .findAll("button")
      .find((button) => button.text() === "生成回答")!
      .trigger("click");
    await flushPromises();
    expect(ask).toHaveBeenCalledWith(expect.objectContaining({ mode: "ask" }));
    expect(page.findAll(".evidence-item")).toHaveLength(1);
    expect(page.get(".evidence-item").text()).toContain("生成依据");
    expect(page.text()).toContain("问答库 · 问答对（qa） · 手册.pdf · 第 2 页 · Chunk ID：shared");
    expect(page.text()).toContain("测试回答");
    expect(page.text()).toContain("引用依据");
    page.findComponent(ScopeSelect).vm.$emit("update:modelValue", [2]);
    await flushPromises();
    expect(page.findAll(".evidence-item")).toHaveLength(0);
    expect(page.text()).not.toContain("测试回答");
    expect(page.get("textarea").element.value).toBe("测试问题");
    page.unmount();
  });

  it("distinguishes an empty result from an error and retries the retained question", async () => {
    ask.mockResolvedValueOnce({ data: { data: { answer: "", hits: [], selected: [] } } });
    const page = renderPage();
    await flushPromises();
    await page.get("textarea").setValue("重试问题");
    const submit = page.findAll("button").find((button) => button.text() === "生成回答")!;
    await submit.trigger("click");
    await flushPromises();
    expect(page.text()).toContain("没有匹配到资料");
    ask.mockRejectedValueOnce(new Error("服务不可用"));
    await submit.trigger("click");
    await flushPromises();
    expect(page.text()).toContain("请求失败：服务不可用");
    expect(page.text()).not.toContain("没有匹配到资料");
    expect(page.get("textarea").element.value).toBe("重试问题");
    await page
      .findAll("button")
      .find((button) => button.text() === "重试")!
      .trigger("click");
    await flushPromises();
    expect(ask).toHaveBeenLastCalledWith(expect.objectContaining({ question: "重试问题" }));
    expect(page.text()).not.toContain("请求失败");
    page.unmount();
  });

  it("shows the backend downgrade when generated citations cannot be verified", async () => {
    ask.mockResolvedValueOnce({
      data: {
        data: {
  answer: "检索到的依据不足以支撑可靠回答，请补充材料或调整问题后重试。",
          degraded: true,
          degrade_reason: "引用锚点校验未通过，答案可能无原文依据",
          citations: [],
          hits: [hit],
          selected: [hit],
        },
      },
    });
    const page = renderPage();
    await flushPromises();
    await page.get("textarea").setValue("没有依据的问题");
    await page
      .findAll("button")
      .find((button) => button.text() === "生成回答")!
      .trigger("click");
    await flushPromises();
    expect(page.text()).toContain("请求降级：引用锚点校验未通过，答案可能无原文依据");
    expect(page.text()).toContain("检索到的依据不足以支撑可靠回答");
    expect(page.text()).toContain("回答依据（1）");
    page.unmount();
  });
});
