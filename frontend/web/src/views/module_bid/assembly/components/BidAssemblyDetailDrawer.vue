<template>
  <ElDrawer v-model="visible" :title="drawerTitle" size="520px">
    <template v-if="detail">
      <p v-if="detail.error" class="bid-assembly-detail__error">{{ detail.error }}</p>
      <p v-if="detail.word_refresh_hint" class="bid-assembly-detail__hint">
        {{ t("common.bid.assembly.wordRefreshHint", { hint: detail.word_refresh_hint }) }}
      </p>
      <h4 class="bid-assembly-detail__heading">{{ t("common.bid.assembly.checksTitle") }}</h4>
      <ElCollapse v-if="detail.checks?.length" accordion>
        <ElCollapseItem v-for="(check, index) in detail.checks" :key="check.id ?? check.name ?? index" :name="String(check.id ?? check.name ?? index)">
          <template #title>
            <div class="bid-assembly-detail__check-title">
              <span>{{ check.name || "—" }}</span>
              <FaStatusTag
                size="small"
                :type="check.passed ? 'success' : 'danger'"
                :label="check.passed ? t('common.bid.assembly.checkPassed') : t('common.bid.assembly.checkFailed')"
              />
              <span class="bid-assembly-detail__violations">
                {{ t("common.bid.assembly.violations", { count: check.violations ?? 0 }) }}
              </span>
            </div>
          </template>
          <pre v-if="check.evidence != null" class="bid-assembly-detail__evidence">{{ evidenceText(check.evidence) }}</pre>
          <p v-else class="bid-assembly-detail__hint">{{ t("common.bid.assembly.evidenceEmpty") }}</p>
        </ElCollapseItem>
      </ElCollapse>
      <p v-else class="bid-assembly-detail__hint">{{ t("common.bid.assembly.checksEmpty") }}</p>
    </template>
    <FaEmptyState v-else :title="t('common.bid.assembly.detailEmpty')" />
  </ElDrawer>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import type { BidAssemblyTaskDetail } from "@/api/module_bid/types";

defineOptions({ name: "BidAssemblyDetailDrawer" });

const visible = defineModel<boolean>({ default: false });
const props = defineProps<{ detail: BidAssemblyTaskDetail | null }>();
const { t } = useI18n();

const drawerTitle = computed(() =>
  props.detail?.name
    ? t("common.bid.assembly.drawerTitle", { name: props.detail.name })
    : t("common.bid.assembly.detail")
);

function evidenceText(evidence: unknown): string {
  if (typeof evidence === "string") return evidence;
  try {
    return JSON.stringify(evidence, null, 2);
  } catch {
    return String(evidence);
  }
}
</script>

<style lang="scss" scoped>
.bid-assembly-detail__heading {
  margin: 0 0 var(--fa-space-2, 8px);
  font-size: 15px;
}

.bid-assembly-detail__check-title {
  display: flex;
  gap: var(--fa-space-2, 8px);
  align-items: center;
  min-width: 0;
}

.bid-assembly-detail__violations,
.bid-assembly-detail__hint {
  color: var(--fa-text-3, var(--el-text-color-secondary));
  font-size: 13px;
}

.bid-assembly-detail__error {
  color: var(--el-color-danger);
}

.bid-assembly-detail__evidence {
  max-height: 240px;
  margin: 0;
  padding: var(--fa-space-2, 8px);
  border-radius: var(--fa-radius-md, 12px);
  background: var(--el-fill-color-lighter);
  white-space: pre-wrap;
  overflow: auto;
}
</style>
