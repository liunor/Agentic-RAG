<!-- 商务文件：格式件上传 → 同步解析空位 → 值映射 → 写回并下载（S3.2） -->
<template>
  <div class="fa-full-height bid-part">
    <FaWorkbench :side-width="320">
      <!-- 左：项目选择 + 格式件列表 -->
      <template #side>
        <ElCard
          class="fa-card bid-part__side"
          body-class="flex min-h-0 flex-col gap-3 p-4"
          :aria-label="t('common.bid.parts.title')"
        >
          <div class="bid-part__field">
            <label class="bid-part__label" for="bid-part-project">
              {{ t("common.bid.parts.projectLabel") }}
            </label>
            <ElSelect
              id="bid-part-project"
              v-model="selectedProjectId"
              class="bid-part__control"
              filterable
              :placeholder="t('common.bid.parts.projectPlaceholder')"
              :aria-label="t('common.bid.parts.projectLabel')"
              @change="handleProjectChange"
            >
              <ElOption
                v-for="project in projectOptions"
                :key="project.value"
                :label="project.label"
                :value="project.value"
              />
            </ElSelect>
          </div>

          <div class="bid-part__side-head">
            <span class="bid-part__label">{{ t("common.bid.parts.docListTitle") }}</span>
            <ElButton
              size="small"
              type="primary"
              plain
              :disabled="selectedProjectId == null"
              @click="uploadVisible = true"
            >
              <FaSvgIcon icon="ri:upload-cloud-2-line" class="mr-1" />
              {{ t("common.bid.parts.upload") }}
            </ElButton>
          </div>

          <ul v-loading="docsLoading" class="bid-part__docs">
            <li
              v-for="doc in docs"
              :key="doc.id ?? doc.filename"
              class="bid-part__doc"
              :class="{ 'is-active': doc.id === activeDocId }"
            >
              <button type="button" class="bid-part__doc-main" @click="selectDoc(doc)">
                <span class="bid-part__doc-name" :title="doc.name">{{ doc.name }}</span>
                <span class="bid-part__doc-meta">
                  <FaStatusTag
                    size="small"
                    :type="PART_PARSE_STATUS_TAG[doc.parse_status]"
                    :label="t(PART_PARSE_STATUS_LABEL[doc.parse_status])"
                  />
                  <span class="bid-part__doc-count">
                    {{ t("common.bid.parts.slotCount", { count: slotSummaryTotal(doc.slot_summary) }) }}
                  </span>
                </span>
              </button>
              <div class="bid-part__doc-actions">
                <ElButton
                  text
                  size="small"
                  :aria-label="t('common.bid.parts.reparse')"
                  @click="handleReparse(doc)"
                >
                  <FaSvgIcon icon="ri:refresh-line" />
                </ElButton>
                <ElButton
                  text
                  size="small"
                  :aria-label="t('common.bid.parts.delete')"
                  @click="handleDelete(doc)"
                >
                  <FaSvgIcon icon="ri:delete-bin-4-line" />
                </ElButton>
              </div>
            </li>
          </ul>

          <p v-if="!docs.length && !docsLoading" class="bid-part__hint">
            {{ t("common.bid.parts.docEmpty") }}
          </p>
        </ElCard>
      </template>

      <!-- 右：空位表 -->
      <ElCard class="fa-card bid-part__main" body-class="flex min-h-0 flex-col gap-3 p-4">
        <div class="bid-part__toolbar">
          <ElButton :disabled="selectedProjectId == null" @click="openProfile">
            <FaSvgIcon icon="ri:building-2-line" class="mr-1" />
            {{ t("common.bid.parts.profileAction") }}
          </ElButton>
          <ElButton
            type="primary"
            :loading="filling"
            :disabled="activeDocId == null"
            @click="handleFill"
          >
            <FaSvgIcon icon="ri:download-2-line" class="mr-1" />
            {{ t("common.bid.parts.fillAction") }}
          </ElButton>
          <span class="bid-part__hint bid-part__hint--inline">{{ t("common.bid.parts.fillHint") }}</span>
        </div>

        <template v-if="activeDoc">
          <div class="bid-part__doc-head">
            <span class="bid-part__doc-title" :title="activeDoc.name">{{ activeDoc.name }}</span>
            <span class="bid-part__hint">
              {{ t("common.bid.parts.slotSummary", { count: rows.length }) }}
            </span>
          </div>

          <div class="bid-part__table-wrap">
            <table class="bid-part__table">
              <thead>
                <tr>
                  <th scope="col" class="bid-part__col-kind">
                    {{ t("common.bid.parts.columnKind") }}
                  </th>
                  <th scope="col" class="bid-part__col-anchor">
                    {{ t("common.bid.parts.columnAnchor") }}
                  </th>
                  <th scope="col">{{ t("common.bid.parts.columnContext") }}</th>
                  <th scope="col" class="bid-part__col-source">
                    {{ t("common.bid.parts.columnSource") }}
                  </th>
                  <th scope="col" class="bid-part__col-value">
                    {{ t("common.bid.parts.columnValue") }}
                  </th>
                  <th scope="col" class="bid-part__col-status">
                    {{ t("common.bid.parts.columnStatus") }}
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="row in rows"
                  :key="row.id"
                  class="bid-part__row"
                  :class="{ 'is-offline': row.offline }"
                >
                  <td>
                    <FaStatusTag
                      size="small"
                      :type="PART_KIND_TAG[row.kind].type"
                      :effect="PART_KIND_TAG[row.kind].effect"
                      :label="t(PART_KIND_LABEL[row.kind])"
                    />
                  </td>
                  <td class="bid-part__cell-anchor" :title="row.anchor_text">
                    {{ row.anchor_text || "—" }}
                  </td>
                  <td class="bid-part__cell-context" :title="row.context_text">
                    {{ row.context_text || "—" }}
                  </td>
                  <td>
                    <!-- 盖章 / 签字是线下动作位：不提供值来源，写回时跳过 -->
                    <span v-if="row.offline" class="bid-part__offline">
                      {{ t("common.bid.parts.sourceOffline") }}
                    </span>
                    <ElSelect
                      v-else
                      v-model="row.value_source"
                      class="bid-part__source"
                      :aria-label="t('common.bid.parts.columnSource')"
                      @change="() => handleSourceChange(row)"
                    >
                      <ElOption
                        v-for="option in sourceOptions"
                        :key="option.value"
                        :label="option.label"
                        :value="option.value"
                      />
                    </ElSelect>
                  </td>
                  <td>
                    <div class="bid-part__value-cell">
                      <ElSelect
                        v-if="row.value_source === 'enterprise_fact'"
                        v-model="row.value_key"
                        class="bid-part__value-key"
                        :aria-label="t('common.bid.parts.valueKeyLabel')"
                        @change="() => markMapped(row)"
                      >
                        <ElOption v-for="key in profileKeys" :key="key" :label="key" :value="key" />
                      </ElSelect>
                      <ElInput
                        v-model="row.value_text"
                        class="bid-part__value-input"
                        :disabled="row.offline"
                        :placeholder="valuePlaceholder(row)"
                        :aria-label="t('common.bid.parts.columnValue')"
                        @input="() => markMapped(row)"
                      />
                    </div>
                  </td>
                  <td>
                    <FaStatusTag
                      size="small"
                      :type="PART_SLOT_STATUS_TAG[row.status]"
                      :label="t(PART_SLOT_STATUS_LABEL[row.status])"
                    />
                  </td>
                </tr>
              </tbody>
            </table>

            <p v-if="!rows.length" class="bid-part__hint">{{ t("common.bid.parts.slotEmpty") }}</p>
          </div>
        </template>

        <FaEmptyState
          v-else
          icon="ri:file-edit-line"
          :title="t('common.bid.parts.slotPanelEmpty')"
          :description="t('common.bid.parts.slotPanelEmptyDesc')"
        />
      </ElCard>
    </FaWorkbench>

    <BidPartUploadDialog
      v-model="uploadVisible"
      :project-id="selectedProjectId"
      @uploaded="handleUploaded"
    />
    <BidPartProfileDialog
      v-model="profileVisible"
      :rows="profileRows"
      :saving="profileSaving"
      @save="handleSaveProfile"
    />
  </div>
