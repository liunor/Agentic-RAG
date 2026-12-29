/**
 * 商务文件页面冒烟测试
 *
 * 覆盖：组件名（KeepAlive 缓存键）、上传后空位表渲染、盖章位灰显不可编辑、
 * 写回成功触发下载、写回自检不通过展示差异详情（不下载）、投标主体档案保存走 PUT、
 * 以及「解析同步、不做轮询」的纪律。
 *
 * 页面依赖的接口全部 mock，不发真实请求；弹窗子组件打桩。
 */

import { flushPromises, mount } from "@vue/test-utils";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "vue-i18n";
import { createMemoryHistory, createRouter } from "vue-router";
import { createPinia } from "pinia";
import { ElMessage, ElMessageBox } from "element-plus";
import zh from "@/locales/langs/zh.json";
import FaWorkbench from "@/components/containers/fa-workbench/index.vue";
import type { BidPartDocDetail, BidPartDocOut } from "@/api/module_bid/types";
import type { BidPartProfileRow, BidPartSlotRow } from "@/views/module_bid/part/utils";

const api = vi.hoisted(() => ({
  upload: vi.fn(),
  page: vi.fn(),
  profile: vi.fn(),
  updateProfile: vi.fn(),
  detail: vi.fn(),
  remove: vi.fn(),
  reparse: vi.fn(),
  slots: vi.fn(),
  updateSlots: vi.fn(),
  fill: vi.fn(),
  download: vi.fn(),
}));

const projectApi = vi.hoisted(() => ({ page: vi.fn() }));

const { saveAs } = vi.hoisted(() => ({ saveAs: vi.fn() }));

vi.mock("@/api/module_bid/part", () => ({ default: api }));
vi.mock("@/api/module_bid/project", () => ({ default: projectApi }));
vi.mock("file-saver", () => ({ saveAs }));

type BidPartLibraryComponent = (typeof import("@/views/module_bid/part/index.vue"))["default"];

/** 页面暴露给测试的操作入口（<script setup> 内部状态在测试中通过 vm 访问） */
type PageApi = {
  selectedProjectId: number | null;
  rows: BidPartSlotRow[];
  handleProjectChange: (projectId: number | null) => Promise<void>;
  handleUploaded: (detail: BidPartDocDetail) => Promise<void>;
  handleReparse: (doc: BidPartDocOut) => Promise<void>;
  handleDelete: (doc: BidPartDocOut) => Promise<void>;
  handleFill: () => Promise<void>;
  openProfile: () => Promise<void>;
  handleSaveProfile: (rows: BidPartProfileRow[]) => Promise<void>;
};

let BidPartLibrary!: BidPartLibraryComponent;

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
    { path: "/bid/parts", component: { template: "<div />" } },
  ],
});

const doc: BidPartDocOut = {
  id: 7,
  project_id: 1,
  name: "投标函",
  filename: "投标函.docx",
  file_format: "docx",
  file_size: 2048,
  parse_status: "parsed",
  parse_error: null,
  slot_summary: { label: 1, seal: 1 },
  filled_at: null,
  status: 0,
};

/** 上传响应：后端同步解析后直接回传含 slots 的详情 */
const detail: BidPartDocDetail = {
  ...doc,
  slots: [
    {
      id: 11,
      doc_id: 7,
      kind: "label",
      locator: { p: 0 },
      anchor_text: "项目名称",
      context_text: "项目名称：某某信息化项目",
      value_source: "basic_info",
      value_key: "project_name",
      value_text: "某某信息化项目",
      status: "mapped",
    },
    {
      id: 12,
      doc_id: 7,
      kind: "seal",
      locator: { p: 1 },
      anchor_text: "盖章",
      context_text: "（此处加盖公章）",
      value_source: null,
      value_key: null,
      value_text: null,
      status: "unmapped",
    },
  ],
};

function pageResult(items: BidPartDocOut[] = [doc]) {
  return {
    data: {
      code: 200,
      msg: "ok",
      data: { items, total: items.length, page_no: 1, page_size: 10, has_next: false },
    },
  };
}

