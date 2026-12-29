import { describe, expect, it } from "vitest";
import type {
  Artifact,
  CoverageEntry,
  CoverageStatus,
  ExceptionCategory,
  OutlineSnapshot,
  PipelineException,
  Requirement,
  RequirementMapping,
  ResponseOutlineNode,
  ReviewBinding,
  SourceRef,
} from "@/api/module_bid/m3";
import {
  aggregateChapterUnits,
  businessFormChecklist,
  buildOutlineTree,
  buildScopeConfirmation,
  buildSourceRef,
  codePointLength,
  coverageSummary,
  draftableRequirements,
  groupExceptions,
  groupPendingPlacements,
  mergeSourceRefs,
  outlineReady,
  preferredResponseArtifact,
  paragraphNature,
  pendingPlacementRequirements,
  responseRequirementDestinations,
  requirementDraftState,
  requiresHumanAction,
  requiresHumanDecision,
  reviewOutcome,
  scopeConfirmed,
  selectionRange,
  sliceByCodePoints,
  unifiedExceptions,
} from "@/views/module_bid/response/drafting";

const hash = "a".repeat(64);
function ref(block: number, quote: string, start = 0): SourceRef {
  return { source_hash: hash, block, start, end: start + Array.from(quote).length, quote, block_kind: "paragraph", table: null };
}
function requirement(id: string, overrides: Partial<Requirement> = {}): Requirement {
  return {
    requirement_id: id,
    content_hash: hash,
    title: `要求 ${id}`,
    category: "technical",
    condition: "",
    consequence_or_score: "",
    responsibility: "bidder",
    stage: "",
    evidence: [],
    source_requirement_ids: [],
    evidence_state: "evidence_verified",
    merge_state: "single",
    status: "independent",
    confidence: "uncalibrated",
    conflict_with: [],
    ...overrides,
  };
}
function node(id: string, overrides: Partial<ResponseOutlineNode> = {}): ResponseOutlineNode {
  return {
    node_id: id,
    title: `章节 ${id}`,
    parent_node_id: null,
    ordinal: 1,
    origin: "model_suggested",
    node_type: "chapter",
    writable: true,
    write_region_id: `region-${id}`,
    rationale: "",
    ...overrides,
  };
}
function mapping(requirementId: string, nodeId: string, overrides: Partial<RequirementMapping> = {}): RequirementMapping {
  return {
    mapping_id: `map-${requirementId}`,
    requirement_id: requirementId,
    node_id: nodeId,
    rationale: "",
    confidence: "uncalibrated",
    validation: "verified",
    reason: "",
    ...overrides,
  };
}
function coverage(block: number, status: CoverageStatus, reason = ""): CoverageEntry {
  return { block, kind: "paragraph", heading_path: [], status, reason };
}
function exception(id: string, overrides: Partial<PipelineException> = {}): PipelineException {
  return {
    exception_id: id,
    category: "conflict",
    reason: "两条要求对同一数值给出不同结论",
    requirement_ids: [],
    node_ids: [],
    source_refs: [],
    suggested_action: "",
    blocking: false,
    disposition: "open",
    disposition_basis: "",
    ...overrides,
  };
}
function review(overrides: Partial<ReviewBinding> = {}): ReviewBinding {
  return {
    review_id: "rev-1",
    artifact_id: "a1",
    revision: 1,
    artifact_hash: hash,
    source_hash: hash,
    scope_hash: hash,
    coverage: "complete",
    status: "succeeded",
    findings: [],
    ...overrides,
  };
}
function outline(overrides: Partial<OutlineSnapshot> = {}): OutlineSnapshot {
  const nodes = overrides.nodes ?? [];
  const source_regions = overrides.source_regions ?? nodes
    .filter(item => item.writable && item.write_region_id)
    .map(item => ({
      region_id: item.write_region_id ?? "",
      block: item.ordinal + 2,
      start: 0,
      end: 4,
      kind: "technical_writable" as const,
      heading_path: [item.title],
    }));
  return {
    source_hash: hash,
    model_identity: { provider: "provider", model: "model", endpoint: "" },
    budgets: { max_input_chars: 4000, max_batch_chars: 1000, max_batches: 8, max_output_tokens: 2000, review_output_tokens: 1000 },
    source_regions,
    nodes,
    requirements: [],
    materials: [],
    mappings: [],
    pending_placements: [],
    coverage: [],
    exceptions: [],
    ...overrides,
  };
}