</template>

<script setup lang="ts">
import { h } from "vue";
import { useI18n } from "vue-i18n";
import { ElMessage, ElMessageBox } from "element-plus";
import { saveAs } from "file-saver";
import BidPartAPI from "@/api/module_bid/part";
import BidProjectAPI from "@/api/module_bid/project";
import type {
  BidPartDocDetail,
  BidPartDocOut,
  BidPartFillCheck,
  BidPartSlotOut,
} from "@/api/module_bid/types";
import { useTable } from "@/hooks/core/useTable";
import type { ColumnOption } from "@/types/component";
import { filenameFromDisposition } from "@/views/module_bid/writing/utils";
import {
  PART_KIND_LABEL,
  PART_KIND_TAG,
  PART_PARSE_STATUS_LABEL,
  PART_PARSE_STATUS_TAG,
  PART_SELECTABLE_SOURCES,
  PART_SLOT_STATUS_LABEL,
  PART_SLOT_STATUS_TAG,
  PART_VALUE_SOURCE_LABEL,
} from "./labels";
import {
  extractFillCheck,
  isDateSlotKind,
  isValidDateValue,
  slotSummaryTotal,
  toSlotRow,
  toSlotUpdateItems,
  type BidPartProfileRow,
  type BidPartSlotRow,
} from "./utils";
import BidPartUploadDialog from "./components/BidPartUploadDialog.vue";
import BidPartProfileDialog from "./components/BidPartProfileDialog.vue";

