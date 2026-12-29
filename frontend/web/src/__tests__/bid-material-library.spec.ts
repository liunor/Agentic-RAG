/**
 * 标书素材库页面冒烟测试
 *
 * 覆盖：组件名（KeepAlive 缓存键）、分页拉取、搜索/重置、二次确认删除、
 * 重切章（含 409 拒绝提示）、KeepAlive 重新激活刷新。
 *
 * 页面依赖的接口全部 mock，不发真实请求；子组件用 shallowMount 打桩。
 */

import { flushPromises, mount, shallowMount } from "@vue/test-utils";
import { defineComponent } from "vue";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "vue-i18n";
import { createMemoryHistory, createRouter } from "vue-router";
import { createPinia } from "pinia";
import { ElMessage, ElMessageBox } from "element-plus";
import zh from "@/locales/langs/zh.json";
import type { BidMaterialExtractStatus, BidMaterialOut } from "@/api/module_bid/types";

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
}));


vi.mock("@/api/module_bid/material", () => ({ default: api }));

type MaterialLibraryComponent = (typeof import("@/views/module_bid/materials/index.vue"))["default"];

type MaterialSearchForm = {
  title?: string;
  source_project_name?: string;
  extract_status?: BidMaterialExtractStatus;
};

/** 页面暴露给测试的操作入口（<script setup> 内部状态在测试中通过 vm 访问） */
type PageApi = {
  handleSearchBarSearch: (params: MaterialSearchForm) => Promise<void>;
  onResetSearch: () => Promise<void>;
  handleDelete: (row: BidMaterialOut) => Promise<void>;
  handleReextract: (row: BidMaterialOut) => Promise<void>;
  openUpload: () => void;
  openDetail: (row: BidMaterialOut) => void;
  openEdit: (row: BidMaterialOut) => void;
};


let BidMaterialLibrary!: MaterialLibraryComponent;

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
    { path: "/bid/materials", component: { template: "<div />" } },
  ],
});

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

function pageResult(items: BidMaterialOut[] = [material]) {
  return {
    data: {
      code: 200,
      msg: "ok",
      data: { items, total: items.length, page_no: 1, page_size: 10, has_next: false },
    },
  };
}

