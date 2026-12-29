<!-- 分流对照预览（只读）：左侧基线切章回放，右侧技术 / 排除 / 待核三组结论，按 baseline_ordinals 联动 -->
<template>
  <FaDialog
    v-model="visible"
    :title="dialogTitle"
    width="min(1720px, calc(100vw - 32px))"
    dialog-class="bid-material-preview-dialog"
    append-to-body
    :close-on-click-modal="false"
    @closed="handleClosed"
  >
    <div v-loading="loading" class="preview" :aria-busy="loading">
      <header class="preview__bar">
        <dl class="preview__meta">
          <div class="preview__meta-item">
            <dt class="preview__meta-label">
              {{ t("common.bid.material.previewMetaMaterialId") }}
            </dt>
            <dd class="preview__meta-value">{{ materialId ?? "—" }}</dd>
          </div>
          <div class="preview__meta-item">
            <dt class="preview__meta-label">
              {{ t("common.bid.material.previewMetaSourceHash") }}
            </dt>
            <dd class="preview__meta-value preview__meta-value--mono">{{ sourceHash || "—" }}</dd>
          </div>
          <div class="preview__meta-item">
            <dt class="preview__meta-label">
              {{ t("common.bid.material.previewMetaParserVersion") }}
            </dt>
            <dd class="preview__meta-value">{{ parserVersion || "—" }}</dd>
          </div>
          <div class="preview__meta-item">
            <dt class="preview__meta-label">
              {{ t("common.bid.material.previewMetaRuleVersion") }}
            </dt>
            <dd class="preview__meta-value">{{ ruleVersion || "—" }}</dd>
          </div>
        </dl>
        <ElButton
          text
          :loading="loading"
          :aria-label="t('common.bid.material.previewRefresh')"
          @click="loadPreview"
        >
          <FaSvgIcon icon="ri:refresh-line" />
        </ElButton>
      </header>

      <ElAlert
        type="info"
        :closable="false"
        show-icon
        :title="t('common.bid.material.previewNoticeTitle')"
        :description="t('common.bid.material.previewNoticeDescription')"
      />

      <div class="preview__confirm-bar">
        <span>{{ t("common.bid.material.previewBatchHint", { count: visibleUnconfirmed.length }) }}</span>
        <ElButton
          type="primary"
          :disabled="!visibleUnconfirmed.length || visibleUnconfirmed.length > 100 || saving"
          :loading="saving"
          @click="confirmBatch"
        >{{ t("common.bid.material.previewConfirmBatch", { count: visibleUnconfirmed.length }) }}</ElButton>
      </div>

      <div class="preview__status" role="status" aria-live="polite">
        <span v-if="loading" class="preview__status-text">
          {{ t("common.bid.material.previewLoading") }}
        </span>
        <template v-else-if="error">
          <span class="preview__status-text preview__status-text--error">{{ error }}</span>
          <ElButton link type="primary" @click="loadPreview">
            {{ t("common.bid.material.previewRetry") }}
          </ElButton>
        </template>
        <span v-else class="preview__status-text">
          {{ t("common.bid.material.previewReadyHint") }}
        </span>
      </div>

      <section class="preview__counters">
        <div class="preview__counters-head">
          <span class="preview__counters-title">{{
            t("common.bid.material.previewCountsTitle")
          }}</span>
          <span class="preview__counters-hint">{{
            t("common.bid.material.previewCountsHint")
          }}</span>
        </div>
        <div
          class="preview__counter-row"
          role="group"
          :aria-label="t('common.bid.material.previewCountsTitle')"
        >
          <button
            v-for="option in groupOptions"
            :key="option.value"
            type="button"
            class="preview__counter"
            :class="[
              `is-${option.value}`,
              { 'is-active': activeGroup === option.value },
              highlightedGroup === option.value ? `is-linked--${option.value}` : '',
            ]"
            :aria-pressed="activeGroup === option.value"
            :data-group="option.value"
            @click="setGroup(option.value)"
          >
            <span class="preview__counter-label">{{ option.label }}</span>
            <strong class="preview__counter-value">{{ option.count }}</strong>
            <span class="preview__counter-confirmed">{{ t("common.bid.material.previewConfirmedShort", { count: option.confirmed }) }}</span>
          </button>
          <button
            type="button"
            class="preview__counter preview__counter--all"
            :class="[{ 'is-active': activeGroup === 'all' }, ...linkedGroupClasses]"
            :aria-pressed="activeGroup === 'all'"
            data-group="all"
            @click="setGroup('all')"
          >
            <span class="preview__counter-label">{{
              t("common.bid.material.previewGroupAll")
            }}</span>
            <strong class="preview__counter-value">{{ items.length }}</strong>
            <span class="preview__counter-confirmed">{{ t("common.bid.material.previewConfirmedShort", { count: confirmedCount }) }}</span>
          </button>
        </div>
      </section>

      <div ref="previewBody" class="preview__body">
        <section class="preview__pane">
          <header class="preview__pane-head">
            <h3 class="preview__pane-title">{{ t("common.bid.material.previewBaselineTitle") }}</h3>
            <span class="preview__pane-count">{{ baseline.length }}</span>
          </header>
          <p class="preview__pane-hint">{{ t("common.bid.material.previewBaselineHint") }}</p>
          <ul v-if="baseline.length" class="preview__list" @scroll.passive="scheduleConnectorUpdate">
            <li v-for="entry in baseline" :key="entry.ordinal">
              <button
                type="button"
                class="preview__baseline"
                :class="{
                  'is-active': entry.ordinal === activeOrdinal,
                  'is-confirmed': isBaselineConfirmed(entry.ordinal),
                  ...(isBaselineLinked(entry.ordinal) ? { [`is-linked--${baselineGroup(entry.ordinal)}`]: true } : {}),
                }"
                :data-ordinal="entry.ordinal"
                :ref="(el) => setBaselineElement(entry.ordinal, el)"
                @click="selectBaseline(entry.ordinal)"
              >
                <span class="preview__ordinal">{{ entry.ordinal }}</span>
                <span class="preview__baseline-main">
                  <span class="preview__baseline-title">{{ entry.title }}</span>
                  <span class="preview__range">{{
                    blockRange(entry.start_block, entry.end_block)
                  }}</span>
                </span>
              </button>
            </li>
          </ul>
          <FaEmptyState
            v-else
            compact
            icon="ri:file-list-3-line"
            :title="t('common.bid.material.previewBaselineEmpty')"
          />
        </section>

        <section class="preview__pane">
          <header class="preview__pane-head">
            <h3 class="preview__pane-title">{{ t("common.bid.material.previewItemsTitle") }}</h3>
            <span class="preview__pane-count">{{ visibleItems.length }}</span>
          </header>
          <p class="preview__pane-hint">{{ t("common.bid.material.previewLinkedHint") }}</p>
          <ul v-if="visibleItems.length" class="preview__list" @scroll.passive="scheduleConnectorUpdate">
            <li v-for="item in visibleItems" :key="item.id">
              <article
                class="preview__item"
                :class="{
                  'is-active': item.id === activeItemId,
                  ...(isItemLinked(item) ? { [`is-linked--${item.group}`]: true } : {}),
                }"
                :data-item="item.id"
                @click="selectItem(item)"
              >
                <button
                  type="button"
                  class="preview__item-head"
                  :ref="(el) => setItemElement(item.id, el)"
                  @click="selectItem(item)"
                >
                  <FaStatusTag
                    :type="groupTagType(item.group)"
                    :label="groupLabel(item.group)"
                    size="small"
                    effect="plain"
                  />
                  <span class="preview__item-title">{{ item.title }}</span>
                </button>
                <div class="preview__item-meta">
                  <span class="preview__range">{{
                    blockRange(item.start_block, item.end_block)
                  }}</span>
                  <span class="preview__chars">{{ charCountLabel(item.char_count) }}</span>
                </div>
                <ul v-if="item.reasons.length" class="preview__reasons">
                  <li v-for="(reason, index) in item.reasons" :key="index" class="preview__reason">
                    {{ reason }}
                  </li>
                </ul>
                <p v-if="item.excerpt" class="preview__excerpt">{{ item.excerpt }}</p>
                <div class="preview__linked">
                  <ElButton text type="primary" @click.stop="openSource(item)">
                    {{ t("common.bid.material.previewReadSource") }}
                  </ElButton>
                  <span v-if="item.baseline_ordinals.length">
                    {{
                      t("common.bid.material.previewLinkedBaseline", {
                        ordinals: item.baseline_ordinals.join(", "),
                      })
                    }}
                  </span>
                  <span v-else class="preview__linked--none">
                    {{ t("common.bid.material.previewUnlinkedBaseline") }}
                  </span>
                </div>
                <div class="preview__decision">
                  <template v-if="itemDecision(item)">
                    <FaStatusTag :type="itemDecision(item)!.status === 'active' ? 'success' : 'info'" :label="itemDecision(item)!.status === 'active' ? t('common.bid.material.previewDecisionActive') : t('common.bid.material.previewDecisionUndone')" size="small" effect="plain" />
                    <span v-if="itemDecision(item)!.chapter_id !== null">{{ t("common.bid.material.previewChapterCreated", { id: itemDecision(item)!.chapter_id }) }}</span>
                    <span v-if="itemDecision(item)!.note" class="preview__decision-note">{{ itemDecision(item)!.note }}</span>
                    <ElButton v-if="itemDecision(item)!.status === 'active'" text type="warning" :loading="saving" @click.stop="undoDecision(itemDecision(item)!)">{{ t("common.bid.material.previewUndo") }}</ElButton>
                  </template>
                  <div v-if="itemDecision(item)?.status !== 'active'" class="preview__decision-controls" @click.stop>
                    <ElCheckbox
                      :model-value="technicalChoice(item)"
                      :disabled="saving"
                      @update:model-value="setTechnicalChoice(item, $event)"
                    >{{ t("common.bid.material.previewIsTechnical") }}</ElCheckbox>
                    <span v-if="item.group === 'review' && !choiceTouched[item.id]" class="preview__review-hint">
                      {{ t("common.bid.material.previewReviewSelectHint") }}
                    </span>
                    <ElButton size="small" type="primary" :disabled="saving || !canConfirm(item)" :loading="saving" @click.stop="confirmItem(item)">
                      {{ t("common.bid.material.previewConfirmItem") }}
                    </ElButton>
                  </div>
                </div>
              </article>
            </li>
          </ul>
          <FaEmptyState
            v-else
            compact
            icon="ri:inbox-line"
            :title="t('common.bid.material.previewItemsEmpty')"
          />
        </section>
        <svg
          v-if="connector"
          class="preview__connector"
          :width="connector.width"
          :height="connector.height"
          :viewBox="`0 0 ${connector.width} ${connector.height}`"
          aria-hidden="true"
        >
          <path :d="connector.path" :class="[`is-${connector.group}`, { 'is-confirmed': connector.confirmed }]" />
        </svg>
        <section data-test="preview-source-panel" class="preview__pane preview__source-pane" :aria-label="sourceItem?.title ?? t('common.bid.material.previewSourcePanelTitle')">
          <header class="preview__pane-head">
            <h3 class="preview__pane-title">
              {{ sourceItem ? `${sourceItem.title} · ${blockRange(sourceItem.start_block, sourceItem.end_block)}` : t("common.bid.material.previewSourcePanelTitle") }}
            </h3>
            <ElButton v-if="sourceItem" text @click="closeSource">{{ t("common.bid.material.previewCloseSource") }}</ElButton>
          </header>
          <template v-if="sourceItem">
            <p v-if="sourceError" role="alert">{{ sourceError }}</p>
            <div v-loading="sourceLoading" class="preview__source-body">
              <section v-for="block in sourceBlocks" :key="block.index" :data-source-block="block.index">
                <div v-if="block.rows.length" class="preview__source-table">
                  <table :aria-label="blockRange(block.index, block.index)">
                    <tbody>
                      <tr v-for="(row, rowIndex) in block.rows" :key="rowIndex">
                        <td v-for="(cell, cellIndex) in row" :key="cellIndex">{{ cell }}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
                <p v-else-if="block.text" class="preview__source-text">{{ block.text }}</p>
                <p v-if="block.has_unrendered_content">{{ t("common.bid.material.previewSourcePartial") }}</p>
              </section>
            </div>
            <ElButton v-if="sourceCursor !== null" :loading="sourceLoading" @click="loadSource">
              {{ t("common.bid.material.previewLoadMoreSource") }}
            </ElButton>
          </template>
          <FaEmptyState
            v-else
            compact
            icon="ri:file-text-line"
            :title="t('common.bid.material.previewSourceSelectHint')"
          />
        </section>
      </div>
    </div>
  </FaDialog>
