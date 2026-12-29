<!-- 文档节点渲染：按节点类型输出标题、段落、列表与真实表格（表格行/单元格节点的正文为空） -->
<template>
  <!-- 文档根节点：只承载子节点 -->
  <div v-if="isDocument" :data-node-id="node.node_id" class="bid-reader__document">
    <template v-for="child in children" :key="child.node_id">
      <BidDocumentNodeView :node="child" :children-map="childrenMap" :quotes-by-node="quotesByNode" />
    </template>
  </div>

  <!-- 表格：按「表格行 → 表格单元格」还原真实表格结构 -->
  <template v-else-if="isTable">
    <table :data-node-id="node.node_id" class="bid-reader__table">
      <thead v-if="headerRows.length">
        <tr v-for="row in headerRows" :key="row.node_id" :data-node-id="row.node_id">
          <td
            v-for="cell in cellsOf(row)"
            :key="cell.node_id"
            :data-node-id="cell.node_id"
            :colspan="colspanOf(cell)"
            :class="cellClass(cell)"
            :title="warningTitle(cell)"
          >
            <BidQuoteText :text="cellText(cell)" :quotes="quotesByNode?.get(cell.node_id)" />
          </td>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in bodyRows" :key="row.node_id" :data-node-id="row.node_id">
          <td
            v-for="cell in cellsOf(row)"
            :key="cell.node_id"
            :data-node-id="cell.node_id"
            :colspan="colspanOf(cell)"
            :class="cellClass(cell)"
            :title="warningTitle(cell)"
          >
            <span v-if="cellText(cell)" class="bid-reader__cell-text">
              <BidQuoteText :text="cellText(cell)" :quotes="quotesByNode?.get(cell.node_id)" />
            </span>
            <template v-for="nested in nestedTables(cell)" :key="nested.node_id">
              <BidDocumentNodeView :node="nested" :children-map="childrenMap" :quotes-by-node="quotesByNode" />
            </template>
          </td>
        </tr>
      </tbody>
    </table>
    <p
      v-for="group in looseHeaderGroups"
      :key="group.node_id"
      :data-node-id="group.node_id"
      class="bid-reader__paragraph bid-reader__paragraph--muted"
    >
      {{ group.text }}
    </p>
  </template>

  <!-- 章节标题：标题与其子节点同级输出，子节点不得丢失 -->
  <template v-else-if="headingTag">
    <component
      :is="headingTag"
      :data-node-id="node.node_id"
      class="bid-reader__heading"
      :title="warningTitle(node)"
    >
      <BidQuoteText :text="node.text ?? ''" :quotes="nodeQuotes" />
    </component>
    <template v-for="child in children" :key="child.node_id">
      <BidDocumentNodeView :node="child" :children-map="childrenMap" :quotes-by-node="quotesByNode" />
    </template>
  </template>

  <!-- 列表组 -->
  <ul
    v-else-if="node.node_type === 'list_group'"
    :data-node-id="node.node_id"
    class="bid-reader__list"
  >
    <li
      v-for="child in children"
      :key="child.node_id"
      :data-node-id="child.node_id"
      class="bid-reader__list-item"
    >
      <span>
        <BidQuoteText :text="child.text ?? ''" :quotes="quotesByNode?.get(child.node_id)" />
      </span>
      <template v-for="nested in nestedTables(child)" :key="nested.node_id">
        <BidDocumentNodeView :node="nested" :children-map="childrenMap" :quotes-by-node="quotesByNode" />
      </template>
    </li>
  </ul>

  <!-- 独立出现的列表项（脱离列表组时按段落输出，避免出现非法的孤立列表项） -->
  <template v-else-if="node.node_type === 'list_item'">
    <p
      :data-node-id="node.node_id"
      class="bid-reader__paragraph bid-reader__list-item"
      :title="warningTitle(node)"
    >
      <BidQuoteText :text="node.text ?? ''" :quotes="nodeQuotes" />
    </p>
    <template v-for="child in children" :key="child.node_id">
      <BidDocumentNodeView :node="child" :children-map="childrenMap" :quotes-by-node="quotesByNode" />
    </template>
  </template>

  <!-- 段落类节点 -->
  <template v-else-if="paragraphClass">
    <p
      :data-node-id="node.node_id"
      :class="paragraphClass"
      :title="warningTitle(node)"
    >
      <BidQuoteText :text="node.text ?? ''" :quotes="nodeQuotes" />
    </p>
    <template v-for="child in children" :key="child.node_id">
      <BidDocumentNodeView :node="child" :children-map="childrenMap" :quotes-by-node="quotesByNode" />
    </template>
  </template>

  <!-- 其余节点：仅有正文时按段落输出，避免出现空白节点 -->
  <template v-else-if="node.text && !isTableStructure">
    <p
      :data-node-id="node.node_id"
      :class="fallbackClass"
      :title="warningTitle(node)"
    >
      <BidQuoteText :text="node.text ?? ''" :quotes="nodeQuotes" />
    </p>
    <template v-for="child in children" :key="child.node_id">
      <BidDocumentNodeView :node="child" :children-map="childrenMap" :quotes-by-node="quotesByNode" />
    </template>
  </template>
