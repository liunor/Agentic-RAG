<template>
  <ElDialog
    v-model="visible"
    title="自定义字段配置"
    width="min(920px, calc(100vw - 32px))"
    append-to-body
    destroy-on-close
    @closed="resetEditor"
  >
    <div class="manager-toolbar">
      <span class="manager-scope">{{ baseName }}</span>
      <ElButton type="primary" @click="openCreate">新增字段</ElButton>
    </div>
    <ElTable v-loading="loading" :data="fields" row-key="id" empty-text="尚未配置元数据字段">
      <ElTableColumn prop="label" label="显示名称" min-width="140" />
      <ElTableColumn prop="field_code" label="字段代码" min-width="150">
        <template #default="{ row }"><code>{{ row.field_code }}</code></template>
      </ElTableColumn>
      <ElTableColumn label="适用资产" width="120">
        <template #default="{ row }">{{ scopeLabel(row.applies_to) }}</template>
      </ElTableColumn>
      <ElTableColumn label="选择方式" width="105">
        <template #default="{ row }">{{ row.selection_mode === "single" ? "单选" : "多选" }}</template>
      </ElTableColumn>
      <ElTableColumn label="筛选" width="85" align="center">
        <template #default="{ row }">{{ row.filterable ? "启用" : "关闭" }}</template>
      </ElTableColumn>
      <ElTableColumn label="状态" width="85" align="center">
        <template #default="{ row }">
          <ElTag size="small" :type="row.is_enabled ? 'success' : 'info'" effect="plain">
            {{ row.is_enabled ? "启用" : "停用" }}
          </ElTag>
        </template>
      </ElTableColumn>
      <ElTableColumn label="选项" min-width="200" show-overflow-tooltip>
        <template #default="{ row }">
          {{ optionLabels(row as KnowledgeMetadataField) }}
        </template>
      </ElTableColumn>
      <ElTableColumn label="操作" width="130" fixed="right">
        <template #default="{ row }">
          <ElButton text type="primary" @click="openEdit(row as KnowledgeMetadataField)">编辑</ElButton>
          <ElButton v-if="row.is_enabled" text type="danger" @click="disableField(row as KnowledgeMetadataField)">停用</ElButton>
          <ElButton v-if="!row.is_enabled" text type="success" @click="enableField(row as KnowledgeMetadataField)">启用</ElButton>
        </template>
      </ElTableColumn>
    </ElTable>
    <template #footer>
      <ElButton @click="visible = false">关闭</ElButton>
    </template>
  </ElDialog>

  <ElDialog
    v-model="editorVisible"
    :title="editingId ? '编辑字段' : '新增字段'"
    width="min(640px, calc(100vw - 32px))"
    append-to-body
    destroy-on-close
  >
    <ElForm label-position="top">
      <div class="field-grid">
        <ElFormItem label="字段代码" required>
          <ElInput v-model="form.field_code" :disabled="!!editingId" maxlength="48" placeholder="例如 content_type" />
        </ElFormItem>
        <ElFormItem label="显示名称" required>
          <ElInput v-model="form.label" maxlength="128" placeholder="例如 内容类型" />
        </ElFormItem>
        <ElFormItem label="适用资产">
          <ElSelect v-model="form.applies_to" :disabled="!!editingId" class="w-full">
            <ElOption label="材料与 QA" value="both" />
            <ElOption label="仅材料" value="material" />
            <ElOption label="仅 QA" value="qa" />
          </ElSelect>
        </ElFormItem>
        <ElFormItem label="选择方式">
          <ElRadioGroup v-model="form.selection_mode" :disabled="!!editingId">
            <ElRadio value="single">单选</ElRadio>
            <ElRadio value="multiple">多选</ElRadio>
          </ElRadioGroup>
        </ElFormItem>
      </div>
      <div class="field-toggles">
        <ElCheckbox v-model="form.required">录入时必填</ElCheckbox>
        <ElCheckbox v-model="form.filterable" :disabled="!!editingId">允许检索筛选</ElCheckbox>
      </div>
      <ElFormItem label="选项" required>
        <div class="options-list">
          <div v-for="(option, index) in options" :key="index" class="option-row">
            <ElInput v-model="option.value" maxlength="64" placeholder="稳定代码，如 policy" />
            <ElInput v-model="option.label" maxlength="128" placeholder="显示名称，如 制度规范" />
            <ElCheckbox v-model="option.is_enabled" aria-label="启用此选项" />
            <ElButton text type="danger" aria-label="删除选项" @click="removeOption(index)">
              <FaSvgIcon icon="ri:delete-bin-line" />
            </ElButton>
          </div>
          <ElButton text type="primary" @click="addOption">
            <FaSvgIcon icon="ri:add-line" class="mr-1" />添加选项
          </ElButton>
        </div>
      </ElFormItem>
      <ElAlert
        type="info"
        :closable="false"
        title="字段代码创建后固定；已被资产使用的选项会保留并可停用。"
      />
    </ElForm>
    <template #footer>
      <ElButton @click="editorVisible = false">取消</ElButton>
      <ElButton type="primary" :loading="saving" @click="saveField">保存</ElButton>
    </template>
  </ElDialog>
</template>

<script setup lang="ts">
import { ElMessage, ElMessageBox } from "element-plus";
import MetadataAPI, {
  type KnowledgeMetadataField,
  type KnowledgeMetadataFieldCreate,
  type KnowledgeMetadataOptionInput,
} from "@/api/module_knowledge/metadata";

interface EditableOption {
  value: string;
  label: string;
  is_enabled: boolean;
  sort_order: number;
}

