<!-- 人工分解：整篇招标文件阅读视图（章节导航 + 真实表格渲染 + 选中文本登记事项） -->
<template>
  <ElCard
    class="fa-card bid-reader"
    body-class="flex min-h-0 flex-1 flex-col gap-3 p-4"
    :aria-busy="loading"
  >
    <header class="bid-reader__header">
      <div class="min-w-0">
        <span class="eyebrow">{{ t("common.bid.documentReader.title") }}</span>
        <p class="fa-hint">{{ t("common.bid.documentReader.subtitle") }}</p>
      </div>
      <ElButton type="primary" @click="readerVisible = true">
        <ElIcon><FaSvgIcon icon="ri:book-open-line" /></ElIcon>
        {{ t("common.bid.documentReader.openReader") }}
      </ElButton>
    </header>

    <FaDialog
      v-model="readerVisible"
      :title="t('common.bid.documentReader.title')"
      width="calc(100vw - 32px)"
      :draggable="false"
      append-to-body
      @close="closeReader"
    >
      <div class="bid-reader__workspace" :aria-busy="loading">
        <header class="bid-reader__header">
          <p class="fa-hint">{{ t("common.bid.documentReader.subtitle") }}</p>
          <ElButton :loading="loading" @click="load">
            <ElIcon><FaSvgIcon icon="ri:refresh-line" /></ElIcon>
            {{ t("common.bid.documentReader.refresh") }}
          </ElButton>
        </header>

        <FaEmptyState
          v-if="!snapshotId && !loading"
          icon="ri:file-search-line"
          :title="emptyTitle"
          :description="emptyDescription"
          compact
        >
          <div class="bid-reader__empty-action">
            <p v-if="loadError" class="bid-reader__load-error" role="alert">{{ loadError }}</p>
            <ElButton
              v-if="hasDocuments !== false"
              v-hasPerm="['module_bid:requirement:update']"
              type="primary"
              :loading="preparingSource"
              @click="prepareSource"
            >
              {{ emptyActionLabel }}
            </ElButton>
          </div>
        </FaEmptyState>

        <p v-else-if="loading && !nodes.length" class="fa-hint" role="status">
          {{ t("common.bid.documentReader.loading") }}
        </p>

        <div v-else class="bid-reader__body">
          <aside class="bid-reader__aside">
            <section class="bid-reader__panel bid-reader__panel--toc">
              <div class="bid-reader__panel-head">
                <h4>{{ t("common.bid.documentReader.tocTitle") }}</h4>
              </div>
              <nav
                v-if="outline.length"
                class="bid-reader__toc"
                :aria-label="t('common.bid.documentReader.tocTitle')"
              >
                <button
                  v-for="item in outline"
                  :key="item.node_id"
                  type="button"
                  class="bid-reader__toc-item"
                  :style="{ paddingLeft: `${8 + item.indent * 12}px` }"
                  :title="item.text"
                  @click="scrollToNode(item.node_id)"
                >
                  {{ item.text }}
                </button>
              </nav>
              <p v-else class="bid-reader__empty">{{ t("common.bid.documentReader.tocEmpty") }}</p>
            </section>

            <section class="bid-reader__panel bid-reader__panel--markers">
              <div class="bid-reader__panel-head">
                <h4>{{ t("common.bid.documentReader.markerTitle") }}</h4>
              </div>
              <div class="bid-reader__panel-body">
                <BidMarkerChecklist
                  :markers="markers"
                  :covered-node-ids="coveredNodeIds"
                  @select="scrollToNode"
                />
              </div>
            </section>
          </aside>

          <main ref="contentPane" class="bid-reader__content" @mouseup="handleSelectionEnd">
            <div ref="contentBody" class="bid-reader__doc">
              <BidDocumentNodeView
                v-for="root in rootNodes"
                :key="root.node_id"
                :node="root"
                :children-map="childrenMap"
              />
              <p v-if="!rootNodes.length" class="fa-hint">
                {{ t("common.bid.documentReader.noNodes") }}
              </p>
              <button
                v-if="selectionAction.visible"
                type="button"
                class="bid-reader__selection-action"
                :style="{ top: `${selectionAction.top}px`, left: `${selectionAction.left}px` }"
                @mousedown.prevent
                @click="openCreateDialog"
              >
                {{ t("common.bid.documentReader.selectionAction") }}
              </button>
            </div>
          </main>
        </div>

        <ElDialog
          v-model="dialogVisible"
          :title="t('common.bid.documentReader.dialogTitle')"
          width="min(560px, calc(100vw - 32px))"
          destroy-on-close
          append-to-body
          :close-on-click-modal="false"
        >
          <div class="bid-reader__dialog">
            <section class="bid-reader__source">
              <span class="eyebrow">{{ t("common.bid.documentReader.quoteTitle") }}</span>
              <blockquote>{{ selectionAction.quote }}</blockquote>
              <p class="fa-hint">
                {{ t("common.bid.documentReader.sourceNode", { nodeId: selectionAction.nodeId }) }}
              </p>
              <p v-if="selectionAction.spannedNodeIds.length > 1" class="bid-reader__dialog-hint">
                {{
                  t("common.bid.documentReader.multiNodeHint", {
                    count: selectionAction.spannedNodeIds.length,
                  })
                }}
              </p>
            </section>

            <ElForm label-position="left" label-width="88px">
              <ElFormItem :label="t('common.bid.documentReader.requirementText')">
                <ElInput
                  v-model="form.requirementText"
                  type="textarea"
                  :rows="4"
                  maxlength="2000"
                  show-word-limit
                  :placeholder="t('common.bid.documentReader.requirementPlaceholder')"
                />
              </ElFormItem>
              <ElFormItem :label="t('common.bid.documentReader.category')">
                <ElSelect
                  v-model="form.category"
                  class="w-full"
                  clearable
                  :placeholder="t('common.bid.documentReader.categoryPlaceholder')"
                >
                  <ElOption
                    v-for="option in CATEGORY_OPTIONS"
                    :key="option.value"
                    :label="t(option.labelKey)"
                    :value="option.value"
                  />
                </ElSelect>
              </ElFormItem>
              <ElFormItem :label="t('common.bid.documentReader.note')">
                <ElInput
                  v-model="form.note"
                  type="textarea"
                  :rows="2"
                  maxlength="2000"
                  :placeholder="t('common.bid.documentReader.notePlaceholder')"
                />
              </ElFormItem>
            </ElForm>
          </div>

          <template #footer>
            <ElButton @click="dialogVisible = false">{{ t("common.cancel") }}</ElButton>
            <ElButton type="primary" :loading="submitting" @click="submitManualItem">
              {{ t("common.bid.documentReader.submit") }}
            </ElButton>
          </template>
        </ElDialog>
      </div>
    </FaDialog>
  </ElCard>
