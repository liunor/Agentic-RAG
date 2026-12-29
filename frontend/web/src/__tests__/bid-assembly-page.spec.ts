import { flushPromises, mount, shallowMount } from "@vue/test-utils";
import { defineComponent } from "vue";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "vue-i18n";
import { createMemoryHistory, createRouter } from "vue-router";
import { createPinia } from "pinia";
import zh from "@/locales/langs/zh.json";
import type { BidAssemblyTaskOut, BidPartDocOut, BidWritingGeneration } from "@/api/module_bid/types";

const api = vi.hoisted(() => ({ create: vi.fn(), page: vi.fn(), detail: vi.fn(), retry: vi.fn(), download: vi.fn(), remove: vi.fn() }));
const partApi = vi.hoisted(() => ({ page: vi.fn() }));
const projectApi = vi.hoisted(() => ({ page: vi.fn() }));
const writingApi = vi.hoisted(() => ({ page: vi.fn() }));
const { saveAs } = vi.hoisted(() => ({ saveAs: vi.fn() }));

vi.mock("@/api/module_bid/assembly", () => ({ default: api }));
vi.mock("@/api/module_bid/part", () => ({ default: partApi }));
vi.mock("@/api/module_bid/project", () => ({ default: projectApi }));
vi.mock("@/api/module_bid/writing", () => ({ default: writingApi }));
vi.mock("file-saver", () => ({ saveAs }));

type AssemblyComponent = (typeof import("@/views/module_bid/assembly/index.vue"))["default"];
type PageApi = {
  selectedProjectId: number | null;
  selectedParts: BidPartDocOut[];
  selectedChapterIds: number[];
  chapters: BidWritingGeneration[];
  handleProjectChange: (id: number | null) => Promise<void>;
  togglePart: (part: BidPartDocOut) => void;
  toggleChapter: (id: number) => void;
  movePart: (index: number, offset: -1 | 1) => void;
  handleCreate: () => Promise<void>;
  handleDownload: (row: BidAssemblyTaskOut) => Promise<void>;
  checkSummary: (summary: BidAssemblyTaskOut["check_summary"]) => string;
};

let BidAssembly!: AssemblyComponent;
const i18n = createI18n({ legacy: false, locale: "zh", fallbackLocale: "zh", messages: { zh } });
const router = createRouter({ history: createMemoryHistory(), routes: [{ path: "/", component: { template: "<div />" } }] });
const part1: BidPartDocOut = { id: 1, project_id: 3, name: "封面", filename: "cover.docx", file_format: "docx", file_size: 1, parse_status: "parsed", status: 0 };
const part2: BidPartDocOut = { id: 2, project_id: 3, name: "投标函", filename: "letter.docx", file_format: "docx", file_size: 1, parse_status: "parsed", status: 0 };
const running: BidAssemblyTaskOut = { id: 8, project_id: 3, name: "整册", status: "running", created_time: "2026-12-11 09:00:00", check_summary: {} };

function pageResult(items: BidAssemblyTaskOut[] = []) { return { data: { code: 200, msg: "ok", data: { items, total: items.length, page_no: 1, page_size: 10, has_next: false } } }; }
function mountPage() { return shallowMount(BidAssembly, { global: { plugins: [i18n, router, createPinia()], directives: { loading: () => undefined }, stubs: { BidAssemblyDetailDrawer: true } } }); }
function vmApi(wrapper: ReturnType<typeof mountPage>) { return wrapper.vm as unknown as PageApi; }

beforeAll(async () => {
  Object.defineProperty(window, "matchMedia", { writable: true, value: (query: string) => ({ matches: false, media: query, onchange: null, addListener: vi.fn(), removeListener: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn() }) });
  await import("@stores");
  BidAssembly = (await import("@/views/module_bid/assembly/index.vue")).default;
});

beforeEach(() => {
  vi.restoreAllMocks();
  for (const mock of [api.create, api.page, api.detail, api.retry, api.download, api.remove, partApi.page, projectApi.page, writingApi.page, saveAs]) mock.mockReset();
  api.page.mockResolvedValue(pageResult());
  projectApi.page.mockResolvedValue({ data: { code: 200, msg: "ok", data: { items: [{ id: 3, name: "项目三", status: 0 }], total: 1, page_no: 1, page_size: 100, has_next: false } } });
  partApi.page.mockResolvedValue({ data: { code: 200, msg: "ok", data: { items: [part1, part2], total: 2, page_no: 1, page_size: 100, has_next: false } } });
  writingApi.page.mockResolvedValue({ data: { code: 200, msg: "ok", data: { items: [], total: 0, page_no: 1, page_size: 100, has_next: false } } });
  api.create.mockResolvedValue({ data: { code: 200, msg: "ok", data: { ...running, status: "draft" } } });
});

