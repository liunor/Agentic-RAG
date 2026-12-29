<template>
  <ElCard class="fa-card w-full min-w-0" body-class="flex flex-col gap-3 p-3">
    <p class="min-w-0 break-words text-sm font-medium">{{ currentDocument?.filename || "先上传完整招标文件" }}</p>
    <div class="flex flex-wrap gap-2">
      <ElButton v-hasPerm="['module_bid:run:create']" type="primary" :loading="submitting" :disabled="!currentDocumentId || active" @click="submit(false)">自动分析</ElButton>
      <ElButton v-if="run && !active" v-hasPerm="['module_bid:run:create']" :loading="submitting" :disabled="!currentDocumentId" @click="submit(true)">重新分析</ElButton>
      <ElButton :loading="loading" @click="restore">刷新状态</ElButton>
      <ElButton v-if="run?.result?.snapshot_id != null" type="success" plain @click="openResults">解析结果</ElButton>
    </div>
    <div v-if="run" class="bid-run-status" role="status">
      <FaStatusTag :label="statusLabel" :type="statusTagType" size="small" />
      <span v-if="active" class="bid-run-status__activity" aria-hidden="true">
        <span v-for="dot in 3" :key="dot" class="bid-run-status__activity-dot" />
      </span>
      <span v-if="phaseLabel" class="bid-run-status__phase">{{ phaseLabel }}</span>
      <span v-if="elapsedLabel" class="bid-run-status__elapsed">{{ elapsedLabel }}</span>
    </div>
    <div class="bid-run-process">
      <p class="bid-run-process__hint">{{ t("common.bid.runProcess.overview") }}</p>
      <div v-if="progressVisible" class="bid-run-process__progress">
        <div class="bid-run-process__progress-head">
          <span class="bid-run-process__progress-title">{{ t("common.bid.runProcess.progress") }}</span>
          <span class="bid-run-process__progress-value">
            {{ t("common.bid.runProcess.progressValue", { current: doneStageCount, total: RUN_STEP_TOTAL }) }}
          </span>
        </div>
        <div
          class="bid-run-process__track"
          role="progressbar"
          :aria-label="t('common.bid.runProcess.progress')"
          aria-valuemin="0"
          :aria-valuemax="RUN_STEP_TOTAL"
          :aria-valuenow="doneStageCount"
        >
          <span class="bid-run-process__fill" :style="{ width: progressFill }" />
        </div>
        <div v-if="batchProgress" class="bid-run-process__batch">
          <span class="bid-run-process__batch-text">
            {{ t("common.bid.runProcess.batchProgress", { done: batchProgress.done, total: batchProgress.total }) }}
          </span>
          <span class="bid-run-process__batch-bar" aria-hidden="true">
            <span class="bid-run-process__batch-fill" :style="{ width: batchFill }" />
          </span>
        </div>
      </div>
      <ol v-if="progressVisible" class="bid-run-process__steps" :aria-label="t('common.bid.runProcess.label')">
        <li
          v-for="step in runSteps"
          :key="step.stage"
          class="bid-run-process__step"
          :class="`is-${step.state}`"
          :aria-current="step.state === 'current' ? 'step' : undefined"
        >
          <span class="bid-run-process__marker" aria-hidden="true">
            <Check v-if="step.state === 'done'" class="bid-run-process__marker-icon" />
          </span>
          <span class="bid-run-process__label">{{ runStageLabel(step.stage, t) }}</span>
        </li>
      </ol>
    </div>
    <ElAlert v-if="run?.error_msg" type="warning" :closable="false" :title="run.error_msg" />
    <p v-if="run?.result?.item_count != null">应标事项：{{ run.result.item_count }}；重点标记可能漏项：{{ run.result.marker_omission_count ?? 0 }}</p>
  </ElCard>
</template>

