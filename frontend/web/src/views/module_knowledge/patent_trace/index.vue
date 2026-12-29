<!-- 单次问答过程：左提问、右实验追踪，复用知识问答的 FaWorkbench / FaSidePanel 布局。 -->
<template>
  <div class="fa-full-height patent-trace-page">
    <FaWorkbench :side-width="400" :side-height="360">
      <template #side>
        <FaSidePanel title="本次问答" class="patent-side">
          <div class="patent-dialog">
            <p v-if="pending || current" class="question">
              {{ pending ? sent : current?.question }}
            </p>
            <ElSkeleton v-if="pending" :rows="5" animated />
            <template v-else-if="current">
              <div class="flex items-center justify-between gap-2">
                <span class="font-semibold">回答</span>
                <span class="text-sm text-g-500"
                  >{{ current.elapsed }} ms · {{ evidence.length }} 条编号证据</span
                >
              </div>
              <div class="answer">
                <template v-for="(piece, i) in answer" :key="i"
                  ><button v-if="piece.id" class="ref" @click="locate('proof-' + piece.id)">
                    {{ piece.text }}</button
                  ><template v-else>{{ piece.text }}</template></template
                >
              </div>
              <span v-if="evidence.length" class="text-sm text-g-500"
                >点击编号查看对应证据。引用由模型标注，请对照原文核实。</span
              >
            </template>
            <FaEmptyState
              v-else
              title="输入问题，查看答案和检索过程"
              description="每次提问独立检索"
            />
          </div>

          <template #footer>
            <ElForm label-position="top" @submit.prevent="submit">
              <ElFormItem label="问题">
                <ElInput
                  v-model="question"
                  type="textarea"
                  :rows="3"
                  placeholder="输入知识库问题，Ctrl + Enter 发送"
                  @keydown.ctrl.enter.prevent="submit"
                />
              </ElFormItem>
              <ElButton
                class="w-full"
                type="primary"
                native-type="submit"
                :loading="pending"
                :disabled="!question.trim()"
                >开始问答</ElButton
              >
              <div class="mt-2 text-sm text-g-500">每次提问独立检索</div>
              <ElAlert
                v-if="error"
                class="mt-2"
                type="error"
                :title="error"
                :closable="false"
                show-icon
              />
            </ElForm>
          </template>
        </FaSidePanel>
      </template>

      <ElCard class="patent-main-card">
        <template #header>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="font-semibold">实验过程</span>
            <span class="text-sm text-g-500">检索 → 折叠 → 事实保留 → 补召回 → 生成</span>
          </div>
        </template>

        <div class="patent-main-scroll">
          <FaEmptyState
            v-if="pending || !current"
            :title="pending ? '正在执行问答' : '等待本次提问'"
            :description="pending ? '完成后展示本次记录' : '输入问题后开始'"
          />
          <ElAlert
            v-else-if="!current.traced"
            type="warning"
            title="未收到追踪，请检查本机 PATENT_TRACE_ENABLED=1"
            :closable="false"
            show-icon
          />
          <div v-else :key="current.question + current.elapsed">
            <ElAlert
              v-if="!rounds.length"
              type="info"
              title="本次没有知识库检索记录"
              :closable="false"
              show-icon
            />
            <template v-for="(round, r) in rounds" :key="r">
              <div class="sub">
                <b>任务 {{ round.task }} · 第 {{ round.round }} 次检索</b> {{ round.query }}
              </div>
              <details class="step">
                <summary>
                  <b>01</b> 匹配叶子 <small>{{ round.groups?.length }} 组</small>
                </summary>
                <p v-if="round.reason">{{ round.reason }}</p>
                <p v-else-if="!round.groups?.length">主索引未返回命中叶子</p>
                <article v-for="g in round.groups" :key="g.parent">
                  <strong>父节点 {{ g.parent || "未关联" }}</strong>
                  <details v-for="leaf in g.leaves" :key="leaf.id" class="row">
                    <summary>
                      {{ leaf.title }} · {{ leaf.source
                      }}<span class="preview"
                        >{{ leaf.text.slice(0, 95) }}{{ leaf.text.length > 95 ? "…" : "" }}</span
                      >
                    </summary>
                    <p>叶子 {{ leaf.id }} 父节点 {{ g.parent || "—" }}</p>
                    <p>
                      稠密排名 {{ leaf.dense ?? "—" }} BM25 排名 {{ leaf.sparse ?? "—" }}<br />RRF
                      融合排序 {{ num(leaf.rrf) }} 原始余弦（置信度） {{ num(leaf.cosine) }}
                    </p>
                    <small
                      >V_embed {{ leaf.embed.join("、") || "正文" }}<br />V_llm {{
                        leaf.llm.join("、") || "正文"
                      }}</small
                    >
                  </details>
                </article>
              </details>
              <details class="step" open>
                <summary>
                  <b>02</b> 判断并执行折叠
                  <small>{{ round.groups?.filter((g) => g.folded && !g.keep).length }} 组替换</small>
                </summary>
                <p v-if="!round.groups?.length">没有叶子参与折叠</p>
                <FoldComparison
                  v-for="(g, k) in round.groups"
                  :key="g.parent"
                  :group="g"
                  :prefix="'leaf-' + r + '-' + k"
                  @locate="locate"
                />
              </details>
              <details class="step" open>
                <summary><b>03</b> Top-K 关键事实</summary>
                <p v-if="!round.groups?.some((g) => g.candidates.length)">
                  本轮没有候选事实评分记录
                </p>
                <template v-for="(g, k) in round.groups" :key="g.parent">
                  <article v-if="g.candidates.length">
                    <small>父节点 {{ g.parent }}</small>
                    <div
                      class="row"
                      v-for="(f, j) in g.candidates.filter((c) => c.selected)"
                      :key="j"
                    >
                      <details>
                        <summary>
                          <ElTag type="success">{{ types[f.kind] || f.kind }}</ElTag
                          > {{ f.content }}
                        </summary>
                        <p>{{ formula(f) }}</p>
                      </details>
                      <div class="source">
                        <ElButton
                          link
                          type="primary"
                          @click="locate('leaf-' + r + '-' + k + '-' + f.node)"
                          >↗ {{ f.source }} · 定位叶子</ElButton
                        >
                      </div>
                    </div>
                    <details>
                      <summary>候选排名 · {{ g.candidates.length }} 句</summary>
                      <p v-for="(f, j) in g.candidates" :key="j">
                        {{ j + 1 }} {{ f.selected ? "入选" : "未入选" }} · {{ f.content
                        }}<br /><small>{{ formula(f) }}</small>
                      </p>
                    </details>
                  </article>
                </template>
              </details>
              <details class="step" open>
                <summary><b>04</b> 置信度与补召回</summary>
                <p v-if="!round.checks.length">本轮未记录置信度判定</p>
                <article v-for="(e, j) in round.checks" :key="j">
                  <template v-if="e.stage === 'gate'">
                    <strong>P_conf {{ num(e.score) }} {{ bands[e.band ?? ""] }}置信度</strong>
                    <template v-if="e.low != null && e.high != null && e.score != null">
                      <div class="scale" :aria-label="'置信度 ' + e.score">
                        <div :style="{ width: position(e.low, e.score) }">低</div>
                        <div
                          :style="{ width: position(e.high - e.low + Math.min(0, e.score), e.score) }"
                        >
                          模糊
                        </div>
                        <div>高</div>
                        <i :style="{ left: position(e.score, e.score) }" />
                      </div>
                      <details>
                        <summary>计算参数</summary>
                        <p>
                          均值 {{ num(e.mean) }} 方差 {{ num(e.variance) }} λ {{ e.penalty
                          }}<br />τ_low {{ e.low }} τ_high {{ e.high }} 预算裁剪
                          {{ e.removed }} 字符
                        </p>
                      </details>
                    </template>
                  </template>
                  <strong v-if="e.stage === 'missing'"
                    >缺失实体 {{ e.entities?.join("、") || "无" }}</strong
                  >
                  <template v-if="e.stage === 'supplement'">
                    <b>第 {{ e.round }} 轮 BM25 补召回 · {{ e.items?.length }} 条</b>
                    <p v-for="(item, n) in e.items" :key="n">
                      {{ item.content }}<br /><small
                        >{{ item.entity }} · BM25 {{ num(item.score) }} · {{ item.source }}</small
                      >
                    </p>
                  </template>
                  <p v-if="e.reason">{{ e.reason }}</p>
                  <details v-if="e.stage === 'fallback'">
                    <summary>降级总结使用的上下文</summary>
                    <pre>{{ e.context }}</pre>
                  </details>
                </article>
              </details>
            </template>
            <details class="step" open>
              <summary>
                <b>05</b> 生成证据 <small>{{ evidence.length }} 条编号证据</small>
              </summary>
              <p v-if="!evidence.length">没有可逐条引用的完整检索证据</p>
              <article v-for="item in evidence" :id="'proof-' + item.id" :key="item.id">
                <b>[{{ item.id }}] {{ types[item.type] || "其他证据" }}</b>
                <p>{{ item.text }}</p>
                <ElButton
                  v-if="item.node && findLeaf(item.node, item.task)"
                  link
                  type="primary"
                  @click="locate(findLeaf(item.node, item.task))"
                  >回到命中叶子 ↗</ElButton
                >
              </article>
              <details v-if="generation?.context">
                <summary>最终生成使用的全部任务结果</summary>
                <pre>{{ generation.context }}</pre>
              </details>
            </details>
          </div>
        </div>
      </ElCard>
    </FaWorkbench>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import FaWorkbench from "@/components/containers/fa-workbench/index.vue";
