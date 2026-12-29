<!-- 知识问答：统一生成回答并展示回答依据，支持多轮追问。 -->
<template>
  <div class="fa-full-height qa-page">
    <FaWorkbench :side-width="400" :side-height="360">
      <template #side>
        <FaSidePanel title="提问" class="qa-side-panel">
          <template #actions>
            <ElButton
              text
              type="danger"
              :disabled="asking || (!turns.length && !latestResult && !requestError)"
              @click="resetConversation"
              >清空</ElButton
            >
          </template>

          <ElForm label-position="top" class="qa-scope-form">
            <ElFormItem label="知识库" required>
              <ElSelect
                v-model="selectedBaseIds"
                multiple
                filterable
                collapse-tags
                collapse-tags-tooltip
                :multiple-limit="MAX_KB_SELECTION"
                placeholder="请选择知识库"
                class="w-full"
                :loading="baseLoading"
                :disabled="asking"
              >
                <ElOption
                  v-for="base in bases"
                  :key="base.id"
                  :label="base.name"
                  :value="base.id"
                />
              </ElSelect>
              <div class="scope-summary" aria-live="polite">
                已选 {{ selectedBaseIds.length }} / {{ MAX_KB_SELECTION }}：{{
                  selectedBaseNames || "请选择知识库"
                }}
              </div>
              <span v-if="!baseLoading && !baseError && !bases.length" class="scope-summary"
                >暂无可见知识库</span
              >
              <ElAlert v-if="baseError" class="mt-2" type="error" :title="baseError" show-icon>
                <template #default>
                  <ElButton text type="primary" @click="loadBases">重试</ElButton>
                </template>
              </ElAlert>
            </ElFormItem>
            <ElFormItem label="类型/标签筛选">
              <div class="scope-summary mb-2">不选择类型或标签时不限制该条件，查询所选知识库内的全部内容；类型间或匹配，标签间或匹配，类型与标签条件同时满足。</div>
              <ElSelect v-model="contentTypes" multiple filterable clearable collapse-tags collapse-tags-tooltip placeholder="全部类型（不筛选）" class="w-full">
                <ElOption v-for="option in contentTypeOptions" :key="option.value" :label="option.label" :value="option.value" />
              </ElSelect>
              <ElSelect v-model="fixedTagFilters" multiple filterable clearable collapse-tags collapse-tags-tooltip placeholder="全部标签（不筛选）" class="w-full mt-2">
                <ElOption v-for="option in knowledgeTagOptions" :key="option.value" :label="option.label" :value="option.value" />
              </ElSelect>
              <div v-if="!contentTypeOptions.length && !knowledgeTagOptions.length" class="scope-summary mt-2">
                请先在系统管理→字典管理维护知识内容类型/知识标签
              </div>
            </ElFormItem>
            <!-- 暂不开放，取消注释即可恢复 -->
            <!--
            <ElFormItem v-if="filterFields.length" label="自定义字段">
              <MetadataFieldsForm
                v-model="metadataFilters"
                :fields="filterFields"
                asset-kind="material"
                filter-mode
              />
            </ElFormItem>
            <ElAlert
              v-if="metadataFieldError"
              class="mb-3"
              type="warning"
              :closable="false"
              :title="metadataFieldError"
            />
            -->
          </ElForm>

          <template #footer>
            <ElTooltip
              content="受知识库配置的全局 Rerank 开关控制；全局关闭时，本次请求开关无法启用重排"
            >
              <ElSwitch v-model="useRerank" active-text="本次请求重排" />
            </ElTooltip>
            <ElForm class="qa-composer" label-position="top">
              <ElFormItem label="问题">
                <ElInput
                  v-model="question"
                  type="textarea"
                  :rows="4"
                  placeholder="请输入问题，也可以继续追问。"
                />
              </ElFormItem>
              <ElButton
                class="w-full"
                type="primary"
                :loading="asking"
                :disabled="!question.trim() || !selectedBaseIds.length || baseLoading || !!baseError"
                @click="handleAsk"
                >生成回答</ElButton
              >
              <div class="scope-summary mt-2">
                当前会话 {{ turns.length }} 条 · 最多携带最近 {{ MAX_HISTORY }} 条历史
              </div>
              <ElAlert
                v-if="requestError"
                class="mt-3"
                type="error"
                :title="requestError"
                show-icon
                :closable="false"
              >
                <template #default>
                  问题已保留，请重试。
                  <ElButton text type="primary" :disabled="asking" @click="handleAsk"
                    >重试</ElButton
                  >
                </template>
              </ElAlert>
            </ElForm>
          </template>
        </FaSidePanel>
      </template>

      <ElCard class="qa-main-card" body-class="qa-main-card__body">
        <template #header>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="font-semibold">对话与回答依据</span>
            <span v-if="latestResult" class="scope-summary">最近一轮回答</span>
          </div>
        </template>

        <div class="qa-main-scroll" v-loading="asking">
          <ElEmpty
            v-if="!turns.length && !asking"
            description="回答和对应资料会显示在这里"
            :image-size="60"
          />
          <ElSkeleton v-if="asking && !latestResult" :rows="4" animated />

          <div v-if="turns.length" class="chat-block">
            <div v-for="(turn, i) in turns" :key="i" :class="`chat-turn chat-turn--${turn.role}`">
              <div class="chat-role">{{ turn.role === "user" ? "我" : "助手" }}</div>
              <div class="chat-bubble whitespace-pre-wrap">{{ turn.content }}</div>
            </div>
          </div>

          <template v-if="latestResult">
            <ElAlert
              v-if="latestResult.degraded"
              class="mb-4"
              type="warning"
              :title="`请求降级：${latestResult.degrade_reason ?? '依据不足，请调整问题后重试'}`"
              show-icon
              :closable="false"
            />
            <ElAlert
              v-if="latestResult.rewrite_applied && latestResult.retrieval_query"
              class="mb-4"
              type="success"
              :closable="false"
              show-icon
              :title="`已结合会话历史补全检索问句：${latestResult.retrieval_query}`"
            />

            <div v-if="latestResult.citations?.length" class="qa-citations">
              <div class="font-semibold mb-2">引用依据</div>
              <ElTimeline>
                <ElTimelineItem
                  v-for="(cite, i) in latestResult.citations"
                  :key="i"
                  type="primary"
                >
                  <div class="scope-summary">
                    {{ citationLabel(cite, latestResult, bases) }}
                  </div>
                  <div class="text-sm">“{{ cite.quote }}”</div>
                </ElTimelineItem>
              </ElTimeline>
            </div>

            <section v-if="latestResult" class="qa-evidence">
              <div class="qa-evidence__header">
                <span class="font-semibold">回答依据（{{ displayedEvidence.length }}）</span>
                <span class="scope-summary">每条预览最多 300 字</span>
              </div>
              <ElEmpty
                v-if="!displayedEvidence.length"
                :description="
                  latestResult.hits?.length
                    ? '有候选资料，但没有资料被送入生成。'
                    : '没有匹配到资料。'
                "
                :image-size="56"
              />
              <div v-else class="evidence-list">
                <article
                  v-for="(hit, i) in displayedEvidence"
                  :key="evidenceKey(hit)"
                  class="evidence-item"
                >
                  <div class="evidence-heading">
                    <strong
                      >{{ i + 1 }}. {{ kbLabel(hit.kb_id, bases) }} ·
                      {{ hit.source_file ?? hit.paragraph ?? "未知来源" }}</strong
                    >
                    <ElTag type="success" size="small">已用于生成</ElTag>
                  </div>
                  <div class="evidence-meta">
                    <span>{{
                      hit.source_type === "qa" ? "问答对（qa）" : "普通材料（material）"
                    }}</span>
                    <span v-if="hit.page != null">第 {{ hit.page }} 页</span>
                    <span v-if="hit.source">{{ hit.source }}</span>
                    <span v-if="formatHitMetadata(hit.metadata)">{{ formatHitMetadata(hit.metadata) }}</span>
                    <span v-if="hit.content_type">类型：{{ classificationLabel(contentTypeOptions, hit.content_type) }}</span>
                    <span v-if="hit.tags?.length">标签：{{ hit.tags.map((tag) => classificationLabel(knowledgeTagOptions, tag)).join("、") }}</span>
                    <span>分数 {{ hit.score?.toFixed(4) ?? "-" }}</span>
                    <span>RRF {{ hit.rrf_score?.toFixed(4) ?? "-" }}</span>
                    <span>Chunk ID：{{ hit.chunk_id }}</span>
                  </div>
                  <div v-if="hit.images?.length" class="evidence-images">
                    <span class="evidence-images__label">关联图片（{{ hit.images.length }}）</span>
                    <div class="evidence-images__list">
                      <figure v-for="(image, imageIndex) in hit.images" :key="image.asset_id" class="evidence-image-item">
                        <ElImage
                          :src="image.file_url"
                          :preview-src-list="hit.images.map((item) => item.file_url)"
                          :initial-index="imageIndex"
                          fit="cover"
                          preview-teleported
                          class="evidence-image"
                        >
                          <template #error>
                            <div class="evidence-image__fallback">
                              <span>{{ assetOriginLabel(image) }}</span>
                            </div>
                          </template>
                        </ElImage>
                        <figcaption class="evidence-image__caption" :title="assetCaption(image)">
                          {{ assetCaption(image) }}
                        </figcaption>
                      </figure>
                    </div>
                  </div>
                  <p class="evidence-preview">{{ hit.content }}</p>
                </article>
              </div>
            </section>
          </template>
        </div>
      </ElCard>
    </FaWorkbench>
  </div>
