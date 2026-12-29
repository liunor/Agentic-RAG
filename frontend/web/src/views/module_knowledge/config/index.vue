<!-- 知识库配置中心：切块/脱敏参数 + 模型连通性测试；无按钮级权限 -->
<template>
  <div class="fa-full-height config-page">
    <ElCard class="config-card">
      <template #header><h1 class="config-title">知识库参数配置</h1></template>
      <ElForm v-loading="loading" label-position="top" class="config-form">
        <section class="config-section" aria-labelledby="chunk-section-title">
          <h2 id="chunk-section-title" class="config-section-title">文档切片</h2>
          <ElRow :gutter="24">
            <ElCol :xs="24" :md="8">
              <ElFormItem label="切片正文最大字符数">
                <ElInputNumber
                  v-model="form.max_chars"
                  :min="200"
                  :max="10000"
                  :step="100"
                  controls-position="right"
                  class="w-full"
                />
                <div class="form-tip">文档内容按该长度切片；标题和重叠上下文会额外附加</div>
              </ElFormItem>
            </ElCol>
            <ElCol :xs="24" :md="8">
              <ElFormItem label="切块重叠比例">
                <ElInputNumber
                  v-model="form.overlap_ratio"
                  :min="0"
                  :max="0.5"
                  :step="0.05"
                  controls-position="right"
                  class="w-full"
                />
                <div class="form-tip">相邻文本块之间的重叠占比</div>
              </ElFormItem>
            </ElCol>
            <ElCol :xs="24" :md="8">
              <ElFormItem label="去重相似度阈值">
                <ElInputNumber
                  v-model="form.dedup_threshold"
                  :min="0.5"
                  :max="1"
                  :step="0.05"
                  controls-position="right"
                  class="w-full"
                />
                <div class="form-tip">
                  解析阶段（切块入库时）的相似度阈值：相似度超过该值的片段判定为重复并去重；与问答阶段的「证据精确去重」（正文完全一致才合并）不是同一机制
                </div>
              </ElFormItem>
            </ElCol>
          </ElRow>
          <ElRow :gutter="24">
            <ElCol :xs="24" :md="24">
              <ElFormItem label="记录级结构化切片" class="config-switch-item">
                <template #label>
                  <span class="config-help-label">记录级结构化切片</span>
                  <ElSwitch v-model="form.record_chunk_enabled" aria-label="记录级结构化切片" />
                </template>
                <div class="form-tip">
                  动态切片关闭时沿用该行为：报价表/资质表等按行精确切片；普通叙述文本自动回落标题切块。仅对新解析生效，存量需在材料页重新解析
                </div>
              </ElFormItem>
            </ElCol>
          </ElRow>
          <ElRow :gutter="24">
            <ElCol :xs="24" :md="12">
              <ElFormItem label="动态切片策略" class="config-switch-item">
                <template #label="{ label }">
                  <span class="config-help-label">
                    {{ label }}
                    <FaIconButton
                      class="config-help-button"
                      icon="ri:question-line"
                      circle
                      aria-label="查看动态切片策略说明"
                      aria-haspopup="dialog"
                      @click.stop.prevent="chunkHelp = 'dynamic'"
                    />
                  </span>
                  <ElSwitch v-model="form.dynamic_chunk_enabled" aria-label="动态切片策略" />
                </template>
                <div class="form-tip">开启并保存后，应用于所有知识库后续的文档预览和解析。</div>
              </ElFormItem>
            </ElCol>
            <ElCol :xs="24" :md="12">
              <ElFormItem label="独占 ## 条目" class="config-switch-item">
                <template #label="{ label }">
                  <span class="config-help-label">
                    {{ label }}
                    <FaIconButton
                      class="config-help-button"
                      icon="ri:question-line"
                      circle
                      aria-label="查看独占 ## 条目说明"
                      aria-haspopup="dialog"
                      @click.stop.prevent="chunkHelp = 'bareHash'"
                    />
                  </span>
                  <ElSwitch
                    v-model="form.bare_hash_enabled"
                    :disabled="!form.dynamic_chunk_enabled"
                    aria-label="独占 ## 条目"
                  />
                </template>
                <div class="form-tip">
                  需先开启「动态切片策略」。文件用单独一行的「##」分隔条目时才启用。
                </div>
              </ElFormItem>
            </ElCol>
          </ElRow>
          <ElAlert
            v-if="bareHashStoredEnabled && !form.dynamic_chunk_enabled"
            type="warning"
            show-icon
            title="「独占 ## 条目」已保存为开启，但依赖的「动态切片策略」处于关闭状态，该开关当前不生效。"
            description="下次保存会按关闭写入；如需该规则，请先开启「动态切片策略」。"
          />
        </section>

        <section class="config-section" aria-labelledby="retrieval-section-title">
          <h2 id="retrieval-section-title" class="config-section-title">检索与证据</h2>
          <ElRow :gutter="24">
            <ElCol :xs="24" :md="12">
              <ElFormItem label="检索候选数（Top-K）">
                <ElInputNumber
                  v-model="form.top_k"
                  :min="1"
                  :max="20"
                  controls-position="right"
                  class="w-full"
                />
                <div class="form-tip">
                  稠密与 BM25 两路各自召回并融合的候选上限，最大为 20；Rerank 开启时会对候选重新排序
                </div>
              </ElFormItem>
            </ElCol>
            <ElCol :xs="24" :md="12">
              <ElFormItem label="全局启用云端 Rerank" class="config-switch-item">
                <template #label>
                  <span class="config-help-label">全局启用云端 Rerank</span>
                  <ElSwitch v-model="form.rerank_enabled" aria-label="全局启用云端 Rerank" />
                </template>
                <div class="form-tip">
                  全局开关：关闭后所有问答都不做重排；开启后单次问答仍可独立选择不重排（请求级
                  use_rerank）
                </div>
              </ElFormItem>
            </ElCol>
          </ElRow>
          <ElRow :gutter="24">
            <ElCol :xs="24" :md="8">
              <ElFormItem label="证据精确去重" class="config-switch-item">
                <template #label="{ label }">
                  <span class="config-help-label">
                    {{ label }}
                    <FaIconButton
                      class="config-help-button"
                      icon="ri:question-line"
                      circle
                      aria-label="查看证据精确去重说明"
                      aria-haspopup="dialog"
                      @click.stop.prevent="chunkHelp = 'evidenceDedup'"
                    />
                  </span>
                  <ElSwitch v-model="form.evidence_dedup_enabled" aria-label="证据精确去重" />
                </template>
                <div class="form-tip">
                  问答（QA）阶段启用：正文逐字相同（含空白一致）的证据合并为一条，并保留各自的原始引用；仅按正文完全一致判定，不做相似度比较，与解析阶段阈值无关；默认关闭
                </div>
              </ElFormItem>
            </ElCol>
            <ElCol :xs="24" :md="8">
              <ElFormItem label="证据多样性选择" class="config-switch-item">
                <template #label="{ label }">
                  <span class="config-help-label">
                    {{ label }}
                    <FaIconButton
                      class="config-help-button"
                      icon="ri:question-line"
                      circle
                      aria-label="查看证据多样性选择说明"
                      aria-haspopup="dialog"
                      @click.stop.prevent="chunkHelp = 'evidenceDiversity'"
                    />
                  </span>
                  <ElSwitch v-model="form.evidence_diversity_enabled" aria-label="证据多样性选择" />
                </template>
                <div class="form-tip">
                  问答（QA）阶段启用：优先选取来自不同材料的证据，再用排序候选补齐剩余名额，条数仍不超过
                  Top-K；与「证据精确去重」相互独立，可分别开启；默认关闭
                </div>
              </ElFormItem>
            </ElCol>
            <ElCol :xs="24" :md="8">
              <ElFormItem label="证据结构多样性" class="config-switch-item">
                <template #label="{ label }">
                  <span class="config-help-label">
                    {{ label }}
                    <FaIconButton
                      class="config-help-button"
                      icon="ri:question-line"
                      circle
                      aria-label="查看证据结构多样性说明"
                      aria-haspopup="dialog"
                      @click.stop.prevent="chunkHelp = 'evidenceStructure'"
                    />
                  </span>
                  <ElSwitch
                    v-model="form.evidence_structure_diversity_enabled"
                    aria-label="证据结构多样性"
                  />
                </template>
                <div class="form-tip">
                  问答（QA）阶段启用：优先选取结构类型不同的证据（段落/表格/引用/问答对…），结构席位用完后再按材料补齐；没有结构类型的存量切片不成组、不折叠；与前两项相互独立；默认关闭
                </div>
              </ElFormItem>
            </ElCol>
          </ElRow>
          <ElRow :gutter="24">
            <ElCol :xs="24" :md="24">
              <ElFormItem label="多轮改写后补充召回原始问句" class="config-switch-item">
                <template #label="{ label }">
                  <span class="config-help-label">
                    {{ label }}
                    <FaIconButton
                      class="config-help-button"
                      icon="ri:question-line"
                      circle
                      aria-label="查看补充召回原始问句说明"
                      aria-haspopup="dialog"
                      @click.stop.prevent="chunkHelp = 'rewriteSupplement'"
                    />
                  </span>
                  <ElSwitch
                    v-model="form.rewrite_supplemental_recall_enabled"
                    aria-label="多轮改写后补充召回原始问句"
                  />
                </template>
                <div class="form-tip">
                  仅当多轮改写<strong>校验通过</strong>（改写问句与原始问句不同）时才触发：除改写问句外，再用原始问句多召回一条腿，两条腿按
                  RRF 融合后再按单篇材料上限收口。 代价：每个命中的问句<strong
                    >多 1 次 Embedding 接口请求</strong
                  >（外加 1 次本地混合召回，零出网）；云端 Rerank 仍是 1 次调用，不增加。 默认关闭。
                </div>
              </ElFormItem>
            </ElCol>
          </ElRow>
        </section>

        <section class="config-section" aria-labelledby="redaction-section-title">
          <h2 id="redaction-section-title" class="config-section-title">内容脱敏</h2>
          <ElFormItem label="脱敏词条" class="redaction-field">
            <ElInput
              v-model="customerNamesText"
              type="textarea"
              :rows="3"
              placeholder="输入需要遮盖的专有词条，多个用英文逗号分隔"
            />
          </ElFormItem>
        </section>
        <footer class="config-actions">
          <ElButton type="primary" :loading="saving" @click="handleSave">保存配置</ElButton>
        </footer>
      </ElForm>
    </ElCard>

    <ElCard class="config-card model-diagnostics">
      <template #header><h2 class="config-card-title">模型诊断</h2></template>
      <ElDescriptions
        v-if="activeModel"
        :column="2"
        border
        class="model-details"
        title="当前生效的生成模型（激活配置优先，否则用后端 .env 默认）"
      >
        <ElDescriptionsItem label="来源">
          <ElTag :type="activeModel.source === 'env' ? 'success' : 'primary'" size="small">
            {{ activeModel.source === "env" ? "后端 .env（OPENAI_*）" : "AI 对话激活配置" }}
          </ElTag>
        </ElDescriptionsItem>
        <ElDescriptionsItem label="名称">{{ activeModel.name ?? "-" }}</ElDescriptionsItem>
        <ElDescriptionsItem label="模型 ID">{{ activeModel.model_id ?? "-" }}</ElDescriptionsItem>
        <ElDescriptionsItem label="Base URL">{{ activeModel.base_url ?? "-" }}</ElDescriptionsItem>
      </ElDescriptions>
      <ElAlert
        v-else
        type="info"
        title="未检测到可用的生成模型：请在 .env 配置 OPENAI_BASE_URL / OPENAI_API_KEY / OPENAI_MODEL，或在「AI 对话」中激活模型。"
        show-icon
        class="diagnostic-alert"
      />

      <ElDescriptions
        :column="2"
        border
        class="model-details"
        title="Embedding / Rerank（来自后端环境变量，与生成模型分离）"
      >
        <ElDescriptionsItem label="Embedding 模型">{{
          embeddingInfo?.model ?? "-"
        }}</ElDescriptionsItem>
        <ElDescriptionsItem label="Embedding 接口">
          {{ embeddingInfo?.base_url || "未单独配置，复用生成模型" }}
        </ElDescriptionsItem>
        <ElDescriptionsItem label="向量维度">{{
          embeddingInfo?.dimensions ?? "服务商默认"
        }}</ElDescriptionsItem>
        <ElDescriptionsItem label="Rerank 模型">{{
          rerankInfo?.model || "未配置"
        }}</ElDescriptionsItem>
        <ElDescriptionsItem label="Rerank 接口" :span="2">
          {{
            rerankInfo?.url ||
            (rerankInfo?.base_url ? `${rerankInfo.base_url}/rerank` : "未配置（不做云端重排）")
          }}
        </ElDescriptionsItem>
        <ElDescriptionsItem label="配置方式" :span="2">
          修改后端 <code>env/.env.dev</code> 的 <code>EMBEDDING_*</code> /
          <code>RERANK_*</code> 后重启服务生效
        </ElDescriptionsItem>
      </ElDescriptions>
      <ElAlert
        v-if="form.rerank_enabled && !rerankInfo?.configured"
        type="warning"
        show-icon
        class="diagnostic-alert"
        :title="rerankUnavailableTitle"
      />
    </ElCard>

    <FaDialog
      :model-value="chunkHelp !== null"
      :title="chunkHelpTitle"
      size="sm"
      form-mode="detail"
      confirm-text="关闭"
      @close="chunkHelp = null"
    >
      <div class="chunk-help-content">
        <template v-if="chunkHelp === 'dynamic'">
          <p>
            开启后，系统根据文档结构切片。以报价表为例，结构明确的表格会按行切分，每行带上列名和对应值，表格前后的说明也会分别保留。
          </p>
          <p>开启并点击「保存配置」后，所有知识库后续的文档预览和解析都会使用此策略。</p>
          <p>
            要更新已有切片，请在「知识库管理」中选择材料并执行「重新解析」，然后到「审核工作台」审核发布。
          </p>
        </template>
        <template v-else-if="chunkHelp === 'bareHash'">
          <p>
            适用于用单独一行的 <code>##</code> 分隔条目的
            Markdown（.md、.markdown）、Word（.docx）和
            TXT（.txt）文件。请同时开启「动态切片策略」并保存配置。
          </p>
          <p>下面两段内容会各自作为一个条目处理。</p>
          <pre><code>{{ bareHashExample }}</code></pre>
          <p><code>## 售后说明</code> 仍按标题处理，代码围栏内的 <code>##</code> 会保留为原文。</p>
        </template>
        <template v-else-if="chunkHelp === 'evidenceDedup'">
          <p>
            这个开关只合并问答时<strong>正文完全相同</strong>的证据，不会把意思相近但文字不同的内容合并。
          </p>
          <p>
            <strong>例子：</strong
            >两份材料都检索到「设备保修一年。」这段完全相同的文字，开启后答案上下文里只放一份，引用仍保留两份材料的来源。
          </p>
          <p>
            如果内容分别是「设备保修一年。」和「本设备享有 12
            个月保修。」文字不同，就不会合并。它和上面的解析阶段「去重相似度阈值」不是一回事。
          </p>
        </template>
        <template v-else-if="chunkHelp === 'evidenceDiversity'">
          <p>
            这个开关让系统尽量从<strong>不同材料</strong>中取证据，避免答案只引用同一份材料；它不负责判断文字是否重复。
          </p>
          <p>
            <strong>例子：</strong>Top-K 为 3，候选证据里材料 A 有 3 条、材料 B 有 1
            条。开启后会优先取 A 的 1 条和 B 的 1 条，再用剩余候选补足，最多仍是 3 条。
          </p>
          <p>
            如果所有候选都来自同一份材料，就没有其他材料可选，结果仍可能来自同一份材料。它可以与「证据精确去重」分别开关。
          </p>
        </template>
        <template v-else-if="chunkHelp === 'evidenceStructure'">
          <p>这个开关让系统尽量组合不同<strong>内容形式</strong>的证据，而不只取某一种形式。</p>
          <p>
            <strong>例子：</strong
            >回答产品价格时，候选里有一段产品介绍、一行价格表和一条问答对，系统会优先各取一类；再按材料补足剩余名额，数量仍不超过
            Top-K。
          </p>
          <p>
            它看的是段落、表格、引用、问答对等结构类型，不是材料来源；和「证据多样性选择」相互独立。
          </p>
        </template>
        <template v-else-if="chunkHelp === 'rewriteSupplement'">
          <p>
            多轮对话中的问题有时依赖前文。系统改写后的问题更完整，但原始问句也可能包含有用线索；开启后，两种问法都会尝试召回证据。
          </p>
          <p>
            <strong>例子：</strong
            >用户先问「这款设备保修多久？」，接着问「那电池呢？」改写可能变成「这款设备的电池保修多久？」；开启后还会用原始的「那电池呢？」补充召回，再合并两边结果。
          </p>
          <p>
            只有改写校验通过且改写内容与原问题不同时才会补充。代价是每次命中多一次 Embedding
            请求；不确定是否需要时，可以先保持关闭。
          </p>
        </template>
      </div>
    </FaDialog>

    <ElCard class="config-card">
      <template #header><h2 class="config-card-title">连通性测试</h2></template>
      <div class="test-desc">
        直接用上方当前生效配置各发一条最小真实请求：Embedding=1 句话向量化、Rerank=2
        条短文档重排、生成模型=「只回复 OK」对话。
        用于验证网络连通、密钥有效与模型名正确；配置来自后端 env，修改后重启服务再测。
      </div>
      <div class="test-actions">
        <ElButton :loading="testing === 'embedding'" @click="handleTest('embedding')"
          >测试 Embedding</ElButton
        >
        <ElButton :loading="testing === 'rerank'" @click="handleTest('rerank')"
          >测试 Rerank</ElButton
        >
        <ElButton :loading="testing === 'llm'" @click="handleTest('llm')">测试生成模型</ElButton>
      </div>
      <ElAlert
        v-if="testResult"
        :type="testResult.ok ? 'success' : 'error'"
        :title="testResult.ok ? testTitle : `连接失败：${testResult.error ?? ''}`"
        show-icon
        class="diagnostic-alert"
      />
    </ElCard>
  </div>
