<!-- 投标工作台：左侧项目列表 + 招标文件、分析进度与解析报告 -->
<template>
  <div
    v-loading="runMaskActive"
    :element-loading-text="runMaskText"
    element-loading-background="rgba(255, 255, 255, 0.72)"
    class="fa-full-height"
  >
    <FaWorkbench :side-width="260">
      <template #side>
        <BidProjectList v-model="activeProjectId" @changed="handleProjectsChanged" />
      </template>

      <ElCard
        class="fa-card flex min-w-0 flex-1 flex-col"
        body-class="flex min-h-0 flex-1 flex-col p-0"
      >
        <template v-if="activeProject">
          <div class="bid-project-bar">
            <span class="min-w-0 truncate text-[15px] font-semibold">{{ activeProject.name }}</span>
          </div>

          <div class="bid-workspace-content">
            <BidDocumentPanel
              :project-id="activeProject.id!"
              @changed="handleDocumentsChanged"
              @uploaded="handleDocumentUploaded"
            />
            <div ref="runPanelElement" class="bid-run-panel">
              <BidRunPanel
                :project-id="activeProject.id!"
                :document-revision="documentRevision"
                :auto-run-document-id="autoRunDocumentId"
                @analysis-ready="handleAnalysisReady"
                @open-results="openAnalysisResults"
                @mask-change="handleRunMaskChange"
              />
            </div>
            <BidDocumentReader
              :project-id="activeProject.id!"
              :refresh-key="readerRevision"
            />
          </div>

        </template>

        <FaEmptyState
          v-else
          icon="ri:folder-open-line"
          :title="$t('common.bid.noProjectSelected')"
          :description="$t('common.bid.noProjectSelectedDesc')"
        />
      </ElCard>
    </FaWorkbench>

    <BidPrepReportDialog v-model="resultsDialogVisible" title="解析报告" :snapshot-id="resultSnapshotId" @close="clearAnalysisResults" />
  </div>
</template>

<script setup lang="ts">
import { $t } from "@/locales";
import BidProjectAPI from "@/api/module_bid/project";
import type { BidProjectOut } from "@/api/module_bid/types";
import BidPrepReportDialog from "./components/BidPrepReportDialog.vue";
import BidDocumentReader from "./components/BidDocumentReader.vue";

defineOptions({ name: "BidWorkspace", inheritAttrs: false });

const activeProjectId = ref<number | null>(null);
const activeProject = ref<BidProjectOut | null>(null);
const documentRevision = ref(0);
const autoRunDocumentId = ref<number | null>(null);
const readerRevision = ref(0);

const runPanelElement = ref<HTMLElement | null>(null);
const resultsDialogVisible = ref(false);
const resultSnapshotId = ref<number | null>(null);
/** 解析中的页面级遮罩：遮住整个投标工作区，避免运行期间误触其它操作。 */
const runMaskActive = ref(false);
const runMaskText = ref("");

async function loadProject(id: number | null) {
  if (id == null) {
    activeProject.value = null;
    return;
  }
  const res = await BidProjectAPI.detail(id);
  activeProject.value = res.data.data ?? null;
}

watch(activeProjectId, async (value) => {
  autoRunDocumentId.value = null;
  resultsDialogVisible.value = false;
  resultSnapshotId.value = null;
  // 切换项目先撤掉遮罩：旧项目的运行状态不能继续罩在新项目上，
  // 新项目的运行状态由运行面板刷新后重新下发。
  runMaskActive.value = false;
  runMaskText.value = "";
  await loadProject(value);
});

async function handleProjectsChanged() {
  await loadProject(activeProjectId.value);
}

/** 招标文件变化：通知运行面板刷新可提交的版本清单 */
function handleDocumentsChanged() {
  documentRevision.value += 1;
}

function handleDocumentUploaded(documentId: number) {
  autoRunDocumentId.value = documentId;
  documentRevision.value += 1;
  focusRunPanel();
}

function focusRunPanel() {
  runPanelElement.value?.scrollIntoView({ behavior: "smooth", block: "start" });
}

/** 分析结果可用后刷新解析报告与原文阅读器。 */
function handleAnalysisReady() {
  readerRevision.value += 1;
}

/** 运行面板下发页面级遮罩状态（阶段文案 + 已完成阶段数 + 已用时长）。 */
function handleRunMaskChange(state: { active: boolean; text: string }) {
  runMaskActive.value = state.active;
  runMaskText.value = state.text;
}

function openAnalysisResults(snapshotId: number) {
  resultSnapshotId.value = snapshotId;
  resultsDialogVisible.value = true;
}

function clearAnalysisResults() {
  resultSnapshotId.value = null;
}
</script>

<style lang="scss" scoped>
.bid-project-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  align-items: center;
  padding: 10px 16px;
  border-bottom: 1px solid var(--fa-border, #e6e8ec);
}

.bid-workspace-content {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: var(--fa-space-4, 16px);
  min-width: 0;
  min-height: 0;
  padding: var(--fa-space-4, 16px);
  overflow: auto;
  overscroll-behavior: contain;
}

.bid-run-panel {
  flex: 0 0 auto;
  width: 100%;
  min-width: 0;
}
</style>
