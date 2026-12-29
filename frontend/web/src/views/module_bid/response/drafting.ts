/**
 * M3 目标响应大纲、章节聚合、范围授权与统一例外的纯函数。
 *
 * 这里只放可确定性计算的部分：引用构造、章节聚合、覆盖结论、范围载荷、例外归并与 A6 结论。
 * 页面只负责展示与提交，判定口径必须集中在这里，避免同一事实在多处出现不同说法。
 *
 * 类型全部取自 `@/api/module_bid/m3` 中的 P0 契约，与后端
 * `backend/app/modules/bid/m3/intelligence/contracts.py` 一一对应。
 */

import type {
  CoverageEntry,
  CoverageStatus,
  Artifact,
  BusinessFormItem,
  ExceptionCategory,
  ExceptionDisposition,
  MaterialPolicy,
  M3Json,
  OutlineSnapshot,
  PipelineException,
  Requirement,
  RequirementDestinationItem,
  RequirementMapping,
  Generation,
  ResponseOutlineNode,
  ReviewBinding,
  ScopeConfirmation,
  ScopeExclusion,
  SourceRef,
} from "@/api/module_bid/m3";

/**
 * 块文本的码点长度。
 *
 * 后端用 Python 的 `len(text)` 切片，前端必须按码点而不是 UTF-16 码元计数，
 * 否则生僻字之后的偏移会整体错位，逐字校验必然失败。
 */
export function codePointLength(text: string): number {
  return Array.from(text).length;
}

/** 按码点切块文本，口径与后端一致。 */
export function sliceByCodePoints(text: string, start: number, end: number): string {
  return Array.from(text).slice(start, end).join("");
}

/**
 * 构造一条逐字原文引用。
 *
 * 范围非法时返回 `null`，避免摘录或计划核对使用错误的偏移。
 * 表格引用另需保留行列与单元格内区间，由后端校验后回填。
 */
export function buildSourceRef(
  sourceHash: string,
  blockText: string,
  block: number,
  start: number,
  end: number,
  blockKind = "paragraph"
): SourceRef | null {
  if (!Number.isInteger(start) || !Number.isInteger(end)) return null;
  if (start < 0 || end <= start || end > codePointLength(blockText)) return null;
  return { source_hash: sourceHash, block, start, end, quote: sliceByCodePoints(blockText, start, end), block_kind: blockKind, table: null };
}

/** 合并引用：同一块同一范围只保留一条，顺序按块与起点稳定。 */
export function mergeSourceRefs(refs: SourceRef[]): SourceRef[] {
  const seen = new Set<string>();
  const merged: SourceRef[] = [];
  for (const ref of refs) {
    const key = `${ref.block}:${ref.start}:${ref.end}`;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(ref);
  }
  return merged.sort((left, right) => left.block - right.block || left.start - right.start);
}

/** 草稿段落的性质：待补事实 / 原文直引 / 素材支撑。 */
export type ParagraphNature = "missing_fact" | "source_only" | "material_backed";

/**
 * 区分「缺事实占位」与「有依据的正文」。
 *
 * 只有 `missing_fact_notice` 才是待补项；`response` 段落即使没有引用素材，
 * 也是由冻结原文支撑的有效正文（原文直引），不能标成待补。
 */
export function paragraphNature(paragraph: { kind: string; material_binding_ids: string[] }): ParagraphNature {
  if (paragraph.kind === "missing_fact_notice") return "missing_fact";
  return paragraph.material_binding_ids.length ? "material_backed" : "source_only";
}

/**
 * 把鼠标选区换算成块内字符范围。
 *
 * 选区必须落在同一个块的原文节点内，且渲染文本要与块文本逐字一致，
 * 否则偏移无法与原件对齐，宁可不给选区也不给出错误的引用。
 */
export function selectionRange(element: HTMLElement, selection: Selection | null): { start: number; end: number } | null {
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0);
  if (!element.contains(range.startContainer) || !element.contains(range.endContainer)) return null;
  const before = document.createRange();
  before.selectNodeContents(element);
  before.setEnd(range.startContainer, range.startOffset);
  const start = codePointLength(before.toString());
  const end = start + codePointLength(range.toString());
  if (end <= start) return null;
  return { start, end };
}