</template>

<script setup lang="ts">
import { useI18n } from "vue-i18n";
import { nextTick, onBeforeUnmount, onMounted } from "vue";
import FaDialog from "@/components/modal/fa-dialog/index.vue";
import FaEmptyState from "@/components/display/fa-empty-state/index.vue";
import FaStatusTag from "@/components/display/fa-status-tag/index.vue";
import BidMaterialAPI from "@/api/module_bid/material";
import type {
  BidMaterialExtractionPreview,
  BidMaterialOut,
  BidMaterialPreviewGroup,
  BidMaterialPreviewItem,
  BidMaterialExtractionDecision,
} from "@/api/module_bid/types";
import { formatCharCount } from "../utils";

defineOptions({ name: "BidMaterialExtractionPreviewDialog", inheritAttrs: false });

const { t } = useI18n();

const props = defineProps<{
  modelValue: boolean;
  /** 所属素材 */
  material?: BidMaterialOut | null;
}>();

const emit = defineEmits<{
  "update:modelValue": [value: boolean];
  changed: [];
}>();

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit("update:modelValue", value),
});

const dialogTitle = computed(() =>
  t("common.bid.material.previewDialogTitle", { name: props.material?.title ?? "" })
);

const preview = ref<BidMaterialExtractionPreview | null>(null);
const loading = ref(false);
const error = ref("");
/** 分组筛选：all 展示全部分组，其余只看单个分组。 */
const activeGroup = ref<"all" | BidMaterialPreviewGroup>("all");
/** 选中的分流条目 id（按条目联动基线）。 */
const activeItemId = ref<string | null>(null);
/** 选中的基线序号（按基线联动条目）。 */
const activeOrdinal = ref<number | null>(null);
const previewBody = ref<HTMLElement | null>(null);
const baselineElements = new Map<number, HTMLElement>();
const itemElements = new Map<string, HTMLElement>();
const connector = ref<{
  width: number;
  height: number;
  path: string;
  group: BidMaterialPreviewGroup;
  confirmed: boolean;
} | null>(null);
type SourceResponse = Awaited<ReturnType<typeof BidMaterialAPI.previewSource>>;
type SourcePage = NonNullable<SourceResponse["data"]["data"]>;
const sourceItem = ref<BidMaterialPreviewItem | null>(null);
const sourceBlocks = ref<SourcePage["blocks"]>([]);
const sourceCursor = ref<number | null>(null);
const sourceLoading = ref(false);
const sourceError = ref("");
const saving = ref(false);
const technicalChoices = ref<Record<string, boolean>>({});
const choiceTouched = ref<Record<string, boolean>>({});
let sourceRequest = 0;
let connectorObserver: ResizeObserver | null = null;
let connectorFrame: number | null = null;