<script setup lang="ts">
import BidRunAPI, { type BidRunStatus, type BidRunStatusValue } from "@/api/module_bid/run";
import BidTenderAPI from "@/api/module_bid/tender";
import type { BidTenderDocumentOut } from "@/api/module_bid/types";
import { Check } from "@element-plus/icons-vue";
import { RUN_PROCESS_STAGES, RUN_STATUS_TAG, runStageLabel, runStatusLabel } from "../labels";
import { elapsedSince, formatElapsedDuration } from "../run-timing";

const props = defineProps<{ projectId: number; documentRevision?: number; autoRunDocumentId?: number | null }>();
const { t } = useI18n();
const emit = defineEmits<{
  "analysis-ready": [];
  "open-results": [snapshotId: number];
  /** 页面级遮罩状态：运行中由父页面遮住整个投标工作区。 */
  "mask-change": [state: { active: boolean; text: string }];
}>();
const documents = ref<BidTenderDocumentOut[]>([]);
const run = ref<BidRunStatus | null>(null);
const submitting = ref(false);
const loading = ref(false);
const elapsedSeconds = ref<number | null>(null);
const active = computed(() => ["pending", "running"].includes(run.value?.status ?? ""));
const currentDocument = computed(() => documents.value.find((item) => item.id === currentDocumentId.value) ?? null);
const currentDocumentId = computed(() => props.autoRunDocumentId ?? run.value?.document_id ?? documents.value[0]?.id ?? null);
const statusLabel = computed(() => runStatusLabel(run.value?.status));
const statusTagType = computed(() => RUN_STATUS_TAG[run.value?.status as BidRunStatusValue] ?? "info");
/** 阶段总数：与后端下发的活动阶段序列一致。 */
const RUN_STEP_TOTAL = RUN_PROCESS_STAGES.length;

/** 阶段步进状态：完成 / 进行中 / 待办。 */
type RunStepState = "done" | "current" | "pending";

interface RunStep {
  stage: string;
  state: RunStepState;
}

/**
 * 按 run.stage 在阶段序列中的序号推导步进状态：
 * completed（或 status=completed）视为全部完成；blocked/failed 与未知阶段不猜测进度。
 */
const stageStates = computed<RunStepState[]>(() => {
  const stage = run.value?.stage;
  const status = run.value?.status;
  const all = (state: RunStepState): RunStepState[] => RUN_PROCESS_STAGES.map(() => state);
  if (stage === "completed" || status === "completed") return all("done");
  if (stage === "blocked" || stage === "failed" || status === "blocked" || status === "failed") return all("pending");
  const index = stage ? RUN_PROCESS_STAGES.findIndex((item) => item === stage) : -1;
  if (index < 0) return all("pending");
  return RUN_PROCESS_STAGES.map((_, position): RunStepState => {
    if (position < index) return "done";
    if (position === index) return active.value ? "current" : "done";
    return "pending";
  });
});

/** 每个阶段的展示状态，供步骤列表渲染。 */
const runSteps = computed<RunStep[]>(() =>
  RUN_PROCESS_STAGES.map((stage, index) => ({ stage, state: stageStates.value[index] ?? "pending" })),
);

/** 已完成阶段数；进度条按「已完成阶段数 / 总阶段数」填充，不推算百分比以外的信息。 */
const doneStageCount = computed(() => stageStates.value.filter((state) => state === "done").length);

/** 进度条只在运行中出现：完成后收起 8 阶段细节，结论由状态标签与「解析结果」按钮表达。 */
const progressVisible = computed(() => {
  const status = run.value?.status;
  if (!run.value) return false;
  return status === "pending" || status === "running";
});

/** 进度条填充宽度：已完成阶段数 / 总阶段数。 */
const progressFill = computed(() => `${(doneStageCount.value / RUN_STEP_TOTAL) * 100}%`);

/** 批次级进度只在「分批抽取应标事项」阶段成立：其余阶段没有批次概念。 */
const BATCH_STAGE = "calling_model";
/** 后端批次进度格式：done/total（如 "3/12"）；格式不符视为无数据。 */
const BATCH_DETAIL_PATTERN = /^(\d+)\/(\d+)$/;
/** 终态不再展示批次条：流程已结束或失败，继续展示会暗示还在推进。 */
const TERMINAL_STATUSES: BidRunStatusValue[] = ["completed", "blocked", "failed"];