/* ------------------------------------------------------------------ *
 * 要求状态：自动草案 / 待归位 / 未生成 / 被阻断
 * ------------------------------------------------------------------ */

/** 一个要求在本轮的草案状态。 */
export type DraftState = "auto_drafted" | "pending_placement" | "not_drafted" | "blocked";
/** 一个要求与目标节点的映射状态。 */
export type MappingState = "mapped" | "unplaced" | "merged";

/** 阻断要求 ID：证据校验失败、映射被否决或存在阻断例外的要求。 */
export function blockingRequirementIds(exceptions: PipelineException[]): Set<string> {
  const ids = new Set<string>();
  for (const exception of exceptions) {
    if (!exception.blocking) continue;
    for (const id of exception.requirement_ids) ids.add(id);
  }
  return ids;
}

/**
 * 一个要求的草案状态。
 *
 * 有效证据 + 已确认映射 → 进入章节生成单元；映射不确定 → 独立待归位草案；
 * 证据无效、映射被否决或命中阻断例外 → 被阻断，只影响该要求本身。
 */
export function requirementDraftState(input: { requirement: Requirement; mapping?: RequirementMapping; blocked?: boolean }): DraftState {
  const { requirement, mapping, blocked = false } = input;
  if (blocked || requirement.evidence_state === "evidence_failed") return "blocked";
  if (mapping?.validation === "rejected") return "blocked";
  if (mapping?.validation === "pending_placement" || requirement.status === "unplaced") return "pending_placement";
  if (requirement.status === "drafted") return "auto_drafted";
  return "not_drafted";
}

/** 映射状态：被归并的候选、被确认映射的独立要求、尚未归位的要求。 */
export function requirementMappingState(requirement: Requirement, mapping?: RequirementMapping): MappingState {
  if (requirement.merge_state === "merged") return "merged";
  if (!mapping || mapping.validation !== "verified") return "unplaced";
  return "mapped";
}

/** 要求 → 映射记录。 */
export function mappingsByRequirement(outline: OutlineSnapshot | null): Map<string, RequirementMapping> {
  const map = new Map<string, RequirementMapping>();
  for (const mapping of outline?.mappings ?? []) map.set(mapping.requirement_id, mapping);
  return map;
}

/**
 * 目标节点 → 落到该节点的要求。
 *
 * 待归位要求也保留在其目标节点下，供完整响应目录和独立草案共同呈现；
 * 被否决的映射仍挂在原节点上，便于显示未完成状态。
 */
export function requirementsByNode(outline: OutlineSnapshot | null): Map<string, Requirement[]> {
  const grouped = new Map<string, Requirement[]>();
  if (!outline) return grouped;
  const index = new Map(outline.requirements.map(item => [item.requirement_id, item]));
  for (const node of outline.nodes) grouped.set(node.node_id, []);
  for (const mapping of outline.mappings) {
    const requirement = index.get(mapping.requirement_id);
    if (!requirement) continue;
    const bucket = grouped.get(mapping.node_id);
    if (!bucket) continue;
    bucket.push(requirement);
  }
  return grouped;
}

/**
 * 本轮会被派发的要求。
 *
 * 证据已核实、未被硬阻断、且目标可写（或映射待归位，可独立成稿）。
 * 低置信与待归位都不构成生成前门槛。
 */
