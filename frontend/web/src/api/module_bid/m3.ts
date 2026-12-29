import { request, type ExtendedRequestConfig } from "@utils";

export type M3Json = null | boolean | number | string | M3Json[] | { [key: string]: M3Json };
export interface Mutation { version: number }

/* ------------------------------------------------------------------ *
 * P0 契约
 *
 * 本节与 `backend/app/modules/bid/m3/intelligence/contracts.py` 一一对应：
 * 名称、字段与枚举取值全部取自该契约，前端不另立一套中间表示。
 * ------------------------------------------------------------------ */

/** 原文区域的写入权限：只有 technical_writable 允许流水线写入。 */
export type RegionKind = "preserved_artifact" | "declared_field" | "technical_writable" | "reference_only" | "unresolved";
/** 覆盖账本里一个原文块的状态。 */
export type CoverageStatus = "analyzed" | "not_analyzed" | "failed" | "unreadable" | "excluded";
/** 证据状态：candidate → evidence_verified / evidence_failed。 */
export type EvidenceState = "candidate" | "evidence_verified" | "evidence_failed";
/** 归并状态：single 独立；canonical 是归并组的主记录；merged 是被并入的候选。 */
export type MergeState = "single" | "merged" | "canonical";
/** 记录生命周期。 */
export type RecordStatus =
  | "candidate"
  | "evidence_verified"
  | "evidence_failed"
  | "merged"
  | "independent"
  | "mapped"
  | "unplaced"
  | "drafted"
  | "exception";
/** 合成 benchmark 之前模型置信度一律未校准，只用于呈现与排序。 */
export type Confidence = "uncalibrated" | "low" | "high";
/** 例外原因分类。 */
export type ExceptionCategory =
  | "evidence_failed"
  | "pending_placement"
  | "conflict"
  | "coverage_gap"
  | "missing_fact"
  | "material_issue"
  | "protected_region"
  | "a6_finding";
/** 例外处置状态：供系统追踪，不表示用户必须逐条点击或逐条批准。 */
export type ExceptionDisposition = "open" | "resolved" | "reopened";
/** 目标节点类型。 */
export type NodeType = "chapter" | "pending_placement";
/** 目标节点来源：采购章节号不得直接当作响应章节号。 */
export type NodeOrigin = "user_outline" | "procurement_specified" | "model_suggested";

