<!-- 标书素材库：上传 → 切章 → 人工核对章节（P1） -->
<template>
  <div class="fa-full-height">
    <FaSearchBar
      v-show="showSearchBar"
      ref="searchBarRef"
      v-model="searchForm"
      :items="materialSearchItems"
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

    <ElCard
      class="fa-table-card"
      :aria-label="t('common.bid.material.title')"
      :style="{ 'margin-top': showSearchBar ? '12px' : '0' }"
    >
      <FaTableHeader
        v-model:columns="columnChecks"
        v-model:showSearchBar="showSearchBar"
        :loading="loading"
        @refresh="refreshData"
      >
        <template #left>
          <ElButton type="primary" @click="openUpload">
            <FaSvgIcon icon="ri:upload-cloud-2-line" class="mr-2" />
            {{ t("common.bid.material.upload") }}
          </ElButton>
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
            icon="ri:archive-line"
            :title="t('common.bid.material.empty')"
            :description="t('common.bid.material.emptyDesc')"
          >
            <ElButton type="primary" size="small" @click="openUpload">
              {{ t("common.bid.material.upload") }}
            </ElButton>
          </FaEmptyState>
        </template>
      </FaTable>
    </ElCard>

    <BidMaterialUploadDialog v-model="uploadVisible" @uploaded="handleUploaded" />
    <BidMaterialEditDialog v-model="editVisible" :material="editingMaterial" @saved="handleSaved" />
    <BidMaterialDetailDialog
      v-model="detailVisible"
      :material="detailMaterial"
      @preview="handlePreviewRequest"
    />
    <BidMaterialExtractionPreviewDialog
      v-model="previewVisible"
      :material="previewMaterial"
      @changed="handlePreviewChanged"
    />

  </div>
</template>

<script setup lang="ts">
import { h } from "vue";
import { useI18n } from "vue-i18n";
import { ElMessage, ElMessageBox } from "element-plus";
import BidMaterialAPI from "@/api/module_bid/material";
import type { BidMaterialExtractStatus, BidMaterialOut } from "@/api/module_bid/types";
import { useTable } from "@/hooks/core/useTable";
import { formatDateTime } from "@utils/common";
import { renderTableOperationCell, type TableOperationAction } from "@utils/table";
import type { ColumnOption } from "@/types/component";
import type { SearchFormItem } from "@/components/forms/fa-search-bar/index.vue";
import FaSearchBar from "@/components/forms/fa-search-bar/index.vue";
import FaTableHeader from "@/components/tables/fa-table-header/index.vue";
import FaStatusTag from "@/components/display/fa-status-tag/index.vue";
import { formatFileSize } from "./utils";
import BidMaterialUploadDialog from "./components/BidMaterialUploadDialog.vue";
import BidMaterialEditDialog from "./components/BidMaterialEditDialog.vue";
import BidMaterialDetailDialog from "./components/BidMaterialDetailDialog.vue";
import BidMaterialExtractionPreviewDialog from "./components/BidMaterialExtractionPreviewDialog.vue";


defineOptions({
  // 与菜单 route_name 一致：KeepAlive 的 include/exclude 按组件 name 匹配
  name: "BidMaterialLibrary",
  inheritAttrs: false,
});

const { t } = useI18n();

type MaterialSearchForm = {
  title?: string;
  source_project_name?: string;
  extract_status?: BidMaterialExtractStatus;
};

const searchForm = ref<MaterialSearchForm>({
  title: undefined,
  source_project_name: undefined,
  extract_status: undefined,
});

const showSearchBar = ref(true);
const searchBarRef = ref<InstanceType<typeof FaSearchBar> | null>(null);
const searchBarRules: Record<string, unknown> = {};

const uploadVisible = ref(false);
const editVisible = ref(false);
const detailVisible = ref(false);
const previewVisible = ref(false);
const editingMaterial = ref<BidMaterialOut | null>(null);
const detailMaterial = ref<BidMaterialOut | null>(null);
const previewMaterial = ref<BidMaterialOut | null>(null);


const extractStatusOptions = computed(() => [
  { label: t("common.bid.material.extractPending"), value: "pending" },
  { label: t("common.bid.material.extractParsed"), value: "parsed" },
  { label: t("common.bid.material.extractFailed"), value: "failed" },
]);