</template>

<script setup lang="ts">
import ConfigAPI, {
  type ConnectivityResult,
  type KnowledgeConfigData,
  type KnowledgeConfigMap,
} from "@/api/module_knowledge/config";

defineOptions({ name: "KnowledgeConfig", inheritAttrs: false });

const loading = ref(false);
const saving = ref(false);
const testing = ref<"embedding" | "rerank" | "llm" | "">("");
const activeModel = ref<KnowledgeConfigData["active_model"]>(null);
const embeddingInfo = ref<KnowledgeConfigData["embedding"]>(undefined);
const rerankInfo = ref<KnowledgeConfigData["rerank"]>(undefined);
const testResult = ref<ConnectivityResult | null>(null);
const chunkHelp = ref<
  | "dynamic"
  | "bareHash"
  | "evidenceDedup"
  | "evidenceDiversity"
  | "evidenceStructure"
  | "rewriteSupplement"
  | null
>(null);
const chunkHelpTitle = computed(() => {
  const titles = {
    dynamic: "动态切片策略说明",
    bareHash: "独占 ## 条目说明",
    evidenceDedup: "证据精确去重说明",
    evidenceDiversity: "证据多样性选择说明",
    evidenceStructure: "证据结构多样性说明",
    rewriteSupplement: "补充召回原始问句说明",
  } as const;
  return chunkHelp.value ? titles[chunkHelp.value] : "配置说明";
});
const bareHashExample = `##
保修期限
产品自交付起保修一年。

##
售后联系
请在订单详情页提交售后申请。`;