</template>

<script setup lang="ts">
import { ElMessage } from "element-plus";
import BidRequirementAPI, { type ChecklistItem } from "@/api/module_bid/requirement";
import type {
  BidDocumentNode,
  BidManualItemCategory,
  BidMarkerClause,
} from "@/api/module_bid/types";
import BidDocumentNodeView from "./BidDocumentNodeView.vue";
import BidMarkerChecklist from "./BidMarkerChecklist.vue";

defineOptions({ name: "BidDocumentReader", inheritAttrs: false });

const props = defineProps<{ projectId: number; refreshKey?: number }>();

const { t } = useI18n();

const CATEGORY_OPTIONS: { value: BidManualItemCategory; labelKey: string }[] = [
  { value: "qualification", labelKey: "common.bid.documentReader.categories.qualification" },
  { value: "substantive", labelKey: "common.bid.documentReader.categories.substantive" },
  { value: "scoring", labelKey: "common.bid.documentReader.categories.scoring" },
  {
    value: "technical_commercial",
    labelKey: "common.bid.documentReader.categories.technical_commercial",
  },
  {
    value: "format_attachment",
    labelKey: "common.bid.documentReader.categories.format_attachment",
  },
  { value: "other", labelKey: "common.bid.documentReader.categories.other" },
];

interface OutlineItem {
  node_id: string;
  text: string;
  indent: number;
}

const snapshotId = ref<number | null>(null);
/**
 * 项目下是否已上传招标文件：true=已上传，false=没有文件，null=尚未确认。
 * 确认「没有文件」时隐藏「准备原文」入口；尚未确认时保留入口，避免用户无路可走。
 */