const materialSearchItems = computed<SearchFormItem[]>(() => [
  {
    label: t("common.bid.material.searchTitle"),
    key: "title",
    type: "input",
    placeholder: t("common.bid.material.searchTitlePlaceholder"),
    clearable: true,
    span: 8,
  },
  {
    label: t("common.bid.material.searchSource"),
    key: "source_project_name",
    type: "input",
    placeholder: t("common.bid.material.searchSourcePlaceholder"),
    clearable: true,
    span: 8,
  },
  {
    label: t("common.bid.material.searchExtractStatus"),
    key: "extract_status",
    type: "select",
    props: {
      placeholder: t("common.bid.material.searchExtractStatusPlaceholder"),
      options: extractStatusOptions.value,
      clearable: true,
    },
    span: 8,
  },
]);

function renderExtractStatus(status?: BidMaterialExtractStatus) {
  if (status === "parsed") {
    return h(FaStatusTag, { type: "success", label: t("common.bid.material.extractParsed") });
  }
  if (status === "failed") {
    return h(FaStatusTag, { type: "danger", label: t("common.bid.material.extractFailed") });
  }
  return h(FaStatusTag, { type: "info", label: t("common.bid.material.extractPending") });
}

function renderMaterialStatus(status?: number) {
  return status === 1
    ? h(FaStatusTag, { type: "info", label: t("common.bid.material.statusDisabled") })
    : h(FaStatusTag, { type: "success", label: t("common.bid.material.statusNormal") });
}

function buildMaterialRowActions(row: BidMaterialOut): TableOperationAction[] {
  return [
    {
      key: "detail",
      label: t("common.bid.material.detail"),
      artType: "view",
      run: () => openDetail(row),
    },
    {
      key: "edit",
      label: t("common.bid.material.edit"),
      artType: "edit",
      icon: "ri:edit-2-line",
      run: () => openEdit(row),
    },
    {
      key: "reextract",
      label: t("common.bid.material.reextract"),
      artType: "more",
      icon: "ri:refresh-line",
      run: () => handleReextract(row),
    },

    {
      key: "delete",
      label: t("common.bid.material.delete"),
      artType: "delete",
      icon: "ri:delete-bin-4-line",
      run: () => handleDelete(row),
    },
  ];
}

function formatMaterialOperationCell(row: BidMaterialOut) {
  return renderTableOperationCell(buildMaterialRowActions(row), {
    wrapperClass:
      "inline-flex items-center justify-center gap-1 whitespace-nowrap material-table-actions",
  });
}

const {
  columns,
  columnChecks,
  data,
  loading,
  error,
  pagination,
  getData,
  replaceSearchParams,
  resetSearchParams,
  handleSizeChange,
  handleCurrentChange,
  refreshData,
  refreshCreate,
  refreshUpdate,
  refreshRemove,
  getColumnConfig,
} = useTable({
  core: {
    apiFn: BidMaterialAPI.page,
    apiParams: {
      page_no: 1,
      page_size: 10,
    },
    columnsFactory: (): ColumnOption<BidMaterialOut>[] => [
      { type: "globalIndex", width: 56, label: t("common.bid.index") },
      {
        prop: "title",
        label: t("common.bid.material.columnTitle"),
        minWidth: 180,
        showOverflowTooltip: true,
      },
      {
        prop: "source_project_name",
        label: t("common.bid.material.columnSource"),
        minWidth: 160,
        showOverflowTooltip: true,
      },
      {
        prop: "chapter_count",
        label: t("common.bid.material.columnChapterCount"),
        width: 100,
        align: "right",
      },
      {
        prop: "file_size",
        label: t("common.bid.material.columnFileSize"),
        width: 110,
        align: "right",
        formatter: (row: BidMaterialOut) => formatFileSize(row.file_size, t),
      },
      {
        prop: "extract_status",
        label: t("common.bid.material.columnExtractStatus"),
        width: 110,
        formatter: (row: BidMaterialOut) => renderExtractStatus(row.extract_status),
      },
      {
        prop: "status",
        label: t("common.bid.material.columnStatus"),
        width: 90,
        formatter: (row: BidMaterialOut) => renderMaterialStatus(row.status),
      },
      {
        prop: "created_time",
        label: t("common.bid.material.columnCreatedTime"),
        width: 180,
        showOverflowTooltip: true,
        formatter: (row: BidMaterialOut) => formatDateTime(row.created_time),
      },
      {
        prop: "operation",
        label: t("common.bid.operation"),
        width: 200,
        fixed: "right",
        align: "center",
        formatter: (row: BidMaterialOut) => formatMaterialOperationCell(row),
      },
    ],
  },
});