describe("M3 章节写作口径", () => {
  it("按码点切片，与后端 Python 的字符计数一致", () => {
    expect(codePointLength("采购要求")).toBe(4);
    expect(codePointLength("🧱采购")).toBe(3);
    expect(sliceByCodePoints("采购要求", 1, 3)).toBe("购要");
    expect(sliceByCodePoints("🧱采购", 0, 1)).toBe("🧱");
  });

  it("只接受落在块文本内的逐字引用，并带上块类型", () => {
    const built = buildSourceRef(hash, "技术要求", 3, 0, 4);
    expect(built).toEqual({ source_hash: hash, block: 3, start: 0, end: 4, quote: "技术要求", block_kind: "paragraph", table: null });
    expect(buildSourceRef(hash, "技术要求", 3, 0, 9)).toBeNull();
    expect(buildSourceRef(hash, "技术要求", 3, 2, 2)).toBeNull();
    expect(buildSourceRef(hash, "技术要求", 3, -1, 2)).toBeNull();
    expect(buildSourceRef(hash, "技术要求", 3, 0.5, 2)).toBeNull();
    expect(buildSourceRef(hash, "技术要求", 3, 0, 4, "table")?.block_kind).toBe("table");
  });

  it("合并重复引用并按块与起点稳定排序", () => {
    const merged = mergeSourceRefs([ref(3, "x"), ref(1, "x"), ref(3, "x"), ref(3, "y", 1)]);
    expect(merged.map(item => `${item.block}:${item.start}`)).toEqual(["1:0", "3:0", "3:1"]);
  });

  it("区分待补占位与有原文依据的段落", () => {
    expect(paragraphNature({ kind: "missing_fact_notice", material_binding_ids: [] })).toBe("missing_fact");
    expect(paragraphNature({ kind: "response", material_binding_ids: [] })).toBe("source_only");
    expect(paragraphNature({ kind: "response", material_binding_ids: ["b1"] })).toBe("material_backed");
  });

  it("换算鼠标选区，跨块或空选区一律不给范围", () => {
    const element = document.createElement("p");
    element.textContent = "技术要求一";
    document.body.append(element);
    const range = document.createRange();
    range.setStart(element.firstChild!, 2);
    range.setEnd(element.firstChild!, 4);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    expect(selectionRange(element, selection)).toEqual({ start: 2, end: 4 });

    const empty = document.createRange();
    empty.setStart(element.firstChild!, 1);
    empty.setEnd(element.firstChild!, 1);
    selection.removeAllRanges();
    selection.addRange(empty);
    expect(selectionRange(element, selection)).toBeNull();

    const outside = document.createElement("p");
    outside.textContent = "其它";
    document.body.append(outside);
    expect(selectionRange(outside, selection)).toBeNull();
    expect(selectionRange(element, null)).toBeNull();
    element.remove();
    outside.remove();
  });
});

