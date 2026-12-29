<!-- 生成详情抽屉：状态 / 质量门禁四件套 / 清单提取 / 产出与发送全文 -->
<template>
  <FaDrawer v-model="visible" :title="drawerTitle" size="min(1080px, 94vw)" @close="handleClose">
    <div v-loading="loading" class="bid-detail">
      <div class="bid-detail__status" role="status">
        <FaStatusTag :label="statusLabel" :type="statusTagType" size="small" />
        <span class="bid-detail__model">
          {{ detail?.model_name || t("common.bid.writing.detailModelEmpty") }}
        </span>
      </div>

      <ElAlert
        v-if="detail?.error"
        type="error"
        :closable="false"
        show-icon
        :title="t('common.bid.writing.detailErrorTitle')"
        :description="detail.error"
      />

      <div class="bid-detail__metrics">
        <section class="bid-detail__metric">
          <h4 class="bid-detail__metric-title">{{ t("common.bid.writing.detailTokens") }}</h4>
          <p class="bid-detail__metric-value">
            {{
              t("common.bid.writing.detailTokensValue", {
                input: metrics?.tokens?.input ?? 0,
                output: metrics?.tokens?.output ?? 0,
              })
            }}
          </p>
          <p class="bid-detail__metric-sub">
            {{ t("common.bid.writing.detailOutputChars", { count: metrics?.output_chars ?? 0 }) }}
          </p>
        </section>

        <section class="bid-detail__metric">
          <h4 class="bid-detail__metric-title">{{ t("common.bid.writing.detailAnnotations") }}</h4>
          <ul class="bid-detail__metric-list">
            <li v-for="item in annotationEntries" :key="item.key">
              <span class="bid-detail__metric-label">{{ item.label }}</span>
              <span class="bid-detail__metric-number">{{ item.value }}</span>
            </li>
          </ul>
        </section>

        <section class="bid-detail__metric">
          <h4 class="bid-detail__metric-title">{{ t("common.bid.writing.detailCoverage") }}</h4>
          <p class="bid-detail__metric-value">
            {{
              t("common.bid.writing.covered", {
                count: metrics?.coverage?.covered.length ?? 0,
                total: metrics?.coverage?.total ?? 0,
              })
            }}
          </p>
          <p class="bid-detail__metric-sub">
            {{
              t("common.bid.writing.uncovered", {
                count: metrics?.coverage?.uncovered.length ?? 0,
              })
            }}
          </p>
          <ul v-if="metrics?.coverage?.uncovered.length" class="bid-detail__chips">
            <li v-for="pointId in metrics.coverage.uncovered" :key="pointId">
              {{ t("common.bid.writing.uncoveredPoint", { id: pointId }) }}
            </li>
          </ul>
        </section>

        <section class="bid-detail__metric" :class="{ 'is-alert': (metrics?.residue?.length ?? 0) > 0 }">
          <h4 class="bid-detail__metric-title">{{ t("common.bid.writing.detailResidue") }}</h4>
          <p v-if="!metrics?.residue?.length" class="bid-detail__metric-sub">
            {{ t("common.bid.writing.detailResidueEmpty") }}
          </p>
          <ul v-else class="bid-detail__metric-list is-alert">
            <li v-for="hit in metrics.residue" :key="`${hit.term}-${hit.source}`">
              {{
                t("common.bid.writing.residueItem", {
                  term: hit.term,
                  count: hit.count,
                  source: hit.source,
                })
              }}
            </li>
          </ul>
        </section>

        <section class="bid-detail__metric">
          <h4 class="bid-detail__metric-title">{{ t("common.bid.writing.detailMaterialUsage") }}</h4>
          <p v-if="!metrics?.material_usage?.length" class="bid-detail__metric-sub">
            {{ t("common.bid.writing.detailMaterialUsageEmpty") }}
          </p>
          <ul v-else class="bid-detail__metric-list">
            <li v-for="usage in metrics.material_usage" :key="usage.chapter_id">
              {{
                t("common.bid.writing.materialUsageItem", {
                  title: usage.title,
                  ratio: formatOverlapRatio(usage.overlap_ratio),
                })
              }}
            </li>
          </ul>
        </section>
      </div>

      <section class="bid-detail__lists">
        <h4 class="bid-detail__section-title">{{ t("common.bid.writing.detailChecklistTitle") }}</h4>
        <div class="bid-detail__lists-grid">
          <section
            v-for="group in checklistGroups"
            :key="group.kind"
            class="bid-detail__list-group"
            :class="`is-${group.kind}`"
          >
            <h5 class="bid-detail__list-title">
              {{ group.label }}
              <span class="bid-detail__list-count">{{ group.lines.length }}</span>
            </h5>
            <p v-if="!group.lines.length" class="bid-detail__list-empty">
              {{ t("common.bid.writing.listEmpty") }}
            </p>
            <ul v-else class="bid-detail__list">
              <li v-for="(line, index) in group.lines" :key="`${group.kind}-${index}`">{{ line }}</li>
            </ul>
          </section>
        </div>
      </section>

      <ElTabs v-model="activeTab" class="bid-detail__tabs">
        <ElTabPane :label="t('common.bid.writing.tabOutput')" name="output">
          <pre v-if="detail?.output_text" class="bid-detail__text">{{ detail.output_text }}</pre>
          <p v-else class="bid-detail__list-empty">{{ t("common.bid.writing.outputEmpty") }}</p>
        </ElTabPane>
        <ElTabPane :label="t('common.bid.writing.tabPrompt')" name="prompt">
          <div v-loading="promptLoading" class="bid-detail__prompt">
            <pre v-if="promptText" class="bid-detail__text">{{ promptText }}</pre>
            <p v-else class="bid-detail__list-empty">{{ t("common.bid.writing.promptEmpty") }}</p>
          </div>
        </ElTabPane>
        <ElTabPane :label="t('common.bid.writing.tabContext')" name="context">
          <pre v-if="detail?.context_block" class="bid-detail__text">{{ detail.context_block }}</pre>
          <p v-else class="bid-detail__list-empty">{{ t("common.bid.writing.contextEmpty") }}</p>
        </ElTabPane>
      </ElTabs>
    </div>

    <template #footer>
      <div class="bid-detail__footer">
        <span class="bid-detail__footer-hint">{{ t("common.bid.writing.detailFooterHint") }}</span>
        <div class="flex gap-2">
          <ElButton @click="visible = false">{{ t("common.bid.writing.close") }}</ElButton>
          <ElButton
            type="primary"
            :loading="downloading"
            :disabled="!hasDocx"
            @click="download"
          >
            {{ t("common.bid.writing.downloadDocx") }}
          </ElButton>
        </div>
      </div>
    </template>
  </FaDrawer>
