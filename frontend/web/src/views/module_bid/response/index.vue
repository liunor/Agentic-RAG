<script setup lang="ts">
import { computed, nextTick, onActivated, onDeactivated, onMounted, onUnmounted, reactive, ref, shallowRef, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useI18n } from "vue-i18n";
import { ElMessageBox } from "element-plus";
import API, {
  type Artifact,
  type CoverageEntry,
  type ExceptionDisposition,
  type Generation,
  type MaterialCandidate,
  type MaterialPolicy,
  type MaterialVersion,
  type OutlineSnapshot,
  type PipelineException,
  type Requirement,
  type ResponseOutlineNode,
  type ResponseEvent,
  type ResponseFill,
  type RegionKind,
  type RequirementDestinationItem,
  type RequirementDestinationKind,
  type ResponseTaskSummary,
  type ReviewBinding,
  type ScopeConfirmation,
  type SourceRef,
  type Workspace,
} from "@/api/module_bid/m3";
import FaEmptyState from "@/components/display/fa-empty-state/index.vue";
import FaStatusTag from "@/components/display/fa-status-tag/index.vue";
import { useUserStore } from "@stores";
import { formatDateTime } from "@/utils/common";
import {
  aggregateChapterUnits,
  buildOutlineTree,
  blockingRequirementIds,
  buildScopeConfirmation,
  businessFormChecklist,
  coverageSummary,
  excludedBlocks,
  generationProgress,
  groupExceptions,
  groupPendingPlacements,
  mappingsByRequirement,
  paragraphNature,
  pendingPlacementRequirements,
  preferredResponseArtifact,
  responseRequirementDestinations,
  requirementDraftState,
  requirementMappingState,
  requiresHumanAction,
  reviewOutcome,
  scopeConfirmed,
  sliceByCodePoints,
  unfinishedBlocks,
  unifiedExceptions,
  type ChapterUnit,
  type DraftState,
  type ReviewOutcome,
  type UnifiedException,
  type OutlineTreeEntry,
} from "./drafting";

defineOptions({ name: "BidResponse", inheritAttrs: false });
const { t } = useI18n();
const route = useRoute();
const router = useRouter();
const userStore = useUserStore();
const storageKey = computed(() => `bid-response-current:${userStore.info.id ?? "anonymous"}`);
const taskId = computed(() => (typeof route.query.task === "string" ? route.query.task : ""));
const workspace = shallowRef<Workspace | null>(null);
const task = computed(() => workspace.value?.task);
const outline = shallowRef<OutlineSnapshot | null>(null);
const exceptions = ref<PipelineException[]>([]);
const outlineLoading = ref(false);
const outlineError = ref("");
const userOutline = ref("");
const busy = ref(false);
const loading = ref(false);
const error = ref("");
const notice = ref("");
const selectedTaskId = ref("");
const taskOptions = ref<ResponseTaskSummary[]>([]);
const taskOptionsLoading = ref(false);
const taskOptionsError = ref(false);
const step = ref(0);
const steps = computed(() => [t("common.bid.response.steps.source"), t("common.bid.response.steps.outline"), t("common.bid.response.steps.draft")]);
const fileInput = ref<HTMLInputElement>();
const events = ref<ResponseEvent[]>([]);
const pollExpired = ref(false);
const sourceStart = ref(1);
const sourceDialogVisible = ref(false);
const sourceView = reactive<{ mode: "closed" | "block" | "all"; anchor: number }>({ mode: "closed", anchor: 0 });
const sourcePane = ref<HTMLElement>();
const fillDrafts = reactive<Record<string, { value: string; basis: string }>>({});
const candidates = ref<MaterialCandidate[]>([]);
const candidateLoaded = ref(false);
const materialMode = ref<MaterialPolicy["mode"]>("auto_recommend");
const materialSelection = ref<string[]>([]);
const selectedArtifactId = ref("");
const reviewBinding = shallowRef<ReviewBinding | null>(null);
const reviewError = ref("");
const exceptionDrafts = reactive<Record<string, { disposition: ExceptionDisposition; basis: string }>>({});
const scopeConfirmationVersion = ref(1);

const zoneLabels = computed<Record<RegionKind, string>>(() => ({
  preserved_artifact: t("common.bid.response.source.zonePreserved"),
  declared_field: t("common.bid.response.source.zoneDeclared"),
  technical_writable: t("common.bid.response.source.zoneWritable"),
  reference_only: t("common.bid.response.source.zoneReference"),
  unresolved: t("common.bid.response.source.zoneUnresolved"),
}));
const zoneStatusColors = { preserved_artifact: "success", declared_field: "warning", technical_writable: "primary", reference_only: "info", unresolved: "warning" } as const;
const readableSourceBlocks = computed(() => (workspace.value?.source.blocks ?? []).filter(block => block.text.replace(/\p{Cf}/gu, "").trim().length > 0));
const sourceWindowOffset = computed(() => {
  const offset = readableSourceBlocks.value.findIndex(block => block.index >= sourceStart.value);
  return offset < 0 ? Math.max(0, readableSourceBlocks.value.length - 20) : offset;
});
const sourceBlocks = computed(() => {
  const blocks = readableSourceBlocks.value;
  if (sourceView.mode === "all") return blocks.slice(sourceWindowOffset.value, sourceWindowOffset.value + 20);
  return blocks.filter(block => block.index === sourceView.anchor);
});
const visibleSourceAnchor = computed(() => (sourceView.anchor ? (sourceBlocks.value.find(block => block.index === sourceView.anchor) ?? sourceBlocks.value[0])?.index ?? 0 : 0));
const sourceViewLabel = computed(() => (sourceView.mode === "all" ? t("common.bid.response.source.fullTitle") : t("common.bid.response.source.blockTitle", { block: sourceView.anchor })));
const pending = computed(() => !!workspace.value && (
  workspace.value.generations.some(generation => ["pending", "queued", "running"].includes(generation.status))
  || ["analyzing", "dispatching", "drafting", "auto_reviewing", "classification_queued", "classification_running", "generation_queued", "generation_running", "review_running"].includes(workspace.value.task.status)
));
const locked = computed(() => busy.value || loading.value || outlineLoading.value);
const scopeLocked = computed(() => scopeConfirmed(task.value?.status));
const coverage = computed(() => coverageSummary(outline.value?.coverage));
const excludedBlockList = computed(() => excludedBlocks(outline.value?.coverage));
const unfinishedCoverage = computed(() => unfinishedBlocks(outline.value?.coverage));
const failedCoverage = computed(() => (outline.value?.coverage ?? []).filter(entry => entry.status === "failed"));
const unreadableCoverage = computed(() => (outline.value?.coverage ?? []).filter(entry => entry.status === "unreadable"));
const chapterUnits = computed<ChapterUnit[]>(() => aggregateChapterUnits(outline.value));
const draftProgress = computed(() => generationProgress(workspace.value?.generations ?? []));
const longRunning = computed(() => outlineLoading.value || busy.value || pending.value);
const outlineTree = computed<OutlineTreeEntry[]>(() => buildOutlineTree(outline.value));
const failedGenerations = computed(() => (workspace.value?.generations ?? [])
  .filter(generation => generation.status === "failed")
  .map(generation => ({ generation, chapter: outlineTree.value.find(entry => entry.unit.node.node_id === generation.zone_id) })));
const failedGenerationSignature = computed(() => failedGenerations.value.map(item => `${item.generation.id}:${item.generation.zone_id}:${item.generation.error}`).join("|"));
const selectedNodeId = ref("");
const selectedOutlineEntry = computed(() => outlineTree.value.find(entry => entry.unit.node.node_id === selectedNodeId.value) ?? outlineTree.value[0] ?? null);
const selectedChapterUnit = computed(() => selectedOutlineEntry.value?.unit ?? null);
const pendingRequirements = computed(() => pendingPlacementRequirements(outline.value));
const pendingGroups = computed(() => groupPendingPlacements(outline.value));
const density = ref<"comfortable" | "compact">("comfortable");
const verifiedWriteRegionCount = computed(() => chapterUnits.value.filter(unit => unit.node.writable && unit.node.write_region_id).length);
const requirementMappings = computed(() => mappingsByRequirement(outline.value));
const blockedRequirementIds = computed(() => blockingRequirementIds(exceptions.value));
/** 一个要求在本轮的草案状态：自动草案 / 待归位 / 未生成 / 被阻断。 */
function draftStateOf(requirement: Requirement): DraftState {
  return requirementDraftState({
    requirement,
    mapping: requirementMappings.value.get(requirement.requirement_id),
    blocked: blockedRequirementIds.value.has(requirement.requirement_id),
  });
}
/** 一个要求的映射状态：已映射 / 待归位 / 被归并。 */
function mappingStateOf(requirement: Requirement): string {
  return requirementMappingState(requirement, requirementMappings.value.get(requirement.requirement_id));
}
function writerRequirementStatus(requirement: Requirement): string {
  const state = draftStateOf(requirement);
  if (state === "pending_placement") return t("common.bid.response.status.independentDraft");
  if (state === "blocked") return t("common.bid.response.status.sourceNeedsCheck");
  if (state === "auto_drafted") return t("common.bid.response.status.draftReady");
  return t("common.bid.response.status.draftPending");
}
function writeRegionBlock(node: ResponseOutlineNode): number | null {
  if (!node.write_region_id) return null;
  return outline.value?.source_regions.find(region => region.region_id === node.write_region_id)?.block ?? null;
}
const materialPolicy = computed<MaterialPolicy>(() => {
  if (materialMode.value === "none") return { mode: "none", chapter_ids: [], versions: [] };
  if (materialMode.value === "auto_recommend") return { mode: "auto_recommend", chapter_ids: [], versions: [] };
  const versions: MaterialVersion[] = [];
  for (const value of materialSelection.value) {
    const [materialId, materialVersion] = value.split("::");
    const candidate = candidates.value.find(item => item.material_id === Number(materialId) && item.material_version === materialVersion);
    if (!candidate) continue;
    versions.push({ material_id: candidate.material_id, chapter_id: candidate.chapter_id, material_version: candidate.material_version });
  }
  return { mode: "operator_selected", chapter_ids: [...new Set(versions.map(item => item.chapter_id))], versions };
});
const scopePayload = computed<ScopeConfirmation | null>(() => buildScopeConfirmation(outline.value, {
  version: task.value?.version ?? 0,
  materialPolicy: materialPolicy.value,
  confirmationVersion: scopeConfirmationVersion.value,
}));
const selectedArtifact = computed(() => workspace.value?.artifacts.find(artifact => artifact.id === selectedArtifactId.value) ?? null);
const businessFormItems = computed(() => businessFormChecklist(selectedArtifact.value));
const requirementDestinations = computed(() => responseRequirementDestinations(selectedArtifact.value));
const requirementDestinationCounts = computed(() => {
  const counts = new Map<RequirementDestinationKind, number>();
  for (const item of requirementDestinations.value) counts.set(item.destination, (counts.get(item.destination) ?? 0) + 1);
  return [...counts.entries()].map(([destination, count]) => ({ destination, count }));
});
const requirementDestinationLabels: Record<RequirementDestinationKind, string> = {
  technical_response: "common.bid.response.businessForms.destinationTechnical",
  manual_fact: "common.bid.response.businessForms.destinationManualFact",
  pending_placement: "common.bid.response.businessForms.destinationPendingPlacement",
  evidence_pending: "common.bid.response.businessForms.destinationEvidencePending",
  excluded_from_scope: "common.bid.response.businessForms.destinationExcluded",
  unresolved: "common.bid.response.businessForms.destinationUnresolved",
};
const selectedSourceOverlay = computed(() => isSourceOverlay(selectedArtifact.value));
const selectedSourceOriginal = computed(() => selectedArtifact.value?.capability === "source_original");
const latestGeneratedArtifact = computed(() => preferredResponseArtifact(workspace.value?.artifacts ?? []));
const a6Outcome = computed<ReviewOutcome>(() => reviewOutcome(reviewBinding.value));
const documentPassed = computed(() => a6Outcome.value === "passed" && coverage.value.outcome === "complete");
const a6PresentationLabel = computed(() => a6Outcome.value === "passed" && coverage.value.outcome === "partial"
  ? t("common.bid.response.a6.statusSourcePartial")
  : a6OutcomeLabels.value[a6Outcome.value]);
const a6PresentationType = computed(() => a6Outcome.value === "passed" && coverage.value.outcome === "partial"
  ? "warning"
  : a6OutcomeTypes.value[a6Outcome.value]);
const outputReviewSummary = computed(() => selectedSourceOverlay.value
  ? t("common.bid.response.artifact.overlayReviewNote")
  : a6PresentationLabel.value);
const a6Findings = computed<PipelineException[]>(() => reviewBinding.value?.findings ?? []);
const exceptionItems = computed<UnifiedException[]>(() => unifiedExceptions(exceptions.value, a6Findings.value));
const exceptionGroups = computed(() => groupExceptions(exceptionItems.value));
const openExceptionCount = computed(() => exceptionItems.value.filter(item => item.status === "open").length);
const blockingExceptionCount = computed(() => exceptionItems.value.filter(item => item.blocking && item.status === "open").length);
const responseDraftNeedsReview = computed(() => selectedArtifact.value?.capability === "response_draft"
  && (selectedArtifact.value.partial
    || exceptionItems.value.some(item => item.blocking && item.status !== "resolved")
    || ["partial", "failed", "blocked"].includes(a6Outcome.value)));