</template>

<script setup lang="ts">
import type { BidDocumentNode } from "@/api/module_bid/types";
import BidQuoteText from "./BidQuoteText.vue";

defineOptions({ name: "BidDocumentNodeView", inheritAttrs: false });

const props = defineProps<{
  /** 当前节点 */
  node: BidDocumentNode;
  /** 父子索引：父节点 ID → 按序号排序的子节点 */
  childrenMap: Map<string, BidDocumentNode[]>;
  /** 可选：节点 ID → 命中引文。传入后正文中的引文高亮显示（解析报告原文对照用）。 */
  quotesByNode?: Map<string, string[]>;
}>();

/** 本节点命中的引文；未传 map 时返回 undefined，正文按普通文本渲染。 */
const nodeQuotes = computed(() => props.quotesByNode?.get(props.node.node_id));

const { t, te } = useI18n();

const children = computed(() => props.childrenMap.get(props.node.node_id) ?? []);
const isDocument = computed(() => props.node.node_type === "document");
const isTable = computed(
  () => props.node.node_type === "table" || props.node.node_type === "nested_table"
);
/** 表格结构节点只在表格内部渲染，脱离表格时不重复输出正文。 */
const isTableStructure = computed(() =>
  ["table_row", "table_cell", "header_group"].includes(props.node.node_type)
);

/** 章节标题层级：h2 / h3 / h4，层级更深的统一收敛到 h4。 */
const headingTag = computed(() => {
  if (props.node.node_type !== "chapter" && props.node.node_type !== "section") return "";
  const level = props.node.title_level ?? (props.node.node_type === "chapter" ? 1 : 2);
  if (level <= 1) return "h2";
  if (level === 2) return "h3";
  return "h4";
});

const paragraphClass = computed(() => {
  const base = paragraphBaseClass.value;
  if (!base) return "";
  return hasWarnings.value ? `${base} bid-reader__paragraph--flagged` : base;
});

const paragraphBaseClass = computed(() => {
  if (props.node.node_type === "paragraph_group") return "bid-reader__paragraph";
  if (props.node.node_type === "scope_statement") return "bid-reader__paragraph bid-reader__scope";
  if (props.node.node_type === "caption") return "bid-reader__paragraph bid-reader__caption";
  return "";
});

const fallbackClass = computed(() =>
  hasWarnings.value
    ? "bid-reader__paragraph bid-reader__paragraph--muted bid-reader__paragraph--flagged"
    : "bid-reader__paragraph bid-reader__paragraph--muted"
);

const hasWarnings = computed(
  () => props.node.needs_review || (props.node.warning_codes?.length ?? 0) > 0
);

/** 表头组：子节点全是表格行时可直接作为 thead，否则按段落输出。 */
const headerRows = computed(() => {
  const rows: BidDocumentNode[] = [];
  for (const group of children.value) {
    if (group.node_type !== "header_group") continue;
    const groupChildren = props.childrenMap.get(group.node_id) ?? [];
    if (!groupChildren.length) continue;
    if (groupChildren.every((item) => item.node_type === "table_row")) rows.push(...groupChildren);
  }
  return rows;
});

const looseHeaderGroups = computed(() => {
  const groups: BidDocumentNode[] = [];
  for (const group of children.value) {
    if (group.node_type !== "header_group") continue;
    const groupChildren = props.childrenMap.get(group.node_id) ?? [];
    if (groupChildren.length && groupChildren.every((item) => item.node_type === "table_row")) continue;
    groups.push(group);
  }
  return groups;
});

const bodyRows = computed(() => {
  const rows: BidDocumentNode[] = [];
  const collect = (parentId: string) => {
    for (const child of props.childrenMap.get(parentId) ?? []) {
      if (child.node_type === "table_row") rows.push(child);
      else collect(child.node_id);
    }
  };
  for (const child of children.value) {
    if (child.node_type === "header_group") continue;
    if (child.node_type === "table_row") rows.push(child);
    else collect(child.node_id);
  }
  return rows;
});

function cellsOf(row: BidDocumentNode): BidDocumentNode[] {
  const direct = (props.childrenMap.get(row.node_id) ?? []).filter(
    (child) => child.node_type === "table_cell"
  );
  if (direct.length) return direct;
  const nested: BidDocumentNode[] = [];
  const collect = (parentId: string) => {
    for (const child of props.childrenMap.get(parentId) ?? []) {
      if (child.node_type === "table_cell") nested.push(child);
      else collect(child.node_id);
    }
  };
  collect(row.node_id);
  return nested;
}

function nestedTables(owner: BidDocumentNode): BidDocumentNode[] {
  return (props.childrenMap.get(owner.node_id) ?? []).filter(
    (child) => child.node_type === "nested_table"
  );
}