const form = reactive({
  top_k: 5,
  max_chars: 1200,
  overlap_ratio: 0.15,
  dedup_threshold: 0.9,
  rerank_enabled: true,
  record_chunk_enabled: false,
  dynamic_chunk_enabled: false,
  bare_hash_enabled: false,
  evidence_dedup_enabled: false,
  evidence_diversity_enabled: false,
  evidence_structure_diversity_enabled: false,
  rewrite_supplemental_recall_enabled: false,
});

/**
 * 配置中心里「独占 ## 条目」的**存量值**（与生效值分开保存）。
 *
 * 依赖关系：`knowledge.bare_hash_enabled` 只在 `knowledge.dynamic_chunk_enabled`
 * 开启时生效。存量值为开、依赖为关时，开关显示为关闭并在页面上给出告警，
 * 保存时按关闭写入，避免把一个永远不生效的值留在配置中心。
 */
const bareHashStoredEnabled = ref(false);

const customerNamesText = ref("");

async function loadConfig() {
  loading.value = true;
  try {
    const { data } = await ConfigAPI.get();
    const cfg: Partial<KnowledgeConfigMap> = data.data.configs ?? {};
    form.top_k = Number(cfg["knowledge.top_k"] ?? 5);
    form.max_chars = Number(cfg["knowledge.max_chars"] ?? 1200);
    form.overlap_ratio = Number(cfg["knowledge.overlap_ratio"] ?? 0.15);
    form.dedup_threshold = Number(cfg["knowledge.dedup_threshold"] ?? 0.9);
    form.rerank_enabled = Boolean(cfg["knowledge.rerank_enabled"] ?? true);
    form.record_chunk_enabled = Boolean(cfg["knowledge.record_chunk_enabled"] ?? false);
    form.dynamic_chunk_enabled = Boolean(cfg["knowledge.dynamic_chunk_enabled"] ?? false);
    bareHashStoredEnabled.value = Boolean(cfg["knowledge.bare_hash_enabled"] ?? false);
    // 生效值 = 存量值 ∧ 依赖开启
    form.bare_hash_enabled = bareHashStoredEnabled.value && form.dynamic_chunk_enabled;
    form.evidence_dedup_enabled = Boolean(cfg["knowledge.evidence_dedup_enabled"] ?? false);
    form.evidence_diversity_enabled = Boolean(cfg["knowledge.evidence_diversity_enabled"] ?? false);
    form.evidence_structure_diversity_enabled = Boolean(
      cfg["knowledge.evidence_structure_diversity_enabled"] ?? false
    );
    form.rewrite_supplemental_recall_enabled = Boolean(
      cfg["knowledge.rewrite_supplemental_recall_enabled"] ?? false
    );
    const names = cfg["knowledge.customer_names"];
    customerNamesText.value = Array.isArray(names) ? names.join(", ") : "";
    activeModel.value = data.data.active_model;
    embeddingInfo.value = data.data.embedding;
    rerankInfo.value = data.data.rerank;
  } finally {
    loading.value = false;
  }
}