const a6OutcomeLabels = computed<Record<ReviewOutcome, string>>(() => ({
  pending: t("common.bid.response.a6.statusPending"),
  partial: t("common.bid.response.a6.statusPartial"),
  blocked: t("common.bid.response.a6.statusBlocked"),
  failed: t("common.bid.response.a6.statusFailed"),
  passed: t("common.bid.response.a6.statusPassed"),
}));
const a6OutcomeTypes = computed<Record<ReviewOutcome, "primary" | "success" | "warning" | "danger" | "info">>(() => ({
  pending: "info",
  partial: "warning",
  blocked: "danger",
  failed: "danger",
  passed: "success",
}));
const draftStateLabels = computed<Record<string, string>>(() => ({
  auto_drafted: t("common.bid.response.status.autoDrafted"),
  pending_placement: t("common.bid.response.status.pendingPlacement"),
  not_drafted: t("common.bid.response.status.notDrafted"),
  blocked: t("common.bid.response.status.blocked"),
}));
const draftStateTypes = computed<Record<string, "primary" | "success" | "warning" | "danger" | "info">>(() => ({
  auto_drafted: "success",
  pending_placement: "warning",
  not_drafted: "info",
  blocked: "danger",
}));
const evidenceStateLabels = computed<Record<string, string>>(() => ({
  candidate: t("common.bid.response.status.candidate"),
  evidence_verified: t("common.bid.response.status.verified"),
  evidence_failed: t("common.bid.response.status.evidenceFailed"),
}));
const evidenceStateTypes = computed<Record<string, "primary" | "success" | "warning" | "danger" | "info">>(() => ({
  candidate: "info",
  evidence_verified: "success",
  evidence_failed: "danger",
}));
const mappingStateLabels = computed<Record<string, string>>(() => ({
  mapped: t("common.bid.response.status.mapped"),
  unplaced: t("common.bid.response.status.unplaced"),
  merged: t("common.bid.response.status.merged"),
}));
const mappingStateTypes = computed<Record<string, "primary" | "success" | "warning" | "danger" | "info">>(() => ({
  mapped: "success",
  unplaced: "warning",
  merged: "info",
}));
const nodeOriginLabels = computed<Record<string, string>>(() => ({
  user_outline: t("common.bid.response.status.userOutline"),
  procurement_specified: t("common.bid.response.status.procurementOutline"),
  model_suggested: t("common.bid.response.status.systemOutline"),
}));
const exceptionCategoryLabels = computed<Record<string, string>>(() => ({
  evidence_failed: t("common.bid.response.exceptions.kindEvidenceFailed"),
  pending_placement: t("common.bid.response.exceptions.kindPendingPlacement"),
  conflict: t("common.bid.response.exceptions.kindConflict"),
  coverage_gap: t("common.bid.response.exceptions.kindCoverageGap"),
  missing_fact: t("common.bid.response.exceptions.kindMissingFact"),
  material_issue: t("common.bid.response.exceptions.kindMaterialIssue"),
  protected_region: t("common.bid.response.exceptions.kindProtectedRegion"),
  a6_finding: t("common.bid.response.exceptions.kindA6Finding"),
}));
const exceptionStatusLabels = computed<Record<string, string>>(() => ({
  open: t("common.bid.response.exceptions.statusOpen"),
  resolved: t("common.bid.response.exceptions.statusResolved"),
  reopened: t("common.bid.response.exceptions.statusReopened"),
}));
const taskStatusMessageKeys: Record<string, string> = {
  uploaded: "common.bid.response.taskStatus.uploaded",
  analyzing: "common.bid.response.taskStatus.analyzing",
  outline_ready: "common.bid.response.taskStatus.outlineReady",
  awaiting_scope_confirmation: "common.bid.response.taskStatus.awaitingConfirmation",
  dispatching: "common.bid.response.taskStatus.drafting",
  drafting: "common.bid.response.taskStatus.drafting",
  auto_reviewing: "common.bid.response.taskStatus.checking",
  draft_ready_for_human_check: "common.bid.response.taskStatus.draftReady",
  review_running: "common.bid.response.taskStatus.checking",
  review_completed: "common.bid.response.taskStatus.checked",
  review_partial: "common.bid.response.taskStatus.partiallyChecked",
  review_failed: "common.bid.response.taskStatus.checkFailed",
  classification_queued: "common.bid.response.taskStatus.waitingToIdentify",
  classification_running: "common.bid.response.taskStatus.analyzing",
  generation_queued: "common.bid.response.taskStatus.waitingToDraft",
  generation_running: "common.bid.response.taskStatus.drafting",
  queued: "common.bid.response.taskStatus.waitingToDraft",
  running: "common.bid.response.taskStatus.drafting",
  succeeded: "common.bid.response.taskStatus.draftReady",
  failed: "common.bid.response.taskStatus.failed",
  partial: "common.bid.response.taskStatus.partiallyChecked",
  pending: "common.bid.response.taskStatus.waitingToDraft",
  drafted: "common.bid.response.taskStatus.draftReady",
};
function taskStatusLabel(status: string): string {
  return t(taskStatusMessageKeys[status] ?? "common.bid.response.taskStatus.processing");
}
const requirementCategoryMessageKeys: Record<string, string> = {
  technical: "common.bid.response.requirement.category.technical",
  technical_requirement: "common.bid.response.requirement.category.technical",
  business: "common.bid.response.requirement.category.business",
  business_requirement: "common.bid.response.requirement.category.business",
  technical_commercial: "common.bid.response.requirement.category.technicalCommercial",
  qualification: "common.bid.response.requirement.category.qualification",
  service: "common.bid.response.requirement.category.service",
  scoring: "common.bid.response.requirement.category.scoring",
  substantive: "common.bid.response.requirement.category.substantive",
  format_attachment: "common.bid.response.requirement.category.documentFormat",
  submission_material: "common.bid.response.requirement.category.submissionMaterial",
  other: "common.bid.response.requirement.category.other",
};
const responsibilityMessageKeys: Record<string, string> = {
  bidder: "common.bid.response.requirement.responsibilityLabels.bidder",
  purchaser: "common.bid.response.requirement.responsibilityLabels.purchaser",
  supplier: "common.bid.response.requirement.responsibilityLabels.supplier",
  both: "common.bid.response.requirement.responsibilityLabels.both",
};
function requirementCategoryLabel(category: string): string | null {
  const key = requirementCategoryMessageKeys[category.trim().toLowerCase()];
  if (key) return t(key);
  return /[\u3400-\u9fff]/.test(category) ? category : null;
}
function responsibilityLabel(responsibility: string): string {
  const normalized = responsibility.trim().toLowerCase();
  const key = responsibilityMessageKeys[normalized];
  if (key) return t(key);
  return /[\u3400-\u9fff]/.test(responsibility) ? responsibility : t("common.bid.response.requirement.responsibilityLabels.other");
}
function selectOutlineNode(nodeId: string) { selectedNodeId.value = nodeId; }
const outlineNextAction = computed(() => {
  if (outlineLoading.value) return { title: t("common.bid.response.next.working"), detail: t("common.bid.response.next.workingDetail"), button: "", mode: "waiting" };
  if (pending.value) return { title: t("common.bid.response.next.processing"), detail: t("common.bid.response.next.processingDetail"), button: t("common.bid.response.next.viewDraft"), mode: "output" };
  if (!outline.value) return outlineError.value
    ? { title: t("common.bid.response.next.unavailable"), detail: t("common.bid.response.next.unavailableDetail"), button: t("common.bid.response.next.retry"), mode: "retry" }
    : { title: t("common.bid.response.next.analyze"), detail: t("common.bid.response.next.analyzeDetail"), button: t("common.bid.response.next.analyzeAction"), mode: "generate" };
  if (scopeLocked.value && ["draft_ready_for_human_check", "review_completed", "review_partial"].includes(task.value?.status ?? "")) {
    return { title: t("common.bid.response.next.completed"), detail: t("common.bid.response.next.completedDetail"), button: t("common.bid.response.next.viewDraft"), mode: "output" };
  }
  if (scopeLocked.value) return { title: t("common.bid.response.next.dispatched"), detail: t("common.bid.response.next.dispatchedDetail"), button: t("common.bid.response.next.viewDraft"), mode: "output" };
  return { title: t("common.bid.response.next.scopeReady"), detail: t("common.bid.response.next.scopeReadyDetail"), button: t("common.bid.response.next.reviewScope"), mode: "focus-scope" };
});

