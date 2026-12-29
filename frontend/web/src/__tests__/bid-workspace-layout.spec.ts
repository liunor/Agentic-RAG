import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const readSource = (relative: string) => readFileSync(new URL(relative, import.meta.url), "utf8").replace(/\r\n/g, "\n");

const workspaceSource = readSource("../views/module_bid/index.vue");
const runPanelSource = readSource("../views/module_bid/components/BidRunPanel.vue");
const documentPanelSource = readSource("../views/module_bid/components/BidDocumentPanel.vue");

/** 取出选择器对应的 CSS 声明块（支持嵌套花括号）。 */
function cssBlock(source: string, selector: string) {
  const index = source.indexOf(selector);
  if (index < 0) return "";
  const start = source.indexOf("{", index);
  if (start < 0) return "";
  let depth = 0;
  for (let i = start; i < source.length; i += 1) {
    if (source[i] === "{") depth += 1;
    if (source[i] === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(start + 1, i);
    }
  }
  return "";
}

describe("投标工作区布局约束", () => {
  it("单个招标文件以紧凑工具栏显示，不占用独立分析列", () => {
    expect(documentPanelSource).toMatch(/class="bid-document-toolbar"/);
    expect(documentPanelSource).toMatch(/currentMain/);
    expect(workspaceSource).not.toMatch(/class="bid-document-panel"/);
    expect(workspaceSource).not.toMatch(/class="bid-analysis-grid"/);
    expect(workspaceSource).toMatch(/<BidDocumentPanel[\s\S]*?@uploaded="handleDocumentUploaded"/);
  });

  it("自动分析面板在工具栏后全宽显示，高度由内容决定", () => {
    const panel = cssBlock(workspaceSource, ".bid-run-panel {");
    expect(panel).toMatch(/flex:\s*0 0 auto/);
    expect(panel).toMatch(/width:\s*100%/);
    expect(panel).toMatch(/min-width:\s*0/);
    expect(panel).not.toMatch(/(?:min-)?height:/);
    expect(panel).not.toMatch(/display:\s*flex/);
    expect(workspaceSource).toMatch(/<BidDocumentPanel[\s\S]*?<div ref="runPanelElement" class="bid-run-panel">/);
    expect(workspaceSource.match(/\.bid-run-panel\s*\{/g)).toHaveLength(1);
    expect(workspaceSource).not.toMatch(/\.bid-document-panel|\.bid-run-panel\s+:deep/);
    expect(workspaceSource.match(/<BidRunPanel[^>]*>/)?.[0]).not.toMatch(/h-full/);
    expect(runPanelSource).toMatch(/<ElCard class="fa-card w-full min-w-0"/);
    expect(runPanelSource).not.toMatch(/h-full|min-height:/);
  });

  it("工作区内容自身滚动，单文件工具栏下方主面板可收缩", () => {
    const content = cssBlock(workspaceSource, ".bid-workspace-content");
    expect(content).toMatch(/overflow:\s*auto/);
    expect(content).toMatch(/min-width:\s*0/);
    expect(content).toMatch(/min-height:\s*0/);
  });

  it("运行面板按钮行可换行，文件名不会横向溢出", () => {
    expect(runPanelSource).toMatch(/class="flex flex-wrap gap-2"/);
    expect(runPanelSource).toMatch(/class="min-w-0 break-words text-sm font-medium"/);
  });

  it("解析报告从按钮打开弹窗，替换旧矩阵工作台", () => {
    expect(runPanelSource).toMatch(/解析结果/);
    expect(runPanelSource).toMatch(/@click="openResults"/);
    expect(runPanelSource).toMatch(/"open-results": \[snapshotId: number\]/);
    expect(workspaceSource).toMatch(/@open-results="openAnalysisResults"/);
    expect(workspaceSource).toMatch(/title="解析报告"/);
    expect(workspaceSource).toMatch(/<BidPrepReportDialog/);
    expect(workspaceSource).toMatch(/:snapshot-id="resultSnapshotId"/);
    expect(workspaceSource).not.toMatch(/BidRequirementWorkbench|BidAdjudicationDrawer|BidGapTriageDrawer/);
  });

  it("分析进行中用页面级遮罩罩住整个投标工作区", () => {
    expect(workspaceSource).toMatch(/v-loading="runMaskActive"/);
    expect(workspaceSource).toMatch(/:element-loading-text="runMaskText"/);
    expect(workspaceSource).toMatch(/element-loading-background="rgba\(255, 255, 255, 0\.72\)"/);
    expect(workspaceSource).toMatch(/@mask-change="handleRunMaskChange"/);
    expect(workspaceSource).toMatch(/const runMaskActive = ref\(false\)/);
    expect(workspaceSource).toMatch(/const runMaskText = ref\(""\)/);
    // 切换项目必须先撤掉旧项目的遮罩，再由运行面板下发新项目的状态。
    const projectWatcher = workspaceSource.slice(workspaceSource.indexOf("watch(activeProjectId"));
    expect(projectWatcher).toMatch(/runMaskActive\.value = false/);
    expect(projectWatcher).toMatch(/runMaskText\.value = ""/);
  });
});