// 动态切片是「独占 ## 条目」的硬依赖：关掉动态切片时一并关掉依赖项，避免留下不生效的配置
watch(
  () => form.dynamic_chunk_enabled,
  (enabled, previous) => {
    if (!enabled && previous && form.bare_hash_enabled) {
      form.bare_hash_enabled = false;
      bareHashStoredEnabled.value = false;
      ElMessage.warning("已关闭动态切片策略，依赖它的「独占 ## 条目」开关已一并关闭");
    }
  }
);

async function handleSave() {
  saving.value = true;
  try {
    const configs: KnowledgeConfigMap = {
      "knowledge.top_k": form.top_k,
      "knowledge.max_chars": form.max_chars,
      "knowledge.overlap_ratio": form.overlap_ratio,
      "knowledge.dedup_threshold": form.dedup_threshold,
      "knowledge.rerank_enabled": form.rerank_enabled,
      "knowledge.record_chunk_enabled": form.record_chunk_enabled,
      "knowledge.dynamic_chunk_enabled": form.dynamic_chunk_enabled,
      // 依赖未开启时写入关闭：宁可少一个键，也不留一个永远不生效的开启值
      "knowledge.bare_hash_enabled": form.dynamic_chunk_enabled && form.bare_hash_enabled,
      "knowledge.evidence_dedup_enabled": form.evidence_dedup_enabled,
      "knowledge.evidence_diversity_enabled": form.evidence_diversity_enabled,
      "knowledge.evidence_structure_diversity_enabled": form.evidence_structure_diversity_enabled,
      "knowledge.rewrite_supplemental_recall_enabled": form.rewrite_supplemental_recall_enabled,
      "knowledge.customer_names": customerNamesText.value
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    };
    await ConfigAPI.update(configs);
    bareHashStoredEnabled.value = configs["knowledge.bare_hash_enabled"];
    ElMessage.success("配置已保存");
  } finally {
    saving.value = false;
  }
}

