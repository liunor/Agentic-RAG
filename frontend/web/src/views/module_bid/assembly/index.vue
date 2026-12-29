<!-- 整册装配：按有序格式件创建装配任务并跟踪质量门禁。 -->
<template>
  <div class="fa-full-height bid-assembly">
    <ElCard class="fa-card bid-assembly__composer" body-class="flex flex-col gap-4 p-4">
      <header class="bid-assembly__head">
        <h3 class="bid-assembly__title">{{ t("common.bid.assembly.createTitle") }}</h3>
        <span class="bid-assembly__hint">{{ t("common.bid.assembly.orderHint") }}</span>
      </header>
      <ElForm label-width="112px" class="bid-assembly__form">
        <ElFormItem :label="t('common.bid.assembly.projectLabel')">
          <ElSelect
            v-model="selectedProjectId"
            class="bid-assembly__control"
            filterable
            :placeholder="t('common.bid.assembly.projectPlaceholder')"
            @change="handleProjectChange"
          >
            <ElOption v-for="project in projectOptions" :key="project.value" :label="project.label" :value="project.value" />
          </ElSelect>
        </ElFormItem>
        <ElFormItem :label="t('common.bid.assembly.partsLabel')">
          <div class="bid-assembly__parts-picker">
            <div v-loading="partsLoading" class="bid-assembly__part-options">
              <ElCheckbox
                v-for="part in parts"
                :key="part.id ?? part.filename"
                :model-value="isPartSelected(part.id)"
                :disabled="part.id == null"
                class="bid-assembly__part-option"
                @change="togglePart(part)"
              >
                {{ part.name }}
              </ElCheckbox>
              <p v-if="!parts.length && !partsLoading" class="bid-assembly__hint">{{ t("common.bid.assembly.partsEmpty") }}</p>
            </div>
            <ul class="bid-assembly__selected-parts">
              <li v-for="(part, index) in selectedParts" :key="part.id ?? part.filename" class="bid-assembly__selected-part">
                <span class="bid-assembly__part-index">{{ index + 1 }}</span>
                <span class="bid-assembly__part-name" :title="part.name">{{ part.name }}</span>
                <ElButton text size="small" :disabled="index === 0" :aria-label="t('common.bid.assembly.moveUp')" @click="movePart(index, -1)">
                  <FaSvgIcon icon="ri:arrow-up-line" />
                </ElButton>
                <ElButton text size="small" :disabled="index === selectedParts.length - 1" :aria-label="t('common.bid.assembly.moveDown')" @click="movePart(index, 1)">
                  <FaSvgIcon icon="ri:arrow-down-line" />
                </ElButton>
              </li>
            </ul>
          </div>
        </ElFormItem>
        <ElFormItem :label="t('common.bid.assembly.chaptersLabel')">
          <div class="bid-assembly__parts-picker">
            <div v-loading="chaptersLoading" class="bid-assembly__part-options">
              <ElCheckbox v-for="chapter in chapters" :key="chapter.id" :model-value="selectedChapterIds.includes(chapter.id)" @change="toggleChapter(chapter.id)">
                {{ chapter.chapter_title }}
              </ElCheckbox>
              <p v-if="!chapters.length && !chaptersLoading" class="bid-assembly__hint">{{ t("common.bid.assembly.chaptersEmpty") }}</p>
            </div>
            <div class="bid-assembly__hint">
              <p>{{ t("common.bid.assembly.chaptersHint") }}</p>
              <p>{{ t("common.bid.assembly.chaptersSelected", { count: selectedChapterIds.length }) }}</p>
            </div>
          </div>
        </ElFormItem>
        <ElFormItem :label="t('common.bid.assembly.optionsLabel')">
          <div class="bid-assembly__options">
            <ElCheckbox v-model="options.rebuild_toc">{{ t("common.bid.assembly.rebuildToc") }}</ElCheckbox>
            <ElCheckbox v-model="options.rebuild_pagination">{{ t("common.bid.assembly.rebuildPagination") }}</ElCheckbox>
          </div>
        </ElFormItem>
        <ElFormItem :label="t('common.bid.assembly.namingTemplate')">
          <ElInput v-model="options.naming_template" class="bid-assembly__control" :placeholder="t('common.bid.assembly.namingTemplatePlaceholder')" />
        </ElFormItem>
        <ElFormItem>
          <ElButton type="primary" :loading="submitting" :disabled="!canSubmit" @click="handleCreate">
            {{ t("common.bid.assembly.createAction") }}
          </ElButton>
        </ElFormItem>
      </ElForm>
    </ElCard>

    <FaSearchBar
      v-show="showSearchBar"
      ref="searchBarRef"
      v-model="searchForm"
      :items="searchItems"
      :is-expand="false"
      :show-expand="true"
      :show-reset="true"
      :show-search="true"
      @search="handleSearch"
      @reset="handleResetSearch"
    />
    <ElCard class="fa-table-card bid-assembly__records">
      <FaTableHeader v-model:columns="columnChecks" v-model:showSearchBar="showSearchBar" :loading="loading" @refresh="refreshData" />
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
        <template #empty><FaEmptyState icon="ri:stack-line" :title="t('common.bid.assembly.empty')" :description="t('common.bid.assembly.emptyDesc')" /></template>
      </FaTable>
    </ElCard>
    <BidAssemblyDetailDrawer v-model="detailVisible" :detail="detail" />
  </div>