onMounted(() => {
  if (typeof ResizeObserver === "undefined") return;
  connectorObserver = new ResizeObserver(() => { void updateConnector(); });
  if (previewBody.value) connectorObserver.observe(previewBody.value);
});

onBeforeUnmount(() => connectorObserver?.disconnect());
onBeforeUnmount(() => {
  if (connectorFrame !== null) cancelAnimationFrame(connectorFrame);
});

function scheduleConnectorUpdate() {
  if (connectorFrame !== null) cancelAnimationFrame(connectorFrame);
  connectorFrame = requestAnimationFrame(() => {
    connectorFrame = null;
    void updateConnector();
  });
}

function closeSource() {
  sourceRequest++;
  sourceItem.value = null;
  sourceBlocks.value = [];
  sourceCursor.value = null;
  sourceLoading.value = false;
  sourceError.value = "";
}

async function openSource(item: BidMaterialPreviewItem) {
  closeSource();
  selectItem(item);
  sourceItem.value = item;
  sourceCursor.value = item.start_block;
  await loadSource();
}

async function loadSource() {
  const item = sourceItem.value;
  const id = materialId.value;
  const start = sourceCursor.value;
  if (!item || id === null || start === null || sourceLoading.value) return;
  const requestId = ++sourceRequest;
  sourceLoading.value = true;
  sourceError.value = "";
  try {
    const response = await BidMaterialAPI.previewSource(id, {
      source_hash: sourceHash.value, start_block: start, end_block: item.end_block,
    });
    if (requestId !== sourceRequest) return;
    const page = response.data.data;
    if (!page) throw new Error(t("common.bid.material.previewLoadError"));
    sourceBlocks.value.push(...page.blocks);
    sourceCursor.value = page.next_block;
  } catch (caught) {
    if (requestId === sourceRequest) {
      sourceError.value = caught instanceof Error ? caught.message : t("common.bid.material.previewLoadError");
    }
  } finally {
    if (requestId === sourceRequest) sourceLoading.value = false;
  }
}