let active = false;
let epoch = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
let deadline = 0;
let cursor = 0;
let loadSequence = 0;
let outlineSequence = 0;
let eventSequence = 0;
let currentTaskId = taskId.value;
let uploadFile: File | undefined;
let uploadKey = "";
let scrolledFailureSignature = "";
const failedSummaryRefs = new Map<string, HTMLElement>();
const key = () => crypto.randomUUID();
function localGet(): string { try { return localStorage.getItem(storageKey.value) ?? ""; } catch { return ""; } }
function remember(id: string) {
  try { if (id) localStorage.setItem(storageKey.value, id); else localStorage.removeItem(storageKey.value); }
  catch { notice.value = t("common.bid.response.header.storageUnavailable"); }
}
const backendErrorMessageKeys: Record<string, string> = {
  "Plan model request timed out": "common.bid.response.common.errors.modelTimeout",
  "Plan model request failed": "common.bid.response.common.errors.modelFailed",
  "Concurrent or duplicate response resource; reload workspace": "common.bid.response.common.errors.refreshTask",
  "Only DOCX sources are supported": "common.bid.response.common.errors.docxOnly",
  "Empty or oversized source": "common.bid.response.common.errors.fileSize",
  "No A6 review exists for this revision": "common.bid.response.common.errors.noReview",
  "Response task not found": "common.bid.response.common.errors.taskNotFound",
  "Stale task version": "common.bid.response.common.errors.staleTask",
  "Concurrent task mutation; reload workspace": "common.bid.response.common.errors.refreshTask",
  "Request key belongs to a task created under a previous M3 contract": "common.bid.response.common.errors.newTaskRequired",
  "This task does not belong to the redesigned response pipeline": "common.bid.response.common.errors.newTaskRequired",
  "Task version changed. Refresh before generating a plan.": "common.bid.response.common.errors.staleTask",
  "Task version changed while classification was running": "common.bid.response.common.errors.staleTask",
  "Task version changed before classification dispatch": "common.bid.response.common.errors.staleTask",
  "Task version changed before coverage reconciliation": "common.bid.response.common.errors.staleTask",
  "Artifact not found": "common.bid.response.common.errors.draftNotFound",
  "Exception not found": "common.bid.response.common.errors.itemNotFound",
  "This exception is already resolved": "common.bid.response.common.errors.itemAlreadyHandled",
  "Only a resolved exception can be reopened": "common.bid.response.common.errors.itemCannotReopen",
  "This exception is informational and does not require human disposition": "common.bid.response.common.errors.itemNoAction",
  "Revision finding not found": "common.bid.response.common.errors.itemNotFound",
  "This task has no outline yet": "common.bid.response.common.errors.noOutline",
  "The outline of this task belongs to another source": "common.bid.response.common.errors.outlineSourceChanged",
  "The scope of this task is already confirmed; it cannot be recognised again": "common.bid.response.common.errors.alreadyConfirmed",
  "This task already has a confirmed scope": "common.bid.response.common.errors.alreadyConfirmed",
  "Selected material version is stale or is not an available technical candidate": "common.bid.response.common.errors.materialUnavailable",
  "Duplicate material approval": "common.bid.response.common.errors.materialAlreadySelected",
  "Material or obligation outside permitted task scope": "common.bid.response.common.errors.materialUnavailable",
  "This material version is already approved": "common.bid.response.common.errors.materialAlreadySelected",
  "A scope must dispatch at least one target node and requirement mapping": "common.bid.response.common.errors.scopeEmpty",
  "A scope must dispatch at least one requirement mapping": "common.bid.response.common.errors.scopeEmpty",
  "Duplicate target node in the confirmed scope": "common.bid.response.common.errors.scopeDuplicates",
  "Duplicate requirement mapping in the confirmed scope": "common.bid.response.common.errors.scopeDuplicates",
  "Confirmed target node is not part of this outline": "common.bid.response.common.errors.scopeOutdated",
  "Confirmed target node is not writable": "common.bid.response.common.errors.scopeNotWritable",
  "Writable response chapters require a verified technical_writable region": "common.bid.response.common.errors.scopeNotWritable",
  "Confirmed requirement mapping is not part of this outline": "common.bid.response.common.errors.scopeOutdated",
  "Confirmed scope does not include the mapping target node": "common.bid.response.common.errors.scopeOutdated",
  "Pending-placement mappings require a separate non-writable draft node": "common.bid.response.common.errors.scopeOutdated",
  "A verified mapping must target a writable response chapter": "common.bid.response.common.errors.scopeNotWritable",
  "Confirmed mapping refers to an unknown requirement": "common.bid.response.common.errors.scopeOutdated",
  "Only a requirement with verified evidence can be dispatched": "common.bid.response.common.errors.scopeEvidenceNotReady",
  "The confirmed range does not cover the evidence of the dispatched requirements": "common.bid.response.common.errors.scopeEvidenceNotReady",
  "The confirmed range names a block that was never analyzed": "common.bid.response.common.errors.scopeEvidenceNotReady",
  "A dispatched block cannot also be excluded": "common.bid.response.common.errors.scopeSelectionConflict",
  "Two response chapters cannot write into the same source region": "common.bid.response.common.errors.scopeWriteConflict",
  "Scope belongs to another task or owner": "common.bid.response.common.errors.scopeOutdated",
  "Scope source hash does not match the current original": "common.bid.response.common.errors.scopeOutdated",
  "Scope hash mismatch": "common.bid.response.common.errors.scopeOutdated",
  "Review requires a validated task-owned artifact revision": "common.bid.response.common.errors.draftNotReady",
  "Review has no scope": "common.bid.response.common.errors.scopeOutdated",
  "Review scope hash mismatch": "common.bid.response.common.errors.scopeOutdated",
  "Review has no outline": "common.bid.response.common.errors.noOutline",
  "Review artifact missing": "common.bid.response.common.errors.draftNotFound",
  "Review artifact hash mismatch": "common.bid.response.common.errors.draftChanged",
};
function message(caught: unknown): string {
  if (!(caught instanceof Error)) return t("common.bid.response.common.requestFailed");
  const raw = caught.message.trim();
  const key = backendErrorMessageKeys[raw];
  if (key) return t(key);
  if (/[A-Za-z]/.test(raw)) return t("common.bid.response.common.errors.serverError");
  return raw || t("common.bid.response.common.requestFailed");
}
function stopPolling() { if (timer) clearTimeout(timer); timer = undefined; }
function taskFileLabel(filename: string): string {
  const stem = filename.replace(/\.docx$/i, "").replace(/\s+/g, " ").trim();
  return stem.length > 36 ? `${stem.slice(0, 36)}…` : stem;
}
function taskLabel(item: ResponseTaskSummary): string {
  const created = formatDateTime(item.created_time, "-").slice(0, 16);
  return `${taskFileLabel(item.filename)}｜${created}`;
}
async function loadTaskOptions() {
  if (!active) return;
  taskOptionsLoading.value = true;
  taskOptionsError.value = false;
  try {
    const response = await API.listTasks();
    if (active) taskOptions.value = response.data.data.items;
  } catch {
    if (active) {
      taskOptionsError.value = true;
      notice.value = t("common.bid.response.header.taskListUnavailable");
    }
  } finally {
    taskOptionsLoading.value = false;
  }
}
function selectTask(id: string | undefined) {
  if (!id) {
    selectedTaskId.value = taskId.value;
    return;
  }
  if (id === taskId.value) return;
  void switchTask(id);
}
function schedule() {
  stopPolling();
  if (!active || !taskId.value || !pending.value || busy.value) return;
  if (Date.now() >= deadline) { pollExpired.value = true; return; }
  timer = setTimeout(() => { void poll(); }, 3000);
}
async function poll() {
  const id = taskId.value, token = epoch;
  try {
    const [progress] = await Promise.all([API.progress(id), readEvents(id, token)]);
    if (!active || token !== epoch || id !== taskId.value || busy.value) return;
    if (progress.data.data.version !== task.value?.version || progress.data.data.status !== task.value?.status || progress.data.data.event_sequence !== task.value?.event_sequence) await load(id, token);
    schedule();
  } catch (caught) { if (active && token === epoch) { error.value = message(caught); pollExpired.value = true; stopPolling(); } }
}
function syncDrafts(data: Workspace) {
  for (const fill of data.fills) fillDrafts[fill.id] ??= { value: "", basis: "" };
  const generated = preferredResponseArtifact(data.artifacts);
  const selected = data.artifacts.find(artifact => artifact.id === selectedArtifactId.value);
  if (!selected || generated && !hasGeneratedContent(selected)) selectedArtifactId.value = generated?.id ?? [...data.artifacts].sort((left, right) => right.revision - left.revision)[0]?.id ?? "";
}
function fillEdit(fill: ResponseFill) { return fillDrafts[fill.id] ??= { value: "", basis: "" }; }
function exceptionEdit(item: UnifiedException) { return exceptionDrafts[item.key] ??= { disposition: "resolved", basis: "" }; }
async function load(id = taskId.value, token = epoch) {
  if (!id || !active || token !== epoch || id !== taskId.value) return;
  const sequence = ++loadSequence;
  loading.value = true;
  try {
    const [response] = await Promise.all([API.workspace(id), loadOutline(id, token)]);
    if (!active || token !== epoch || id !== taskId.value || sequence !== loadSequence) return;
    const firstLoad = !workspace.value;
    workspace.value = response.data.data;
    syncDrafts(response.data.data);
    await syncReview(id, token);
    if (firstLoad) step.value = scopeConfirmed(workspace.value.task.status) || workspace.value.generations.length > 0 ? 2 : 1;
    error.value = "";
  } finally { if (token === epoch && sequence === loadSequence) loading.value = false; }
}
async function readEvents(id = taskId.value, token = epoch) {
  if (!id || !active || token !== epoch || id !== taskId.value) return;
  const sequence = ++eventSequence;
  const response = await API.events(id, cursor);
  if (!active || token !== epoch || id !== taskId.value || sequence !== eventSequence) return;
  const incoming = response.data.data.items;
  events.value = [...events.value, ...incoming.filter(item => item.sequence > cursor)].slice(-100);
  for (const event of incoming) cursor = Math.max(cursor, event.sequence);
}
async function refresh() {
  if (busy.value || outlineLoading.value) return;
  deadline = Date.now() + 10 * 60 * 1000; pollExpired.value = false;
  const id = taskId.value, token = epoch;
  try { await load(id, token); await readEvents(id, token); schedule(); } catch (caught) { if (token === epoch) error.value = message(caught); }
}
async function switchTask(id: string) {
  if (locked.value) return;
  if (userOutline.value.trim() || Object.values(fillDrafts).some(fill => fill.value || fill.basis) || Object.values(exceptionDrafts).some(item => item.basis)) {
    try { await ElMessageBox.confirm(t("common.bid.response.common.switchConfirm"), t("common.bid.response.common.switchTitle"), { type: "warning" }); }
    catch { selectedTaskId.value = taskId.value; return; }
  }
  selectedTaskId.value = id.trim();
  remember(id.trim());
  await router.replace({ query: { ...route.query, task: id.trim() || undefined } });
}
async function changeTask() {
  stopPolling(); epoch++;
  workspace.value = null; outline.value = null; outlineError.value = ""; outlineLoading.value = false; outlineSequence++;
  userOutline.value = ""; events.value = []; cursor = 0;
  candidates.value = []; candidateLoaded.value = false; selectedArtifactId.value = ""; reviewBinding.value = null; reviewError.value = "";
  materialMode.value = "auto_recommend"; materialSelection.value = []; scopeConfirmationVersion.value = 1;
  for (const record of [fillDrafts, exceptionDrafts]) for (const id of Object.keys(record)) delete record[id];
  sourceStart.value = 1; step.value = 0; error.value = ""; notice.value = "";
  closeSource(); loading.value = false; selectedNodeId.value = "";
  scrolledFailureSignature = ""; failedSummaryRefs.clear();
  selectedTaskId.value = taskId.value;
  if (taskId.value) remember(taskId.value);
  if (active) await refresh();
}
async function mutate<T>(action: (id: string, version: number) => Promise<T>, after?: () => void, reload = true): Promise<T | null> {
  if (!task.value || locked.value) return null;
  const id = taskId.value, token = epoch, version = task.value.version;
  busy.value = true; stopPolling(); error.value = ""; notice.value = ""; loadSequence++;
  try {
    const result = await action(id, version);
    if (!active || token !== epoch || id !== taskId.value) return null;
    if (reload) { await load(id, token); await readEvents(id, token); }
    if (!active || token !== epoch || id !== taskId.value) return null;
    after?.(); return result;
  } catch (caught) { if (token === epoch) error.value = `${message(caught)} ${t("common.bid.response.common.refreshHint")}`; return null; }
  finally { busy.value = false; schedule(); }
}
async function upload(event: Event) {
  const input = event.target;
  if (!(input instanceof HTMLInputElement)) return;
  const file = input.files?.[0];
  if (!file || locked.value) return;
  if (!file.name.toLowerCase().endsWith(".docx") || !file.size) { error.value = t("common.bid.response.upload.invalid"); input.value = ""; return; }
  if (file !== uploadFile && !(uploadFile && file.name === uploadFile.name && file.size === uploadFile.size && file.lastModified === uploadFile.lastModified)) { uploadFile = file; uploadKey = key(); }
  busy.value = true; error.value = "";
  try {
    const response = await API.createTask(file, uploadKey);
    remember(response.data.data.id); busy.value = false;
    selectedTaskId.value = response.data.data.id;
    await router.replace({ query: { ...route.query, task: response.data.data.id } });
    await loadTaskOptions();
    uploadFile = undefined; uploadKey = "";
  } catch (caught) { error.value = message(caught); }
  finally { busy.value = false; input.value = ""; }
}
async function loadOutline(id = taskId.value, token = epoch) {
  const sequence = ++outlineSequence; outlineLoading.value = true; outlineError.value = "";
  try {
    const [response, exceptionResponse] = await Promise.all([API.readOutline(id), API.readExceptions(id)]);
    if (!active || token !== epoch || id !== taskId.value || sequence !== outlineSequence) return;
    outline.value = response.data.data.outline;
    exceptions.value = exceptionResponse.data.data.items;
  } catch (caught) {
    if (active && token === epoch && id === taskId.value && sequence === outlineSequence) { outline.value = null; exceptions.value = []; outlineError.value = message(caught); }
  } finally { if (token === epoch && sequence === outlineSequence) outlineLoading.value = false; }
}
async function createOutline() {
  if (!task.value || locked.value || pending.value || scopeLocked.value) return;
  const id = taskId.value, token = epoch, sequence = ++outlineSequence;
  outlineLoading.value = true; outlineError.value = "";
  try {
    const response = await API.createOutline(id, { version: task.value.version, user_outline: userOutline.value.trim() || null });
    if (!active || token !== epoch || id !== taskId.value || sequence !== outlineSequence) return;
    outline.value = response.data.data.outline;
    exceptions.value = response.data.data.outline?.exceptions ?? [];
    if (workspace.value) {
      workspace.value.task.version = response.data.data.version;
      workspace.value.task.status = "awaiting_scope_confirmation";
    }
    scopeConfirmationVersion.value += 1;
    step.value = 1;
  } catch (caught) { if (token === epoch && id === taskId.value) outlineError.value = message(caught); }
  finally { if (token === epoch && sequence === outlineSequence) outlineLoading.value = false; }
}
async function confirmScope() {
  const payload = scopePayload.value;
  if (!payload || !task.value || locked.value || pending.value || scopeLocked.value) return;
  const confirmed = await ElMessageBox.confirm(
    t("common.bid.response.scope.confirmDialog", {
      nodes: payload.outline_node_ids.length,
      requirements: payload.mapping_ids.length,
      pending: pendingRequirements.value.length,
    }),
    t("common.bid.response.scope.confirmDialogTitle"),
    { type: "warning" },
  ).catch(() => null);
  if (!confirmed) return;
  const result = await mutate((id, version) => API.confirmScope(id, { ...payload, version }));
  if (result) { step.value = 2; }
}
async function fetchCandidates() {
  if (locked.value) return;
  const id = taskId.value, token = epoch; busy.value = true;
  try {
    const response = await API.materialCandidates(id);
    if (active && token === epoch && id === taskId.value) { candidates.value = response.data.data.items; candidateLoaded.value = true; }
  } catch (caught) { if (token === epoch) error.value = message(caught); }
  finally { busy.value = false; }
}
function materialOptionValue(candidate: MaterialCandidate): string { return `${candidate.material_id}::${candidate.material_version}`; }
function hasGeneratedContent(artifact: Artifact): boolean { return [artifact.manifest.generated_sections, artifact.manifest.generation_ids].some(value => Array.isArray(value) && value.length > 0); }
function artifactContentLabel(artifact: Artifact): string {
  if (artifact.capability === "response_draft") {
    return t("common.bid.response.artifact.responseDraft");
  }
  if (artifact.capability === "source_original") return t("common.bid.response.artifact.sourceOriginal");
  if (isSourceOverlay(artifact)) return t("common.bid.response.artifact.sourceOverlay");
  if (artifact.content_hash === task.value?.source_hash) return t("common.bid.response.artifact.frozenOriginal");
  return hasGeneratedContent(artifact) ? t("common.bid.response.artifact.technicalDraft") : t("common.bid.response.artifact.editedBase");
}
function isSourceOverlay(artifact: Artifact | null | undefined): boolean {
  return artifact?.capability === "fillable_word" && artifact.manifest.source_overlay === true;
}
function openLatestGeneratedArtifact() { if (latestGeneratedArtifact.value) selectedArtifactId.value = latestGeneratedArtifact.value.id; }
function blockContent(block: number): string { return workspace.value?.source.blocks.find(item => item.index === block)?.text ?? ""; }
function validRef(ref: SourceRef): boolean {
  const content = blockContent(ref.block);
  if (!content) return false;
  if (ref.source_hash !== task.value?.source_hash) return false;
  return sliceByCodePoints(content, ref.start, ref.end) === ref.quote;
}
async function syncReview(id = taskId.value, token = epoch, manual = false) {
  const artifact = selectedArtifact.value;
  reviewBinding.value = null;
  if (!manual) reviewError.value = "";
  if (!artifact || artifact.capability !== "response_draft" || !active || token !== epoch || id !== taskId.value) return;
  try {
    const response = await API.review(id, artifact.revision);
    if (!active || token !== epoch || id !== taskId.value) return;
    const review = response.data.data.review;
    if (review.artifact_id !== artifact.id || review.artifact_hash !== artifact.content_hash) { reviewError.value = t("common.bid.response.a6.hashMismatch"); return; }
    reviewBinding.value = review;
  } catch (caught) {
    if (token === epoch && id === taskId.value && (caught as { code?: number }).code !== 404) {
      reviewError.value = message(caught);
    }
  }
}
async function runReview() {
  const artifact = selectedArtifact.value;
  if (!artifact || artifact.capability !== "response_draft" || pending.value) return;
  await mutate((id, version) => API.runReview(id, { version, artifact_id: artifact.id, revision: artifact.revision, artifact_hash: artifact.content_hash }));
  await syncReview();
}
async function disposeException(item: UnifiedException) {
  const draft = exceptionEdit(item);
  if (!draft.basis.trim()) return;
  const exception = item.exception;
  if (item.origin === "a6") {
    const review = reviewBinding.value;
    if (!review) return;
    await mutate((id, version) => API.disposeFinding(id, review.revision, exception.exception_id, { version, disposition: draft.disposition, disposition_basis: draft.basis }), () => { delete exceptionDrafts[item.key]; });
    await syncReview();
    return;
  }
  await mutate((id, version) => API.disposeException(id, exception.exception_id, { version, disposition: draft.disposition, disposition_basis: draft.basis }), () => { delete exceptionDrafts[item.key]; });
}
function needsDecision(item: UnifiedException): boolean {
  return requiresHumanAction(item);
}
function groupNeedsDecision(items: UnifiedException[]): boolean { return items.some(needsDecision); }
function downloadable(artifact: Artifact): boolean {
  if (!artifact.validated) return false;
  if (artifact.capability === "response_draft") return true;
  if (artifact.capability === "source_original") return true;
  if (artifact.capability === "fillable_word") return true;
  if (artifact.capability !== "layout") return false;
  if (!reviewBinding.value || reviewBinding.value.artifact_id !== artifact.id) return false;
  return documentPassed.value;
}
async function downloadArtifact() {
  const artifact = selectedArtifact.value, id = taskId.value, token = epoch;
  if (!artifact || locked.value || !downloadable(artifact)) return;
  busy.value = true;
  try {
    const response = await API.download(id, artifact.revision, artifact.file_id);
    if (!active || token !== epoch || id !== taskId.value) return;
    if (!(response.data instanceof Blob) || !response.data.size || response.data.type.includes("json")) throw new Error(t("common.bid.response.artifact.invalidDownload"));
    const url = URL.createObjectURL(response.data), link = document.createElement("a");
    link.href = url; link.download = `response-${artifact.revision}-${artifact.file_id}.docx`;
    document.body.appendChild(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 0);
  } catch (caught) { if (token === epoch) error.value = message(caught); }
  finally { busy.value = false; }
}
async function removeTask() {
  const current = task.value;
  if (!current) return;
  try { await ElMessageBox.prompt(t("common.bid.response.common.deletePrompt", { filename: current.filename }), t("common.bid.response.common.deleteTitle"), { type: "warning", inputValidator: value => value === current.filename || t("common.bid.response.common.deleteMismatch") }); } catch { return; }
  await mutate((id, version) => API.remove(id, { version }), () => {
    remember("");
    selectedTaskId.value = "";
    void router.replace({ query: { ...route.query, task: undefined } });
    void loadTaskOptions();
  }, false);
}
function revealSource(block: number) {
  const pane = sourcePane.value; if (!pane) return;
  const target = block ? pane.querySelector<HTMLElement>(`#m3-source-${block}`) : null;
  if (!target) { pane.scrollTop = 0; return; }
  pane.scrollTop = Math.max(0, pane.scrollTop + target.getBoundingClientRect().top - pane.getBoundingClientRect().top - 12);
  target.focus({ preventScroll: true });
}
function viewWholeSource() { sourceStart.value = 1; Object.assign(sourceView, { mode: "all", anchor: 0 }); sourceDialogVisible.value = true; }
function closeSource() { sourceDialogVisible.value = false; Object.assign(sourceView, { mode: "closed", anchor: 0 }); }
function jumpSource(block: number) { Object.assign(sourceView, { mode: "block", anchor: block }); sourceDialogVisible.value = true; }
function turnSourcePage(direction: -1 | 1) {
  const block = readableSourceBlocks.value[Math.max(0, sourceWindowOffset.value + direction * 20)];
  if (block) sourceStart.value = block.index;
}
function stepKey(event: KeyboardEvent, index: number) {
  const count = steps.value.length;
  const next = event.key === "ArrowRight" ? (index + 1) % count : event.key === "ArrowLeft" ? (index + count - 1) % count : event.key === "Home" ? 0 : event.key === "End" ? count - 1 : -1;
  if (next < 0 || (!task.value && next > 0)) return;
  event.preventDefault(); step.value = next; void nextTick(() => document.getElementById(`m3-tab-${next}`)?.focus());
}
function focusElement(selector: string) {
  void nextTick(() => {
    const target = document.querySelector<HTMLElement>(selector);
    if (!target) return;
    if (typeof target.scrollIntoView === "function") target.scrollIntoView({ behavior: "smooth", block: "center" });
    target.focus({ preventScroll: true });
  });
}
function runNextAction() {
  switch (outlineNextAction.value.mode) {
    case "generate": void createOutline(); break;
    case "retry": void loadOutline(); break;
    case "output": step.value = 2; focusElement("#m3-tab-2"); break;
    case "focus-scope": focusElement("#m3-scope-card"); break;
  }
}
function generationChapter(generation: Generation): { number: string; title: string } {
  const entry = outlineTree.value.find(item => item.unit.node.node_id === generation.zone_id);
  return { number: entry?.number ?? "", title: entry?.unit.node.title ?? t("common.bid.response.draft.unknownChapter") };
}
const generationFailureMessageKeys: Record<string, string> = {
  structured_response_invalid: "common.bid.response.draft.failureStructured",
  "all requirements remain uncovered": "common.bid.response.draft.failureOutOfChapter",
  foreign_only: "common.bid.response.draft.failureOutOfChapter",
  mixed_only: "common.bid.response.draft.failureOutOfChapter",
};
function generationFailureReason(generation: Generation): string {
  const raw = generation.error.trim();
  const key = Object.entries(generationFailureMessageKeys).find(([code]) => raw === code || raw.includes(code))?.[1];
  return t(key ?? "common.bid.response.draft.failureGeneric");
}
function requirementDestinationReason(item: RequirementDestinationItem): string {
  if (item.reason === "not_in_confirmed_scope") return t("common.bid.response.businessForms.reasonExcluded");
  if (item.reason === "evidence_not_verified") return t("common.bid.response.businessForms.reasonEvidence");
  if (item.reason === "no_valid_target_mapping") return t("common.bid.response.businessForms.reasonNoMapping");
  return "";
}
function setFailedSummaryRef(id: string, element: unknown) {
  if (element instanceof HTMLElement) failedSummaryRefs.set(id, element);
  else failedSummaryRefs.delete(id);
}
function scrollToFirstFailure() {
  if (!failedGenerationSignature.value || pending.value || step.value !== 2 || failedGenerationSignature.value === scrolledFailureSignature) return;
  scrolledFailureSignature = failedGenerationSignature.value;
  void nextTick(() => failedSummaryRefs.get(failedGenerations.value[0]?.generation.id ?? "")?.scrollIntoView({ behavior: "smooth", block: "center" }));
}
const sourceKindMessageKeys: Record<string, string> = {
  paragraph: "common.bid.response.source.kindParagraph",
  table: "common.bid.response.source.kindTable",
};
function coverageRow(entry: CoverageEntry): string {
  const kind = t(sourceKindMessageKeys[entry.kind] ?? "common.bid.response.source.kindOther");
  const reason = coverageReasonLabel(entry.reason);
  return `${t("common.bid.response.source.blockLabel", { block: entry.block })} · ${kind}${reason ? ` · ${reason}` : ""}`;
}
const fillStatusMessageKeys: Record<string, string> = {
  manual_fill: "common.bid.response.fill.statusManual",
  confirmed: "common.bid.response.fill.statusComplete",
  filled: "common.bid.response.fill.statusComplete",
  pending: "common.bid.response.fill.statusPending",
};
function fillStatusLabel(status: string): string {
  return t(fillStatusMessageKeys[status] ?? "common.bid.response.status.otherState");
}
function fillValueLabel(value: unknown): string {
  if (value === null || value === undefined || value === "") return t("common.bid.response.fill.noValue");
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
  return t("common.bid.response.fill.complexValue");
}
const coverageReasonMessageKeys: Record<string, string> = {
  model_batch_failed: "common.bid.response.coverage.reasonBatchFailed",
  input_budget_exceeded: "common.bid.response.coverage.reasonTooMuchContent",
  technical_response_output_placeholder: "common.bid.response.coverage.reasonReservedResponseSpace",
  no_readable_content: "common.bid.response.coverage.reasonUnreadable",
  heading_context_only: "common.bid.response.coverage.reasonHeadingContext",
};
function coverageReasonLabel(reason: string): string {
  if (!reason) return "";
  if (/[\u3400-\u9fff]/.test(reason)) return reason;
  return t(coverageReasonMessageKeys[reason] ?? "common.bid.response.coverage.reasonOther");
}
const exceptionReasonMessageKeys: Record<string, string> = {
  evidence_failed: "common.bid.response.exceptions.reasonEvidenceFailed",
  pending_placement: "common.bid.response.exceptions.reasonPendingPlacement",
  conflict: "common.bid.response.exceptions.reasonConflict",
  coverage_gap: "common.bid.response.exceptions.reasonCoverageGap",
  missing_fact: "common.bid.response.exceptions.reasonMissingFact",
  material_issue: "common.bid.response.exceptions.reasonMaterialIssue",
  protected_region: "common.bid.response.exceptions.reasonProtectedRegion",
  a6_finding: "common.bid.response.exceptions.reasonReviewFinding",
};
const exceptionActionMessageKeys: Record<string, string> = {
  evidence_failed: "common.bid.response.exceptions.actionEvidenceFailed",
  pending_placement: "common.bid.response.exceptions.actionPendingPlacement",
  conflict: "common.bid.response.exceptions.actionConflict",
  coverage_gap: "common.bid.response.exceptions.actionCoverageGap",
  missing_fact: "common.bid.response.exceptions.actionMissingFact",
  material_issue: "common.bid.response.exceptions.actionMaterialIssue",
  protected_region: "common.bid.response.exceptions.actionProtectedRegion",
  a6_finding: "common.bid.response.exceptions.actionReviewFinding",
};
function exceptionReasonLabel(exception: PipelineException): string {
  const reason = exception.reason.replace(/^\[[a-z0-9_]+\]\s*/i, "").trim();
  if (/[\u3400-\u9fff]/.test(reason)) return reason;
  return t(exceptionReasonMessageKeys[exception.category] ?? "common.bid.response.exceptions.reasonOther");
}
function exceptionActionLabel(exception: PipelineException): string {
  const action = exception.suggested_action.trim();
  if (/[\u3400-\u9fff]/.test(action)) return action;
  return t(exceptionActionMessageKeys[exception.category] ?? "common.bid.response.exceptions.actionOther");
}
function activate() { if (active) return; active = true; void refresh(); void loadTaskOptions(); }
function deactivate() { active = false; epoch++; stopPolling(); loading.value = false; outlineLoading.value = false; closeSource(); }
watch(() => [route.path, taskId.value], () => { if (route.path !== "/bid/response" || taskId.value === currentTaskId) return; currentTaskId = taskId.value; void changeTask(); });
watch(selectedArtifactId, () => { if (active) void syncReview(); });
watch([failedGenerationSignature, pending, step], () => { scrollToFirstFailure(); });
watch(outlineTree, entries => {
  if (!entries.some(entry => entry.unit.node.node_id === selectedNodeId.value)) selectedNodeId.value = entries[0]?.unit.node.node_id ?? "";
}, { immediate: true });
onMounted(() => { const saved = localGet(); if (taskId.value) remember(taskId.value); else if (saved) void router.replace({ query: { ...route.query, task: saved } }); selectedTaskId.value = taskId.value || saved; activate(); });
onActivated(activate); onDeactivated(deactivate); onUnmounted(deactivate);
</script>

