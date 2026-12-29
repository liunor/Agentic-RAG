<!-- 知识分类管理：分类树维护，复用 Fa 组件；无按钮级权限 -->
<template>
  <div class="fa-full-height">
    <FaSearchBar
      v-show="showSearchBar"
      ref="searchBarRef"
      v-model="searchForm"
      :items="categorySearchItems"
      :rules="searchBarRules"
      :is-expand="false"
      :show-expand="true"
      :show-reset="true"
      :show-search="true"
      :default-expanded="false"
      @search="handleSearchBarSearch"
      @reset="onResetSearch"
    />

    <ElCard class="fa-table-card" :style="{ 'margin-top': showSearchBar ? '12px' : '0' }">
      <FaTableHeader
        v-model:columns="columnChecks"
        v-model:showSearchBar="showSearchBar"
        :loading="loading"
        @refresh="refreshData"
      >
        <template #left>
          <div class="flex items-center gap-2">
            <ElButton type="primary" :loading="createLoading" @click="handleAdd">新增分类</ElButton>
            <ElButton
              type="danger"
              plain
              :disabled="selectedIds.length === 0"
              :loading="batchDeleting"
              @click="handleBatchDelete"
            >
              删除{{ selectedIds.length ? `(${selectedIds.length})` : "" }}
            </ElButton>
          </div>
        </template>
      </FaTableHeader>

      <FaTable
        mobile-cards
        ref="faTableRef"
        :loading="loading"
        :data="data"
        :columns="columns"
        :pagination="pagination"
        @selection-change="onTableSelectionChange"
        @pagination:size-change="handleSizeChange"
        @pagination:current-change="handleCurrentChange"
        :error="error"
        @retry="getData"
      />
    </ElCard>

    <FaDialog
      v-model="dialogVisible.visible"
      :title="dialogVisible.title"
      dialog-class="crud-embed-dialog"
      modal-class="crud-embed-dialog"
      :form-mode="dialogVisible.type"
      :confirm-loading="submitLoading"
      @cancel="handleCloseDialog"
      @confirm="dialogVisible.type === 'detail' ? handleCloseDialog() : handleSubmit()"
      :size="dialogVisible.type === 'detail' ? 'md' : 'lg'"
    >
      <template v-if="dialogVisible.type === 'detail'">
        <FaDescriptions
          :column="2"
          :data="detailFormData"
          :items="categoryDetailItems"
          label-width="100px"
          max-height="70vh"
        >
          <template #parent_id="{ row }">
            <span>{{ parentName((row as CategoryTable)?.parent_id) }}</span>
          </template>
        </FaDescriptions>
      </template>
      <template v-else>
        <FaForm
          scrollbar
          max-height="70vh"
          ref="dataFormRef"
          v-model="formData"
          :items="categoryDialogFormItems"
          :rules="rules"
          label-suffix=":"
          :label-width="100"
          label-position="right"
          :span="24"
          :gutter="16"
          :show-reset="false"
          :show-submit="false"
          class="crud-dialog-art-form"
        />
      </template>
    </FaDialog>
  </div>
</template>

<script setup lang="ts">
import { useCrudForm } from "@/hooks/core/useCrudForm";
import { renderTableOperationCell, type TableOperationAction } from "@utils";
import CategoryAPI, { type CategoryForm, type CategoryPageQuery, type CategoryTable } from "@/api/module_knowledge/category";
import type { SearchFormItem } from "@/components/forms/fa-search-bar/index.vue";
import type FaSearchBar from "@/components/forms/fa-search-bar/index.vue";
import type { FormItem } from "@/components/forms/fa-form/index.vue";
import FaForm from "@/components/forms/fa-form/index.vue";
import FaDescriptions from "@/components/display/fa-descriptions/index.vue";
import FaTableHeader from "@/components/tables/fa-table-header/index.vue";

defineOptions({ name: "KnowledgeCategory", inheritAttrs: false });

type CategorySearchForm = { name?: string; created_id?: number; updated_id?: number; created_time?: string[]; updated_time?: string[] };

const searchForm = ref<CategorySearchForm>({});
const showSearchBar = ref(true);
const searchBarRef = ref<InstanceType<typeof FaSearchBar> | null>(null);
const searchBarRules: Record<string, unknown> = {};

const categorySearchItems = computed<SearchFormItem[]>(() => [
  { label: "分类名称", key: "name", type: "input", placeholder: "请输入分类名称", clearable: true, span: 6 },
]);

// 全部分类（扁平），用于父级下拉与父级名称回显
const allCategories = ref<CategoryTable[]>([]);
async function loadAllCategories() {
  const { data } = await CategoryAPI.listCategory();
  allCategories.value = data.data ?? [];
}
function parentName(parentId?: number): string {
  if (!parentId) return "（根目录）";
  return allCategories.value.find((c) => c.id === parentId)?.name ?? String(parentId);
}
const parentOptions = computed(() => [
  { label: "（根目录）", value: 0 },
  ...allCategories.value.filter((c) => c.id !== formData.value.id).map((c) => ({ label: c.name ?? "", value: c.id! })),
]);

const faTableRef = ref<{ elTableRef?: { clearSelection: () => void } } | null>(null);
const { selectedRows, selectedIds, batchDeleting, onTableSelectionChange } = useTableSelection<CategoryTable>();
const createLoading = ref(false);

async function deleteCategoryRow(id: number, name: string) {
  try {
    await confirmDelete(`确定删除「${name}」吗？`);
  } catch {
    return;
  }
  await CategoryAPI.deleteCategory([id]);
  faTableRef.value?.elTableRef?.clearSelection();
  await refreshRemove();
  await loadAllCategories();
}