const hasDocuments = ref<boolean | null>(null);
const nodes = ref<BidDocumentNode[]>([]);
const markers = ref<BidMarkerClause[]>([]);
const items = ref<ChecklistItem[]>([]);
const loading = ref(false);
const preparingSource = ref(false);
const loadError = ref("");
const submitting = ref(false);
const readerVisible = ref(false);
const dialogVisible = ref(false);
const contentPane = ref<HTMLElement | null>(null);
const contentBody = ref<HTMLElement | null>(null);
const form = reactive({
  requirementText: "",
  category: "" as BidManualItemCategory | "",
  note: "",
});
const selectionAction = reactive({
  visible: false,
  top: 0,
  left: 0,
  quote: "",
  nodeId: "",
  spannedNodeIds: [] as string[],
});

let requestId = 0;
let highlightTimer: ReturnType<typeof setTimeout> | undefined;
let highlightedElement: HTMLElement | null = null;

/** 父子索引：一次构建，后续渲染只做查表。 */
const childrenMap = computed(() => {
  const map = new Map<string, BidDocumentNode[]>();
  for (const node of nodes.value) {
    const key = node.parent_node_id ?? "";
    const bucket = map.get(key);
    if (bucket) bucket.push(node);
    else map.set(key, [node]);
  }
  for (const bucket of map.values()) bucket.sort((a, b) => a.ordinal - b.ordinal);
  return map;
});

/** 阅读顺序的根节点：父节点缺失的节点也按根处理。 */
const rootNodes = computed(() => {
  const ids = new Set(nodes.value.map((node) => node.node_id));
  const roots = nodes.value.filter((node) => !node.parent_node_id || !ids.has(node.parent_node_id));
  return roots.sort((a, b) => a.ordinal - b.ordinal);
});

/** 章节导航：只收录章节与节，缩进按标题层级。 */
const outline = computed<OutlineItem[]>(() => {
  const result: OutlineItem[] = [];
  const visited = new Set<string>();
  const walk = (parentId: string, depth: number) => {
    for (const child of childrenMap.value.get(parentId) ?? []) {
      if (visited.has(child.node_id)) continue;
      visited.add(child.node_id);
      if (child.node_type === "chapter" || child.node_type === "section") {
        const level = child.title_level ?? depth + 1;
        result.push({
          node_id: child.node_id,
          text: child.text ?? "",
          indent: Math.min(Math.max(level - 1, 0), 5),
        });
        walk(child.node_id, depth + 1);
      } else {
        walk(child.node_id, depth);
      }
    }
  };
  for (const root of rootNodes.value) walk(root.node_id, 0);
  return result;
});

/** 已覆盖的来源节点：任意应标事项引用过即视为覆盖。 */
const coveredNodeIds = computed(() => {
  const covered = new Set<string>();
  for (const item of items.value) {
    for (const nodeId of item.source_node_ids ?? []) covered.add(nodeId);
  }
  return covered;
});

/** 空态标题：区分「没有上传文件」与「已上传但还没有快照」。 */
const emptyTitle = computed(() =>
  hasDocuments.value === true
    ? t("common.bid.documentReader.readyTitle")
    : t("common.bid.documentReader.emptyTitle"),
);

/** 空态描述：说明能做什么、会不会影响自动分析。 */
const emptyDescription = computed(() =>
  hasDocuments.value === true
    ? t("common.bid.documentReader.readyDesc")
    : t("common.bid.documentReader.emptyDesc"),
);

/** 出口按钮文案：已上传时是「立即阅读原文」，加载失败后回退重试。 */
const emptyActionLabel = computed(() => {
  if (loadError.value) return t("common.bid.documentReader.retryPrepare");
  return hasDocuments.value === true
    ? t("common.bid.documentReader.readNow")
    : t("common.bid.documentReader.prepareSource");
});

/**
 * 探测项目下是否已上传招标文件：用于区分「没上传」与「已上传但还没出快照」。
 * 招标文件接口按需加载：它依赖全局请求实例，静态引入会与设置 store 形成循环依赖。
 * 请求失败时保持「尚未确认」，不额外报错，也不隐藏现有入口。
 */
async function detectDocuments(current: number) {
  try {
    const { default: BidTenderAPI } = await import("@/api/module_bid/tender");
    const response = await BidTenderAPI.page({
      project_id: props.projectId,
      page_no: 1,
      page_size: 1,
    });
    if (current !== requestId) return;
    const page = response.data.data;
    hasDocuments.value = (page?.total ?? 0) > 0 || (page?.items?.length ?? 0) > 0;
  } catch {
    if (current === requestId) hasDocuments.value = null;
  }
}