/** 表格引用必须保留物理行列与单元格内区间。 */
export interface TableAnchor { row: number; column: number; cell_start: number; cell_end: number }
/** 逐字原文引用：程序按当前 source hash 复核，模型不得自行声明偏移。 */
export interface SourceRef { source_hash: string; block: number; start: number; end: number; quote: string; block_kind: string; table: TableAnchor | null }
/** 模型只允许提出块号与逐字引文，其余偏移由程序推导。 */
export interface ProposedRef { block: number; quote: string; row: number | null; column: number | null }
/** 原文分区：程序确定性切分，随范围授权冻结，不再单独确认。 */
export interface SourceRegion { region_id: string; block: number; start: number; end: number; kind: RegionKind; heading_path: string[] }
/** A scope-frozen source span validated as technical_writable. */
export interface WriteTarget { node_id: string; region_id: string; block: number; start: number; end: number }
/** 覆盖账本条目：一个原文块一行。 */
export interface CoverageEntry { block: number; kind: string; heading_path: string[]; status: CoverageStatus; reason: string }
/** 一条采购要求：保留独立候选 ID、条件、后果与全部来源证据。 */
export interface Requirement {
  requirement_id: string;
  content_hash: string;
  title: string;
  category: string;
  condition: string;
  consequence_or_score: string;
  responsibility: string;
  stage: string;
  evidence: SourceRef[];
  source_requirement_ids: string[];
  evidence_state: EvidenceState;
  merge_state: MergeState;
  status: RecordStatus;
  confidence: Confidence;
  conflict_with: string[];
}
/** 一条采购要求提交的材料。 */
export interface SubmissionMaterial {
  material_id: string;
  content_hash: string;
  name: string;
  condition: string;
  consequence_or_score: string;
  responsibility: string;
  evidence: SourceRef[];
  source_material_ids: string[];
  evidence_state: EvidenceState;
  merge_state: MergeState;
  status: RecordStatus;
  confidence: Confidence;
}
/** 目标响应大纲节点：响应章节不等于采购章节。 */
export interface ResponseOutlineNode {
  node_id: string;
  title: string;
  parent_node_id: string | null;
  ordinal: number;
  origin: NodeOrigin;
  node_type: NodeType;
  writable: boolean;
  write_region_id: string | null;
  rationale: string;
}
/** 要求到目标节点的映射：多条要求映射到同一节点是一个章节生成单元，不构成冲突。 */
export interface RequirementMapping {
  mapping_id: string;
  requirement_id: string;
  node_id: string;
  rationale: string;
  confidence: Confidence;
  validation: "verified" | "pending_placement" | "rejected";
  reason: string;
}
/** 待归位草案：独立存放，不插入原件，也不写入受保护区域。 */
export interface PendingPlacementDraft {
  draft_id: string;
  requirement_ids: string[];
  candidate_node_ids: string[];
  rationale: string;
  evidence: SourceRef[];
  status: ExceptionDisposition;
}
/** 统一例外记录：识别阶段的例外与 A6 findings 共用同一处置状态。 */
export interface PipelineException {
  exception_id: string;
  category: ExceptionCategory;
  reason: string;
  requirement_ids: string[];
  node_ids: string[];
  source_refs: SourceRef[];
  suggested_action: string;
  blocking: boolean;
  disposition: ExceptionDisposition;
  disposition_basis: string;
}
/** 实际运行的模型标识，不含任何凭据。 */
export interface ModelIdentity { provider: string; model: string; endpoint: string }
/** 服务端本轮生效的预算；前端只展示，不另设上限。 */
export interface ScopeBudgets {
  max_input_chars: number;
  max_batch_chars: number;
  max_batches: number;
  max_output_tokens: number;
  review_output_tokens: number;
}
/** 素材版本指纹。 */
export interface MaterialVersion { material_id: number; chapter_id: number; material_version: string }
/** 本轮素材策略。 */
export interface MaterialPolicy {
  mode: "auto_recommend" | "none" | "operator_selected";
  chapter_ids: number[];
  versions: MaterialVersion[];
}
/** 明确落在本轮范围之外的原文块。 */
export interface ScopeExclusion {
  block: number;
  kind: "not_analyzed" | "failed" | "unreadable" | "operator_excluded";
  reason: string;
}
/** 自动复核（A6）的覆盖范围：部分范围永远报 partial，不报通过。 */
export interface ReviewScope {
  mode: "auto_complete_scope" | "manual_artifact";
  coverage: "complete" | "partial";
  artifact_ids: string[];
  revisions: number[];
  reviewed_blocks: number[];
}
/** 唯一的任务级授权：不可变，范围变化必须重新确认。 */
export interface DispatchScope {
  scope_id: string;
  scope_hash: string;
  task_id: string;
  owner_id: number;
  source_hash: string;
  version: number;
  confirmation_version: number;
  model_identity: ModelIdentity;
  input_blocks: number[];
  exclusions: ScopeExclusion[];
  outline_node_ids: string[];
  mapping_ids: string[];
  write_targets: WriteTarget[];
  material_policy: MaterialPolicy;
  budgets: ScopeBudgets;
  review_scope: ReviewScope;
  confirmed_by: number;
  confirmed_at: string;
}
/** 操作者确认的范围内容：服务端据此冻结不可变的 DispatchScope。 */
export interface ScopeConfirmation extends Mutation {
  confirmation_version: number;
  outline_node_ids: string[];
  mapping_ids: string[];
  input_blocks: number[];
  exclusions: ScopeExclusion[];
  material_policy: MaterialPolicy;
}
/** 一次识别产出的目标响应大纲快照。 */
export interface OutlineSnapshot {
  source_hash: string;
  model_identity: ModelIdentity;
  budgets: ScopeBudgets;
  source_regions: SourceRegion[];
  nodes: ResponseOutlineNode[];
  requirements: Requirement[];
  materials: SubmissionMaterial[];
  mappings: RequirementMapping[];
  pending_placements: PendingPlacementDraft[];
  coverage: CoverageEntry[];
  exceptions: PipelineException[];
}
/** 生成大纲的请求：只带本轮显式提供的响应目录。 */
export interface OutlineRequest extends Mutation { user_outline: string | null }
export interface OutlineResult extends Mutation { outline: OutlineSnapshot | null }
export interface ScopeResult extends Mutation { scope: DispatchScope }
/** 一个章节生成单元：同一目标节点上的多条要求只生成一个单元。 */
export interface GenerationUnit {
  unit_id: string;
  node_id: string;
  requirement_ids: string[];
  material_ids: number[];
  status: "pending" | "drafted" | "failed";
  artifact_id: string | null;
  revision: number | null;
  artifact_hash: string | null;
  error: string;
}
/** A6 复核绑定：明确绑定工件、修订、哈希与范围，不推测「最新工件」。 */
export interface ReviewBinding {
  review_id: string;
  artifact_id: string;
  revision: number;
  artifact_hash: string;
  source_hash: string;
  scope_hash: string;
  coverage: "complete" | "partial";
  status: "pending" | "succeeded" | "failed";
  findings: PipelineException[];
}

