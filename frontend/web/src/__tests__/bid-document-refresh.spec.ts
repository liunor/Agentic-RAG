import { defineComponent, h, KeepAlive, ref } from "vue";
import { mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import BidDocumentPanel from "@/views/module_bid/components/BidDocumentPanel.vue";
import BidTenderAPI from "@/api/module_bid/tender";
import type { BidTenderDocumentOut } from "@/api/module_bid/types";

vi.mock("@/api/module_bid/tender", () => ({
  default: {
    page: vi.fn(),
    remove: vi.fn(),
    upload: vi.fn(),
  },
}));

vi.mock("vue-i18n", () => ({
  useI18n: () => ({ t: (key: string) => key }),
}));

const uploadedDocument: BidTenderDocumentOut = {
  id: 18,
  project_id: 42,
  filename: "招标文件.docx",
  file_format: "docx",
  file_size: 1024,
  content_hash: "a".repeat(64),
  parse_status: "pending",
  status: 0,
};

const UploadDialogStub = defineComponent({
  emits: ["uploaded"],
  setup(_props, { emit }) {
    return () => h("button", { onClick: () => emit("uploaded", uploadedDocument) }, "模拟上传成功");
  },
});

const ButtonStub = defineComponent({
  emits: ["click"],
  setup(_props, { emit, slots }) {
    return () => h("button", { onClick: () => emit("click") }, slots.default?.());
  },
});

const ActionButtonStub = defineComponent({
  props: { disabled: { type: Boolean, default: false } },
  emits: ["click"],
  setup(props, { emit, slots }) {
    return () => h("button", { disabled: props.disabled, onClick: () => emit("click") }, slots.default?.());
  },
});

/** 记录 v-loading 的绑定值：删除在途时面板进入遮罩态。 */
const createLoadingStub = () => {
  const values: unknown[] = [];
  return {
    values,
    directive: {
      mounted: (_el: Element, binding: { value: unknown }) => { values.push(binding.value); },
      updated: (_el: Element, binding: { value: unknown }) => { values.push(binding.value); },
    },
  };
};

/** 用 KeepAlive 包裹文档面板，覆盖页面重新激活（onActivated）路径。 */
const PanelKeepAliveHost = defineComponent({
  components: { BidDocumentPanel },
  setup() {
    const visible = ref(true);
    return { visible };
  },
  render() {
    return h(KeepAlive, null, {
      default: () => (this.visible ? h(BidDocumentPanel, { projectId: 42 }) : null),
    });
  },
});

describe("BidDocumentPanel upload refresh", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(BidTenderAPI.page).mockResolvedValue({
      data: { data: { items: [], has_next: false } },
    } as never);
  });

  afterEach(() => document.body.innerHTML = "");

  it("shows the uploaded document from the successful upload response", async () => {
    const wrapper = mount(BidDocumentPanel, {
      props: { projectId: 42 },
      global: {
        stubs: {
          BidDocumentUploadDialog: UploadDialogStub,
          ElButton: ButtonStub,
          ElIcon: true,
          FaSvgIcon: true,
          FaStatusTag: true,
          FaEmptyState: true,
          BidActionButton: true,
        },
        directives: { hasPerm: () => undefined, loading: () => undefined },
        mocks: { $t: (key: string) => key },
      },
    });

    wrapper.findComponent(UploadDialogStub).vm.$emit("uploaded", uploadedDocument);
    await vi.waitFor(() => expect(wrapper.text()).toContain(uploadedDocument.filename));

    expect(wrapper.emitted("uploaded")).toEqual([[uploadedDocument.id]]);
    wrapper.unmount();
  });
});

describe("BidDocumentPanel delete refresh", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(BidTenderAPI.page).mockResolvedValue({
      data: { data: { items: [], has_next: false } },
    } as never);
    (globalThis as Record<string, unknown>).ElMessageBox = {
      confirm: vi.fn().mockResolvedValue("confirm"),
    };
    (globalThis as Record<string, unknown>).ElMessage = { error: vi.fn() };
  });

  afterEach(() => {
    document.body.innerHTML = "";
    delete (globalThis as Record<string, unknown>).ElMessageBox;
    delete (globalThis as Record<string, unknown>).ElMessage;
  });

  it("removes the document from the panel after delete and emits changed", async () => {
    const documentRow: BidTenderDocumentOut = { ...uploadedDocument };
    vi.mocked(BidTenderAPI.page)
      .mockResolvedValueOnce({
        data: { data: { items: [documentRow], has_next: false } },
      } as never)
      .mockResolvedValue({ data: { data: { items: [], has_next: false } } } as never);
    vi.mocked(BidTenderAPI.remove).mockResolvedValue({
      data: { code: 200, msg: "ok", data: null },
    } as never);

    const wrapper = mount(BidDocumentPanel, {
      props: { projectId: 42 },
      global: {
        stubs: {
          BidDocumentUploadDialog: true,
          BidActionButton: ActionButtonStub,
          ElButton: ButtonStub,
          ElIcon: true,
          FaSvgIcon: true,
          FaStatusTag: true,
          FaEmptyState: true,
        },
        directives: { hasPerm: () => undefined, loading: () => undefined },
        mocks: { $t: (key: string) => key },
      },
    });

    await vi.waitFor(() => expect(wrapper.text()).toContain(documentRow.filename));

    await wrapper.findComponent(ActionButtonStub).trigger("click");
    await vi.waitFor(() => expect(wrapper.text()).not.toContain(documentRow.filename));

    expect(BidTenderAPI.remove).toHaveBeenCalledWith(documentRow.id);
    expect(wrapper.emitted("changed")).toHaveLength(1);
    wrapper.unmount();
  });
});