</template>

<script setup lang="ts">
import QAAPI, { type AskResult, type HistoryTurn } from "@/api/module_knowledge/qa";
import BaseAPI, { type KnowledgeBase } from "@/api/module_knowledge/base";
import MetadataAPI, { type AssetMetadata, type KnowledgeMetadataField } from "@/api/module_knowledge/metadata";
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- Used by the reserved template block below.
import MetadataFieldsForm from "../material/components/MetadataFieldsForm.vue";
import DictAPI, { type DictDataTable } from "@/api/module_system/dict";
import type { ClassificationOption } from "../material/components/ClassificationForm.vue";
import { assetCaption, assetOriginLabel } from "@utils/knowledge";
import {
  MAX_KB_SELECTION,
  boundedVisibleScope,
  citationLabel,
  evidenceKey,
  evidenceRows,
  kbLabel,
} from "./evidence";

defineOptions({ name: "KnowledgeQA", inheritAttrs: false });

interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

// 与后端 AskSchema.history 的 max_length 对齐
const MAX_HISTORY = 20;

const bases = ref<KnowledgeBase[]>([]);
const selectedBaseIds = ref<number[]>([]);
const selectedBaseNames = computed(() =>
  selectedBaseIds.value.map((id) => kbLabel(id, bases.value)).join("、")
);
const baseLoading = ref(false);
const baseError = ref("");
const question = ref("");
const useRerank = ref(true);
const asking = ref(false);
const turns = ref<ChatTurn[]>([]);
const latestResult = ref<AskResult | null>(null);
const requestError = ref("");
const displayedEvidence = computed(() => evidenceRows(latestResult.value, "ask"));
const filterFields = ref<KnowledgeMetadataField[]>([]);
const metadataFieldError = ref("");
const metadataFilters = ref<AssetMetadata>({});
const contentTypes = ref<string[]>([]);
const fixedTagFilters = ref<string[]>([]);
const contentTypeOptions = ref<ClassificationOption[]>([]);
const knowledgeTagOptions = ref<ClassificationOption[]>([]);
const refreshingScope = ref(false);
watch(selectedBaseIds, () => {
  if (refreshingScope.value) return;
  clearResults();
  metadataFilters.value = {};
  void loadCommonMetadataFields();
}, { deep: true, flush: "sync" });