const materialId = computed(() => props.material?.id ?? null);
const sourceHash = computed(() => preview.value?.source_hash ?? "");
const parserVersion = computed(() => preview.value?.parser_version ?? "");
const ruleVersion = computed(() => preview.value?.rule_version ?? "");
const baseline = computed(() => preview.value?.baseline ?? []);
const items = computed(() => preview.value?.items ?? []);
const counts = computed(() => preview.value?.counts ?? { technical: 0, excluded: 0, review: 0 });

const groupOptions = computed(() => [
  {
    value: "technical" as const,
    label: t("common.bid.material.previewGroupTechnical"),
    count: counts.value.technical,
    confirmed: confirmedCountForGroup("technical"),
  },
  {
    value: "excluded" as const,
    label: t("common.bid.material.previewGroupExcluded"),
    count: counts.value.excluded,
    confirmed: confirmedCountForGroup("excluded"),
  },
  {
    value: "review" as const,
    label: t("common.bid.material.previewGroupReview"),
    count: counts.value.review,
    confirmed: confirmedCountForGroup("review"),
  },
]);

const visibleItems = computed(() =>
  activeGroup.value === "all"
    ? items.value
    : items.value.filter((item) => item.group === activeGroup.value)
);
const visibleUnconfirmed = computed(() => visibleItems.value.filter((item) => itemDecision(item)?.status !== "active" && canConfirm(item)));
const confirmedCount = computed(() => preview.value?.decisions.filter((decision) => decision.status === "active").length ?? 0);

function confirmedCountForGroup(group: BidMaterialPreviewGroup): number {
  const confirmedIds = new Set(
    (preview.value?.decisions ?? []).filter((decision) => decision.status === "active").map((decision) => decision.item_id)
  );
  return items.value.filter((item) => item.group === group && confirmedIds.has(item.id)).length;
}

function technicalChoice(item: BidMaterialPreviewItem): boolean {
  return technicalChoices.value[item.id] ?? item.group === "technical";
}

function setTechnicalChoice(item: BidMaterialPreviewItem, value: boolean | string | number): void {
  technicalChoices.value[item.id] = Boolean(value);
  choiceTouched.value[item.id] = true;
}

function canConfirm(item: BidMaterialPreviewItem): boolean {
  return item.group !== "review" || choiceTouched.value[item.id] === true;
}

function itemDecision(item: BidMaterialPreviewItem) {
  return preview.value?.decisions?.filter((decision) => decision.item_id === item.id).at(-1);
}

async function confirmItem(item: BidMaterialPreviewItem) {
  const id = materialId.value;
  if (id == null || saving.value) return;
  const decision = technicalChoice(item) ? "technical" : "excluded";
  saving.value = true;
  try {
    await BidMaterialAPI.confirmExtraction(id, {
      source_hash: sourceHash.value, parser_version: parserVersion.value, rule_version: ruleVersion.value,
      method: "single", decisions: [{ item_id: item.id, decision }],
    });
    emit("changed");
    await loadPreview();
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : t("common.bid.material.previewLoadError");
  } finally { saving.value = false; }
}

async function confirmBatch() {
  const id = materialId.value;
  const selected = visibleUnconfirmed.value;
  if (id == null || !selected.length || saving.value) return;
  saving.value = true;
  try {
    await BidMaterialAPI.confirmExtraction(id, {
      source_hash: sourceHash.value, parser_version: parserVersion.value, rule_version: ruleVersion.value,
      method: "batch", decisions: selected.map((item) => ({
        item_id: item.id,
        decision: technicalChoice(item) ? "technical" : "excluded",
      })),
    });
    emit("changed");
    await loadPreview();
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : t("common.bid.material.previewLoadError");
  } finally { saving.value = false; }
}