<template>
  <main class="bid-response fa-full-height" :class="`density-${density}`" :aria-busy="longRunning">
    <div v-if="longRunning" class="running-overlay" role="status" aria-live="polite">
      <div class="running-overlay-card">
        <span class="running-eyebrow">{{ t("common.bid.response.overlay.eyebrow") }}</span>
        <span class="running-spinner" aria-hidden="true"></span>
        <strong>{{ outlineLoading ? t("common.bid.response.overlay.analyzing") : pending ? t("common.bid.response.overlay.drafting") : t("common.bid.response.overlay.working") }}</strong>
        <p>{{ outlineLoading ? t("common.bid.response.outline.loading") : t("common.bid.response.next.processingDetail") }}</p>
        <div class="running-steps" aria-hidden="true">
          <span :class="{ active: outlineLoading }">{{ t("common.bid.response.overlay.stepRead") }}</span>
          <span :class="{ active: pending }">{{ t("common.bid.response.overlay.stepDraft") }}</span>
          <span :class="{ active: !outlineLoading && !pending }">{{ t("common.bid.response.overlay.stepCheck") }}</span>
        </div>
        <div v-if="pending && draftProgress.total" class="overlay-progress">
          <div class="overlay-progress-bar"><span :style="{ width: `${Math.round((draftProgress.done / draftProgress.total) * 100)}%` }"></span></div>
          <small>{{ t("common.bid.response.draft.progress", { done: draftProgress.done, total: draftProgress.total }) }}</small>
        </div>
      </div>
    </div>
    <header class="workbench-header">
      <div class="workbench-heading">
        <h1>{{ t("common.bid.response.title") }}</h1>
        <div v-if="task" class="task-meta">
          <strong :title="task.filename">{{ task.filename }}</strong>
          <details class="header-details">
            <summary>{{ t("common.bid.response.header.technicalDetails") }}</summary>
            <div class="header-popover">
              <p>{{ taskStatusLabel(task.status) }} · {{ t("common.bid.response.header.taskVersion", { version: task.version }) }}</p>
              <p>{{ task.id }}</p>
              <p>SHA-256 {{ task.source_hash }}</p>
            </div>
          </details>
        </div>
      </div>
      <div class="actions header-actions">
        <fieldset class="density-control">
          <legend>{{ t("common.bid.response.density.label") }}</legend>
          <button type="button" :aria-pressed="density === 'compact'" @click="density = 'compact'">{{ t("common.bid.response.density.compact") }}</button>
          <button type="button" :aria-pressed="density === 'comfortable'" @click="density = 'comfortable'">{{ t("common.bid.response.density.comfortable") }}</button>
        </fieldset>
        <ElButton size="small" :disabled="locked" @click="switchTask('')">{{ t("common.bid.response.header.newTask") }}</ElButton>
        <ElButton size="small" :disabled="locked || !taskId" :loading="loading" @click="refresh">{{ t("common.bid.response.header.refresh") }}</ElButton>
        <details class="header-details">
          <summary>{{ t("common.bid.response.header.restoreTask") }}</summary>
          <div class="task-locator header-popover">
            <label for="m3-task-selector">{{ t("common.bid.response.header.restoreTaskLabel") }}</label>
            <ElSelect
              id="m3-task-selector"
              v-model="selectedTaskId"
              filterable
              :loading="taskOptionsLoading"
              :disabled="locked"
              :placeholder="t('common.bid.response.header.restoreTaskPlaceholder')"
              :aria-label="t('common.bid.response.header.restoreTaskLabel')"
              @change="selectTask"
            >
              <ElOption v-for="item in taskOptions" :key="item.id" :value="item.id" :label="taskLabel(item)" />
            </ElSelect>
            <p v-if="taskOptionsError" class="help">{{ t("common.bid.response.header.taskListUnavailable") }}</p>
            <p v-else-if="!taskOptionsLoading && !taskOptions.length" class="help">{{ t("common.bid.response.header.noTasksToOpen") }}</p>
          </div>
        </details>
        <ElButton v-if="task" size="small" type="danger" plain :disabled="locked" @click="removeTask">{{ t("common.bid.response.header.deletePermanently") }}</ElButton>
      </div>
    </header>
    <p v-if="error" class="notice danger" role="alert">{{ error }}</p>
    <p v-if="notice" class="notice" role="status">{{ notice }}</p>
    <p v-if="pollExpired" class="notice" role="status">{{ t("common.bid.response.header.pollingPaused") }}</p>
    <nav class="steps" role="tablist" :aria-label="t('common.bid.response.steps.label')">
      <button
        v-for="(label, index) in steps"
        :id="`m3-tab-${index}`"
        :key="label"
        role="tab"
        type="button"
        :disabled="!task && index > 0"
        :aria-selected="step === index"
        :aria-controls="`m3-panel-${index}`"
        :tabindex="step === index ? 0 : -1"
        :class="{ selected: step === index }"
        @click="step = index"
        @keydown="stepKey($event, index)"
      >
        <span>{{ String(index + 1).padStart(2, "0") }}</span>{{ label }}
      </button>
    </nav>

    <section v-show="step === 0" id="m3-panel-0" role="tabpanel" aria-labelledby="m3-tab-0" class="panel">
      <h2>{{ steps[0] }}</h2>
      <FaEmptyState
        v-if="!taskId"
        icon="ri:file-word-line"
        :title="t('common.bid.response.upload.title')"
        :description="t('common.bid.response.upload.description')"
      >
        <ElButton type="primary" :loading="busy" @click="fileInput?.click()">{{ t("common.bid.response.upload.action") }}</ElButton>
        <input ref="fileInput" class="file-input" type="file" accept=".docx" :disabled="busy" :aria-label="t('common.bid.response.upload.ariaLabel')" @change="upload" />
      </FaEmptyState>
      <template v-else-if="workspace">
        <div class="actions">
          <p class="help">{{ t("common.bid.response.source.description") }}</p>
          <ElButton type="primary" @click="viewWholeSource">{{ t("common.bid.response.source.view") }}</ElButton>
        </div>
        <section class="source-entry" :aria-label="t('common.bid.response.source.title')">
          <header class="pane-head"><h3>{{ t("common.bid.response.source.title") }}</h3></header>
          <div class="source-entry-body">
            <p>{{ t("common.bid.response.source.readableCount", { count: readableSourceBlocks.length }) }}</p>
            <ElButton type="primary" @click="viewWholeSource">{{ t("common.bid.response.source.view") }}</ElButton>
          </div>
        </section>
        <section v-if="workspace.zones.length" class="record zones-panel">
          <h3>{{ t("common.bid.response.source.zonesTitle") }}</h3>
          <p class="help">{{ t("common.bid.response.source.zonesHint") }}</p>
          <article v-for="zone in workspace.zones" :key="zone.id" class="record">
            <FaStatusTag :label="zoneLabels[zone.kind]" :type="zoneStatusColors[zone.kind]" size="small" />
            <p>{{ t("common.bid.response.source.zoneItemRange", { from: zone.source_start, to: zone.source_end }) }}</p>
          </article>
        </section>
      </template>
      <FaEmptyState v-else :title="t('common.bid.response.source.notLoaded')" />
    </section>

    <section v-show="step === 1" id="m3-panel-1" role="tabpanel" aria-labelledby="m3-tab-1" class="panel plan-panel" :aria-busy="outlineLoading">
      <header class="plan-heading">
        <div>
          <h2>{{ steps[1] }}</h2>
          <p class="help">{{ t("common.bid.response.outline.description") }}</p>
        </div>
        <ElButton v-if="task" type="primary" :loading="outlineLoading" :disabled="locked || pending || scopeLocked" @click="createOutline">
          {{ outline ? t("common.bid.response.outline.reanalyze") : t("common.bid.response.outline.create") }}
        </ElButton>
      </header>
      <section class="next-action" :aria-busy="outlineNextAction.mode === 'waiting'" aria-live="polite">
        <div class="next-action-copy">
          <span class="next-action-kicker">{{ t("common.bid.response.next.kicker") }}</span>
          <div class="next-action-title">
            <h3>{{ outlineNextAction.title }}</h3>
            <span v-if="task" class="task-status" :class="{ 'is-pending': pending, 'is-success': task.status === 'draft_ready_for_human_check', 'is-danger': task.status.endsWith('_failed') }">{{ taskStatusLabel(task.status) }}</span>
          </div>
          <p>{{ outlineNextAction.detail }}</p>
        </div>
        <ElButton v-if="outlineNextAction.button" type="primary" :disabled="locked || (outlineNextAction.mode === 'generate' && pending)" @click="runNextAction">{{ outlineNextAction.button }}</ElButton>
      </section>
      <p v-if="outlineLoading" role="status">{{ t("common.bid.response.outline.loading") }}</p>
      <p v-else-if="outlineError" class="notice" role="alert">{{ t("common.bid.response.outline.unavailable") }} {{ outlineError }}</p>

      <details v-if="task" class="record outline-input">
        <summary>{{ t("common.bid.response.outline.userOutlineOptional") }}</summary>
        <p class="help">{{ t("common.bid.response.outline.userOutlineHint") }}</p>
        <ElForm label-position="top" :disabled="locked || scopeLocked">
          <ElFormItem :label="t('common.bid.response.outline.userOutlineOptional')">
            <ElInput v-model="userOutline" type="textarea" :rows="4" :placeholder="t('common.bid.response.outline.userOutlinePlaceholder')" />
          </ElFormItem>
        </ElForm>
      </details>

      <section v-if="outline" class="record coverage-ledger">
        <header class="pane-head">
          <h3>{{ t("common.bid.response.coverage.title") }}</h3>
          <FaStatusTag :label="coverage.outcome === 'complete' ? t('common.bid.response.coverage.complete') : t('common.bid.response.coverage.partial')" :type="coverage.outcome === 'complete' ? 'success' : 'warning'" size="small" />
        </header>
        <p class="coverage-summary" role="status">{{ t("common.bid.response.coverage.compactSummary", { total: coverage.total, analyzed: coverage.analyzed, failed: coverage.failed, unreadable: coverage.unreadable, unanalyzed: coverage.unanalyzed, excluded: coverage.excluded }) }}</p>
        <details v-if="unfinishedCoverage.length" class="coverage-batches">
          <summary>{{ t("common.bid.response.coverage.gapSummary", { count: unfinishedCoverage.length, failed: failedCoverage.length, unreadable: unreadableCoverage.length, unanalyzed: coverage.unanalyzed, excluded: coverage.excluded }) }}</summary>
          <ul class="coverage-blocks">
            <li v-for="entry in unfinishedCoverage" :key="entry.block">{{ coverageRow(entry) }}</li>
          </ul>
        </details>
      </section>

      <section v-if="outline" class="outline-tree">
        <header class="pane-head">
          <h3>{{ t("common.bid.response.outline.nodesTitle") }}</h3>
          <p class="help">{{ t("common.bid.response.outline.nodesHint") }}</p>
        </header>
        <div v-if="outlineTree.length" class="outline-workbench">
          <ol class="outline-list" :aria-label="t('common.bid.response.outline.nodesTitle')">
            <li v-for="entry in outlineTree" :key="entry.unit.node.node_id" class="outline-node" :class="{ 'is-selected': selectedNodeId === entry.unit.node.node_id }">
              <button type="button" class="outline-choice" :style="{ '--node-depth': entry.depth }" :aria-current="selectedNodeId === entry.unit.node.node_id ? 'true' : undefined" :aria-label="`${entry.number} ${entry.unit.node.title}`" @click="selectOutlineNode(entry.unit.node.node_id)">
                <span class="outline-number">{{ entry.number }}</span>
                <span class="outline-node-title">{{ entry.unit.node.title }}</span>
                <span v-if="entry.unit.node.node_type === 'pending_placement'" class="outline-state">{{ t("common.bid.response.status.independentDraft") }}</span>
                <span v-else-if="!entry.unit.node.writable" class="outline-state">{{ t("common.bid.response.status.noSafeSourceSlot") }}</span>
              </button>
            </li>
          </ol>
          <aside v-if="selectedChapterUnit" class="outline-detail">
            <header class="pane-head">
              <div>
                <p class="outline-detail-number">{{ selectedOutlineEntry?.number }}</p>
                <h3 aria-live="polite">{{ selectedChapterUnit.node.title }}</h3>
              </div>
              <span class="help">{{ t("common.bid.response.outline.detailHint") }}</span>
            </header>
            <div class="node-summary" :aria-label="t('common.bid.response.outline.chapterDetails')">
              <FaStatusTag :label="nodeOriginLabels[selectedChapterUnit.node.origin] ?? t('common.bid.response.status.otherSource')" :type="selectedChapterUnit.node.origin === 'user_outline' ? 'primary' : 'info'" size="small" />
                <FaStatusTag v-if="selectedChapterUnit.node.node_type === 'pending_placement'" :label="t('common.bid.response.status.independentDraft')" type="warning" size="small" />
                <FaStatusTag v-else-if="!selectedChapterUnit.node.writable" :label="t('common.bid.response.status.noSafeSourceSlot')" type="warning" size="small" />
              <span class="node-count">{{ t("common.bid.response.outline.requirementCount", { count: selectedChapterUnit.requirements.length }) }}</span>
              <span v-if="selectedChapterUnit.auto_drafted" class="node-count">{{ t("common.bid.response.outline.autoDraftedCount", { count: selectedChapterUnit.auto_drafted }) }}</span>
              <span v-if="selectedChapterUnit.pending_placement" class="node-count is-warn">{{ t("common.bid.response.outline.pendingCount", { count: selectedChapterUnit.pending_placement }) }}</span>
              <span v-if="selectedChapterUnit.blocked" class="node-count is-danger">{{ t("common.bid.response.outline.blockedCount", { count: selectedChapterUnit.blocked }) }}</span>
              <span v-if="selectedOutlineEntry?.orphaned" class="node-count is-warn">{{ t("common.bid.response.outline.orphaned") }}</span>
              <span v-if="selectedOutlineEntry?.cycleRecovered" class="node-count is-warn">{{ t("common.bid.response.outline.cycleRecovered") }}</span>
            </div>
            <p v-if="selectedChapterUnit.node.writable && writeRegionBlock(selectedChapterUnit.node) !== null" class="help">{{ t("common.bid.response.outline.writeRegion", { block: writeRegionBlock(selectedChapterUnit.node) }) }}</p>
            <p v-if="selectedChapterUnit.node.node_type === 'pending_placement' || !selectedChapterUnit.node.writable" class="independent-draft-note">{{ t("common.bid.response.outline.independentDraft") }}</p>
            <p v-if="!selectedChapterUnit.requirements.length" class="help">{{ t("common.bid.response.outline.noRequirements") }}</p>
            <article v-for="requirement in selectedChapterUnit.requirements" :key="requirement.requirement_id" class="requirement">
               <h4>{{ requirement.title }}</h4>
              <p class="writer-status">{{ writerRequirementStatus(requirement) }}</p>
              <dl>
                <template v-if="requirement.condition"><dt>{{ t("common.bid.response.requirement.condition") }}</dt><dd>{{ requirement.condition }}</dd></template>
                <template v-if="requirement.consequence_or_score"><dt>{{ t("common.bid.response.requirement.consequence") }}</dt><dd>{{ requirement.consequence_or_score }}</dd></template>
                <template v-if="requirement.responsibility"><dt>{{ t("common.bid.response.requirement.responsibility") }}</dt><dd>{{ responsibilityLabel(requirement.responsibility) }}</dd></template>
              </dl>
              <p v-if="requirement.source_requirement_ids.length" class="help">{{ t("common.bid.response.requirement.mergedFrom", { count: requirement.source_requirement_ids.length }) }}</p>
              <details class="requirement-details">
                <summary>{{ t("common.bid.response.requirement.moreDetails") }}</summary>
                <div class="requirement-tags">
                  <FaStatusTag v-if="requirementCategoryLabel(requirement.category)" :label="requirementCategoryLabel(requirement.category) ?? ''" type="info" size="small" />
                  <FaStatusTag :label="evidenceStateLabels[requirement.evidence_state] ?? t('common.bid.response.status.otherState')" :type="evidenceStateTypes[requirement.evidence_state] ?? 'info'" size="small" />
                  <FaStatusTag :label="mappingStateLabels[mappingStateOf(requirement)] ?? t('common.bid.response.status.otherState')" :type="mappingStateTypes[mappingStateOf(requirement)] ?? 'info'" size="small" />
                  <FaStatusTag :label="draftStateLabels[draftStateOf(requirement)] ?? t('common.bid.response.status.otherState')" :type="draftStateTypes[draftStateOf(requirement)] ?? 'info'" size="small" />
                </div>
                <details v-if="requirement.evidence.length" class="plan-evidence">
                <summary>{{ t("common.bid.response.requirement.evidenceCount", { count: requirement.evidence.length }) }}</summary>
                <p v-for="(ref, index) in requirement.evidence" :key="`${ref.block}-${ref.start}-${index}`" class="quote">
                  <ElButton link :disabled="!validRef(ref)" @click="jumpSource(ref.block)">{{ t("common.bid.response.source.viewBlock", { block: ref.block }) }}</ElButton>{{ ref.quote }}
                </p>
                </details>
              </details>
            </article>
          </aside>
        </div>
        <FaEmptyState v-else compact icon="ri:node-tree" :title="t('common.bid.response.outline.empty')" :description="t('common.bid.response.outline.emptyDescription')" />
      </section>

      <section v-if="outline && pendingRequirements.length" class="record pending-placement">
        <details>
          <summary>{{ t("common.bid.response.pending.summary", { count: pendingRequirements.length }) }}</summary>
          <p class="help">{{ t("common.bid.response.pending.description") }}</p>
          <p v-for="group in pendingGroups" :key="group.nodeId ?? 'unassigned'" class="help">
            {{ group.title || t("common.bid.response.pending.noChapter") }} — {{ group.hasChapter ? t("common.bid.response.pending.noSafeWrite") : t("common.bid.response.pending.noMatchingChapter") }}
          </p>
        </details>
      </section>

      <details v-if="outline" class="record submission-materials">
        <summary>{{ t("common.bid.response.submissionMaterials.summary", { count: outline.materials.length }) }}</summary>
        <p class="help">{{ t("common.bid.response.submissionMaterials.description") }}</p>
        <FaEmptyState v-if="!outline.materials.length" compact icon="ri:file-list-3-line"
                      :title="t('common.bid.response.submissionMaterials.empty')"
                      :description="t('common.bid.response.submissionMaterials.emptyDescription')" />
        <article v-for="item in outline.materials" :key="item.material_id" class="requirement">
          <h4>{{ item.name }}</h4>
          <div class="requirement-tags">
            <FaStatusTag :label="evidenceStateLabels[item.evidence_state] ?? t('common.bid.response.status.otherState')"
                         :type="evidenceStateTypes[item.evidence_state] ?? 'info'" size="small" />
          </div>
          <p v-if="item.condition" class="help">{{ t("common.bid.response.submissionMaterials.condition") }}：{{ item.condition }}</p>
          <p v-if="item.consequence_or_score" class="help">{{ t("common.bid.response.submissionMaterials.consequence") }}：{{ item.consequence_or_score }}</p>
          <details v-if="item.evidence.length" class="plan-evidence">
            <summary>{{ t("common.bid.response.requirement.evidenceCount", { count: item.evidence.length }) }}</summary>
            <p v-for="(ref, index) in item.evidence" :key="`${ref.block}-${ref.start}-${index}`" class="quote">
              <ElButton link :disabled="!validRef(ref)" @click="jumpSource(ref.block)">{{ t("common.bid.response.source.viewBlock", { block: ref.block }) }}</ElButton>{{ ref.quote }}
            </p>
          </details>
        </article>
      </details>

      <section v-if="outline" id="m3-scope-card" tabindex="-1" class="record scope-card">
        <header class="pane-head">
          <h3>{{ t("common.bid.response.scope.title") }}</h3>
          <FaStatusTag v-if="scopeLocked" :label="t('common.bid.response.scope.alreadyConfirmed')" type="info" size="small" />
        </header>
        <p class="help">{{ t("common.bid.response.scope.description") }}</p>
        <details class="scope-details">
          <summary>{{ t("common.bid.response.scope.details") }}</summary>
        <dl v-if="scopePayload" class="scope-grid">
          <div><dt>{{ t("common.bid.response.scope.sourceRange") }}</dt><dd>{{ scopePayload.input_blocks.length }}</dd></div>
          <div><dt>{{ t("common.bid.response.scope.targetNodes") }}</dt><dd>{{ scopePayload.outline_node_ids.length }}</dd></div>
          <div><dt>{{ t("common.bid.response.scope.writeTargets") }}</dt><dd>{{ verifiedWriteRegionCount }}</dd></div>
          <div><dt>{{ t("common.bid.response.scope.requirements") }}</dt><dd>{{ scopePayload.mapping_ids.length }}</dd></div>
          <div><dt>{{ t("common.bid.response.scope.pending") }}</dt><dd>{{ pendingRequirements.length }}</dd></div>
          <div><dt>{{ t("common.bid.response.scope.excluded") }}</dt><dd>{{ scopePayload.exclusions.length }}</dd></div>
          <div><dt>{{ t("common.bid.response.scope.reviewScope") }}</dt><dd>{{ t("common.bid.response.scope.reviewScopeValue") }}</dd></div>
        </dl>
        <p v-else class="help">{{ t("common.bid.response.scope.empty") }}</p>
        <p v-if="blockingExceptionCount" class="notice" role="status">{{ t("common.bid.response.scope.riskHint", { count: blockingExceptionCount }) }}</p>
        <section v-if="scopePayload" class="scope-materials">
          <h4>{{ t("common.bid.response.scope.materials") }}</h4>
          <ElForm label-position="top" :disabled="locked || scopeLocked">
            <ElFormItem :label="t('common.bid.response.scope.materialPolicy')">
              <ElSelect v-model="materialMode" :aria-label="t('common.bid.response.scope.materialPolicy')">
                <ElOption value="auto_recommend" :label="t('common.bid.response.scope.materialAuto')" />
                <ElOption value="none" :label="t('common.bid.response.scope.materialNone')" />
                <ElOption value="operator_selected" :label="t('common.bid.response.scope.materialManual')" />
              </ElSelect>
            </ElFormItem>
            <ElFormItem v-if="materialMode === 'operator_selected'" :label="t('common.bid.response.scope.materialPick')">
              <ElSelect v-model="materialSelection" multiple :aria-label="t('common.bid.response.scope.materialPick')">
                <ElOption v-for="candidate in candidates" :key="materialOptionValue(candidate)" :value="materialOptionValue(candidate)" :label="candidate.title" />
              </ElSelect>
            </ElFormItem>
          </ElForm>
          <ElButton v-if="!candidateLoaded" :disabled="locked" @click="fetchCandidates">{{ t("common.bid.response.scope.loadMaterials") }}</ElButton>
        </section>
        </details>
        <p class="help">{{ t("common.bid.response.scope.confirmHint") }}</p>
        <ElButton id="m3-confirm-scope" type="primary" :loading="busy" :disabled="locked || pending || scopeLocked || !scopePayload" @click="confirmScope">
          {{ t("common.bid.response.scope.confirm") }}
        </ElButton>
      </section>
    </section>

    <section v-show="step === 2" id="m3-panel-2" role="tabpanel" aria-labelledby="m3-tab-2" class="panel output-panel">
       <h2>{{ steps[2] }}</h2>
       <p class="notice">{{ t("common.bid.response.output.notice") }}</p>

       <section v-if="failedGenerations.length" class="failed-chapters record" role="alert" aria-live="polite">
         <h3>{{ t("common.bid.response.draft.failureSummary", { count: failedGenerations.length }) }}</h3>
         <p class="help">{{ t("common.bid.response.draft.failureSummaryHint") }}</p>
          <ul>
            <li v-for="item in failedGenerations" :key="item.generation.id" :ref="element => setFailedSummaryRef(item.generation.id, element)" class="failed-chapter">
              <strong>{{ generationChapter(item.generation).number }} {{ generationChapter(item.generation).title }}</strong>
              <span>{{ generationFailureReason(item.generation) }}</span>
            </li>
          </ul>
        </section>

       <section class="artifact-output record">
        <h3>{{ t("common.bid.response.artifact.title") }}</h3>
        <ElButton v-if="latestGeneratedArtifact" link @click="openLatestGeneratedArtifact">{{ t("common.bid.response.artifact.latest", { revision: latestGeneratedArtifact.revision }) }}</ElButton>
        <p v-if="selectedArtifact?.capability === 'response_draft'" class="help">{{ t("common.bid.response.artifact.writerDescription") }}</p>
        <FaEmptyState v-if="!workspace?.artifacts.length" :title="t('common.bid.response.artifact.empty')" />
        <template v-else>
          <ElSelect v-model="selectedArtifactId" :aria-label="t('common.bid.response.artifact.select')">
            <ElOption v-for="artifact in [...(workspace?.artifacts ?? [])].sort((left, right) => right.revision - left.revision)" :key="artifact.id" :value="artifact.id" :label="t('common.bid.response.artifact.version', { revision: artifact.revision, kind: artifactContentLabel(artifact) })" />
          </ElSelect>
          <article v-if="selectedArtifact" class="record">
            <h4>{{ t("common.bid.response.artifact.version", { revision: selectedArtifact.revision, kind: artifactContentLabel(selectedArtifact) }) }}</h4>
            <p>{{ selectedArtifact.capability === 'response_draft' ? t("common.bid.response.artifact.independentDraftStatus") : selectedArtifact.validated ? t("common.bid.response.artifact.validationPassed") : t("common.bid.response.artifact.validationPending") }}<template v-if="selectedArtifact.capability !== 'response_draft'"> · {{ selectedArtifact.partial ? t("common.bid.response.artifact.partial") : t("common.bid.response.artifact.complete") }}</template></p>
             <p v-if="selectedSourceOverlay" class="help">{{ t("common.bid.response.artifact.overlayReviewNote") }}</p>
             <p v-if="selectedSourceOriginal" class="source-original-note">{{ t("common.bid.response.artifact.sourceOriginalNote") }}</p>
            <p v-if="responseDraftNeedsReview" class="notice" role="status">{{ t("common.bid.response.artifact.responseDraftReviewWarning") }}</p>
            <p v-if="selectedArtifact.capability !== 'response_draft' && !documentPassed" class="notice">{{ t("common.bid.response.a6.notPassedHint") }}</p>
            <p v-if="selectedArtifact.partial && selectedArtifact.capability !== 'response_draft'" class="notice">{{ t("common.bid.response.artifact.partialHint") }}</p>
             <ElButton type="primary" :loading="busy" :disabled="locked || !downloadable(selectedArtifact)" @click="downloadArtifact">{{ selectedArtifact.capability === 'response_draft' ? t("common.bid.response.artifact.downloadResponseDraft") : selectedArtifact.capability === 'source_original' ? t("common.bid.response.artifact.downloadSourceOriginal") : t("common.bid.response.artifact.download") }}</ElButton>
            <p v-if="!downloadable(selectedArtifact)" class="notice">{{ t("common.bid.response.artifact.unavailable") }}</p>
            <details>
              <summary>{{ t("common.bid.response.artifact.technicalDetails") }}</summary>
              <p><code>{{ selectedArtifact.content_hash }}</code></p>
              <pre>{{ JSON.stringify(selectedArtifact.manifest, null, 2) }}</pre>
            </details>
          </article>
       </template>
      </section>

      <section v-if="selectedArtifact?.capability === 'response_draft' && businessFormItems.length" class="business-form-checklist record">
        <header class="pane-head">
          <div>
            <h3>{{ t("common.bid.response.businessForms.title", { count: businessFormItems.length }) }}</h3>
            <p class="help">{{ t("common.bid.response.businessForms.description") }}</p>
          </div>
        </header>
        <ul class="business-form-list">
          <li v-for="item in businessFormItems" :key="item.material_id" class="business-form-item">
            <div class="business-form-item__body">
               <strong>{{ item.name }}</strong>
               <FaStatusTag v-if="item.placement === 'copied'" :label="t('common.bid.response.businessForms.copied')" type="success" size="small" />
               <FaStatusTag v-else-if="item.placement === 'pending_placement'" :label="t('common.bid.response.businessForms.pendingPlacement')" type="warning" size="small" />
               <p v-if="item.condition" class="help">{{ item.condition }}</p>
               <p class="help">{{ t("common.bid.response.businessForms.responsibility", { value: item.responsibility }) }}</p>
               <p class="business-form-item__source">{{ t("common.bid.response.businessForms.source", { value: item.source_locations }) }}</p>
               <p v-if="item.copy_reason" class="help">{{ item.copy_reason }}</p>
            </div>
            <div v-if="item.source_refs.length" class="business-form-item__actions">
              <ElButton v-for="ref in item.source_refs" :key="`${item.material_id}-${ref.block}-${ref.start}`" link @click="jumpSource(ref.block)">
                {{ t("common.bid.response.businessForms.viewBlock", { block: ref.block }) }}
              </ElButton>
            </div>
          </li>
        </ul>
      </section>

      <section v-if="selectedArtifact?.capability === 'response_draft' && requirementDestinations.length" class="requirement-destinations record">
        <header class="pane-head">
          <div>
            <h3>{{ t("common.bid.response.businessForms.destinationTitle", { count: requirementDestinations.length }) }}</h3>
            <p class="help">{{ t("common.bid.response.businessForms.destinationDescription") }}</p>
          </div>
        </header>
        <div class="requirement-destination-counts" role="status">
          <span v-for="item in requirementDestinationCounts" :key="item.destination">
            {{ t(requirementDestinationLabels[item.destination]) }} · {{ item.count }}
          </span>
        </div>
        <details class="requirement-destination-details">
          <summary>{{ t("common.bid.response.businessForms.destinationDetails") }}</summary>
          <ul class="requirement-destination-list">
            <li v-for="item in requirementDestinations" :key="item.requirement_id" class="requirement-destination-item">
              <strong>{{ item.title }}</strong>
              <FaStatusTag size="small" :label="t(requirementDestinationLabels[item.destination])" />
              <span v-if="item.node_number && item.node_title" class="help">{{ item.node_number }} {{ item.node_title }}</span>
              <span v-if="requirementDestinationReason(item)" class="help">{{ requirementDestinationReason(item) }}</span>
              <ElButton v-for="ref in item.source_refs" :key="`${item.requirement_id}-${ref.block}-${ref.start}`" link @click="jumpSource(ref.block)">
                {{ t("common.bid.response.businessForms.viewBlock", { block: ref.block }) }}
              </ElButton>
            </li>
          </ul>
        </details>
      </section>

      <details class="output-details">
        <summary>{{ t("common.bid.response.output.secondaryDetails", { status: outputReviewSummary, count: openExceptionCount }) }}</summary>
      <section v-if="selectedArtifact?.capability === 'response_draft'" class="a6-status record">
        <header class="pane-head">
          <h3>{{ t("common.bid.response.a6.writerTitle") }}</h3>
          <FaStatusTag :label="a6PresentationLabel" :type="a6PresentationType" size="small" />
        </header>
        <p class="help">{{ t("common.bid.response.a6.autoHint") }}</p>
        <p v-if="a6Outcome === 'partial'" class="notice" role="status">{{ t("common.bid.response.a6.partialHint") }}</p>
        <p v-if="a6Outcome === 'failed'" class="notice danger" role="alert">{{ t("common.bid.response.a6.failedHint") }}</p>
        <p v-if="a6Outcome === 'blocked'" class="notice danger" role="alert">{{ t("common.bid.response.a6.blockedHint") }}</p>
        <p v-if="reviewError" class="help">{{ reviewError }}</p>
      </section>

      <section class="generation-progress record">
        <h3>{{ t("common.bid.response.draft.title") }}</h3>
        <div v-if="draftProgress.total" class="draft-progress-summary" role="status">
          <div class="draft-progress-heading">
            <strong>{{ t("common.bid.response.draft.progress", { done: draftProgress.done, total: draftProgress.total }) }}</strong>
            <span v-if="draftProgress.failed" class="is-danger">{{ t("common.bid.response.draft.failed", { count: draftProgress.failed }) }}</span>
          </div>
          <div class="draft-progress-track" role="progressbar" :aria-valuemin="0" :aria-valuemax="draftProgress.total" :aria-valuenow="draftProgress.done">
            <span :style="{ width: `${Math.round((draftProgress.done / draftProgress.total) * 100)}%` }"></span>
          </div>
        </div>
         <p v-if="!workspace?.generations.length" class="help">{{ t("common.bid.response.draft.empty") }}</p>
         <article v-for="generation in workspace?.generations" :key="generation.id" class="record">
           <h4>{{ t("common.bid.response.draft.chapter") }} · {{ generationChapter(generation).number }} {{ generationChapter(generation).title }} · {{ taskStatusLabel(generation.status) }}</h4>
           <p v-if="generation.status === 'failed'" class="notice danger" role="status">{{ generationFailureReason(generation) }}</p>
          <details>
            <summary>{{ t("common.bid.response.draft.inputs") }}</summary>
            <p v-for="ref in generation.envelope.source_scope?.refs" :key="`${ref.block}-${ref.start}`" class="quote">
              <ElButton link @click="jumpSource(ref.block)">{{ t("common.bid.response.source.viewBlock", { block: ref.block }) }}</ElButton>{{ ref.quote }}
            </p>
            <p v-for="requirement in generation.envelope.requirements" :key="requirement.id">{{ requirement.action }}</p>
            <p v-for="binding in generation.envelope.bindings" :key="binding.id">{{ t("common.bid.response.draft.referenceMaterial") }}：{{ binding.title?.trim() || t("common.bid.response.draft.referenceMaterialUsed") }}</p>
          </details>
          <article v-for="(paragraph, index) in generation.output" :key="index" class="record">
            <p :class="{ 'gap-notice': paragraphNature(paragraph) === 'missing_fact' }">{{ paragraph.text }}</p>
            <p class="help">{{ t("common.bid.response.draft.answers") }}: {{ (generation.envelope.requirements ?? []).filter(item => paragraph.requirement_ids.includes(item.id)).map(item => item.action).join("；") }}</p>
             <p class="help">{{ paragraphNature(paragraph) === "missing_fact" ? t("common.bid.response.draft.missingFact") : t("common.bid.response.draft.sourceOnly") }}</p>
          </article>
        </article>
      </section>

      <details class="exception-queue record">
        <summary>{{ t("common.bid.response.exceptions.summary", { count: openExceptionCount }) }}</summary>
        <p class="help">{{ t("common.bid.response.exceptions.description") }}</p>
        <FaEmptyState v-if="!exceptionGroups.length" compact icon="ri:shield-check-line" :title="t('common.bid.response.exceptions.empty')" :description="t('common.bid.response.exceptions.emptyDescription')" />
        <details v-for="group in exceptionGroups" :key="group.category" class="exception-group">
          <summary>{{ exceptionCategoryLabels[group.category] ?? t('common.bid.response.exceptions.kindOther') }} · {{ t("common.bid.response.exceptions.groupCount", { count: group.items.length }) }}</summary>
          <ul class="exception-lines">
            <li v-for="item in group.items" :key="item.key">
              <strong>{{ exceptionReasonLabel(item.exception) }}</strong>
              <span>{{ exceptionActionLabel(item.exception) }}</span>
              <span v-if="item.blocking">{{ t("common.bid.response.exceptions.blocking") }}</span>
              <span v-if="item.source_refs.length">{{ item.source_refs.map(ref => t('common.bid.response.source.blockLabel', { block: ref.block })).join('、') }}</span>
            </li>
          </ul>
        </details>
      </details>

        <div v-if="selectedArtifact?.capability === 'response_draft'" class="actions review-actions">
        <ElButton :disabled="locked || !selectedArtifact" @click="syncReview(taskId, epoch, true)">{{ t("common.bid.response.a6.read") }}</ElButton>
        <ElButton v-if="selectedArtifact && (selectedArtifact.partial || a6Outcome === 'failed')" type="primary" :disabled="locked || pending" @click="runReview">{{ a6Outcome === 'failed' ? t("common.bid.response.a6.retryFailed") : t("common.bid.response.a6.rereviewPartial") }}</ElButton>
      </div>

      <details class="manual-fields advanced">
        <summary>{{ t("common.bid.response.fill.title") }}</summary>
        <p class="help">{{ t("common.bid.response.fill.description") }}</p>
        <p v-if="!workspace?.fills.length" class="help">{{ t("common.bid.response.fill.empty") }}</p>
        <article v-for="fill in workspace?.fills" :key="fill.id" class="record">
          <h4>{{ t("common.bid.response.fill.fieldRow") }} · {{ fillStatusLabel(fill.status) }}</h4>
          <p>{{ t("common.bid.response.fill.sourceLocation", { block: fill.span.block }) }}</p>
          <p>{{ t("common.bid.response.fill.previousValue") }}：{{ fillValueLabel(fill.before) }} → {{ fillValueLabel(fill.after) }}</p>
          <ElButton link @click="jumpSource(fill.span.block)">{{ t("common.bid.response.fill.checkSpan") }}</ElButton>
          <ElForm v-if="fill.status === 'manual_fill'" label-position="top" :disabled="locked || pending">
            <ElFormItem :label="t('common.bid.response.fill.value')"><ElInput v-model="fillEdit(fill).value" maxlength="4000" /></ElFormItem>
            <ElFormItem :label="t('common.bid.response.fill.basis')"><ElInput v-model="fillEdit(fill).basis" type="textarea" /></ElFormItem>
            <ElButton :disabled="locked || pending || !fillEdit(fill).value.trim() || !fillEdit(fill).basis.trim()" @click="mutate((id, version) => API.fill(id, fill.id, { version, ...fillEdit(fill), source_kind: 'manual' }), () => { delete fillDrafts[fill.id]; })">{{ t("common.bid.response.fill.submit") }}</ElButton>
          </ElForm>
          <p v-else>{{ t("common.bid.response.fill.basis") }}：{{ fill.basis }}</p>
        </article>
      </details>
      <details v-if="events.length" class="advanced">
        <summary>{{ t("common.bid.response.events.title") }}</summary>
          <p v-for="event in events" :key="event.sequence">{{ t("common.bid.response.events.eventSummary", { sequence: event.sequence }) }}</p>
      </details>
      </details>
    </section>

    <ElDialog v-model="sourceDialogVisible" class="source-dialog" :title="sourceViewLabel" :width="'min(1080px, calc(100vw - 32px))'" append-to-body destroy-on-close @opened="revealSource(visibleSourceAnchor)" @closed="closeSource">
      <div ref="sourcePane" class="source-dialog-scroll">
        <div v-if="sourceView.mode === 'all'" class="source-pagination">
          <span>{{ t("common.bid.response.source.pageRange", { from: sourceWindowOffset + 1, to: Math.min(sourceWindowOffset + 20, readableSourceBlocks.length), total: readableSourceBlocks.length }) }}</span>
          <div class="actions">
            <ElButton :disabled="sourceWindowOffset === 0" @click="turnSourcePage(-1)">{{ t("common.bid.response.source.previous") }}</ElButton>
            <ElButton :disabled="sourceWindowOffset + 20 >= readableSourceBlocks.length" @click="turnSourcePage(1)">{{ t("common.bid.response.source.next") }}</ElButton>
          </div>
        </div>
        <article v-for="block in sourceBlocks" :id="`m3-source-${block.index}`" :key="block.index" tabindex="-1" class="source-block" :aria-label="t('common.bid.response.source.blockLabel', { block: block.index })" :class="{ 'is-anchor': block.index === visibleSourceAnchor }">
          <p class="source-text" :data-block="block.index">{{ block.text }}</p>
        </article>
      </div>
      <template #footer><ElButton @click="closeSource">{{ t("common.bid.response.source.close") }}</ElButton></template>
    </ElDialog>
  </main>
