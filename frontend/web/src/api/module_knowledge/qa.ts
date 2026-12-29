import { request } from "@utils";
import type { AssetImage } from "./asset";
import type { AssetMetadata } from "./metadata";

const API_PATH = "/knowledge/qa";

/** 一轮会话历史，与后端 AskSchema.history / HistoryTurn 对齐 */
export interface HistoryTurn {
  role: "user" | "assistant";
  content: string;
}

export type AskBody = ({
  /** 旧单库契约。 */
  kb_id: number;
  kb_ids?: never;
} | {
  /** 显式跨库范围；服务端最多接受 5 个互不重复的可见知识库。 */
  kb_ids: number[];
  kb_id?: never;
}) & {
  question: string;
  mode?: "ask" | "retrieve";
  use_rerank?: boolean;
  debug?: boolean;
  /** 可选：不传时后端行为与单轮完全一致 */
  history?: HistoryTurn[];
  metadata_filters?: AssetMetadata;
  content_types?: string[];
  tags?: string[];
}

/** 经后端校验的检索证据预览；content 最多 300 字符。 */
export interface EvidenceItem {
  kb_id: number;
  chunk_id: string;
  source_type: "material" | "qa";
  content: string;
  metadata?: AssetMetadata;
  content_type?: string | null;
  tags?: string[];
  source_file?: string | null;
  page?: number | null;
  paragraph?: string | null;
  source?: string | null;
  score?: number | null;
  rrf_score?: number | null;
  /**
   * 命中切片关联的图片（以及同材料的手动上传附件）。
   * 只有通过「已发布 + 已脱敏 + 权限 + 正文一致性」校验的命中才会带图；
   * 图片不参与引用校验，引用项结构不变。
   */
  images?: AssetImage[];
}

export interface CitationItem {
  /** 引用解析到入选证据时为其经 DB 校验的真实知识库；解析不到（降级答案的失锚引用）为 null。 */
  kb_id?: number | null;
  source_type: "material" | "qa";
  chunk_id: string;
  quote: string;
  source_file?: string | null;
  page?: number | null;
}

export interface AskResult {
  answer: string;
  degraded?: boolean;
  degrade_reason?: string;
  citations?: CitationItem[];
  /** 已校验候选池；ask 的 selected 是实际送入生成的证据。 */
  hits?: EvidenceItem[] | null;
  selected?: EvidenceItem[] | null;
  /** 实际用于检索的问句（多轮改写后）；未改写时等于原问题 */
  retrieval_query?: string | null;
  rewrite_applied?: boolean;
  debug_info?: {
    hits?: Array<{
      chunk_id?: string;
      score?: number;
      rrf_score?: number;
      source?: string;
      paragraph?: string;
      page?: number;
      content?: string;
    }>;
    verify_ok?: boolean | null;
    retrieval_query?: string | null;
    rewrite_applied?: boolean;
    rewrite_reason?: string | null;
  };
}

const QAAPI = {
  ask(body: AskBody) {
    return request<ApiResponse<AskResult>>({
      url: `${API_PATH}/ask`,
      method: "post",
      data: body,
    });
  },
};

export default QAAPI;