async function undoDecision(decision: BidMaterialExtractionDecision) {
  const id = materialId.value;
  if (id == null || saving.value) return;
  saving.value = true;
  try {
    await BidMaterialAPI.undoExtraction(id, { decision_ids: [decision.id] });
    emit("changed");
    await loadPreview();
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : t("common.bid.material.previewLoadError");
  } finally { saving.value = false; }
}

/** 当前选中条目关联的基线序号集合。 */
const linkedOrdinals = computed(() => {
  if (!activeItemId.value) return new Set<number>();
  const item = items.value.find((entry) => entry.id === activeItemId.value);
  return new Set(item?.baseline_ordinals ?? []);
});

/** 基线条目是否与当前选择联动高亮。 */
function isBaselineLinked(ordinal: number): boolean {
  if (activeItemId.value) return linkedOrdinals.value.has(ordinal);
  if (activeOrdinal.value !== null) return ordinal === activeOrdinal.value;
  return false;
}

function baselineGroup(ordinal: number): BidMaterialPreviewGroup {
  const linked = items.value.filter((item) => item.baseline_ordinals.includes(ordinal));
  return linked.find((item) => item.id === activeItemId.value)?.group ?? linked[0]?.group ?? "review";
}

/** 分流条目是否与当前选择的基线联动高亮。 */
function isItemLinked(item: BidMaterialPreviewItem): boolean {
  if (activeOrdinal.value !== null) return item.baseline_ordinals.includes(activeOrdinal.value);
  if (activeItemId.value) return item.id === activeItemId.value;
  return false;
}

const linkedGroupClasses = computed(() => {
  const group = activeItemId.value
    ? items.value.find((item) => item.id === activeItemId.value)?.group
    : activeOrdinal.value !== null
      ? items.value.find((item) => item.baseline_ordinals.includes(activeOrdinal.value!))?.group
      : undefined;
  return group ? [`is-linked--${group}`] : [];
});
const highlightedGroup = computed(() => {
  if (activeItemId.value) return items.value.find((item) => item.id === activeItemId.value)?.group;
  if (activeOrdinal.value !== null) {
    return items.value.find((item) => item.baseline_ordinals.includes(activeOrdinal.value!))?.group;
  }
  return undefined;
});

/** 选中条目：左侧按 baseline_ordinals 联动高亮。 */
function selectItem(item: BidMaterialPreviewItem) {
  activeItemId.value = item.id;
  activeOrdinal.value = null;
  void scrollBaselineToItem(item);
}

/** 选中基线：右侧按 baseline_ordinals 联动高亮；再次点击取消选择。 */
function selectBaseline(ordinal: number) {
  activeOrdinal.value = activeOrdinal.value === ordinal ? null : ordinal;
  activeItemId.value = null;
  if (activeOrdinal.value !== null) {
    void scrollItemsIntoView(items.value.filter((item) => item.baseline_ordinals.includes(ordinal)));
  } else {
    connector.value = null;
  }
}

function setBaselineElement(ordinal: number, element: unknown) {
  if (element instanceof HTMLElement) baselineElements.set(ordinal, element);
  else baselineElements.delete(ordinal);
}

function setItemElement(itemId: string, element: unknown) {
  if (element instanceof HTMLElement) itemElements.set(itemId, element);
  else itemElements.delete(itemId);
}

function connectorEndpointInList(element: HTMLElement, bodyRect: DOMRect): { x: number; y: number } | null {
  const list = element.closest(".preview__list");
  if (!(list instanceof HTMLElement)) return null;
  const elementRect = element.getBoundingClientRect();
  const listRect = list.getBoundingClientRect();
  const top = Math.max(listRect.top, bodyRect.top);
  const bottom = Math.min(listRect.bottom, bodyRect.bottom);
  if (bottom <= top) return null;

  const center = elementRect.top + elementRect.height / 2;
  const y = center < top
    ? top + 3
    : center > bottom
      ? bottom - 3
      : center;
  const isLeftPane = listRect.left + listRect.width / 2 < bodyRect.left + bodyRect.width / 2;
  return { x: isLeftPane ? elementRect.right : elementRect.left, y };
}

function scrollIntoList(target: HTMLElement | undefined) {
  if (!target) return;
  const list = target.closest(".preview__list");
  if (!(list instanceof HTMLElement)) return;
  const rowRect = target.getBoundingClientRect();
  const listRect = list.getBoundingClientRect();
  if (rowRect.top < listRect.top) list.scrollTop += rowRect.top - listRect.top;
  else if (rowRect.bottom > listRect.bottom) list.scrollTop += rowRect.bottom - listRect.bottom;
}

async function scrollItemsIntoView(linkedItems: BidMaterialPreviewItem[]) {
  await nextTick();
  const target = linkedItems.find((item) => itemElements.has(item.id));
  if (target) scrollIntoList(itemElements.get(target.id));
  await updateConnector();
}

async function scrollBaselineToItem(item: BidMaterialPreviewItem) {
  await nextTick();
  const ordinal = item.baseline_ordinals.find((value) => baselineElements.has(value));
  if (ordinal !== undefined) scrollIntoList(baselineElements.get(ordinal));
  await updateConnector();
}