</template>

<script setup lang="ts">
import { h } from "vue";
import { useI18n } from "vue-i18n";
import { ElMessage, ElMessageBox } from "element-plus";
import { saveAs } from "file-saver";
import BidAssemblyAPI from "@/api/module_bid/assembly";
import BidPartAPI from "@/api/module_bid/part";
import BidProjectAPI from "@/api/module_bid/project";
import type { BidAssemblyStatus, BidAssemblyTaskDetail, BidAssemblyTaskOut, BidPartDocOut, BidWritingGeneration } from "@/api/module_bid/types";
import { loadSucceededChapters } from "../succeeded-chapters";
import { useTable } from "@/hooks/core/useTable";
import { formatDateTime } from "@utils/common";
import { renderTableOperationCell, type TableOperationAction } from "@utils/table";
import type { ColumnOption } from "@/types/component";
import type { SearchFormItem } from "@/components/forms/fa-search-bar/index.vue";
import FaSearchBar from "@/components/forms/fa-search-bar/index.vue";
import FaTableHeader from "@/components/tables/fa-table-header/index.vue";
import FaStatusTag from "@/components/display/fa-status-tag/index.vue";
import { elapsedSince, formatElapsedDuration } from "../run-timing";
import { filenameFromDisposition } from "../writing/utils";
import { BID_ASSEMBLY_STATUS_LABEL, BID_ASSEMBLY_STATUS_TAG, isActiveAssemblyStatus } from "./labels";
import BidAssemblyDetailDrawer from "./components/BidAssemblyDetailDrawer.vue";

defineOptions({ name: "BidAssembly", inheritAttrs: false });

const { t } = useI18n();
const POLL_INTERVAL = 3000;
const selectedProjectId = ref<number | null>(null);
const parts = ref<BidPartDocOut[]>([]);
const selectedParts = ref<BidPartDocOut[]>([]);
const partsLoading = ref(false);
const chapters = ref<BidWritingGeneration[]>([]);
const selectedChapterIds = ref<number[]>([]);
const chaptersLoading = ref(false);
let projectLoadVersion = 0;
const submitting = ref(false);
const options = ref({ rebuild_toc: true, rebuild_pagination: true, naming_template: "" });
const detailVisible = ref(false);
const detail = ref<BidAssemblyTaskDetail | null>(null);
const elapsedSeconds = ref<number | null>(null);
let enabled = true;
let pollTimer: ReturnType<typeof setTimeout> | undefined;
let ticker: ReturnType<typeof setInterval> | undefined;

function stopPolling() { if (pollTimer) clearTimeout(pollTimer); pollTimer = undefined; }
function stopTicker() { if (ticker) clearInterval(ticker); ticker = undefined; }

