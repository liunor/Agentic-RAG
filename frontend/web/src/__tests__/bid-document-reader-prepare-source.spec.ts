import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { createI18n } from "vue-i18n";
import BidRequirementAPI from "@/api/module_bid/requirement";
import BidDocumentReader from "@/views/module_bid/components/BidDocumentReader.vue";

vi.mock("@/api/module_bid/requirement", () => ({
  default: {
    latestSnapshot: vi.fn(),
    prepareSource: vi.fn(),
    documentNodes: vi.fn(),
    markers: vi.fn(),
    workbenchItems: vi.fn(),
  },
}));

const mountReader = () => mount(BidDocumentReader, {
  props: { projectId: 42 },
  global: {
    stubs: {
      FaDialog: { template: "<div><slot /></div>" },
      FaEmptyState: { template: "<div class='empty-state'><slot /></div>" },
      ElCard: { template: "<div><slot /></div>" },
      ElButton: { template: "<button><slot /></button>" },
      ElIcon: { template: "<i><slot /></i>" },
      ElDialog: true,
      ElForm: true,
      ElFormItem: true,
      ElInput: true,
      ElOption: true,
      ElSelect: true,
      FaSvgIcon: true,
    },
    directives: { hasPerm: {} },
    plugins: [createI18n({ legacy: false, locale: "zh", messages: { zh: {} } })],
  },
});

describe("BidDocumentReader prepare source", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(BidRequirementAPI.latestSnapshot).mockResolvedValue({ data: { data: { snapshot_id: null } } } as never);
    vi.mocked(BidRequirementAPI.documentNodes).mockResolvedValue({ data: { data: { snapshot_id: 9, nodes: [] } } } as never);
    vi.mocked(BidRequirementAPI.markers).mockResolvedValue({ data: { data: { markers: [] } } } as never);
    vi.mocked(BidRequirementAPI.workbenchItems).mockResolvedValue({ data: { data: [] } } as never);
  });

  afterEach(() => document.body.innerHTML = "");

  it("prepares and loads source structure without invoking an analysis run", async () => {
    vi.mocked(BidRequirementAPI.prepareSource).mockResolvedValue({ data: { data: { snapshot_id: 9 } } } as never);
    const wrapper = mountReader();
    await vi.waitFor(() => expect(wrapper.find(".empty-state").exists()).toBe(true));
    await wrapper.get(".empty-state button").trigger("click");
    await vi.waitFor(() => expect(BidRequirementAPI.documentNodes).toHaveBeenCalledWith(9));
    expect(BidRequirementAPI.prepareSource).toHaveBeenCalledWith(42);
    expect(BidRequirementAPI.latestSnapshot).toHaveBeenCalledTimes(1);
    wrapper.unmount();
  });

  it("shows a preparation failure and lets the user retry", async () => {
    vi.mocked(BidRequirementAPI.prepareSource)
      .mockRejectedValueOnce(new Error("本地解析失败"))
      .mockResolvedValueOnce({ data: { data: { snapshot_id: 9 } } } as never);
    const wrapper = mountReader();
    await vi.waitFor(() => expect(wrapper.find(".empty-state").exists()).toBe(true));
    await wrapper.get(".empty-state button").trigger("click");
    await vi.waitFor(() => expect(wrapper.text()).toContain("本地解析失败"));
    await wrapper.get(".empty-state button").trigger("click");
    await vi.waitFor(() => expect(BidRequirementAPI.documentNodes).toHaveBeenCalledWith(9));
    expect(BidRequirementAPI.prepareSource).toHaveBeenCalledTimes(2);
    wrapper.unmount();
  });
});