export function draftableRequirements(outline: OutlineSnapshot | null): Requirement[] {
  if (!outline) return [];
  const blocked = blockingRequirementIds(outline.exceptions);
  const index = new Map(outline.requirements.map(item => [item.requirement_id, item]));
  const nodes = new Map(outline.nodes.map(node => [node.node_id, node]));
  const picked: Requirement[] = [];
  const seen = new Set<string>();
  for (const mapping of outline.mappings) {
    if (mapping.validation === "rejected" || seen.has(mapping.requirement_id)) continue;
    const requirement = index.get(mapping.requirement_id);
    if (!requirement || requirement.evidence_state !== "evidence_verified") continue;
    if (blocked.has(requirement.requirement_id)) continue;
    if (mapping.validation === "verified") {
      const node = nodes.get(mapping.node_id);
      const region = node?.write_region_id
        ? outline.source_regions.find(item => item.region_id === node.write_region_id)
        : undefined;
      if (!node || !node.writable || !region || region.kind !== "technical_writable") continue;
    } else if (mapping.validation === "pending_placement") {
      const node = nodes.get(mapping.node_id);
      if (!node || node.node_type !== "pending_placement") continue;
    }
    seen.add(requirement.requirement_id);
    picked.push(requirement);
  }
  return picked;
}

/** 待归位要求：证据可核实，但目标位置待定；生成独立草案，不插入原件。 */
export function pendingPlacementRequirements(outline: OutlineSnapshot | null): Requirement[] {
  if (!outline) return [];
  const mappings = mappingsByRequirement(outline);
  const blocked = blockingRequirementIds(outline.exceptions);
  return outline.requirements.filter(item => {
    if (blocked.has(item.requirement_id) || item.evidence_state !== "evidence_verified") return false;
    const mapping = mappings.get(item.requirement_id);
    return mapping?.validation === "pending_placement" || (!mapping && item.status === "unplaced");
  });
}

/** 一个章节生成单元：一个目标节点 + 聚合到它的全部采购要求。 */
export interface ChapterUnit {
  node: ResponseOutlineNode;
  requirements: Requirement[];
  /** 已自动生成草案的要求数。 */
  auto_drafted: number;
  /** 待归位草案数：证据有效但目标位置待定。 */
  pending_placement: number;
  /** 被阻断的要求数。 */
  blocked: number;
  /** 本单元的例外数。 */
  exception_count: number;
  /** 聚合后的原文依据（去重、按块与起点排序）。 */
  source_refs: SourceRef[];
}

export interface PendingPlacementGroup {
  nodeId: string | null;
  title: string;
  hasChapter: boolean;
  requirements: Requirement[];
}

/** Keep pending drafts separate while showing whether a proposed directory node exists. */
export function groupPendingPlacements(outline: OutlineSnapshot | null): PendingPlacementGroup[] {
  if (!outline) return [];
  const mappings = mappingsByRequirement(outline);
  const grouped = new Map<string, PendingPlacementGroup>();
  for (const requirement of pendingPlacementRequirements(outline)) {
    const mapping = mappings.get(requirement.requirement_id);
    const node = mapping ? outline.nodes.find(item => item.node_id === mapping.node_id) : undefined;
    const title = node?.title.trim() ?? "";
    const missingChapterReason = /(?:目录中没有|未找到|没有对应)(?:对应)?章节|no (?:matching|corresponding) chapter/i.test(mapping?.reason ?? "");
    const sentinelTitle = /^(?:待归位章节|待归位草案|待安排章节|未安排章节|待定章节|pending placement|unassigned)$/i.test(title);
    const hasChapter = !!node && !missingChapterReason && !sentinelTitle && (node.node_type === "chapter" || !!title);
    const key = node ? node.node_id : "unassigned";
    const current = grouped.get(key) ?? {
      nodeId: node?.node_id ?? null,
      title,
      hasChapter,
      requirements: [],
    };
    current.requirements.push(requirement);
    grouped.set(key, current);
  }
  return [...grouped.values()];
}

/** 面向投标编写人员展示的编号树条目。要求与证据不在树中展开。 */
export interface OutlineTreeEntry {
  unit: ChapterUnit;
  number: string;
  depth: number;
  orphaned: boolean;
  cycleRecovered: boolean;
}

/**
 * 根据目标节点的父子关系生成稳定的 Word 风格编号树。
 *
 * 后端节点可能来自不同识别批次，因此不能依赖接口数组顺序，也不能因为父级缺失
 * 或数据成环而丢弃节点。缺失父级提升为根节点；循环中的节点全部提升为根节点，
 * 再按 ordinal 和 node_id 排序，保证同一快照每次得到相同的编号。
 */