const { data: projects } = useTable({
  core: { apiFn: BidProjectAPI.page, apiParams: { page_no: 1, page_size: 100 }, columnsFactory: (): ColumnOption[] => [] },
});
const projectOptions = computed(() => projects.value.filter((p) => p.id != null).map((p) => ({ label: p.name, value: p.id as number })));
const canSubmit = computed(() => selectedProjectId.value != null && selectedParts.value.length > 0 && !submitting.value);

const { columns, columnChecks, data, loading, error, pagination, getData, fetchData, refreshData, refreshCreate, replaceSearchParams, resetSearchParams, handleSizeChange, handleCurrentChange, getColumnConfig } = useTable({
  core: {
    apiFn: BidAssemblyAPI.page,
    apiParams: { page_no: 1, page_size: 10 },
    columnsFactory: (): ColumnOption<BidAssemblyTaskOut>[] => [
      { type: "globalIndex", width: 56, label: t("common.bid.index") },
      { prop: "name", label: t("common.bid.assembly.columnName"), minWidth: 160, showOverflowTooltip: true },
      { prop: "status", label: t("common.bid.assembly.columnStatus"), width: 150, formatter: (row) => renderStatus(row.status) },
      { prop: "check_summary", label: t("common.bid.assembly.columnChecks"), width: 120, formatter: (row) => checkSummary(row.check_summary) },
      { prop: "output_path", label: t("common.bid.assembly.columnOutput"), minWidth: 180, showOverflowTooltip: true, formatter: (row) => outputName(row) },
      { prop: "created_time", label: t("common.bid.assembly.columnCreatedTime"), width: 170, formatter: (row) => formatDateTime(row.created_time) },
      { prop: "operation", label: t("common.bid.operation"), width: 240, fixed: "right", align: "center", formatter: (row) => operationCell(row) },
    ],
  },
  hooks: { onSuccess: () => { syncPolling(); syncTicker(); } },
});

const activeTask = computed(() => data.value.find((row) => isActiveAssemblyStatus(row.status)) ?? null);
const elapsedLabel = computed(() => activeTask.value && elapsedSeconds.value != null ? formatElapsedDuration(elapsedSeconds.value) : "");
function refreshElapsed() { elapsedSeconds.value = activeTask.value ? elapsedSince(activeTask.value.created_time) : null; if (!activeTask.value) stopTicker(); }
function syncTicker() { if (!enabled || !activeTask.value) { stopTicker(); return; } if (!ticker) ticker = setInterval(refreshElapsed, 1000); }
function syncPolling() { stopPolling(); if (!enabled || !data.value.some((row) => isActiveAssemblyStatus(row.status))) return; pollTimer = setTimeout(() => void pollOnce(), POLL_INTERVAL); }
async function pollOnce() { if (!enabled) return; await fetchData(); syncTicker(); }

function renderStatus(status?: BidAssemblyStatus | null) {
  const tag = h(FaStatusTag, { type: status ? BID_ASSEMBLY_STATUS_TAG[status] : "info", label: status ? t(BID_ASSEMBLY_STATUS_LABEL[status]) : "—" });
  return status && isActiveAssemblyStatus(status) ? h("span", { class: "bid-assembly__status" }, [tag, h("small", elapsedLabel.value)]) : tag;
}
function checkSummary(summary?: BidAssemblyTaskOut["check_summary"]) {
  const entries = Object.values(summary ?? {}); const passed = entries.filter((entry) => entry.passed).length;
  return t("common.bid.assembly.checkSummary", { passed, total: entries.length });
}
function outputName(row: BidAssemblyTaskOut) { return row.status === "done" ? row.name || "—" : "—"; }

const showSearchBar = ref(true);
const searchBarRef = ref<InstanceType<typeof FaSearchBar> | null>(null);
const searchForm = ref<{ project_id?: number; status?: BidAssemblyStatus }>({});
const statusOptions = computed(() => (["draft", "running", "done", "failed"] as BidAssemblyStatus[]).map((status) => ({ label: t(BID_ASSEMBLY_STATUS_LABEL[status]), value: status })));
const searchItems = computed<SearchFormItem[]>(() => [
  { label: t("common.bid.assembly.projectLabel"), key: "project_id", type: "select", span: 8, props: { options: projectOptions.value, clearable: true } },
  { label: t("common.bid.assembly.columnStatus"), key: "status", type: "select", span: 8, props: { options: statusOptions.value, clearable: true } },
]);
async function handleSearch(form: { project_id?: number; status?: BidAssemblyStatus }) { await searchBarRef.value?.validate?.(); replaceSearchParams({ project_id: form.project_id || undefined, status: form.status || undefined }); await getData(); }
async function handleResetSearch() { searchForm.value = {}; await resetSearchParams(); }