function buildRowActions(row: CategoryTable, ctx: { onDetail: (id: number) => void; onEdit: (id: number) => void; onDelete: (id: number, name: string) => void }): TableOperationAction[] {
  return [
    { key: "detail", label: "详情", artType: "view", run: () => ctx.onDetail(row.id!) },
    { key: "edit", label: "编辑", artType: "edit", icon: "ri:edit-2-line", run: () => ctx.onEdit(row.id!) },
    { key: "delete", label: "删除", artType: "delete", icon: "ri:delete-bin-4-line", run: () => ctx.onDelete(row.id!, row.name ?? "") },
  ];
}

function formatOperation(row: CategoryTable, ctx: Parameters<typeof buildRowActions>[1]) {
  return renderTableOperationCell(buildRowActions(row, ctx), {
    wrapperClass: "inline-flex items-center justify-center gap-1 whitespace-nowrap",
  });
}

const detailFormData = ref<CategoryTable>({} as CategoryTable);
const categoryDetailItems = [
  { label: "分类名称", prop: "name", span: 2 },
  { label: "父分类", prop: "parent_id", slot: "parent_id", span: 2 },
  { label: "排序号", prop: "order", span: 2 },
  { label: "描述", prop: "description", span: 4 },
  { label: "创建时间", prop: "created_time", span: 2 },
  { label: "更新时间", prop: "updated_time", span: 2 },
];

const initialFormData: CategoryForm = {
  id: undefined,
  name: undefined,
  parent_id: 0,
  order: 0,
  description: undefined,
};
const formData = ref<CategoryForm>({ ...initialFormData });
const rules = computed(() => ({
  name: [{ required: true, message: "请输入分类名称", trigger: "blur" }],
}));
const dataFormRef = ref<InstanceType<typeof FaForm> | null>(null);
const formRenderKey = ref(0);

const categoryDialogFormItems = computed<FormItem[]>(() => [
  { label: "分类名称", key: "name", type: "input", span: 24, props: { placeholder: "请输入分类名称", maxlength: 64, showWordLimit: true } },
  { label: "父分类", key: "parent_id", type: "select", span: 12, props: { placeholder: "请选择父分类", options: parentOptions.value, clearable: true } },
  { label: "排序号", key: "order", type: "number", span: 12, props: { min: 0, max: 9999, controlsPosition: "right" } },
  { label: "描述", key: "description", type: "input", span: 24, props: { type: "textarea", rows: 3, maxlength: 500, showWordLimit: true, placeholder: "请输入分类描述" } },
]);

const { dialogVisible } = useCrudDialog();
const { submitLoading, handleCloseDialog, handleOpenDialog, handleSubmit } = useCrudForm<CategoryForm>({
  formData,
  initialFormData,
  dialogVisible,
  dataFormRef,
  formRenderKey,
  detailApi: CategoryAPI.detailCategory,
  createApi: CategoryAPI.createCategory,
  updateApi: CategoryAPI.updateCategory,
  titles: { create: "新增分类", update: "修改分类", detail: "分类详情" },
  detailFormData,
  onCreateSuccess: async () => { await refreshCreate(); await loadAllCategories(); },
  onUpdateSuccess: async () => { await refreshUpdate(); await loadAllCategories(); },
});

async function handleAdd() {
  createLoading.value = true;
  try {
    await handleOpenDialog("create");
  } finally {
    createLoading.value = false;
  }
}

const {
  columns,
  columnChecks,
  data,
  error,
  loading,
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
} = useTable({
  core: {
    apiFn: CategoryAPI.pageCategory,
    apiParams: { page_no: 1, page_size: 10 },
    columnsFactory: () => [
      { type: "globalIndex", width: 56, label: "序号" },
      { prop: "name", label: "分类名称", minWidth: 160, showOverflowTooltip: true },
      { prop: "parent_id", label: "父分类", minWidth: 120, formatter: (row: CategoryTable) => parentName(row.parent_id) },
      { prop: "order", label: "排序", width: 80 },
      { prop: "description", label: "描述", minWidth: 180, showOverflowTooltip: true },
      { prop: "created_time", label: "创建时间", width: 150, showOverflowTooltip: true },
      { prop: "operation", label: "操作", width: 160, fixed: "right", align: "center", formatter: (row: CategoryTable) => formatOperation(row, opCtx) },
    ],
  },
});

async function handleSearchBarSearch(params: CategorySearchForm) {
  await searchBarRef.value?.validate?.();
  replaceSearchParams({ ...params });
  await getData();
}

async function onResetSearch() {
  searchForm.value = {};
  await resetSearchParams();
}

async function handleBatchDelete() {
  const ids = selectedIds.value;
  if (ids.length === 0) return;
  try {
    await confirmBatchDelete(ids.length, selectedRows.value.map((r) => String(r.name ?? r.id)));
  } catch {
    return;
  }
  batchDeleting.value = true;
  try {
    await CategoryAPI.deleteCategory(ids);
    faTableRef.value?.elTableRef?.clearSelection();
    await refreshRemove();
    await loadAllCategories();
  } finally {
    batchDeleting.value = false;
  }
}

const opCtx = {
  onDetail: (id: number) => void handleOpenDialog("detail", id),
  onEdit: (id: number) => void handleOpenDialog("update", id),
  onDelete: deleteCategoryRow,
};

void loadAllCategories();
</script>
