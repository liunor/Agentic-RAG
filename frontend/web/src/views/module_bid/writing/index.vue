<!-- 标书方案生成：评分规则 → 需求点 → (b) 槽发送范围确认 → 素材挂载 → 触发生成（P2） -->
<template>
  <div class="fa-full-height bid-writing">
    <!-- 步骤区：卡片式表单，从上到下 -->
    <ElCard class="fa-card bid-writing__composer" body-class="flex flex-col gap-4 p-4">
      <!-- 步骤 1：项目 / 评分规则 / 需求点 -->
      <section class="bid-writing__step" aria-labelledby="bid-writing-step-1">
        <header class="bid-writing__step-head">
          <span class="bid-writing__step-index" aria-hidden="true">1</span>
          <h3 id="bid-writing-step-1" class="bid-writing__step-title">
            {{ t("common.bid.writing.stepProjectTitle") }}
          </h3>
        </header>
        <ElForm label-width="112px" class="bid-writing__form">
          <ElFormItem :label="t('common.bid.writing.projectLabel')">
            <ElSelect
              v-model="selectedProjectId"
              class="bid-writing__control"
              filterable
              :placeholder="t('common.bid.writing.projectPlaceholder')"
              :aria-label="t('common.bid.writing.projectLabel')"
              @change="handleProjectChange"
            >
              <ElOption
                v-for="project in projectOptions"
                :key="project.value"
                :label="project.label"
                :value="project.value"
              />
            </ElSelect>
            <p v-if="!rulesLoading && selectedProjectId != null && !rules.length" class="bid-writing__hint">
              {{ t("common.bid.writing.rulesEmpty") }}
            </p>
          </ElFormItem>

          <ElFormItem :label="t('common.bid.writing.ruleLabel')">
            <ElSelect
              v-model="selectedRuleIndex"
              class="bid-writing__control"
              :loading="rulesLoading"
              :disabled="!rules.length"
              :placeholder="t('common.bid.writing.rulePlaceholder')"
              :aria-label="t('common.bid.writing.ruleLabel')"
              @change="handleRuleChange"
            >
              <ElOption
                v-for="rule in rules"
                :key="rule.index"
                :label="ruleLabel(rule)"
                :value="rule.index"
              />
            </ElSelect>
          </ElFormItem>

          <ElFormItem :label="t('common.bid.writing.pointsLabel')">
            <div class="bid-writing__points">
              <div class="bid-writing__points-bar">
                <span class="bid-writing__points-count">
                  {{
                    t("common.bid.writing.pointsSelected", {
                      count: selectedPointIds.length,
                      total: points.length,
                    })
                  }}
                </span>
                <ElButton text size="small" @click="selectAllPoints">
                  {{ t("common.bid.writing.pointsSelectAll") }}
                </ElButton>
                <ElButton text size="small" @click="clearPoints">
                  {{ t("common.bid.writing.pointsClearAll") }}
                </ElButton>
              </div>
              <div v-loading="pointsLoading" class="bid-writing__points-list">
                <p v-if="rules.length && selectedRule && !selectedRule.default_requirement_point_ids.length" class="bid-writing__hint">
                  {{ t("common.bid.writing.rulePointsEmpty") }}
                </p>
                <p v-if="!points.length && !pointsLoading" class="bid-writing__hint">
                  {{ t("common.bid.writing.pointsEmpty") }}
                </p>
                <ElCheckboxGroup
                  v-else
                  v-model="selectedPointIds"
                  class="bid-writing__points-group"
                >
                  <ElCheckbox
                    v-for="point in points"
                    :key="point.point_id"
                    :value="point.point_id"
                    class="bid-writing__point"
                  >
                    <span class="bid-writing__point-id">{{ point.point_id }}</span>
                    <span class="bid-writing__point-text">
                      {{ point.requirement_text || point.title }}
                    </span>
                  </ElCheckbox>
                </ElCheckboxGroup>
              </div>
            </div>
          </ElFormItem>
        </ElForm>
      </section>

      <!-- 步骤 2：组装预览 → 人工确认发送范围 -->
      <section class="bid-writing__step" aria-labelledby="bid-writing-step-2">
        <header class="bid-writing__step-head">
          <span class="bid-writing__step-index" aria-hidden="true">2</span>
          <h3 id="bid-writing-step-2" class="bid-writing__step-title">
            {{ t("common.bid.writing.stepPreviewTitle") }}
          </h3>
        </header>
        <ElForm label-width="112px" class="bid-writing__form">
          <ElFormItem :label="t('common.bid.writing.previewLabel')">
            <ElButton
              type="primary"
              :loading="previewing"
              :disabled="!canPreview"
              @click="handlePreview"
            >
              {{ t("common.bid.writing.previewAction") }}
            </ElButton>
            <span class="bid-writing__hint bid-writing__hint--inline">
              {{ t("common.bid.writing.previewHint") }}
            </span>
            <span v-if="previewStale" class="bid-writing__hint bid-writing__hint--inline" role="status">
              {{ t("common.bid.writing.previewStale") }}
            </span>
          </ElFormItem>

          <ElFormItem :label="t('common.bid.writing.scoringLabel')">
            <pre v-if="scoringText" class="bid-writing__scoring">{{ scoringText }}</pre>
            <p v-else class="bid-writing__hint">{{ t("common.bid.writing.previewEmpty") }}</p>
          </ElFormItem>

          <ElFormItem :label="t('common.bid.writing.contextLabel')">
            <ElInput
              v-model="contextBlock"
              type="textarea"
              :rows="12"
              :placeholder="t('common.bid.writing.contextPlaceholder')"
              :aria-label="t('common.bid.writing.contextLabel')"
            />
          </ElFormItem>
        </ElForm>
      </section>

      <!-- 步骤 3：挂载素材章节 -->
      <section class="bid-writing__step" aria-labelledby="bid-writing-step-3">
        <header class="bid-writing__step-head">
          <span class="bid-writing__step-index" aria-hidden="true">3</span>
          <h3 id="bid-writing-step-3" class="bid-writing__step-title">
            {{ t("common.bid.writing.stepChapterTitle") }}
          </h3>
        </header>
        <ElForm label-width="112px" class="bid-writing__form">
          <ElFormItem :label="t('common.bid.writing.chapterLabel')">
            <div class="bid-writing__chapters">
              <div class="bid-writing__chapters-bar">
                <ElButton @click="pickerVisible = true">
                  {{ t("common.bid.writing.chapterAction") }}
                </ElButton>
                <span class="bid-writing__points-count">
                  {{ t("common.bid.writing.chapterCount", { count: selectedChapters.length }) }}
                </span>
              </div>
              <p v-if="!selectedChapters.length" class="bid-writing__hint">
                {{ t("common.bid.writing.chapterEmpty") }}
              </p>
              <ul v-else class="bid-writing__chapter-list">
                <li v-for="chapter in selectedChapters" :key="chapter.id">
                  <span class="bid-writing__chapter-title" :title="chapter.title">
                    {{ chapter.title }}
                  </span>
                  <ElButton
                    text
                    size="small"
                    :aria-label="t('common.bid.writing.removeChapter')"
                    @click="removeChapter(chapter.id)"
                  >
                    <FaSvgIcon icon="ri:close-line" />
                  </ElButton>
                </li>
              </ul>
            </div>
          </ElFormItem>
        </ElForm>
      </section>

      <!-- 步骤 4：触发生成 -->
      <section class="bid-writing__step" aria-labelledby="bid-writing-step-4">
        <header class="bid-writing__step-head">
          <span class="bid-writing__step-index" aria-hidden="true">4</span>
          <h3 id="bid-writing-step-4" class="bid-writing__step-title">
            {{ t("common.bid.writing.stepGenerateTitle") }}
          </h3>
        </header>
        <ElForm label-width="112px" class="bid-writing__form">
          <ElFormItem>
            <ElButton
              type="primary"
              :loading="submitting"
              :disabled="!canSubmit"
              @click="handleGenerate"
            >
              {{ t("common.bid.writing.generateAction") }}
            </ElButton>
            <span class="bid-writing__hint bid-writing__hint--inline">
              {{ t("common.bid.writing.generateHint") }}
            </span>
          </ElFormItem>
        </ElForm>
      </section>
    </ElCard>

    <FaSearchBar
      v-show="showSearchBar"
      ref="searchBarRef"
      v-model="recordSearchForm"
      :items="recordSearchItems"
      :rules="searchBarRules"
      :is-expand="false"
      :show-expand="true"
      :show-reset="true"
      :show-search="true"
      :disabled-search="false"
      :default-expanded="false"
      @search="handleSearchBarSearch"
      @reset="onResetSearch"
    />

    <ElCard class="fa-table-card bid-writing__records">
      <FaTableHeader
        v-model:columns="columnChecks"
        v-model:showSearchBar="showSearchBar"
        :loading="loading"
        @refresh="refreshData"
      >
        <template #left>
          <div v-if="activeGeneration" class="bid-writing__active" role="status">
            <span class="bid-writing__active-dot" aria-hidden="true" />
            <span>{{ t("common.bid.writing.activeHint", { duration: elapsedLabel }) }}</span>
          </div>
        </template>
      </FaTableHeader>

      <FaTable
        mobile-cards
        row-key="id"
        :loading="loading"
        :data="data"
        :columns="columns"
        :pagination="pagination"
        :error="error"
        @retry="getData"
        @pagination:size-change="handleSizeChange"
        @pagination:current-change="handleCurrentChange"
      >
        <template #empty>
          <FaEmptyState
            icon="ri:quill-pen-line"
            :title="t('common.bid.writing.empty')"
            :description="t('common.bid.writing.emptyDesc')"
          />
        </template>
      </FaTable>
    </ElCard>

    <BidWritingChapterPickerDialog v-model="pickerVisible" @confirm="handleChaptersPicked" />
    <BidWritingDetailDrawer
      v-model="detailVisible"
      :generation="detailRow"
      :tab="detailTab"
    />
  </div>