describe("M3 目标响应大纲", () => {
  it("按父子关系生成稳定的 Word 风格编号，并按 ordinal 排序兄弟节点", () => {
    const snapshot = outline({ nodes: [
      node("pending", { title: "待安排章节", node_type: "pending_placement", writable: false, ordinal: 1 }),
      node("child", { title: "子章节", parent_node_id: "root", ordinal: 2 }),
      node("root", { title: "根章节", ordinal: 2 }),
      node("first", { title: "第一子章节", parent_node_id: "root", ordinal: 1 }),
      node("grandchild", { title: "孙章节", parent_node_id: "first", ordinal: 1 }),
    ] });
    expect(buildOutlineTree(snapshot).map(item => [item.number, item.unit.node.node_id])).toEqual([
      ["1", "pending"], ["2", "root"], ["2.1", "first"], ["2.1.1", "grandchild"], ["2.2", "child"],
    ]);
    expect(buildOutlineTree(snapshot).some(item => item.unit.node.node_id === "pending")).toBe(true);
  });

  it("父级缺失或层级成环时不丢节点，并标记恢复情况", () => {
    const snapshot = outline({ nodes: [
      node("orphan", { parent_node_id: "missing", ordinal: 2 }),
      node("cycle-a", { parent_node_id: "cycle-b", ordinal: 3 }),
      node("cycle-b", { parent_node_id: "cycle-a", ordinal: 4 }),
    ] });
    const tree = buildOutlineTree(snapshot);
    expect(tree).toHaveLength(3);
    expect(tree.map(item => item.unit.node.node_id)).toEqual(["orphan", "cycle-a", "cycle-b"]);
    expect(tree.find(item => item.unit.node.node_id === "orphan")?.orphaned).toBe(true);
    expect(tree.filter(item => item.cycleRecovered).map(item => item.unit.node.node_id)).toEqual(["cycle-a", "cycle-b"]);
    expect(tree.every(item => item.depth === 0)).toBe(true);
  });

  it("父级指向自身时仍保留章节并标记层级待核对", () => {
    const tree = buildOutlineTree(outline({ nodes: [node("self", { parent_node_id: "self" })] }));
    expect(tree).toHaveLength(1);
    expect(tree[0]).toMatchObject({ number: "1", cycleRecovered: true, unit: { node: { node_id: "self" } } });
  });

  it("同一节点上的多条要求合成一个章节生成单元，不产生冲突", () => {
    const snapshot = outline({
      nodes: [node("n1"), node("n2")],
      requirements: [
        requirement("r1", { evidence: [ref(1, "第一条")] }),
        requirement("r2", { evidence: [ref(2, "第二条")] }),
      ],
      mappings: [mapping("r1", "n1"), mapping("r2", "n1")],
    });
    const units = aggregateChapterUnits(snapshot);
    expect(units).toHaveLength(2);
    expect(units[0]?.requirements.map(item => item.requirement_id)).toEqual(["r1", "r2"]);
    expect(units[0]?.source_refs.map(item => item.block)).toEqual([1, 2]);
    expect(units[1]?.requirements).toHaveLength(0);
  });

  it("区分自动草案、待归位与被阻断", () => {
    const verified = mapping("r1", "n1");
    expect(requirementDraftState({ requirement: requirement("r1"), mapping: verified })).toBe("not_drafted");
    expect(requirementDraftState({ requirement: requirement("r1", { status: "drafted" }), mapping: verified })).toBe("auto_drafted");
    expect(requirementDraftState({ requirement: requirement("r2"), mapping: mapping("r2", "n1", { validation: "pending_placement" }) })).toBe("pending_placement");
    expect(requirementDraftState({ requirement: requirement("r3", { evidence_state: "evidence_failed" }), mapping: verified })).toBe("blocked");
    expect(requirementDraftState({ requirement: requirement("r4"), mapping: mapping("r4", "n1", { validation: "rejected" }) })).toBe("blocked");
    expect(requirementDraftState({ requirement: requirement("r5"), mapping: verified, blocked: true })).toBe("blocked");
  });

  it("低置信与待归位的要求仍然派发，只有硬校验失败、目标不可写与被阻断的要求被排除", () => {
    const snapshot = outline({
      nodes: [node("n1"), node("n2", { writable: false }), node("pending", { node_type: "pending_placement", writable: false })],
      requirements: [
        requirement("r1", { confidence: "low" }),
        requirement("r2", { confidence: "low" }),
        requirement("r3", { evidence_state: "evidence_failed" }),
        requirement("r4"),
        requirement("r5"),
      ],
      mappings: [
        mapping("r1", "n1"),
        mapping("r2", "n1"),
        mapping("r3", "n1"),
        mapping("r4", "pending", { validation: "pending_placement" }),
        mapping("r5", "n2"),
      ],
      exceptions: [exception("e1", { blocking: true, requirement_ids: ["r1"] })],
    });
    expect(draftableRequirements(snapshot).map(item => item.requirement_id)).toEqual(["r2", "r4"]);
    expect(pendingPlacementRequirements(snapshot).map(item => item.requirement_id)).toEqual(["r4"]);
  });

  it("按拟定章节标题和明确映射理由区分独立草案章节与无对应章节", () => {
    const snapshot = outline({
      nodes: [
        node("proposal", { title: "拟定服务章节", node_type: "pending_placement", writable: false }),
        node("sentinel", { title: "待归位章节", node_type: "pending_placement", writable: false }),
        node("reason", { title: "拟定采购响应章节", node_type: "pending_placement", writable: false }),
      ],
      requirements: [
        requirement("mapped"),
        requirement("sentinel"),
        requirement("reason"),
        requirement("unmapped", { title: "尚未安排的要求", status: "unplaced" }),
      ],
      mappings: [
        mapping("mapped", "proposal", { validation: "pending_placement" }),
        mapping("sentinel", "sentinel", { validation: "pending_placement", reason: "目标章节待定" }),
        mapping("reason", "reason", { validation: "pending_placement", reason: "目录中没有对应章节" }),
      ],
    });
    expect(groupPendingPlacements(snapshot)).toMatchObject([
      { nodeId: "proposal", title: "拟定服务章节", hasChapter: true },
      { nodeId: "sentinel", title: "待归位章节", hasChapter: false },
      { nodeId: "reason", title: "拟定采购响应章节", hasChapter: false },
      { nodeId: null, title: "", hasChapter: false },
    ]);
    expect(groupPendingPlacements(snapshot)[0]?.hasChapter).toBe(true);
  });

  it("只含待归位要求时也能授权独立草案，不要求先确认目标章节", () => {
    const snapshot = outline({
      nodes: [node("pending", { node_type: "pending_placement", writable: false })],
      requirements: [requirement("r1", { evidence: [ref(7, "有依据但位置不明")] })],
      mappings: [mapping("r1", "pending", { validation: "pending_placement" })],
    });

    expect(draftableRequirements(snapshot).map(item => item.requirement_id)).toEqual(["r1"]);
    expect(buildScopeConfirmation(snapshot, { version: 3 })).toMatchObject({
      outline_node_ids: ["pending"],
      mapping_ids: ["map-r1"],
      input_blocks: [7],
    });
  });

  it("没有任何安全生成单元时不提供空范围授权", () => {
    const snapshot = outline({
      nodes: [node("protected", { writable: false })],
      requirements: [requirement("r1", { evidence: [ref(1, "不允许写入")], evidence_state: "evidence_verified" })],
      mappings: [mapping("r1", "protected", { validation: "verified" })],
    });

    expect(buildScopeConfirmation(snapshot, { version: 3 })).toBeNull();
  });

  it("覆盖账本只有在全部原文块都已分析时才算完整", () => {
    expect(coverageSummary([coverage(1, "analyzed"), coverage(2, "analyzed")]).outcome).toBe("complete");
    const partial = coverageSummary([coverage(1, "analyzed"), coverage(2, "excluded"), coverage(3, "not_analyzed"), coverage(4, "failed"), coverage(5, "unreadable")]);
    expect(partial.outcome).toBe("partial");
    expect(partial).toMatchObject({ total: 5, analyzed: 1, unanalyzed: 1, failed: 1, unreadable: 1, excluded: 1 });
    expect(coverageSummary([]).outcome).toBe("partial");
  });

  it("优先选择最新的统一投标响应草案，再回退到旧式生成工件", () => {
    const base = { id: "a", task_id: "task", owner_id: 1, source_hash: hash, version: 1, file_id: "f", content_hash: hash, validated: true, partial: false, manifest: { generated_sections: ["n1"] } };
    const old = { ...base, revision: 9, capability: "fillable_word" as const };
    const response = { ...base, id: "response", revision: 2, capability: "response_draft" as const, manifest: {} };
    expect(preferredResponseArtifact([old, response])).toBe(response);
    expect(preferredResponseArtifact([old])).toBe(old);
  });

  it("只从 response_draft manifest 读取格式件清单，并忽略损坏条目", () => {
    const response = {
      id: "response", task_id: "task", owner_id: 1, source_hash: hash, version: 2, revision: 2,
      file_id: "file", content_hash: hash, capability: "response_draft" as const, validated: true, partial: false,
      manifest: {
        business_form_items: [
          { material_id: "mat-1", name: "投标函", condition: "据实填写", responsibility: "企业负责人",
            status: "candidate", evidence_state: "evidence_verified", source_locations: "第 12 块",
            source_refs: [{ source_hash: hash, block: 12, start: 0, end: 3, quote: "投标函",
              block_kind: "paragraph", table: null }] },
          { material_id: 4, name: 4, condition: 4, responsibility: 4, status: 4,
            evidence_state: 4, source_locations: 4, source_refs: [] },
        ],
      },
    } satisfies Artifact;
    const original = { ...response, id: "original", capability: "source_original" as const };

    expect(businessFormChecklist(response)).toHaveLength(1);
    expect(businessFormChecklist(response)[0]).toMatchObject({ name: "投标函", source_locations: "第 12 块" });
    expect(businessFormChecklist(original)).toEqual([]);
  });

  it("完整保留计划去向并忽略非法要求条目", () => {
    const response = {
      id: "response", task_id: "task", owner_id: 1, source_hash: hash, version: 2, revision: 2,
      file_id: "file", content_hash: hash, capability: "response_draft" as const, validated: true, partial: false,
      manifest: {
        requirement_destinations: [
          { requirement_id: "r1", title: "技术要求", destination: "technical_response", reason: "",
            node_id: "n1", node_number: "1", node_title: "技术方案", source_refs: [] },
          { requirement_id: "r2", title: "范围外要求", destination: "excluded_from_scope", reason: "not_in_confirmed_scope",
            node_id: null, node_number: null, node_title: null, source_refs: [] },
          { requirement_id: 3, title: "非法条目", destination: 3, reason: 4,
            node_id: 5, node_number: 6, node_title: 7, source_refs: [] },
        ],
      },
    } satisfies Artifact;
    expect(responseRequirementDestinations(response)).toHaveLength(2);
    expect(responseRequirementDestinations(response).map(item => item.destination)).toEqual([
      "technical_response", "excluded_from_scope",
    ]);
  });
});

