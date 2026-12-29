<!-- 切片预览抽屉：按材料查看解析产物，支持关键词过滤与单个切片删除 -->
<template>
  <FaDrawer v-model="visible" :title="`内容单元${material?.title ? ` · ${material.title}` : ''}`" size="62%" destroy-on-close>
    <div v-loading="operationLoading" class="chunk-drawer">
      <div class="chunk-summary">
        <div class="summary-item">
          <span class="summary-label">解析状态</span>
          <FaStatusTag :type="stageMeta.type" :label="stageMeta.label" />
        </div>
        <div class="summary-item">
          <span class="summary-label">切片数</span>
          <span class="summary-value">{{ total }}</span>
        </div>
        <div class="summary-item">
          <span class="summary-label">审核状态</span>
          <FaStatusTag :type="statusMeta.type" :label="statusMeta.label" />
        </div>
        <div class="summary-item summary-item--wide">
          <span class="summary-label">原始文件</span>
          <ElLink v-if="/^https?:\/\//i.test(material?.source_file ?? '')" :href="material?.source_file" target="_blank" rel="noopener noreferrer" type="primary" :title="material?.source_file">
            查看原件
          </ElLink>
          <span v-else class="summary-value summary-value--ellipsis" :title="material?.source_file ?? ''">
            {{ material?.source_file || "—" }}
          </span>
        </div>
      </div>

      <ElAlert
        v-if="material?.fail_reason"
        type="error"
        :title="`上次解析失败：${material.fail_reason}`"
        :closable="false"
        show-icon
        class="chunk-alert"
      />

      <ElTabs
        v-model="activeTab"
        class="material-content-tabs"
        @tab-change="handleTabChange"
      >
        <ElTabPane label="文档切片" name="chunks">
      <div class="chunk-toolbar">
        <ElInput
          v-model="keyword"
          placeholder="搜索切片正文"
          clearable
          class="chunk-search"
          @keyup.enter="handleSearch"
          @clear="handleSearch"
        />
        <ElSelect v-model="structureType" placeholder="结构类型" clearable class="chunk-structure-select" @change="handleSearch">
          <ElOption v-for="opt in STRUCTURE_OPTIONS" :key="opt.value" :label="opt.label" :value="opt.value" />
        </ElSelect>
        <ElButton @click="handleSearch">搜索</ElButton>
        <div class="chunk-toolbar__spacer" />
        <span class="chunk-toolbar__hint">点击行展开可查看完整正文</span>
        <ElButton :loading="loading" @click="load">刷新</ElButton>
      </div>

      <ElTable
        v-loading="loading"
        :data="rows"
        border
        stripe
        row-key="chunk_id"
        class="chunk-table"
        empty-text="暂无切片，请先在材料列表点击「解析」"
      >
        <ElTableColumn type="expand">
          <template #default="{ row }">
            <div class="chunk-full">
              <div class="chunk-full__meta">
                第 {{ row.page ?? "—" }} 页 · {{ row.paragraph || "无段落信息" }} · {{ row.content.length }} 字
              </div>
              <div v-if="row.images?.length" class="chunk-full__images">
                <span class="chunk-full__images-label">关联图片（{{ row.images.length }}）</span>
                <div class="chunk-full__images-list">
                  <figure v-for="(image, imageIndex) in row.images" :key="image.asset_id" class="chunk-full__image-item">
                    <ElImage
                      :src="image.file_url"
                      :preview-src-list="row.images.map((item: AssetImage) => item.file_url)"
                      :initial-index="Number(imageIndex)"
                      fit="cover"
                      preview-teleported
                      class="chunk-full__image"
                    >
                      <template #error>
                        <div class="chunk-full__image-fallback">
                          <span>{{ assetOriginLabel(image) }}</span>
                        </div>
                      </template>
                    </ElImage>
                    <figcaption class="chunk-full__image-caption" :title="assetCaption(image)">
                      {{ assetCaption(image) }}
                    </figcaption>
                  </figure>
                </div>
              </div>

              <KnowledgeText class="chunk-full__content" :content="row.content" />
            </div>
          </template>
        </ElTableColumn>
        <ElTableColumn prop="chunk_index" label="序号" width="70" align="center" />
        <ElTableColumn label="页码" width="70" align="center">
          <template #default="{ row }">{{ row.page ?? "—" }}</template>
        </ElTableColumn>
        <ElTableColumn label="段落 / 标题路径" min-width="160" show-overflow-tooltip>
          <template #default="{ row }">{{ row.paragraph || "—" }}</template>
        </ElTableColumn>
        <ElTableColumn label="结构 / 检索模式" width="150" align="center">
          <template #default="{ row }">
            <ElTag size="small" :type="structureTagType(row.structure_type)" effect="plain">
              {{ structureLabel(row.structure_type) }}
            </ElTag>
            <span v-if="row.retrieval_mode && row.retrieval_mode !== 'concept'" class="chunk-mode">
              {{ modeLabel(row.retrieval_mode) }}
            </span>
          </template>
        </ElTableColumn>
        <ElTableColumn label="内容预览" min-width="320">
          <template #default="{ row }">
            <span class="chunk-preview">{{ preview(row.content) }}</span>
          </template>
        </ElTableColumn>
        <ElTableColumn label="操作" width="140" align="center" fixed="right">
          <template #default="{ row }">
            <ElButton text type="primary" size="small" @click="openEdit(row as ChunkTable)">编辑</ElButton>
            <ElButton text type="danger" size="small" @click="handleDelete(row as ChunkTable)">删除</ElButton>
          </template>
        </ElTableColumn>
      </ElTable>

      <div class="chunk-pagination">
        <ElPagination
          v-model:current-page="pageNo"
          v-model:page-size="pageSize"
          :total="total"
          :page-sizes="[20, 50, 100]"
          layout="total, sizes, prev, pager, next"
          background
          @size-change="handleSizeChange"
          @current-change="load"
        />
      </div>
        </ElTabPane>
        <ElTabPane label="QA 问答" name="qa">
          <div class="qa-toolbar">
            <ElInput
              v-model="qaKeyword"
              placeholder="搜索问题"
              clearable
              class="qa-search"
              @keyup.enter="handleQASearch"
              @clear="handleQASearch"
            />
            <ElButton @click="handleQASearch">搜索</ElButton>
            <div class="chunk-toolbar__spacer" />
            <ElButton v-if="material" @click="emit('qaCreate', material)">新增问答</ElButton>
            <ElButton v-if="material" @click="emit('qaImport', material)">导入问答</ElButton>
            <ElButton :loading="qaLoading" @click="loadQA">刷新</ElButton>
          </div>
          <ElTable
            v-loading="qaLoading"
            :data="qaRows"
            row-key="id"
            border
            stripe
            class="qa-table"
            empty-text="暂无关联问答，可新增或导入问答。"
          >
            <ElTableColumn type="expand">
              <template #default="{ row }">
                <div class="qa-detail">
                  <div>
                    <strong>回答</strong>
                    <p>{{ row.answer || "暂无答案" }}</p>
                  </div>
                  <div>
                    <strong>来源</strong>
                    <p>{{ row.source || "未填写来源" }}</p>
                  </div>
                </div>
              </template>
            </ElTableColumn>
            <ElTableColumn prop="question" label="问题" min-width="280" show-overflow-tooltip />
            <ElTableColumn label="相似问题" min-width="200" show-overflow-tooltip>
              <template #default="{ row }">{{ row.similar_questions?.join("、") || "—" }}</template>
            </ElTableColumn>
            <ElTableColumn label="状态" width="100" align="center">
              <template #default="{ row }"><ElTag size="small" effect="plain">{{ row.status }}</ElTag></template>
            </ElTableColumn>
            <ElTableColumn label="操作" width="90" align="center" fixed="right">
              <template #default="{ row }">
                <ElButton text type="primary" size="small" @click="emit('qaEdit', row as QAPairTable)">编辑</ElButton>
                <ElButton text type="danger" size="small" @click="emit('qaDelete', row as QAPairTable)">删除</ElButton>
              </template>
            </ElTableColumn>
          </ElTable>
          <div class="chunk-pagination">
            <ElPagination
              v-model:current-page="qaPageNo"
              v-model:page-size="qaPageSize"
              :total="qaTotal"
              :page-sizes="[20, 50, 100]"
              layout="total, sizes, prev, pager, next"
              background
              @size-change="handleQASizeChange"
              @current-change="loadQA"
            />
          </div>
        </ElTabPane>
      </ElTabs>
    </div>
    <FaDialog v-model="editVisible" title="编辑切片正文" size="lg" form-mode="update" confirm-text="保存" :confirm-loading="saving" @confirm="saveEdit" @cancel="editVisible = false">
      <ElAlert title="保存时将重新脱敏并更新向量；原文件与来源锚点不变。重新解析文档会覆盖手工修改。" type="warning" :closable="false" class="mb-4" />
      <ElInput v-model="editContent" type="textarea" :rows="16" maxlength="20000" show-word-limit placeholder="请输入切片正文" />
    </FaDialog>
  </FaDrawer>