interface BatchProgress {
  done: number;
  total: number;
}

/**
 * 批次进度：后端在 calling_model 阶段下发 "done/total"。
 * 字段缺失、格式不符或总数为 0 时返回 null，界面不渲染也不占位。
 */
const batchProgress = computed<BatchProgress | null>(() => {
  const current = run.value;
  if (!current || current.stage !== BATCH_STAGE) return null;
  if (TERMINAL_STATUSES.includes(current.status)) return null;
  const matched = BATCH_DETAIL_PATTERN.exec(current.stage_detail ?? "");
  if (!matched) return null;
  const done = Number(matched[1]);
  const total = Number(matched[2]);
  if (!Number.isInteger(done) || !Number.isInteger(total) || total <= 0) return null;
  return { done, total };
});

/** 批次条填充宽度：done/total，夹在 0–100% 之间，异常数据不会撑破容器。 */
const batchFill = computed(() => {
  const batch = batchProgress.value;
  if (!batch) return "0%";
  const ratio = Math.min(1, Math.max(0, batch.done / batch.total));
  return `${ratio * 100}%`;
});

/** 阶段只在运行中展示：终态由状态标签与错误提示表达。 */
const phaseLabel = computed(() => (active.value ? runStageLabel(run.value?.stage, t) : ""));
/** 已用时长来自后端 started_at 与当前时钟，不做进度或剩余时间推算。 */
const elapsedLabel = computed(() => {
  if (!active.value || elapsedSeconds.value == null) return "";
  return `已用 ${formatElapsedDuration(elapsedSeconds.value)}`;
});

/**
 * 页面级遮罩文案：只由已收录的 i18n 词条拼装，
 * 不含百分比与预计完成时间（运行契约硬约束）。
 */
const maskState = computed<{ active: boolean; text: string }>(() => {
  if (!active.value) return { active: false, text: "" };
  const parts: string[] = [];
  const status = run.value?.status;
  if (status) parts.push(t(`common.bid.runStatus.${status}`));
  const stage = runStageLabel(run.value?.stage, t);
  if (stage) parts.push(stage);
  parts.push(t("common.bid.runProcess.progressValue", { current: doneStageCount.value, total: RUN_STEP_TOTAL }));
  if (elapsedLabel.value) parts.push(elapsedLabel.value);
  const batch = batchProgress.value;
  if (batch) parts.push(t("common.bid.runProcess.batchProgress", { done: batch.done, total: batch.total }));
  return { active: true, text: parts.join(" · ") };
});

/** 把遮罩状态同步给父页面；用时每秒推进，遮罩文案随之刷新。 */
function emitMask() {
  emit("mask-change", maskState.value);
}

// 首次挂载即下发一次：父页面的遮罩初始状态必须来自运行面板，而不是各自的默认值。
watch(maskState, emitMask, { immediate: true });

let timer: ReturnType<typeof setTimeout> | undefined;
let ticker: ReturnType<typeof setInterval> | undefined;
let generation = 0;
let enabled = true;