describe("M3 范围授权", () => {
  it("一次确认冻结目标章节、要求映射、原文范围与范围外块", () => {
    const snapshot = outline({
      nodes: [node("n1"), node("n2", { writable: false })],
      requirements: [
        requirement("r1", { evidence: [ref(1, "第一条")] }),
        requirement("r2", { evidence: [ref(2, "第二条")] }),
      ],
      mappings: [mapping("r1", "n1"), mapping("r2", "n2")],
      coverage: [coverage(1, "analyzed"), coverage(2, "not_analyzed", "批次失败")],
    });
    const scope = buildScopeConfirmation(snapshot, { version: 7 });
    expect(scope).toEqual({
      version: 7,
      confirmation_version: 1,
      outline_node_ids: ["n1", "n2"],
      mapping_ids: ["map-r1"],
      input_blocks: [1],
      exclusions: [{ block: 2, kind: "not_analyzed", reason: "批次失败" }],
      material_policy: { mode: "auto_recommend", chapter_ids: [], versions: [] },
    });
  });

  it("一次任务级确认包含完整目录和空章节，但不为其创建映射或单独确认", () => {
    const snapshot = outline({
      nodes: [node("first", { ordinal: 1 }), node("empty", { title: "尚无采购要求的章节", ordinal: 2 }), node("pending", { title: "独立草案章节", node_type: "pending_placement", writable: false, ordinal: 3 })],
      requirements: [requirement("r1", { evidence: [ref(2, "采购要求") ] })],
      mappings: [mapping("r1", "first")],
    });
    const scope = buildScopeConfirmation(snapshot, { version: 2 });
    expect(scope?.outline_node_ids).toEqual(["first", "empty", "pending"]);
    expect(scope?.mapping_ids).toEqual(["map-r1"]);
    expect(scope?.input_blocks).toEqual([2]);
  });

  it("只授权已核实且来源与位置有效的提交材料原文块", () => {
    const validMaterialRef = { ...ref(4, "需提交资质证明"), source_hash: hash };
    const staleRef = { ...ref(5, "过期版本来源"), source_hash: "b".repeat(64) };
    const invalidRange = { ...ref(6, "偏移越界"), start: -1 };
    const emptyQuote = { ...ref(7, "非空"), quote: "   " };
    const snapshot = outline({
      nodes: [node("n1")],
      requirements: [requirement("r1", { evidence: [ref(1, "要求一")] })],
      mappings: [mapping("r1", "n1")],
      materials: [
        { material_id: "verified", content_hash: hash, name: "已核实材料", condition: "", consequence_or_score: "", responsibility: "bidder", evidence: [validMaterialRef, ref(1, "重复来源"), staleRef, invalidRange, emptyQuote], source_material_ids: [], evidence_state: "evidence_verified", merge_state: "single", status: "independent", confidence: "uncalibrated" },
        { material_id: "candidate", content_hash: hash, name: "待核实材料", condition: "", consequence_or_score: "", responsibility: "bidder", evidence: [ref(8, "不得纳入")], source_material_ids: [], evidence_state: "candidate", merge_state: "single", status: "candidate", confidence: "uncalibrated" },
      ],
      coverage: [coverage(1, "analyzed"), coverage(4, "analyzed"), coverage(5, "analyzed"), coverage(6, "analyzed"), coverage(7, "analyzed"), coverage(8, "analyzed")],
    });
    expect(buildScopeConfirmation(snapshot, { version: 4 })?.input_blocks).toEqual([1, 4]);
  });

  it("范围变化必须重新确认，已授权状态不再重复授权", () => {
    expect(scopeConfirmed("dispatching")).toBe(true);
    expect(scopeConfirmed("draft_ready_for_human_check")).toBe(true);
    expect(scopeConfirmed("outline_ready")).toBe(false);
    expect(scopeConfirmed(null)).toBe(false);
    expect(outlineReady("outline_ready")).toBe(true);
    expect(outlineReady("awaiting_scope_confirmation")).toBe(true);
    expect(outlineReady("analyzing")).toBe(false);
  });
});