async function load() {
  dialogVisible.value = false;
  hideSelectionAction();
  const current = ++requestId;
  loading.value = true;
  preparingSource.value = false;
  loadError.value = "";
  try {
    const latest = await BidRequirementAPI.latestSnapshot(props.projectId);
    if (current !== requestId) return;
    snapshotId.value = latest.data.data?.snapshot_id ?? null;
    if (snapshotId.value == null) {
      nodes.value = [];
      markers.value = [];
      items.value = [];
      // 不阻塞空态渲染：探测结果回来后再切换文案。
      void detectDocuments(current);
      return;
    }
    const [nodeRes, markerRes, itemRes] = await Promise.all([
      BidRequirementAPI.documentNodes(snapshotId.value),
      BidRequirementAPI.markers(snapshotId.value),
      BidRequirementAPI.workbenchItems(snapshotId.value),
    ]);
    if (current !== requestId) return;
    nodes.value = nodeRes.data.data?.nodes ?? [];
    markers.value = markerRes.data.data?.markers ?? [];
    items.value = itemRes.data.data ?? [];
  } catch (error) {
    if (current === requestId) loadError.value = error instanceof Error ? error.message : t("common.bid.documentReader.loadError");
  } finally {
    if (current === requestId) loading.value = false;
  }
}

async function prepareSource() {
  if (preparingSource.value) return;
  const current = ++requestId;
  preparingSource.value = true;
  loading.value = true;
  loadError.value = "";
  try {
    const response = await BidRequirementAPI.prepareSource(props.projectId);
    if (current !== requestId) return;
    const preparedSnapshotId = response.data.data?.snapshot_id;
    if (preparedSnapshotId == null) throw new Error(t("common.bid.documentReader.loadError"));
    snapshotId.value = preparedSnapshotId;
    const [nodeRes, markerRes, itemRes] = await Promise.all([
      BidRequirementAPI.documentNodes(preparedSnapshotId),
      BidRequirementAPI.markers(preparedSnapshotId),
      BidRequirementAPI.workbenchItems(preparedSnapshotId),
    ]);
    if (current !== requestId) return;
    nodes.value = nodeRes.data.data?.nodes ?? [];
    markers.value = markerRes.data.data?.markers ?? [];
    items.value = itemRes.data.data ?? [];
  } catch (error) {
    if (current === requestId) {
      snapshotId.value = null;
      loadError.value = error instanceof Error ? error.message : t("common.bid.documentReader.loadError");
    }
  } finally {
    if (current === requestId) {
      preparingSource.value = false;
      loading.value = false;
    }
  }
}

/** 只刷新清单：新增事项后用于更新标记覆盖状态。 */
async function reloadItems() {
  const snapshot = snapshotId.value;
  if (snapshot == null) {
    items.value = [];
    return;
  }
  const res = await BidRequirementAPI.workbenchItems(snapshot);
  items.value = res.data.data ?? [];
}

/** 从选区起点向上找最近的节点容器。 */
function resolveNodeId(node: Node | null): string {
  if (!node) return "";
  let element: Element | null =
    node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
  while (element) {
    const id = element.getAttribute("data-node-id");
    if (id) return id;
    element = element.parentElement;
  }
  return "";
}

function hideSelectionAction() {
  selectionAction.visible = false;
}

/** 选区结束：在内容区内部才提供「新增事项」入口。 */
function handleSelectionEnd() {
  const pane = contentPane.value;
  const body = contentBody.value;
  if (!pane || !body) return;
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
    hideSelectionAction();
    return;
  }
  const range = selection.getRangeAt(0);
  if (!pane.contains(range.startContainer) || !pane.contains(range.endContainer)) {
    hideSelectionAction();
    return;
  }
  const quote = selection.toString().trim().slice(0, 1000);
  const startId = resolveNodeId(range.startContainer);
  if (!quote || !startId) {
    hideSelectionAction();
    return;
  }
  const spanned = [...new Set([startId, resolveNodeId(range.endContainer)].filter(Boolean))];
  const rects = Array.from(range.getClientRects());
  const endRect = rects[rects.length - 1] ?? range.getBoundingClientRect();
  const bodyRect = body.getBoundingClientRect();
  selectionAction.top = Math.min(
    Math.max(endRect.bottom - bodyRect.top + 8, 0),
    Math.max(bodyRect.height - 32, 0)
  );
  selectionAction.left = Math.min(
    Math.max(endRect.left - bodyRect.left, 8),
    Math.max(bodyRect.width - 140, 8)
  );
  selectionAction.quote = quote;
  selectionAction.nodeId = startId;
  selectionAction.spannedNodeIds = spanned;
  selectionAction.visible = true;
}