</template>

<script setup lang="ts">
import KnowledgeText from "@/views/module_knowledge/components/KnowledgeText.vue";
import FaDrawer from "@/components/modal/fa-drawer/index.vue";
import FaDialog from "@/components/modal/fa-dialog/index.vue";
import FaStatusTag from "@/components/display/fa-status-tag/index.vue";
import ChunkAPI, { type ChunkTable } from "@/api/module_knowledge/chunk";
import QAPairAPI, { type QAPairTable } from "@/api/module_knowledge/qa_pair";
import type { AssetImage } from "@/api/module_knowledge/asset";
import type { MaterialTable } from "@/api/module_knowledge/material";
import { assetCaption, assetOriginLabel } from "@utils/knowledge";


defineOptions({ name: "KnowledgeChunkDrawer" });

const props = defineProps<{
  material: MaterialTable | null;
  initialTab?: "chunks" | "qa";
}>();

const emit = defineEmits<{
  refreshed: [];
  operation: [message: string | null];
  qaCreate: [material: MaterialTable];
  qaImport: [material: MaterialTable];
  qaEdit: [row: QAPairTable];
  qaDelete: [row: QAPairTable];
}>();

const visible = defineModel<boolean>({ default: false });

const rows = ref<ChunkTable[]>([]);
const total = ref(0);
const pageNo = ref(1);
const pageSize = ref(20);
const keyword = ref("");
const structureType = ref("");
const loading = ref(false);
const editVisible = ref(false);
const editingId = ref("");
const editContent = ref("");
const saving = ref(false);
const operationLoading = ref(false);
const activeTab = ref("chunks");
const qaRows = ref<QAPairTable[]>([]);
const qaTotal = ref(0);
const qaPageNo = ref(1);
const qaPageSize = ref(20);
const qaKeyword = ref("");
const qaLoading = ref(false);

