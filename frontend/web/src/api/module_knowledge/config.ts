import { request } from "@utils";

const API_PATH = "/knowledge/config";

export interface ConnectivityResult {
  ok: boolean;
  dimension?: number;
  reranked?: number;
  error?: string;
}

/**
 * 知识库配置项（键名与后端 sys_param 的 config_key 一致，统一 `knowledge.` 前缀）。
 *
 * 语义约定（与后端 WP-3 证据预算对齐）：
 * - `knowledge.top_k`：**送入生成阶段的证据片段数量**，不是召回候选数；
 *   召回候选池由后端按查询类型自适应放大，与本值无关。
 * - `knowledge.rerank_enabled`：**全局**重排开关；开启后单次问答仍可通过
 *   请求级 `use_rerank` 独立关闭（请求级关闭优先于全局开关）。
 * - `knowledge.dedup_threshold`：**解析阶段**（切块入库时）的相似度阈值，
 *   与问答阶段的「证据精确去重」不是同一机制，别混用。
 * - `knowledge.evidence_dedup_enabled` / `knowledge.evidence_diversity_enabled` /
 *   `knowledge.evidence_structure_diversity_enabled`：**问答（QA）阶段**的三个证据
 *   选择开关，彼此独立、默认关闭；关闭时证据选取行为与接线前完全一致。
 *   结构多样性按命中自带的 `structure_type` 分组（段落/表格/引用/问答对…），
 *   缺失结构类型的存量命中不成组、不折叠。
 * - `knowledge.rewrite_supplemental_recall_enabled`：**问答（QA）阶段**的补充召回
 *   开关，默认关闭；打开后仅在多轮改写校验通过、且改写问句与原始问句不同时，
 *   额外用原始问句再召回一条腿与改写腿融合（每个命中的问句多 1 次 Embedding
 *   接口请求，云端 Rerank 仍只有 1 次调用）。
 * - `knowledge.dynamic_chunk_enabled`：**解析阶段**的动态切片开关，默认关闭；
 *   打开后按页/章节与局部结构分流（表格逐行、键值与实体按记录、其余正文按结构切分），
 *   关闭时沿用 `knowledge.record_chunk_enabled` 的旧行为。
 * - `knowledge.bare_hash_enabled`：**解析阶段**的「独占一行 `##`」条目切分开关，
 *   默认关闭；**依赖 `knowledge.dynamic_chunk_enabled`**（动态切片未开启时该开关不生效），
 *   且只对 Markdown / Word / TXT 生效。
 */
export interface KnowledgeConfigMap {
  /** 送入生成的证据片段数量（不是召回候选数） */
  "knowledge.top_k": number;
  /** 单个切块正文的最大字符数 */
  "knowledge.max_chars": number;
  /** 相邻切块之间的重叠比例 */
  "knowledge.overlap_ratio": number;
  /** 解析阶段相似度阈值：相似度高于该值的片段判定为重复并去重 */
  "knowledge.dedup_threshold": number;
  /** 全局重排开关；单次问答可再通过请求级 use_rerank 关闭 */
  "knowledge.rerank_enabled": boolean;
  /** 需要脱敏的客户名词表 */
  "knowledge.customer_names": string[];
  /** 记录级结构化切片灰度开关（默认关闭）；动态切片关闭时沿用该行为 */
  "knowledge.record_chunk_enabled": boolean;
  /** 动态切片开关（默认关闭）：按页/章节与局部结构分流 */
  "knowledge.dynamic_chunk_enabled": boolean;
  /** 独占一行 `##` 的条目切分开关（默认关闭）：依赖动态切片，仅 Markdown / Word / TXT 生效 */
  "knowledge.bare_hash_enabled": boolean;
  /** 证据精确去重开关（默认关闭）：问答阶段正文逐字相同（含空白一致）的证据合并为一条，保留原始引用 */
  "knowledge.evidence_dedup_enabled": boolean;
  /** 证据多样性开关（默认关闭）：问答阶段优先不同材料，再用排序候选补齐剩余名额 */
  "knowledge.evidence_diversity_enabled": boolean;
  /** 证据结构多样性开关（默认关闭）：问答阶段优先结构类型不同的证据（段落/表格/引用/问答对…），剩余名额再按材料补齐 */
  "knowledge.evidence_structure_diversity_enabled": boolean;
  /** 补充召回开关（默认关闭）：仅在校验通过的多轮改写后额外召回原始问句，每问多 1 次 Embedding 请求 */
  "knowledge.rewrite_supplemental_recall_enabled": boolean;
}

const ConfigAPI = {
  get() {
    return request<ApiResponse<KnowledgeConfigData>>({
      url: `${API_PATH}/get`,
      method: "get",
    });
  },

  update(configs: Partial<KnowledgeConfigMap>) {
    return request<ApiResponse<KnowledgeConfigData>>({
      url: `${API_PATH}/update`,
      method: "post",
      data: { configs },
    });
  },

  testEmbedding() {
    return request<ApiResponse<ConnectivityResult>>({
      url: `${API_PATH}/test-embedding`,
      method: "post",
      data: {},
    });
  },

  testRerank() {
    return request<ApiResponse<ConnectivityResult>>({
      url: `${API_PATH}/test-rerank`,
      method: "post",
      data: {},
    });
  },

  testLlm() {
    return request<ApiResponse<ConnectivityResult>>({
      url: `${API_PATH}/test-llm`,
      method: "post",
      data: {},
    });
  },
};

export interface KnowledgeConfigData {
  /**
   * 知识库配置项。后端已合并默认值，键值类型固定；
   * 这里仍按可选读取，兼容缺键的旧部署，前端逐项兜底默认值。
   */
  configs: Partial<KnowledgeConfigMap>;
  active_model: {
    /** 生效来源：active = 「AI 对话」激活的配置；env = 后端 .env 的 OPENAI_* 默认配置 */
    source?: "active" | "env";
    name?: string;
    model_id?: string;
    base_url?: string;
    llm_model?: string;
  } | null;
  /** Embedding 配置（后端 env → settings，独立于生成模型） */
  embedding?: {
    model?: string;
    base_url?: string;
    dimensions?: number | null;
    configured?: boolean;
  };
  /** Rerank 配置（后端 env → settings，独立于生成模型） */
  rerank?: {
    model?: string;
    url?: string;
    base_url?: string;
    configured?: boolean;
  };
}

export default ConfigAPI;
