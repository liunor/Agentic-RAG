<template>
  <section class="classification-form" aria-label="类型/标签">
    <ElForm label-position="top">
      <ElFormItem label="内容类型">
        <ElSelect
          :model-value="contentType ?? ''"
          clearable
          filterable
          placeholder="请选择内容类型"
          class="w-full"
          @update:model-value="emit('update:contentType', $event || null)"
        >
          <ElOption v-for="option in optionsFor(typeOptions, contentType)" :key="option.value" :label="option.label" :value="option.value" :disabled="option.disabled" />
        </ElSelect>
      </ElFormItem>
      <ElFormItem label="知识标签">
        <ElSelect
          :model-value="tags"
          multiple
          filterable
          clearable
          collapse-tags
          collapse-tags-tooltip
          placeholder="请选择知识标签"
          class="w-full"
          @update:model-value="emit('update:tags', $event ?? [])"
        >
          <ElOption v-for="option in optionsFor(tagOptions, tags)" :key="option.value" :label="option.label" :value="option.value" :disabled="option.disabled" />
        </ElSelect>
      </ElFormItem>
    </ElForm>
    <p v-if="!hasChoices" class="classification-form__empty">
      请先在系统管理→字典管理维护知识内容类型/知识标签
    </p>
  </section>
</template>

<script setup lang="ts">
export interface ClassificationOption {
  value: string;
  label: string;
  disabled?: boolean;
}

const props = defineProps<{
  contentType: string | null;
  tags: string[];
  typeOptions: ClassificationOption[];
  tagOptions: ClassificationOption[];
}>();

const emit = defineEmits<{
  "update:contentType": [value: string | null];
  "update:tags": [value: string[]];
}>();

const hasChoices = computed(() => props.typeOptions.some((item) => !item.disabled) || props.tagOptions.some((item) => !item.disabled));

function optionsFor(options: ClassificationOption[], current: string | string[] | null) {
  const selected = new Set(Array.isArray(current) ? current : current ? [current] : []);
  const result = options.map((option) => ({ ...option, disabled: Boolean(option.disabled) }));
  const known = new Set(result.map((option) => option.value));
  for (const value of selected) {
    if (!known.has(value)) result.push({ value, label: value, disabled: true });
  }
  return result;
}
</script>

<style scoped>
.classification-form {
  margin-block: var(--fa-space-3);
}

.classification-form :deep(.el-form) {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--fa-space-4);
}

.classification-form :deep(.el-form-item) {
  min-width: 0;
  margin-bottom: 0;
}

.classification-form__empty {
  margin: var(--fa-space-2) 0 0;
  font-size: var(--fa-font-sm);
  color: var(--el-text-color-secondary);
}

@media (width <= 640px) {
  .classification-form :deep(.el-form) {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