/** 切换语言时同步刷新表头文案（列设置保持不变） */
watch(
  () => t("common.bid.material.columnTitle"),
  () => {
    const labels: Record<string, string> = {
      title: t("common.bid.material.columnTitle"),
      source_project_name: t("common.bid.material.columnSource"),
      chapter_count: t("common.bid.material.columnChapterCount"),
      file_size: t("common.bid.material.columnFileSize"),
      extract_status: t("common.bid.material.columnExtractStatus"),
      status: t("common.bid.material.columnStatus"),
      created_time: t("common.bid.material.columnCreatedTime"),
      operation: t("common.bid.operation"),
    };
    for (const [prop, label] of Object.entries(labels)) {
      const config = getColumnConfig?.(prop);
      if (config) config.label = label;
    }
  }
);

function buildMaterialReplaceParams(p: MaterialSearchForm): Record<string, unknown> {
  return {
    title: p.title || undefined,
    source_project_name: p.source_project_name || undefined,
    extract_status: p.extract_status || undefined,
  };
}

async function handleSearchBarSearch(params: MaterialSearchForm) {
  await searchBarRef.value?.validate?.();
  replaceSearchParams(buildMaterialReplaceParams(params));
  await getData();
}

async function onResetSearch() {
  searchForm.value = {
    title: undefined,
    source_project_name: undefined,
    extract_status: undefined,
  };
  await resetSearchParams();
}

function openUpload() {
  uploadVisible.value = true;
}

function openEdit(row: BidMaterialOut) {
  editingMaterial.value = row;
  editVisible.value = true;
}

function openDetail(row: BidMaterialOut) {
  detailMaterial.value = row;
  detailVisible.value = true;
}

/** 详情弹窗请求打开分流对照预览（只读） */
function handlePreviewRequest(row: BidMaterialOut | null) {
  if (!row) return;
  previewMaterial.value = row;
  previewVisible.value = true;
}

async function handleUploaded() {

  await refreshCreate();
}

/** 编辑保存：保持当前页，仅清当前搜索缓存 */
async function handleSaved() {
  await refreshUpdate();
}

/** 预览确认/撤销后：素材的章节数 / 切章状态可能变化，整表刷新 */
async function handlePreviewChanged() {
  await refreshData();
}


/** 后端 409：章节已被生成引用过，重切被拒绝（拦截器已展示后端 msg，这里补充业务提示） */
function isConflictError(error: unknown): boolean {
  const code = (error as { code?: unknown } | null | undefined)?.code;
  return code === 409;
}

/** 重新切章：章节已被生成引用过时后端返回 409，拦截器已提示后端 msg，这里补充业务说明 */
async function handleReextract(row: BidMaterialOut) {
  const id = row.id;
  if (id == null) return;
  try {
    await ElMessageBox.confirm(
      t("common.bid.material.reextractConfirm"),
      t("common.bid.material.reextractTitle"),
      {
        type: "warning",
        confirmButtonText: t("common.confirm"),
        cancelButtonText: t("common.cancel"),
      }
    );
  } catch {
    return;
  }

  try {
    await BidMaterialAPI.reextract(id);
    ElMessage.success(t("common.bid.material.reextractSuccess"));
    await refreshData();
  } catch (error) {
    if (isConflictError(error)) {
      ElMessage.warning(t("common.bid.material.reextractHint"));
    }
  }
}

/** 删除素材：物理删除（含全部章节），二次确认 */
async function handleDelete(row: BidMaterialOut) {
  const id = row.id;
  if (id == null) return;
  try {
    await ElMessageBox.confirm(
      t("common.bid.material.deleteConfirm", { name: row.title }),
      t("common.bid.material.deleteTitle"),
      {
        type: "warning",
        confirmButtonText: t("common.confirm"),
        cancelButtonText: t("common.cancel"),
      }
    );
  } catch {
    return;
  }

  await BidMaterialAPI.remove(id);
  await refreshRemove();
}

// KeepAlive：页面失活时 useTable 内部会取消在途请求，恢复后刷新列表
let loaded = false;
onActivated(() => {
  if (loaded) void getData();
  loaded = true;
});
</script>