</template>

<script setup lang="ts">
import { h } from "vue";
import { useI18n } from "vue-i18n";
import { ElMessage } from "element-plus";
import { saveAs } from "file-saver";
import BidWritingAPI from "@/api/module_bid/writing";
import BidRequirementAPI, { type ChecklistItem } from "@/api/module_bid/requirement";
import BidProjectAPI from "@/api/module_bid/project";
import type {
  BidMaterialChapterPageItem,
  BidWritingGeneration,
  BidWritingGenerationStatus,
  BidWritingRule,
} from "@/api/module_bid/types";
import { useTable } from "@/hooks/core/useTable";
import { formatDateTime } from "@utils/common";
import { renderTableOperationCell, type TableOperationAction } from "@utils/table";
import type { ColumnOption } from "@/types/component";
import type { SearchFormItem } from "@/components/forms/fa-search-bar/index.vue";
import FaSearchBar from "@/components/forms/fa-search-bar/index.vue";
import FaTableHeader from "@/components/tables/fa-table-header/index.vue";
import FaStatusTag from "@/components/display/fa-status-tag/index.vue";
import { elapsedSince, formatElapsedDuration } from "../run-timing";
import { isActiveWritingStatus, WRITING_STATUS_LABEL, WRITING_STATUS_TAG } from "./labels";
import { filenameFromDisposition } from "./utils";
import BidWritingChapterPickerDialog from "./components/BidWritingChapterPickerDialog.vue";
import BidWritingDetailDrawer from "./components/BidWritingDetailDrawer.vue";

