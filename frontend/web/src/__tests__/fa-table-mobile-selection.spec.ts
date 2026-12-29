import { mount } from "@vue/test-utils";
import { createPinia } from "pinia";
import { createI18n } from "vue-i18n";
import { createMemoryHistory, createRouter } from "vue-router";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { defineComponent } from "vue";

let FaTable: ReturnType<typeof defineComponent>;

beforeAll(async () => {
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
  FaTable = (await import("@/components/tables/fa-table/index.vue")).default;
}, 30_000);

const i18n = createI18n({
  legacy: false,
  locale: "zh",
  messages: { zh: { common: { noData: "暂无数据", selectAll: "全选" } } },
});
const router = createRouter({
  history: createMemoryHistory(),
  routes: [{ path: "/", component: { template: "<div />" } }],
});

const CheckboxStub = defineComponent({
  props: { modelValue: { type: Boolean, default: false } },
  emits: ["change"],
  template: '<button class="checkbox-stub" @click="$emit(\'change\', !modelValue)">{{ modelValue }}</button>',
});

function mountResponsiveTable() {
  return mount(FaTable, {
    props: {
      mobileCards: true,
      data: [
        { id: 4, asset_type: "material", title: "文档" },
        { id: 4, asset_type: "qa", title: "问答" },
      ],
      columns: [
        { type: "selection", width: 48 },
        { prop: "title", label: "标题" },
      ],
      showTableHeader: false,
    },
    global: {
      plugins: [i18n, createPinia(), router],
      directives: { loading: {} },
      stubs: {
        FaEmptyState: true,
        ElButton: true,
        ElCheckbox: CheckboxStub,
        ElSkeleton: true,
        ElSkeletonItem: true,
        ElTable: { template: '<div class="desktop-table"><slot name="empty" /></div>' },
        ElTableColumn: true,
        FaPagination: true,
        VueDraggable: { template: "<div><slot /></div>" },
      },
    },
  });
}

describe("FaTable responsive selection", () => {
  it("clears typed-row selection when switching between mobile cards and table", async () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 900 });
    const wrapper = mountResponsiveTable();
    const firstRowCheckbox = wrapper.findAll(".checkbox-stub")[1];
    expect(firstRowCheckbox).toBeDefined();
    if (!firstRowCheckbox) throw new Error("Expected the first row selection control");
    await firstRowCheckbox.trigger("click");
    expect(wrapper.emitted("selection-change")?.at(-1)).toEqual([
      [{ id: 4, asset_type: "material", title: "文档" }],
    ]);

    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1200 });
    window.dispatchEvent(new Event("resize"));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(wrapper.emitted("selection-change")?.at(-1)).toEqual([[]]);

    wrapper.unmount();
  });
});
