import { mount } from "@vue/test-utils";
import { defineComponent } from "vue";
import { describe, expect, it } from "vitest";

import MetadataFieldsForm from "@/views/module_knowledge/material/components/MetadataFieldsForm.vue";

const SelectStub = defineComponent({
  props: ["modelValue", "multiple"],
  emits: ["update:modelValue"],
  methods: {
    selectNext() {
      const value = Array.isArray(this.modelValue) ? [...this.modelValue, "guide"] : "guide";
      this.$emit("update:modelValue", value);
    },
  },
  template: '<button class="metadata-select" @click="selectNext"><slot /></button>',
});

describe("MetadataFieldsForm", () => {
  it("renders only enabled fields applicable to the selected asset", () => {
    const wrapper = mount(MetadataFieldsForm, {
      props: {
        assetKind: "material",
        modelValue: {},
        fields: [
          {
            id: 1,
            field_code: "content_type",
            label: "内容类型",
            applies_to: "both",
            selection_mode: "multiple",
            required: false,
            filterable: true,
            is_enabled: true,
            options: [{ value: "policy", label: "规范", is_enabled: true }],
          },
          {
            id: 2,
            field_code: "qa_only",
            label: "QA 字段",
            applies_to: "qa",
            selection_mode: "single",
            required: false,
            filterable: true,
            is_enabled: true,
            options: [{ value: "x", label: "X", is_enabled: true }],
          },
          {
            id: 3,
            field_code: "disabled",
            label: "已停用字段",
            applies_to: "both",
            selection_mode: "single",
            required: false,
            filterable: true,
            is_enabled: false,
            options: [],
          },
        ],
      },
      global: {
        stubs: {
          ElForm: { template: "<form><slot /></form>" },
          ElFormItem: { props: ["label"], template: "<label>{{ label }}<slot /></label>" },
          ElSelect: SelectStub,
          ElOption: true,
        },
      },
    });

    expect(wrapper.text()).toContain("内容类型");
    expect(wrapper.text()).not.toContain("QA 字段");
    expect(wrapper.text()).not.toContain("已停用字段");
  });

  it("emits single and multiple selections as string arrays", async () => {
    const wrapper = mount(MetadataFieldsForm, {
      props: {
        assetKind: "material",
        modelValue: { content_type: ["policy"], audience: [] },
        fields: [
          {
            id: 1,
            field_code: "content_type",
            label: "内容类型",
            applies_to: "both",
            selection_mode: "single",
            required: false,
            filterable: true,
            is_enabled: true,
            options: [{ value: "policy", label: "规范", is_enabled: true }],
          },
          {
            id: 2,
            field_code: "audience",
            label: "受众",
            applies_to: "both",
            selection_mode: "multiple",
            required: false,
            filterable: true,
            is_enabled: true,
            options: [{ value: "staff", label: "员工", is_enabled: true }],
          },
        ],
      },
      global: {
        stubs: {
          ElForm: { template: "<form><slot /></form>" },
          ElFormItem: { template: "<label><slot /></label>" },
          ElSelect: SelectStub,
          ElOption: true,
        },
      },
    });

    const selects = wrapper.findAll(".metadata-select");
    await selects[0]!.trigger("click");
    expect(wrapper.emitted("update:modelValue")?.[0]).toEqual([{ content_type: ["guide"], audience: [] }]);
    await selects[1]!.trigger("click");
    expect(wrapper.emitted("update:modelValue")?.[1]).toEqual([{ content_type: ["policy"], audience: ["guide"] }]);
  });
});