// 结构类型选项：与后端 record_extractor / infer_structure_type 的取值一致
const STRUCTURE_OPTIONS = [
  { value: "paragraph", label: "正文段落" },
  { value: "table", label: "表格块" },
  { value: "quote", label: "引用块" },
  { value: "table_row", label: "表格行（记录级）" },
  { value: "kv_record", label: "键值记录（记录级）" },
  { value: "entity_block", label: "实体块（记录级）" },
];

const STRUCTURE_LABELS: Record<string, string> = Object.fromEntries(
  STRUCTURE_OPTIONS.map((o) => [o.value, o.label])
);
const MODE_LABELS: Record<string, string> = {
  concept: "概念检索",
  attribute: "属性检索",
  entity: "实体检索",
};

function structureLabel(value?: string): string {
  return STRUCTURE_LABELS[value ?? ""] ?? value ?? "—";
}

function modeLabel(value?: string): string {
  return MODE_LABELS[value ?? ""] ?? value ?? "";
}

function structureTagType(value?: string): "info" | "success" | "warning" | "primary" {
  if (value === "table_row" || value === "kv_record") return "warning";
  if (value === "entity_block") return "success";
  if (value === "table") return "primary";
  return "info";
}

function openEdit(row: ChunkTable) {
  editingId.value = row.chunk_id;
  editContent.value = row.content;
  editVisible.value = true;
}

