export interface BidProjectOut {
  id?: number | null;
  uuid?: string | null;
  created_time?: string | null;
  updated_time?: string | null;
  name: string;
  status: number;
}

export interface BidProjectCreatePayload {
  name: string;
}

export type BidProjectUpdatePayload = Partial<BidProjectCreatePayload>;

export interface BidProjectQuery {
  name?: string;
  purchaser?: string;
  status?: number;
}

export type BidTenderParseStatus = "pending" | "parsing" | "parsed" | "failed";

export interface BidTenderDocumentOut {
  id?: number | null;
  uuid?: string | null;
  created_time?: string | null;
  updated_time?: string | null;
  project_id: number;
  filename: string;
  file_format: string;
  file_size: number;
  content_hash: string;
  parse_status: BidTenderParseStatus;
  parse_error?: string | null;
  parsed_at?: string | null;
  status: number;
}

export interface BidTenderDocumentQuery {
  project_id?: number;
  parse_status?: BidTenderParseStatus;
}

/** 文档结构节点：招标文件解析后的有序节点树（表格 / 表格行节点正文为空）。 */
export interface BidDocumentNode {
  node_id: string;
  parent_node_id: string | null;
  ordinal: number;
  node_type: string;
  title_level: number | null;
  text: string;
  xml_path: string | null;
  attributes: Record<string, unknown>;
  warning_codes: string[];
  needs_review: boolean;
}

export interface BidDocumentNodeTree {
  snapshot_id: number;
  nodes: BidDocumentNode[];
}

/** 重点标记等级：critical 实质性、important 重要，null 表示「实质性要求」文本标记。 */
export type BidMarkerLevel = "critical" | "important" | null;

export interface BidMarkerClause {
  node_id: string;
  node_type: string;
  xml_path: string | null;
  marker: string;
  markers: string[];
  level: BidMarkerLevel;
  quote: string;
  start: number;
  end: number;
}

export interface BidMarkerList {
  marker_count: number;
  markers: BidMarkerClause[];
}

export type BidManualItemCategory =
  | "qualification"
  | "substantive"
  | "scoring"
  | "technical_commercial"
  | "format_attachment"
  | "other";

export interface BidManualItemSource {
  node_id: string;
  quote: string;
}

/** 人工分解新增事项的请求体。 */
export interface BidManualItemCreate {
  snapshot_id: number;
  requirement_text: string;
  category?: BidManualItemCategory | null;
  level?: string | null;
  source_refs: BidManualItemSource[];
  status?: "pending" | "prepared" | "needs_verification";
  note?: string | null;
  materials?: string[] | null;
  response_section?: string | null;
}

/** 事项类别：与后端 `BidChecklistUpdateSchema.category` 同一组枚举。 */
export type BidRequirementCategory =
  | "qualification"
  | "substantive"
  | "scoring"
  | "technical_commercial"
  | "format_attachment"
  | "other";

/** 证据引用：应标材料与出处，存于 `scope_refs.checklist.evidence`。 */
export interface BidEvidenceRef {
  name: string;
  source?: string | null;
  locator?: string | null;
  expires_at?: string | null;
  state: "pending" | "verified" | string;
}

export interface BidRequirementPointItem {
  point_id: string;
  title: string;
  requirement_text: string;
  category?: string | null;
  level?: string | null;
  status: "pending" | "prepared" | "needs_verification" | string;
  note?: string;
  materials?: string[];
  response_section?: string | null;
  /** 响应策略：这条准备怎么答。 */
  plan?: string | null;
  /** 已挂证据。 */
  evidence?: BidEvidenceRef[];
  /** 模型给出的应答归属建议（保存在 a1_analysis，仅供回看）。 */
  suggested_owner?: string | null;
  score?: { dimension?: string | null; points?: number | null; criteria?: string | null } | null;
  scope_refs: Array<Record<string, unknown>>;
  source_node_ids: string[];
  source_quotes: string[];
  needs_review: boolean;
  review_reason?: string | null;
  marker_blocked?: boolean;
  /** 板块标签：按章标题正则打标（评分办法/符合性/实质性/技术要求/商务要求/应答表/其他），仅用于显示分组。 */
  section_label?: string;
}

