<!-- 单次问答过程：左侧提问与答案，右侧按 S1-S4 顺序展示检索、折叠、事实保留与补召回。 -->
<template>
  <div class="fa-full-height patent-trace-page">
    <FaWorkbench :side-width="420" :side-height="360">
      <template #side>
        <FaSidePanel title="本次问答" class="patent-side">
          <div class="patent-dialog">
            <div class="session-bar">
              <ElSelect
                v-model="sessionId"
                size="small"
                class="flex-1"
                placeholder="选择制度检索会话"
                @change="pickSession"
              >
                <ElOption
                  v-for="s in sessions"
                  :key="s.session_id"
                  :label="s.title || s.session_id"
                  :value="s.session_id"
                />
              </ElSelect>
              <ElButton size="small" @click="refreshSessions">刷新</ElButton>
            </div>
            <p v-if="pending || current" class="question">
              {{ pending ? sent : current?.question }}
            </p>
            <ElSkeleton v-if="pending" :rows="5" animated />
            <template v-else-if="current">
              <div class="dialog-meta">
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
              <ElTag v-if="!current.traced" type="warning" effect="plain">未收到追踪</ElTag>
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
              <div class="mt-2 text-sm text-g-500">
                提问会追加到所选制度检索会话；未选择时自动新建
              </div>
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
            <div class="flex items-center gap-2">
              <span class="font-semibold">实验过程</span>
              <ElTag v-if="current" effect="plain">{{ rounds.length }} 轮检索</ElTag>
            </div>
            <span class="text-sm text-g-500">检索 → 折叠 → 事实保留 → 补召回 → 生成</span>
          </div>
        </template>

        <div class="patent-main-scroll">
          <ElAlert
            class="mb-3"
            type="info"
            :closable="false"
            show-icon
            title="本页与「制度检索」共用同一套会话：提问会写入所选会话，回答在制度检索中同样可见；右侧展示这次回答的检索、折叠、事实保留与补召回过程。"
          />
          <FaEmptyState
            v-if="pending || !current"
            :title="pending ? '正在执行问答' : '等待本次提问'"
            :description="pending ? '完成后展示本次记录' : '输入问题后开始'"
          />
          <ElAlert
            v-else-if="!current.traced"
            type="warning"
            title="这次回答没有采集到过程（旧会话可能没有保存），重新提问一次即可。"
            :closable="false"
            show-icon
          />
          <div v-else :key="current.question + current.elapsed" class="trace">
            <ElAlert
              v-if="!rounds.length"
              type="info"
              title="本次没有知识库检索记录"
              :closable="false"
              show-icon
            />
            <section v-for="(round, r) in rounds" :key="r" class="trace-round">
              <div class="trace-round__head">
                <ElTag type="primary" effect="dark">任务 {{ round.task }}</ElTag>
                <span class="font-medium">第 {{ round.round }} 次检索</span>
                <span class="text-sm text-g-500">{{ round.query }}</span>
              </div>

              <details class="trace-step" open>
                <summary>
                  <span class="trace-step__index">01</span>
                  <span class="trace-step__title">匹配叶子</span>
                  <ElTag size="small" effect="plain" class="ml-auto"
                    >{{ round.groups?.length }} 组</ElTag
                  >
                </summary>
                <div class="trace-step__body">
                  <ElAlert
                    v-if="round.reason"
                    type="info"
                    :closable="false"
                    :title="round.reason"
                    show-icon
                  />
                  <div v-else-if="!round.groups?.length" class="text-sm text-g-500">
                    主索引未返回命中叶子
                  </div>
                  <div v-for="(g, k) in round.groups" :key="g.parent" class="trace-group">
                    <div class="trace-group__head">
                      <span class="font-semibold">命中 {{ g.leaves.length }} 个叶子</span>
                      <ElTag size="small" effect="plain">父节点 {{ g.parent || "未关联" }}</ElTag>
                    </div>
                    <details
                      v-for="leaf in g.leaves"
                      :key="leaf.id"
                      :id="'leaf-' + r + '-' + k + '-' + leaf.id"
                      class="trace-item"
                    >
                      <summary>
                        <span class="trace-item__title">{{ leaf.title }}</span>
                        <ElTag size="small" effect="plain">{{ leaf.source }}</ElTag>
                        <span class="trace-item__preview"
                          >{{ leaf.text.slice(0, 120)
                          }}{{ leaf.text.length > 120 ? "…" : "" }}</span
                        >
                      </summary>
                      <ElDescriptions :column="2" size="small" border class="mt-3">
                        <ElDescriptionsItem label="叶子 ID">{{ leaf.id }}</ElDescriptionsItem>
                        <ElDescriptionsItem label="父节点">{{ g.parent || "—" }}</ElDescriptionsItem>
                        <ElDescriptionsItem label="稠密排名">{{
                          leaf.dense ?? "—"
                        }}</ElDescriptionsItem>
                        <ElDescriptionsItem label="BM25 排名">{{
                          leaf.sparse ?? "—"
                        }}</ElDescriptionsItem>
                        <ElDescriptionsItem label="RRF 得分">{{
                          num(leaf.rrf)
                        }}</ElDescriptionsItem>
                        <ElDescriptionsItem label="原始余弦">{{
                          num(leaf.cosine)
                        }}</ElDescriptionsItem>
                        <ElDescriptionsItem label="V_embed" :span="2">{{
                          leaf.embed.join("、") || "正文"
                        }}</ElDescriptionsItem>
                        <ElDescriptionsItem label="V_llm" :span="2">{{
                          leaf.llm.join("、") || "正文"
                        }}</ElDescriptionsItem>
                      </ElDescriptions>
                    </details>
                  </div>
                </div>
              </details>

              <details class="trace-step" open>
                <summary>
                  <span class="trace-step__index">02</span>
                  <span class="trace-step__title">判断并执行折叠</span>
                  <ElTag size="small" effect="plain" class="ml-auto"
                    >{{ round.groups?.filter((g) => g.folded && !g.keep).length }} 组替换</ElTag
                  >
                </summary>
                <div class="trace-step__body">
                  <div v-if="!round.groups?.length" class="text-sm text-g-500">
                    没有叶子参与折叠
                  </div>
                  <FoldComparison
                    v-for="(g, k) in round.groups"
                    :key="g.parent"
                    :group="g"
                    :prefix="'leaf-' + r + '-' + k"
                    @locate="locate"
                  />
                </div>
              </details>

              <details class="trace-step" open>
                <summary>
                  <span class="trace-step__index">03</span>
                  <span class="trace-step__title">Top-K 关键事实</span>
                </summary>
                <div class="trace-step__body">
                  <ElAlert
                    v-if="!round.groups?.some((g) => g.candidates.length)"
                    type="info"
                    :closable="false"
                    show-icon
                    title="本轮没有候选事实评分记录：命中叶子未达到折叠阈值，未触发关键事实抽取（Score = α·Sim + β·EntityMatch）。"
                  />
                  <div v-for="(g, k) in round.groups" :key="g.parent">
                    <template v-if="g.candidates.length">
                      <div class="mb-2 flex flex-wrap items-center gap-2">
                        <span class="font-semibold">入选事实</span>
                        <ElTag size="small" effect="plain">父节点 {{ g.parent }}</ElTag>
                      </div>
                      <ElTable
                        :data="g.candidates.filter((c) => c.selected)"
                        size="small"
                        border
                      >
                        <ElTableColumn label="类型" width="96">
                          <template #default="{ row }">
                            <ElTag size="small" type="success" effect="plain">{{
                              types[row.kind] || row.kind
                            }}</ElTag>
                          </template>
                        </ElTableColumn>
                        <ElTableColumn prop="content" label="原文" min-width="260" />
                        <ElTableColumn label="得分" width="92">
                          <template #default="{ row }">{{ num(row.score) }}</template>
                        </ElTableColumn>
                        <ElTableColumn
                          prop="source"
                          label="来源"
                          width="180"
                          show-overflow-tooltip
                        />
                        <ElTableColumn label="操作" width="120">
                          <template #default="{ row }">
                            <ElButton
                              link
                              type="primary"
                              @click="locate('leaf-' + r + '-' + k + '-' + row.node)"
                              >定位叶子</ElButton
                            >
                          </template>
                        </ElTableColumn>
                      </ElTable>
                      <details class="trace-sub">
                        <summary>候选排名 · {{ g.candidates.length }} 句</summary>
                        <ElTable :data="g.candidates" size="small" class="mt-2">
                          <ElTableColumn type="index" label="#" width="50" />
                          <ElTableColumn label="结果" width="86">
                            <template #default="{ row }">
                              <ElTag
                                size="small"
                                :type="row.selected ? 'success' : 'info'"
                                effect="plain"
                                >{{ row.selected ? "入选" : "未入选" }}</ElTag
                              >
                            </template>
                          </ElTableColumn>
                          <ElTableColumn prop="content" label="句子" min-width="240" />
                          <ElTableColumn label="打分" min-width="220">
                            <template #default="{ row }">
                              <span class="text-sm text-g-500">{{ formula(row) }}</span>
                            </template>
                          </ElTableColumn>
                        </ElTable>
                      </details>
                    </template>
                  </div>
                </div>
              </details>

              <details class="trace-step" open>
                <summary>
                  <span class="trace-step__index">04</span>
                  <span class="trace-step__title">置信度与补召回</span>
                </summary>
                <div class="trace-step__body">
                  <div v-if="!round.checks.length" class="text-sm text-g-500">
                    本轮未记录置信度判定
                  </div>
                  <article v-for="(e, j) in round.checks" :key="j" class="trace-check">
                    <template v-if="e.stage === 'gate'">
                      <div class="confidence">
                        <div class="flex flex-wrap items-center gap-3">
                          <span class="confidence__value">{{ num(e.score) }}</span>
                          <ElTag :type="bandTypes[e.band ?? '']" effect="plain"
                            >{{ bands[e.band ?? ""] }}置信度</ElTag
                          >
                        </div>
                        <div class="scale" :aria-label="'置信度 ' + e.score">
                          <div :style="{ width: position(e.low ?? 0, e.score ?? 0) }">低</div>
                          <div
                            :style="{
                              width: position(
                                (e.high ?? 0) - (e.low ?? 0) + Math.min(0, e.score ?? 0),
                                e.score ?? 0
                              ),
                            }"
                          >
                            模糊
                          </div>
                          <div>高</div>
                          <i :style="{ left: position(e.score ?? 0, e.score ?? 0) }" />
                        </div>
                        <ElDescriptions :column="2" size="small" border>
                          <ElDescriptionsItem label="均值">{{ num(e.mean) }}</ElDescriptionsItem>
                          <ElDescriptionsItem label="方差">{{
                            num(e.variance)
                          }}</ElDescriptionsItem>
                          <ElDescriptionsItem label="λ">{{ e.penalty }}</ElDescriptionsItem>
                          <ElDescriptionsItem label="预算裁剪"
                            >{{ e.removed }} 字符</ElDescriptionsItem
                          >
                          <ElDescriptionsItem label="τ_low">{{ e.low }}</ElDescriptionsItem>
                          <ElDescriptionsItem label="τ_high">{{ e.high }}</ElDescriptionsItem>
                        </ElDescriptions>
                      </div>
                    </template>
                    <template v-if="e.stage === 'missing'">
                      <div class="flex flex-wrap items-center gap-2">
                        <span class="font-semibold">缺失实体</span>
                        <template v-if="e.entities?.length">
                          <ElTag
                            v-for="entity in e.entities"
                            :key="entity"
                            type="warning"
                            effect="plain"
                            >{{ entity }}</ElTag
                          >
                        </template>
                        <span v-else class="text-sm text-g-500">无</span>
                      </div>
                    </template>
                    <template v-if="e.stage === 'supplement'">
                      <div class="mb-2 flex flex-wrap items-center gap-2">
                        <span class="font-semibold"
                          >第 {{ e.round }} 轮 BM25 补召回 · {{ e.items?.length }} 条</span
                        >
                      </div>
                      <ElTable :data="e.items ?? []" size="small" border>
                        <ElTableColumn prop="content" label="补回原文" min-width="260" />
                        <ElTableColumn prop="entity" label="实体" width="110" />
                        <ElTableColumn label="BM25" width="92">
                          <template #default="{ row }">{{ num(row.score) }}</template>
                        </ElTableColumn>
                        <ElTableColumn
                          prop="source"
                          label="来源"
                          width="180"
                          show-overflow-tooltip
                        />
                      </ElTable>
                    </template>
                    <ElAlert
                      v-if="e.reason"
                      type="info"
                      :closable="false"
                      :title="e.reason"
                      show-icon
                    />
                    <details v-if="e.stage === 'fallback'" class="trace-sub">
                      <summary>降级总结使用的上下文</summary>
                      <pre>{{ e.context }}</pre>
                    </details>
                  </article>
                </div>
              </details>
            </section>

            <details class="trace-step" open>
              <summary>
                <span class="trace-step__index">05</span>
                <span class="trace-step__title">生成证据</span>
                <ElTag size="small" effect="plain" class="ml-auto"
                  >{{ evidence.length }} 条编号证据</ElTag
                >
              </summary>
              <div class="trace-step__body">
                <div v-if="!evidence.length" class="text-sm text-g-500">
                  没有可逐条引用的完整检索证据
                </div>
                <article v-for="item in evidence" :id="'proof-' + item.id" :key="item.id" class="evidence">
                  <div class="flex items-center gap-2">
                    <ElTag type="primary" effect="dark">[{{ item.id }}]</ElTag>
                    <b>{{ types[item.type] || "其他证据" }}</b>
                  </div>
                  <p>{{ item.text }}</p>
                  <ElButton
                    v-if="item.node && findLeaf(item.node, item.task)"
                    link
                    type="primary"
                    @click="locate(findLeaf(item.node, item.task))"
                    >回到命中叶子 ↗</ElButton
                  >
                </article>
                <details v-if="generation?.context" class="trace-sub">
                  <summary>最终生成使用的全部任务结果</summary>
                  <pre>{{ generation.context }}</pre>
                </details>
              </div>
            </details>
          </div>
        </div>
      </ElCard>
    </FaWorkbench>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import FaWorkbench from "@/components/containers/fa-workbench/index.vue";