</template>

<script setup lang="ts">
import { useI18n } from "vue-i18n";
import { saveAs } from "file-saver";
import BidWritingAPI from "@/api/module_bid/writing";
import type {
  BidWritingGeneration,
  BidWritingGenerationDetail,
  BidWritingMetrics,
} from "@/api/module_bid/types";
import FaDrawer from "@/components/modal/fa-drawer/index.vue";
import FaStatusTag from "@/components/display/fa-status-tag/index.vue";
import { WRITING_STATUS_LABEL, WRITING_STATUS_TAG } from "../labels";
import { extractMarkedLines, filenameFromDisposition, formatOverlapRatio } from "../utils";
import type { WritingMarkerKind } from "../utils";

defineOptions({ name: "BidWritingDetailDrawer", inheritAttrs: false });

const { t } = useI18n();

const props = defineProps<{
  modelValue: boolean;
  /** 目标生成记录（列表行） */
  generation?: BidWritingGeneration | null;
  /** 打开时定位的页签 */
  tab?: "output" | "prompt" | "context";
}>();

const emit = defineEmits<{ "update:modelValue": [value: boolean] }>();

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit("update:modelValue", value),
});

const detail = ref<BidWritingGenerationDetail | null>(null);
const promptText = ref("");
const loading = ref(false);
const promptLoading = ref(false);
const downloading = ref(false);
const activeTab = ref("output");