function isPartSelected(id?: number | null) { return id != null && selectedParts.value.some((part) => part.id === id); }
function togglePart(part: BidPartDocOut) { if (part.id == null) return; selectedParts.value = isPartSelected(part.id) ? selectedParts.value.filter((item) => item.id !== part.id) : [...selectedParts.value, part]; }
function movePart(index: number, offset: -1 | 1) { const target = index + offset; if (target < 0 || target >= selectedParts.value.length) return; const next = selectedParts.value.slice(); const [item] = next.splice(index, 1); if (item) next.splice(target, 0, item); selectedParts.value = next; }
async function loadParts(projectId: number) { partsLoading.value = true; try { const res = await BidPartAPI.page({ project_id: projectId, page_no: 1, page_size: 100 }); parts.value = res.data.data?.items ?? []; } catch { parts.value = []; } finally { partsLoading.value = false; } }
function toggleChapter(id: number) { selectedChapterIds.value = selectedChapterIds.value.includes(id) ? selectedChapterIds.value.filter((value) => value !== id) : chapters.value.filter((chapter) => chapter.id === id || selectedChapterIds.value.includes(chapter.id)).map((chapter) => chapter.id); }
async function handleProjectChange(projectId: number | null) {
  const version = ++projectLoadVersion;
  selectedParts.value = []; parts.value = []; chapters.value = []; selectedChapterIds.value = [];
  if (projectId == null) return;
  chaptersLoading.value = true;
  await Promise.all([loadParts(projectId), (async () => {
    try { const result = await loadSucceededChapters(projectId); if (version === projectLoadVersion) chapters.value = result; }
    catch { if (version === projectLoadVersion) chapters.value = []; }
    finally { if (version === projectLoadVersion) chaptersLoading.value = false; }
  })()]);
}
async function handleCreate() {
  if (!canSubmit.value || selectedProjectId.value == null) return;
  submitting.value = true;
  try {
    await BidAssemblyAPI.create({ project_id: selectedProjectId.value, part_ids: selectedParts.value.map((part) => part.id as number), chapter_ids: chapters.value.filter((chapter) => selectedChapterIds.value.includes(chapter.id)).map((chapter) => chapter.id), options: { rebuild_toc: options.value.rebuild_toc, rebuild_pagination: options.value.rebuild_pagination, naming_template: options.value.naming_template.trim() || null } });
    ElMessage.success(t("common.bid.assembly.createSuccess")); await refreshCreate();
  } finally { submitting.value = false; }
}
function operationCell(row: BidAssemblyTaskOut) {
  const actions: TableOperationAction[] = [
    { key: "detail", label: t("common.bid.assembly.detail"), artType: "view", run: () => void openDetail(row) },
    { key: "retry", label: t("common.bid.assembly.retry"), artType: "more", icon: "ri:refresh-line", disabled: row.status !== "failed", run: () => void retryTask(row) },
    { key: "download", label: t("common.bid.assembly.download"), artType: "more", icon: "ri:download-2-line", disabled: row.status !== "done", run: () => void handleDownload(row) },
    { key: "delete", label: t("common.bid.assembly.delete"), artType: "delete", run: () => void deleteTask(row) },
  ];
  return renderTableOperationCell(actions, { wrapperClass: "inline-flex items-center justify-center gap-1 whitespace-nowrap" });
}
async function openDetail(row: BidAssemblyTaskOut) { if (row.id == null) return; const res = await BidAssemblyAPI.detail(row.id); detail.value = res.data.data ?? null; detailVisible.value = true; }
async function retryTask(row: BidAssemblyTaskOut) { if (row.id == null) return; try { await ElMessageBox.confirm(t("common.bid.assembly.retryConfirm", { name: row.name || "" }), t("common.bid.assembly.retryTitle"), { type: "warning", confirmButtonText: t("common.confirm"), cancelButtonText: t("common.cancel") }); } catch { return; } await BidAssemblyAPI.retry(row.id); ElMessage.success(t("common.bid.assembly.retrySuccess")); await refreshCreate(); }
async function handleDownload(row: BidAssemblyTaskOut) { if (row.id == null || row.status !== "done") { ElMessage.warning(t("common.bid.assembly.downloadUnavailable")); return; } try { const res = await BidAssemblyAPI.download(row.id); const filename = filenameFromDisposition(res.headers?.["content-disposition"] as string | undefined, `${row.name || "assembly"}-${row.id}.docx`); saveAs(res.data as Blob, filename); } catch { ElMessage.error(t("common.bid.assembly.downloadFailed")); } }
async function deleteTask(row: BidAssemblyTaskOut) { if (row.id == null) return; try { await ElMessageBox.confirm(t("common.bid.assembly.deleteConfirm", { name: row.name || "" }), t("common.bid.assembly.deleteTitle"), { type: "warning", confirmButtonText: t("common.confirm"), cancelButtonText: t("common.cancel") }); } catch { return; } await BidAssemblyAPI.remove(row.id); ElMessage.success(t("common.bid.assembly.deleteSuccess")); await refreshData(); }