export function buildOutlineTree(outline: OutlineSnapshot | null): OutlineTreeEntry[] {
  if (!outline) return [];
  const chapterNodes = outline.nodes;
  const units = aggregateChapterUnits(outline);
  const nodeById = new Map(chapterNodes.map(node => [node.node_id, node]));
  const unitById = new Map(units.map(unit => [unit.node.node_id, unit]));
  const parentById = new Map<string, string | null>();
  const orphaned = new Set<string>();
  const cycleRecovered = new Set<string>();
  for (const node of chapterNodes) {
    if (node.parent_node_id === node.node_id) {
      parentById.set(node.node_id, null);
      cycleRecovered.add(node.node_id);
    } else if (node.parent_node_id && nodeById.has(node.parent_node_id)) {
      parentById.set(node.node_id, node.parent_node_id);
    } else {
      parentById.set(node.node_id, null);
      if (node.parent_node_id) orphaned.add(node.node_id);
    }
  }

  for (const node of chapterNodes) {
    const chain: string[] = [];
    const positions = new Map<string, number>();
    let current: string | null = node.node_id;
    while (current) {
      const position = positions.get(current);
      if (position !== undefined) {
        for (const cycleNodeId of chain.slice(position)) {
          parentById.set(cycleNodeId, null);
          cycleRecovered.add(cycleNodeId);
        }
        break;
      }
      positions.set(current, chain.length);
      chain.push(current);
      current = parentById.get(current) ?? null;
    }
  }

  const compareNodes = (leftId: string, rightId: string): number => {
    const left = nodeById.get(leftId);
    const right = nodeById.get(rightId);
    const ordinalDifference = (left?.ordinal ?? Number.MAX_SAFE_INTEGER) - (right?.ordinal ?? Number.MAX_SAFE_INTEGER);
    return ordinalDifference || leftId.localeCompare(rightId);
  };
  const children = new Map<string, string[]>();
  const roots: string[] = [];
  for (const node of chapterNodes) {
    const parent = parentById.get(node.node_id) ?? null;
    if (parent) children.set(parent, [...(children.get(parent) ?? []), node.node_id]);
    else roots.push(node.node_id);
  }
  roots.sort(compareNodes);
  for (const childIds of children.values()) childIds.sort(compareNodes);

  const entries: OutlineTreeEntry[] = [];
  const visited = new Set<string>();
  const append = (nodeId: string, numberPath: number[], depth: number) => {
    if (visited.has(nodeId)) return;
    visited.add(nodeId);
    const unit = unitById.get(nodeId);
    if (!unit) return;
    entries.push({
      unit,
      number: numberPath.join("."),
      depth,
      orphaned: orphaned.has(nodeId),
      cycleRecovered: cycleRecovered.has(nodeId),
    });
    for (const [index, childId] of (children.get(nodeId) ?? []).entries()) append(childId, [...numberPath, index + 1], depth + 1);
  };
  for (const [index, rootId] of roots.entries()) append(rootId, [index + 1], 0);
  // 兜底：即使未来新增异常关系，也保证快照中的节点全部可见。
  for (const node of [...chapterNodes].sort((left, right) => compareNodes(left.node_id, right.node_id))) {
    if (!visited.has(node.node_id)) append(node.node_id, [entries.length + 1], 0);
  }
  return entries;
}

/** Prefer the complete writer-facing document over legacy per-chapter artifacts. */
export function preferredResponseArtifact(artifacts: Artifact[]): Artifact | undefined {
  const newest = (items: Artifact[]) => [...items].sort((left, right) => right.revision - left.revision)[0];
  return newest(artifacts.filter(item => item.capability === "response_draft")) ?? newest(artifacts.filter(item =>
    [item.manifest.generated_sections, item.manifest.generation_ids].some(value => Array.isArray(value) && value.length > 0),
  ));
}