defineOptions({
  // 与菜单 route_name 一致：KeepAlive 的 include/exclude 按组件 name 匹配
  name: "BidWriting",
  inheritAttrs: false,
});

const { t } = useI18n();

/** 生成轮询间隔：真实生成约 5 分钟，3s 一次足够且不压后端。 */
const POLL_INTERVAL = 3000;

/** 单次生成最多挂载的素材章节数（与后端 `chapter_ids` 的 max_length 一致）。 */
const CHAPTER_LIMIT = 20;

// --- 状态 ---------------------------------------------------------------

const selectedProjectId = ref<number | null>(null);
const rules = ref<BidWritingRule[]>([]);
const selectedRuleIndex = ref<number | null>(null);
const points = ref<ChecklistItem[]>([]);
const selectedPointIds = ref<string[]>([]);
const contextBlock = ref("");
const scoringText = ref("");
const selectedChapters = ref<BidMaterialChapterPageItem[]>([]);

const rulesLoading = ref(false);
const pointsLoading = ref(false);
const previewing = ref(false);
const submitting = ref(false);

const pickerVisible = ref(false);
const detailVisible = ref(false);
const detailRow = ref<BidWritingGeneration | null>(null);
const detailTab = ref<"output" | "prompt" | "context">("output");

const elapsedSeconds = ref<number | null>(null);