</template>

<style scoped lang="scss">
.bid-response {
  display: flex;
  flex-direction: column;
  gap: var(--fa-space-3);
  min-height: 0;
  padding: var(--fa-space-3) var(--fa-space-5);
  overflow: auto;
  color: var(--fa-text-1);
}

.running-overlay {
  position: fixed;
  z-index: 20;
  inset: 0;
  display: grid;
  place-items: center;
  pointer-events: all;
  background: color-mix(in srgb, var(--fa-bg-1) 82%, transparent);
  backdrop-filter: blur(6px);
  animation: bid-response-overlay-in 180ms ease-out;
}

.running-overlay-card {
  width: min(440px, calc(100vw - 40px));
  padding: var(--fa-space-5);
  text-align: center;
  background: var(--fa-bg-1);
  border: 1px solid var(--fa-border-color);
  border-radius: var(--fa-radius-lg);
  box-shadow: var(--fa-shadow-lg);
  border-top: 4px solid var(--el-color-primary);
}

.running-eyebrow,
.section-kicker {
  display: block;
  color: var(--el-color-primary-dark-2);
  font-size: var(--fa-font-xs);
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.running-steps {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: var(--fa-space-2);
  margin-top: var(--fa-space-4);
  color: var(--fa-text-3);
  font-size: var(--fa-font-xs);
}

.running-steps span { padding-top: var(--fa-space-2); border-top: 2px solid var(--fa-border); }
.running-steps span.active { color: var(--el-color-primary); border-color: var(--el-color-primary); font-weight: 700; }

.running-overlay-card strong {
  display: block;
  margin-top: var(--fa-space-3);
  font-size: var(--fa-font-md);
}

.running-spinner {
  display: inline-block;
  width: 30px;
  height: 30px;
  border: 3px solid var(--el-color-primary-light-7);
  border-top-color: var(--el-color-primary);
  border-radius: 50%;
  animation: bid-response-spin 0.9s linear infinite;
}

.overlay-progress,
.draft-progress-summary {
  margin-top: var(--fa-space-3);
}

.overlay-progress-bar,
.draft-progress-track {
  height: 8px;
  overflow: hidden;
  background: var(--el-fill-color-light);
  border-radius: 999px;
}

.overlay-progress-bar span,
.draft-progress-track span {
  display: block;
  height: 100%;
  background: var(--el-color-primary);
  border-radius: inherit;
  transition: width 240ms ease;
}

.draft-progress-heading {
  display: flex;
  justify-content: space-between;
  gap: var(--fa-space-3);
  margin-bottom: var(--fa-space-2);
}

.is-danger { color: var(--el-color-danger); }

.source-original-note {
  padding: var(--fa-space-3);
  color: var(--el-color-warning-dark-2);
  background: var(--el-color-warning-light-9);
  border-radius: var(--fa-radius-sm);
}

@keyframes bid-response-spin {
  to { transform: rotate(360deg); }
}

@keyframes bid-response-overlay-in { from { opacity: 0; } to { opacity: 1; } }

.workbench-header,
.actions,
.task-meta,
.plan-heading,
.pane-head,
.node-head,
.exception-head {
  display: flex;
  flex-wrap: wrap;
  gap: var(--fa-space-3);
  align-items: center;
}

.workbench-header,
.plan-heading,
.pane-head,
.node-head,
.exception-head {
  justify-content: space-between;
}

.workbench-heading {
  flex: 1;
  min-width: 0;
}

h1 {
  margin: 0;
  font-size: var(--fa-font-xl);
  font-weight: 700;
}

h2 {
  margin: 0 0 var(--fa-space-4);
  font-size: var(--fa-font-lg);
}

h3,
h4 {
  margin: 0 0 var(--fa-space-3);
  font-size: var(--fa-font-md);
}

p {
  margin: var(--fa-space-2) 0;
  line-height: 1.7;
  overflow-wrap: anywhere;
}

.task-meta,
.help {
  font-size: var(--fa-font-sm);
  color: var(--fa-text-2);
}

.plan-heading {
  align-items: flex-start;
  margin-bottom: var(--fa-space-3);
}

.plan-heading > div {
  min-width: 0;
}

.plan-heading h2,
.plan-heading p {
  margin-block: 0;
}

.next-action {
  display: flex;
  flex-wrap: wrap;
  gap: var(--fa-space-4);
  align-items: center;
  justify-content: space-between;
  padding: var(--fa-space-4);
  margin: var(--fa-space-4) 0;
  background: var(--el-color-primary-light-9);
  border-inline-start: 4px solid var(--el-color-primary);
  border-radius: var(--fa-radius-md);
}

.next-action-copy {
  flex: 1;
  min-width: min(100%, 320px);
}

.next-action-kicker {
  display: block;
  margin-bottom: var(--fa-space-2);
  font-size: var(--fa-font-xs);
  font-weight: 700;
  color: var(--el-color-primary-dark-2);
  letter-spacing: 0.04em;
}

.next-action-title {
  display: flex;
  flex-wrap: wrap;
  gap: var(--fa-space-2);
  align-items: center;
}

.next-action-title h3 {
  margin: 0;
  font-size: var(--fa-font-md);
}

.next-action-copy p {
  margin-bottom: 0;
  color: var(--fa-text-2);
}

.task-status,
.node-count {
  display: inline-flex;
  gap: var(--fa-space-2);
  align-items: center;
  min-height: 24px;
  padding: 0 var(--fa-space-2);
  font-size: var(--fa-font-xs);
  color: var(--fa-text-2);
  overflow-wrap: anywhere;
  background: var(--fa-surface);
  border: 1px solid var(--fa-border);
  border-radius: 999px;
}

.task-status.is-pending {
  color: var(--el-color-primary);
  border-color: var(--el-color-primary);
}

.task-status.is-success {
  color: var(--el-color-success);
  border-color: var(--el-color-success);
}

.task-status.is-danger {
  color: var(--el-color-danger);
  border-color: var(--el-color-danger);
}

.node-count {
  font-variant-numeric: tabular-nums;
}

.node-count.is-warn {
  color: var(--el-color-warning-dark-2);
  border-color: var(--el-color-warning);
}

.node-count.is-danger {
  color: var(--el-color-danger);
  border-color: var(--el-color-danger);
}

.task-meta strong {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.header-details {
  position: relative;
  font-size: var(--fa-font-xs);
}

.header-popover {
  position: absolute;
  inset-block-start: 100%;
  inset-inline-start: 0;
  z-index: 5;
  width: min(300px, 70vw);
  padding: var(--fa-space-3);
  background: var(--fa-surface);
  border: 1px solid var(--fa-border);
  border-radius: var(--fa-radius-md);
  box-shadow: var(--el-box-shadow-light);
}

.header-actions .header-popover {
  inset-inline: auto 0;
}

.task-locator {
  display: grid;
  gap: var(--fa-space-2);
}

.steps {
  display: grid;
  flex-shrink: 0;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--fa-space-2);
}

.steps button {
  display: flex;
  gap: var(--fa-space-2);
  align-items: center;
  padding: var(--fa-space-3) var(--fa-space-4);
  color: var(--fa-text-2);
  text-align: left;
  cursor: pointer;
  background: var(--fa-surface);
  border: 1px solid var(--fa-border);
  border-radius: var(--fa-radius-md);
}

.steps button span,
code,
pre {
  font-family: var(--fa-font-mono);
}

.steps button.selected {
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
  border-color: var(--el-color-primary);
}

.steps button:disabled {
  cursor: not-allowed;
  opacity: 0.55;
}

.steps button:focus-visible,
.source-block:focus-visible,
.scope-card:focus {
  outline: 2px solid var(--el-color-primary);
  outline-offset: 2px;
}

.panel {
  flex-shrink: 0;
  min-width: 0;
  padding: var(--fa-space-6);
  background: var(--fa-surface);
  border: 1px solid var(--fa-border);
  border-radius: var(--fa-radius-lg);
}

.bid-response :deep(.el-button.is-link) {
  min-height: 32px;
  padding-inline: var(--fa-space-2);
  font-weight: 600;
  color: var(--el-color-primary);
  text-decoration-color: transparent;
  text-underline-offset: 3px;
}

.bid-response :deep(.el-button.is-link:hover) {
  color: var(--el-color-primary-dark-2);
  text-decoration: underline;
  text-underline-offset: 3px;
  background: var(--el-color-primary-light-9);
}

.bid-response :deep(.el-button.is-link:focus-visible) {
  outline: 2px solid var(--el-color-primary);
  outline-offset: 2px;
}

.bid-response :deep(.el-button.is-link.is-disabled) {
  color: var(--fa-text-3);
  text-decoration: none;
}

.record,
.source-block,
.requirement {
  min-width: 0;
  padding: var(--fa-space-4) 0;
  border-bottom: 1px solid var(--fa-border-subtle);
}

.record > h3,
.record > h4 {
  margin-block-start: 0;
}

.coverage-ledger .pane-head,
.outline-tree .pane-head,
.scope-card .pane-head,
.pending-placement .pane-head,
.a6-status .pane-head,
.exception-queue .pane-head {
  padding: var(--fa-space-3) 0;
  border-bottom: 1px solid var(--fa-border);
}

.coverage-grid,
.scope-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 160px), 1fr));
  gap: var(--fa-space-3);
  margin: var(--fa-space-3) 0;
}