function stop() { if (timer) clearTimeout(timer); timer = undefined; }
function stopTicker() { if (ticker) clearInterval(ticker); ticker = undefined; }
function openResults() {
  const snapshotId = run.value?.result?.snapshot_id;
  if (snapshotId != null) emit("open-results", snapshotId);
}
function refreshElapsed() {
  elapsedSeconds.value = elapsedSince(run.value?.started_at);
  if (!active.value) stopTicker();
}
/** 用时计时器只在运行中存活，并随 KeepAlive 的激活/停用一起开关。 */
function syncTicker() {
  if (!enabled || !active.value) { stopTicker(); return; }
  if (ticker) return;
  ticker = setInterval(refreshElapsed, 1000);
}
function accept(value: BidRunStatus | null) {
  const previous = run.value;
  run.value = value;
  elapsedSeconds.value = active.value ? elapsedSince(value?.started_at) : null;
  if (value && !["pending", "running"].includes(value.status) && (previous?.id !== value.id || previous.status !== value.status)) emit("analysis-ready");
  stop();
  if (enabled && active.value) timer = setTimeout(poll, 1500);
  syncTicker();
}
async function poll() {
  if (!enabled || !run.value) return;
  const current = generation;
  const id = run.value.id;
  try {
    const response = await BidRunAPI.detail(id);
    if (enabled && current === generation) accept(response.data.data);
  } catch {
    if (enabled && current === generation) timer = setTimeout(poll, 3000);
  }
}
async function restore() {
  const current = ++generation;
  stop(); loading.value = true;
  try {
    const [files, latest] = await Promise.all([BidTenderAPI.page({ project_id: props.projectId, page_no: 1, page_size: 100 }), BidRunAPI.latest(props.projectId)]);
    if (current !== generation || !enabled) return;
    documents.value = files.data.data?.items ?? [];
    accept(latest.data.data ?? null);
  } finally { if (current === generation) loading.value = false; }
}
async function submit(newRun = false) {
  const documentId = currentDocumentId.value;
  if (!documentId || submitting.value || active.value) return;
  const projectId = props.projectId;
  submitting.value = true;
  try {
    const response = await BidRunAPI.submit(projectId, { document_id: documentId, submit_key: newRun ? crypto.randomUUID() : `full-document:${projectId}:${documentId}` });
    // 提交结果必须落库：页面被切走（KeepAlive 停用）时同样要记住这次运行，
    // 否则回到页面会误判为「没有运行」而再次提交，撞上后端 409「该文件正在分析」。
    // 只有项目已经切换时才丢弃过期响应；轮询仍由 accept() 内部的 enabled 开关控制。
    if (props.projectId === projectId) accept(response.data.data);
  } finally { submitting.value = false; }
}
watch(() => [props.projectId, props.documentRevision], restore, { immediate: true });
watch(() => props.autoRunDocumentId, async (id) => { if (id) { await restore(); await submit(); } });
onMounted(() => syncTicker());
onActivated(() => { enabled = true; syncTicker(); emitMask(); void restore(); });
onDeactivated(() => { enabled = false; generation++; stop(); stopTicker(); });
onBeforeUnmount(() => { enabled = false; generation++; stop(); stopTicker(); });
</script>

<style lang="scss" scoped>
.bid-run-process {
  display: flex;
  flex-direction: column;
  gap: var(--fa-space-2);
  min-width: 0;
}

.bid-run-process__hint {
  margin: 0;
  font-size: var(--fa-font-sm);
  color: var(--fa-text-3);
}

.bid-run-process__progress {
  display: flex;
  flex-direction: column;
  gap: var(--fa-space-1, 4px);
  min-width: 0;
}

.bid-run-process__progress-head {
  display: flex;
  gap: var(--fa-space-2, 8px);
  align-items: center;
  justify-content: space-between;
}

.bid-run-process__progress-title,
.bid-run-process__progress-value {
  font-size: var(--fa-font-sm);
}

.bid-run-process__progress-title {
  color: var(--fa-text-2);
}

.bid-run-process__progress-value {
  font-variant-numeric: tabular-nums;
  color: var(--fa-text-3);
}

.bid-run-process__track {
  height: 6px;
  overflow: hidden;
  border-radius: var(--fa-radius-pill, 999px);
  background-color: var(--el-fill-color-light);
}

.bid-run-process__fill {
  display: block;
  height: 100%;
  border-radius: inherit;
  background-color: var(--el-color-primary);
  transition: width 0.3s ease;
}

/* 批次级进度：主进度条下方的次级信息，比主条更细、更淡、更短，不与「已完成 n/8」争重心。 */
.bid-run-process__batch {
  display: flex;
  align-items: center;
  gap: var(--fa-space-2, 8px);
  min-width: 0;
}