// --- 轮询状态（先于 useTable 声明：onSuccess 回调会用到） ----------------

/** 页面是否处于激活态：KeepAlive 失活时停止一切轮询。 */
let enabled = true;
let pollTimer: ReturnType<typeof setTimeout> | undefined;
let ticker: ReturnType<typeof setInterval> | undefined;

function stopPolling() {
  if (pollTimer) clearTimeout(pollTimer);
  pollTimer = undefined;
}

function stopTicker() {
  if (ticker) clearInterval(ticker);
  ticker = undefined;
}

// --- 派生数据 -------------------------------------------------------------

const projectOptions = computed(() =>
  projects.value
    .filter((project) => project.id != null)
    .map((project) => ({ label: project.name, value: project.id as number }))
);

const statusOptions = computed(() => [
  { label: t("common.bid.writing.statusPending"), value: "pending" },
  { label: t("common.bid.writing.statusGenerating"), value: "generating" },
  { label: t("common.bid.writing.statusSucceeded"), value: "succeeded" },
  { label: t("common.bid.writing.statusFailed"), value: "failed" },
]);

const canPreview = computed(
  () => selectedProjectId.value != null && selectedRuleIndex.value != null && rules.value.length > 0 && !rulesLoading.value
);

const selectedRule = computed(() => rules.value.find((rule) => rule.index === selectedRuleIndex.value));
const previewSignature = computed(() => JSON.stringify([
  selectedProjectId.value,
  selectedRuleIndex.value,
  [...selectedPointIds.value].sort(),
]));
const builtPreviewSignature = ref<string | null>(null);
const previewIsCurrent = computed(
  () => builtPreviewSignature.value != null && builtPreviewSignature.value === previewSignature.value
);
const previewStale = computed(() => !!contextBlock.value.trim() && !previewIsCurrent.value);

const canSubmit = computed(
  () => canPreview.value && previewIsCurrent.value && !!contextBlock.value.trim() && !submitting.value
);

/** 当前活动中的生成记录：轮询期间展示已用时长。 */
const activeGeneration = computed(
  () => data.value.find((row) => isActiveWritingStatus(row.status)) ?? null
);

const elapsedLabel = computed(() => {
  if (!activeGeneration.value || elapsedSeconds.value == null) return "";
  return formatElapsedDuration(elapsedSeconds.value);
});

// --- 列表数据 -------------------------------------------------------------

const {
  columns,
  columnChecks,
  data,
  loading,
  error,
  pagination,
  getData,
  fetchData,
  replaceSearchParams,
  resetSearchParams,
  handleSizeChange,
  handleCurrentChange,
  refreshData,
  refreshCreate,
  getColumnConfig,
} = useTable({
  core: {
    apiFn: BidWritingAPI.page,
    apiParams: {
      page_no: 1,
      page_size: 10,
    },
    columnsFactory: (): ColumnOption<BidWritingGeneration>[] => [
      { type: "globalIndex", width: 56, label: t("common.bid.index") },
      {
        prop: "chapter_title",
        label: t("common.bid.writing.columnChapterTitle"),
        minWidth: 160,
        showOverflowTooltip: true,
      },
      {
        prop: "status",
        label: t("common.bid.writing.columnStatus"),
        width: 100,
        formatter: (row: BidWritingGeneration) => renderStatus(row.status),
      },
      {
        prop: "error",
        label: t("common.bid.writing.columnError"),
        minWidth: 180,
        showOverflowTooltip: true,
      },
      {
        prop: "model_name",
        label: t("common.bid.writing.columnModel"),
        minWidth: 120,
        showOverflowTooltip: true,
      },
      {
        prop: "material_ids",
        label: t("common.bid.writing.columnChapterCount"),
        width: 100,
        align: "right",
        formatter: (row: BidWritingGeneration) => row.material_ids?.length ?? 0,
      },
      {
        prop: "has_docx",
        label: t("common.bid.writing.columnDocx"),
        width: 90,
        formatter: (row: BidWritingGeneration) => renderDocx(row.has_docx),
      },
      {
        prop: "created_time",
        label: t("common.bid.writing.columnCreatedTime"),
        width: 170,
        formatter: (row: BidWritingGeneration) => formatDateTime(row.created_time),
      },
      {
        prop: "finished_at",
        label: t("common.bid.writing.columnFinishedTime"),
        width: 170,
        formatter: (row: BidWritingGeneration) => formatDateTime(row.finished_at),
      },
      {
        prop: "operation",
        label: t("common.bid.operation"),
        width: 200,
        fixed: "right",
        align: "center",
        formatter: (row: BidWritingGeneration) => formatGenerationOperationCell(row),
      },
    ],
  },
  hooks: {
    /** 列表每次刷新后重估轮询与用时：活动记录消失即停表。 */
    onSuccess: () => {
      syncTicker();
      syncPolling();
    },
  },
});

