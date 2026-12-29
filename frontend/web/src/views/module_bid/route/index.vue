<template>
  <div class="fa-full-height bid-route">
    <div class="bid-route__toolbar">
      <ElSelect v-model="selectedProjectId" filterable :placeholder="t('common.bid.route.projectPlaceholder')" class="bid-route__project" @change="handleProjectChange">
        <ElOption v-for="option in projectOptions" :key="option.value" :label="option.label" :value="option.value" />
      </ElSelect>
      <ElRadioGroup v-if="activeTab === 'route'" v-model="kindFilter">
        <ElRadioButton value="all">{{ t('common.bid.route.filterAll') }}</ElRadioButton>
        <ElRadioButton value="scoring_rule">{{ t('common.bid.route.filterScoring') }}</ElRadioButton>
        <ElRadioButton value="requirement_point">{{ t('common.bid.route.filterRequirement') }}</ElRadioButton>
        <ElRadioButton value="slot">{{ t('common.bid.route.filterSlot') }}</ElRadioButton>
      </ElRadioGroup>
    </div>
    <ElTabs v-model="activeTab" class="bid-route__tabs">
      <ElTabPane :label="t('common.bid.route.tabRoute')" name="route">
        <div v-loading="loading" class="bid-route__content">
          <div class="bid-route__table-wrap">
            <ElTable :data="visibleRows" row-key="from_ref" @expand-change="handleExpandChange">
              <ElTableColumn type="expand">
                <template #default="scope"><div v-if="!scope.row._group" class="bid-route__slot-detail"><span>{{ scope.row.label }}</span><span>{{ targetLabel(scope.row.effective_target?.label) }}</span><span>{{ scope.row.executor }}</span><span>{{ coverageLabel(routeRow(scope.row)) }}</span><span>{{ manualLabel(routeRow(scope.row)) }}</span><span>{{ scope.row.source_quote || '—' }}</span><ElButton size="small" @click="openActions(routeRow(scope.row))">{{ t('common.bid.route.adjustTarget') }}</ElButton><ElButton size="small" @click="toggleFinal(routeRow(scope.row))">{{ t(hasAction(scope.row, 'final_confirm') ? 'common.bid.route.cancelConfirm' : 'common.bid.route.finalConfirm') }}</ElButton></div></template>
              </ElTableColumn>
              <ElTableColumn prop="label" :label="labels.source" min-width="180" show-overflow-tooltip>
                <template #default="scope"><span v-if="scope.row._group" class="bid-route__group-toggle" @click="toggleGroup(scope.row.key)">{{ expandedGroups.has(scope.row.key) ? '⌄' : '›' }} {{ scope.row.label }} · {{ scope.row.count }} {{ t('common.bid.route.slotCount') }} ({{ scope.row.coveredCount }} {{ t('common.bid.route.mappedCount') }})</span><span v-else>{{ scope.row.label }}</span></template>
              </ElTableColumn>
              <ElTableColumn prop="category" :label="labels.category" width="125"><template #default="scope">{{ scope.row.category || scope.row.nature || '—' }}</template></ElTableColumn>
              <ElTableColumn prop="points" :label="labels.points" width="80" />
              <ElTableColumn :label="labels.defaultTarget" min-width="150"><template #default="scope">{{ scope.row.default_target?.label || '—' }}</template></ElTableColumn>
              <ElTableColumn :label="labels.effectiveTarget" min-width="150"><template #default="scope">{{ scope.row.effective_target?.label || '—' }}</template></ElTableColumn>
              <ElTableColumn prop="executor" :label="labels.executor" width="130"><template #default="scope">{{ executorLabel(scope.row.executor) }}</template></ElTableColumn>
              <ElTableColumn :label="labels.coverage" width="140"><template #default="scope">{{ scope.row._group ? '' : coverageLabel(routeRow(scope.row)) }}</template></ElTableColumn>
              <ElTableColumn :label="labels.action" min-width="160"><template #default="scope"><template v-if="!scope.row._group"><span v-if="isResolveOpen(routeRow(scope.row))" class="bid-route__dot" /><ElTag v-if="hasAction(scope.row, 'needs_resolve')" size="small">{{ isResolveOpen(routeRow(scope.row)) ? t('common.bid.route.resolvePending') : t('common.bid.route.resolveDone') }}</ElTag><ElTag v-if="hasAction(scope.row, 'supply')" size="small">{{ t('common.bid.route.supplied') }}</ElTag><ElTag v-if="hasAction(scope.row, 'final_confirm')" size="small" type="success">{{ t('common.bid.route.confirmed') }}</ElTag></template></template></ElTableColumn>
              <ElTableColumn :label="t('common.bid.operation')" fixed="right" width="340"><template #default="scope"><template v-if="!scope.row._group"><ElButton link type="primary" @click="openActions(routeRow(scope.row))">{{ t('common.bid.route.adjustTarget') }}</ElButton><ElButton link @click="openResolve(routeRow(scope.row))">{{ t('common.bid.route.markResolve') }}</ElButton><ElButton v-if="hasAction(scope.row, 'needs_resolve')" link type="danger" @click="clearState(routeRow(scope.row), 'needs_resolve')">{{ t('common.bid.route.clearResolve') }}</ElButton><ElButton link @click="openSupply(routeRow(scope.row))">{{ t('common.bid.route.supplyValue') }}</ElButton><ElButton v-if="hasAction(scope.row, 'supply')" link type="danger" @click="clearState(routeRow(scope.row), 'supply')">{{ t('common.bid.route.clearSupply') }}</ElButton><ElButton link @click="toggleFinal(routeRow(scope.row))">{{ t(hasAction(scope.row, 'final_confirm') ? 'common.bid.route.cancelConfirm' : 'common.bid.route.finalConfirm') }}</ElButton></template></template></ElTableColumn>
            </ElTable>
          </div>
          <p v-if="routeTable" class="bid-route__summary">{{ summaryText }}</p>
          <section v-if="routeTable?.orphaned.length" class="bid-route__orphaned"><h3>{{ t('common.bid.route.orphanedTitle') }}</h3><div v-for="orphan in routeTable.orphaned" :key="orphan.id" class="bid-route__orphan"><ElTag type="warning">{{ t('common.bid.route.originalSnapshot') }}</ElTag><span>{{ orphan.from_ref_key }} · {{ orphan.action }} · {{ orphan.note || '—' }}</span><ElButton link type="danger" @click="removeOrphan(orphan.id)">{{ t('common.bid.route.deleteState') }}</ElButton></div></section>
        </div>
      </ElTabPane>
      <ElTabPane :label="t('common.bid.route.tabCoverage')" name="coverage">
        <div class="bid-route__content">
          <template v-if="coverage">
            <div class="bid-route__gate" :class="coverage.gate ? 'is-pass' : 'is-fail'"><strong>{{ t(coverage.gate ? 'common.bid.route.gatePass' : 'common.bid.route.gateFail') }}</strong><span>{{ coverage.counts.key_gap || 0 }} {{ t('common.bid.route.keyGapCount') }}</span><span>{{ t('common.bid.route.gateHint') }}</span><ElButton v-if="!coverage.gate" @click="showGaps">{{ t('common.bid.route.gapList') }}</ElButton></div>
            <div class="bid-route__filters"><ElRadioGroup v-model="directionFilter"><ElRadioButton value="all">{{ t('common.bid.route.filterAll') }}</ElRadioButton><ElRadioButton value="forward">{{ t('common.bid.route.directionForward') }}</ElRadioButton><ElRadioButton value="reverse">{{ t('common.bid.route.directionReverse') }}</ElRadioButton></ElRadioGroup><ElSelect v-model="severityFilter" class="bid-route__severity"><ElOption value="all" :label="t('common.bid.route.filterAll')" /><ElOption value="key_gap" :label="t('common.bid.route.severityKeyGap')" /><ElOption value="hint" :label="t('common.bid.route.severityHint')" /><ElOption value="ok" :label="t('common.bid.route.severityOk')" /></ElSelect><ElButton type="primary" :loading="coverageLoading" @click="recalculate">{{ t('common.bid.route.triggerRecalc') }}</ElButton></div>
            <ElTable ref="coverageTable" :data="filteredCoverageRows" :row-class-name="({ row }: { row: BidCoverageRow }) => row.severity === 'key_gap' ? 'is-key-gap' : ''"><ElTableColumn prop="direction" :label="t('common.bid.route.columnDirection')" width="100"><template #default="scope">{{ t(scope.row.direction === 'forward' ? 'common.bid.route.directionForward' : 'common.bid.route.directionReverse') }}</template></ElTableColumn><ElTableColumn prop="item_kind" :label="t('common.bid.route.columnItemKind')" width="140"/><ElTableColumn prop="item_ref" :label="t('common.bid.route.columnReference')" width="130"/><ElTableColumn prop="item_label" :label="t('common.bid.route.columnItem')" min-width="180"/><ElTableColumn prop="passed" :label="t('common.bid.route.columnResult')" width="90"><template #default="scope">{{ scope.row.passed ? t('common.bid.route.coverageYes') : t('common.bid.route.coverageNo') }}</template></ElTableColumn><ElTableColumn prop="severity" :label="t('common.bid.route.columnSeverity')" width="110"><template #default="scope">{{ severityLabel(scope.row.severity) }}</template></ElTableColumn><ElTableColumn prop="finding" :label="t('common.bid.route.columnFinding')" min-width="140"/><ElTableColumn :label="t('common.bid.route.columnEvidence')" min-width="180"><template #default="scope">{{ evidenceSummary(scope.row.evidence) }}</template></ElTableColumn></ElTable>
          </template><FaEmptyState v-else icon="ri:git-branch-line" :title="t('common.bid.route.coverageEmpty')" :description="t('common.bid.route.coverageEmptyDesc')" />
          <ElButton v-if="!coverage" type="primary" :loading="coverageLoading" @click="recalculate">{{ t('common.bid.route.triggerRecalc') }}</ElButton>
        </div>
      </ElTabPane>
      <ElTabPane :label="t('common.bid.route.tabReview')" name="review">
        <div v-loading="reviewLoading" class="bid-route__content" aria-live="polite">
          <div class="bid-route__filters">
            <ElSelect v-model="reviewStatusFilter" :aria-label="t('common.bid.route.reviewStatusFilter')" class="bid-route__severity">
              <ElOption v-for="status in reviewStatuses" :key="status" :value="status" :label="reviewStatusLabel(status)" />
            </ElSelect>
          </div>
          <ElTable v-if="filteredReviewFindings.length" :data="filteredReviewFindings" row-key="id">
            <ElTableColumn prop="title" :label="t('common.bid.route.reviewTitle')" min-width="180" show-overflow-tooltip />
            <ElTableColumn prop="source_ref" :label="t('common.bid.route.reviewSource')" min-width="130" show-overflow-tooltip />
            <ElTableColumn prop="severity" :label="t('common.bid.route.reviewSeverity')" width="110" />
            <ElTableColumn :label="t('common.bid.route.reviewStatus')" width="140"><template #default="scope">{{ reviewStatusLabel(scope.row.status) }}</template></ElTableColumn>
            <ElTableColumn prop="explanation" :label="t('common.bid.route.reviewExplanation')" min-width="220" show-overflow-tooltip />
            <ElTableColumn :label="t('common.bid.route.reviewEvidence')" min-width="180" show-overflow-tooltip><template #default="scope">{{ reviewValueSummary(scope.row.evidence) }}</template></ElTableColumn>
            <ElTableColumn :label="t('common.bid.route.reviewPayload')" min-width="180" show-overflow-tooltip><template #default="scope">{{ reviewValueSummary(scope.row.payload) }}</template></ElTableColumn>
            <ElTableColumn :label="t('common.bid.route.reviewCorrection')" min-width="180" show-overflow-tooltip><template #default="scope">{{ reviewValueSummary(scope.row.disposition_payload) }}</template></ElTableColumn>
            <ElTableColumn prop="note" :label="t('common.bid.route.noteLabel')" min-width="140" show-overflow-tooltip />
              <ElTableColumn :label="t('common.bid.route.reviewDisposition')" fixed="right" width="300"><template #default="scope"><ElButton link type="primary" @click="openReviewDisposition(scope.row.id, 'confirmed')">{{ reviewStatusLabel('confirmed') }}</ElButton><ElButton link @click="openReviewDisposition(scope.row.id, 'corrected')">{{ reviewStatusLabel('corrected') }}</ElButton><ElButton link @click="openReviewDisposition(scope.row.id, 'not_applicable')">{{ reviewStatusLabel('not_applicable') }}</ElButton><ElButton link @click="openReviewDisposition(scope.row.id, 'unreadable')">{{ reviewStatusLabel('unreadable') }}</ElButton><ElButton v-if="scope.row.status !== 'open'" link type="warning" @click="openReviewDisposition(scope.row.id, 'open')">{{ t('common.bid.route.reviewReopen') }}</ElButton></template></ElTableColumn>
          </ElTable>
          <FaEmptyState v-else icon="ri:shield-check-line" :title="reviewEmptyTitle" :description="reviewEmptyDescription" />
        </div>
      </ElTabPane>
    </ElTabs>
    <ElDialog v-model="dialogVisible" :title="dialogTitle" width="min(560px, 92vw)"><ElForm label-width="120px"><ElFormItem v-if="dialogMode === 'target'" :label="t('common.bid.route.targetKindLabel')"><ElRadioGroup v-model="targetKind"><ElRadioButton value="part">{{ t('common.bid.route.targetKindPart') }}</ElRadioButton><ElRadioButton value="chapter">{{ t('common.bid.route.targetKindChapter') }}</ElRadioButton></ElRadioGroup></ElFormItem><ElFormItem v-if="dialogMode === 'target'" :label="t('common.bid.route.targetLabel')"><ElSelect v-model="targetId" filterable :placeholder="targetKind === 'part' ? t('common.bid.route.selectPart') : t('common.bid.route.selectChapter')"><ElOption v-for="option in targetOptions" :key="option.value" :label="option.label" :value="option.value" /></ElSelect></ElFormItem><ElFormItem v-if="dialogMode === 'resolve'" :label="t('common.bid.route.resolveStateLabel')"><ElSwitch v-model="resolvePending" :active-text="t('common.bid.route.resolvePending')" :inactive-text="t('common.bid.route.resolveDone')" /></ElFormItem><ElFormItem v-if="dialogMode === 'supply'" :label="t('common.bid.route.supplyValue')"><ElInput v-model="supplyText" type="textarea" /></ElFormItem><template v-if="dialogMode === 'review'"><ElFormItem v-if="reviewDispositionStatus === 'corrected'" :label="t('common.bid.route.reviewBefore')" required><ElInput v-model="reviewBefore" type="textarea" :aria-label="t('common.bid.route.reviewBefore')" /></ElFormItem><ElFormItem v-if="reviewDispositionStatus === 'corrected'" :label="t('common.bid.route.reviewAfter')" required><ElInput v-model="reviewAfter" type="textarea" :aria-label="t('common.bid.route.reviewAfter')" /></ElFormItem><ElFormItem v-if="reviewDispositionStatus === 'not_applicable' || reviewDispositionStatus === 'unreadable'" :label="t('common.bid.route.noteLabel')" required><ElInput v-model="reviewNote" type="textarea" :aria-label="t('common.bid.route.noteLabel')" /></ElFormItem></template><ElFormItem v-if="dialogMode !== 'target' && dialogMode !== 'review'" :label="t('common.bid.route.noteLabel')"><ElInput v-model="noteText" type="textarea" /></ElFormItem></ElForm><template #footer><ElButton @click="dialogVisible = false">{{ t('common.cancel') }}</ElButton><ElButton v-if="dialogMode === 'target' && activeRow && hasAction(activeRow, 'target_override')" type="danger" plain @click="clearState(activeRow, 'target_override')">{{ t('common.bid.route.clearOverride') }}</ElButton><ElButton type="primary" @click="dialogMode === 'review' ? submitReviewDisposition() : submitDialog()">{{ t('common.save') }}</ElButton></template></ElDialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onActivated, onDeactivated, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { ElMessage, ElMessageBox } from "element-plus";