const testTitle = computed(() => {
  if (!testResult.value) return "连通正常";
  if (testResult.value.dimension)
    return `连通正常（Embedding 向量维度 ${testResult.value.dimension}）`;
  if (testResult.value.reranked !== undefined)
    return `连通正常（重排返回 ${testResult.value.reranked} 条）`;
  return "连通正常（生成模型已回复）";
});

// Rerank 未配置时的提示：启用证据选择器后证据还会经过去重 / 多样性处理，
// 此时不能再承诺「直接取 Top-K 证据」。
const rerankUnavailableTitle = computed(() => {
  const prefix = "已启用云端 Rerank，但后端未配置 RERANK_URL / RERANK_BASE_URL：问答不做云端重排。";
  const selectors = [
    form.evidence_dedup_enabled ? "精确去重" : "",
    form.evidence_diversity_enabled ? "多样性选择" : "",
    form.evidence_structure_diversity_enabled ? "结构多样性" : "",
  ].filter(Boolean);
  if (selectors.length > 0) {
    return `${prefix}证据先按召回顺序取候选，再经已启用的${selectors.join(" + ")}处理，最终条数不超过 Top-K。`;
  }
  return `${prefix}问答将按召回顺序直接取 Top-K 证据，不做重排。`;
});

async function handleTest(scene: "embedding" | "rerank" | "llm") {
  testing.value = scene;
  testResult.value = null;
  try {
    // 不传覆盖参数：直接测后端 env 装配出的当前配置
    const { data } = await (scene === "embedding"
      ? ConfigAPI.testEmbedding()
      : scene === "rerank"
        ? ConfigAPI.testRerank()
        : ConfigAPI.testLlm());
    testResult.value = data.data;
  } finally {
    testing.value = "";
  }
}

