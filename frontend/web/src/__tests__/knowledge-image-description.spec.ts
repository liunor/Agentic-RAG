/**
 * 图片说明（description）的展示契约
 *
 * 对齐 docs/PROJECT-ARCHITECTURE.md 的图片证据展示约定：
 *
 * - 图片描述是**可核对文本**（图题 / alt text / 标题路径），随图片一起展示；
 * - 描述为空时回落来源标签（解析抽取 / 手动上传），不留空白缩略图；
 * - 切片抽屉与问答证据两处都展示说明，口径一致；
 * - 图片仍是缩略图 + 预览，不引入新的图片入口。
 */
import { flushPromises, mount } from "@vue/test-utils";
import { defineComponent } from "vue";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { AskResult } from "@/api/module_knowledge/qa";
import { assetCaption, assetOriginLabel } from "@/utils/knowledge";

let ChunkDrawer: (typeof import("@/views/module_knowledge/material/components/ChunkDrawer.vue"))["default"];
let KnowledgeQA: (typeof import("@/views/module_knowledge/qa/index.vue"))["default"];

const { ask, list, fields, getInitDict } = vi.hoisted(() => ({
  ask: vi.fn(),
  list: vi.fn(),
  fields: vi.fn(),
  getInitDict: vi.fn(),
}));
vi.mock("@/api/module_knowledge/qa", () => ({ default: { ask } }));
vi.mock("@/api/module_knowledge/base", () => ({ default: { list } }));
vi.mock("@/api/module_knowledge/metadata", () => ({ default: { fields } }));
vi.mock("@/api/module_system/dict", () => ({ default: { getInitDict } }));
vi.mock("@/api/module_knowledge/chunk", () => ({
  default: { pageChunk: vi.fn().mockResolvedValue({ data: { data: { items: [], total: 0 } } }) },
}));

const DESCRIPTION = "卫星通信链路拓扑示意图";

beforeAll(async () => {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: (media: string) => ({ matches: false, media, onchange: null, addListener: vi.fn(), removeListener: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn() }),
  });
  await import("@stores");
  ChunkDrawer = (await import("@/views/module_knowledge/material/components/ChunkDrawer.vue")).default;
  KnowledgeQA = (await import("@/views/module_knowledge/qa/index.vue")).default;
});

const images = [
  {
    asset_id: "asset-1",
    material_id: 42,
    chunk_id: "chunk-1",
    asset_type: "image",
    origin: "embedded",
    file_url: "http://minio:9000/studio/knowledge/01-Sources/7/images/42/asset-1.png",
    description: DESCRIPTION,
  },
  {
    asset_id: "asset-2",
    material_id: 42,
    chunk_id: "chunk-1",
    asset_type: "image",
    origin: "uploaded",
    file_url: "http://minio:9000/studio/knowledge/01-Sources/7/images/42/asset-2.png",
    description: null,
  },
];

describe("图片说明文案", () => {
  it("优先用描述，空描述回落来源标签", () => {
    expect(assetCaption(images[0]!)).toBe(DESCRIPTION);
    expect(assetCaption(images[1]!)).toBe("手动上传");
    expect(assetCaption({ origin: "embedded", description: "   " })).toBe("解析抽取");
  });

  it("来源标签区分解析抽取与手动上传", () => {
    expect(assetOriginLabel({ origin: "uploaded" })).toBe("手动上传");
    expect(assetOriginLabel({ origin: "embedded" })).toBe("解析抽取");
    expect(assetOriginLabel({})).toBe("解析抽取");
  });
});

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

/** QA 页与切片抽屉共用的 Element Plus 桩 */
const commonStubs = {
  FaWorkbench: {
    template:
      "<div class='fa-workbench'><div class='fa-workbench__side'><slot name='side' /></div><div class='fa-workbench__main'><slot /></div></div>",
  },
  FaSidePanel: {
    template: "<aside class='fa-side-panel'><header><slot name='actions' /></header><div><slot /></div><footer><slot name='footer' /></footer></aside>",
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
};

beforeEach(() => {
  vi.resetAllMocks();
  list.mockResolvedValue({ data: { data: [{ id: 1, name: "文档库" }] } });
  fields.mockResolvedValue({ data: { data: [] } });
  getInitDict.mockImplementation((type: string) =>
    Promise.resolve({ data: { data: [{ dict_value: type, dict_label: type, status: 0 }] } })
  );
});

describe("问答证据里的图片说明", () => {
  it("展示图片描述，空描述回落来源标签", async () => {
    const response: AskResult = {
      answer: "测试回答",
      selected: [
        {
          kb_id: 1,
          chunk_id: "chunk-1",
          source_type: "material",
          content: "正文预览",
          source_file: "手册.docx",
          images,
        },
      ],
      hits: [],
    };
    ask.mockResolvedValue({ data: { data: response } });

    const page = mount(KnowledgeQA, {
      global: { renderStubDefaultSlot: true, directives: { loading: () => undefined }, stubs: commonStubs },
    });
    await flushPromises();
    await page.get("textarea").setValue("图片在哪");
    await page.findAll("button").find((button) => button.text() === "生成回答")!.trigger("click");
    await flushPromises();

    const captions = page.findAll(".evidence-image__caption");
    expect(captions).toHaveLength(2);
    expect(captions[0]?.text()).toBe(DESCRIPTION);
    expect(captions[1]?.text()).toBe("手动上传");
    // 缩略图与预览地址仍用后端给的完整 URL
    expect(page.findAll(".evidence-image")).toHaveLength(2);
    page.unmount();
  });
});

describe("切片抽屉里的图片说明", () => {
  it("展开行展示图片描述，空描述回落来源标签", async () => {
    const row = {
      chunk_id: "chunk-1",
      chunk_index: 0,
      page: 1,
      paragraph: "第三章",
      content: "切片正文",
      structure_type: "paragraph",
      retrieval_mode: "concept",
      images,
    };
    const ElTableColumn = defineComponent({
      props: { type: { type: String, default: "" } },
      setup: () => ({ row }),
      template: '<div class="col"><slot :row="row" /></div>',
    });

    const page = mount(ChunkDrawer, {
      props: {
        modelValue: true,
        material: { id: 42, title: "标书", source_file: "http://minio/handbook.docx" },
      },
      global: {
        renderStubDefaultSlot: true,
        directives: { loading: () => undefined },
        stubs: {
          ...commonStubs,
          FaDrawer: { template: "<div><slot /></div>" },
          FaDialog: { template: "<div><slot /></div>" },
          FaStatusTag: { template: "<span><slot /></span>" },
          ElTable: { template: "<div><slot /></div>" },
          ElTableColumn,
          ElImage: { template: '<div class="img"><slot name="error" /></div>' },
          ElPagination: true,
        },
      },
    });
    await flushPromises();

    const captions = page.findAll(".chunk-full__image-caption");
    expect(captions).toHaveLength(2);
    expect(captions[0]?.text()).toBe(DESCRIPTION);
    expect(captions[1]?.text()).toBe("手动上传");
    page.unmount();
  });
});