function isBaselineConfirmed(ordinal: number): boolean {
  return items.value.some((item) =>
    item.baseline_ordinals.includes(ordinal) && itemDecision(item)?.status === "active"
  );
}

async function updateConnector() {
  await nextTick();
  const body = previewBody.value;
  if (!body) return;
  const linkedItems = activeItemId.value
    ? items.value.filter((item) => item.id === activeItemId.value)
    : activeOrdinal.value !== null
      ? items.value.filter((item) => item.baseline_ordinals.includes(activeOrdinal.value!))
      : [];
  const item = linkedItems.find((entry) => itemElements.has(entry.id));
  if (!item) { connector.value = null; return; }
  const ordinal = activeItemId.value
    ? item.baseline_ordinals.find((entry) => baselineElements.has(entry))
    : activeOrdinal.value ?? undefined;
  if (ordinal === undefined) { connector.value = null; return; }
  const left = baselineElements.get(ordinal);
  const right = itemElements.get(item.id);
  if (!left || !right) { connector.value = null; return; }
  const bodyRect = body.getBoundingClientRect();
  const leftRect = left.getBoundingClientRect();
  const rightRect = right.getBoundingClientRect();
  const leftPoint = connectorEndpointInList(left, bodyRect);
  const rightPoint = connectorEndpointInList(right, bodyRect);
  if (!leftPoint || !rightPoint) {
    connector.value = null;
    return;
  }
  const clamp = (value: number, max: number) => Math.max(0, Math.min(max, value));
  const width = body.clientWidth;
  const height = body.clientHeight;
  const x1 = clamp(leftPoint.x - bodyRect.left, width);
  const y1 = clamp(leftPoint.y - bodyRect.top, height);
  const x2 = clamp(rightPoint.x - bodyRect.left, width);
  const y2 = clamp(rightPoint.y - bodyRect.top, height);
  const bend = Math.max(16, (x2 - x1) * 0.45);
  connector.value = {
    width,
    height,
    path: `M ${x1} ${y1} C ${x1 + bend} ${y1}, ${x2 - bend} ${y2}, ${x2} ${y2}`,
    group: item.group,
    confirmed: itemDecision(item)?.status === "active",
  };
}

function setGroup(group: "all" | BidMaterialPreviewGroup) {
  activeGroup.value = group;
  // 切换分组后若原选中条目不在新分组里，清掉选择，避免高亮指向看不见的条目。
  if (activeItemId.value) {
    const item = items.value.find((entry) => entry.id === activeItemId.value);
    if (item && group !== "all" && item.group !== group) {
      activeItemId.value = null;
    }
  }
}

function blockRange(start: number, end: number): string {
  return t("common.bid.material.previewBlockRange", { start, end });
}

function charCountLabel(count: number): string {
  return formatCharCount(count, t);
}

function groupLabel(group: BidMaterialPreviewGroup): string {
  if (group === "technical") return t("common.bid.material.previewGroupTechnical");
  if (group === "excluded") return t("common.bid.material.previewGroupExcluded");
  return t("common.bid.material.previewGroupReview");
}

function groupTagType(group: BidMaterialPreviewGroup) {
  if (group === "technical") return "success" as const;
  if (group === "excluded") return "info" as const;
  return "warning" as const;
}

watch(
  () => [props.modelValue, props.material?.id] as const,
  ([value]) => {
    closeSource();
    if (!value) return;
    preview.value = null;
    error.value = "";
    activeGroup.value = "all";
    activeItemId.value = null;
    activeOrdinal.value = null;
    void loadPreview();
  },
  { immediate: true }
);

watch([activeItemId, activeOrdinal, visibleItems], () => { void updateConnector(); });

async function loadPreview() {
  const id = props.material?.id;
  if (id == null) return;
  closeSource();
  loading.value = true;
  error.value = "";
  try {
    const res = await BidMaterialAPI.extractionPreview(id);
    preview.value = res.data.data ?? null;
    technicalChoices.value = Object.fromEntries(
      (preview.value?.items ?? []).map((item) => [item.id, item.group === "technical"])
    );
    choiceTouched.value = {};
  } catch (caught) {
    preview.value = null;
    error.value =
      caught instanceof Error ? caught.message : t("common.bid.material.previewLoadError");
  } finally {
    loading.value = false;
  }
}

function handleClosed() {
  emit("update:modelValue", false);
}
</script>

<style lang="scss" scoped>
.preview__source-body {
  max-height: min(55vh, 560px);
  overflow: auto;
}