/** 自动对账条目：编号串条数 vs 清单引用条数，服务端纯程序算术。
 * 评分/要求表已随 v4 实体化整表交付，不再按行对账。 */
export interface BidReconciliationEntry {
  kind: "numbered_run";
  node_id: string;
  locator: string;
  /** 编号项条数。 */
  items?: number;
  /** 清单引用条数。 */
  cited?: number;
  /** 实体已整表/整函交付的条数（不计缺口）。 */
  delivered?: number;
  match: boolean;
}

/** 解析报告：报告页一行事项的紧凑结构。 */
export interface BidReportEntry {
  /** 判别字段：文本条目无实体类型（undefined），实体条目为 "entity"。 */
  item_type?: undefined;
  point_id: string;
  title: string;
  category?: string | null;
  status: string;
  materials: string[];
  response_section?: string | null;
  needs_review: boolean;
  review_reason?: string | null;
  score?: { dimension?: string | null; points?: number | null; criteria?: string | null } | null;
  source_node_ids: string[];
  source_quotes: string[];
  section_label?: string;
}

export type BidEntityKind = "scoring_table" | "requirement_table" | "response_sheet" | "letter" | "neutral_table";

export interface BidReportEntity {
  kind: BidEntityKind;
  category: string;
  node_id: string;
  title: string;
  header: string[];
  rows: Array<{ node_id: string; cells: string[] }>;
  score_factors: Array<{ dimension: string; points: number; criteria: string; row_node_id: string }>;
  needs: Array<Record<string, unknown>>;
  needs_review: boolean;
  chapter_node_ids: string[];
  title_source?: string;
  title_reason?: string;
  placeholder?: boolean;
  suppressed_node_ids?: number[] | string[];
}

export interface BidReportEntityItem {
  item_type: "entity";
  node_id: string;
  entity_kind: BidEntityKind;
  category: string;
  title: string;
  needs_review: boolean;
  row_count: number;
  factor_count: number;
  /** 仅评分表为数值，其余实体为 null。 */
  points_total: number | null;
}

/** 报告板块：qualification / substantive / scoring / requirements / other。 */
export interface BidReportSection {
  count: number;
  /** 实体条目数（整表/整函）；纯实体板块 count=0 但 entity_count>0。 */
  entity_count?: number;
  items: Array<BidReportEntry | BidReportEntityItem>;
}

/** 自检提示分组条目：相同说明合并计数。 */
export interface BidSelfCheckSummary {
  explanation: string;
  count: number;
}

/** 素材切章状态：pending 待切章 → parsed 已切章 / failed 切章失败。 */
export type BidMaterialExtractStatus = "pending" | "parsed" | "failed";

/** 章节状态：draft 切章草稿 → available 人工核对通过 / disabled 已停用。 */
export type BidMaterialChapterStatus = "draft" | "available" | "disabled";
export type BidMaterialChapterPurpose = "technical" | "non_technical";

/** 素材（历史投标文件）基本信息，列表与详情共用。 */
export interface BidMaterialOut {
  id?: number | null;
  uuid?: string | null;
  created_time?: string | null;
  updated_time?: string | null;
  title: string;
  filename: string;
  file_format: string;
  file_size: number;
  content_hash: string;
  source_project_name?: string | null;
  remark?: string | null;
  extract_status: BidMaterialExtractStatus;
  extract_error?: string | null;
  chapter_count: number;
  parsed_at?: string | null;
  status: number;
}

/** 章节摘要：列表用，不含正文。 */

export interface BidMaterialChapterSummary {
  id?: number | null;
  uuid?: string | null;
  created_time?: string | null;
  updated_time?: string | null;
  material_id: number;
  ordinal: number;
  title: string;
  char_count: number;
  needs_review: boolean;
  tags?: string[] | null;
  purpose?: BidMaterialChapterPurpose | null;
  status: BidMaterialChapterStatus;
  usage_count: number;
  last_used_at?: string | null;
}


/** 素材详情：基本信息 + 章节摘要列表。 */
export interface BidMaterialDetail extends BidMaterialOut {
  chapters: BidMaterialChapterSummary[];
}

