<!-- 技术方案素材详情：基本信息 + 进入唯一的分流预览/确认流程 -->
<template>
  <FaDialog
    v-model="visible"
    :title="t('common.bid.material.detailTitle')"
    size="lg"
    @close="handleClose"
  >
    <FaDescriptions
      :column="2"
      :data="detailData"
      :items="detailItems"
      label-width="110px"
      max-height="70vh"
    >
      <template #file_size="{ value }">
        <span>{{ formatFileSize(value as number, t) }}</span>
      </template>
      <template #extract_status="{ value }">
        <FaStatusTag :type="extractStatusType(value as string)" :label="extractStatusLabel(value as string)" />
      </template>
      <template #status="{ value }">
        <FaStatusTag :type="value === 1 ? 'info' : 'success'" :label="materialStatusLabel(value as number)" />
      </template>
      <template #parsed_at="{ value }">
        <span>{{ formatDateTime(value as string) }}</span>
      </template>
    </FaDescriptions>

    <template #footer>
      <ElButton @click="visible = false">{{ t("common.cancel") }}</ElButton>
      <ElButton @click="handlePreview">
        <FaSvgIcon icon="ri:split-cells-vertical" class="mr-2" />
        {{ t("common.bid.material.previewEntry") }}
      </ElButton>
    </template>
  </FaDialog>
</template>

<script setup lang="ts">
import { useI18n } from "vue-i18n";
import FaDialog from "@/components/modal/fa-dialog/index.vue";
import FaDescriptions from "@/components/display/fa-descriptions/index.vue";
import FaStatusTag from "@/components/display/fa-status-tag/index.vue";
import type { DescriptionsItem } from "@/components/display/fa-descriptions/index.vue";
import { formatDateTime } from "@utils/common";
import type { BidMaterialOut } from "@/api/module_bid/types";
import { formatFileSize } from "../utils";

defineOptions({ name: "BidMaterialDetailDialog", inheritAttrs: false });

const { t } = useI18n();

const props = defineProps<{
  modelValue: boolean;
  material?: BidMaterialOut | null;
}>();

const emit = defineEmits<{
  "update:modelValue": [value: boolean];
  /** 请求打开分流对照预览（只读） */
  preview: [material: BidMaterialOut | null];
}>();

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit("update:modelValue", value),
});

const detailData = computed<Record<string, unknown>>(
  () => (props.material ? { ...props.material } : {})
);

const detailItems = computed<DescriptionsItem[]>(() => [
  { label: t("common.bid.material.editFormTitle"), prop: "title" },
  { label: t("common.bid.material.editFormSource"), prop: "source_project_name" },
  { label: t("common.bid.material.detailFilename"), prop: "filename" },
  { label: t("common.bid.material.detailFileFormat"), prop: "file_format" },
  { label: t("common.bid.material.detailFileSize"), prop: "file_size", slot: "file_size" },
  { label: t("common.bid.material.columnChapterCount"), prop: "chapter_count" },
  { label: t("common.bid.material.columnExtractStatus"), prop: "extract_status", slot: "extract_status" },
  { label: t("common.bid.material.columnStatus"), prop: "status", slot: "status" },
  { label: t("common.bid.material.detailParsedAt"), prop: "parsed_at", slot: "parsed_at" },
  { label: t("common.bid.material.detailContentHash"), prop: "content_hash", span: 2 },
  { label: t("common.bid.material.editFormRemark"), prop: "remark", span: 2 },
  { label: t("common.bid.material.detailExtractError"), prop: "extract_error", span: 2 },
]);

function extractStatusType(status?: string) {
  if (status === "parsed") return "success" as const;
  if (status === "failed") return "danger" as const;
  return "info" as const;
}

function extractStatusLabel(status?: string) {
  if (status === "parsed") return t("common.bid.material.extractParsed");
  if (status === "failed") return t("common.bid.material.extractFailed");
  return t("common.bid.material.extractPending");
}

function materialStatusLabel(status?: number) {
  return status === 1 ? t("common.bid.material.statusDisabled") : t("common.bid.material.statusNormal");
}

function handleClose() {
  emit("update:modelValue", false);
}

/** 打开分流对照预览：只读对照，不改现有章节与状态。 */
function handlePreview() {
  emit("preview", props.material ?? null);
}
</script>