.coverage-grid > div,
.scope-grid > div {
  padding: var(--fa-space-3);
  background: var(--fa-surface-2);
  border: 1px solid var(--fa-border);
  border-radius: var(--fa-radius-sm);
}

.coverage-grid dt,
.scope-grid dt {
  font-size: var(--fa-font-xs);
  color: var(--fa-text-2);
}

.coverage-grid dd,
.scope-grid dd {
  margin: var(--fa-space-1) 0 0;
  font-size: var(--fa-font-lg);
  font-variant-numeric: tabular-nums;
}

.outline-list {
  display: grid;
  gap: 0;
  padding: 0;
  margin: var(--fa-space-3) 0 0;
  list-style: none;
}

.response-plan-summary {
  padding: var(--fa-space-4);
  background: linear-gradient(135deg, var(--el-color-primary-light-9), var(--fa-surface));
  border: 1px solid var(--el-color-primary-light-7);
  border-radius: var(--fa-radius-md);
}

.response-plan-summary h3 { margin: var(--fa-space-1) 0 var(--fa-space-1); }
.response-plan-counts { display: flex; flex-wrap: wrap; gap: var(--fa-space-2); margin-top: var(--fa-space-3); }
.plan-boundary { padding: var(--fa-space-3); background: color-mix(in srgb, var(--el-color-warning-light-9) 75%, transparent); border-radius: var(--fa-radius-sm); }
.plan-boundary strong { margin-inline-end: var(--fa-space-2); color: var(--el-color-warning-dark-2); }
.requirement-title-row { display: flex; flex-wrap: wrap; gap: var(--fa-space-2); align-items: center; justify-content: space-between; }
.requirement-title-row h4 { flex: 1; min-width: 0; }