/** 素材编辑参数。 */
export interface BidMaterialUpdatePayload {
  title?: string;
  source_project_name?: string | null;
  remark?: string | null;
  status?: number;
}

/** 素材查询参数。 */
export interface BidMaterialQuery {
  title?: string;
  source_project_name?: string;
  extract_status?: BidMaterialExtractStatus;
  status?: number;
}

/** 跨素材章节检索参数（P2 挑选挂载数据源）。 */
export interface BidMaterialChapterQuery {
  keyword?: string;
  tag?: string;
  status?: BidMaterialChapterStatus;
  source_project_name?: string;
}

/**
 * 素材分流分组：
 * - technical 技术候选（默认进入核对队列，确认前不可用于写作）
 * - excluded 不作为技术素材（导航目录、报价、函件、资信等）
 * - review 待核（边界不明、图文未读清等）
 */
export type BidMaterialPreviewGroup = "technical" | "excluded" | "review";

/** 基线条目：当前切章器在同一原件上的回放结果（不是库里已人工编辑的章节行）。 */
export interface BidMaterialPreviewBaselineEntry {
  /** 基线序号（从 1 起）。 */
  ordinal: number;
  title: string;
  /** 原文块范围（闭区间）。 */
  start_block: number;
  end_block: number;
}

/** 分流条目：一个原文范围 + 用途判定。 */
export interface BidMaterialPreviewItem {
  id: string;
  title: string;
  group: BidMaterialPreviewGroup;
  /** 判定理由，后端给出可读文案（可能是中文原文，前端原样展示）。 */
  reasons: string[];
  start_block: number;
  end_block: number;
  /** 关联到的基线序号；为空表示未匹配到基线（需人工定位）。 */
  baseline_ordinals: number[];
  /** 原文摘录。 */
  excerpt: string;
  char_count: number;
}

/** 分组计数（预览结论，非库内状态统计）。 */
export interface BidMaterialPreviewCounts {
  technical: number;
  excluded: number;
  review: number;
}

export interface BidMaterialExtractionDecision {
  id: number;
  item_id: string;
  decision: "technical" | "excluded";
  method: "single" | "batch";
  status: "active" | "undone";
  chapter_id: number | null;
  note: string | null;
}

export interface BidMaterialExtractionConfirmPayload {
  source_hash: string;
  parser_version: string;
  rule_version: string;
  method: "single" | "batch";
  decisions: Array<{ item_id: string; decision: "technical" | "excluded"; note?: string }>;
}

export interface BidMaterialExtractionUndoPayload {
  decision_ids: number[];
  note?: string;
}

/**
 * 只读分流对照预览。
 *
 * 绑定素材 ID、原件哈希、解析版本与分流规则版本；`baseline` 为基线回放，
 * `items` 为分流结论，`counts` 为本次预览的分组计数。
 */
export interface BidMaterialExtractionPreview {
  material_id: number;
  source_hash: string;
  parser_version: string;
  rule_version: string;
  baseline: BidMaterialPreviewBaselineEntry[];
  items: BidMaterialPreviewItem[];
  counts: BidMaterialPreviewCounts;
  decisions: BidMaterialExtractionDecision[];
}

/** 跨素材章节检索行。 */

export interface BidMaterialChapterPageItem {
  id: number;
  material_id: number;
  material_title: string;
  source_project_name?: string | null;
  ordinal: number;
  title: string;
  char_count: number;
  tags?: string[] | null;
  purpose?: BidMaterialChapterPurpose | null;
  status: BidMaterialChapterStatus;
  usage_count: number;
}

/** 方案生成状态：pending 待生成 → generating 生成中 → succeeded 成功 / failed 失败。 */
export type BidWritingGenerationStatus =
  | "pending"
  | "generating"
  | "succeeded"
  | "failed";

/** 评分规则下拉项：来自招标文件解析出的评分办法，index 提交时原样传回。 */
export interface BidWritingRule {
  index: number;
  name: string;
  points?: number | null;
  /** 评分标准原文（截断预览）。 */
  row_quote: string;
  /** 必须包含的小节。 */
  required_subsections: string[];
  /** 该评分规则默认关联的需求点 ID。 */
  default_requirement_point_ids: string[];
}

