import { request } from "@utils";

export interface Anchor {
  node_id: string;
  locator?: string | null;
  page?: number | null;
  heading_path: string;
}
export interface SkeletonCounts {
  total: number;
  must_review: number;
  doubt: number;
  pre_cleared: number;
  confirmed_mandatory: number;
  confirmed_doubt: number;
  pending_mandatory: number;
  pending_doubt: number;
}
export interface SkeletonNode {
  node_id: string;
  kind: "chapter" | "section" | "toc" | "letter" | "table" | "materials_bucket" | "unassigned" | (string & {});
  entity_kind?: string;
  title: string;
  ordinal: number;
  anchor?: Anchor | null;
  meta: Record<string, number>;
  counts: SkeletonCounts;
  children?: SkeletonNode[];
}
export interface DocumentChapterAnchor {
  node_id: string;
  locator: string | null;
  page: number | null;
  heading_path: string[];
}
export interface DocumentChapterChild {
  node_id: string;
  kind: "section";
  title: string;
  ordinal: number;
  title_level: number;
  anchor?: DocumentChapterAnchor | null;
  meta: Record<string, never>;
  counts: Record<string, number>;
  children: never[];
}
export interface DocumentChapter {
  node_id: string;
  kind: "document_chapter";
  title: string;
  ordinal: number;
  anchor?: DocumentChapterAnchor | null;
  meta: {
    chapter_no: number;
    section_count: number;
    start_ordinal: number | null;
    end_ordinal: number | null;
    completed_from_toc: boolean;
    detection: string;
  };
  counts: Record<string, number>;
  children: DocumentChapterChild[];
}
export interface SkeletonResponse {
  snapshot_id: number;
  degraded: boolean;
  degraded_hint?: string | null;
  stats: { point_count: number; entity_count: number; unassigned_count: number; chapter_count: number; material_count: number };
  nodes: SkeletonNode[];
  document_chapters?: DocumentChapter[];
}
export interface Summary {
  snapshot_id: number;
  basic_info?: Record<string, string | null> | null;
  meta: { item_count: number; entity_count: number; batch: { total: number; succeeded: number; failed: number }; marker_count: number };
  metrics: { item_count: number; marker_count: number; must_review: number; doubt: number; score_total: number; attention_count: number; batch_total: number; batch_failed: number; qualification_count: number; substantive_count: number };
  review_hints: Array<{ title: string; detail: string }>;
  attention: { marker_omissions_count: number; must_review_count: number; self_check_count: number; examples: Array<{ kind: string; title: string; quote: string; anchor?: Anchor | null }> };
}
export interface RequirementEntry {
  point_id: string;
  text: string;
  category: string | null;
  level: string | null;
  substantive: boolean;
  quotes: Array<{ node_id: string | null; quote: string; anchor?: Anchor | null }>;
  materials_hint: boolean;
}
export interface ResponseRow {
  item_kind: string;
  item_ref: string;
  tier: "mandatory" | "doubt" | "pre_cleared";
  text: string;
  review_reason?: string | null;
  needs_review: boolean;
  confirmed: boolean;
  confirmed_at?: string | null;
  confirmed_by?: number | null;
  quote: string;
  anchor?: Anchor | null;
}
export interface MaterialItem {
  name: string;
  point_id: string;
  quote: string;
  anchor?: Anchor | null;
  library_state: "unmatched" | string;
}
export interface ChainEntity {
  kind: string;
  title: string;
  header: string[];
  rows: Array<{ node_id: string; cells: string[] }>;
  score_factors: Array<{ dimension: string; points: number; criteria: string; row_node_id: string }>;
  needs: Array<Record<string, unknown>>;
  chapter_node_ids: string[];
  title_source?: string;
  title_reason?: string;
  needs_review?: boolean;
  placeholder?: boolean;
  suppressed_node_ids?: number[] | string[];
}
export interface ChainResponse {
  snapshot_id: number;
  node: SkeletonNode & { entity?: ChainEntity };
  requirements: RequirementEntry[];
  responses: ResponseRow[];
  materials: MaterialItem[];
  location: { response_sections: string[]; score_factors: Array<{ dimension: string; points: number; criteria: string; row_node_id: string }>; target?: string | null; co_target_node_ids?: Array<number | string> };
}
/** 写作清单条目：一条要求/待写内容的三态准备状态。 */
export type WritingChecklistStatus = "pending" | "prepared" | "needs_verification";
export interface WritingChecklistPoint {
  point_id: string;
  text: string;
  category: string | null; // qualification|substantive|scoring|technical_commercial|format_attachment|other
  status: WritingChecklistStatus;
  needs_review: boolean;
  review_reason: string | null;
  materials: string[];
  response_section: string | null;
  unassigned_reason: string | null;
  quotes: Array<{ node_id: string | null; quote: string; anchor?: Anchor | null }>;
}
export interface WritingChecklistSection {
  node_id: string;
  title: string;
  kind: "chapter" | "section" | "toc" | "letter" | "table" | "materials_bucket" | "unassigned" | (string & {});
  entity_kind?: string | null; // letter | scoring_table | requirement_table | response_sheet | neutral_table
  placeholder?: boolean;
  anchor?: Anchor | null;
  meta: Record<string, number>; // point_count / material_count / entity_count / row_count / factor_count / points_total / gap_count / need_count
  counts: SkeletonCounts;
  points: WritingChecklistPoint[];
  children: WritingChecklistSection[];
}
export interface WritingChecklistResponse {
  snapshot_id: number;
  project_name: string | null;
  basic_info: Record<string, string | null>;
  degraded: boolean;
  degraded_hint: string | null;
  progress: { total: number; pending: number; prepared: number; needs_verification: number };
  sections: WritingChecklistSection[];
  materials: Array<{ name: string; point_ids: string[]; point_count: number }>;
  /** 标书大纲（评分办法镜像）；旧快照无评分规则时仅含格式附件与分组。 */
  outline: OutlineResponse;
  /** 施工图报警条：纯程序推导的缺口（红=结构性丢失，黄=提示项），红在前。 */
  gaps: OutlineGap[];
  /** 评分规则总览；旧快照无 scoring_rules 键时省略。 */
  scoring_summary?: ScoringSummary;
  /** 要求点三档映射（point_id → 档位）；旧快照无 tiering 键时省略。 */
  tiers?: Record<string, RequirementTier>;
}
/** 施工图报警条条目。kind：scoring_unstructured/empty_section/unmounted_points/date_not_parseable
 * 或评分自检 findings 透传（scoring_rules_failed/scoring_rule_quote_rejected/scoring_rule_total_mismatch）。 */
