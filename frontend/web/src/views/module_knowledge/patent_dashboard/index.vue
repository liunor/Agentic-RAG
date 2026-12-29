<template>
  <PatentLayout title="专利指标总览">
    <el-card>
      <div class="bar">
        <h2>离线评测 · 关键事实保留</h2>
        <input ref="fileInput" hidden type="file" accept=".json" @change="upload" />
        <el-button type="primary" plain @click="fileInput?.click()">导入评测报告 JSON</el-button>
      </div>
      <p v-if="report">
        {{ report.meta.dataset_name }} ·
        <span v-if="report.meta.eval_time">{{ report.meta.eval_time }} · </span>
        {{ samples.length }} 条样本，{{ anchored.length }} 条有事实锚点
      </p>
      <p>
        仅统计报告中的有效样本均值。示例数据不能作为专利效果证明，缺少锚点明细的样本不计入保留率。
      </p>
      <div class="metrics">
        <div v-for="(value, label) in metrics" :key="label">
          {{ label }}<strong>{{ percent(value) }}</strong>
          <el-progress
            v-if="value != null"
            :percentage="Math.round(value * 100)"
            :show-text="false"
          />
        </div>
      </div>
      <el-collapse v-if="samples.length">
        <el-collapse-item
          v-for="(s, i) in samples"
          :key="i"
          :title="s.question + '　·　答案保留率 ' + percent(s.fact_trace?.answer_retention)"
        >
          <p>{{ s.actual_answer }}</p>
          <el-table
            :data="(s.fact_trace?.anchors ?? []).map((anchor) => ({ anchor }))"
            empty-text="无锚点明细"
          >
            <el-table-column prop="anchor" label="参考事实" />
            <el-table-column label="检索上下文"
              ><template #default="{ row }">{{
                s.fact_trace?.context_hit?.includes(row.anchor) ? "命中" : "遗漏"
              }}</template></el-table-column
            >
            <el-table-column label="最终回答"
              ><template #default="{ row }"
                ><el-tag
                  :type="s.fact_trace?.answer_hit?.includes(row.anchor) ? 'success' : 'danger'"
                  >{{ s.fact_trace?.answer_hit?.includes(row.anchor) ? "保留" : "遗漏" }}</el-tag
                ></template
              ></el-table-column
            >
          </el-table>
        </el-collapse-item>
      </el-collapse>
    </el-card>
    <el-card>
      <div class="bar">
        <h2>在线运行 · {{ runs.length }} 次问答</h2>
        <el-button type="primary" @click="$router.push('/patent/trace')">发起问答</el-button>
      </div>
      <p>
        记录仅保留在当前页面会话，刷新后清空。置信度及预算裁剪按判定轮次统计，耗时包含网络传输。
      </p>
      <div class="metrics">
        <div>
          平均置信度<strong>{{ avg(gates.map((e) => e.score))?.toFixed(3) ?? "—" }}</strong>
        </div>
        <div>
          BM25 补召回<strong
            >{{
              runs.some((r) => r.traced)
                ? events.filter((e) => e.stage === "supplement").length
                : "—"
            }}
            次</strong
          >
        </div>
        <div>
          平均预算裁剪<strong
            >{{ avg(gates.map((e) => e.removed))?.toFixed(0) ?? "—" }} 字符</strong
          >
        </div>
        <div>
          平均耗时<strong>{{ avg(runs.map((r) => r.elapsed))?.toFixed(0) ?? "—" }} ms</strong>
        </div>
      </div>
      <p v-if="gates.length">
        置信度分布　<span v-for="(name, band) in bands" :key="band"
          >{{ name }} {{ gates.filter((e) => e.band === band).length }} 轮　</span
        >
      </p>
      <el-table :data="runs" empty-text="暂无记录，可发起一次问答">
        <el-table-column prop="question" label="问题" min-width="170" />
        <el-table-column label="各轮置信度" min-width="115"
          ><template #default="{ row }">{{ scores(row.events) }}</template></el-table-column
        >
        <el-table-column prop="elapsed" label="耗时 (ms)" width="110" />
        <el-table-column width="100"
          ><template #default="{ $index }"
            ><el-button
              link
              type="primary"
              @click="
                selected = $index;
                $router.push('/patent/trace');
              "
              >查看过程</el-button
            ></template
          ></el-table-column
        >
      </el-table>
    </el-card>
  </PatentLayout>
</template>
<script setup lang="ts">
import { computed, ref } from "vue";
import { ElMessage } from "element-plus";
import PatentLayout from "../PatentLayout.vue";
import { report, loadReport, runs, selected, bands, percent } from "../patent";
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
const events = computed(() => runs.value.flatMap((r) => r.events));
const gates = computed(() => events.value.filter((e) => e.stage === "gate"));
function scores(list: typeof events.value) {
  return (
    list
      .filter((e) => e.stage === "gate")
      .map((e) => e.score?.toFixed(3))
      .join(" / ") || "—"
  );
}
</script>
<style scoped>
.metrics {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 195px), 1fr));
  gap: 12px;
  margin: 18px 0;
}
.metrics div {
  background: var(--el-fill-color-light);
  padding: 18px;
  border-radius: 10px;
}
strong {
  display: block;
  font-size: 24px;
  margin: 10px 0;
}
</style>