const props = defineProps<{
  modelValue: boolean;
  kbId: number;
  baseName: string;
}>();
const emit = defineEmits<{
  "update:modelValue": [value: boolean];
  changed: [];
}>();

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit("update:modelValue", value),
});
const fields = ref<KnowledgeMetadataField[]>([]);
const loading = ref(false);
const saving = ref(false);
const editorVisible = ref(false);
const editingId = ref<number>();
const options = ref<EditableOption[]>([]);
const form = reactive<{
  field_code: string;
  label: string;
  applies_to: "material" | "qa" | "both";
  selection_mode: "single" | "multiple";
  required: boolean;
  filterable: boolean;
  is_enabled: boolean;
  sort_order: number;
}>({
  field_code: "",
  label: "",
  applies_to: "both",
  selection_mode: "multiple",
  required: false,
  filterable: true,
  is_enabled: true,
  sort_order: 0,
});

watch(
  () => [visible.value, props.kbId] as const,
  ([open, kbId]) => {
    if (open && kbId > 0) void loadFields();
  },
  { immediate: true }
);

async function loadFields() {
  loading.value = true;
  try {
    const { data } = await MetadataAPI.fields(props.kbId);
    fields.value = data.data ?? [];
  } finally {
    loading.value = false;
  }
}

function scopeLabel(scope: KnowledgeMetadataField["applies_to"]) {
  if (scope === "material") return "材料";
  if (scope === "qa") return "QA";
  return "材料、QA";
}

function optionLabels(field: KnowledgeMetadataField): string {
  return field.options.map((option) => option.label).join("、");
}

function resetForm() {
  Object.assign(form, {
    field_code: "",
    label: "",
    applies_to: "both",
    selection_mode: "multiple",
    required: false,
    filterable: true,
    is_enabled: true,
    sort_order: fields.value.length,
  });
  editingId.value = undefined;
  options.value = [{ value: "", label: "", is_enabled: true, sort_order: 0 }];
}

function resetEditor() {
  editorVisible.value = false;
}

function openCreate() {
  resetForm();
  editorVisible.value = true;
}

function openEdit(field: KnowledgeMetadataField) {
  editingId.value = field.id;
  Object.assign(form, {
    field_code: field.field_code,
    label: field.label,
    applies_to: field.applies_to,
    selection_mode: field.selection_mode,
    required: field.required,
    filterable: field.filterable,
    is_enabled: field.is_enabled,
    sort_order: field.sort_order,
  });
  options.value = field.options.map((option) => ({
    value: option.value,
    label: option.label,
    is_enabled: option.is_enabled,
    sort_order: option.sort_order,
  }));
  editorVisible.value = true;
}

function addOption() {
  options.value.push({ value: "", label: "", is_enabled: true, sort_order: options.value.length });
}

function removeOption(index: number) {
  options.value.splice(index, 1);
}

function normalizedOptions(): KnowledgeMetadataOptionInput[] | null {
  const cleaned = options.value
    .map((option, index) => ({ ...option, value: option.value.trim(), label: option.label.trim(), sort_order: index }))
    .filter((option) => option.value || option.label);
  if (!cleaned.length || cleaned.some((option) => !option.value || !option.label)) return null;
  if (new Set(cleaned.map((option) => option.value)).size !== cleaned.length) return null;
  return cleaned;
}

async function saveField() {
  if (!form.label.trim()) {
    ElMessage.warning("请输入字段显示名称");
    return;
  }
  if (!editingId.value && !form.field_code.trim()) {
    ElMessage.warning("请输入字段代码");
    return;
  }
  const nextOptions = normalizedOptions();
  if (!nextOptions) {
    ElMessage.warning("请填写至少一个有效且不重复的选项");
    return;
  }
  saving.value = true;
  try {
    if (editingId.value) {
      await MetadataAPI.updateField(editingId.value, {
        label: form.label.trim(),
        required: form.required,
        is_enabled: form.is_enabled,
        sort_order: form.sort_order,
        options: nextOptions,
      });
    } else {
      const body: KnowledgeMetadataFieldCreate = {
        kb_id: props.kbId,
        ...form,
        field_code: form.field_code.trim(),
        label: form.label.trim(),
        options: nextOptions,
      };
      await MetadataAPI.createField(body);
    }
    editorVisible.value = false;
    await loadFields();
    emit("changed");
    ElMessage.success("字段配置已保存");
  } finally {
    saving.value = false;
  }
}

async function disableField(field: KnowledgeMetadataField) {
  try {
    await ElMessageBox.confirm(
      `停用“${field.label}”后不能继续录入或筛选该字段，历史值会保留。`,
      "停用字段",
      { type: "warning", confirmButtonText: "停用", cancelButtonText: "取消" }
    );
  } catch {
    return;
  }
  await MetadataAPI.disableField(field.id);
  await loadFields();
  emit("changed");
}

async function enableField(field: KnowledgeMetadataField) {
  await MetadataAPI.updateField(field.id, { is_enabled: true });
  await loadFields();
  emit("changed");
}
</script>

<style scoped>
.manager-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
}

.manager-scope {
  color: var(--el-text-color-secondary);
  font-size: 13px;
}

.field-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0 16px;
}

.field-toggles {
  display: flex;
  flex-wrap: wrap;
  gap: 18px;
  margin-bottom: 18px;
}

.options-list {
  display: grid;
  gap: 8px;
  width: 100%;
}

.option-row {
  display: grid;
  grid-template-columns: minmax(100px, 0.8fr) minmax(140px, 1.2fr) 48px 32px;
  align-items: center;
  gap: 8px;
}

@media (max-width: 640px) {
  .field-grid {
    grid-template-columns: minmax(0, 1fr);
  }

  .option-row {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr) 32px 28px;
  }
}
</style>