/** 选区被清空或移出内容区时收起浮动入口。 */
function handleSelectionChange() {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed) {
    hideSelectionAction();
    return;
  }
  const pane = contentPane.value;
  if (!pane || !pane.contains(selection.anchorNode)) hideSelectionAction();
}

function openCreateDialog() {
  if (!selectionAction.quote) return;
  form.requirementText = selectionAction.quote;
  form.category = "";
  form.note = "";
  dialogVisible.value = true;
  hideSelectionAction();
}

async function submitManualItem() {
  const snapshot = snapshotId.value;
  if (snapshot == null || submitting.value) return;
  const text = form.requirementText.trim();
  if (!text) {
    ElMessage.warning(t("common.bid.documentReader.textRequired"));
    return;
  }
  submitting.value = true;
  try {
    await BidRequirementAPI.createManualItem({
      snapshot_id: snapshot,
      requirement_text: text,
      category: form.category || null,
      level: null,
      source_refs: [{ node_id: selectionAction.nodeId, quote: selectionAction.quote }],
      status: "pending",
      note: form.note.trim() || null,
      materials: null,
      response_section: null,
    });
    ElMessage.success(t("common.bid.documentReader.submitSuccess"));
    dialogVisible.value = false;
    await reloadItems();
  } finally {
    submitting.value = false;
  }
}

/** 定位到内容区内的节点：只滚动内容区，避免带动外层工作区跳动。 */
function scrollToNode(nodeId: string) {
  const pane = contentPane.value;
  if (!pane || !nodeId) return;
  const target = pane.querySelector(`[data-node-id="${escapeSelector(nodeId)}"]`);
  if (!(target instanceof HTMLElement)) return;
  const offset = target.getBoundingClientRect().top - pane.getBoundingClientRect().top - 12;
  pane.scrollTo({ top: Math.max(pane.scrollTop + offset, 0), behavior: "smooth" });
  highlight(target);
}

function escapeSelector(value: string): string {
  if (typeof CSS !== "undefined" && typeof CSS.escape === "function") return CSS.escape(value);
  return value.replace(/["\\]/g, "\\$&");
}

/** 定位高亮：只保留一个定时器，卸载时清理。 */
function highlight(target: HTMLElement) {
  if (highlightTimer) clearTimeout(highlightTimer);
  highlightedElement?.classList.remove("is-highlighted");
  target.classList.add("is-highlighted");
  highlightedElement = target;
  highlightTimer = setTimeout(() => {
    highlightedElement?.classList.remove("is-highlighted");
    highlightedElement = null;
    highlightTimer = undefined;
  }, 2000);
}

function clearHighlight() {
  if (highlightTimer) clearTimeout(highlightTimer);
  highlightTimer = undefined;
  highlightedElement?.classList.remove("is-highlighted");
  highlightedElement = null;
}

function closeReader() {
  readerVisible.value = false;
  dialogVisible.value = false;
  hideSelectionAction();
  clearHighlight();
}

watch(readerVisible, (visible) => {
  if (visible) {
    document.addEventListener("selectionchange", handleSelectionChange);
    // 打开时补一次加载：后端解析阶段结束即落库快照，重开即可直接读到原文。
    if (snapshotId.value == null) void load();
  } else {
    document.removeEventListener("selectionchange", handleSelectionChange);
    dialogVisible.value = false;
    hideSelectionAction();
    clearHighlight();
  }
});

watch(() => props.projectId, closeReader);

watch(
  () => [props.projectId, props.refreshKey],
  () => {
    snapshotId.value = null;
    hasDocuments.value = null;
    nodes.value = [];
    markers.value = [];
    items.value = [];
    void load();
  },
  { immediate: true }
);

onDeactivated(closeReader);

onUnmounted(() => {
  requestId += 1;
  document.removeEventListener("selectionchange", handleSelectionChange);
  clearHighlight();
});
</script>

<style lang="scss" scoped>
.bid-reader {
  display: flex;
  flex: 0 0 auto;
  flex-direction: column;
  min-width: 0;
  color: var(--el-text-color-primary);
}

.bid-reader__workspace {
  display: flex;
  flex-direction: column;
  gap: var(--fa-space-3, 12px);
  height: calc(92dvh - 128px);
  min-height: 0;
  overflow: hidden;
}

.bid-reader__header {
  flex: 0 0 auto;
  flex-wrap: wrap;
}

.bid-reader__header .fa-hint {
  flex: 1 1 0%;
  min-width: 0;
}

.bid-reader__header,
.bid-reader__panel-head {
  display: flex;
  gap: var(--fa-space-2, 8px);
  align-items: center;
  justify-content: space-between;
}

.bid-reader__header h3,
.bid-reader__panel-head h4 {
  margin: 0;
}

.eyebrow {
  font-size: var(--el-font-size-small);
  color: var(--el-text-color-secondary);
}

.bid-reader__panel-head h4 {
  font-size: var(--fa-font-md, 14px);
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.bid-reader__body {
  display: grid;
  flex: 1 1 auto;
  grid-template-rows: minmax(0, 1fr);
  grid-template-columns: minmax(220px, 280px) minmax(0, 1fr);
  gap: var(--fa-space-3, 12px);
  min-width: 0;
  min-height: 0;
}

.bid-reader__aside {
  display: flex;
  flex-direction: column;
  gap: var(--fa-space-3, 12px);
  min-width: 0;
  min-height: 0;
}

.bid-reader__panel {
  display: flex;
  flex-direction: column;
  gap: var(--fa-space-2, 8px);
  min-width: 0;
  min-height: 0;
  padding: var(--fa-space-3, 12px);
  background: var(--el-fill-color-lighter);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-border-radius-base);
}

.bid-reader__panel--toc {
  flex: 1 1 0%;
}

.bid-reader__panel--markers {
  flex: 1 1 0%;
}

.bid-reader__panel-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
}

.bid-reader__toc {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-height: 0;
  overflow: auto;
}

.bid-reader__toc-item {
  flex-shrink: 0;
  padding: var(--fa-space-1, 4px) var(--fa-space-2, 8px);
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: var(--fa-font-sm, 13px);
  color: var(--el-text-color-regular);
  text-align: left;
  white-space: nowrap;
  cursor: pointer;
  background: transparent;
  border: 0;
  border-radius: var(--fa-radius-xs, 6px);
}

.bid-reader__toc-item:hover {
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}

.bid-reader__toc-item:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: -2px;
}