const drawerTitle = computed(() =>
  t("common.bid.writing.drawerTitle", { name: props.generation?.chapter_title ?? "" })
);

const statusLabel = computed(() => {
  const status = detail.value?.status ?? props.generation?.status;
  return status ? t(WRITING_STATUS_LABEL[status]) : "";
});

const statusTagType = computed(() => {
  const status = detail.value?.status ?? props.generation?.status;
  return status ? WRITING_STATUS_TAG[status] : "info";
});

const metrics = computed<BidWritingMetrics | null>(() => detail.value?.metrics ?? null);

const hasDocx = computed(() => detail.value?.has_docx ?? props.generation?.has_docx ?? false);

/** 标注计数五项：与后端 `count_annotations` 的键一一对应。 */
const annotationEntries = computed(() => {
  const annotations = metrics.value?.annotations;
  return [
    { key: "source", label: t("common.bid.writing.annotationSource"), value: annotations?.source ?? 0 },
    { key: "gap", label: t("common.bid.writing.annotationGap"), value: annotations?.gap ?? 0 },
    {
      key: "needs_confirm",
      label: t("common.bid.writing.annotationNeedsConfirm"),
      value: annotations?.needs_confirm ?? 0,
    },
    { key: "to_fill", label: t("common.bid.writing.annotationToFill"), value: annotations?.to_fill ?? 0 },
    {
      key: "to_verify",
      label: t("common.bid.writing.annotationToVerify"),
      value: annotations?.to_verify ?? 0,
    },
  ];
});

/** 清单提取：从产出文本里取出带标注前缀的具体条目。 */
const checklistGroups = computed(() => {
  const text = detail.value?.output_text ?? "";
  const kinds: Array<{ kind: WritingMarkerKind; label: string }> = [
    { kind: "gap", label: t("common.bid.writing.listGap") },
    { kind: "needs_confirm", label: t("common.bid.writing.listNeedsConfirm") },
    { kind: "to_fill", label: t("common.bid.writing.listToFill") },
    { kind: "to_verify", label: t("common.bid.writing.listToVerify") },
  ];
  return kinds.map((item) => ({
    ...item,
    lines: extractMarkedLines(text, item.kind),
  }));
});

async function loadDetail(id: number) {
  loading.value = true;
  try {
    const res = await BidWritingAPI.detail(id);
    detail.value = res.data.data ?? null;
    promptText.value = detail.value?.prompt_text ?? "";
  } catch {
    detail.value = null;
  } finally {
    loading.value = false;
  }
}

/** 发送全文以审计接口为准：详情里的 prompt_text 只作兜底。 */
async function loadPrompt(id: number) {
  promptLoading.value = true;
  try {
    const res = await BidWritingAPI.prompt(id);
    promptText.value = res.data.data?.prompt_text ?? promptText.value;
  } catch {
    // 审计接口失败时保留详情里的 prompt_text
  } finally {
    promptLoading.value = false;
  }
}

async function download() {
  const row = props.generation;
  if (!row?.id || !hasDocx.value) return;
  downloading.value = true;
  try {
    const res = await BidWritingAPI.download(row.id);
    const blob = res.data as Blob;
    const name = filenameFromDisposition(
      res.headers?.["content-disposition"] as string | undefined,
      `${row.chapter_title}-${row.id}.docx`
    );
    saveAs(blob, name);
  } finally {
    downloading.value = false;
  }
}

function handleClose() {
  emit("update:modelValue", false);
}

watch(
  () => [props.modelValue, props.generation?.id] as const,
  ([open, id]) => {
    if (!open || id == null) return;
    detail.value = null;
    promptText.value = "";
    activeTab.value = props.tab ?? "output";
    void loadDetail(id);
  }
);

