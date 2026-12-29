<template>
  <section class="bid-report" :aria-busy="loading">
    <header class="report-heading">
      <div class="report-heading-text">
        <h2>解析报告</h2>
        <p class="fa-hint">板块可收起；点击事项，右侧原文自动定位并高亮。</p>
      </div>
      <ElButton :loading="loading" @click="load">刷新报告</ElButton>
    </header>

    <ElAlert v-if="error" type="error" :title="error" :closable="false" class="report-error" />
    <div v-else-if="!loading && !report" class="report-empty">
      <span class="fa-hint">暂无解析报告，请先上传并分析招标文件。</span>
    </div>

    <div v-if="report" ref="reportBody" class="report-body">
      <!-- 连接线：点选事项后从左栏条目画到右侧原文高亮节点，随滚动实时更新。 -->
      <svg v-if="connector" class="report-connector" aria-hidden="true" :width="connector.width" :height="connector.height">
        <path :d="connector.path" />
        <circle :cx="connector.endX" :cy="connector.endY" r="3" />
      </svg>
      <!-- 左栏：基本信息 + 指标 + 可折叠板块 + 材料清单 + 自检。 -->
      <div class="report-list" @scroll.passive="updateConnector">
        <!-- 项目基本信息：未提取到则整块不渲染。 -->
        <section v-if="basicInfoRows.length" class="report-section" data-section="basic-info">
          <div class="report-basic-info">
            <div v-for="row in basicInfoRows" :key="row.label" class="report-basic-info-row">
              <span class="report-basic-info-label">{{ row.label }}</span>
              <span class="report-basic-info-value">{{ row.value }}</span>
            </div>
          </div>
        </section>

        <!-- 指标条：完成度由服务端统计，前端只展示。 -->
        <section class="report-metrics" aria-label="解析指标">
          <div class="report-metric">
            <span class="report-metric-label">应标事项</span>
            <span class="report-metric-value">{{ report.metrics.item_count }}</span>
          </div>
          <div class="report-metric">
            <span class="report-metric-label">重点标记</span>
            <span class="report-metric-value">{{ report.metrics.marker_count }}</span>
          </div>
          <div class="report-metric" :class="{ 'is-warning': report.metrics.needs_review > 0 }">
            <span class="report-metric-label">建议人工关注</span>
            <span class="report-metric-value">{{ report.metrics.needs_review }}</span>
          </div>
          <div class="report-metric">
            <span class="report-metric-label">批次</span>
            <span class="report-metric-value">{{ report.metrics.batch_total - report.metrics.batch_failed }}/{{ report.metrics.batch_total }}</span>
          </div>
        </section>

        <!-- 五板块：按风险优先级排序，资格/废标在前；标题行可收起。 -->
        <section
          v-for="block in visibleBlocks"
          :key="block.key"
          class="report-section"
          :data-section="block.key"
        >
          <header class="report-section-heading is-toggle" @click="toggleSection(block.key)">
            <span class="report-section-arrow" :class="{ 'is-open': isSectionOpen(block.key) }" aria-hidden="true">▸</span>
            <h3>{{ block.title }}</h3>
            <ElTag v-if="block.risk" :type="block.risk" size="small" effect="light">{{ block.riskLabel }}</ElTag>
            <span class="report-section-count">{{ sectionTotal(block.section) }} 条</span>
          </header>
          <ul v-if="isSectionOpen(block.key)" class="report-items">
            <template v-for="entry in block.section.items" :key="entry.item_type === 'entity' ? entry.node_id : entry.point_id">
              <li
                v-if="entry.item_type === 'entity'"
                class="report-entity"
                :data-entity-id="entry.node_id"
              >
              <button
                type="button"
                class="report-entity-toggle"
                :aria-expanded="isEntityOpen(entry.node_id ?? '')"
                @click="toggleEntity(entry.node_id ?? '')"
              >
                <span class="report-entity-title" :title="entityFor(entry.node_id)?.title">
                  {{ entityTitle(entry) }}
                </span>
                <span v-if="entry.entity_kind !== 'scoring_table'" class="report-entity-summary">
                  {{ entry.row_count ?? entityFor(entry.node_id)?.rows.length ?? 0 }} 行
                </span>
                <ElTag v-if="entry.needs_review" type="warning" size="small" effect="plain">待复核</ElTag>
                <span class="report-entity-arrow" :class="{ 'is-open': isEntityOpen(entry.node_id ?? '') }" aria-hidden="true">▸</span>
              </button>
              <div v-if="isEntityOpen(entry.node_id ?? '') && entityFor(entry.node_id)" class="report-entity-detail">
                <table v-if="entry.entity_kind === 'scoring_table'" class="report-entity-table">
                  <thead><tr><th>评分因素</th><th>分值</th><th>评分标准</th></tr></thead>
                  <tbody>
                    <tr v-for="factor in entityFor(entry.node_id)?.score_factors" :key="factor.row_node_id">
                      <td>{{ factor.dimension }}</td><td>{{ factor.points }}</td><td>{{ factor.criteria }}</td>
                    </tr>
                  </tbody>
                </table>
                <ul v-else-if="entry.entity_kind === 'letter'" class="report-entity-lines">
                  <li v-for="row in entityFor(entry.node_id)?.rows" :key="row.node_id" :title="row.cells.filter(Boolean).join(' / ')">
                    {{ truncateEntityLine(row.cells.filter(Boolean).join(' / ')) }}
                  </li>
                </ul>
                <table v-else class="report-entity-table">
                  <thead><tr><th v-for="(heading, index) in entityFor(entry.node_id)?.header" :key="index">{{ heading }}</th></tr></thead>
                  <tbody>
                    <tr v-for="row in entityFor(entry.node_id)?.rows" :key="row.node_id">
                      <td v-for="(cell, index) in row.cells" :key="index" :title="cell">{{ cell }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              </li>
              <li
                v-else
                class="report-item"
                :class="{ 'is-active': selected?.point_id === entry.point_id }"
                :data-point-id="entry.point_id"
                role="button"
                tabindex="0"
                @click="selectEntry(entry)"
                @keydown.enter="selectEntry(entry)"
              >
                <span class="report-item-text" :title="entry.title">{{ shortTitle(entry.title) }}</span>
                <ElTag v-if="entry.score?.points != null" type="primary" size="small" effect="plain" class="report-item-score">
                  {{ entry.score.points }} 分
                </ElTag>
                <ElTag v-if="entry.needs_review" type="warning" size="small" effect="plain">需关注</ElTag>
                <span v-if="selected?.point_id === entry.point_id" class="report-item-anchor" :data-anchor-point="entry.point_id" aria-hidden="true" />
              </li>
            </template>
          </ul>
        </section>

        <!-- 应答文件清单：materials 聚合，可收起。 -->
        <section v-if="report.materials.length" class="report-section" data-section="materials">
          <header class="report-section-heading is-toggle" @click="toggleSection('materials')">
            <span class="report-section-arrow" :class="{ 'is-open': isSectionOpen('materials') }" aria-hidden="true">▸</span>
            <h3>应答文件清单</h3>
            <span class="report-section-count">{{ report.materials.length }} 项</span>
          </header>
          <ul v-if="isSectionOpen('materials')" class="report-materials">
            <li v-for="material in report.materials" :key="material.name" class="report-material">
              <span>{{ material.name }}</span>
              <span v-if="material.count > 1" class="report-material-count">{{ material.count }} 处要求</span>
            </li>
          </ul>
        </section>

        <!-- 自检提示：引擎自检信号，默认折叠。 -->
        <section v-if="report.self_checks.total" class="report-section" data-section="self-checks">
          <header class="report-section-heading">
            <h3>自检提示</h3>
            <ElTag type="info" size="small" effect="plain">引擎自检，非待办</ElTag>
            <span class="report-section-count">{{ report.self_checks.total }} 条</span>
            <ElButton link type="primary" size="small" @click="selfChecksOpen = !selfChecksOpen">
              {{ selfChecksOpen ? "收起" : "展开" }}
            </ElButton>
          </header>
          <ul v-if="selfChecksOpen" class="report-checks">
            <li v-for="(check, index) in report.self_checks.summary" :key="index" class="report-check">
              <span class="report-check-count">×{{ check.count }}</span>
              <span class="report-check-text">{{ check.explanation }}</span>
            </li>
          </ul>
        </section>
      </div>

      <!-- 右栏：整篇招标文件阅读视图；点左栏事项后自动滚动定位并高亮引文。 -->
      <aside class="report-source">
        <header class="report-source-head">
          <span class="report-source-title">招标文件原文</span>
          <span v-if="selected" class="report-source-selected">正在对照：{{ selected.title }}</span>
        </header>
        <div ref="contentPane" class="report-source-content" @scroll.passive="updateConnector">
          <p v-if="sourceError" class="report-source-error" role="alert">{{ sourceError }}</p>
          <p v-else-if="sourceLoading && !rootNodes.length" class="fa-hint" role="status">原文加载中…</p>
          <div class="report-source-doc">
            <BidDocumentNodeView
              v-for="root in rootNodes"
              :key="root.node_id"
              :node="root"
              :children-map="childrenMap"
              :quotes-by-node="quotesByNode"
            />
            <p v-if="!sourceLoading && !rootNodes.length && !sourceError" class="fa-hint">未解析到原文内容。</p>
          </div>
        </div>
      </aside>
    </div>
  </section>
</template>

<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from "vue";
import { ElAlert, ElButton, ElTag } from "element-plus";
import BidRequirementAPI from "@/api/module_bid/requirement";
import type { BidDocumentNode, BidReport, BidReportEntry, BidReportEntity, BidReportEntityItem, BidReportSection } from "@/api/module_bid/types";
import BidDocumentNodeView from "./BidDocumentNodeView.vue";

defineOptions({ name: "BidLegacyReportView" });

const props = defineProps<{ snapshotId: number; refreshKey?: number }>();

const loading = ref(false);
const error = ref("");
const report = ref<BidReport | null>(null);
const selfChecksOpen = ref(false);
const openEntities = ref<Set<string>>(new Set());

function entityFor(nodeId?: string): BidReportEntity | undefined {
  return report.value?.entities.find((entity) => entity.node_id === nodeId);
}

function entityTitle(entry: BidReportEntityItem): string {
  if (entry.entity_kind === "scoring_table") {
    const factorCount = entry.factor_count ?? entityFor(entry.node_id)?.score_factors.length ?? 0;
    const pointsTotal = entry.points_total ?? entityFor(entry.node_id)?.score_factors.reduce((sum, factor) => sum + factor.points, 0) ?? 0;
    return `评分表（${factorCount} 因素 / ${pointsTotal} 分）`;
  }
  return entityFor(entry.node_id)?.title ?? entry.title;
}

function isEntityOpen(nodeId: string) {
  return openEntities.value.has(nodeId);
}

function toggleEntity(nodeId: string) {
  const next = new Set(openEntities.value);
  if (next.has(nodeId)) next.delete(nodeId);
  else next.add(nodeId);
  openEntities.value = next;
}

function truncateEntityLine(line: string) {
  return line.length > 120 ? `${line.slice(0, 120)}…` : line;
}

/** 板块折叠状态：资格与废标条款默认展开（风险最高），其余默认收起。 */
const DEFAULT_OPEN_SECTIONS = new Set(["qualification", "substantive"]);
const openSections = ref<Set<string>>(new Set(DEFAULT_OPEN_SECTIONS));

function isSectionOpen(key: string) {
  return openSections.value.has(key);
}

function toggleSection(key: string) {
  const next = new Set(openSections.value);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  openSections.value = next;
}

/** 左栏单行条目标题：超长截断为 18 字 + 省略号，悬停可看全文。 */
function shortTitle(title: string) {
  const text = title ?? "";
  return text.length > 18 ? `${text.slice(0, 18)}…` : text;
}

/** 板块展示顺序：资格（废标风险）→ 废标/实质性 → 评分 → 服务需求 → 其他。 */
const BLOCK_ORDER: Array<{
  key: keyof BidReport["sections"];
  title: string;
  risk?: "danger" | "warning";
  riskLabel?: string;
}> = [
  { key: "qualification", title: "资格要求", risk: "danger", riskLabel: "不满足即废标" },
  { key: "substantive", title: "废标条款（实质性要求）", risk: "danger", riskLabel: "高风险" },
  { key: "scoring", title: "评分项" },
  { key: "requirements", title: "服务需求" },
  { key: "other", title: "其他事项" },
];

const visibleBlocks = computed(() => {
  if (!report.value) return [];
  return BLOCK_ORDER.flatMap((block) => {
    const section = report.value?.sections[block.key] as BidReportSection | undefined;
    return section && sectionTotal(section) > 0 ? [{ ...block, section }] : [];
  });
});

/** 板块条目总数：清单条目 + 实体条目；纯实体板块（count=0）不能被隐藏。 */
function sectionTotal(section: BidReportSection): number {
  return section.count + (section.entity_count ?? 0);
}

/** 基本信息头部：字段有序展示，空值不渲染。 */
const BASIC_INFO_LABELS: Array<{ key: string; label: string }> = [
  { key: "project_name", label: "项目名称" },
  { key: "budget", label: "预算金额" },
  { key: "price_cap", label: "最高限价" },
  { key: "deadline", label: "截止时间" },
  { key: "bond", label: "保证金" },
  { key: "contact", label: "联系方式" },
];

const basicInfoRows = computed(() => {
  const info = report.value?.basic_info;
  if (!info) return [];
  return BASIC_INFO_LABELS.flatMap(({ key, label }) => {
    const value = (info as Record<string, unknown>)[key];
    return typeof value === "string" && value.trim() ? [{ label, value: value.trim() }] : [];
  });
});

/** 右栏：整篇原文（与阅读器同源），点选事项后定位高亮。 */
const nodes = ref<BidDocumentNode[]>([]);
const sourceLoading = ref(false);
const sourceError = ref("");
const selected = ref<BidReportEntry | null>(null);
const contentPane = ref<HTMLElement | null>(null);
const reportBody = ref<HTMLElement | null>(null);
let sourceRequest = 0;

/** 父子索引：一次构建，渲染只做查表。 */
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

/** 当前选中事项的引文索引：节点 ID → 命中引文列表。 */
const quotesByNode = computed(() => {
  const entry = selected.value;
  if (!entry) return undefined;
  const map = new Map<string, string[]>();
  for (const [index, nodeId] of entry.source_node_ids.entries()) {
    const quote = entry.source_quotes[index];
    if (!quote) continue;
    const bucket = map.get(nodeId);
    if (bucket) bucket.push(quote);
    else map.set(nodeId, [quote]);
  }
  return map;
});

/** 点选事项：右侧文章滚动到首个引用节点并短暂高亮，同时画连接线。 */
async function selectEntry(entry: BidReportEntry) {
  selected.value = entry;
  // 等引文高亮渲染完成后定位。
  await nextTick();
  const firstNodeId = entry.source_node_ids[0];
  if (firstNodeId) scrollToNode(firstNodeId);
  scheduleConnector();
}

function escapeSelector(value: string): string {
  if (typeof CSS !== "undefined" && typeof CSS.escape === "function") return CSS.escape(value);
  return value.replace(/["\\]/g, "\\$&");
}

/** 定位到内容区内的节点：只滚动内容区，避免带动外层工作区跳动。 */
function scrollToNode(nodeId: string) {
  const pane = contentPane.value;
  if (!pane || !nodeId) return;
  const target = pane.querySelector(`[data-node-id="${escapeSelector(nodeId)}"]`);
  if (!(target instanceof HTMLElement)) return;
  const offset = target.getBoundingClientRect().top - pane.getBoundingClientRect().top - 12;
  pane.scrollTo({ top: Math.max(pane.scrollTop + offset, 0), behavior: "smooth" });
  flashHighlight(target);
}

let highlightTimer: ReturnType<typeof setTimeout> | undefined;
let highlightedElement: HTMLElement | null = null;

/** 定位高亮：只保留一个定时器，卸载时清理。 */
function flashHighlight(target: HTMLElement) {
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

/** 连接线：点选事项后从左栏条目画到右侧原文节点。 */
interface Connector {
  width: number;
  height: number;
  path: string;
  endX: number;
  endY: number;
}

const connector = ref<Connector | null>(null);
let connectorRaf = 0;

/** 找到当前选中条目的锚点元素：直接按属性查 DOM，避免 v-for ref 数组的时序问题。 */
function selectedAnchor(): HTMLElement | null {
  const pointId = selected.value?.point_id;
  const body = reportBody.value;
  if (!pointId || !body) return null;
  return body.querySelector(`[data-anchor-point="${escapeSelector(pointId)}"]`);
}

/** 端点几何：相对 report-body 的坐标（querySelector 已限定在组件子树内，无需再查连接状态）。 */
function anchorPoint(element: HTMLElement): { x: number; y: number } | null {
  const body = reportBody.value;
  if (!body) return null;
  const rect = element.getBoundingClientRect();
  const base = body.getBoundingClientRect();
  return { x: rect.right - base.left, y: rect.top + rect.height / 2 - base.top };
}

/** 计算连接线：起点=左栏选中条目右缘中点，终点=右侧高亮节点左缘中点。 */
function updateConnector() {
  connector.value = null;
  const body = reportBody.value;
  const anchor = selectedAnchor();
  if (!body || !anchor) return;
  const firstNodeId = selected.value?.source_node_ids[0];
  if (!firstNodeId) return;
  const target = body.querySelector(`[data-node-id="${escapeSelector(firstNodeId)}"]`);
  if (!(target instanceof HTMLElement)) return;
  const from = anchorPoint(anchor);
  if (!from) return;
  const targetRect = target.getBoundingClientRect();
  const base = body.getBoundingClientRect();
  const endX = targetRect.left - base.left;
  const endY = targetRect.top + Math.min(targetRect.height / 2, 40) - base.top;
  const midX = (from.x + endX) / 2;
  connector.value = {
    width: body.clientWidth,
    height: body.clientHeight,
    path: `M ${from.x} ${from.y} C ${midX} ${from.y}, ${midX} ${endY}, ${endX} ${endY}`,
    endX,
    endY,
  };
}

/** 平滑滚动期间连续刷新连接线，时间盒 1.2 秒后停（滚动早已结束）。 */
function scheduleConnector() {
  const raf: (cb: () => void) => number =
    typeof requestAnimationFrame === "function"
      ? (cb) => requestAnimationFrame(cb)
      : (cb) => setTimeout(cb, 16) as unknown as number;
  const cancel: (id: number) => void =
    typeof cancelAnimationFrame === "function"
      ? (id) => cancelAnimationFrame(id)
      : (id) => clearTimeout(id as unknown as ReturnType<typeof setTimeout>);
  const deadline = Date.now() + 1200;
  const tick = () => {
    updateConnector();
    if (Date.now() < deadline) connectorRaf = raf(tick);
    else connectorRaf = 0;
  };
  connectorRaf = raf(tick);
}

function stopConnectorLoop() {
  if (!connectorRaf) return;
  if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(connectorRaf);
  else clearTimeout(connectorRaf as unknown as ReturnType<typeof setTimeout>);
  connectorRaf = 0;
}

/** 加载整篇原文（与阅读器同一接口）。 */
async function loadSource() {
  const request = ++sourceRequest;
  sourceLoading.value = true;
  sourceError.value = "";
  try {
    const response = await BidRequirementAPI.documentNodes(props.snapshotId);
    if (request !== sourceRequest) return;
    nodes.value = response.data.data?.nodes ?? [];
  } catch (caught) {
    if (request !== sourceRequest) return;
    nodes.value = [];
    sourceError.value = caught instanceof Error ? caught.message : "原文加载失败";
  } finally {
    if (request === sourceRequest) {
      sourceLoading.value = false;
      // 原文就绪后若已有点选事项，补一次定位（首次点选发生在加载完成前）。
      const pending = selected.value?.source_node_ids[0];
      if (pending) {
        await nextTick();
        scrollToNode(pending);
        scheduleConnector();
      }
    }
  }
}

async function load() {
  if (loading.value) return;
  loading.value = true;
  error.value = "";
  try {
    const response = await BidRequirementAPI.report(props.snapshotId);
    report.value = response.data.data;
    selected.value = null;
    connector.value = null;
    void loadSource();
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : "报告加载失败";
  } finally {
    loading.value = false;
  }
}
/** 测试钩子：暴露加载结果，供组件测试等待异步完成。 */
defineExpose({ report, error });

onMounted(() => {
  load();
  window.addEventListener("resize", updateConnector);
});
watch(() => [props.snapshotId, props.refreshKey], load);
onUnmounted(() => {
  clearHighlight();
  stopConnectorLoop();
  window.removeEventListener("resize", updateConnector);
});
</script>

<style scoped>
.bid-report {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 14px;
  min-height: 0;
}

.report-heading {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.report-heading-text h2 {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
}

.report-error,
.report-empty {
  padding: 12px 0;
}

.report-body {
  position: relative;
  display: flex;
  flex: 1 1 auto;
  gap: 16px;
  min-height: 0;
  /* 高度锁定：两栏在弹窗内固定高度，各自内部滚动，右栏不被左栏内容顶高。 */
  align-self: stretch;
  max-height: 100%;
}

/* 连接线层：不拦截鼠标事件，坐标系与 report-body 对齐。 */
.report-connector {
  position: absolute;
  inset: 0;
  z-index: 3;
  pointer-events: none;
  overflow: visible;
}

.report-connector path {
  fill: none;
  stroke: var(--el-color-primary-light-3);
  stroke-width: 2;
  stroke-dasharray: 6 4;
}

.report-connector circle {
  fill: var(--el-color-primary);
}

.report-list {
  display: flex;
  flex: 1 1 0;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
  overflow: auto;
  overscroll-behavior: contain;
}

.report-source {
  display: flex;
  flex: 2 1 0;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
  min-height: 0;
  padding-left: 16px;
  border-left: 1px solid var(--el-border-color-lighter);
}

.report-source-head {
  display: flex;
  flex: 0 0 auto;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
}

.report-source-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.report-source-selected {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  color: var(--el-color-primary);
}

.report-source-error {
  margin: 0;
  font-size: 12px;
  color: var(--el-color-danger);
}

.report-source-content {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
}

.report-source-doc {
  display: flex;
  flex-direction: column;
  gap: 12px;
  max-width: 860px;
  padding: 16px 20px;
  margin: 0 auto;
}

.report-metrics {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
  gap: 10px;
}

.report-basic-info {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 8px 16px;
  padding: 12px 14px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  background: var(--el-fill-color-light);
}

.report-basic-info-row {
  display: flex;
  gap: 8px;
  min-width: 0;
  font-size: 13px;
}

.report-basic-info-label {
  flex-shrink: 0;
  color: var(--el-text-color-secondary);
}

.report-basic-info-value {
  min-width: 0;
  overflow-wrap: anywhere;
  font-weight: 500;
}

.report-metric {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 10px 12px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  background: var(--el-fill-color-light);
}

.report-metric.is-warning .report-metric-value {
  color: var(--el-color-warning);
}

.report-metric-label {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.report-metric-value {
  font-size: 22px;
  font-weight: 600;
  line-height: 1.2;
}

.report-section {
  display: flex;
  flex: 0 0 auto;
  flex-direction: column;
  gap: 8px;
}

.report-section-heading {
  display: flex;
  align-items: center;
  gap: 10px;
}

.report-section-heading.is-toggle {
  cursor: pointer;
  user-select: none;
}

.report-section-heading h3 {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
}

.report-section-arrow {
  flex-shrink: 0;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  transition: transform 0.15s ease;
}

.report-section-arrow.is-open {
  transform: rotate(90deg);
}

.report-section-count {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.report-items {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.report-item {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  padding: 6px 10px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  background: var(--el-bg-color);
  cursor: pointer;
  transition: border-color 0.15s ease, background-color 0.15s ease;
}

.report-item:hover {
  border-color: var(--el-color-primary-light-5);
}

.report-item.is-active {
  border-color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}

.report-item:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: 1px;
}

.report-item-text {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 13px;
  text-align: left;
}

.report-item-score {
  flex-shrink: 0;
}

.report-entity {
  min-width: 0;
  overflow: hidden;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  background: var(--el-bg-color);
}

.report-entity-toggle {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 8px 10px;
  color: inherit;
  text-align: left;
  cursor: pointer;
  border: 0;
  background: transparent;
}

.report-entity-toggle:hover {
  background: var(--el-fill-color-light);
}

.report-entity-toggle:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: -2px;
}

.report-entity-title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 13px;
}

.report-entity-summary {
  flex-shrink: 0;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}

.report-entity-arrow {
  flex-shrink: 0;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  transition: transform 0.15s ease;
}

.report-entity-arrow.is-open {
  transform: rotate(90deg);
}

.report-entity-detail {
  max-width: 100%;
  overflow: auto;
  border-top: 1px solid var(--el-border-color-lighter);
}

.report-entity-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
}

.report-entity-table th,
.report-entity-table td {
  padding: 6px 8px;
  border-bottom: 1px solid var(--el-border-color-lighter);
  text-align: left;
  vertical-align: top;
}

.report-entity-table th {
  color: var(--el-text-color-secondary);
  font-weight: 500;
  background: var(--el-fill-color-light);
}

.report-entity-table tr:last-child td {
  border-bottom: 0;
}

.report-entity-lines {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 0;
  padding: 8px 12px;
  list-style: none;
}

.report-entity-lines li {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
}

/* 连接线起点锚点：零尺寸，仅提供几何位置。 */
.report-item-anchor {
  flex-shrink: 0;
  width: 0;
  height: 0;
}

.report-materials {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.report-material {
  display: flex;
  align-items: baseline;
  gap: 10px;
  padding: 6px 12px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  font-size: 13px;
}

.report-material-count {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.report-checks {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 0;
  padding: 10px 12px;
  list-style: none;
  border: 1px dashed var(--el-border-color-light);
  border-radius: 8px;
  background: var(--el-fill-color-blank);
}

.report-check {
  display: flex;
  gap: 8px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.report-check-count {
  flex-shrink: 0;
  font-weight: 600;
  color: var(--el-text-color-regular);
}

@media (width <= 900px) {
  .report-body {
    flex-direction: column;
    overflow: auto;
  }

  .report-list,
  .report-source {
    flex: none;
  }

  .report-source {
    padding-top: 12px;
    border-top: 1px solid var(--el-border-color-lighter);
    border-left: none;
    padding-left: 0;
  }

  .report-source-content {
    max-height: 60dvh;
  }
}
</style>