/** Read only the validated business-form checklist from the primary artifact manifest. */
export function businessFormChecklist(artifact: Artifact | null | undefined): BusinessFormItem[] {
  if (!artifact || artifact.capability !== "response_draft") return [];
  const raw = artifact.manifest.business_form_items;
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((value): BusinessFormItem[] => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return [];
    const item = value as { [key: string]: M3Json };
    if (typeof item.material_id !== "string" || typeof item.name !== "string"
      || typeof item.condition !== "string" || typeof item.responsibility !== "string"
      || typeof item.status !== "string"
      || !["candidate", "evidence_verified", "evidence_failed"].includes(String(item.evidence_state))
      || typeof item.source_locations !== "string" || !Array.isArray(item.source_refs)) return [];
    const refs = item.source_refs.flatMap(value => {
      const ref = parseManifestSourceRef(value);
      return ref ? [ref] : [];
    });
    return [{
      material_id: item.material_id,
      name: item.name,
      condition: item.condition,
      responsibility: item.responsibility,
      status: item.status,
      evidence_state: item.evidence_state as BusinessFormItem["evidence_state"],
      source_locations: item.source_locations,
      source_refs: refs,
      placement: item.placement === "copied" || item.placement === "pending_placement" || item.placement === "not_copied"
        ? item.placement : undefined,
      copied_blocks: Array.isArray(item.copied_blocks)
        ? item.copied_blocks.filter((block): block is number => typeof block === "number") : undefined,
      copy_verified: typeof item.copy_verified === "boolean" ? item.copy_verified : undefined,
      copy_reason: typeof item.copy_reason === "string" ? item.copy_reason : undefined,
      source_region_ids: Array.isArray(item.source_region_ids)
        ? item.source_region_ids.filter((region): region is string => typeof region === "string") : undefined,
    }];
  });
}

/** Read the complete production-plan destinations without treating JSON as trusted contract data. */
export function responseRequirementDestinations(artifact: Artifact | null | undefined): RequirementDestinationItem[] {
  if (!artifact || artifact.capability !== "response_draft") return [];
  const raw = artifact.manifest.requirement_destinations;
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((value): RequirementDestinationItem[] => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return [];
    const item = value as { [key: string]: M3Json };
    const destinations: RequirementDestinationItem["destination"][] = [
      "technical_response", "manual_fact", "pending_placement", "evidence_pending", "excluded_from_scope", "unresolved",
    ];
    if (typeof item.requirement_id !== "string" || typeof item.title !== "string"
      || typeof item.destination !== "string" || !destinations.includes(item.destination as RequirementDestinationItem["destination"])
      || typeof item.reason !== "string" || !(typeof item.node_id === "string" || item.node_id === null)
      || !(typeof item.node_number === "string" || item.node_number === null)
      || !(typeof item.node_title === "string" || item.node_title === null) || !Array.isArray(item.source_refs)) return [];
    const refs = item.source_refs.flatMap(value => {
      const ref = parseManifestSourceRef(value);
      return ref ? [ref] : [];
    });
    return [{
      requirement_id: item.requirement_id,
      title: item.title,
      destination: item.destination as RequirementDestinationItem["destination"],
      reason: item.reason,
      node_id: item.node_id,
      node_number: item.node_number,
      node_title: item.node_title,
      source_refs: refs,
    }];
  });
}

function parseManifestSourceRef(value: M3Json): SourceRef | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const ref = value as { [key: string]: M3Json };
  if (typeof ref.source_hash !== "string" || typeof ref.block !== "number"
    || typeof ref.start !== "number" || typeof ref.end !== "number"
    || typeof ref.quote !== "string" || typeof ref.block_kind !== "string") return null;
  let table: SourceRef["table"] = null;
  if (ref.table !== null) {
    if (!ref.table || typeof ref.table !== "object" || Array.isArray(ref.table)) return null;
    const anchor = ref.table as { [key: string]: M3Json };
    if (typeof anchor.row !== "number" || typeof anchor.column !== "number"
      || typeof anchor.cell_start !== "number" || typeof anchor.cell_end !== "number") return null;
    table = { row: anchor.row, column: anchor.column, cell_start: anchor.cell_start, cell_end: anchor.cell_end };
  }
  return {
    source_hash: ref.source_hash,
    block: ref.block,
    start: ref.start,
    end: ref.end,
    quote: ref.quote,
    block_kind: ref.block_kind,
    table,
  };
}

