<!-- 云端调用审计：查询哪些内容何时出网、token 用量；无按钮级权限 -->
<template>
  <div class="fa-full-height">
    <ElCard class="fa-table-card">
      <FaTableHeader v-model:columns="columnChecks" v-model:showSearchBar="showSearchBar" :loading="loading" @refresh="refreshData">
        <template #left><span class="text-sm text-gray-500">仅记录 Embedding / Rerank / 生成的出网调用</span></template>
      </FaTableHeader>

      <FaSearchBar
        v-show="showSearchBar"
        ref="searchBarRef"
        v-model="searchForm"
        :items="searchItems"
        :is-expand="false"
        :show-expand="false"
        @search="handleSearch"
        @reset="handleReset"
      />

      <FaTable
        mobile-cards
        :loading="loading"
        :data="data"
        :columns="columns"
        :pagination="pagination"
        @pagination:size-change="handleSizeChange"
        @pagination:current-change="handleCurrentChange"
      />
    </ElCard>
  </div>
</template>

<script setup lang="ts">
import { useTable } from "@/hooks/core/useTable";
import AuditAPI, { type AuditPageQuery, type CloudCallLog } from "@/api/module_knowledge/audit";
import type { SearchFormItem } from "@/components/forms/fa-search-bar/index.vue";
import type FaSearchBar from "@/components/forms/fa-search-bar/index.vue";

defineOptions({ name: "KnowledgeAudit", inheritAttrs: false });

const showSearchBar = ref(true);
const searchForm = ref<AuditPageQuery>({ page_no: 1, page_size: 20 });
const searchBarRef = ref<InstanceType<typeof FaSearchBar> | null>(null);
const searchItems = computed<SearchFormItem[]>(() => [
  { label: "调用场景", key: "scene", type: "select", span: 6, clearable: true, props: { options: [
    { label: "Embedding", value: "embedding" },
    { label: "Rerank", value: "rerank" },
    { label: "生成", value: "generate" },
  ] } },
]);

const SCENE_LABEL: Record<string, string> = { embedding: "Embedding", rerank: "Rerank", generate: "生成" };

const {
  columns,
  columnChecks,
  data,
  loading,
  pagination,
  replaceSearchParams,
  resetSearchParams,
  handleSizeChange,
  handleCurrentChange,
  refreshData,
} = useTable({
  core: {
    apiFn: AuditAPI.page,
    apiParams: { page_no: 1, page_size: 20 },
    columnsFactory: () => [
      { type: "globalIndex", width: 56, label: "序号" },
      { prop: "scene", label: "场景", width: 110, formatter: (row: CloudCallLog) => SCENE_LABEL[row.scene ?? ""] ?? row.scene },
      { prop: "model", label: "模型", minWidth: 160, showOverflowTooltip: true },
      { prop: "chunk_ids", label: "涉及 chunk 数", width: 130, formatter: (row: CloudCallLog) => (row.chunk_ids ?? []).length },
      { prop: "token_in", label: "输入 token", width: 110 },
      { prop: "token_out", label: "输出 token", width: 110 },
      { prop: "call_time", label: "调用时间", width: 170 },
    ],
  },
});

async function handleSearch() {
  await searchBarRef.value?.validate?.();
  await replaceSearchParams({ ...searchForm.value });
}
async function handleReset() {
  searchForm.value = { page_no: 1, page_size: 20 };
  await resetSearchParams();
}
</script>