describe("整册装配页面", () => {
  it("组件名与菜单 route_name 一致", () => expect(BidAssembly.name).toBe("BidAssembly"));

  it("按选择顺序提交格式件 ID", async () => {
    const page = mountPage(); await flushPromises();
    const vm = vmApi(page); vm.selectedProjectId = 3; await vm.handleProjectChange(3); await flushPromises();
    vm.togglePart(part1); vm.togglePart(part2); vm.movePart(1, -1); await vm.handleCreate(); await flushPromises();
    expect(api.create).toHaveBeenCalledWith(expect.objectContaining({ project_id: 3, part_ids: [2, 1] }));
    page.unmount();
  });

  it("章节多选进入 chapter_ids payload 且按规则顺序", async () => {
    const chapterFirst: BidWritingGeneration = { id: 21, project_id: 3, chapter_title: "第二章", status: "succeeded", rule_ref: { rule_index: 2 }, has_docx: true };
    const chapterSecond: BidWritingGeneration = { id: 11, project_id: 3, chapter_title: "第一章", status: "succeeded", rule_ref: { rule_index: 1 }, has_docx: true };
    writingApi.page.mockResolvedValue({ data: { code: 200, msg: "ok", data: { items: [chapterFirst, chapterSecond], total: 2, page_no: 1, page_size: 100, has_next: false } } });
    const page = mountPage(); await flushPromises(); const vm = vmApi(page); vm.selectedProjectId = 3; await vm.handleProjectChange(3); await flushPromises();
    vm.togglePart(part1); vm.toggleChapter(21); vm.toggleChapter(11); await vm.handleCreate();
    expect(api.create).toHaveBeenCalledWith(expect.objectContaining({ part_ids: [1], chapter_ids: [11, 21] }));
    page.unmount();
  });

  it("failed 任务不可下载且门禁摘要正确", async () => {
    const page = mountPage(); await flushPromises(); const vm = vmApi(page);
    const failed: BidAssemblyTaskOut = { id: 9, name: "失败任务", status: "failed", check_summary: { toc: { passed: false, violations: 2 }, pagination: { passed: true, violations: 0 } } };
    await vm.handleDownload(failed); await flushPromises();
    expect(api.download).not.toHaveBeenCalled(); expect(saveAs).not.toHaveBeenCalled(); expect(vm.checkSummary(failed.check_summary)).toBe("通过 1 / 2");
    page.unmount();
  });
});

const KeepAliveHost = defineComponent({ data: () => ({ visible: true }), template: '<button data-test="toggle" @click="visible = !visible">toggle</button><KeepAlive><component :is="pageComponent" v-if="visible" /></KeepAlive>', computed: { pageComponent: () => BidAssembly } });

describe("整册装配页面 — 轮询纪律", () => {
  it("running 任务 3 秒轮询，失活停止，恢复继续", async () => {
    vi.useFakeTimers();
    try {
      api.page.mockResolvedValue(pageResult([running]));
      const host = mount(KeepAliveHost, { global: { plugins: [i18n, router, createPinia()], directives: { loading: () => undefined }, stubs: { FaSearchBar: true, FaTableHeader: true, FaTable: true, FaEmptyState: true, BidAssemblyDetailDrawer: true } } });
      await vi.advanceTimersByTimeAsync(0); expect(api.page).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(3000); expect(api.page).toHaveBeenCalledTimes(2);
      await host.get('[data-test="toggle"]').trigger("click"); await vi.advanceTimersByTimeAsync(9000); expect(api.page).toHaveBeenCalledTimes(2); expect(vi.getTimerCount()).toBe(0);
      await host.get('[data-test="toggle"]').trigger("click"); await vi.advanceTimersByTimeAsync(0); expect(api.page).toHaveBeenCalledTimes(3);
      host.unmount();
    } finally { vi.useRealTimers(); }
  });
});