/**
 * 按节点聚合出章节生成单元。
 *
 * 一个节点只有一个单元：同一节点上的多条要求是同一次章节生成，
 * 不因要求多而拆成多项写入区，也不因此判为冲突。
 */
export function aggregateChapterUnits(outline: OutlineSnapshot | null): ChapterUnit[] {
  if (!outline) return [];
  const grouped = requirementsByNode(outline);
  const mappings = mappingsByRequirement(outline);
  const blocked = blockingRequirementIds(outline.exceptions);
  return outline.nodes.map(node => {
    const requirements = grouped.get(node.node_id) ?? [];
    const stateOf = (item: Requirement) => requirementDraftState({ requirement: item, mapping: mappings.get(item.requirement_id), blocked: blocked.has(item.requirement_id) });
    return {
      node,
      requirements,
      auto_drafted: requirements.filter(item => stateOf(item) === "auto_drafted").length,
      pending_placement: requirements.filter(item => stateOf(item) === "pending_placement").length,
      blocked: requirements.filter(item => stateOf(item) === "blocked").length,
      exception_count: outline.exceptions.filter(item => item.node_ids.includes(node.node_id)).length,
      source_refs: mergeSourceRefs(requirements.flatMap(item => item.evidence)),
    };
  });
}

/* ------------------------------------------------------------------ *
 * 覆盖账本
 * ------------------------------------------------------------------ */

export type CoverageOutcome = "complete" | "partial";

export interface CoverageSummary {
  total: number;
  analyzed: number;
  unanalyzed: number;
  failed: number;
  unreadable: number;
  excluded: number;
  outcome: CoverageOutcome;
}

/**
 * 覆盖结论。
 *
 * 只有全部块都已分析才算完整；范围外（excluded）、未分析、失败与不可读一律
 * 不计入已覆盖，`partial` 不等于通过。
 */
export function coverageSummary(entries: CoverageEntry[] | null | undefined): CoverageSummary {
  const list = entries ?? [];
  const count = (status: CoverageStatus) => list.filter(entry => entry.status === status).length;
  const total = list.length;
  const analyzed = count("analyzed");
  const unanalyzed = count("not_analyzed");
  const failed = count("failed");
  const unreadable = count("unreadable");
  const excluded = count("excluded");
  const complete = total > 0 && analyzed === total;
  return { total, analyzed, unanalyzed, failed, unreadable, excluded, outcome: complete ? "complete" : "partial" };
}

/** 范围外的原文块。 */
export function excludedBlocks(entries: CoverageEntry[] | null | undefined): number[] {
  return (entries ?? []).filter(entry => entry.status === "excluded").map(entry => entry.block).sort((left, right) => left - right);
}

/** 未完成分析的原文块（未分析 / 失败 / 不可读）。 */
export function unfinishedBlocks(entries: CoverageEntry[] | null | undefined): CoverageEntry[] {
  return (entries ?? []).filter(entry => entry.status !== "analyzed");
}

/* ------------------------------------------------------------------ *
 * 唯一范围授权
 * ------------------------------------------------------------------ */

export interface ScopeOptions {
  version: number;
  /** 素材策略；缺省为自动推荐。 */
  materialPolicy?: MaterialPolicy;
  /** 确认版本：范围变化必须递增。 */
  confirmationVersion?: number;
}

const EXCLUSION_KIND: Record<Exclude<CoverageStatus, "analyzed">, ScopeExclusion["kind"]> = {
  not_analyzed: "not_analyzed",
  failed: "failed",
  unreadable: "unreadable",
  excluded: "operator_excluded",
};
/**
 * 生成唯一的任务级范围授权载荷。
 *
 * 载荷内容全部来自服务端已核实的大纲：自动纳入的可写节点与要求映射、原文范围、
 * 范围外块、素材策略。页面不提供逐章保存或逐项接受。
 */