.bid-run-process__batch-text {
  flex: 0 0 auto;
  font-size: var(--fa-font-xs);
  line-height: 1.4;
  color: var(--fa-text-3);
  /* 等宽数字：批次号跳动时不改变文字宽度。 */
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.bid-run-process__batch-bar {
  /* 刻意收窄：次级条永远短于主进度条，保持主次层级。 */
  flex: 0 1 160px;
  min-width: 0;
  height: 4px;
  overflow: hidden;
  border-radius: var(--fa-radius-pill, 999px);
  background-color: var(--el-fill-color-lighter);
}

.bid-run-process__batch-fill {
  display: block;
  height: 100%;
  border-radius: inherit;
  /* 低饱和：主色按透明度混入轨道，深浅色主题下都保持克制。 */
  background-color: color-mix(in srgb, var(--el-color-primary) 55%, transparent);
  transition: width 0.3s ease;
}

.bid-run-process__steps {
  display: flex;
  flex-wrap: wrap;
  gap: var(--fa-space-2) var(--fa-space-4);
  margin: 0;
  padding: 0;
  list-style: none;
  counter-reset: run-stage;
}

.bid-run-process__step {
  display: flex;
  gap: var(--fa-space-2, 8px);
  align-items: center;
  min-width: 0;
  font-size: var(--fa-font-sm);
  color: var(--fa-text-3);
  counter-increment: run-stage;
}

.bid-run-process__marker {
  display: inline-grid;
  flex: 0 0 auto;
  place-items: center;
  width: 18px;
  height: 18px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 50%;
  color: var(--fa-text-3);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  line-height: 1;

  &::before {
    content: counter(run-stage);
  }
}

.bid-run-process__marker-icon {
  width: 12px;
  height: 12px;
}

.bid-run-process__label {
  min-width: 0;
  overflow-wrap: anywhere;
}

.bid-run-process__step.is-done {
  color: var(--fa-text-2);
}

.bid-run-process__step.is-done .bid-run-process__marker {
  border-color: transparent;
  color: var(--el-color-success);
  background-color: var(--el-color-success-light-8);

  &::before {
    content: none;
  }
}

.bid-run-process__step.is-current {
  font-weight: 600;
  color: var(--el-color-primary);
}

.bid-run-process__step.is-current .bid-run-process__marker {
  border-color: var(--el-color-primary);
  color: var(--el-color-primary);
  animation: bid-run-step-pulse 1.6s ease-out infinite;
}

@keyframes bid-run-step-pulse {
  0% {
    box-shadow: 0 0 0 0 var(--el-color-primary-light-8);
  }

  70% {
    box-shadow: 0 0 0 5px transparent;
  }

  100% {
    box-shadow: 0 0 0 0 transparent;
  }
}

.bid-run-status {
  display: flex;
  flex-wrap: wrap;
  gap: var(--fa-space-2, 8px);
  align-items: center;
}

.bid-run-status__phase {
  font-size: var(--fa-font-sm);
  color: var(--fa-text-2);
}

.bid-run-status__activity {
  display: inline-flex;
  align-items: center;
  gap: var(--fa-space-1, 4px);
  padding-inline: var(--fa-space-1, 4px);
  color: var(--el-color-primary);
}

.bid-run-status__activity-dot {
  width: var(--fa-space-1, 4px);
  height: var(--fa-space-1, 4px);
  border-radius: 50%;
  background-color: currentcolor;
  animation: bid-run-activity 900ms ease-in-out infinite alternate;
}

.bid-run-status__activity-dot:nth-child(2) {
  animation-delay: 150ms;
}

.bid-run-status__activity-dot:nth-child(3) {
  animation-delay: 300ms;
}

@keyframes bid-run-activity {
  to {
    transform: translateY(calc(var(--fa-space-1, 4px) * -1));
  }
}

@media (prefers-reduced-motion: reduce) {
  .bid-run-status__activity-dot {
    animation: none;
  }

  .bid-run-process__step.is-current .bid-run-process__marker {
    animation: none;
  }
}

.bid-run-status__elapsed {
  font-size: var(--fa-font-sm);
  font-variant-numeric: tabular-nums;
  color: var(--fa-text-3);
}
</style>