defineOptions({
  // 与菜单 route_name 一致：KeepAlive 的 include/exclude 按组件 name 匹配
  name: "BidPartLibrary",
  inheritAttrs: false,
});

const { t } = useI18n();

// --- 状态 ---------------------------------------------------------------

const selectedProjectId = ref<number | null>(null);
const docs = ref<BidPartDocOut[]>([]);
const docsLoading = ref(false);
const activeDocId = ref<number | null>(null);
const activeDoc = ref<BidPartDocDetail | null>(null);
/** 空位行：页面上的可编辑视图模型（后端返回的是只读契约）。 */
const rows = ref<BidPartSlotRow[]>([]);
const filling = ref(false);
const uploadVisible = ref(false);
const profileVisible = ref(false);
const profileSaving = ref(false);
const profile = ref<Record<string, string>>({});
const profileRows = ref<BidPartProfileRow[]>([]);

// --- 派生数据 -------------------------------------------------------------

/** 项目下拉数据源：本项目列表（与方案生成页同一取数口径）。 */
const { data: projects } = useTable({
  core: {
    apiFn: BidProjectAPI.page,
    apiParams: { page_no: 1, page_size: 100 },
    columnsFactory: (): ColumnOption[] => [],
  },
});

const projectOptions = computed(() =>
  projects.value
    .filter((project) => project.id != null)
    .map((project) => ({ label: project.name, value: project.id as number }))
);

const sourceOptions = computed(() =>
  PART_SELECTABLE_SOURCES.map((source) => ({
    label: t(PART_VALUE_SOURCE_LABEL[source]),
    value: source,
  }))
);

/** 档案键：enterprise_fact 来源的空位按档案键取值。 */
const profileKeys = computed(() => Object.keys(profile.value));

// --- 列表数据 -------------------------------------------------------------

/**
 * 格式件列表：左侧栏按项目过滤，不分页（单个项目的格式件数量有限）。
 */
async function loadDocs(projectId: number) {
  docsLoading.value = true;
  try {
    const res = await BidPartAPI.page({ page_no: 1, page_size: 50, project_id: projectId });
    docs.value = res.data.data?.items ?? [];
  } catch {
    docs.value = [];
  } finally {
    docsLoading.value = false;
  }
}

/** 投标主体档案：enterprise_fact 值来源的取值字典。 */
async function loadProfile(projectId: number) {
  try {
    const res = await BidPartAPI.profile(projectId);
    const dict = res.data.data?.profile ?? {};
    profile.value = dict;
    profileRows.value = Object.entries(dict).map(([key, value]) => ({ key, value }));
  } catch {
    profile.value = {};
    profileRows.value = [];
  }
}

// --- 项目切换 -------------------------------------------------------------

async function handleProjectChange(projectId: number | null) {
  activeDocId.value = null;
  activeDoc.value = null;
  rows.value = [];
  profile.value = {};
  profileRows.value = [];
  docs.value = [];
  if (projectId == null) return;
  await Promise.all([loadDocs(projectId), loadProfile(projectId)]);
}

