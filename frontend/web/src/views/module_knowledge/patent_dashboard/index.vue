<!-- 指标总览：离线评测报告导入 + 在线演示运行统计，挂在「知识库」菜单下。 -->
<template>
  <div class="fa-full-height patent-dashboard">
    <ElCard class="mb-4">
      <template #header>
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex items-center gap-2">
            <span class="font-semibold">离线评测 · 关键事实保留</span>
            <ElTag v-if="report" type="success" effect="plain">已导入</ElTag>
          </div>
          <div class="flex items-center gap-2">
            <input ref="fileInput" hidden type="file" accept=".json" @change="upload" />
            <ElButton type="primary" plain @click="fileInput?.click()">导入评测报告 JSON</ElButton>
          </div>
        </div>
      </template>

      <ElAlert
        class="mb-4"
        type="info"
        :closable="false"
        show-icon
        title="仅统计报告中的有效样本均值。示例数据不能作为专利效果证明，缺少锚点明细的样本不计入保留率。"
      />

      <FaEmptyState
        v-if="!report"
        icon="ri:file-chart-line"
        title="还没有导入评测报告"
        description="先运行 python -m tests.rag_eval.run_eval --fact，再导入生成的 eval_*.json 详细报告。"
      >
        <ElButton type="primary" @click="fileInput?.click()">选择 JSON 报告</ElButton>
      </FaEmptyState>

      <template v-else>
        <div class="mb-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-g-500">
          <span>{{ report.meta.dataset_name }}</span>
          <span v-if="report.meta.eval_time">{{ report.meta.eval_time }}</span>
          <span>{{ samples.length }} 条样本，{{ anchored.length }} 条有事实锚点</span>
        </div>

        <ElRow :gutter="16">
          <ElCol
            v-for="item in offlineStats"
            :key="item.label"
            :xs="24"
            :sm="12"
            :md="12"
            :lg="6"
            :xl="6"
            class="mb-4"
          >
            <FaProgressCard
              v-if="item.value != null"
              :percentage="item.value"
              :title="item.label"
              :icon="item.icon"
              icon-style="bg-theme/12 text-theme"
              color="var(--theme-color)"
            />
            <FaStatCard v-else :label="item.label" value="待评测" hint="没有可用的锚点样本" />
          </ElCol>
        </ElRow>

        <ElCollapse>
          <ElCollapseItem
            v-for="(s, i) in samples"
            :key="i"
            :title="s.question + ' · 答案保留率 ' + percent(s.fact_trace?.answer_retention)"
          >
            <p class="whitespace-pre-wrap">{{ s.actual_answer }}</p>
            <ElTable
              :data="(s.fact_trace?.anchors ?? []).map((anchor) => ({ anchor }))"
              empty-text="无锚点明细"
              size="small"
            >
              <ElTableColumn prop="anchor" label="参考事实" />
              <ElTableColumn label="检索上下文"
                ><template #default="{ row }">{{
                  s.fact_trace?.context_hit?.includes(row.anchor) ? "命中" : "遗漏"
                }}</template></ElTableColumn
              >
              <ElTableColumn label="最终回答"
                ><template #default="{ row }"
                  ><ElTag
                    :type="s.fact_trace?.answer_hit?.includes(row.anchor) ? 'success' : 'danger'"
                    >{{ s.fact_trace?.answer_hit?.includes(row.anchor) ? "保留" : "遗漏" }}</ElTag
                  ></template
                ></ElTableColumn
              >
            </ElTable>
          </ElCollapseItem>
        </ElCollapse>
      </template>
    </ElCard>

    <ElCard>
      <template #header>
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex items-center gap-2">
            <span class="font-semibold">在线运行</span>
            <ElTag effect="plain">{{ liveRuns.length }} 次问答</ElTag>
          </div>
          <ElButton type="primary" @click="openTrace()">发起问答</ElButton>
        </div>
      </template>

      <ElAlert
        class="mb-4"
        type="info"
        :closable="false"
        show-icon
        title="运行记录仅保留在当前页面会话，刷新后清空；从过程页加载的历史会话不会计入在线统计。置信度及预算裁剪按判定轮次统计，耗时包含网络传输。"
      />

      <FaEmptyState
        v-if="!liveRuns.length"
        icon="ri:chat-history-line"
        title="还没有运行记录"
        description="到「单次问答过程」输入一个文旅问题，运行结束后这里会汇总置信度、补召回与耗时。"
      >
        <ElButton type="primary" @click="openTrace()">发起一次问答</ElButton>
      </FaEmptyState>

      <template v-else>
        <ElRow :gutter="16">
          <ElCol
            v-for="item in onlineStats"
            :key="item.label"
            :xs="12"
            :sm="12"
            :md="6"
            :lg="6"
            class="mb-4"
          >
            <FaStatCard :label="item.label" :value="item.value" :hint="item.hint" />
          </ElCol>
        </ElRow>

        <div v-if="gates.length" class="mb-3 flex flex-wrap items-center gap-2 text-sm">
          <span class="text-g-500">置信度分布</span>
          <ElTag
            v-for="(name, band) in bands"
            :key="band"
            :type="bandTypes[band]"
            effect="plain"
            >{{ name }} {{ gates.filter((e) => e.band === band).length }} 轮</ElTag
          >
        </div>

        <ElTable :data="liveRuns" empty-text="暂无记录，可发起一次问答">
          <ElTableColumn prop="question" label="问题" min-width="180" show-overflow-tooltip />
          <ElTableColumn label="各轮置信度" min-width="150">
            <template #default="{ row }">
              <ElTag
                v-for="(g, i) in gateList(row.events)"
                :key="i"
                :type="bandTypes[g.band]"
                size="small"
                class="mr-1"
                >{{ g.score }}</ElTag
              >
              <span v-if="!gateList(row.events).length" class="text-g-500">—</span>
            </template>
          </ElTableColumn>
          <ElTableColumn prop="elapsed" label="耗时 (ms)" width="110" />
          <ElTableColumn label="追踪" width="90">
            <template #default="{ row }">
              <ElTag :type="row.traced ? 'success' : 'info'" size="small">{{
                row.traced ? "已追踪" : "未追踪"
              }}</ElTag>
            </template>
          </ElTableColumn>
          <ElTableColumn width="100">
            <template #default="{ $index }">
              <ElButton link type="primary" @click="openTrace($index)">查看过程</ElButton>
            </template>
          </ElTableColumn>
        </ElTable>
      </template>
    </ElCard>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { useRouter } from "vue-router";