import FaSidePanel from "@/components/containers/fa-side-panel/index.vue";
import FaEmptyState from "@/components/display/fa-empty-state/index.vue";
import FoldComparison from "./FoldComparison.vue";
import { current, ask, pending, bands, type Candidate } from "../patent";

const question = ref(""),
  sent = ref(""),
  error = ref("");
const types: Record<string, string> = {
  time: "时间",
  price: "价格",
  policy: "政策",
  location: "地点",
  quantity: "数量",
  general: "通用",
  key_fact: "保留事实",
  supplement: "补充线索",
  section_summary: "父摘要",
};
async function submit() {
  if (pending.value || !question.value.trim()) return;
  error.value = "";
  sent.value = question.value.trim();
  try {
    await ask(sent.value);
  } catch (e) {
    error.value = e instanceof Error ? e.message : "请求失败";
  }
}
const events = computed(() => current.value?.events ?? []);
const generation = computed(() => events.value.find((e) => e.stage === "generation"));
const evidence = computed(() => generation.value?.items ?? []);
const answer = computed(() =>
  (current.value?.answer ?? "").split(/(\[[SFCE]\d+\])/g).map((text) => {
    const id = evidence.value.find((e) => "[" + e.id + "]" === text)?.id;
    return { text, id };
  })
);
// 同一问题的并行子任务可能交错返回，按任务和下一次检索边界归属各轮判定。
const rounds = computed(() =>
  events.value.flatMap((event, i) => {
    if (event.stage !== "retrieval") return [];
    const rest = events.value.slice(i + 1).filter((e) => e.task === event.task);
    const next = rest.findIndex((e) => e.stage === "retrieval");
    return [
      {
        ...event,
        checks: rest
          .slice(0, next < 0 ? undefined : next)
          .filter((e) => ["gate", "missing", "skip", "supplement", "fallback"].includes(e.stage)),
      },
    ];
  })
);
function findLeaf(node: string, task?: number) {
  for (const [r, round] of rounds.value.entries()) {
    if (task != null && round.task !== task) continue;
    const k = round.groups?.findIndex((g) => g.leaves.some((l) => l.id === node));
    if (k != null && k >= 0) return "leaf-" + r + "-" + k + "-" + node;
  }
  return "";
}
function locate(id: string) {
  const target = document.getElementById(id);
  if (!target) return;
  for (let el: HTMLElement | null = target; el; el = el.parentElement) {
    if (el instanceof HTMLDetailsElement) el.open = true;
  }
  target.scrollIntoView({ behavior: "smooth", block: "center" });
  target.animate(
    [{ backgroundColor: "var(--el-color-warning-light-7)" }, { backgroundColor: "transparent" }],
    { duration: 2300 }
  );
}
function num(n?: number) {
  return typeof n === "number" ? n.toFixed(5) : "—";
}
function formula(f: Candidate) {
  return (
    "相似度 " +
    num(f.similarity) +
    "（" +
    f.method +
    "） × α " +
    f.alpha +
    " + 实体密度 " +
    num(f.density) +
    " × β " +
    f.beta +
    " = " +
    num(f.score)
  );
}
function position(value: number, score: number) {
  const min = Math.min(0, score);
  return ((value - min) / (1 - min)) * 100 + "%";
}
</script>