async function saveEdit() {
  if (!editContent.value.trim()) {
    ElMessage.warning("切片正文不能为空");
    return;
  }
  saving.value = true;
  operationLoading.value = true;
  emit("operation", "正在保存切片修改，请稍候…");
  try {
    await ChunkAPI.updateChunk(editingId.value, { content: editContent.value });
    editVisible.value = false;
    ElMessage.success("切片已保存，向量已更新");
    await load();
    emit("refreshed");
  } finally {
    saving.value = false;
    operationLoading.value = false;
    emit("operation", null);
  }
}

const stageMeta = computed(() => {
  if (props.material?.fail_reason) return { type: "danger" as const, label: "解析失败" };
  const map: Record<string, { type: "info" | "primary" | "success" | "warning"; label: string }> = {
    source: { type: "info", label: "待解析" },
    ingested: { type: "primary", label: "解析中" },
    structured: { type: "success", label: "已切片" },
    published: { type: "success", label: "已发布" },
  };
  return map[props.material?.stage ?? ""] ?? { type: "info" as const, label: "待解析" };
});

const statusMeta = computed(() => {
  const map: Record<string, { type: "info" | "primary" | "success" | "warning"; label: string }> = {
    draft: { type: "info", label: "草稿" },
    review: { type: "warning", label: "待审核" },
    published: { type: "success", label: "已发布" },
    archived: { type: "primary", label: "已归档" },
  };
  return map[props.material?.status ?? ""] ?? { type: "info" as const, label: "—" };
});

function preview(content?: string): string {
  const text = (content ?? "").replace(/\s+/g, " ").trim();
  return text.length > 120 ? `${text.slice(0, 120)}…` : text || "—";
}

async function load() {
  if (!props.material?.id) {
    rows.value = [];
    total.value = 0;
    return;
  }
  loading.value = true;
  try {
    const { data } = await ChunkAPI.pageChunk({
      material_id: props.material.id,
      keyword: keyword.value || undefined,
      structure_type: structureType.value || undefined,
      page_no: pageNo.value,
      page_size: pageSize.value,
    });
    rows.value = data.data?.items ?? [];
    total.value = data.data?.total ?? 0;
  } finally {
    loading.value = false;
  }
}

async function loadQA() {
  const material = props.material;
  if (!material?.id || !material.kb_id) {
    qaRows.value = [];
    qaTotal.value = 0;
    return;
  }
  qaLoading.value = true;
  try {
    const { data } = await QAPairAPI.page({
      kb_id: material.kb_id,
      material_id: material.id,
      question: qaKeyword.value || undefined,
      page_no: qaPageNo.value,
      page_size: qaPageSize.value,
    });
    qaRows.value = data.data?.items ?? [];
    qaTotal.value = data.data?.total ?? 0;
  } finally {
    qaLoading.value = false;
  }
}

function handleTabChange(tab: string | number) {
  if (tab === "qa") void loadQA();
}

function handleQASearch() {
  qaPageNo.value = 1;
  void loadQA();
}

function handleQASizeChange() {
  qaPageNo.value = 1;
  void loadQA();
}

function handleSearch() {
  pageNo.value = 1;
  void load();
}