/* ------------------------------------------------------------------ *
 * 任务工作区（既有契约）
 * ------------------------------------------------------------------ */

export interface SourceParagraph { path: number[]; text: string; plain: boolean }
export interface SourceBlock { index: number; text: string; kind: string; paragraphs: SourceParagraph[] }
export interface SourceInventory { sha256: string; blocks: SourceBlock[]; package_signature: Record<string, string> }
export interface ResponseTask { id: string; owner_id: number; request_key: string; filename: string; source_hash: string; package_signature: Record<string, string>; version: number; status: string; structure_confirmed: boolean; event_sequence: number; created_time: string }
export interface ResponseTaskSummary { id: string; filename: string; status: string; version: number; created_time: string }
export interface TaskChild extends Mutation { id: string; task_id: string; owner_id: number; source_hash: string }
export interface Zone { id: string; kind: RegionKind; source_start: number; source_end: number; evidence: SourceRef[] }
export interface ResponseZone extends Zone, TaskChild { confirmed_by: number }
export interface FieldSlot { id: string; field_id: string; zone_id: string; field: string; block: number; path: number[]; start: number; end: number; before: string }
export interface MaterialCandidate { chapter_id: number; material_id: number; title: string; material_version: string }
export interface MaterialBinding extends TaskChild { material_id: number; approved_by: number; chapter_id: number; material_version: string; basis: string }
export interface ResponseFill extends TaskChild { field_id: string; zone_id: string; span: FieldSlot; before: string; after: string | null; value_source: { kind: "manual"; user_id: number; version: number } | null; confirmed_by: number | null; basis: string | null; status: "manual_fill" | "filled" }
/** 冻结信封中的一条要求：账本义务或操作者直接选取的原文。 */
export interface GenerationRequirement { id: string; action: string; condition: string; source_refs: SourceRef[]; origin: string }
/** 冻结信封中的写作输入来源：操作者选段（source_refs）或目标区原文（zone）。 */
export interface GenerationSourceScope { kind: string; block_start: number; block_end: number; ref_count: number; chars: number; truncated: boolean; refs: SourceRef[] }
/** 冻结信封中的一条素材采用记录。 */
export interface GenerationBinding { id: string; obligation_id: string; material_version: string; chapter_id?: number | null; material_id?: number | null; title?: string }
/** 生成草稿段落：要么有素材支撑，要么显式标为待补。 */
export interface DraftParagraph { text: string; requirement_ids: string[]; material_binding_ids: string[]; kind: "response" | "missing_fact_notice" }
export interface GenerationEnvelope { contract: "m3-response-generation-1"; task_id: string; source_hash: string; ledger_version: number; zone_id: string; obligation_ids: string[]; requirements?: GenerationRequirement[]; source_scope?: GenerationSourceScope; bindings: GenerationBinding[]; fact_versions: M3Json[]; provider: string; model: string; output_budget: number }
export interface Generation extends TaskChild { zone_id: string; request_key: string; input_hash: string; envelope: GenerationEnvelope; status: string; approved_by: number | null; error: string; output: DraftParagraph[] }
export type ArtifactCapability = "layout" | "fillable_word" | "response_draft" | (string & {});
export interface Artifact extends TaskChild { revision: number; file_id: string; content_hash: string; capability: ArtifactCapability; validated: boolean; partial: boolean; manifest: { [key: string]: M3Json } }
/** A procurement-requested business form/material recorded by the response plan. */
export interface BusinessFormItem {
  material_id: string;
  name: string;
  condition: string;
  responsibility: string;
  status: string;
  evidence_state: EvidenceState;
  source_locations: string;
  source_refs: SourceRef[];
  placement?: "copied" | "pending_placement" | "not_copied";
  copied_blocks?: number[];
  copy_verified?: boolean;
  copy_reason?: string;
  source_region_ids?: string[];
}
export type RequirementDestinationKind =
  | "technical_response"
  | "manual_fact"
  | "pending_placement"
  | "evidence_pending"
  | "excluded_from_scope"
  | "unresolved";