describe("M3 统一例外与自动复核", () => {
  it("识别例外与 A6 findings 汇入同一个按原因聚合的队列", () => {
    const items = unifiedExceptions(
      [exception("e1", { category: "missing_fact" }), exception("e2", { category: "conflict", blocking: true })],
      [exception("f1", { category: "a6_finding", blocking: true })],
    );
    expect(items).toHaveLength(3);
    const groups = groupExceptions(items);
    expect(groups.map(group => group.category)).toEqual(["conflict", "a6_finding", "missing_fact"]);
    expect(groups[0]?.blocking).toBe(true);
    expect(items.filter(item => item.origin === "a6")).toHaveLength(1);
  });

  it("只有企业事实、真实冲突与待归位需要人工输入", () => {
    const human: ExceptionCategory[] = ["missing_fact", "conflict", "pending_placement"];
    for (const category of human) expect(requiresHumanDecision(exception(`e-${category}`, { category }))).toBe(true);
    for (const category of ["evidence_failed", "coverage_gap", "material_issue", "protected_region", "a6_finding"] as ExceptionCategory[]) {
      expect(requiresHumanDecision(exception(`e-${category}`, { category }))).toBe(false);
    }
    const a6MissingFact = unifiedExceptions([], [exception("a6-fact", {
      category: "a6_finding", blocking: true, reason: "[missing_fact] 缺少企业人员事实",
    })])[0];
    const a6Routine = unifiedExceptions([], [exception("a6-routine", {
      category: "a6_finding", blocking: true, reason: "[generation_issue] 缺少一般性说明",
    })])[0];
    expect(a6MissingFact && requiresHumanAction(a6MissingFact)).toBe(true);
    expect(a6Routine && requiresHumanAction(a6Routine)).toBe(false);
  });

  it("自动复核只有完整范围且没有未处置阻断项才算通过", () => {
    expect(reviewOutcome(null)).toBe("pending");
    expect(reviewOutcome(review({ status: "pending" }))).toBe("pending");
    expect(reviewOutcome(review({ status: "failed" }))).toBe("failed");
    expect(reviewOutcome(review({ coverage: "partial" }))).toBe("partial");
    expect(reviewOutcome(review({ findings: [exception("f1", { blocking: true })] }))).toBe("blocked");
    expect(reviewOutcome(review({ findings: [exception("f1", { blocking: true, disposition: "resolved" })] }))).toBe("passed");
    expect(reviewOutcome(review())).toBe("passed");
  });

  it("自动检查进行中仍保留可下载的响应草案且状态不是通过", () => {
    const artifact = { id: "draft", revision: 3, capability: "response_draft" } as Artifact;
    const selected = preferredResponseArtifact([artifact]);
    expect(selected?.id).toBe("draft");
    expect(reviewOutcome(review({ status: "pending" }))).toBe("pending");
  });
});
