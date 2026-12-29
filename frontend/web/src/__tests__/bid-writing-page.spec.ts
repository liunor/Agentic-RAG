/**
 * 标书方案生成页面冒烟测试
 *
 * 覆盖：组件名（KeepAlive 缓存键）、分页拉取、项目切换后加载评分规则与需求点、
 * 组装预览落到可编辑文本框、触发生成提交人工确认后的 (b) 槽文本与挂载章节、
 * docx 下载文件名、轮询纪律（3s 轮询 / 失活即停 / 回来继续）。
 *
 * 页面依赖的接口全部 mock，不发真实请求；子组件用 shallowMount 打桩。
 */

import { flushPromises, mount, shallowMount } from "@vue/test-utils";
import { defineComponent } from "vue";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "vue-i18n";
import { createMemoryHistory, createRouter } from "vue-router";
import { createPinia } from "pinia";
import zh from "@/locales/langs/zh.json";
import type { BidWritingGeneration } from "@/api/module_bid/types";

const api = vi.hoisted(() => ({
  page: vi.fn(),
  rules: vi.fn(),
  previewContext: vi.fn(),
  create: vi.fn(),
  detail: vi.fn(),
  prompt: vi.fn(),
  download: vi.fn(),
}));

const requirementApi = vi.hoisted(() => ({
  latestSnapshot: vi.fn(),
  workbenchItems: vi.fn(),
}));

const projectApi = vi.hoisted(() => ({ page: vi.fn() }));

const { saveAs } = vi.hoisted(() => ({ saveAs: vi.fn() }));

vi.mock("@/api/module_bid/writing", () => ({ default: api }));
vi.mock("@/api/module_bid/requirement", () => ({ default: requirementApi }));
vi.mock("@/api/module_bid/project", () => ({ default: projectApi }));
vi.mock("file-saver", () => ({ saveAs }));

type BidWritingComponent = (typeof import("@/views/module_bid/writing/index.vue"))["default"];

/** 页面暴露给测试的操作入口（<script setup> 内部状态在测试中通过 vm 访问） */
type PageApi = {
  selectedProjectId: number | null;
  selectedRuleIndex: number | null;
  selectedPointIds: string[];
  scoringText: string;
  previewStale: boolean;
  selectedChapters: Array<{ id: number; title: string }>;
  contextBlock: string;
  handleProjectChange: (projectId: number | null) => Promise<void>;
  handleRuleChange: () => void;
  handlePreview: () => Promise<void>;
  handleGenerate: () => Promise<void>;
  handleChaptersPicked: (chapters: Array<{ id: number; title: string }>) => void;
  handleDownload: (row: BidWritingGeneration) => Promise<void>;
};

let BidWriting!: BidWritingComponent;

const i18n = createI18n({
  legacy: false,
  locale: "zh",
  fallbackLocale: "zh",
  messages: { zh },
});

const router = createRouter({
  history: createMemoryHistory(),
  routes: [
    { path: "/", component: { template: "<div />" } },
    { path: "/bid/writing", component: { template: "<div />" } },
  ],
});

const generation: BidWritingGeneration = {
  id: 7,
  project_id: 1,
  chapter_title: "技术方案",
  status: "succeeded",
  error: null,
  model_name: "gpt-4o",
  metrics: null,
  rule_ref: null,
  material_ids: [41],
  has_docx: true,
  started_at: "2026-12-03 09:13:26",
  finished_at: "2026-12-03 09:18:26",
  created_time: "2026-12-03 09:13:20",
};

const pendingGeneration: BidWritingGeneration = {
  ...generation,
  id: 8,
  status: "pending",
  has_docx: false,
  material_ids: [],
};

function pageResult(items: BidWritingGeneration[] = []) {
  return {
    data: {
      code: 200,
      msg: "ok",
      data: { items, total: items.length, page_no: 1, page_size: 10, has_next: false },
    },
  };
}

function mountPage() {
  return shallowMount(BidWriting, {
    global: {
      plugins: [i18n, router, createPinia()],
      directives: { loading: () => undefined },
    },
  });
}