/** 项目下拉数据源：本项目列表。 */
const { data: projects } = useTable({
  core: {
    apiFn: BidProjectAPI.page,
    apiParams: { page_no: 1, page_size: 100 },
    columnsFactory: (): ColumnOption[] => [],
  },
});

// --- 轮询与用时 -----------------------------------------------------------

function hasActiveGeneration() {
  return data.value.some((row) => isActiveWritingStatus(row.status));
}

function refreshElapsed() {
  const row = activeGeneration.value;
  elapsedSeconds.value = row ? elapsedSince(row.started_at ?? row.created_time) : null;
  if (!row) stopTicker();
}

/** 用时计时器只在有活动记录时存活，并随 KeepAlive 的激活/停用一起开关。 */
function syncTicker() {
  if (!enabled || !activeGeneration.value) {
    stopTicker();
    return;
  }
  if (ticker) return;
  ticker = setInterval(refreshElapsed, 1000);
}

/** 列表中存在待生成 / 生成中的记录时保持 3s 轮询，否则停表。 */
function syncPolling() {
  stopPolling();
  if (!enabled) return;
  if (!hasActiveGeneration()) return;
  pollTimer = setTimeout(() => void pollOnce(), POLL_INTERVAL);
}

async function pollOnce() {
  if (!enabled) return;
  await fetchData();
  syncTicker();
}

// --- 表格渲染 -------------------------------------------------------------

function renderStatus(status?: BidWritingGenerationStatus) {
  if (!status) return h(FaStatusTag, { type: "info", label: t("common.bid.writing.statusPending") });
  return h(FaStatusTag, {
    type: WRITING_STATUS_TAG[status],
    label: t(WRITING_STATUS_LABEL[status]),
  });
}

function renderDocx(hasDocx?: boolean) {
  return hasDocx
    ? h(FaStatusTag, { type: "success", label: t("common.bid.writing.docxReady") })
    : h(FaStatusTag, { type: "info", label: t("common.bid.writing.docxNone") });
}

function buildGenerationRowActions(row: BidWritingGeneration): TableOperationAction[] {
  return [
    {
      key: "detail",
      label: t("common.bid.writing.detail"),
      artType: "view",
      run: () => openDetail(row, "output"),
    },
    {
      key: "prompt",
      label: t("common.bid.writing.prompt"),
      artType: "more",
      icon: "ri:file-text-line",
      run: () => openDetail(row, "prompt"),
    },
    {
      key: "download",
      label: t("common.bid.writing.download"),
      artType: "more",
      icon: "ri:download-2-line",
      disabled: !row.has_docx,
      run: () => handleDownload(row),
    },
  ];
}

function formatGenerationOperationCell(row: BidWritingGeneration) {
  return renderTableOperationCell(buildGenerationRowActions(row), {
    wrapperClass:
      "inline-flex items-center justify-center gap-1 whitespace-nowrap bid-writing-table-actions",
  });
}