.preview__source-text {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.preview__source-table {
  overflow-x: auto;
  margin-block: 8px;

  td {
    min-width: 64px;
    padding: 6px;
    border: 1px solid var(--el-border-color);
    vertical-align: top;
  }
}

.preview {
  display: flex;
  flex-direction: column;
  gap: var(--fa-space-3, 12px);
  min-height: 0;
}

.preview__bar {
  display: flex;
  gap: var(--fa-space-3, 12px);
  align-items: flex-start;
  justify-content: space-between;
}

.preview__meta {
  display: flex;
  flex-wrap: wrap;
  gap: var(--fa-space-2, 8px) var(--fa-space-4, 16px);
  min-width: 0;
  margin: 0;
}

.preview__meta-item {
  display: flex;
  gap: var(--fa-space-1, 4px);
  align-items: baseline;
  min-width: 0;
}

.preview__meta-label {
  margin: 0;
  font-size: var(--fa-font-xs, 12px);
  color: var(--el-text-color-secondary);
  white-space: nowrap;
}

.preview__meta-value {
  margin: 0;
  font-size: var(--fa-font-sm, 13px);
  font-weight: 500;
  overflow-wrap: anywhere;
}

.preview__meta-value--mono {
  font-family: var(--fa-font-mono);
  font-variant-numeric: tabular-nums;
}

.preview__status {
  display: flex;
  gap: var(--fa-space-2, 8px);
  align-items: center;
  min-height: 24px;
  font-size: var(--fa-font-sm, 13px);
  color: var(--el-text-color-secondary);
}

.preview__status-text--error {
  color: var(--el-color-danger);
}

.preview__counters {
  display: flex;
  flex-direction: column;
  gap: var(--fa-space-2, 8px);
}

.preview__counters-head {
  display: flex;
  flex-wrap: wrap;
  gap: var(--fa-space-2, 8px);
  align-items: baseline;
}

.preview__counters-title {
  font-size: var(--fa-font-sm, 13px);
  font-weight: 600;
}

.preview__counters-hint {
  font-size: var(--fa-font-xs, 12px);
  color: var(--el-text-color-secondary);
}

.preview__counter-row {
  display: flex;
  flex-wrap: wrap;
  gap: var(--fa-space-2, 8px);
}

.preview__counter {
  display: flex;
  gap: var(--fa-space-2, 8px);
  align-items: baseline;
  padding: var(--fa-space-2, 8px) var(--fa-space-3, 12px);
  font-size: var(--fa-font-sm, 13px);
  color: var(--el-text-color-primary);
  cursor: pointer;
  background-color: var(--el-fill-color-blank);
  border: 1px solid var(--fa-border, #e6e8ec);
  border-radius: var(--fa-radius-sm, 8px);
  transition:
    border-color 0.2s ease,
    background-color 0.2s ease;

  &:hover {
    border-color: var(--el-color-primary);
  }

  &.is-active {
    background-color: color-mix(in srgb, var(--el-color-primary) 8%, transparent);
    border-color: var(--el-color-primary);
  }
}

.preview__counter-label {
  white-space: nowrap;
}

.preview__counter-value {
  font-size: var(--fa-font-lg, 16px);
  font-variant-numeric: tabular-nums;
}

.preview__counter-confirmed {
  color: var(--el-color-success);
  font-size: var(--fa-font-xs, 12px);
  white-space: nowrap;
}

.preview__counter.is-linked--technical { box-shadow: inset 0 -3px var(--el-color-success); }
.preview__counter.is-linked--excluded { box-shadow: inset 0 -3px var(--el-color-info); }
.preview__counter.is-linked--review { box-shadow: inset 0 -3px var(--el-color-warning); }

.preview__body {
  position: relative;
  display: grid;
  grid-template-columns: minmax(210px, 0.85fr) minmax(340px, 1.1fr) minmax(340px, 1.15fr);
  gap: var(--fa-space-4, 16px);
  min-height: 0;
}

.preview__connector {
  position: absolute;
  z-index: 3;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
}

.preview__connector path {
  fill: none;
  stroke-width: 2.5px;
  stroke-dasharray: 6 4;
  opacity: 0.85;
}

.preview__connector path.is-technical { stroke: var(--el-color-success); }
.preview__connector path.is-excluded { stroke: var(--el-color-info); }
.preview__connector path.is-review { stroke: var(--el-color-warning); }
.preview__connector path.is-confirmed { stroke-width: 4px; stroke-dasharray: none; }

.preview__confirm-bar,
.preview__decision {
  display: flex;
  flex-wrap: wrap;
  gap: var(--fa-space-2, 8px);
  align-items: center;
  justify-content: space-between;
  font-size: var(--fa-font-xs, 12px);
  color: var(--el-text-color-secondary);
}

.preview__decision-controls {
  display: flex;
  flex-wrap: wrap;
  gap: var(--fa-space-2, 8px);
  align-items: center;
  justify-content: space-between;
  width: 100%;
}

.preview__pane {
  display: flex;
  flex-direction: column;
  min-width: 0;
  height: min(62vh, 600px);
  min-height: 0;
  padding: var(--fa-space-3, 12px);
  background-color: var(--el-fill-color-blank);
  border: 1px solid var(--fa-border, #e6e8ec);
  border-radius: var(--fa-radius-md, 12px);
}

.preview__pane-head {
  display: flex;
  gap: var(--fa-space-2, 8px);
  align-items: center;
  justify-content: space-between;
}

.preview__pane-title {
  margin: 0;
  font-size: var(--fa-font-md, 14px);
  font-weight: 600;
}

.preview__pane-count {
  font-size: var(--fa-font-sm, 13px);
  font-variant-numeric: tabular-nums;
  color: var(--el-text-color-secondary);
}

.preview__pane-hint {
  margin: var(--fa-space-1, 4px) 0 var(--fa-space-2, 8px);
  font-size: var(--fa-font-xs, 12px);
  color: var(--el-text-color-secondary);
}

.preview__list {
  flex: 1;
  min-height: 0;
  padding: 0;
  margin: 0;
  overflow-y: auto;
  list-style: none;
}

.preview__baseline {
  display: flex;
  gap: var(--fa-space-2, 8px);
  width: 100%;
  padding: var(--fa-space-2, 8px);
  text-align: left;
  cursor: pointer;
  background-color: transparent;
  border: 1px solid transparent;
  border-radius: var(--fa-radius-sm, 8px);
  transition:
    background-color 0.2s ease,
    border-color 0.2s ease;

  &:hover {
    background-color: var(--el-fill-color-light);
  }

  &.is-active {
    border-color: var(--el-color-primary);
  }

  &.is-confirmed {
    color: var(--el-color-success);
    background-color: color-mix(in srgb, var(--el-color-success) 10%, var(--el-fill-color-blank));
    border-color: color-mix(in srgb, var(--el-color-success) 55%, transparent);
  }

  &.is-linked--technical { background-color: color-mix(in srgb, var(--el-color-success) 12%, var(--el-fill-color-blank)); border-color: color-mix(in srgb, var(--el-color-success) 72%, transparent); }
  &.is-linked--excluded { background-color: color-mix(in srgb, var(--el-color-info) 12%, var(--el-fill-color-blank)); border-color: color-mix(in srgb, var(--el-color-info) 72%, transparent); }
  &.is-linked--review { background-color: color-mix(in srgb, var(--el-color-warning) 14%, var(--el-fill-color-blank)); border-color: color-mix(in srgb, var(--el-color-warning) 75%, transparent); }
}

.preview__ordinal {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  min-width: 24px;
  height: 24px;
  padding: 0 var(--fa-space-1, 4px);
  font-size: var(--fa-font-xs, 12px);
  font-variant-numeric: tabular-nums;
  background-color: var(--el-fill-color-light);
  border-radius: var(--fa-radius-xs, 6px);
}

.preview__baseline-main {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.preview__baseline-title {
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: var(--fa-font-sm, 13px);
  white-space: nowrap;
}

.preview__item {
  display: flex;
  flex-direction: column;
  gap: var(--fa-space-1, 4px);
  padding: var(--fa-space-2, 8px);
  margin-bottom: var(--fa-space-2, 8px);
  background-color: var(--el-fill-color-blank);
  border: 1px solid var(--fa-border, #e6e8ec);
  border-radius: var(--fa-radius-sm, 8px);

  &.is-active {
    border-color: var(--el-color-primary);
  }

  &.is-linked--technical { background-color: color-mix(in srgb, var(--el-color-success) 10%, var(--el-fill-color-blank)); border-color: color-mix(in srgb, var(--el-color-success) 72%, transparent); }
  &.is-linked--excluded { background-color: color-mix(in srgb, var(--el-color-info) 10%, var(--el-fill-color-blank)); border-color: color-mix(in srgb, var(--el-color-info) 72%, transparent); }
  &.is-linked--review { background-color: color-mix(in srgb, var(--el-color-warning) 12%, var(--el-fill-color-blank)); border-color: color-mix(in srgb, var(--el-color-warning) 75%, transparent); }
}

.preview__item-head {
  display: flex;
  gap: var(--fa-space-2, 8px);
  align-items: flex-start;
  width: 100%;
  padding: 0;
  color: inherit;
  text-align: left;
  cursor: pointer;
  background: none;
  border: none;
}

.preview__item-title {
  font-size: var(--fa-font-sm, 13px);
  font-weight: 500;
  overflow-wrap: anywhere;
}

.preview__item-meta {
  display: flex;
  flex-wrap: wrap;
  gap: var(--fa-space-2, 8px);
  align-items: center;
  font-size: var(--fa-font-xs, 12px);
  color: var(--el-text-color-secondary);
}

.preview__range {
  font-variant-numeric: tabular-nums;
}

.preview__reasons {
  padding-left: var(--fa-space-4, 16px);
  margin: 0;
  font-size: var(--fa-font-xs, 12px);
  color: var(--el-text-color-regular);
}

.preview__reason {
  overflow-wrap: anywhere;
}

.preview__excerpt {
  display: -webkit-box;
  padding: var(--fa-space-2, 8px);
  margin: 0;
  overflow: hidden;
  -webkit-line-clamp: 3;
  font-size: var(--fa-font-xs, 12px);
  line-height: 1.6;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
  background-color: var(--el-fill-color-lighter);
  border-radius: var(--fa-radius-xs, 6px);
  -webkit-box-orient: vertical;
}

.preview__item.is-active .preview__excerpt {
  overflow: visible;
  -webkit-line-clamp: unset;
}

.preview__linked {
  font-size: var(--fa-font-xs, 12px);
  font-variant-numeric: tabular-nums;
  color: var(--el-text-color-secondary);
}

.preview__linked--none {
  color: var(--el-color-warning);
}

/* 中屏原文栏移到第二行；窄屏三栏改为纵向阅读。 */
@media (width <= 1200px) {
  .preview__body {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .preview__pane {
    height: min(38vh, 360px);
  }

  .preview__source-pane { grid-column: 1 / -1; }
}

@media (width <= 760px) {
  .preview__body { grid-template-columns: minmax(0, 1fr); }
  .preview__source-pane { grid-column: auto; }
}
</style>