function vmApi(wrapper: ReturnType<typeof mountPage>): PageApi {
  return wrapper.vm as unknown as PageApi;
}

beforeAll(async () => {
  // jsdom 未实现 matchMedia，store 初始化时会读取系统深色偏好
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }),
  });

  /**
   * 先加载 store 模块图，再加载页面。
   *
   * 页面依赖 `useTable` → `@utils` 桶 → `@/utils/auth` → `@stores` → `@/config` →
   * `fastEnter` → `@utils` 桶，构成循环；单测里若**先**进入 `@utils` 桶，
   * 桶会停在 `./auth` 处尚未初始化 `WEB_LINKS`，导致 `fastEnter` 取到 undefined。
   * 先引入 `@stores` 可让桶在 store 之后完整求值，避开该循环初始化问题。
   */
  await import("@stores");
  BidWriting = (await import("@/views/module_bid/writing/index.vue")).default;
});

beforeEach(() => {
  vi.restoreAllMocks();
  api.page.mockReset();
  api.rules.mockReset();
  api.previewContext.mockReset();
  api.create.mockReset();
  api.detail.mockReset();
  api.prompt.mockReset();
  api.download.mockReset();
  requirementApi.latestSnapshot.mockReset();
  requirementApi.workbenchItems.mockReset();
  projectApi.page.mockReset();
  saveAs.mockReset();

  api.page.mockResolvedValue(pageResult());
  projectApi.page.mockResolvedValue(pageResult([] as never[]));
  api.rules.mockResolvedValue({
    data: {
      code: 200,
      msg: "ok",
      data: [
        { index: 1, name: "技术方案", points: 20, row_quote: "", required_subsections: [], default_requirement_point_ids: ["P-1"] },
        { index: 2, name: "售后服务", points: 10, row_quote: "", required_subsections: [], default_requirement_point_ids: [] },
      ],
    },
  });
  requirementApi.latestSnapshot.mockResolvedValue({
    data: { code: 200, msg: "ok", data: { snapshot_id: 9 } },
  });
  requirementApi.workbenchItems.mockResolvedValue({
    data: {
      code: 200,
      msg: "ok",
      data: [
        { point_id: "P-1", title: "需求一", requirement_text: "需求正文一" },
        { point_id: "P-2", title: "需求二", requirement_text: "需求正文二" },
      ],
    },
  });
  api.previewContext.mockResolvedValue({
    data: {
      code: 200,
      msg: "ok",
      data: {
        project_name: "某某信息化项目",
        chapter_title: "技术方案",
        scoring_text: "评分依据全文",
        context_block: "后端组装的 (b) 槽文本",
        basic_info: {},
      },
    },
  });
  api.create.mockResolvedValue({
    data: {
      code: 200,
      msg: "ok",
      data: { ...pendingGeneration, status: "pending" },
    },
  });
});