import BidRouteAPI from "@/api/module_bid/route";
import BidPartAPI from "@/api/module_bid/part";
import BidProjectAPI from "@/api/module_bid/project";
import BidReviewAPI from "@/api/module_bid/review";
import type { BidCoverageRow, BidCoverageSeverity, BidCoverageSnapshot, BidPartDocOut, BidReviewFinding, BidReviewFindingDisposition, BidReviewFindingStatus, BidRouteAction, BidRouteFromKind, BidRouteRow, BidRouteTable } from "@/api/module_bid/types";
import { loadSucceededChapters } from "../succeeded-chapters";

defineOptions({ name: "BidRoute", inheritAttrs: false });
const { t } = useI18n();
const selectedProjectId = ref<number | null>(null);
const projectOptions = ref<Array<{ label: string; value: number }>>([]);
const activeTab = ref("route");
const kindFilter = ref("all");
const routeTable = ref<BidRouteTable | null>(null);
const coverage = ref<BidCoverageSnapshot | null>(null);
const loading = ref(false);
const coverageLoading = ref(false);
const directionFilter = ref("all");
const severityFilter = ref("all");
const expandedGroups = ref(new Set<string>());
const coverageTable = ref<{ $el?: HTMLElement } | null>(null);
const parts = ref<BidPartDocOut[]>([]);
const chapters = ref<Array<{ id: number; chapter_title: string }>>([]);
const dialogVisible = ref(false);
const dialogMode = ref<"target" | "resolve" | "supply" | "review">("target");
const activeRow = ref<BidRouteRow | null>(null);
const targetKind = ref<"part" | "chapter">("part");
const targetId = ref<number | null>(null);
const resolvePending = ref(true);
const supplyText = ref("");
const noteText = ref("");
const reviewFindings = ref<BidReviewFinding[]>([]);
const reviewLoading = ref(false);
const reviewStatusFilter = ref<BidReviewFindingStatus | "all">("all");
const reviewDispositionStatus = ref<BidReviewFindingStatus>("confirmed");
const reviewTarget = ref<BidReviewFinding | null>(null);
const reviewBefore = ref("");
const reviewAfter = ref("");
const reviewNote = ref("");
const reviewStatuses: Array<BidReviewFindingStatus | "all"> = ["all", "open", "confirmed", "corrected", "not_applicable", "unreadable"];
const labels = computed(() => ({ source: t("common.bid.route.columnLabel"), category: t("common.bid.route.columnCategory"), points: t("common.bid.route.columnPoints"), defaultTarget: t("common.bid.route.columnDefaultTarget"), effectiveTarget: t("common.bid.route.columnEffectiveTarget"), executor: t("common.bid.route.columnExecutor"), coverage: t("common.bid.route.columnCoverage"), action: t("common.bid.route.columnAction") }));
const dialogTitle = computed(() => t(dialogMode.value === "target" ? "common.bid.route.adjustTargetTitle" : dialogMode.value === "resolve" ? "common.bid.route.resolveTitle" : dialogMode.value === "review" ? "common.bid.route.reviewDisposition" : "common.bid.route.supplyTitle"));
const targetOptions = computed(() => targetKind.value === "part" ? parts.value.filter((part) => part.id != null).map((part) => ({ label: part.name, value: part.id as number })) : chapters.value.map((chapter) => ({ label: chapter.chapter_title, value: chapter.id })));
const rowsByKind = computed(() => (routeTable.value?.rows ?? []).filter((row) => kindFilter.value === "all" || row.from_kind === kindFilter.value));
const visibleRows = computed<Array<BidRouteRow | { _group: true; key: string; label: string; count: number; coveredCount: number }>>(() => {
  const rows = rowsByKind.value.filter((row) => row.from_kind !== "slot");
  const slots = rowsByKind.value.filter((row) => row.from_kind === "slot");
  const groups = new Map<string, BidRouteRow[]>();
  for (const slot of slots) { const key = String(slot.part_doc_id ?? "unknown"); groups.set(key, [...(groups.get(key) ?? []), slot]); }
  for (const [key, items] of groups) {
    const first = items[0];
    if (!first) continue;
    rows.push({ _group: true, key, label: first.part_doc_name || t("common.bid.route.unknownPart"), count: items.length, coveredCount: items.filter((item) => item.coverage.covered === true).length } as unknown as BidRouteRow);
    if (expandedGroups.value.has(key)) rows.push(...items);
  }
  return rows as Array<BidRouteRow | { _group: true; key: string; label: string; count: number; coveredCount: number }>;
});
const filteredCoverageRows = computed(() => (coverage.value?.rows ?? []).filter((row) => (directionFilter.value === "all" || row.direction === directionFilter.value) && (severityFilter.value === "all" || row.severity === severityFilter.value)));
const filteredReviewFindings = computed(() => reviewFindings.value.filter((finding) => reviewStatusFilter.value === "all" || finding.status === reviewStatusFilter.value));
const reviewEmptyTitle = computed(() => selectedProjectId.value == null ? t("common.bid.route.reviewSelectProject") : !routeTable.value?.snapshot_id ? t("common.bid.route.reviewNoSnapshot") : t("common.bid.route.reviewEmpty"));
const reviewEmptyDescription = computed(() => selectedProjectId.value == null ? t("common.bid.route.reviewSelectProjectDesc") : !routeTable.value?.snapshot_id ? t("common.bid.route.reviewNoSnapshotDesc") : t("common.bid.route.reviewEmptyDesc"));
const summaryText = computed(() => {
  const counts = routeTable.value?.summary.by_kind ?? { scoring_rule: 0, requirement_point: 0, slot: 0, uncovered: 0 };
  return `${t("common.bid.route.summaryScoring", { count: counts.scoring_rule ?? 0 })} · ${t("common.bid.route.summaryRequirement", { count: counts.requirement_point ?? 0 })} · ${t("common.bid.route.summarySlot", { count: counts.slot ?? 0 })} · ${t("common.bid.route.summaryUncovered", { count: counts.uncovered ?? 0 })} · ${t("common.bid.route.summaryResolve", { count: routeTable.value?.summary.needs_resolve_open ?? 0 })}`;
});
async function loadProjects() { const res = await BidProjectAPI.page({ page_no: 1, page_size: 100 }); projectOptions.value = (res.data.data?.items ?? []).filter((item) => item.id != null).map((item) => ({ label: item.name, value: item.id as number })); }
async function refreshData() { const id = selectedProjectId.value; if (id == null) { routeTable.value = null; coverage.value = null; reviewFindings.value = []; return; } loading.value = true; try { const [routeRes, coverageRes] = await Promise.all([BidRouteAPI.route(id), BidRouteAPI.latestCoverage(id)]); routeTable.value = routeRes.data.data ?? null; coverage.value = coverageRes.data.data ?? null; await loadReviewFindings(); } finally { loading.value = false; } }
async function loadReviewFindings() { const snapshotId = routeTable.value?.snapshot_id; if (snapshotId == null) { reviewFindings.value = []; reviewLoading.value = false; return; } reviewLoading.value = true; try { const response = await BidReviewAPI.findings(snapshotId); reviewFindings.value = response.data.data ?? []; } finally { reviewLoading.value = false; } }
async function handleProjectChange(id: number | null) { expandedGroups.value = new Set(); if (id == null) { routeTable.value = null; coverage.value = null; reviewFindings.value = []; return; } await Promise.all([refreshData(), loadTargets(id)]); }
async function loadTargets(id: number) { const [partRes, chapterRows] = await Promise.all([BidPartAPI.page({ project_id: id, page_no: 1, page_size: 100 }), loadSucceededChapters(id)]); parts.value = partRes.data.data?.items ?? []; chapters.value = chapterRows.map((chapter) => ({ id: chapter.id, chapter_title: chapter.chapter_title })); }
function toggleGroup(key: string) { const next = new Set(expandedGroups.value); next.has(key) ? next.delete(key) : next.add(key); expandedGroups.value = next; }
function handleExpandChange() { /* ElTable 展开区仅呈现 slot 明细。 */ }
function openActions(row: BidRouteRow) { activeRow.value = row; dialogMode.value = "target"; targetKind.value = row.effective_target?.kind === "chapter" ? "chapter" : "part"; targetId.value = typeof row.effective_target?.id === "number" ? row.effective_target.id : null; dialogVisible.value = true; }
function manualState(row: BidRouteRow, action: BidRouteAction) { return row.manual.find((item) => item.action === action); }
function routeRow(row: unknown) { return row as BidRouteRow; }
function hasAction(row: unknown, action: string) { return routeRow(row).manual.some((item) => item.action === action); }
function openResolve(row: BidRouteRow) { activeRow.value = row; dialogMode.value = "resolve"; const current = manualState(row, "needs_resolve"); resolvePending.value = current?.payload?.resolved !== true; noteText.value = current?.note ?? ""; dialogVisible.value = true; }
function openSupply(row: BidRouteRow) { activeRow.value = row; dialogMode.value = "supply"; supplyText.value = String(manualState(row, "supply")?.payload?.value ?? ""); noteText.value = manualState(row, "supply")?.note ?? ""; dialogVisible.value = true; }
async function submitDialog() {
  const row = activeRow.value; const projectId = selectedProjectId.value; if (!row || projectId == null) return;
  let action: BidRouteAction; let payload: Record<string, unknown>;
  if (dialogMode.value === "target") { const option = targetOptions.value.find((item) => item.value === targetId.value); if (!option) return; action = "target_override"; payload = { target_kind: targetKind.value, target_id: targetId.value, target_label: option.label }; }
  else if (dialogMode.value === "resolve") { action = "needs_resolve"; payload = { resolved: !resolvePending.value }; }
  else { action = "supply"; payload = { value: supplyText.value }; }
  await BidRouteAPI.upsertState({ project_id: projectId, from_kind: row.from_kind, from_ref_key: row.from_ref, action, payload, note: noteText.value || null });
  dialogVisible.value = false; ElMessage.success(t("common.bid.route.saveSuccess")); await refreshData();
}
async function clearState(row: BidRouteRow, action: BidRouteAction) { const state = manualState(row, action); if (!state) return; await BidRouteAPI.deleteState(state.id); ElMessage.success(t("common.bid.route.saveSuccess")); await refreshData(); }
async function toggleFinal(row: BidRouteRow) { const confirmed = manualState(row, "final_confirm"); if (confirmed) { await clearState(row, "final_confirm"); return; } if (selectedProjectId.value == null) return; await BidRouteAPI.upsertState({ project_id: selectedProjectId.value, from_kind: row.from_kind, from_ref_key: row.from_ref, action: "final_confirm", payload: {} }); ElMessage.success(t("common.bid.route.saveSuccess")); await refreshData(); }
function stateIdFromOrphan(id: number) { return BidRouteAPI.deleteState(id); }
async function removeOrphan(id: number) { await stateIdFromOrphan(id); ElMessage.success(t("common.bid.route.saveSuccess")); await refreshData(); }
function isResolveOpen(row: BidRouteRow) { return manualState(row, "needs_resolve")?.payload?.resolved !== true; }
function coverageLabel(row: BidRouteRow) { return row.coverage.covered === null ? t("common.bid.route.coverageNa") : row.coverage.covered ? `${t("common.bid.route.coverageYes")} ${row.coverage.by || ""}` : t("common.bid.route.coverageNo"); }
function targetLabel(label?: string | null) { return label || "—"; }
function executorLabel(value: string) { const keys: Record<string, string> = { model: "executorModel", program: "executorProgram", human: "executorHuman", pending: "executorPending" }; return value.split(" / ").map((part) => keys[part] ? t(`common.bid.route.${keys[part]}`) : part).join(" / "); }
function manualLabel(row: BidRouteRow) { return row.manual.map((item) => item.action).join(", ") || "—"; }
function severityLabel(value: BidCoverageSeverity) { return t(`common.bid.route.severity${value === "key_gap" ? "KeyGap" : value === "hint" ? "Hint" : "Ok"}`); }
function evidenceSummary(evidence: BidCoverageRow["evidence"]) { return evidence ? Object.entries(evidence).map(([key, value]) => `${key}: ${String(value)}`).join(" · ") : "—"; }
async function recalculate() { const id = selectedProjectId.value; if (id == null) return; coverageLoading.value = true; try { const res = await BidRouteAPI.runCoverage(id); coverage.value = res.data.data ?? null; ElMessage.success(t("common.bid.route.recalcSuccess")); await refreshData(); } finally { coverageLoading.value = false; } }
function showGaps() { activeTab.value = "coverage"; severityFilter.value = "key_gap"; directionFilter.value = "all"; }
function reviewStatusLabel(status: BidReviewFindingStatus | "all") { return t(`common.bid.route.reviewStatus${status === "all" ? "All" : status === "open" ? "Open" : status === "confirmed" ? "Confirmed" : status === "corrected" ? "Corrected" : status === "not_applicable" ? "NotApplicable" : "Unreadable"}`); }
function reviewValueSummary(value: unknown) { if (value == null) return "—"; return typeof value === "string" ? value : JSON.stringify(value); }
function openReviewDisposition(findingId: number, status: BidReviewFindingStatus) { const finding = reviewFindings.value.find((item) => item.id === findingId); if (!finding) return; reviewTarget.value = finding; reviewDispositionStatus.value = status; reviewBefore.value = ""; reviewAfter.value = ""; reviewNote.value = ""; dialogMode.value = "review"; dialogVisible.value = true; }
async function submitReviewDisposition() { const finding = reviewTarget.value; if (!finding) return; const status = reviewDispositionStatus.value; if (status === "corrected" && (!reviewBefore.value.trim() || !reviewAfter.value.trim())) return; if ((status === "not_applicable" || status === "unreadable") && !reviewNote.value.trim()) return; const body: BidReviewFindingDisposition = { status }; if (status === "corrected") body.payload = { before: reviewBefore.value.trim(), after: reviewAfter.value.trim() }; if (status === "not_applicable" || status === "unreadable") body.note = reviewNote.value.trim(); try { await BidReviewAPI.disposition(finding.id, body); dialogVisible.value = false; ElMessage.success(t("common.bid.route.reviewSaveSuccess")); await loadReviewFindings(); } catch { ElMessage.error(t("common.bid.route.reviewSaveFailed")); } }
watch(() => t("common.bid.route.columnLabel"), () => { void labels.value; });
onActivated(() => { void loadProjects(); if (selectedProjectId.value != null) void refreshData(); });
onDeactivated(() => { /* 页面无定时器、WebSocket 或全局监听需要释放。 */ });
</script>