/** 切换语言时同步刷新表头文案（列设置保持不变） */
watch(
  () => t("common.bid.writing.columnChapterTitle"),
  () => {
    const labels: Record<string, string> = {
      chapter_title: t("common.bid.writing.columnChapterTitle"),
      status: t("common.bid.writing.columnStatus"),
      error: t("common.bid.writing.columnError"),
      model_name: t("common.bid.writing.columnModel"),
      material_ids: t("common.bid.writing.columnChapterCount"),
      has_docx: t("common.bid.writing.columnDocx"),
      created_time: t("common.bid.writing.columnCreatedTime"),
      finished_at: t("common.bid.writing.columnFinishedTime"),
      operation: t("common.bid.operation"),
    };
    for (const [prop, label] of Object.entries(labels)) {
      const config = getColumnConfig?.(prop);
      if (config) config.label = label;
    }
  }
);

// --- 搜索栏 ---------------------------------------------------------------

const showSearchBar = ref(true);
const searchBarRef = ref<InstanceType<typeof FaSearchBar> | null>(null);
const searchBarRules: Record<string, unknown> = {};

type RecordSearchForm = {
  project_id?: number;
  status?: BidWritingGenerationStatus;
};

const recordSearchForm = ref<RecordSearchForm>({
  project_id: undefined,
  status: undefined,
});

const recordSearchItems = computed<SearchFormItem[]>(() => [
  {
    label: t("common.bid.writing.searchProject"),
    key: "project_id",
    type: "select",
    placeholder: t("common.bid.writing.searchProjectPlaceholder"),
    clearable: true,
    span: 8,
    props: { options: projectOptions.value, clearable: true },
  },
  {
    label: t("common.bid.writing.searchStatus"),
    key: "status",
    type: "select",
    placeholder: t("common.bid.writing.searchStatusPlaceholder"),
    clearable: true,
    span: 8,
    props: { options: statusOptions.value, clearable: true },
  },
]);

function buildRecordReplaceParams(form: RecordSearchForm): Record<string, unknown> {
  return {
    project_id: form.project_id || undefined,
    status: form.status || undefined,
  };
}

async function handleSearchBarSearch(params: RecordSearchForm) {
  await searchBarRef.value?.validate?.();
  replaceSearchParams(buildRecordReplaceParams(params));
  await getData();
}

async function onResetSearch() {
  recordSearchForm.value = { project_id: undefined, status: undefined };
  await resetSearchParams();
}

// --- 步骤 1：项目 / 规则 / 需求点 -----------------------------------------

function resetComposer() {
  rules.value = [];
  selectedRuleIndex.value = null;
  points.value = [];
  selectedPointIds.value = [];
  contextBlock.value = "";
  scoringText.value = "";
  builtPreviewSignature.value = null;
  selectedChapters.value = [];
}

function ruleLabel(rule: BidWritingRule) {
  return rule.points == null
    ? t("common.bid.writing.ruleOptionNoPoints", { index: rule.index, name: rule.name })
    : t("common.bid.writing.ruleOption", { index: rule.index, name: rule.name, points: rule.points });
}

async function loadRules(projectId: number) {
  rulesLoading.value = true;
  try {
    const res = await BidWritingAPI.rules(projectId);
    const list = res.data.data ?? [];
    rules.value = list;
    selectedRuleIndex.value = list.length ? (list[0]?.index ?? null) : null;
  } catch {
    rules.value = [];
    selectedRuleIndex.value = null;
  } finally {
    rulesLoading.value = false;
  }
}

async function loadPoints(projectId: number) {
  pointsLoading.value = true;
  try {
    const snapshot = await BidRequirementAPI.latestSnapshot(projectId);
    const snapshotId = snapshot.data.data?.snapshot_id;
    if (snapshotId == null) {
      points.value = [];
      selectedPointIds.value = [];
      return;
    }
    const res = await BidRequirementAPI.workbenchItems(snapshotId);
    const items = res.data.data ?? [];
    points.value = items;
    selectedPointIds.value = [];
  } catch {
    points.value = [];
    selectedPointIds.value = [];
  } finally {
    pointsLoading.value = false;
  }
}

async function handleProjectChange(projectId: number | null) {
  resetComposer();
  if (projectId == null) return;
  await Promise.all([loadRules(projectId), loadPoints(projectId)]);
  if (selectedProjectId.value !== projectId) return;
  applyRuleDefaults();
}