// --- 格式件选择与操作 -----------------------------------------------------

/** 后端详情（含空位清单）落到页面状态。 */
function applyDetail(detail?: BidPartDocDetail | null) {
  if (!detail) {
    activeDoc.value = null;
    rows.value = [];
    return;
  }
  activeDoc.value = detail;
  rows.value = (detail.slots ?? []).map(toSlotRow);
}

async function selectDoc(doc: BidPartDocOut) {
  const id = doc.id;
  if (id == null) return;
  activeDocId.value = id;
  try {
    const res = await BidPartAPI.detail(id);
    applyDetail(res.data.data);
  } catch {
    activeDoc.value = null;
    rows.value = [];
  }
}

/** 上传成功：后端已同步解析，直接用返回的详情刷新空位表。 */
async function handleUploaded(detail: BidPartDocDetail) {
  activeDocId.value = detail.id ?? null;
  applyDetail(detail);
  const projectId = selectedProjectId.value;
  if (projectId != null) await loadDocs(projectId);
}

/** 重新解析：同步返回新空位清单（不轮询）。 */
async function handleReparse(doc: BidPartDocOut) {
  const id = doc.id;
  if (id == null) return;
  const res = await BidPartAPI.reparse(id);
  activeDocId.value = id;
  applyDetail(res.data.data);
  const projectId = selectedProjectId.value;
  if (projectId != null) await loadDocs(projectId);
  ElMessage.success(t("common.bid.parts.reparseSuccess"));
}

/** 删除格式件：物理删除（含空位与写回产物），二次确认。 */
async function handleDelete(doc: BidPartDocOut) {
  const id = doc.id;
  if (id == null) return;
  try {
    await ElMessageBox.confirm(
      t("common.bid.parts.deleteConfirm", { name: doc.name }),
      t("common.bid.parts.deleteTitle"),
      {
        type: "warning",
        confirmButtonText: t("common.confirm"),
        cancelButtonText: t("common.cancel"),
      }
    );
  } catch {
    return;
  }

  await BidPartAPI.remove(id);
  if (activeDocId.value === id) {
    activeDocId.value = null;
    activeDoc.value = null;
    rows.value = [];
  }
  const projectId = selectedProjectId.value;
  if (projectId != null) await loadDocs(projectId);
}

// --- 空位映射 -------------------------------------------------------------

/** 值来源变更：自动来源带值键（basic_info 固定 project_name，档案来源取档案键）。 */
function handleSourceChange(row: BidPartSlotRow) {
  if (row.value_source === "basic_info") {
    row.value_key = "project_name";
  } else if (row.value_source === "enterprise_fact") {
    row.value_key = row.value_key ?? defaultProfileKey();
  } else {
    row.value_key = null;
  }
  markMapped(row);
}

/** 档案键缺省值：优先 bidder_name（后端自动映射用的键），否则取首个档案键。 */
function defaultProfileKey(): string {
  const keys = profileKeys.value;
  if (keys.includes("bidder_name")) return "bidder_name";
  return keys[0] ?? "bidder_name";
}

/** 人工改动值即视为已映射：写回只写 mapped 空位。 */
function markMapped(row: BidPartSlotRow) {
  if (row.offline) return;
  row.status = "mapped";
}

/** 日期类空位的输入提示。 */
function valuePlaceholder(row: BidPartSlotRow): string {
  if (isDateSlotKind(row.kind)) return t("common.bid.parts.datePlaceholder");
  return t("common.bid.parts.valuePlaceholder");
}

/** 保存空位值：状态以服务端返回为准。 */
async function saveSlots(): Promise<boolean> {
  const doc = activeDoc.value;
  if (!doc || doc.id == null) return false;

  for (const row of rows.value) {
    if (row.offline) continue;
    const value = row.value_text.trim();
    if (isDateSlotKind(row.kind) && value && !isValidDateValue(value)) {
      ElMessage.warning(t("common.bid.parts.dateInvalid", { value: row.value_text }));
      return false;
    }
  }

  const items = toSlotUpdateItems(rows.value);
  if (!items.length) return true;
  const res = await BidPartAPI.updateSlots(doc.id, { items });
  const saved: BidPartSlotOut[] = res.data.data ?? [];
  if (saved.length) {
    rows.value = rows.value.map((row) => {
      const updated = saved.find((slot) => slot.id === row.id);
      return updated ? toSlotRow(updated) : row;
    });
  }
  return true;
}