.output-panel { display: flex; flex-direction: column; }
.output-panel > h2,
.output-panel > p.notice { order: -3; }
.artifact-output { order: -2; }
.generation-progress { order: -1; }
.failed-chapters { order: -2; padding: var(--fa-space-4); background: var(--el-color-danger-light-9); border: 1px solid var(--el-color-danger-light-5); border-inline-start: 3px solid var(--el-color-danger); }
.failed-chapters h3 { margin: 0; }
.failed-chapters ul { display: grid; gap: var(--fa-space-2); padding: 0; margin: var(--fa-space-3) 0 0; list-style: none; }
.failed-chapter { display: grid; gap: var(--fa-space-1); padding: var(--fa-space-2) var(--fa-space-3); background: var(--fa-surface); border-radius: var(--fa-radius-sm); scroll-margin-block: var(--fa-space-5); }
.failed-chapter span { color: var(--fa-text-2); }
.business-form-checklist { padding: var(--fa-space-4); border: 1px solid var(--fa-border); border-inline-start: 3px solid var(--el-color-warning); }
.business-form-checklist h3 { margin: 0; }
.business-form-list { display: grid; gap: var(--fa-space-2); padding: 0; margin: var(--fa-space-3) 0; list-style: none; }
.business-form-item { display: grid; gap: var(--fa-space-2); padding: var(--fa-space-3); background: var(--fa-surface); border: 1px solid var(--fa-border-subtle); border-radius: var(--fa-radius-sm); }
.business-form-item__body { display: grid; gap: var(--fa-space-1); }
.business-form-item__body p { margin: 0; }
.business-form-item__source { color: var(--el-color-warning-dark-2); font-size: var(--fa-font-sm); }
.business-form-item__actions { display: flex; flex-wrap: wrap; gap: var(--fa-space-1); }
.requirement-destinations { padding: var(--fa-space-4); border: 1px solid var(--fa-border); }
.requirement-destinations h3 { margin: 0; }
.requirement-destination-counts { display: flex; flex-wrap: wrap; gap: var(--fa-space-2); margin-block: var(--fa-space-3); }
.requirement-destination-counts span { padding: var(--fa-space-1) var(--fa-space-2); color: var(--fa-text-2); background: var(--fa-surface); border: 1px solid var(--fa-border-subtle); border-radius: var(--fa-radius-sm); font-size: var(--fa-font-sm); }
.requirement-destination-details { margin-block-start: var(--fa-space-2); }
.requirement-destination-list { display: grid; gap: var(--fa-space-2); padding: 0; margin: var(--fa-space-2) 0 0; list-style: none; }
.requirement-destination-item { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: var(--fa-space-1) var(--fa-space-3); align-items: center; padding: var(--fa-space-2) var(--fa-space-3); border-bottom: 1px solid var(--fa-border-subtle); }
.requirement-destination-item > .help { grid-column: 1 / -1; margin: 0; }
.requirement-destination-item > .el-button { justify-self: start; }
.a6-status { order: 0; }
.exception-queue { order: 1; }
.exception-lines { padding-inline-start: var(--fa-space-4); }
.exception-lines li { display: grid; gap: var(--fa-space-1); padding-block: var(--fa-space-2); border-bottom: 1px solid var(--fa-border-subtle); }
.coverage-summary { padding: var(--fa-space-2) 0; font-size: var(--fa-font-sm); font-variant-numeric: tabular-nums; }
.outline-state { flex: none; padding: 2px var(--fa-space-2); font-size: var(--fa-font-xs); color: var(--el-color-warning-dark-2); background: var(--el-color-warning-light-9); border-radius: var(--fa-radius-sm); }
.writer-status { margin-block: var(--fa-space-1); font-size: var(--fa-font-sm); font-weight: 600; color: var(--fa-text-2); }
.independent-draft-note { padding: var(--fa-space-2) var(--fa-space-3); background: var(--el-color-warning-light-9); border-inline-start: 2px solid var(--el-color-warning); }
.requirement-details { margin-block-start: var(--fa-space-2); }