export interface RequirementDestinationItem {
  requirement_id: string;
  title: string;
  destination: RequirementDestinationKind;
  reason: string;
  node_id: string | null;
  node_number: string | null;
  node_title: string | null;
  source_refs: SourceRef[];
}
export interface Review extends TaskChild { artifact_id: string; revision: number; artifact_hash: string; ledger_hash: string; material_hash: string; status: string; checked_zone_ids: string[]; summary: { [key: string]: M3Json } }
export interface ReviewEvidence { origin: "procurement" | "draft" | "material"; content_hash: string; block: number; start: number; end: number; quote: string; material_binding_id: string | null }
export interface Finding extends TaskChild { review_id: string; zone_id: string; obligation_ids: string[]; responsibility_owner: "user" | "data_source" | "program" | "generation" | "review"; evidence: ReviewEvidence[]; category: "manual_fill" | "unresolved" | "preservation" | "field_error" | "generation_failure" | "review_failure"; severity: "blocking" | "warning"; action: string; basis: string; disposition: (FindingDecision & { owner_id: number; version: number }) | null }
export interface FindingDecision { decision: "acknowledged" | "resolved" | "reopened"; basis: string }
export interface ResponseEvent extends TaskChild { sequence: number; event_type: string; payload: { [key: string]: M3Json } }
export interface Progress extends Mutation { status: string; event_sequence: number }
export interface Collection<T> { items: T[]; total: number; overflow: boolean }
export interface WorkspaceSummary { revision: number | null; source_zones: number; source_zones_resolved: number; obligations: number; obligations_disposed: number; technical_obligations: number; technical_material_bound: number; manual_fill: number; unresolved: number; generation_failed: number; review_failed: number; review_checked_zones: number; review_unchecked_zones: number; blocking: number }
export interface Workspace { task: ResponseTask; source: SourceInventory; summary: WorkspaceSummary; zones: ResponseZone[]; fills: ResponseFill[]; bindings: MaterialBinding[]; generations: Generation[]; reviews: Review[]; findings: Finding[]; artifacts: Artifact[] }