/** 组件在测试里需要真实渲染（工作区的具名插槽 + 徽章文案） */
const components = {
  FaWorkbench,
  FaStatusTag: {
    props: ["label", "type", "effect", "size"],
    template: "<span class='tag' :class=\"type\">{{ label }}</span>",
  },
  FaEmptyState: {
    props: ["title", "description", "icon"],
    template: "<div class='empty'><p class='empty-title'>{{ title }}</p><p class='empty-desc'>{{ description }}</p></div>",
  },
  FaSvgIcon: { template: "<i class='icon' />" },
};

const stubs = {
  BidPartUploadDialog: true,
  BidPartProfileDialog: true,
};

function mountPage() {
  return mount(BidPartLibrary, {
    global: {
      plugins: [i18n, router, createPinia()],
      directives: { loading: () => undefined },
      components,
      stubs,
    },
  });
}

function vmApi(wrapper: ReturnType<typeof mountPage>): PageApi {
  return wrapper.vm as unknown as PageApi;
}

/** 取出 VNode 树里的文本（写回差异详情用 VNode 承载，避免 HTML 注入） */
function vnodeText(node: unknown): string {
  if (typeof node === "string") return node;
  if (Array.isArray(node)) return node.map(vnodeText).join("");
  if (node && typeof node === "object") {
    const vnode = node as { children?: unknown };
    return vnodeText(vnode.children);
  }
  return "";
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
  BidPartLibrary = (await import("@/views/module_bid/part/index.vue")).default;
});

beforeEach(() => {
  vi.restoreAllMocks();
  api.upload.mockReset();
  api.page.mockReset();
  api.profile.mockReset();
  api.updateProfile.mockReset();
  api.detail.mockReset();
  api.remove.mockReset();
  api.reparse.mockReset();
  api.slots.mockReset();
  api.updateSlots.mockReset();
  api.fill.mockReset();
  api.download.mockReset();
  projectApi.page.mockReset();
  saveAs.mockReset();

  api.page.mockResolvedValue(pageResult());
  api.profile.mockResolvedValue({
    data: { code: 200, msg: "ok", data: { profile: { bidder_name: "某某科技有限公司" } } },
  });
  api.updateProfile.mockResolvedValue({
    data: { code: 200, msg: "ok", data: { profile: { bidder_name: "某某科技有限公司" } } },
  });
  api.detail.mockResolvedValue({ data: { code: 200, msg: "ok", data: detail } });
  api.updateSlots.mockResolvedValue({ data: { code: 200, msg: "ok", data: detail.slots } });
  api.reparse.mockResolvedValue({ data: { code: 200, msg: "ok", data: detail } });
  api.remove.mockResolvedValue({ data: { code: 200, msg: "ok", data: null } });
  api.fill.mockResolvedValue({
    data: {
      code: 200,
      msg: "ok",
      data: {
        filled_count: 1,
        skipped_count: 1,
        missed: [],
        check: { ok: true, parts_ok: true, structure_ok: true, diff_ok: true, details: [] },
      },
    },
  });
  api.download.mockResolvedValue({
    data: new Blob(["docx"]),
    headers: {
      "content-disposition":
        "attachment; filename=\"bid-part-7.docx\"; filename*=UTF-8''%E6%8A%95%E6%A0%87%E5%87%BD-7.docx",
    },
  });
  projectApi.page.mockResolvedValue({
    data: {
      code: 200,
      msg: "ok",
      data: {
        items: [{ id: 1, name: "某某信息化项目", status: 0 }],
        total: 1,
        page_no: 1,
        page_size: 100,
        has_next: false,
      },
    },
  });
});