function invalidatePreview() {
  builtPreviewSignature.value = null;
  scoringText.value = "";
}

function applyRuleDefaults() {
  selectedPointIds.value = [...(selectedRule.value?.default_requirement_point_ids ?? [])];
  invalidatePreview();
}

function handleRuleChange() {
  applyRuleDefaults();
}

watch(previewSignature, () => invalidatePreview());

function selectAllPoints() {
  selectedPointIds.value = points.value.map((point) => point.point_id);
}

function clearPoints() {
  selectedPointIds.value = [];
}

// --- 步骤 2：组装预览 ------------------------------------------------------

async function handlePreview() {
  const projectId = selectedProjectId.value;
  const ruleIndex = selectedRuleIndex.value;
  if (projectId == null || ruleIndex == null) return;
  const requestSignature = previewSignature.value;

  builtPreviewSignature.value = null;
  previewing.value = true;
  try {
    const res = await BidWritingAPI.previewContext({
      project_id: projectId,
      rule_index: ruleIndex,
      requirement_point_ids: selectedPointIds.value,
    });
    const preview = res.data.data;
    if (!preview) return;
    if (requestSignature !== previewSignature.value) return;
    // 预览结果落到可编辑文本框：用户改完的文本才是最终提交的 (b) 槽
    contextBlock.value = preview.context_block ?? "";
    scoringText.value = preview.scoring_text ?? "";
    builtPreviewSignature.value = requestSignature;
  } finally {
    previewing.value = false;
  }
}

// --- 步骤 3：素材章节 ------------------------------------------------------

function handleChaptersPicked(chapters: BidMaterialChapterPageItem[]) {
  selectedChapters.value = chapters.slice(0, CHAPTER_LIMIT);
}

function removeChapter(id: number) {
  selectedChapters.value = selectedChapters.value.filter((chapter) => chapter.id !== id);
}

// --- 步骤 4：触发生成 ------------------------------------------------------

async function handleGenerate() {
  const projectId = selectedProjectId.value;
  const ruleIndex = selectedRuleIndex.value;
  if (projectId == null || ruleIndex == null) return;
  if (!previewIsCurrent.value) return;
  if (!contextBlock.value.trim()) {
    ElMessage.warning(t("common.bid.writing.contextRequired"));
    return;
  }

  submitting.value = true;
  try {
    await BidWritingAPI.create({
      project_id: projectId,
      rule_index: ruleIndex,
      requirement_point_ids: selectedPointIds.value,
      chapter_ids: selectedChapters.value.map((chapter) => chapter.id),
      context_block: contextBlock.value.trim(),
    });
    ElMessage.success(t("common.bid.writing.generateSubmitted"));
    // 新记录进入列表（按 id 倒序在第一页），随后由 onSuccess 启动轮询
    await refreshCreate();
  } finally {
    submitting.value = false;
  }
}

// --- 记录操作 -------------------------------------------------------------

function openDetail(row: BidWritingGeneration, tab: "output" | "prompt" | "context") {
  detailRow.value = row;
  detailTab.value = tab;
  detailVisible.value = true;
}

async function handleDownload(row: BidWritingGeneration) {
  if (!row.has_docx) {
    ElMessage.warning(t("common.bid.writing.downloadUnavailable"));
    return;
  }
  try {
    const res = await BidWritingAPI.download(row.id);
    const blob = res.data as Blob;
    const name = filenameFromDisposition(
      res.headers?.["content-disposition"] as string | undefined,
      `${row.chapter_title}-${row.id}.docx`
    );
    saveAs(blob, name);
    ElMessage.success(t("common.bid.writing.downloadSuccess"));
  } catch {
    ElMessage.error(t("common.bid.writing.downloadFailed"));
  }
}

// --- KeepAlive 生命周期 ----------------------------------------------------

// KeepAlive：页面失活时 useTable 内部会取消在途请求，恢复后刷新列表
let loaded = false;

onActivated(() => {
  enabled = true;
  if (loaded) void fetchData();
  loaded = true;
  refreshElapsed();
  syncTicker();
  syncPolling();
});