export function buildScopeConfirmation(outline: OutlineSnapshot | null, options: ScopeOptions): ScopeConfirmation | null {
  if (!outline) return null;
  const dispatched = draftableRequirements(outline);
  const dispatchedIds = new Set(dispatched.map(item => item.requirement_id));
  const targetNodes: string[] = [...new Set(outline.nodes.map(node => node.node_id))];
  const mappingIds: string[] = [];
  const blocks = new Set<number>();
  for (const mapping of outline.mappings) {
    if (!dispatchedIds.has(mapping.requirement_id)) continue;
    mappingIds.push(mapping.mapping_id);
  }
  for (const requirement of dispatched) for (const ref of requirement.evidence) blocks.add(ref.block);
  for (const material of outline.materials) {
    if (material.evidence_state !== "evidence_verified") continue;
    for (const ref of material.evidence) {
      if (validOutlineSourceRef(ref, outline)) blocks.add(ref.block);
    }
  }

  const exclusions: ScopeExclusion[] = outline.coverage
    .filter((entry): entry is CoverageEntry & { status: Exclude<CoverageStatus, "analyzed"> } => entry.status !== "analyzed")
    .map(entry => ({ block: entry.block, kind: EXCLUSION_KIND[entry.status], reason: entry.reason }));

  if (!targetNodes.length || !mappingIds.length || !blocks.size) return null;

  return {
    version: options.version,
    confirmation_version: options.confirmationVersion ?? 1,
    outline_node_ids: targetNodes,
    mapping_ids: mappingIds,
    input_blocks: [...blocks].sort((left, right) => left - right),
    exclusions,
    material_policy: options.materialPolicy ?? { mode: "auto_recommend", chapter_ids: [], versions: [] },
  };
}

function validOutlineSourceRef(ref: SourceRef, outline: OutlineSnapshot): boolean {
  if (ref.source_hash !== outline.source_hash || !Number.isInteger(ref.block) || ref.block < 1) return false;
  if (!Number.isInteger(ref.start) || !Number.isInteger(ref.end) || ref.start < 0 || ref.end <= ref.start || !ref.quote.trim()) return false;
  const entry = outline.coverage.find(item => item.block === ref.block);
  return !!entry && entry.status === "analyzed";
}

/** 范围授权之后的任务状态；这些状态下不允许重复授权。 */
export const SCOPE_CONFIRMED_STATUSES = ["dispatching", "drafting", "auto_reviewing", "draft_ready_for_human_check", "review_running", "review_completed", "review_partial", "review_failed"];

/** 任务是否已经完成过一次范围授权。 */
export function scopeConfirmed(status: string | null | undefined): boolean {
  return !!status && SCOPE_CONFIRMED_STATUSES.includes(status);
}

/** 大纲是否已经就绪（可以展示聚合要求与范围授权）。 */
export function outlineReady(status: string | null | undefined): boolean {
  return !!status && ["outline_ready", "awaiting_scope_confirmation", ...SCOPE_CONFIRMED_STATUSES].includes(status);
}

/* ------------------------------------------------------------------ *
 * 统一例外队列
 * ------------------------------------------------------------------ */

/** 队列中的一条例外：识别阶段的例外与 A6 findings 共用同一处置状态。 */
export interface UnifiedException {
  key: string;
  exception: PipelineException;
  category: ExceptionCategory;
  blocking: boolean;
  status: ExceptionDisposition;
  origin: "outline" | "a6";
  requirement_ids: string[];
  node_ids: string[];
  source_refs: SourceRef[];
}

/** 例外分组顺序：先阻断类，再待核类，A6 findings 最后。 */
export const EXCEPTION_CATEGORY_ORDER: ExceptionCategory[] = ["evidence_failed", "conflict", "pending_placement", "protected_region", "coverage_gap", "missing_fact", "material_issue", "a6_finding"];