<style scoped>
.patent-trace-page {
  overflow: hidden;
}
.patent-side {
  width: 100%;
  height: 100%;
}
.patent-dialog {
  display: flex;
  flex-direction: column;
  gap: 12px;
  overflow-wrap: anywhere;
}
.patent-dialog p.question {
  background: var(--el-color-primary-light-9);
  padding: 14px 18px;
  margin: 0 0 8px 8%;
  border-radius: 14px 14px 2px 14px;
  white-space: pre-wrap;
}
.answer {
  white-space: pre-wrap;
  line-height: 1.95;
  margin: 6px 0;
  font-size: 16px;
}
.ref {
  color: var(--el-color-primary);
  border: none;
  border-radius: 4px;
  background: var(--el-color-primary-light-9);
  cursor: pointer;
}
.patent-main-card {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}
.patent-main-card :deep(.el-card__body) {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
}
.patent-main-scroll {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  overflow: auto;
  line-height: 1.65;
  overflow-wrap: anywhere;
}
.preview {
  display: block;
  margin: 6px 0;
  color: var(--el-text-color-secondary);
  font-size: 13px;
}
.sub {
  padding: 12px;
  background: var(--el-fill-color-light);
  border-radius: 8px;
  margin: 16px 0;
}
.step {
  border-bottom: 1px solid var(--el-border-color-light);
  padding: 15px 0;
}
summary {
  cursor: pointer;
}
.step > summary {
  font-size: 16px;
  font-weight: 600;
}
.step > summary b {
  margin: 0 10px;
}
.step > summary small {
  float: right;
  font-weight: 400;
}
article,
.row {
  padding: 12px 0;
}
article + article,
.row + .row {
  border-top: 1px dashed var(--el-border-color);
}
.scale {
  display: flex;
  position: relative;
  margin: 16px 0;
  font-size: 13px;
  text-align: center;
}
.scale div:first-child {
  background: var(--el-color-danger-light-8);
}
.scale div:nth-child(2) {
  background: var(--el-color-warning-light-8);
}
.scale div:nth-child(3) {
  background: var(--el-color-success-light-8);
  flex: 1;
}
.scale i {
  position: absolute;
  top: -5px;
  bottom: -5px;
  border-left: 3px solid var(--el-text-color-primary);
}
@media (width <= 1024px) {
  .patent-trace-page {
    overflow: auto;
  }
  .patent-main-card {
    min-height: 360px;
    flex-shrink: 0;
  }
  .patent-main-scroll {
    overflow: visible;
  }
}
</style>