watch(activeTab, (tab) => {
  if (tab !== "prompt") return;
  const id = props.generation?.id;
  if (id == null) return;
  // 发送全文以审计接口为准：详情里的 prompt_text 只作兜底
  void loadPrompt(id);
});
</script>

<style lang="scss" scoped>
.bid-detail {
  display: flex;
  flex-direction: column;
  gap: var(--fa-space-4, 16px);
  min-width: 0;
}

.bid-detail__status {
  display: flex;
  flex-wrap: wrap;
  gap: var(--fa-space-2, 8px);
  align-items: center;
}

.bid-detail__model {
  font-size: 13px;
  color: var(--fa-text-2);
}

.bid-detail__metrics {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: var(--fa-space-3, 12px);
}

.bid-detail__metric {
  padding: var(--fa-space-3, 12px);
  border: 1px solid var(--fa-border, #e6e8ec);
  border-radius: var(--fa-radius-md, 12px);
  min-width: 0;
}

.bid-detail__metric.is-alert {
  border-color: var(--el-color-danger);
}

.bid-detail__metric-title {
  margin: 0 0 var(--fa-space-2, 8px);
  font-size: 13px;
  font-weight: 600;
  color: var(--fa-text-2);
}

.bid-detail__metric-value {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.bid-detail__metric-sub {
  margin: 4px 0 0;
  font-size: 12px;
  color: var(--fa-text-3);
}

.bid-detail__metric-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: 13px;
}

.bid-detail__metric-list.is-alert {
  color: var(--el-color-danger);
}

.bid-detail__metric-list li {
  display: flex;
  gap: var(--fa-space-2, 8px);
  justify-content: space-between;
}

.bid-detail__metric-label {
  color: var(--fa-text-2);
}

.bid-detail__metric-number {
  font-variant-numeric: tabular-nums;
  font-weight: 600;
}

.bid-detail__chips {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin: var(--fa-space-2, 8px) 0 0;
  padding: 0;
  list-style: none;
  font-size: 12px;
  color: var(--el-color-warning);
}

.bid-detail__chips li {
  padding: 2px 6px;
  border-radius: var(--fa-radius-pill, 999px);
  background-color: var(--el-color-warning-light-9);
}

.bid-detail__section-title {
  margin: 0 0 var(--fa-space-2, 8px);
  font-size: 14px;
  font-weight: 600;
}

.bid-detail__lists-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: var(--fa-space-3, 12px);
}

.bid-detail__list-group {
  padding: var(--fa-space-3, 12px);
  border: 1px solid var(--fa-border, #e6e8ec);
  border-radius: var(--fa-radius-md, 12px);
  min-width: 0;
}

.bid-detail__list-title {
  display: flex;
  gap: var(--fa-space-2, 8px);
  align-items: center;
  margin: 0 0 var(--fa-space-2, 8px);
  font-size: 13px;
  font-weight: 600;
}

.bid-detail__list-count {
  font-size: 12px;
  font-weight: 400;
  font-variant-numeric: tabular-nums;
  color: var(--fa-text-3);
}

.bid-detail__list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: 13px;
  line-height: 1.6;
  color: var(--fa-text-2);
}

.bid-detail__list li {
  overflow-wrap: anywhere;
}

.bid-detail__list-empty {
  margin: 0;
  font-size: 12px;
  color: var(--fa-text-3);
}

.bid-detail__tabs {
  min-width: 0;
}

.bid-detail__prompt {
  min-height: 120px;
}

.bid-detail__text {
  margin: 0;
  padding: var(--fa-space-3, 12px);
  border-radius: var(--fa-radius-md, 12px);
  background-color: var(--el-fill-color-lighter);
  font-size: 13px;
  line-height: 1.7;
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 46vh;
  overflow-y: auto;
}

.bid-detail__footer {
  display: flex;
  flex-wrap: wrap;
  gap: var(--fa-space-2, 8px);
  align-items: center;
  justify-content: space-between;
  width: 100%;
}

.bid-detail__footer-hint {
  font-size: 12px;
  color: var(--fa-text-3);
}
</style>