describe("商务文件页面", () => {
  it("组件名与菜单 route_name 一致（KeepAlive 按组件名缓存）", () => {
    expect(BidPartLibrary.name).toBe("BidPartLibrary");
  });

  it("上传成功后用返回的详情刷新空位表（解析同步，无需再拉空位接口）", async () => {
    const page = mountPage();
    await flushPromises();

    await vmApi(page).handleUploaded(detail);
    await flushPromises();

    expect(api.slots).not.toHaveBeenCalled();
    const slotRows = page.findAll(".bid-part__row");
    expect(slotRows.length).toBe(2);
    expect(page.text()).toContain("项目名称");
    expect(page.text()).toContain("标签");
    expect(page.text()).toContain("已映射");
    expect(vmApi(page).rows.length).toBe(2);
    page.unmount();
  });

  it("盖章位灰显显示「线下盖章」且不提供值来源下拉", async () => {
    const page = mountPage();
    await flushPromises();

    await vmApi(page).handleUploaded(detail);
    await flushPromises();

    const sealRow = page.findAll(".bid-part__row")[1];
    expect(sealRow?.find(".bid-part__offline").text()).toBe("线下盖章");
    expect(sealRow?.findAll(".bid-part__source").length).toBe(0);
    // 非盖章位才有值来源下拉
    expect(page.findAll(".bid-part__source").length).toBe(1);
    page.unmount();
  });

  it("写回成功：先保存空位值再写回，随后触发 docx 下载", async () => {
    vi.spyOn(ElMessage, "success").mockImplementation(() => undefined as never);
    const page = mountPage();
    await flushPromises();

    await vmApi(page).handleUploaded(detail);
    await flushPromises();

    await vmApi(page).handleFill();
    await flushPromises();

    expect(api.updateSlots).toHaveBeenCalledTimes(1);
    const saved = api.updateSlots.mock.calls[0]?.[1] as { items: Array<{ id: number }> };
    // 盖章位不进保存请求（后端对盖章/签字位带值一律 422）
    expect(saved.items.map((item) => item.id)).toEqual([11]);
    expect(api.fill).toHaveBeenCalledWith(7);
    expect(api.download).toHaveBeenCalledWith(7);
    expect(saveAs).toHaveBeenCalledTimes(1);
    const saveAsMock = saveAs as unknown as ReturnType<typeof vi.fn>;
    expect(saveAsMock.mock.calls[0]?.[1]).toBe("投标函-7.docx");
    page.unmount();
  });

  it("写回自检不通过：展示差异详情且不下载", async () => {
    const alert = vi.spyOn(ElMessageBox, "alert").mockResolvedValue("confirm" as never);
    api.fill.mockResolvedValue({
      data: {
        code: 200,
        msg: "ok",
        data: {
          filled_count: 0,
          skipped_count: 0,
          missed: [],
          check: {
            ok: false,
            parts_ok: false,
            structure_ok: true,
            diff_ok: false,
            details: ["段落 1 结构不一致"],
          },
        },
      },
    });

    const page = mountPage();
    await flushPromises();

    await vmApi(page).handleUploaded(detail);
    await flushPromises();

    await vmApi(page).handleFill();
    await flushPromises();

    expect(alert).toHaveBeenCalledTimes(1);
    expect(vnodeText(alert.mock.calls[0]?.[0])).toContain("段落 1 结构不一致");
    expect(api.download).not.toHaveBeenCalled();
    expect(saveAs).not.toHaveBeenCalled();
    page.unmount();
  });

  it("投标主体档案：读取后保存走 PUT /profile", async () => {
    vi.spyOn(ElMessage, "success").mockImplementation(() => undefined as never);
    const page = mountPage();
    await flushPromises();

    vmApi(page).selectedProjectId = 1;
    await vmApi(page).openProfile();
    await flushPromises();
    expect(api.profile).toHaveBeenCalledWith(1);

    await vmApi(page).handleSaveProfile([{ key: "bidder_name", value: "某某科技有限公司" }]);
    await flushPromises();

    expect(api.updateProfile).toHaveBeenCalledWith(1, {
      profile: { bidder_name: "某某科技有限公司" },
    });
    page.unmount();
  });

  it("切换项目后按项目拉取格式件列表", async () => {
    const page = mountPage();
    await flushPromises();
    api.page.mockClear();

    await vmApi(page).handleProjectChange(1);
    await flushPromises();

    expect(api.page).toHaveBeenCalledWith(
      expect.objectContaining({ project_id: 1, page_no: 1, page_size: 50 })
    );
    page.unmount();
  });

  it("页面不注册定时器：解析是同步的，不做轮询", async () => {
    vi.useFakeTimers();
    try {
      const page = mountPage();
      await vi.advanceTimersByTimeAsync(0);

      expect(vi.getTimerCount()).toBe(0);
      page.unmount();
    } finally {
      vi.useRealTimers();
    }
  });
});