/** (b) 槽预览入参。 */
export interface BidWritingContextPreviewPayload {
  project_id: number;
  /** 评分规则序号（1 起）。 */
  rule_index: number;
  /** 勾选的需求点 ID（可增删）。 */
  requirement_point_ids: string[];
}

/** (b) 槽预览结果：context_block 人工增删确认后即为最终提交文本。 */
export interface BidWritingContextPreview {
  project_name: string;
  chapter_title: string;
  /** (a) 槽评分依据全文。 */
  scoring_text: string;
  /** (b) 槽组装全文（人工确认后提交）。 */
  context_block: string;
  basic_info: Record<string, unknown>;
}

/** 质量门禁：标注计数（来源 / gap / 需确认 / 待补 / 待核）。 */
export interface BidWritingAnnotations {
  source: number;
  gap: number;
  needs_confirm: number;
  to_fill: number;
  to_verify: number;
}

/** 质量门禁：需求点覆盖矩阵。 */
export interface BidWritingCoverage {
  covered: string[];
  uncovered: string[];
  total: number;
}

/** 质量门禁：素材残留命中项（命中即疑似他项目信息残留）。 */
export interface BidWritingResidueHit {
  term: string;
  count: number;
  /** 命中来源（素材标签）。 */
  source: string;
}

/** 质量门禁：挂载章节与产出的抽样重叠率。 */
export interface BidWritingMaterialUsage {
  chapter_id: number;
  title: string;
  char_count: number;
  overlap_ratio: number;
}

/** 质量门禁四件套：生成完成后落 metrics。 */
export interface BidWritingMetrics {
  tokens?: { input?: number; output?: number } | null;
  output_chars?: number;
  annotations?: BidWritingAnnotations;
  coverage?: BidWritingCoverage;
  residue?: BidWritingResidueHit[];
  material_usage?: BidWritingMaterialUsage[];
}

/** 生成记录列表行。 */
export interface BidWritingGeneration {
  id: number;
  project_id: number;
  chapter_title: string;
  status: BidWritingGenerationStatus;
  error?: string | null;
  model_name?: string | null;
  metrics?: BidWritingMetrics | null;
  rule_ref?: Record<string, unknown> | null;
  /** 挂载的素材章节 ID。 */
  material_ids?: number[] | null;
  /** 是否有 docx 产物。 */
  has_docx: boolean;
  started_at?: string | null;
  finished_at?: string | null;
  created_time?: string | null;
}

/** 生成记录详情：列表行 + 审计文本。 */
export interface BidWritingGenerationDetail extends BidWritingGeneration {
  /** (b) 槽确认文本（实际发送内容）。 */
  context_block: string;
  output_text?: string | null;
  /** 发送全文（审计）。 */
  prompt_text: string;
  docx_path?: string | null;
}

/** 触发生成入参（= 一次真实模型调用）。 */
export interface BidWritingGenerationCreatePayload {
  project_id: number;
  rule_index: number;
  requirement_point_ids: string[];
  /** 挂载素材章节 ID（仅 available，最多 20 个）。 */
  chapter_ids: number[];
  /** (b) 槽人工确认文本。 */
  context_block: string;
}

/** 生成记录分页过滤。 */
export interface BidWritingGenerationQuery {
  project_id?: number;
  status?: BidWritingGenerationStatus;
}

/** 解析报告：六板块聚合 + 指标 + 材料清单 + 自检提示。 */
export interface BidReport {
  snapshot_id: number;
  basic_info?: Record<string, unknown> | null;
  metrics: {
    item_count: number;
    marker_count: number;
    needs_review: number;
    marker_omissions: number;
    batch_total: number;
    batch_failed: number;
  };
  sections: Partial<Record<"qualification" | "substantive" | "scoring" | "requirements" | "other", BidReportSection>>;
  materials: Array<{ name: string; count: number }>;
  self_checks: {
    total: number;
    summary: BidSelfCheckSummary[];
    gaps: Array<Record<string, unknown>>;
  };
  reconciliation?: BidReconciliationEntry[];
  entities: BidReportEntity[];
}