import { ElMessage } from "element-plus";
import { report, loadReport, runs, selected, bands, percent } from "../patent";

const router = useRouter();
const fileInput = ref<HTMLInputElement>();

async function upload() {
  const input = fileInput.value;
  if (!input?.files?.[0]) return;
  try {
    await loadReport(input.files[0]);
    ElMessage.success("评测报告已导入");
  } catch {
    ElMessage.error("无法读取，请使用评测器导出的 JSON 详细报告");
  } finally {
    input.value = "";
  }
}

function openTrace(index?: number) {
  if (typeof index === "number") selected.value = index;
  router.push("/knowledge/patent-trace");
}

const samples = computed(() => report.value?.samples ?? []);
const anchored = computed(() => samples.value.filter((s) => s.fact_trace?.anchors?.length));

function avg(values: (number | null | undefined)[]) {
  const valid = values.filter((n): n is number => typeof n === "number" && Number.isFinite(n));
  return valid.length ? valid.reduce((a, b) => a + b, 0) / valid.length : null;
}

const metrics = computed(() => [
  {
    label: "上下文事实保留率",
    value: avg(anchored.value.map((s) => s.fact_trace?.retrieval_retention)),
    icon: "ri:file-shield-2-line",
  },
  {
    label: "答案事实保留率",
    value: avg(anchored.value.map((s) => s.fact_trace?.answer_retention)),
    icon: "ri:chat-check-line",
  },
  {
    label: "上下文召回率",
    value: avg(samples.value.map((s) => s.scores.context_recall)),
    icon: "ri:search-eye-line",
  },
  {
    label: "上下文精确率",
    value: avg(samples.value.map((s) => s.scores.context_precision)),
    icon: "ri:focus-3-line",
  },
]);

const offlineStats = computed(() =>
  metrics.value.map((item) => ({
    ...item,
    value: item.value == null ? null : Number((item.value * 100).toFixed(1)),
  }))
);

const liveRuns = computed(() => runs.value.filter((run) => !run.historical));
const events = computed(() => liveRuns.value.flatMap((r) => r.events));
const gates = computed(() => events.value.filter((e) => e.stage === "gate"));

const bandTypes: Record<string, "success" | "warning" | "danger"> = {
  high: "success",
  ambiguous: "warning",
  low: "danger",
};

const onlineStats = computed(() => {
  const traced = liveRuns.value.some((r) => r.traced);
  const confidence = avg(gates.value.map((e) => e.score));
  const removed = avg(gates.value.map((e) => e.removed));
  const elapsed = avg(liveRuns.value.map((r) => r.elapsed));
  return [
    {
      label: "平均置信度",
      value: confidence == null ? "—" : confidence.toFixed(3),
      hint: "Mean - λ·Var",
    },
    {
      label: "BM25 补召回",
      value: traced ? String(events.value.filter((e) => e.stage === "supplement").length) : "—",
      hint: "轮次",
    },
    {
      label: "上下文压缩量",
      value: removed == null ? "—" : String(Math.round(removed)),
      hint: "按预算裁剪的字符数",
    },
    {
      label: "平均耗时",
      value: elapsed == null ? "—" : String(Math.round(elapsed)),
      hint: "毫秒（含网络传输）",
    },
  ];
});

function gateList(list: typeof events.value) {
  return list
    .filter((e) => e.stage === "gate")
    .map((e) => ({ score: e.score?.toFixed(3) ?? "—", band: e.band ?? "" }));
}
</script>

<style scoped>
.patent-dashboard {
  overflow-y: auto;
}
.patent-dashboard > :deep(.el-card) {
  flex-shrink: 0;
}
</style>