void loadConfig();
</script>

<style scoped>
/* 配置页非表格页：内容高于视口时整页滚动，避免 fa-table-card 的 flex 裁剪吞掉底部按钮 */
.config-page {
  gap: var(--fa-space-4);
  min-width: 0;
  overflow-y: auto;
}

.config-card {
  flex-shrink: 0;
  min-width: 0;
  border-radius: var(--fa-radius-md);
}

.config-card :deep(.el-card__header),
.config-card :deep(.el-card__body) {
  padding: var(--fa-space-4);
}

.config-title,
.config-card-title,
.config-section-title {
  margin: 0;
  font-weight: 600;
  line-height: 1.5;
  color: var(--el-text-color-primary);
}

.config-title {
  font-size: var(--fa-font-xl);
  color: var(--el-color-primary);
}

.config-card-title,
.config-section-title {
  font-size: var(--fa-font-lg);
}

.config-form {
  display: grid;
  gap: var(--fa-space-4);
}

.config-section {
  min-width: 0;
  padding: var(--fa-space-4);
  overflow: hidden;
  background: var(--fa-surface-2);
  border: 1px solid color-mix(in srgb, var(--el-color-primary) 18%, var(--fa-border));
  border-radius: var(--fa-radius-sm);
  box-shadow: inset 3px 0 0 var(--el-color-primary);
}