export interface OutlineGap {
  level: "red" | "yellow";
  kind: string;
  section_id: string | null;
  message: string;
  count: number | null;
}
/** 大纲章节来源：评分规则镜像 / 格式附件（按格式填写）/ 类别分组 / 其他要求桶。 */
export type OutlineSectionSource = "scoring_rule" | "format_attachment" | "requirement_group" | "other";
/** 客观分（逐项响应表）/ 主观分（按方案评审）。 */
export type ScoringNature = "objective" | "subjective";
/** 要求点三档：关键（缺了会废标）/ 重要（碰了扣分）/ 一般。 */
export type RequirementTier = "critical" | "important" | "normal";
export interface OutlineMaterial {
  name: string;
  when: string | null;
  form: string | null;
  /** 关联的要求点；要求分组章节的材料带该字段，评分办法章节的证明材料没有（可缺省）。 */
  point_id?: string | null;
}
export interface OutlineRequirementPoint {
  point_id: string;
  title: string;
  tier: RequirementTier | null;
  status: WritingChecklistStatus;
}
export interface OutlineSection {
  id: string;
  title: string;
  source: OutlineSectionSource;
  nature: ScoringNature | null;
  points_total: number | null;
  required_subsections: string[];
  requirement_points: OutlineRequirementPoint[];
  materials: OutlineMaterial[];
}
export interface OutlineResponse {
  sections: OutlineSection[];
}
export interface ScoringRuleProof {
  what: string;
  form: string | null;
  when: string | null;
}
export interface ScoringRule {
  name: string;
  points: number | null;
  nature: ScoringNature;
  formula: string | null;
  deduction_rules: string[];
  required_subsections: string[];
  defect_definition: string | null;
  proofs: ScoringRuleProof[];
  row_node_id: string;
  row_quote: string;
  entity_node_id: string;
}
export interface ScoringSummary {
  rules: ScoringRule[];
  total_points: number;
}
export interface ConfirmationResult {
  item_kind: string;
  item_ref: string;
  confirm_kind: "mandatory" | "doubt";
  method: "single" | "batch";
  confirmed_by: number;
  confirmed_at: string;
  created: boolean;
}
export interface BatchConfirmationResult { node_id: string; confirmed: number; already: number; total_doubt: number }

const base = "/bid/prep-report";
export default {
  summary(snapshotId: number) {
    return request<ApiResponse<Summary>>({ url: `${base}/snapshots/${snapshotId}/summary`, method: "get" });
  },
  skeleton(snapshotId: number) {
    return request<ApiResponse<SkeletonResponse>>({ url: `${base}/snapshots/${snapshotId}/skeleton`, method: "get" });
  },
  chain(snapshotId: number, nodeId: string) {
    return request<ApiResponse<ChainResponse>>({ url: `${base}/snapshots/${snapshotId}/skeleton-nodes/${encodeURIComponent(nodeId)}/chain`, method: "get" });
  },
  /** 写作清单：按应答文件骨架组织的写作视图（章节 → 要求 → 准备状态）。 */
  writingChecklist(snapshotId: number) {
    return request<ApiResponse<WritingChecklistResponse>>({ url: `${base}/snapshots/${snapshotId}/writing-checklist`, method: "get" });
  },
  confirm(snapshotId: number, itemRef: string, kind: "mandatory" | "doubt") {
    return request<ApiResponse<ConfirmationResult>>({ url: `${base}/snapshots/${snapshotId}/chain-items/${encodeURIComponent(itemRef)}/confirm`, method: "post", data: { kind } });
  },
  batchConfirmDoubts(snapshotId: number, nodeId: string) {
    return request<ApiResponse<BatchConfirmationResult>>({ url: `${base}/snapshots/${snapshotId}/skeleton-nodes/${encodeURIComponent(nodeId)}/doubts/batch-confirm`, method: "post" });
  },
};