function handleSizeChange() {
  pageNo.value = 1;
  void load();
}

async function handleDelete(row: ChunkTable) {
  try {
    await confirmDelete(`确定删除第 ${row.chunk_index} 块切片吗？删除后需重新解析才能恢复。`);
  } catch {
    return;
  }
  operationLoading.value = true;
  emit("operation", "正在删除切片，请稍候…");
  try {
    await ChunkAPI.deleteChunk([row.chunk_id]);
    ElMessage.success("切片已删除");
    // 当前页删空时回退一页
    if (rows.value.length === 1 && pageNo.value > 1) pageNo.value -= 1;
    await load();
    emit("refreshed");
  } finally {
    operationLoading.value = false;
    emit("operation", null);
  }
}

watch(visible, (open) => {
  if (!open) editVisible.value = false;
  if (open) {
    pageNo.value = 1;
    keyword.value = "";
    structureType.value = "";
    activeTab.value = props.initialTab ?? "chunks";
    qaKeyword.value = "";
    qaPageNo.value = 1;
    void load();
    if (activeTab.value === "qa") void loadQA();
  }
});

defineExpose({ refreshQA: loadQA });
</script>

<style scoped>
.chunk-drawer {
  display: flex;
  flex-direction: column;
  gap: 12px;
  height: 100%;
}

.material-content-tabs {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
}

.material-content-tabs :deep(.el-tabs__content),
.material-content-tabs :deep(.el-tab-pane) {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
}

.material-content-tabs :deep(.chunk-table),
.qa-table {
  flex: 1;
  overflow: hidden;
}

.qa-toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
}

.qa-search {
  width: 240px;
}

.qa-detail {
  display: grid;
  gap: 12px;
  padding: 8px 16px;
  background: var(--el-fill-color-lighter);
}

.qa-detail p {
  margin: 6px 0 0;
  white-space: pre-wrap;
  color: var(--el-text-color-regular);
}

.chunk-summary {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 24px;
  padding: 12px 16px;
  background: var(--el-fill-color-lighter);
  border-radius: 8px;
}

.summary-item {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
}

.summary-item--wide {
  flex: 1;
  min-width: 240px;
}

.summary-label {
  color: var(--el-text-color-secondary);
}

.summary-value {
  color: var(--el-text-color-primary);
  font-weight: 600;
}

.summary-value--ellipsis {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 400;
}

.chunk-alert {
  margin: 0;
}

.chunk-toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
}

.chunk-search {
  width: 240px;
}

.chunk-structure-select {
  width: 180px;
}

.chunk-mode {
  margin-left: 4px;
  font-size: 11px;
  color: var(--el-text-color-secondary);
}

.chunk-toolbar__spacer {
  flex: 1;
}

.chunk-toolbar__hint {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.chunk-table {
  flex: 1;
  overflow: hidden;
}

.chunk-preview {
  color: var(--el-text-color-regular);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.chunk-full {
  padding: 8px 16px 16px;
  background: var(--el-fill-color-lighter);
}

.chunk-full__meta {
  margin-bottom: 8px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.chunk-full__images {
  margin-bottom: 10px;
}

.chunk-full__images-label {
  display: block;
  margin-bottom: 6px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.chunk-full__images-list {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.chunk-full__image-item {
  width: 96px;
  margin: 0;
}

.chunk-full__image {
  width: 96px;
  height: 96px;
  border-radius: 6px;
  overflow: hidden;
  border: 1px solid var(--el-border-color-lighter);
  background: var(--el-fill-color-lighter);
}

.chunk-full__image-fallback {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.chunk-full__image-caption {
  margin-top: 4px;
  font-size: 12px;
  line-height: 1.4;
  color: var(--el-text-color-secondary);
  overflow: hidden;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}

.chunk-full__content {
  line-height: 1.75;
  color: var(--el-text-color-primary);
}

.chunk-pagination {
  display: flex;
  justify-content: flex-end;
}
</style>