import FaSidePanel from "@/components/containers/fa-side-panel/index.vue";
import FaEmptyState from "@/components/display/fa-empty-state/index.vue";
import FoldComparison from "./FoldComparison.vue";
import {
  current,
  ask,
  pending,
  bands,
  sessions,
  sessionId,
  refreshSessions,
  loadSession,
  type Candidate,
} from "../patent";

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
const bandTypes: Record<string, "success" | "warning" | "danger"> = {
  high: "success",
  ambiguous: "warning",
  low: "danger",
};
async function submit() {
  if (pending.value || !question.value.trim()) return;
  error.value = "";
  sent.value = question.value.trim();
  try {
    const result = await ask(sent.value, sessionId.value);
    sessionId.value = result.sessionId;
  } catch (e) {
    error.value = e instanceof Error ? e.message : "请求失败";
  }
}
async function pickSession(id: string) {
  if (!id) return;
  error.value = "";
  try {
    await loadSession(id);
  } catch (e) {
    error.value = e instanceof Error ? e.message : "会话加载失败";
  }
}
onMounted(async () => {
  await refreshSessions();
  if (!current.value && sessions.value.length) {
    await pickSession(sessions.value[0].session_id);
  }
});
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
    const k = round.groups?.findIndex((group) => group.leaves.some((l) => l.id === node));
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
    "）× α " +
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
.session-bar {
  display: flex;
  align-items: center;
  gap: 8px;
}
.patent-dialog p.question {
  background: var(--el-color-primary-light-9);
  padding: 14px 18px;
  margin: 0 0 8px 8%;
  border-radius: 14px 14px 2px 14px;
  white-space: pre-wrap;
}
.dialog-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.answer {
  white-space: pre-wrap;
  line-height: 1.95;
  margin: 4px 0;
  font-size: 15px;
}
.ref {
  color: var(--el-color-primary);
  border: none;
  border-radius: 4px;
  background: var(--el-color-primary-light-9);
  cursor: pointer;
  padding: 0 2px;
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
  padding: 16px;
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
.trace-round {
  margin-bottom: 18px;
}
.trace-round__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  background: var(--el-fill-color-light);
  border-radius: 8px;
}
.trace-step {
  margin-top: 10px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-light);
  border-radius: 10px;
}
.trace-step > summary {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 14px;
  font-weight: 600;
  cursor: pointer;
  list-style: none;
}
.trace-step > summary::-webkit-details-marker {
  display: none;
}
.trace-step > summary::after {
  content: "›";
  margin-left: auto;
  color: var(--el-text-color-secondary);
  transition: transform 0.2s;
}
.trace-step[open] > summary::after {
  transform: rotate(90deg);
}
.trace-step__index {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border-radius: 8px;
  background: var(--el-color-primary-light-9);
  color: var(--el-color-primary);
  font-size: 12px;
}
.trace-step__title {
  font-size: 15px;
}
.trace-step__body {
  padding: 0 14px 14px;
}
.trace-group {
  margin-top: 10px;
  padding: 10px 12px;
  background: var(--el-fill-color-lighter);
  border: 1px dashed var(--el-border-color);
  border-radius: 8px;
}
.trace-group__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-bottom: 6px;
}
.trace-item {
  margin-top: 8px;
  padding: 8px 10px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
}
.trace-item > summary {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  list-style: none;
}
.trace-item > summary::-webkit-details-marker {
  display: none;
}
.trace-item__title {
  font-weight: 500;
}
.trace-item__preview {
  width: 100%;
  margin-top: 4px;
  color: var(--el-text-color-secondary);
  font-size: 13px;
}
.trace-check {
  padding: 12px 0;
}
.trace-check + .trace-check {
  border-top: 1px dashed var(--el-border-color);
}
.confidence__value {
  font-size: 26px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.scale {
  display: flex;
  position: relative;
  margin: 18px 0;
  font-size: 13px;
  text-align: center;
}
.scale div {
  padding: 6px 0;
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
.trace-sub {
  margin-top: 10px;
}
.trace-sub > summary {
  cursor: pointer;
  color: var(--el-color-primary);
  font-size: 14px;
}
.trace-sub pre {
  margin-top: 8px;
  padding: 10px;
  background: var(--el-fill-color-light);
  border-radius: 6px;
  white-space: pre-wrap;
  font-family: inherit;
  font-size: 13px;
}
.evidence {
  padding: 12px;
  margin-top: 10px;
  background: var(--el-fill-color-lighter);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
}
.evidence p {
  margin: 8px 0;
  white-space: pre-wrap;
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