/** 格式件解析状态：pending 待解析 → parsed 已解析 / failed 解析失败。 */
export type BidPartParseStatus = "pending" | "parsed" | "failed";

/** 空位类型：与后端 `BidPartSlotKind` 一致（七种）。 */
export type BidPartSlotKind =
  | "label"
  | "underline"
  | "date"
  | "blank_date"
  | "cell"
  | "seal"
  | "sign";

/** 空位状态：unmapped 未映射 → mapped 已映射 → filled 已写回。 */
export type BidPartSlotStatus = "unmapped" | "mapped" | "filled";

/** 值来源：manual 手动输入 / basic_info 项目信息 / enterprise_fact 主体档案 / none 未设置。 */
export type BidPartValueSource = "basic_info" | "enterprise_fact" | "manual" | "none";

/** 格式件摘要：左侧列表与分页查询共用。 */
export interface BidPartDocOut {
  id?: number | null;
  uuid?: string | null;
  created_time?: string | null;
  updated_time?: string | null;
  project_id: number;
  name: string;
  filename: string;
  file_format: string;
  file_size: number;
  parse_status: BidPartParseStatus;
  parse_error?: string | null;
  /** 空位计数（按 kind）。 */
  slot_summary?: Record<string, number> | null;
  filled_at?: string | null;
  status: number;
}

/** 空位：格式件内的一个待填位置。 */
export interface BidPartSlotOut {
  id?: number | null;
  uuid?: string | null;
  created_time?: string | null;
  updated_time?: string | null;
  doc_id: number;
  kind: BidPartSlotKind;
  /** 文档序定位。 */
  locator: Record<string, unknown>;
  /** 归一化锚文本。 */
  anchor_text: string;
  /** 前后文。 */
  context_text: string;
  value_source?: BidPartValueSource | null;
  /** 值键：basic_info 固定 project_name；enterprise_fact 取档案键。 */
  value_key?: string | null;
  /** 填写值（日期为 YYYY-M-D）。 */
  value_text?: string | null;
  status: BidPartSlotStatus;
}

/** 格式件详情：摘要 + 空位清单（上传 / 重解析直接返回该结构）。 */
export interface BidPartDocDetail extends BidPartDocOut {
  slots: BidPartSlotOut[];
}

/** 写回自检结果：三层核验（部件 / 结构 / 差异）。 */
export interface BidPartFillCheck {
  ok: boolean;
  parts_ok: boolean;
  structure_ok: boolean;
  diff_ok: boolean;
  /** 差异详情（前 N 条）。 */
  details: string[];
}

/** 写回结果摘要。 */
export interface BidPartFillResult {
  filled_count: number;
  skipped_count: number;
  /** 锚定失败（未命中）的空位描述。 */
  missed: string[];
  check: BidPartFillCheck;
}

/** 空位值批量保存的一行。 */
export interface BidPartSlotUpdateItem {
  id: number;
  value_source?: BidPartValueSource | null;
  value_key?: string | null;
  value_text?: string | null;
  status?: BidPartSlotStatus | null;
}

/** 批量保存空位值请求体。 */
export interface BidPartSlotsUpdatePayload {
  items: BidPartSlotUpdateItem[];
}

/** 投标主体档案（enterprise_fact 值来源，项目级人工维护）。 */
export interface BidPartProfile {
  profile: Record<string, string>;
}

export type BidAssemblyStatus = "draft" | "running" | "done" | "failed";

export interface BidAssemblyTaskOptions {
  rebuild_toc?: boolean | null;
  rebuild_pagination?: boolean | null;
  naming_template?: string | null;
}

export interface BidAssemblyCheckSummaryEntry {
  passed?: boolean | null;
  violations?: number | null;
}

export interface BidAssemblyTaskOut {
  id?: number | null;
  name?: string | null;
  status?: BidAssemblyStatus | null;
  project_id?: number | null;
  check_summary?: Record<string, BidAssemblyCheckSummaryEntry> | null;
  created_time?: string | null;
  updated_time?: string | null;
}

export interface BidAssemblyCheckOut {
  id?: number | null;
  task_id?: number | null;
  name?: string | null;
  passed?: boolean | null;
  violations?: number | null;
  evidence?: unknown | null;
}

