<template>
  <ElForm label-position="top" class="metadata-fields-form">
    <ElFormItem
      v-for="field in visibleFields"
      :key="field.id"
      :label="field.label"
      :required="field.required"
    >
      <ElSelect
        v-if="field.selection_mode === 'single'"
        :model-value="singleValue(field)"
        :aria-label="field.label"
        :placeholder="`请选择${field.label}`"
        clearable
        class="metadata-field-control"
        @update:model-value="(value) => updateSingle(field, value)"
      >
        <ElOption
          v-for="option in optionsFor(field)"
          :key="option.value"
          :label="option.label"
          :value="option.value"
          :disabled="option.disabled"
        />
      </ElSelect>
      <ElSelect
        v-else
        :model-value="props.modelValue[field.field_code] ?? []"
        :aria-label="field.label"
        :placeholder="`请选择${field.label}`"
        multiple
        clearable
        collapse-tags
        collapse-tags-tooltip
        class="metadata-field-control"
        @update:model-value="(value) => updateMultiple(field, value)"
      >
        <ElOption
          v-for="option in optionsFor(field)"
          :key="option.value"
          :label="option.label"
          :value="option.value"
          :disabled="option.disabled"
        />
      </ElSelect>
    </ElFormItem>
  </ElForm>
</template>

<script setup lang="ts">
interface MetadataOption {
  value: string;
  label: string;
  is_enabled: boolean;
}

interface MetadataField {
  id: number | string;
  field_code: string;
  label: string;
  applies_to: "material" | "qa" | "both";
  selection_mode: "single" | "multiple";
  required: boolean;
  filterable: boolean;
  is_enabled: boolean;
  options: MetadataOption[];
}

const props = defineProps<{
  fields: MetadataField[];
  assetKind: "material" | "qa";
  modelValue: Record<string, string[]>;
  filterMode?: boolean;
}>();

const emit = defineEmits<{
  "update:modelValue": [value: Record<string, string[]>];
}>();

const visibleFields = computed(() =>
  props.fields.filter(
    (field) =>
      field.is_enabled &&
      (!props.filterMode || field.filterable) &&
      (props.filterMode || field.applies_to === "both" || field.applies_to === props.assetKind)
  )
);

function optionsFor(field: MetadataField): Array<MetadataOption & { disabled: boolean }> {
  const options = field.options.map((option) => ({
    ...option,
    disabled: !option.is_enabled,
  }));
  const knownValues = new Set(options.map((option) => option.value));
  const storedValues = props.modelValue[field.field_code] ?? [];

  for (const value of storedValues) {
    if (!knownValues.has(value)) {
       options.push({ value, label: value, is_enabled: false, disabled: true });
    }
  }

  return options;
}

function singleValue(field: MetadataField): string {
  return props.modelValue[field.field_code]?.[0] ?? "";
}

function updateSingle(field: MetadataField, value: string | undefined) {
  updateField(field, value ? [value] : []);
}

function updateMultiple(field: MetadataField, value: string[] | undefined) {
  updateField(field, value ?? []);
}

function updateField(field: MetadataField, value: string[]) {
  const next = { ...props.modelValue };
  if (value.length) next[field.field_code] = value;
  else delete next[field.field_code];
  emit("update:modelValue", next);
}
</script>

<style scoped>
.metadata-fields-form :deep(.el-form-item) {
  margin-bottom: var(--fa-space-3);
}

.metadata-fields-form :deep(.el-form-item:last-child) {
  margin-bottom: 0;
}

.metadata-field-control {
  width: 100%;
}
</style>
