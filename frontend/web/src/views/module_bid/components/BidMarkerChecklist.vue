<!-- 标记检查表：列出原文重点标记条款，并标出是否已被应标事项覆盖 -->
<template>
  <div class="bid-markers">
    <p class="bid-markers__summary">
      {{ t("common.bid.documentReader.markerSummary", { uncovered: uncoveredCount, total: markers.length }) }}
    </p>

    <ul v-if="markers.length" class="bid-markers__list">
      <li v-for="marker in markers" :key="`${marker.node_id}-${marker.start}-${marker.end}`">
        <button
          type="button"
          class="bid-markers__item"
          :class="{ 'is-covered': isCovered(marker) }"
          @click="emit('select', marker.node_id)"
        >
          <span class="bid-markers__row">
            <ElTag size="small" effect="light" :type="badgeType(marker)">
              {{ badgeLabel(marker) }}
            </ElTag>
            <span class="bid-markers__state">
              {{
                isCovered(marker)
                  ? t("common.bid.documentReader.markerCovered")
                  : t("common.bid.documentReader.markerUncovered")
              }}
            </span>
          </span>
          <span class="bid-markers__quote" :title="marker.quote">{{ marker.quote }}</span>
        </button>
      </li>
    </ul>

    <p v-else class="bid-markers__empty">{{ t("common.bid.documentReader.markerEmpty") }}</p>
  </div>
</template>

<script setup lang="ts">
import type { BidMarkerClause } from "@/api/module_bid/types";

defineOptions({ name: "BidMarkerChecklist", inheritAttrs: false });

const props = withDefaults(
  defineProps<{
    /** 快照中的重点标记条款 */
    markers: BidMarkerClause[];
    /** 已被应标事项覆盖的来源节点 */
    coveredNodeIds: Set<string>;
  }>(),
  { markers: () => [], coveredNodeIds: () => new Set<string>() }
);

const emit = defineEmits<{ select: [nodeId: string] }>();

const { t } = useI18n();

function isCovered(marker: BidMarkerClause): boolean {
  return props.coveredNodeIds.has(marker.node_id);
}

function badgeType(marker: BidMarkerClause): "danger" | "warning" | "info" {
  if (marker.level === "critical") return "danger";
  if (marker.level === "important") return "warning";
  return "info";
}

function badgeLabel(marker: BidMarkerClause): string {
  if (marker.level === "critical") return t("common.bid.documentReader.markerCritical");
  if (marker.level === "important") return t("common.bid.documentReader.markerImportant");
  return t("common.bid.documentReader.markerSubstantive");
}

const uncoveredCount = computed(
  () => props.markers.filter((marker) => !props.coveredNodeIds.has(marker.node_id)).length
);
</script>

<style lang="scss" scoped>
.bid-markers {
  display: flex;
  flex-direction: column;
  gap: var(--fa-space-2, 8px);
  min-height: 0;
}

.bid-markers__summary {
  margin: 0;
  color: var(--el-text-color-secondary);
  font-size: var(--fa-font-sm, 13px);
  font-variant-numeric: tabular-nums;
}

.bid-markers__list {
  display: flex;
  flex-direction: column;
  gap: var(--fa-space-1, 4px);
  margin: 0;
  padding: 0;
  list-style: none;
}

.bid-markers__item {
  display: flex;
  flex-direction: column;
  gap: var(--fa-space-1, 4px);
  width: 100%;
  padding: var(--fa-space-2, 8px);
  color: inherit;
  text-align: left;
  cursor: pointer;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--fa-radius-sm, 8px);
  background: var(--el-bg-color);
  transition: border-color 0.2s ease, background-color 0.2s ease;
}

.bid-markers__item:hover {
  border-color: var(--el-color-primary-light-5);
  background: var(--el-color-primary-light-9);
}

.bid-markers__item:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: 1px;
}

.bid-markers__item.is-covered {
  border-color: var(--el-color-success-light-5);
  background: var(--el-color-success-light-9);
}

.bid-markers__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--fa-space-2, 8px);
}

.bid-markers__state {
  color: var(--el-text-color-secondary);
  font-size: var(--fa-font-xs, 12px);
}

.bid-markers__item.is-covered .bid-markers__state {
  color: var(--el-color-success);
}

.bid-markers__quote {
  overflow: hidden;
  color: var(--el-text-color-regular);
  font-size: var(--fa-font-sm, 13px);
  line-height: 1.6;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.bid-markers__empty {
  margin: 0;
  color: var(--el-text-color-secondary);
  font-size: var(--fa-font-sm, 13px);
}
</style>