export interface BidAssemblyTaskDetail extends BidAssemblyTaskOut {
  chapter_ids?: number[] | null;
  options?: BidAssemblyTaskOptions | null;
  output_path?: string | null;
  output_hash?: string | null;
  error?: string | null;
  word_refresh_hint?: string | null;
  checks?: BidAssemblyCheckOut[] | null;
}

export interface BidAssemblyTaskCreatePayload {
  project_id: number;
  name?: string;
  part_ids: number[];
  chapter_ids?: number[];
  options?: BidAssemblyTaskOptions;
}

export interface BidAssemblyTaskQuery {
  project_id?: number;
  status?: BidAssemblyStatus;
}

/** 格式件分页过滤。 */
export interface BidPartQuery {
  name?: string;
  project_id?: number;
  parse_status?: BidPartParseStatus;
  status?: number;
}

/** 与后端 `backend/app/modules/bid/route/schema.py` 对齐。 */
export type BidRouteFromKind = "scoring_rule" | "requirement_point" | "slot" | "part_doc";
export type BidRouteAction = "target_override" | "needs_resolve" | "supply" | "final_confirm";

export interface BidRouteTargetRef {
  kind: string;
  id: number | string | null;
  label: string;
}

export interface BidRouteManualState {
  id: number;
  action: string;
  payload: Record<string, unknown> | null;
  note: string | null;
}

export interface BidRouteRow {
  from_kind: "scoring_rule" | "requirement_point" | "slot";
  from_ref: string;
  label: string;
  category: string | null;
  nature: string | null;
  points: number | null;
  tier: string | null;
  default_target: BidRouteTargetRef | null;
  effective_target: BidRouteTargetRef | null;
  executor: string;
  coverage: { covered: boolean | null; by: string | null };
  manual: BidRouteManualState[];
  source_quote: string | null;
  part_doc_id: number | null;
  part_doc_name: string | null;
}

export interface BidRouteOrphanedState {
  id: number;
  from_kind: string;
  from_ref_key: string;
  action: string;
  payload: Record<string, unknown> | null;
  note: string | null;
  created_time: string;
}

export interface BidRouteTable {
  project_id: number;
  snapshot_id: number | null;
  generated_at: string;
  rows: BidRouteRow[];
  summary: {
    by_kind: { scoring_rule: number; requirement_point: number; slot: number; uncovered: number };
    needs_resolve_open: number;
  };
  orphaned: BidRouteOrphanedState[];
}

export interface BidRouteStatePayload {
  project_id: number;
  from_kind: string;
  from_ref_key: string;
  action: BidRouteAction;
  payload?: Record<string, unknown> | null;
  note?: string | null;
}

export interface BidRouteStateOut {
  id: number;
  project_id: number;
  from_kind: string;
  from_ref_key: string;
  action: string;
  payload: Record<string, unknown> | null;
  note: string | null;
  created_time: string;
  updated_time: string;
}

export type BidCoverageSeverity = "key_gap" | "hint" | "ok";

export interface BidCoverageRow {
  direction: "forward" | "reverse";
  item_kind: string;
  item_ref: string;
  item_label: string;
  passed: boolean;
  severity: BidCoverageSeverity;
  finding: string | null;
  evidence: Record<string, unknown> | null;
}

export interface BidCoverageSnapshot {
  project_id: number;
  run_uuid: string;
  created_time: string;
  gate: boolean;
  counts: Record<string, number>;
  key_gaps: BidCoverageRow[];
  rows: BidCoverageRow[];
}

export type BidReviewFindingStatus = "open" | "confirmed" | "corrected" | "not_applicable" | "unreadable";

export interface BidReviewFinding {
  id: number;
  snapshot_id: number;
  source_kind: string;
  source_ref: string;
  severity: string;
  status: BidReviewFindingStatus;
  title: string;
  explanation: string;
  evidence: unknown;
  payload: Record<string, unknown> | null;
  disposition_payload: Record<string, unknown>;
  note: string | null;
}

export interface BidReviewFindingDisposition {
  status: BidReviewFindingStatus;
  payload?: { before: string; after: string } | null;
  note?: string | null;
}