async function loadCommonMetadataFields() {
  metadataFieldError.value = "";
  const scope = boundedVisibleScope(selectedBaseIds.value, bases.value);
  if (!scope.length) {
    filterFields.value = [];
    return;
  }
  let result: KnowledgeMetadataField[][];
  try {
    result = await Promise.all(scope.map(async (kbId) => {
      const response = await MetadataAPI.fields(kbId);
      return response.data.data ?? [];
    }));
  } catch {
    filterFields.value = [];
    metadataFieldError.value = "元数据筛选配置暂不可用，仍可按问题检索。";
    return;
  }
  const byCode = result.slice(1).map((fields) => new Map(fields.map((field) => [field.field_code, field])));
  filterFields.value = (result[0] ?? [])
    .filter((field) => field.is_enabled && field.filterable)
    .flatMap((field) => {
      const matches = byCode.map((fields) => fields.get(field.field_code));
      if (matches.some((match) => !match || !match.is_enabled || !match.filterable)) return [];
      const commonOptions = field.options.filter((option) =>
        option.is_enabled && matches.every((match) => match?.options.some((candidate) => candidate.is_enabled && candidate.value === option.value))
      );
      if (!commonOptions.length) return [];
      return [{ ...field, applies_to: "both" as const, options: commonOptions }];
    });
  const validValues = new Map(filterFields.value.map((field) => [
    field.field_code,
    new Set(field.options.map((option) => option.value)),
  ]));
  metadataFilters.value = Object.fromEntries(
    Object.entries(metadataFilters.value)
      .map(([code, values]) => [code, values.filter((value) => validValues.get(code)?.has(value))])
      .filter(([code, values]) => validValues.has(code as string) && (values as string[]).length)
  );
}