// --- 投标主体档案 ---------------------------------------------------------

async function openProfile() {
  const projectId = selectedProjectId.value;
  if (projectId == null) {
    ElMessage.warning(t("common.bid.parts.projectRequired"));
    return;
  }
  await loadProfile(projectId);
  profileVisible.value = true;
}

/** 保存档案：后端是全量替换，这里按行组装键值对。 */
async function handleSaveProfile(nextRows: BidPartProfileRow[]) {
  const projectId = selectedProjectId.value;
  if (projectId == null) return;
  profileSaving.value = true;
  try {
    const payload: Record<string, string> = {};
    for (const row of nextRows) {
      const key = row.key.trim();
      if (!key) continue;
      payload[key] = row.value ?? "";
    }
    const res = await BidPartAPI.updateProfile(projectId, { profile: payload });
    const saved = res.data.data?.profile ?? payload;
    profile.value = saved;
    profileRows.value = Object.entries(saved).map(([key, value]) => ({ key, value }));
    profileVisible.value = false;
    ElMessage.success(t("common.bid.parts.profileSaveSuccess"));
  } finally {
    profileSaving.value = false;
  }
}

// --- 写回并下载 -----------------------------------------------------------

/** 写回自检不通过：把差异详情原样展示，不产出下载。 */
function showCheckFailed(check?: BidPartFillCheck | null) {
  const details = check?.details ?? [];
  const lines = details.length
    ? details.map((detail) => h("div", detail))
    : [h("div", t("common.bid.parts.checkFailedDesc"))];
  const message = h("div", { class: "bid-part-check" }, [
    h("p", { class: "bid-part-check__summary" }, t("common.bid.parts.checkFailedSummary")),
    ...lines,
  ]);
  ElMessageBox.alert(message, t("common.bid.parts.checkFailedTitle"), {
    type: "error",
    confirmButtonText: t("common.confirm"),
  }).catch(() => undefined);
}

/** 写回产物下载：文件名取后端 Content-Disposition。 */
async function downloadFilled(docId: number, name: string) {
  try {
    const res = await BidPartAPI.download(docId);
    const blob = res.data as Blob;
    const filename = filenameFromDisposition(
      res.headers?.["content-disposition"] as string | undefined,
      `${name}-${docId}.docx`
    );
    saveAs(blob, filename);
    ElMessage.success(t("common.bid.parts.downloadSuccess"));
  } catch {
    ElMessage.error(t("common.bid.parts.downloadFailed"));
  }
}

/** 写回并下载：先保存空位值，再写回；自检通过才产出 docx。 */
async function handleFill() {
  const doc = activeDoc.value;
  if (!doc || doc.id == null) return;
  const docId = doc.id;
  const docName = doc.name;

  filling.value = true;
  try {
    let saved = false;
    try {
      saved = await saveSlots();
    } catch {
      saved = false;
    }
    if (!saved) return;

    const res = await BidPartAPI.fill(docId);
    const result = res.data.data;
    if (!result) return;
    if (!result.check?.ok) {
      showCheckFailed(result.check);
      return;
    }
    if (result.missed?.length) {
      ElMessage.warning(t("common.bid.parts.missedHint", { count: result.missed.length }));
    }
    ElMessage.success(
      t("common.bid.parts.fillSuccess", {
        filled: result.filled_count,
        skipped: result.skipped_count,
      })
    );
    await downloadFilled(docId, docName);

    // 写回后空位状态变为已写回：重新拉取详情刷新页面状态
    try {
      const detail = await BidPartAPI.detail(docId);
      applyDetail(detail.data.data);
    } catch {
      // 刷新失败不影响已完成的写回与下载
    }
  } catch (error) {
    const check = extractFillCheck(error);
    if (check && !check.ok) {
      showCheckFailed(check);
      return;
    }
    ElMessage.error(t("common.bid.parts.fillFailed"));
  } finally {
    filling.value = false;
  }
}

// --- KeepAlive 生命周期 ----------------------------------------------------

// KeepAlive：页面失活时 useTable 内部会取消在途请求，恢复后刷新列表
let loaded = false;
onActivated(() => {
  if (loaded) {
    const projectId = selectedProjectId.value;
    if (projectId != null) void loadDocs(projectId);
  }
  loaded = true;
});
</script>