describe("标书方案生成页面", () => {
  it("组件名与菜单 route_name 一致（KeepAlive 按组件名缓存）", () => {
    expect(BidWriting.name).toBe("BidWriting");
  });

  it("挂载时按分页参数拉取生成记录列表", async () => {
    const page = mountPage();
    await flushPromises();

    expect(api.page).toHaveBeenCalledTimes(1);
    expect(api.page).toHaveBeenCalledWith(
      expect.objectContaining({ page_no: 1, page_size: 10 })
    );
    page.unmount();
  });

  it("切换项目后加载完整需求点池，并应用首条规则的默认点", async () => {
    const page = mountPage();
    await flushPromises();
    api.rules.mockClear();

    vmApi(page).selectedProjectId = 1;
    await vmApi(page).handleProjectChange(1);
    await flushPromises();

    expect(api.rules).toHaveBeenCalledWith(1);
    expect(requirementApi.latestSnapshot).toHaveBeenCalledWith(1);
    expect(requirementApi.workbenchItems).toHaveBeenCalledWith(9);
    expect(vmApi(page).selectedRuleIndex).toBe(1);
    expect(vmApi(page).selectedPointIds).toEqual(["P-1"]);
    page.unmount();
  });

  it("组装预览把 (b) 槽文本放进可编辑输入框，并提交人工改后的文本", async () => {
    const page = mountPage();
    await flushPromises();

    vmApi(page).selectedProjectId = 1;
    await vmApi(page).handleProjectChange(1);
    await flushPromises();

    await vmApi(page).handlePreview();
    await flushPromises();

    expect(api.previewContext).toHaveBeenCalledWith({
      project_id: 1,
      rule_index: 1,
      requirement_point_ids: ["P-1"],
    });
    expect(vmApi(page).contextBlock).toBe("后端组装的 (b) 槽文本");
    page.unmount();
  });

  it("触发生成提交编辑后的 context_block 与挂载章节，并刷新列表", async () => {
    const page = mountPage();
    await flushPromises();

    vmApi(page).selectedProjectId = 1;
    await vmApi(page).handleProjectChange(1);
    await flushPromises();
    await vmApi(page).handlePreview();
    await flushPromises();

    // 用户在文本框里增删后的内容才是最终提交的 (b) 槽
    vmApi(page).contextBlock = "  人工确认后的发送范围  ";
    vmApi(page).handleChaptersPicked([{ id: 41, title: "第一章 售后服务" }]);
    api.page.mockClear();

    await vmApi(page).handleGenerate();
    await flushPromises();

    expect(api.create).toHaveBeenCalledWith({
      project_id: 1,
      rule_index: 1,
      requirement_point_ids: ["P-1"],
      chapter_ids: [41],
      context_block: "人工确认后的发送范围",
    });
    // 新记录进入列表（回到第一页刷新）
    expect(api.page).toHaveBeenCalled();
    page.unmount();
  });

  it("切换规则用其默认列表替换点选并阻止旧预览提交", async () => {
    const page = mountPage();
    await flushPromises();
    vmApi(page).selectedProjectId = 1;
    await vmApi(page).handleProjectChange(1);
    await vmApi(page).handlePreview();
    await flushPromises();

    vmApi(page).selectedRuleIndex = 2;
    vmApi(page).handleRuleChange();
    await flushPromises();
    expect(vmApi(page).selectedPointIds).toEqual([]);
    expect(vmApi(page).scoringText).toBe("");
    expect(vmApi(page).previewStale).toBe(true);

    await vmApi(page).handleGenerate();
    expect(api.create).not.toHaveBeenCalled();
    page.unmount();
  });

  it("手动改变选点后使预览失效，必须重新预览才能生成", async () => {
    const page = mountPage();
    await flushPromises();
    vmApi(page).selectedProjectId = 1;
    await vmApi(page).handleProjectChange(1);
    await vmApi(page).handlePreview();
    await flushPromises();
    vmApi(page).contextBlock = "确认文本";
    vmApi(page).selectedPointIds = ["P-2"];
    await flushPromises();
    expect(vmApi(page).previewStale).toBe(true);

    await vmApi(page).handleGenerate();
    expect(api.create).not.toHaveBeenCalled();
    await vmApi(page).handlePreview();
    await flushPromises();
    expect(vmApi(page).previewStale).toBe(false);
    await vmApi(page).handleGenerate();
    expect(api.create).toHaveBeenCalledTimes(1);
    page.unmount();
  });

  it("没有评分规则时不自动造规则，也不能预览或生成", async () => {
    api.rules.mockResolvedValue({ data: { code: 200, msg: "ok", data: [] } });
    const page = mountPage();
    await flushPromises();
    vmApi(page).selectedProjectId = 1;
    await vmApi(page).handleProjectChange(1);
    await flushPromises();

    expect(vmApi(page).selectedRuleIndex).toBeNull();
    await vmApi(page).handlePreview();
    await vmApi(page).handleGenerate();
    expect(api.previewContext).not.toHaveBeenCalled();
    expect(api.create).not.toHaveBeenCalled();
    page.unmount();
  });

  it("下载 docx 采用后端 Content-Disposition 的 UTF-8 文件名", async () => {
    api.download.mockResolvedValue({
      data: new Blob(["docx"]),
      headers: {
        "content-disposition":
          "attachment; filename=\"bid-generation-7.docx\"; filename*=UTF-8''%E6%8A%80%E6%9C%AF%E6%96%B9%E6%A1%88-7.docx",
      },
    });

    const page = mountPage();
    await flushPromises();

    await vmApi(page).handleDownload(generation);
    await flushPromises();

    expect(api.download).toHaveBeenCalledWith(7);
    expect(saveAs).toHaveBeenCalledTimes(1);
    const saveAsMock = saveAs as unknown as ReturnType<typeof vi.fn>;
    expect(saveAsMock.mock.calls[0]?.[1]).toBe("技术方案-7.docx");
    page.unmount();
  });

  it("无 docx 产物时不发起下载", async () => {
    const page = mountPage();
    await flushPromises();

    await vmApi(page).handleDownload({ ...generation, has_docx: false });
    await flushPromises();

    expect(api.download).not.toHaveBeenCalled();
    page.unmount();
  });
});