async function loadClassificationOptions() {
  try {
    const [types, tags] = await Promise.all([
      DictAPI.getInitDict("knowledge_content_type"),
      DictAPI.getInitDict("knowledge_tag"),
    ]);
    const mapOptions = (items: DictDataTable[]): ClassificationOption[] => items
      .filter((item) => item.dict_value != null && item.dict_label != null && item.status === 0)
      .map((item) => ({ value: item.dict_value!, label: item.dict_label! }));
    contentTypeOptions.value = mapOptions(types.data.data ?? []);
    knowledgeTagOptions.value = mapOptions(tags.data.data ?? []);
  } catch {
    contentTypeOptions.value = [];
    knowledgeTagOptions.value = [];
  }
  contentTypes.value = contentTypes.value.filter((value) => contentTypeOptions.value.some((option) => option.value === value));
  fixedTagFilters.value = fixedTagFilters.value.filter((value) => knowledgeTagOptions.value.some((option) => option.value === value));
}

function classificationLabel(options: ClassificationOption[], value: string) {
  return options.find((option) => option.value === value)?.label ?? value;
}

function formatHitMetadata(values?: AssetMetadata) {
  if (!values) return "";
  return Object.entries(values).map(([code, selected]) => {
    const field = filterFields.value.find((item) => item.field_code === code);
    const labels = selected.map((value) => field?.options.find((option) => option.value === value)?.label ?? value);
    return labels.length ? `${field?.label ?? code}: ${labels.join("、")}` : "";
  }).filter(Boolean).join(" · ");
}

async function loadBases() {
  baseLoading.value = true;
  baseError.value = "";
  try {
    const { data } = await BaseAPI.list();
    const nextBases = data.data ?? [];
    refreshingScope.value = true;
    bases.value = nextBases;
    selectedBaseIds.value = selectedBaseIds.value.length
      ? boundedVisibleScope(selectedBaseIds.value, bases.value)
      : bases.value.slice(0, MAX_KB_SELECTION).map((base) => base.id);
    refreshingScope.value = false;
    await loadCommonMetadataFields();
  } catch (error) {
    baseError.value =
      error instanceof Error ? `知识库加载失败：${error.message}` : "知识库加载失败，请重试";
  } finally {
    refreshingScope.value = false;
    baseLoading.value = false;
  }
}

function clearResults() {
  turns.value = [];
  latestResult.value = null;
  requestError.value = "";
}

function resetConversation() {
  clearResults();
  question.value = "";
}

async function handleAsk() {
  const scope = boundedVisibleScope(selectedBaseIds.value, bases.value);
  if (!scope.length || scope.length !== selectedBaseIds.value.length) {
    ElMessage.warning("请选择知识库");
    return;
  }
  const q = question.value.trim();
  if (!q || asking.value) return;

  // 历史不含当前问题；当前问题由 question 字段单独传给后端。
  // 后端 rewrite 只把历史用于补全指代，原始 question 仍用于生成答案。
  const history: HistoryTurn[] = turns.value
    .slice(-MAX_HISTORY)
    .map((t) => ({ role: t.role, content: t.content }));

  asking.value = true;
  requestError.value = "";
  latestResult.value = null;
  try {
    const { data } = await QAAPI.ask({
      kb_ids: scope,
      question: q,
      mode: "ask",
       use_rerank: useRerank.value,
       history: history.length ? history : undefined,
       metadata_filters: Object.keys(metadataFilters.value).length ? metadataFilters.value : undefined,
       ...(contentTypes.value.length ? { content_types: contentTypes.value } : {}),
       ...(fixedTagFilters.value.length ? { tags: fixedTagFilters.value } : {}),
     });
    const res = data.data;
    if (!res) throw new Error("响应为空");
    latestResult.value = res;
    turns.value.push(
      { role: "user", content: q },
      { role: "assistant", content: res.answer || "（无回答）" }
    );
  } catch (error) {
    // 请求层已有全局错误提示；这里只保证会话状态一致，不重复弹窗
    const msg = error instanceof Error ? error.message : "问答请求失败";
    requestError.value = `请求失败：${msg}`;
  } finally {
    asking.value = false;
  }
}