/**
 * 需要人承担责任的例外。
 *
 * 只有企业事实/承诺、真实冲突与待归位决定需要人工输入；
 * 程序已校验的证据、映射与普通低置信提示只读展示。
 */
export const HUMAN_DECISION_CATEGORIES: ExceptionCategory[] = ["missing_fact", "conflict", "pending_placement"];

/** 这条例外是否需要人工承担事实、裁定冲突或决定归位。 */
export function requiresHumanDecision(exception: PipelineException): boolean {
  return HUMAN_DECISION_CATEGORIES.includes(exception.category);
}

/**
 * A6 entries are actionable only for a blocking company fact/commitment or a
 * verified contradiction. Routine checking and presentation findings remain
 * visible in the central queue without becoming per-row approval chores.
 */
export function requiresHumanAction(item: UnifiedException): boolean {
  if (item.status === "resolved") return false;
  if (item.origin !== "a6") return requiresHumanDecision(item.exception);
  if (!item.blocking) return false;
  return /^\[(missing_fact|conflict)\]/.test(item.exception.reason);
}

/** 合并识别例外与 A6 findings，得到唯一的例外队列。 */
export function unifiedExceptions(outlineExceptions: PipelineException[], a6Findings: PipelineException[]): UnifiedException[] {
  const toItem = (exception: PipelineException, origin: "outline" | "a6"): UnifiedException => ({
    key: `${origin}:${exception.exception_id}`,
    exception,
    category: exception.category,
    blocking: exception.blocking,
    status: exception.disposition,
    origin,
    requirement_ids: exception.requirement_ids,
    node_ids: exception.node_ids,
    source_refs: exception.source_refs,
  });
  return [...outlineExceptions.map(item => toItem(item, "outline")), ...a6Findings.map(item => toItem(item, "a6"))];
}

export interface ExceptionGroup {
  category: ExceptionCategory;
  blocking: boolean;
  items: UnifiedException[];
}

/** 按原因聚合；阻断项排在前，未处置项排在已处置项之前。 */
export function groupExceptions(items: UnifiedException[]): ExceptionGroup[] {
  const groups = new Map<ExceptionCategory, UnifiedException[]>();
  for (const item of items) groups.set(item.category, [...(groups.get(item.category) ?? []), item]);
  return [...groups.entries()]
    .map(([category, list]) => ({
      category,
      blocking: list.some(item => item.blocking),
      items: [...list].sort((left, right) => Number(left.status === "open") - Number(right.status === "open")),
    }))
    .sort((left, right) => {
      const blocking = Number(right.blocking) - Number(left.blocking);
      if (blocking) return blocking;
      return EXCEPTION_CATEGORY_ORDER.indexOf(left.category) - EXCEPTION_CATEGORY_ORDER.indexOf(right.category);
    });
}

/* ------------------------------------------------------------------ *
 * 自动 A6 结论
 * ------------------------------------------------------------------ */

export type ReviewOutcome = "pending" | "partial" | "blocked" | "failed" | "passed";

/**
 * 自动 A6 的结论。
 *
 * A6 自身失败只记为复核失败，不改变生成成功状态；部分复核永远报 partial；
 * 只有完整复核且没有未处置的阻断项才算通过。
 */
export function reviewOutcome(review: ReviewBinding | null | undefined): ReviewOutcome {
  if (!review) return "pending";
  if (review.status === "failed") return "failed";
  if (review.status === "pending") return "pending";
  if (review.coverage === "partial") return "partial";
  if (review.findings.some(item => item.blocking && item.disposition !== "resolved")) return "blocked";
  return "passed";
}

export interface GenerationProgress {
  total: number;
  done: number;
  failed: number;
  active: number;
}

/** Stable progress counts for the visible chapter generation list. */
export function generationProgress(generations: Generation[]): GenerationProgress {
  const done = generations.filter(item => item.status === "drafted" || item.status === "succeeded").length;
  const failed = generations.filter(item => item.status === "failed").length;
  const active = generations.length - done - failed;
  return { total: generations.length, done, failed, active };
}