const taskPath = (id: string) => `/bid/m3/tasks/${encodeURIComponent(id)}`;
// A 2xx response may represent a blocked scheduler, never an automatic success toast.
function json<T>(config: ExtendedRequestConfig) {
  const options: ExtendedRequestConfig = { timeout: 30000, showSuccessMessage: false, showErrorMessage: false, ...config };
  return request<ApiResponse<T>>(options);
}
const BidM3API = {
  createTask(file: File, idempotencyKey: string) {
    const data = new FormData();
    data.append("file", file);
    return json<ResponseTask>({ url: "/bid/m3/tasks", method: "post", data, headers: { "Content-Type": "multipart/form-data", "Idempotency-Key": idempotencyKey } });
  },
  workspace(id: string) { return json<Workspace>({ url: `${taskPath(id)}/workspace`, method: "get" }); },
  /** 读取目标响应大纲、章节聚合要求、覆盖账本与统一例外。 */
  readOutline(id: string) { return json<OutlineResult>({ url: `${taskPath(id)}/outline`, method: "get" }); },
  /** 识别采购要求并生成目标响应大纲；只做一次，不需要逐项确认。 */
  createOutline(id: string, data: OutlineRequest) { return json<OutlineResult>({ url: `${taskPath(id)}/outline`, method: "post", data, timeout: 600000 }); },
  /** 唯一的任务级范围授权：冻结本轮范围并按章派发。 */
  confirmScope(id: string, data: ScopeConfirmation) { return json<ScopeResult>({ url: `${taskPath(id)}/scope`, method: "post", data }); },
  /** 统一例外队列。 */
  readExceptions(id: string) { return json<Collection<PipelineException>>({ url: `${taskPath(id)}/exceptions`, method: "get" }); },
  disposeException(id: string, exceptionId: string, data: Mutation & { disposition: ExceptionDisposition; disposition_basis: string }) {
    return json<Mutation>({ url: `${taskPath(id)}/exceptions/${encodeURIComponent(exceptionId)}`, method: "put", data });
  },
  materialCandidates(id: string) { return json<Collection<MaterialCandidate>>({ url: `${taskPath(id)}/materials/candidates`, method: "get" }); },
  fill(id: string, fillId: string, data: Mutation & { value: string; basis: string; source_kind: "manual" }) { return json<Mutation>({ url: `${taskPath(id)}/fills/${encodeURIComponent(fillId)}`, method: "put", data }); },
  review(id: string, revision: number) { return json<{ review: ReviewBinding }>({ url: `${taskPath(id)}/reviews/${revision}`, method: "get" }); },
  runReview(id: string, data: Mutation & { artifact_id: string; revision: number; artifact_hash: string }) { return json<Mutation & { review: ReviewBinding }>({ url: `${taskPath(id)}/reviews/run`, method: "post", data }); },
  disposeFinding(id: string, revision: number, findingId: string, data: Mutation & { disposition: ExceptionDisposition; disposition_basis: string }) {
    return json<Mutation>({ url: `${taskPath(id)}/reviews/${revision}/findings/${encodeURIComponent(findingId)}`, method: "put", data });
  },
  progress(id: string) { return json<Progress>({ url: `${taskPath(id)}/progress`, method: "get" }); },
  events(id: string, after = 0) { return json<Collection<ResponseEvent>>({ url: `${taskPath(id)}/events`, method: "get", params: { after } }); },
  download(id: string, revision: number, fileId: string) {
    const config: ExtendedRequestConfig = {
      url: `${taskPath(id)}/artifacts/${revision}/${encodeURIComponent(fileId)}`,
      method: "get",
      responseType: "blob",
      timeout: 30000,
      showErrorMessage: false,
    };
    return request<Blob>(config);
  },
  listTasks(limit = 100) { return json<Collection<ResponseTaskSummary>>({ url: "/bid/m3/tasks", method: "get", params: { limit } }); },
  remove(id: string, data: Mutation) { return json<{ deleted: boolean }>({ url: taskPath(id), method: "delete", data }); },
};
export default BidM3API;