.density-control {
  display: inline-flex;
  gap: var(--fa-space-1);
  align-items: center;
  padding: 0;
  margin: 0;
  border: 0;
}

.density-control legend { float: left; margin-inline-end: var(--fa-space-2); font-size: var(--fa-font-xs); color: var(--fa-text-2); }
.density-control button { min-height: 32px; padding: 0 var(--fa-space-2); color: var(--fa-text-2); cursor: pointer; background: var(--fa-surface); border: 1px solid var(--fa-border); }
.density-control button:first-of-type { border-radius: var(--fa-radius-sm) 0 0 var(--fa-radius-sm); }
.density-control button:last-of-type { border-radius: 0 var(--fa-radius-sm) var(--fa-radius-sm) 0; }
.density-control button[aria-pressed="true"] { color: var(--el-color-primary); border-color: var(--el-color-primary); }
.density-control button:focus-visible { outline: 2px solid var(--el-color-primary); outline-offset: 2px; }

.outline-workbench {
  display: grid;
  grid-template-columns: minmax(280px, 0.85fr) minmax(0, 1.15fr);
  gap: var(--fa-space-4);
  align-items: start;
}

.outline-node {
  min-width: 0;
  border-bottom: 1px solid var(--fa-border-subtle);
}

.outline-choice {
  display: flex;
  width: 100%;
  min-height: 2.5rem;
  align-items: baseline;
  padding: var(--fa-space-2) var(--fa-space-3);
  padding-inline-start: calc(var(--fa-space-3) + var(--node-depth, 0) * var(--fa-space-4));
  color: var(--fa-text);
  text-align: start;
  background: transparent;
  border: 0;
  border-radius: var(--fa-radius-sm);
  cursor: pointer;
  transition: background-color 160ms ease;
}

.outline-node:hover .outline-choice,
.outline-node.is-selected .outline-choice {
  background: var(--el-color-primary-light-9);
}

.outline-choice:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: 2px;
}

.outline-number,
.outline-detail-number {
  display: inline-block;
  min-width: 3ch;
  margin-inline-end: var(--fa-space-2);
  color: var(--el-color-primary);
  font-variant-numeric: tabular-nums;
}

.node-summary {
  display: flex;
  flex-wrap: wrap;
  gap: var(--fa-space-2);
  align-items: center;
  margin-top: var(--fa-space-2);
}

.outline-node-title {
  min-width: 0;
  font-size: var(--fa-font-md);
  line-height: 1.5;
}

.outline-detail {
  min-width: 0;
  padding: var(--fa-space-4);
  background: var(--fa-surface-2);
  border: 1px solid var(--fa-border);
  border-radius: var(--fa-radius-md);
}

.outline-detail .pane-head {
  align-items: flex-start;
  padding-top: 0;
}

.outline-detail .pane-head h3,
.outline-detail-number {
  margin: 0;
}

.node-head strong {
  font-size: var(--fa-font-md);
}

.node-requirements {
  margin-top: var(--fa-space-3);
}

.requirement {
  border-bottom: 1px solid var(--fa-border-subtle);
}

.requirement h4 {
  margin-bottom: var(--fa-space-2);
}

.requirement-tags {
  display: flex;
  flex-wrap: wrap;
  gap: var(--fa-space-2);
  margin-bottom: var(--fa-space-2);
}

.requirement dl {
  display: grid;
  gap: 0;
  margin: 0;
  font-size: var(--fa-font-sm);
}

.requirement dt {
  width: fit-content;
  padding: 2px var(--fa-space-2);
  margin-top: var(--fa-space-2);
  font-size: var(--fa-font-xs);
  font-weight: 700;
  color: var(--el-color-primary-dark-2);
  background: var(--el-color-primary-light-9);
  border-radius: var(--fa-radius-sm);
}

.requirement dd {
  padding: var(--fa-space-2) 0;
  margin: 0;
  overflow-wrap: anywhere;
}

.plan-evidence {
  margin-top: var(--fa-space-3);
}

.plan-evidence > summary {
  display: inline-flex;
  gap: var(--fa-space-2);
  align-items: center;
  padding: var(--fa-space-2) var(--fa-space-3);
  font-size: var(--fa-font-sm);
  font-weight: 600;
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
  border-radius: var(--fa-radius-sm);
}

.plan-evidence .quote {
  padding: var(--fa-space-3);
  margin-top: var(--fa-space-2);
  line-height: 1.75;
  background: var(--fa-surface-2);
  border-inline-start: 3px solid var(--el-color-primary);
  border-radius: var(--fa-radius-sm);
}

.scope-materials {
  margin: var(--fa-space-3) 0;
}

.scope-materials h4 {
  margin-bottom: var(--fa-space-2);
}

.exception-group {
  padding: var(--fa-space-3) 0;
  border-bottom: 1px solid var(--fa-border-subtle);
}

.exception-group-collapsible > summary { display: flex; flex-wrap: wrap; gap: var(--fa-space-2); align-items: center; }
.compact-exception { padding-block: var(--fa-space-2); }
.compact-exception p { margin-block: var(--fa-space-1); }
.coverage-blocks { padding-inline-start: var(--fa-space-5); margin-block: var(--fa-space-2); }
.coverage-blocks li { padding-block: var(--fa-space-1); color: var(--fa-text-2); font-size: var(--fa-font-sm); }
.pending-group { padding-block: var(--fa-space-2); border-bottom: 1px solid var(--fa-border-subtle); }
.pending-group h4 { margin-block: var(--fa-space-2); }
.pending-group .requirement { padding-block: var(--fa-space-2); }
.density-compact .requirement,
.density-compact .exception-item { padding-block: var(--fa-space-2); }
.density-compact .requirement dl,
.density-compact .requirement-tags { margin-block-end: var(--fa-space-1); }
.density-compact .plan-evidence { margin-block-start: var(--fa-space-1); }
.density-compact .plan-evidence .quote { padding: var(--fa-space-2); }
.density-compact .outline-detail { padding: var(--fa-space-3); }

.exception-group h4 {
  display: flex;
  flex-wrap: wrap;
  gap: var(--fa-space-2);
  align-items: center;
}

.exception-item {
  padding: var(--fa-space-3) 0;
  border-bottom: 1px solid var(--fa-border-subtle);
}

.quote {
  padding-left: var(--fa-space-3);
  color: var(--fa-text-2);
  white-space: pre-wrap;
  border-left: 2px solid var(--fa-border);
}

.notice {
  padding: var(--fa-space-3) var(--fa-space-4);
  color: var(--el-color-warning-dark-2);
  background: var(--el-color-warning-light-9);
  border-left: 2px solid var(--el-color-warning);
  border-radius: var(--fa-radius-sm);
}

.danger {
  color: var(--el-color-danger);
  background: var(--el-color-danger-light-9);
  border-color: var(--el-color-danger);
}

.source-entry {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 220px;
  background: var(--fa-surface);
  border: 1px solid var(--fa-border);
  border-radius: var(--fa-radius-md);
}

.source-entry .pane-head {
  padding: var(--fa-space-3) var(--fa-space-4);
  border-bottom: 1px solid var(--fa-border);
}

.source-entry-body {
  display: grid;
  flex: 1;
  gap: var(--fa-space-3);
  align-content: center;
  justify-items: center;
  padding: var(--fa-space-6);
  text-align: center;
}

.source-entry-body p {
  color: var(--fa-text-2);
}

.source-dialog-scroll {
  max-height: min(70vh, 720px);
  padding: var(--fa-space-2) 0;
  overflow: auto;
  overscroll-behavior: contain;
  background: var(--fa-surface-2);
}

.source-pagination {
  display: flex;
  flex-wrap: wrap;
  gap: var(--fa-space-3);
  align-items: center;
  justify-content: space-between;
  padding: var(--fa-space-3) 0;
  color: var(--fa-text-2);
  border-bottom: 1px solid var(--fa-border);
}

.source-block {
  scroll-margin-block: var(--fa-space-3);
  border-radius: var(--fa-radius-sm);
}

.source-block.is-anchor {
  padding-inline: var(--fa-space-3);
  background: var(--el-color-primary-light-9);
}

.source-text {
  padding: var(--fa-space-3) 0;
  margin: 0;
  font-size: var(--fa-font-md);
  line-height: 1.9;
  color: var(--fa-text-1);
  overflow-wrap: anywhere;
  white-space: pre-wrap;
  user-select: text;
}

.gap-notice {
  padding-left: var(--fa-space-3);
  color: var(--el-color-warning-dark-2);
  border-left: 2px solid var(--el-color-warning);
}

.code,
pre {
  font-size: var(--fa-font-xs);
  overflow-wrap: anywhere;
}

pre {
  max-height: 360px;
  padding: var(--fa-space-3);
  overflow: auto;
  white-space: pre-wrap;
}

summary {
  padding: var(--fa-space-2) 0;
  cursor: pointer;
}

.el-form {
  margin: var(--fa-space-4) 0;
}

.el-select {
  width: 100%;
}

.file-input {
  display: none;
}

@media (width <= 1024px) {
  .outline-workbench {
    grid-template-columns: 1fr;
  }

  .two-column {
    grid-template-columns: minmax(0, 1fr);
  }

  .coverage-grid,
  .scope-grid {
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 140px), 1fr));
  }
}

@media (width <= 800px) {
  .bid-response,
  .panel {
    padding: var(--fa-space-3);
  }

  .steps {
    display: flex;
    overflow-x: auto;
  }

  .steps button {
    flex-shrink: 0;
    white-space: nowrap;
  }

  .header-actions .header-popover {
    inset-inline: 0 auto;
  }

  .next-action {
    align-items: stretch;
  }

  .next-action > .el-button {
    width: 100%;
    margin-inline-start: 0;
  }

  .coverage-grid,
  .scope-grid {
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 120px), 1fr));
  }

  .outline-node {
    padding-inline-start: var(--fa-space-4);
  }

  .source-pagination .actions {
    width: 100%;
  }

  .source-pagination .actions .el-button {
    flex: 1;
    margin-inline-start: 0;
  }
}
</style>

<style lang="scss">
.source-dialog.el-dialog {
  display: flex;
  flex-direction: column;
  height: min(86dvh, 940px);
  max-height: calc(100dvh - 32px);
  margin: 16px auto !important;
  overflow: hidden;
}

.source-dialog .el-dialog__body {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-height: 0;
  padding: 0 var(--fa-space-5) var(--fa-space-3) !important;
  overflow: hidden;
}

.source-dialog .el-dialog__footer {
  flex: 0 0 auto;
  padding: var(--fa-space-3) var(--fa-space-5) !important;
}

.source-dialog .source-dialog-scroll {
  flex: 1 1 auto;
  min-height: 0;
  max-height: none;
}

.source-dialog .el-button.is-link {
  min-height: 32px;
  padding-inline: var(--fa-space-2);
  font-weight: 600;
  color: var(--el-color-primary);
  text-decoration-color: transparent;
  text-underline-offset: 3px;
}

.source-dialog .el-button.is-link:hover {
  color: var(--el-color-primary-dark-2);
  text-decoration: underline;
  text-underline-offset: 3px;
  background: var(--el-color-primary-light-9);
}

.source-dialog .el-button.is-link:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: 2px;
}

@media (width <= 800px) {
  .source-dialog.el-dialog {
    width: calc(100vw - 24px) !important;
    height: 94dvh;
    margin: 3dvh auto !important;
  }

  .source-dialog .el-dialog__body {
    padding-inline: var(--fa-space-3) !important;
  }

  .source-dialog .el-dialog__footer {
    padding-inline: var(--fa-space-3) !important;
  }
}
</style>