function mountPage() {
  return shallowMount(BidMaterialLibrary, {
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
  BidMaterialLibrary = (await import("@/views/module_bid/materials/index.vue")).default;
});

beforeEach(() => {
  vi.restoreAllMocks();
  api.page.mockReset();
  api.detail.mockReset();
  api.remove.mockReset();
  api.reextract.mockReset();
  api.update.mockReset();
  api.chapterDetail.mockReset();
  api.updateChapter.mockReset();
  api.page.mockResolvedValue(pageResult());

  api.remove.mockResolvedValue({ data: { code: 200, msg: "ok", data: null } });
  api.reextract.mockResolvedValue({ data: { code: 200, msg: "ok", data: null } });
});

describe("标书素材库页面", () => {
  it("组件名与菜单 route_name 一致（KeepAlive 按组件名缓存）", () => {
    expect(BidMaterialLibrary.name).toBe("BidMaterialLibrary");
  });

  it("挂载时按分页参数拉取素材列表", async () => {
    const page = mountPage();
    await flushPromises();

    expect(api.page).toHaveBeenCalledTimes(1);
    expect(api.page).toHaveBeenCalledWith(
      expect.objectContaining({ page_no: 1, page_size: 10 })
    );
    page.unmount();
  });

  it("搜索按标题 / 来源项目 / 切章状态重新拉取并回到第一页", async () => {
    const page = mountPage();
    await flushPromises();
    api.page.mockClear();

    await vmApi(page).handleSearchBarSearch({
      title: "历史投标",
      source_project_name: "某某信息化项目",
      extract_status: "parsed",
    });
    await flushPromises();

    expect(api.page).toHaveBeenCalledWith(
      expect.objectContaining({
        page_no: 1,
        page_size: 10,
        title: "历史投标",
        source_project_name: "某某信息化项目",
        extract_status: "parsed",
      })
    );
    page.unmount();
  });

  it("重置搜索条件后回到默认分页参数", async () => {
    const page = mountPage();
    await flushPromises();

    await vmApi(page).handleSearchBarSearch({ title: "历史投标" });
    await flushPromises();
    api.page.mockClear();

    await vmApi(page).onResetSearch();
    await flushPromises();

    expect(api.page).toHaveBeenCalledWith(
      expect.objectContaining({ page_no: 1, page_size: 10 })
    );
    const lastCall = api.page.mock.calls.at(-1)?.[0] as Record<string, unknown>;
    expect(lastCall.title).toBeUndefined();
    expect(lastCall.extract_status).toBeUndefined();
    page.unmount();
  });

  it("删除需要二次确认，确认后调用删除接口", async () => {
    const confirm = vi
      .spyOn(ElMessageBox, "confirm")
      .mockResolvedValue("confirm" as never);
    const page = mountPage();
    await flushPromises();

    await vmApi(page).handleDelete(material);
    await flushPromises();

    expect(confirm).toHaveBeenCalledTimes(1);
    expect(api.remove).toHaveBeenCalledWith(5);
    page.unmount();
  });

  it("取消二次确认时不调用删除接口", async () => {
    vi.spyOn(ElMessageBox, "confirm").mockRejectedValue("cancel" as never);
    const page = mountPage();
    await flushPromises();

    await vmApi(page).handleDelete(material);
    await flushPromises();

    expect(api.remove).not.toHaveBeenCalled();
    page.unmount();
  });

  it("重新切章调用重切接口；章节被引用（409）时给出业务提示", async () => {
    vi.spyOn(ElMessageBox, "confirm").mockResolvedValue("confirm" as never);
    const success = vi.spyOn(ElMessage, "success").mockImplementation(() => undefined as never);
    const warning = vi.spyOn(ElMessage, "warning").mockImplementation(() => undefined as never);
    const page = mountPage();
    await flushPromises();

    await vmApi(page).handleReextract(material);
    await flushPromises();
    expect(api.reextract).toHaveBeenCalledWith(5);
    expect(success).toHaveBeenCalled();

    // 与请求拦截器抛出的 HttpError 同构（携带 HTTP 状态码 code）
    api.reextract.mockRejectedValueOnce({ code: 409, message: "章节已被生成引用" });
    await vmApi(page).handleReextract(material);
    await flushPromises();
    expect(warning).toHaveBeenCalled();
    page.unmount();
  });

  it("打开上传 / 详情 / 编辑入口", async () => {
    const page = mountPage();
    await flushPromises();

    vmApi(page).openUpload();
    vmApi(page).openDetail(material);
    vmApi(page).openEdit(material);
    await flushPromises();

    const dialogs = page.findAllComponents({ name: "BidMaterialUploadDialog" });
    expect(dialogs.length).toBeGreaterThan(0);
    page.unmount();
  });

  it("详情弹窗请求分流对照预览时打开只读预览弹窗并带上素材", async () => {
    const page = mountPage();
    await flushPromises();

    const detailDialog = page.findComponent({ name: "BidMaterialDetailDialog" });
    detailDialog.vm.$emit("preview", material);
    await flushPromises();

    const previewDialog = page.findComponent({ name: "BidMaterialExtractionPreviewDialog" });
    expect(previewDialog.exists()).toBe(true);
    expect(previewDialog.props("modelValue")).toBe(true);
    expect(previewDialog.props("material")).toEqual(material);
    page.unmount();
  });
});


const KeepAliveHost = defineComponent({
  data: () => ({ visible: true }),
  template:
    '<button data-test="toggle" @click="visible = !visible">toggle</button><KeepAlive><component :is="pageComponent" v-if="visible" /></KeepAlive>',
  computed: {
    pageComponent: () => BidMaterialLibrary,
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
  BidMaterialUploadDialog: true,
  BidMaterialEditDialog: true,
  BidMaterialDetailDialog: true,
  BidMaterialExtractionPreviewDialog: true,
};


describe("标书素材库页面 — KeepAlive", () => {
  it("重新激活时刷新列表", async () => {
    const host = mount(KeepAliveHost, {
      global: {
        plugins: [i18n, router, createPinia()],
        directives: { loading: () => undefined },
        stubs: pageStubs,
      },
    });
    await flushPromises();
    expect(api.page).toHaveBeenCalledTimes(1);

    await host.get('[data-test="toggle"]').trigger("click");
    await flushPromises();
    await host.get('[data-test="toggle"]').trigger("click");
    await flushPromises();

    expect(api.page).toHaveBeenCalledTimes(2);
    host.unmount();
  });
});