.config-section-title {
  padding: var(--fa-space-2) var(--fa-space-3);
  margin-bottom: var(--fa-space-4);
  color: var(--el-color-primary);
  background: color-mix(in srgb, var(--el-color-primary) 8%, var(--el-bg-color));
  border-bottom: 1px solid color-mix(in srgb, var(--el-color-primary) 22%, var(--fa-border));
  border-radius: var(--fa-radius-sm);
}

.config-form :deep(.el-form-item) {
  margin-bottom: var(--fa-space-4);
}

.config-form :deep(.el-form-item__label) {
  height: auto;
  margin-bottom: var(--fa-space-2);
  font-weight: 500;
  line-height: 1.5;
  color: color-mix(in srgb, var(--el-color-primary) 68%, var(--el-text-color-primary));
}

.config-form :deep(.el-form-item__content) {
  min-width: 0;
}

.config-switch-item :deep(.el-form-item__label) {
  display: flex;
  gap: var(--fa-space-3);
  align-items: center;
}

.config-switch-item :deep(.el-switch) {
  flex-shrink: 0;
}

.config-switch-item .form-tip {
  margin-top: 0;
}

.config-form .redaction-field {
  margin-bottom: 0;
}

.config-actions {
  display: flex;
  justify-content: flex-end;
  padding-top: var(--fa-space-4);
  border-top: 1px solid var(--fa-border);
}