onDeactivated(() => {
  enabled = false;
  stopPolling();
  stopTicker();
});

onBeforeUnmount(() => {
  enabled = false;
  stopPolling();
  stopTicker();
});
</script>

<style lang="scss" scoped>
.bid-writing {
  gap: 12px;
  min-width: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
}

.bid-writing__composer {
  flex: 0 0 auto;
}

.bid-writing__records {
  flex: 0 0 auto;
  /* 记录表给定确定高度：表格区内部滚动，不随页面高度漂移 */
  height: min(520px, 55vh);
  margin-top: 0;
}

.bid-writing__step {
  display: flex;
  flex-direction: column;
  gap: var(--fa-space-3, 12px);
  min-width: 0;
}

.bid-writing__step-head {
  display: flex;
  gap: var(--fa-space-2, 8px);
  align-items: center;
}

.bid-writing__step-index {
  display: inline-grid;
  flex: 0 0 auto;
  place-items: center;
  width: 22px;
  height: 22px;
  border-radius: var(--fa-radius-pill, 999px);
  background-color: var(--el-color-primary-light-9);
  color: var(--el-color-primary);
  font-size: 12px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.bid-writing__step-title {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
}

.bid-writing__form {
  max-width: 100%;
}

.bid-writing__control {
  width: 100%;
  max-width: 360px;
}

.bid-writing__hint {
  margin: 0;
  font-size: 13px;
  color: var(--fa-text-3);
}

.bid-writing__hint--inline {
  margin-left: var(--fa-space-3, 12px);
}

.bid-writing__points,
.bid-writing__chapters {
  display: flex;
  flex-direction: column;
  gap: var(--fa-space-2, 8px);
  width: 100%;
  min-width: 0;
}

.bid-writing__points-bar,
.bid-writing__chapters-bar {
  display: flex;
  flex-wrap: wrap;
  gap: var(--fa-space-2, 8px);
  align-items: center;
}

.bid-writing__points-count {
  font-size: 13px;
  color: var(--fa-text-2);
  font-variant-numeric: tabular-nums;
}

.bid-writing__points-list {
  max-height: 220px;
  padding: var(--fa-space-2, 8px);
  border: 1px solid var(--fa-border, #e6e8ec);
  border-radius: var(--fa-radius-md, 12px);
  overflow-y: auto;
}

.bid-writing__points-group {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.bid-writing__point {
  display: flex;
  align-items: flex-start;
  height: auto;
  margin-right: 0;
}

.bid-writing__point :deep(.el-checkbox__label) {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  white-space: normal;
  line-height: 1.5;
}

.bid-writing__point-id {
  font-size: 12px;
  color: var(--fa-text-3);
  font-variant-numeric: tabular-nums;
}

.bid-writing__point-text {
  font-size: 13px;
  color: var(--fa-text-1);
  overflow-wrap: anywhere;
}

.bid-writing__scoring {
  margin: 0;
  width: 100%;
  max-height: 160px;
  padding: var(--fa-space-2, 8px);
  border-radius: var(--fa-radius-md, 12px);
  background-color: var(--el-fill-color-lighter);
  font-size: 13px;
  line-height: 1.7;
  white-space: pre-wrap;
  word-break: break-word;
  overflow-y: auto;
}

.bid-writing__chapter-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.bid-writing__chapter-list li {
  display: flex;
  gap: var(--fa-space-2, 8px);
  align-items: center;
  justify-content: space-between;
  font-size: 13px;
}

.bid-writing__chapter-title {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.bid-writing__active {
  display: flex;
  flex-wrap: wrap;
  gap: var(--fa-space-2, 8px);
  align-items: center;
  font-size: 13px;
  color: var(--el-color-primary);
  font-variant-numeric: tabular-nums;
}

.bid-writing__active-dot {
  width: 6px;
  height: 6px;
  border-radius: var(--fa-radius-pill, 999px);
  background-color: currentcolor;
  animation: bid-writing-pulse 900ms ease-in-out infinite alternate;
}

@keyframes bid-writing-pulse {
  to {
    opacity: 0.35;
  }
}

@media (prefers-reduced-motion: reduce) {
  .bid-writing__active-dot {
    animation: none;
  }
}
</style>