describe("BidDocumentPanel lifecycle refresh", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(BidTenderAPI.page).mockResolvedValue({
      data: { data: { items: [], has_next: false } },
    } as never);
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("reloads the document list when the page is activated again", async () => {
    const wrapper = mount(PanelKeepAliveHost, {
      global: {
        stubs: {
          BidDocumentUploadDialog: true,
          BidActionButton: ActionButtonStub,
          ElButton: ButtonStub,
          ElIcon: true,
          FaSvgIcon: true,
          FaStatusTag: true,
          FaEmptyState: true,
        },
        directives: { hasPerm: () => undefined, loading: () => undefined },
        mocks: { $t: (key: string) => key },
      },
    });
    await vi.waitFor(() => expect(BidTenderAPI.page).toHaveBeenCalled());
    const callsBefore = vi.mocked(BidTenderAPI.page).mock.calls.length;

    // 切走再切回：页面重新激活时必须重新拉取文件列表与解析状态。
    wrapper.vm.visible = false;
    await wrapper.vm.$nextTick();
    wrapper.vm.visible = true;
    await wrapper.vm.$nextTick();

    await vi.waitFor(() => expect(vi.mocked(BidTenderAPI.page).mock.calls.length).toBeGreaterThan(callsBefore));
    wrapper.unmount();
  });

  it("shows the delete mask and disables the delete action while deleting", async () => {
    const documentRow: BidTenderDocumentOut = { ...uploadedDocument };
    vi.mocked(BidTenderAPI.page).mockResolvedValue({
      data: { data: { items: [documentRow], has_next: false } },
    } as never);
    type RemoveResult = Awaited<ReturnType<typeof BidTenderAPI.remove>>;
    let resolveRemove!: (result: RemoveResult) => void;
    vi.mocked(BidTenderAPI.remove).mockImplementation(() => new Promise<RemoveResult>((resolve) => { resolveRemove = resolve; }));
    (globalThis as Record<string, unknown>).ElMessageBox = {
      confirm: vi.fn().mockResolvedValue("confirm"),
    };
    (globalThis as Record<string, unknown>).ElMessage = { error: vi.fn() };
    const loading = createLoadingStub();

    const wrapper = mount(BidDocumentPanel, {
      props: { projectId: 42 },
      global: {
        stubs: {
          BidDocumentUploadDialog: true,
          BidActionButton: ActionButtonStub,
          ElButton: ButtonStub,
          ElIcon: true,
          FaSvgIcon: true,
          FaStatusTag: true,
          FaEmptyState: true,
        },
        directives: { hasPerm: () => undefined, loading: loading.directive },
        mocks: { $t: (key: string) => key },
      },
    });
    await vi.waitFor(() => expect(wrapper.text()).toContain(documentRow.filename));
    expect(loading.values.at(-1)).toBe(false);
    expect(wrapper.get(".bid-document-toolbar").attributes("element-loading-text")).toBe("common.bid.deletingDocument");

    await wrapper.findComponent(ActionButtonStub).trigger("click");
    // 删除在途：面板进入遮罩态，删除按钮不再可点。
    await vi.waitFor(() => expect(loading.values.at(-1)).toBe(true));
    expect(wrapper.findComponent(ActionButtonStub).props("disabled")).toBe(true);

    resolveRemove({ data: { code: 200, msg: "ok", data: null } } as never);
    await vi.waitFor(() => expect(loading.values.at(-1)).toBe(false));
    expect(wrapper.findComponent(ActionButtonStub).props("disabled")).toBe(false);

    delete (globalThis as Record<string, unknown>).ElMessageBox;
    delete (globalThis as Record<string, unknown>).ElMessage;
    wrapper.unmount();
  });
});