<style lang="scss" scoped>
.bid-route { gap: var(--fa-space-3, 12px); min-width: 0; overflow: auto; }
.bid-route__toolbar, .bid-route__filters, .bid-route__gate { display: flex; flex-wrap: wrap; gap: var(--fa-space-2, 8px); align-items: center; }
.bid-route__project { width: min(360px, 100%); }
.bid-route__tabs, .bid-route__content { min-height: 0; }
.bid-route__content { display: flex; flex-direction: column; gap: var(--fa-space-3, 12px); }
.bid-route__table-wrap { min-width: 0; overflow-x: auto; }
.bid-route__summary, .bid-route__orphaned { margin: 0; padding: var(--fa-space-3, 12px); border-top: 1px solid var(--fa-border); }
.bid-route__orphaned h3 { margin: 0 0 var(--fa-space-2, 8px); }
.bid-route__orphan, .bid-route__slot-detail { display: flex; flex-wrap: wrap; gap: var(--fa-space-2, 8px); align-items: center; }
.bid-route__group-toggle { cursor: pointer; font-weight: 600; }
.bid-route__dot { display: inline-block; width: 8px; height: 8px; margin-right: 4px; border-radius: 50%; background: var(--el-color-danger); }
.bid-route__gate { padding: var(--fa-space-3, 12px); border: 1px solid var(--fa-border); border-radius: var(--fa-radius-md, 12px); }
.bid-route__gate.is-pass { color: var(--el-color-success); background: var(--el-color-success-light-9); }
.bid-route__gate.is-fail { color: var(--el-color-danger); background: var(--el-color-danger-light-9); }
.bid-route__severity { width: 160px; }
:deep(.is-key-gap td) { background: var(--el-color-danger-light-9) !important; }
</style>
