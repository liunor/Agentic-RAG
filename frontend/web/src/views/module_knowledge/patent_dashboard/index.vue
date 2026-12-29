<!-- 指标总览：离线评测报告导入 + 在线演示运行统计，挂在「知识库」菜单下。 -->
<template>
  <div class="fa-full-height patent-dashboard">
    <ElCard class="mb-4">
      <template #header>
        <div class="flex flex-wrap items-center justify-between gap-3">
          <span class="font-semibold">离线评测 · 关键事实保留</span>
          <div>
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

      <div v-if="report" class="mb-3 text-sm text-g-500">
        {{ report.meta.dataset_name }}
        <template v-if="report.meta.eval_time"> · {{ report.meta.eval_time }}</template>
        · {{ samples.length }} 条样本，{{ anchored.length }} 条有事实锚点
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
          <FaStatsCard
            :title="item.label"
            :count="item.value"
            :decimals="1"
            :description="item.value == null ? '待评测' : '有效样本均值（%）'"
            icon="ri:file-chart-line"
          />
        </ElCol>
      </ElRow>

      <ElCollapse v-if="samples.length">
        <ElCollapseItem
          v-for="(s, i) in samples"
          :key="i"
          :title="s.question + ' · 答案保留率 ' + percent(s.fact_trace?.answer_retention)"
        >
          <p>{{ s.actual_answer }}</p>
          <ElTable
            :data="(s.fact_trace?.anchors ?? []).map((anchor) => ({ anchor }))"
            empty-text="无锚点明细"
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
    </ElCard>

    <ElCard>
      <template #header>
        <div class="flex flex-wrap items-center justify-between gap-3">
          <span class="font-semibold">在线运行 · {{ runs.length }} 次问答</span>
          <ElButton type="primary" @click="openTrace()">发起问答</ElButton>
        </div>
      </template>

      <ElAlert
        class="mb-4"
        type="info"
        :closable="false"
        show-icon
        title="记录仅保留在当前页面会话，刷新后清空。置信度及预算裁剪按判定轮次统计，耗时包含网络传输。"
      />

      <ElRow :gutter="16">
        <ElCol
          v-for="item in onlineStats"
          :key="item.label"
          :xs="24"
          :sm="12"
          :md="12"
          :lg="6"
          :xl="6"
          class="mb-4"
        >
          <FaStatsCard
            :title="item.label"
            :count="item.value"
            :decimals="item.decimals"
            :description="item.value == null ? '暂无记录' : item.unit"
            icon="ri:pulse-line"
          />
        </ElCol>
      </ElRow>

      <p v-if="gates.length" class="text-sm text-g-500">
        置信度分布 <span v-for="(name, band) in bands" :key="band"
          >{{ name }} {{ gates.filter((e) => e.band === band).length }} 轮 </span
        >
      </p>

      <ElTable :data="runs" empty-text="暂无记录，可发起一次问答">
        <ElTableColumn prop="question" label="问题" min-width="170" />
        <ElTableColumn label="各轮置信度" min-width="115"
          ><template #default="{ row }">{{ scores(row.events) }}</template></ElTableColumn
        >
        <ElTableColumn prop="elapsed" label="耗时 (ms)" width="110" />
        <ElTableColumn width="100"
          ><template #default="{ $index }"
            ><ElButton link type="primary" @click="openTrace($index)">查看过程</ElButton></template
          ></ElTableColumn
        >
      </ElTable>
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

const metrics = computed(() => ({
  上下文事实保留率: avg(anchored.value.map((s) => s.fact_trace?.retrieval_retention)),
  答案事实保留率: avg(anchored.value.map((s) => s.fact_trace?.answer_retention)),
  上下文召回率: avg(samples.value.map((s) => s.scores.context_recall)),
  上下文精确率: avg(samples.value.map((s) => s.scores.context_precision)),
}));

const offlineStats = computed(() =>
  Object.entries(metrics.value).map(([label, value]) => ({
    label,
    value: value == null ? undefined : Number((value * 100).toFixed(1)),
  }))
);

const events = computed(() => runs.value.flatMap((r) => r.events));
const gates = computed(() => events.value.filter((e) => e.stage === "gate"));

const onlineStats = computed(() => {
  const traced = runs.value.some((r) => r.traced);
  const confidence = avg(gates.value.map((e) => e.score));
  const removed = avg(gates.value.map((e) => e.removed));
  const elapsed = avg(runs.value.map((r) => r.elapsed));
  return [
    {
      label: "平均置信度",
      value: confidence == null ? undefined : Number(confidence.toFixed(3)),
      decimals: 3,
      unit: "P_conf",
    },
    {
      label: "BM25 补召回",
      value: traced ? events.value.filter((e) => e.stage === "supplement").length : undefined,
      decimals: 0,
      unit: "次",
    },
    {
      label: "平均预算裁剪",
      value: removed == null ? undefined : Number(removed.toFixed(0)),
      decimals: 0,
      unit: "字符",
    },
    {
      label: "平均耗时",
      value: elapsed == null ? undefined : Number(elapsed.toFixed(0)),
      decimals: 0,
      unit: "ms",
    },
  ];
});

function scores(list: typeof events.value) {
  return (
    list
      .filter((e) => e.stage === "gate")
      .map((e) => e.score?.toFixed(3))
      .join(" / ") || "—"
  );
}
</script>