watch(() => t("common.bid.assembly.columnName"), () => { const labels: Record<string, string> = { name: t("common.bid.assembly.columnName"), status: t("common.bid.assembly.columnStatus"), check_summary: t("common.bid.assembly.columnChecks"), output_path: t("common.bid.assembly.columnOutput"), created_time: t("common.bid.assembly.columnCreatedTime"), operation: t("common.bid.operation") }; for (const [prop, label] of Object.entries(labels)) { const config = getColumnConfig?.(prop); if (config) config.label = label; } });

let loaded = false;
onActivated(() => { enabled = true; if (loaded) void fetchData(); loaded = true; refreshElapsed(); syncTicker(); syncPolling(); });
onDeactivated(() => { enabled = false; stopPolling(); stopTicker(); });
onBeforeUnmount(() => { enabled = false; stopPolling(); stopTicker(); });
</script>

<style lang="scss" scoped>
.bid-assembly { gap: 12px; min-width: 0; overflow-y: auto; overscroll-behavior: contain; }
.bid-assembly__composer, .bid-assembly__records { flex: 0 0 auto; }
.bid-assembly__records { height: min(520px, 55vh); margin-top: 0; }
.bid-assembly__head, .bid-assembly__options { display: flex; flex-wrap: wrap; gap: var(--fa-space-2, 8px); align-items: center; }
.bid-assembly__title { margin: 0; font-size: 15px; font-weight: 600; }
.bid-assembly__hint { margin: 0; color: var(--fa-text-3, var(--el-text-color-secondary)); font-size: 13px; }
.bid-assembly__control { width: 100%; max-width: 360px; }
.bid-assembly__parts-picker { display: grid; grid-template-columns: minmax(220px, 1fr) minmax(240px, 1fr); gap: var(--fa-space-3, 12px); width: 100%; }
.bid-assembly__part-options, .bid-assembly__selected-parts { min-height: 96px; padding: var(--fa-space-2, 8px); border: 1px solid var(--fa-border, #e6e8ec); border-radius: var(--fa-radius-md, 12px); }
.bid-assembly__part-options { display: flex; flex-direction: column; gap: var(--fa-space-1, 4px); }
.bid-assembly__selected-parts { margin: 0; list-style: none; }
.bid-assembly__selected-part { display: flex; gap: var(--fa-space-1, 4px); align-items: center; min-height: 32px; }
.bid-assembly__part-index { flex: 0 0 22px; color: var(--fa-text-3); font-size: 12px; text-align: center; }
.bid-assembly__part-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; }
.bid-assembly__status { display: inline-flex; gap: var(--fa-space-1, 4px); align-items: center; }
.bid-assembly__status small { color: var(--fa-text-3); font-variant-numeric: tabular-nums; }
@media (max-width: 768px) { .bid-assembly__parts-picker { grid-template-columns: 1fr; } }
</style>