<style lang="scss" scoped>
.bid-part__side,
.bid-part__main {
  min-width: 0;
  min-height: 0;
}

.bid-part__field {
  display: flex;
  flex-direction: column;
  gap: var(--fa-space-1, 4px);
}

.bid-part__label {
  font-size: 13px;
  color: var(--fa-text-2, var(--el-text-color-secondary));
}

.bid-part__control {
  width: 100%;
}

.bid-part__side-head {
  display: flex;
  gap: var(--fa-space-2, 8px);
  align-items: center;
  justify-content: space-between;
}

.bid-part__docs {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: var(--fa-space-1, 4px);
  min-height: 0;
  margin: 0;
  padding: 0;
  overflow-y: auto;
  list-style: none;
}

.bid-part__doc {
  display: flex;
  gap: var(--fa-space-1, 4px);
  align-items: center;
  padding: var(--fa-space-2, 8px);
  border: 1px solid transparent;
  border-radius: var(--fa-radius-md, 12px);
  transition: background-color 0.2s ease, border-color 0.2s ease;
}

.bid-part__doc:hover {
  background-color: var(--el-fill-color-lighter);
}

.bid-part__doc.is-active {
  border-color: var(--el-color-primary-light-7, #c6c2ff);
  background-color: var(--el-color-primary-light-9, #f0eeff);
}

.bid-part__doc-main {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  text-align: left;
  cursor: pointer;
}

.bid-part__doc-name {
  overflow: hidden;
  font-size: 14px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.bid-part__doc-meta {
  display: flex;
  gap: var(--fa-space-2, 8px);
  align-items: center;
}

.bid-part__doc-count {
  font-size: 12px;
  color: var(--fa-text-3, var(--el-text-color-placeholder));
  font-variant-numeric: tabular-nums;
}

.bid-part__doc-actions {
  display: inline-flex;
  flex: 0 0 auto;
  gap: 2px;
}

.bid-part__toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: var(--fa-space-2, 8px);
  align-items: center;
}

.bid-part__doc-head {
  display: flex;
  flex-wrap: wrap;
  gap: var(--fa-space-2, 8px);
  align-items: baseline;
  justify-content: space-between;
}

.bid-part__doc-title {
  overflow: hidden;
  font-size: 15px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.bid-part__hint {
  margin: 0;
  font-size: 13px;
  color: var(--fa-text-3, var(--el-text-color-secondary));
}

.bid-part__hint--inline {
  margin-left: var(--fa-space-1, 4px);
}

.bid-part__table-wrap {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
}

.bid-part__table {
  width: 100%;
  border-collapse: collapse;
  table-layout: fixed;
}

.bid-part__table th {
  padding: var(--fa-space-2, 8px);
  border-bottom: 1px solid var(--fa-border, #e6e8ec);
  font-size: 13px;
  font-weight: 600;
  color: var(--fa-text-2, var(--el-text-color-secondary));
  text-align: left;
}

.bid-part__table td {
  padding: var(--fa-space-2, 8px);
  border-bottom: 1px solid var(--fa-border-subtle, #eef0f3);
  font-size: 13px;
  vertical-align: middle;
}

.bid-part__row.is-offline {
  background-color: var(--el-fill-color-lighter);
}

.bid-part__col-kind {
  width: 108px;
}

.bid-part__col-anchor {
  width: 160px;
}

.bid-part__col-source {
  width: 148px;
}

.bid-part__col-value {
  width: 220px;
}

.bid-part__col-status {
  width: 96px;
}

.bid-part__cell-anchor,
.bid-part__cell-context {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.bid-part__cell-context {
  color: var(--fa-text-2, var(--el-text-color-secondary));
}

.bid-part__offline {
  font-size: 13px;
  color: var(--fa-text-3, var(--el-text-color-placeholder));
}

.bid-part__source {
  width: 100%;
}

.bid-part__value-cell {
  display: flex;
  gap: var(--fa-space-1, 4px);
  align-items: center;
}

.bid-part__value-key {
  flex: 0 0 120px;
}

.bid-part__value-input {
  flex: 1 1 auto;
  min-width: 0;
}
</style>