.bid-reader__empty {
  margin: 0;
  font-size: var(--fa-font-sm, 13px);
  color: var(--el-text-color-secondary);
}

.bid-reader__content {
  min-width: 0;
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-border-radius-base);
}

.bid-reader__doc {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: var(--fa-space-3, 12px);
  max-width: 880px;
  padding: var(--fa-space-5, 20px);
  margin: 0 auto;
}

.bid-reader__selection-action {
  position: absolute;
  z-index: 2;
  padding: var(--fa-space-1, 4px) var(--fa-space-3, 12px);
  font-size: var(--fa-font-sm, 13px);
  color: var(--el-color-white);
  cursor: pointer;
  background: var(--el-color-primary);
  border: 0;
  border-radius: var(--fa-radius-pill, 999px);
  box-shadow: var(--fa-shadow-pop);
}

.bid-reader__selection-action:hover {
  background: var(--el-color-primary-dark-2);
}

.bid-reader__selection-action:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: 2px;
}

.bid-reader__dialog {
  display: flex;
  flex-direction: column;
  gap: var(--fa-space-3, 12px);
  max-height: 65dvh;
  overflow: auto;
}

.bid-reader__source {
  padding: var(--fa-space-3, 12px);
  background: var(--el-fill-color-light);
  border-radius: var(--el-border-radius-base);
}

.bid-reader__source blockquote {
  margin: var(--fa-space-2, 8px) 0 0;
  font-size: var(--fa-font-sm, 13px);
  line-height: 1.7;
  color: var(--el-text-color-regular);
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}

.bid-reader__source p {
  margin: var(--fa-space-2, 8px) 0 0;
}

.bid-reader__dialog-hint {
  font-size: var(--fa-font-xs, 12px);
  color: var(--el-color-warning);
}

@media (width <= 760px) {
  .bid-reader__body {
    grid-template-rows: minmax(0, 1fr) minmax(0, 2fr);
    grid-template-columns: minmax(0, 1fr);
  }

  .bid-reader__aside {
    display: grid;
    grid-template-rows: minmax(0, 1fr);
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .bid-reader__panel,
  .bid-reader__doc {
    padding: var(--fa-space-2, 8px);
  }
}
</style>