const KeepAliveHost = defineComponent({
  data: () => ({ visible: true }),
  template:
    '<button data-test="toggle" @click="visible = !visible">toggle</button><KeepAlive><component :is="pageComponent" v-if="visible" /></KeepAlive>',
  computed: {
    pageComponent: () => BidWriting,
  },
});

/** 页面子组件打桩：KeepAlive 用例需要页面本体真实挂载，但不必渲染其内部结构 */
const pageStubs = {
  FaSearchBar: { template: "<div />" },
  ElCard: { template: "<div><slot /></div>" },
  FaTableHeader: { template: "<div><slot name='left' /></div>" },
  FaTable: { template: "<div />" },
  FaEmptyState: true,
  FaStatusTag: true,
  FaSvgIcon: true,
  ElButton: { template: "<button type='button'><slot /></button>" },
  ElForm: { template: "<div><slot /></div>" },
  ElFormItem: { template: "<div><slot /></div>" },
  ElSelect: { template: "<div><slot /></div>" },
  ElOption: true,
  ElCheckbox: { template: "<div><slot /></div>" },
  ElCheckboxGroup: { template: "<div><slot /></div>" },
  ElInput: true,
  BidWritingChapterPickerDialog: true,
  BidWritingDetailDrawer: true,
};

describe("标书方案生成页面 — 轮询纪律", () => {
  it("存在待生成记录时按 3s 轮询；页面失活即停；回到页面轮询继续", async () => {
    vi.useFakeTimers();
    try {
      api.page.mockResolvedValue(pageResult([pendingGeneration]));

      const host = mount(KeepAliveHost, {
        global: {
          plugins: [i18n, router, createPinia()],
          directives: { loading: () => undefined },
          stubs: pageStubs,
        },
      });
      await vi.advanceTimersByTimeAsync(0);
      expect(api.page).toHaveBeenCalledTimes(1);

      // 活动记录存在 → 3s 后自动轮询一次
      await vi.advanceTimersByTimeAsync(3000);
      expect(api.page).toHaveBeenCalledTimes(2);

      // 切走页面：轮询定时器必须清除（否则后台继续打接口）
      await host.get('[data-test="toggle"]').trigger("click");
      await vi.advanceTimersByTimeAsync(15000);
      expect(api.page).toHaveBeenCalledTimes(2);

      // 回到页面：刷新列表并恢复轮询
      await host.get('[data-test="toggle"]').trigger("click");
      await vi.advanceTimersByTimeAsync(0);
      expect(api.page).toHaveBeenCalledTimes(3);
      await vi.advanceTimersByTimeAsync(3000);
      expect(api.page).toHaveBeenCalledTimes(4);

      host.unmount();
    } finally {
      vi.useRealTimers();
    }
  });
});