let initialLoadStarted = false;
onMounted(() => {
  initialLoadStarted = true;
  void Promise.all([loadBases(), loadClassificationOptions()]);
});
// onActivated also runs on initial mount, so let onMounted own the first request.
onActivated(() => {
  if (initialLoadStarted && !baseLoading.value) void Promise.all([loadBases(), loadClassificationOptions()]);
});
</script>

<style scoped>
.qa-page {
  overflow: hidden;
}
.qa-side-panel {
  width: 100%;
  height: 100%;
}
.qa-main-card {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}
.qa-main-card :deep(.el-card__body) {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
}
.qa-main-scroll {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  overflow: auto;
}
.qa-scope-form :deep(.el-form-item) {
  margin-bottom: 0;
}
.qa-composer :deep(.el-form-item) {
  margin-bottom: var(--fa-space-2);
}
.qa-citations {
  margin-bottom: var(--fa-space-4);
  padding-bottom: var(--fa-space-2);
  border-bottom: 1px solid var(--el-border-color);
}
.qa-evidence__header {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--fa-space-2);
  margin-bottom: var(--fa-space-2);
}
.chat-block {
  padding-block: var(--fa-space-3);
}
.chat-turn {
  display: flex;
  flex-direction: column;
  margin-bottom: var(--fa-space-3);
}
.chat-turn:last-child {
  margin-bottom: 0;
}
.chat-turn--user {
  align-items: flex-end;
}
.chat-turn--assistant {
  align-items: flex-start;
}
.chat-role {
  margin-bottom: var(--fa-space-1);
  color: var(--el-text-color-secondary);
  font-size: var(--fa-font-xs);
}
.chat-bubble {
  max-width: min(85%, 900px);
  padding: var(--fa-space-2) var(--fa-space-3);
  border-radius: var(--fa-radius-sm);
  font-size: var(--fa-font-md);
  line-height: 1.7;
  overflow-wrap: anywhere;
}
.chat-turn--user .chat-bubble {
  color: var(--el-color-white);
  background: var(--el-color-primary);
}
.chat-turn--assistant .chat-bubble {
  color: var(--el-text-color-primary);
  background: var(--el-fill-color-light);
}
.evidence-list {
  display: grid;
  gap: var(--fa-space-3);
}
.evidence-item {
  min-width: 0;
  padding-block: var(--fa-space-3);
  border-bottom: 1px solid var(--el-border-color);
}
.evidence-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--fa-space-3);
  overflow-wrap: anywhere;
}
.evidence-meta {
  display: flex;
  flex-wrap: wrap;
  gap: var(--fa-space-2) var(--fa-space-3);
  margin-top: var(--fa-space-2);
  color: var(--el-text-color-secondary);
  font-size: var(--fa-font-xs);
  overflow-wrap: anywhere;
}
.evidence-preview {
  margin: var(--fa-space-2) 0 0;
  line-height: 1.6;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
.evidence-images {
  margin-top: var(--fa-space-2);
}
.evidence-images__label {
  display: block;
  margin-bottom: var(--fa-space-1);
  color: var(--el-text-color-secondary);
  font-size: var(--fa-font-xs);
}
.evidence-images__list {
  display: flex;
  flex-wrap: wrap;
  gap: var(--fa-space-2);
}
.evidence-image-item {
  width: 88px;
  margin: 0;
}
.evidence-image {
  width: 88px;
  height: 88px;
  border-radius: 6px;
  overflow: hidden;
  border: 1px solid var(--el-border-color-lighter);
  background: var(--el-fill-color-lighter);
}
.evidence-image__fallback {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  color: var(--el-text-color-secondary);
  font-size: var(--fa-font-xs);
}
.evidence-image__caption {
  margin-top: var(--fa-space-1);
  color: var(--el-text-color-secondary);
  font-size: var(--fa-font-xs);
  line-height: 1.4;
  overflow: hidden;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}

@media (width <= 1024px) {
  .qa-page {
    overflow: auto;
  }
  .qa-main-card {
    min-height: 360px;
    flex-shrink: 0;
  }
  .qa-main-scroll {
    overflow: visible;
  }
}

@media (width <= 640px) {
  .qa-main-card {
    min-height: 320px;
  }
  .qa-evidence__header {
    align-items: flex-start;
  }
  .evidence-heading {
    align-items: flex-start;
  }
}
</style>