/** 跨列单元格：attributes.grid_span 大于 1 时生效。 */
function colspanOf(cell: BidDocumentNode): number | undefined {
  const raw = cell.attributes.grid_span;
  const value = typeof raw === "number" ? raw : Number(raw);
  return Number.isInteger(value) && value > 1 ? value : undefined;
}

/** 纵向合并的续接单元格不重复展示正文。 */
function isMergeContinuation(cell: BidDocumentNode): boolean {
  if (!("vertical_merge" in cell.attributes)) return false;
  const value = cell.attributes.vertical_merge;
  if (value === null || value === undefined || value === false) return false;
  if (typeof value === "string") return value !== "restart";
  return true;
}

function cellText(cell: BidDocumentNode): string {
  if (isMergeContinuation(cell)) return "";
  return cell.text ?? "";
}

function cellClass(cell: BidDocumentNode): string[] {
  const classes = ["bid-reader__cell"];
  if (cell.needs_review || cell.warning_codes?.length) classes.push("is-flagged");
  if (isMergeContinuation(cell)) classes.push("is-merged");
  return classes;
}

/** 结构告警以中文提示呈现，未收录的告警码回退为原始标识。 */
function warningTitle(cell: BidDocumentNode): string | undefined {
  const codes = cell.warning_codes ?? [];
  if (!codes.length && !cell.needs_review) return undefined;
  return codes.map((code) => warningLabel(code)).join("、");
}

/** 告警码种类很少，缓存翻译结果，避免大文档反复查表。 */
const warningLabels = new Map<string, string>();

function warningLabel(code: string): string {
  const cached = warningLabels.get(code);
  if (cached !== undefined) return cached;
  const key = `common.bid.documentReader.warningCodes.${code}`;
  const label = te(key) ? t(key) : code;
  warningLabels.set(code, label);
  return label;
}
</script>

<style lang="scss" scoped>
.bid-reader__document {
  display: flex;
  flex-direction: column;
  gap: var(--fa-space-3, 12px);
}

.bid-reader__heading {
  margin: 0;
  color: var(--el-text-color-primary);
  font-weight: 600;
  line-height: 1.3;
  letter-spacing: -0.01em;
}

h2.bid-reader__heading {
  font-size: var(--fa-font-xl, 20px);
}

h3.bid-reader__heading {
  font-size: var(--fa-font-lg, 16px);
}

h4.bid-reader__heading {
  font-size: var(--fa-font-md, 14px);
  color: var(--el-text-color-regular);
}

.bid-reader__paragraph {
  margin: 0;
  color: var(--el-text-color-primary);
  font-size: var(--fa-font-md, 14px);
  line-height: 1.75;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.bid-reader__paragraph--muted {
  color: var(--el-text-color-secondary);
}

.bid-reader__paragraph--flagged {
  padding-left: var(--fa-space-2, 8px);
  border-left: 2px solid var(--el-color-warning-light-5);
}

.bid-reader__scope {
  padding: var(--fa-space-2, 8px) var(--fa-space-3, 12px);
  border-left: 2px solid var(--el-color-primary-light-5);
  background: var(--el-fill-color-lighter);
}

.bid-reader__caption {
  color: var(--el-text-color-secondary);
  font-size: var(--fa-font-sm, 13px);
}

.bid-reader__list {
  display: flex;
  flex-direction: column;
  gap: var(--fa-space-2, 8px);
  margin: 0;
  padding-left: var(--fa-space-5, 20px);
}

.bid-reader__list-item {
  color: var(--el-text-color-primary);
  font-size: var(--fa-font-md, 14px);
  line-height: 1.75;
  overflow-wrap: anywhere;
}

.bid-reader__table {
  width: 100%;
  border-collapse: collapse;
  table-layout: auto;
  font-size: var(--fa-font-sm, 13px);
}

.bid-reader__table th,
.bid-reader__table td {
  padding: var(--fa-space-2, 8px) var(--fa-space-3, 12px);
  border: 1px solid var(--el-border-color-lighter);
  text-align: left;
  vertical-align: top;
  line-height: 1.6;
  overflow-wrap: anywhere;
}

.bid-reader__table thead td {
  background: var(--el-fill-color-light);
  color: var(--el-text-color-primary);
  font-weight: 600;
}

.bid-reader__cell {
  color: var(--el-text-color-regular);
}

.bid-reader__cell.is-flagged {
  background: var(--el-color-warning-light-9);
}

.bid-reader__cell.is-merged {
  background: var(--el-fill-color-lighter);
}

/* 标记跳转后的短暂高亮：2 秒后由调用方移除类名 */
.is-highlighted {
  animation: bid-reader-highlight 2s ease-out;
}

@keyframes bid-reader-highlight {
  0%,
  100% {
    background-color: transparent;
    box-shadow: none;
  }

  20% {
    background-color: var(--el-color-warning-light-8);
    box-shadow: 0 0 0 2px var(--el-color-warning-light-7);
  }
}
</style>