.config-form :deep(.el-input-number) {
  width: 100%;
  max-width: 100%;
}

.form-tip {
  margin-top: var(--fa-space-1);
  font-size: var(--fa-font-xs);
  line-height: 1.5;
  color: var(--el-text-color-secondary);
}

.config-help-label {
  display: inline-flex;
  gap: var(--fa-space-1);
  align-items: center;
  min-width: 0;
}

.config-help-button {
  flex-shrink: 0;
  width: var(--fa-space-6);
  height: var(--fa-space-6);
  font-size: var(--fa-font-lg);
}

.model-details + .model-details,
.diagnostic-alert,
.diagnostic-alert + .model-details {
  margin-top: var(--fa-space-4);
}

.model-details :deep(.el-descriptions__header) {
  margin-bottom: var(--fa-space-3);
}

.model-details :deep(.el-descriptions__title) {
  min-width: 0;
  font-size: var(--fa-font-md);
  font-weight: 500;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.model-details :deep(.el-descriptions__table) {
  width: 100%;
  table-layout: fixed;
}

.model-details :deep(.el-descriptions__cell),
.model-details :deep(.el-tag),
.diagnostic-alert :deep(.el-alert__content) {
  min-width: 0;
  overflow-wrap: anywhere;
  white-space: normal;
}

.model-details :deep(.el-tag) {
  max-width: 100%;
  height: auto;
}

.test-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--fa-space-3);
  margin-top: var(--fa-space-3);
}

.test-actions :deep(.el-button) {
  margin-left: 0;
}

.chunk-help-content {
  display: grid;
  gap: var(--fa-space-3);
  line-height: 1.65;
}

.chunk-help-content pre {
  padding: var(--fa-space-3);
  white-space: pre-wrap;
  background: var(--el-fill-color-light);
  border-radius: var(--fa-radius-md);
}

.test-desc {
  font-size: var(--fa-font-xs);
  line-height: 1.6;
  color: var(--el-text-color-secondary);
}

@media (width <= 800px) {
  .config-card :deep(.el-card__header),
  .config-card :deep(.el-card__body),
  .config-section {
    padding: var(--fa-space-3);
  }

  .model-details :deep(.el-descriptions__table tr) {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
  }

  .model-details :deep(.el-descriptions__cell) {
    display: block;
    width: auto;
  }

  .config-actions :deep(.el-button) {
    width: 100%;
  }
}
</style>
