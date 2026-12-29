import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { reactive } from "vue";
import { createI18n } from "vue-i18n";
import zh from "@/locales/langs/zh.json";
import en from "@/locales/langs/en.json";
import type { Artifact, Generation, OutlineSnapshot, PipelineException, Requirement, ResponseOutlineNode, ReviewBinding, Workspace } from "@/api/module_bid/m3";

const { request, replace, prompt, confirm } = vi.hoisted(() => ({ request: vi.fn(), replace: vi.fn(), prompt: vi.fn(), confirm: vi.fn() }));
const scrollIntoView = vi.fn();
vi.mock("@utils", () => ({ request }));
vi.mock("@stores", () => ({ useUserStore: () => ({ info: { id: 7 } }) }));
vi.mock("element-plus", () => ({ ElMessageBox: { prompt, confirm } }));
vi.mock("vue-router", () => ({ useRoute: () => route, useRouter: () => ({ replace }) }));
import BidResponse from "@/views/module_bid/response/index.vue";

const route = reactive<{ path: string; query: { task?: string } }>({ path: "/bid/response", query: { task: "task-1" } });
const envelope = (data: unknown) => ({ data: { data } });
const hash = "a".repeat(64);
let data: Workspace;
let outline: OutlineSnapshot | null;
let reviewBinding: ReviewBinding | null;
const wrappers: Array<{ unmount: () => void }> = [];
const globals = () => ({
  plugins: [createI18n({ legacy: false, locale: "zh", fallbackWarn: false, missingWarn: false, messages: { zh, en } })],
  stubs: {
    ElButton: { props: ["disabled", "loading"], template: '<button :disabled="disabled || loading"><slot /></button>' },
    ElInput: { props: ["modelValue", "disabled", "size"], emits: ["update:modelValue"], template: '<input :value="modelValue" :disabled="disabled" @input="$emit(\'update:modelValue\', $event.target.value)" />' },
    ElSelect: { props: ["modelValue", "disabled", "multiple"], emits: ["update:modelValue"], template: '<select :value="modelValue" :disabled="disabled" :multiple="multiple" @change="$emit(\'update:modelValue\', $event.target.value)"><slot /></select>' },
    ElOption: { props: ["value", "label", "disabled"], template: '<option :value="value" :disabled="disabled">{{ label }}</option>' },
    ElForm: { template: '<form><slot /></form>' },
    ElFormItem: { props: ["label"], template: '<label>{{ label }}<slot /></label>' },
    ElDialog: { name: "ElDialog", props: ["modelValue"], emits: ["opened"], template: '<div v-if="modelValue" class="source-dialog-stub" role="dialog"><slot /><slot name="footer" /></div>' },
    FaSvgIcon: true,
    FaStatusTag: { props: ["label"], template: '<span class="fa-status-tag">{{ label }}</span>' },
  },
});
function render() { const wrapper = mount(BidResponse, { global: globals() }); wrappers.push(wrapper); return wrapper; }
function button(wrapper: VueWrapper, label: string) { const result = wrapper.findAll("button").find(b => b.text() === label); if (!result) throw new Error(`Missing button ${label}`); return result; }
function localeKeyPaths(value: unknown, prefix = ""): string[] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [prefix];
  return Object.entries(value).flatMap(([key, nested]) => localeKeyPaths(nested, prefix ? `${prefix}.${key}` : key)).sort();
}
function artifact(revision: number, capability: Artifact["capability"] = "layout"): Artifact {
  return { id: `a${revision}`, task_id: "task-1", owner_id: 7, source_hash: hash, version: revision, revision, file_id: `file${revision}`, content_hash: hash, capability, validated: true, partial: false, manifest: { generated_sections: ["n1"] } };
}
function generationWithMaterial(): Generation {
  const fingerprint = "b".repeat(64);
  return {
    id: "generation-1",
    task_id: "task-1",
    owner_id: 7,
    source_hash: hash,
    version: 3,
    zone_id: "n1",
    request_key: "e2e-generation",
    input_hash: hash,
    envelope: {
      contract: "m3-response-generation-1",
      task_id: "task-1",
      source_hash: hash,
      ledger_version: 3,
      zone_id: "n1",
      obligation_ids: ["r1"],
      requirements: [{ id: "r1", action: "提供施工组织设计", condition: "", source_refs: [], origin: "outline" }],
      source_scope: { kind: "outline", block_start: 1, block_end: 1, ref_count: 1, chars: 1, truncated: false, refs: [] },
      bindings: [{ id: "material-22", obligation_id: "r1", material_version: fingerprint, chapter_id: 11, material_id: 22, title: "" }],
      fact_versions: [],
      provider: "internal-provider",
      model: "internal-model",
      output_budget: 1000,
    },
    status: "succeeded",
    approved_by: 7,
    error: "",
    output: [{ text: "依据采购文件要求编写施工组织设计。", requirement_ids: ["r1"], material_binding_ids: ["material-22"], kind: "response" }],
  };
}
const blockTexts = ["投标文件应提供施工组织设计", "投标文件应提供售后服务方案", "____", "未分析的采购原文"];
function sourceRef(block: number, quote: string) {
  const text = blockTexts[block - 1] ?? "";
  const start = text.indexOf(quote);
  return { source_hash: hash, block, start, end: start + Array.from(quote).length, quote, block_kind: "paragraph", table: null };
}
function requirement(id: string, overrides: Partial<Requirement> = {}): Requirement {
  return {
    requirement_id: id,
    content_hash: hash,
    title: `要求 ${id}`,
    category: "technical_requirement",
    condition: "适用时",
    consequence_or_score: "评分项",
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
function node(id: string, title: string, overrides: Partial<ResponseOutlineNode> = {}): ResponseOutlineNode {
  return { node_id: id, title, parent_node_id: null, ordinal: 1, origin: "model_suggested", node_type: "chapter", writable: true, write_region_id: null, rationale: "", ...overrides };
}
function pipelineException(id: string, overrides: Partial<PipelineException> = {}): PipelineException {
  return {
    exception_id: id,
    category: "conflict",
    reason: "两条要求对同一数值给出不同结论",
    requirement_ids: [],
    node_ids: [],
    source_refs: [],
    suggested_action: "确认采购文件要求哪一个数值",
    blocking: false,
    disposition: "open",
    disposition_basis: "",
    ...overrides,
  };
}
function buildOutline(): OutlineSnapshot {
  return {
    source_hash: hash,
    model_identity: { provider: "provider", model: "model", endpoint: "" },
    budgets: { max_input_chars: 4000, max_batch_chars: 1000, max_batches: 8, max_output_tokens: 2000, review_output_tokens: 1000 },
    source_regions: [{ region_id: "region-1", block: 3, start: 0, end: 10, kind: "technical_writable", heading_path: ["施工组织设计"] }],
    nodes: [node("n1", "施工组织设计", { ordinal: 1, write_region_id: "region-1" }), node("n2", "售后服务方案", { parent_node_id: "n1", ordinal: 1 }), node("n3", "受保护章节", { ordinal: 2, writable: false }), node("pending", "待归位草案", { ordinal: 3, node_type: "pending_placement", writable: false })],
    requirements: [
      requirement("r1", { title: "提供施工组织设计", evidence: [sourceRef(1, "施工组织设计")], status: "drafted" }),
      requirement("r2", { title: "提供售后服务方案", evidence: [sourceRef(2, "售后服务方案")] }),
      requirement("r3", { title: "待归位要求", evidence: [sourceRef(2, "售后服务方案")] }),
      requirement("r4", { title: "证据无效要求", evidence_state: "evidence_failed" }),
    ],
    materials: [],
    mappings: [
      { mapping_id: "map-r1", requirement_id: "r1", node_id: "n1", rationale: "", confidence: "uncalibrated", validation: "verified", reason: "" },
      { mapping_id: "map-r2", requirement_id: "r2", node_id: "n1", rationale: "", confidence: "uncalibrated", validation: "verified", reason: "" },
      { mapping_id: "map-r3", requirement_id: "r3", node_id: "pending", rationale: "", confidence: "uncalibrated", validation: "pending_placement", reason: "目标章节待定" },
      { mapping_id: "map-r4", requirement_id: "r4", node_id: "n3", rationale: "", confidence: "uncalibrated", validation: "verified", reason: "" },
    ],
    pending_placements: [],
    coverage: [
      { block: 1, kind: "paragraph", heading_path: [], status: "analyzed", reason: "" },
      { block: 2, kind: "paragraph", heading_path: [], status: "analyzed", reason: "" },
      { block: 3, kind: "paragraph", heading_path: ["施工组织设计"], status: "excluded", reason: "响应占位区域" },
      { block: 4, kind: "paragraph", heading_path: [], status: "not_analyzed", reason: "批次失败" },
    ],
    exceptions: [
      pipelineException("e1", { category: "missing_fact", reason: "缺少企业资质年限", requirement_ids: ["r1"] }),
      pipelineException("e2", { category: "evidence_failed", reason: "引用无法唯一定位", requirement_ids: ["r4"] }),
    ],
  };
}

beforeEach(() => {
  vi.useFakeTimers(); localStorage.clear(); route.path = "/bid/response"; route.query = { task: "task-1" };
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: scrollIntoView });
  scrollIntoView.mockReset();
  request.mockReset(); replace.mockReset(); prompt.mockReset(); confirm.mockReset(); confirm.mockResolvedValue("confirm");
  replace.mockImplementation(async (location: { query: { task?: string } }) => { route.query = location.query; });
  outline = buildOutline();
  reviewBinding = null;
  data = {
     task: { id: "task-1", owner_id: 7, request_key: "upload", filename: "source.docx", source_hash: hash, package_signature: {}, version: 3, status: "outline_ready", structure_confirmed: false, event_sequence: 1, created_time: "2026-12-19T11:06:00+08:00" },
    source: {
      sha256: hash,
      blocks: blockTexts.map((text, index) => ({ index: index + 1, kind: "paragraph", text, paragraphs: [{ path: [index], text, plain: true }] })),
      package_signature: {},
    },
    summary: { revision: 1, source_zones: 0, source_zones_resolved: 0, obligations: 0, obligations_disposed: 0, technical_obligations: 0, technical_material_bound: 0, manual_fill: 0, unresolved: 0, generation_failed: 0, review_failed: 0, review_checked_zones: 0, review_unchecked_zones: 0, blocking: 0 },
    zones: [], fills: [], bindings: [], generations: [], reviews: [], findings: [], artifacts: [artifact(2)],
  };
  request.mockImplementation(async (config: { url: string; method: string }) => {
    if (config.method === "get" && config.url.endsWith("/tasks")) return envelope({ items: [{ id: "task-1", filename: "source.docx", status: "outline_ready", version: 3, created_time: "2026-12-19T11:06:00+08:00" }], total: 1, overflow: false });
    if (config.url.endsWith("/workspace")) return envelope(structuredClone(data));
    if (config.url.endsWith("/outline")) return envelope({ version: data.task.version, outline: structuredClone(outline) });
    if (config.url.endsWith("/exceptions")) return envelope({ items: structuredClone(outline?.exceptions ?? []), total: outline?.exceptions.length ?? 0, overflow: false });
    if (config.url.endsWith("/progress")) return envelope({ version: data.task.version, status: data.task.status, event_sequence: data.task.event_sequence });
    if (config.url.endsWith("/events")) return envelope({ items: [], total: 0, overflow: false });
    if (config.method === "delete") return envelope({ deleted: true });
    if (/\/reviews\/\d+$/.test(config.url)) {
      if (!reviewBinding) throw new Error("尚无可用的复核报告");
      return envelope({ review: structuredClone(reviewBinding) });
    }
    if (config.method === "post" && config.url.endsWith("/scope")) {
      data.task.status = "dispatching"; data.task.version += 1;
      return envelope({ version: data.task.version, scope: { scope_id: "s1", scope_hash: hash, task_id: "task-1", owner_id: 7, source_hash: hash, version: data.task.version, confirmation_version: 1, model_identity: { provider: "provider", model: "model", endpoint: "" }, input_blocks: [1, 2, 3], exclusions: [], outline_node_ids: ["n1", "pending"], mapping_ids: [], write_targets: [{ node_id: "n1", region_id: "region-1", block: 3, start: 0, end: 10 }], material_policy: { mode: "auto_recommend", chapter_ids: [], versions: [] }, budgets: { max_input_chars: 4000, max_batch_chars: 1000, max_batches: 8, max_output_tokens: 2000, review_output_tokens: 1000 }, review_scope: { mode: "auto_complete_scope", coverage: "partial", artifact_ids: [], revisions: [], reviewed_blocks: [] }, confirmed_by: 7, confirmed_at: "2026-12-18T00:00:00" } });
    }
    throw new Error(`Unexpected endpoint ${config.url}`);
  });
});
afterEach(() => { for (const wrapper of wrappers.splice(0)) wrapper.unmount(); vi.useRealTimers(); });

describe("BidResponse 目标响应大纲工作台", () => {
  it("中文和英文文案的键保持一致", () => {
    expect(localeKeyPaths(zh.common.bid.response)).toEqual(localeKeyPaths(en.common.bid.response));
  });

  it("保留组件标识，并提供三个可键盘访问的阶段，默认停在目标大纲", async () => {
    const wrapper = render(); await flushPromises();
    expect(wrapper.vm.$options.name).toBe("BidResponse");
    expect(wrapper.findAll('[role="tab"]')).toHaveLength(3);
    expect(wrapper.findAll('[role="tab"]').map(tab => tab.text())).toEqual(["01上传与原文", "02应答目录与起草内容", "03草案与核对"]);
    expect(wrapper.findAll('[role="tab"][tabindex="0"]')).toHaveLength(1);
    expect(wrapper.get('#m3-tab-1').attributes("aria-selected")).toBe("true");
    await wrapper.get('#m3-tab-1').trigger("keydown", { key: "ArrowRight" });
    expect(wrapper.get('#m3-tab-2').attributes("aria-selected")).toBe("true");
    await wrapper.get('#m3-tab-2').trigger("keydown", { key: "Home" });
    expect(wrapper.get('#m3-tab-0').attributes("aria-selected")).toBe("true");
    expect(localStorage.getItem("bid-response-current:7")).toBe("task-1");
    expect(request.mock.calls.some(([c]) => c.method !== "get")).toBe(false);
  });

  it("把同一章节的多条要求聚合成一个生成单元，并区分自动成稿与待归位", async () => {
    const wrapper = render(); await flushPromises();
    const nodes = wrapper.findAll(".outline-node");
    expect(nodes).toHaveLength(4);
    expect(nodes[0]?.text()).toContain("1施工组织设计");
    expect(nodes[1]?.text()).toContain("1.1售后服务方案");
    expect(nodes.map(item => item.text()).join(" ")).toContain("待归位草案");
    expect(nodes.find(item => item.text().includes("受保护章节"))?.text()).toContain("无安全填写位置");
    expect(wrapper.get(".outline-detail").text()).toContain("2 项采购要求");
    expect(wrapper.get(".outline-tree").text()).not.toContain("冲突");
    expect(wrapper.get(".pending-placement").text()).toContain("放入独立草案");
    await wrapper.findAll(".outline-choice")[3]?.trigger("click");
    expect(wrapper.get(".outline-detail").text()).toContain("待归位要求");
    expect(wrapper.get(".outline-detail").text()).toContain("已放入独立草案");
  });

  it("手工目录是选填且默认收起，可由编标人员主动展开", async () => {
    const wrapper = render(); await flushPromises();
    const optionalOutline = wrapper.get(".outline-input");
    expect((optionalOutline.element as HTMLDetailsElement).open).toBe(false);
    expect(optionalOutline.find("summary").text()).toContain("选填");
    await optionalOutline.find("summary").trigger("click");
    expect((optionalOutline.element as HTMLDetailsElement).open).toBe(true);
    expect(optionalOutline.find("input").exists()).toBe(true);
  });

  it("提交材料要求默认收起，展开后仍可查看所有条目", async () => {
    outline!.materials.push({ material_id: "m1", content_hash: hash, name: "企业资质证明", condition: "需要时", consequence_or_score: "", responsibility: "bidder", evidence: [sourceRef(1, "施工组织设计")], source_material_ids: [], evidence_state: "evidence_verified", merge_state: "single", status: "independent", confidence: "uncalibrated" });
    const wrapper = render(); await flushPromises();
    const materials = wrapper.get(".submission-materials");
    expect((materials.element as HTMLDetailsElement).open).toBe(false);
    expect(materials.find("summary").text()).toContain("提交材料要求（1 项）");
    await materials.find("summary").trigger("click");
    expect((materials.element as HTMLDetailsElement).open).toBe(true);
    expect(materials.text()).toContain("企业资质证明");
  });

  it("用文件名和创建时间显示任务选择器，不要求输入任务 ID", async () => {
    const wrapper = render(); await flushPromises();
    expect(wrapper.get("#m3-task-selector")).toBeTruthy();
    expect(wrapper.get(".task-locator").text()).toContain("source");
    expect(wrapper.get(".task-locator").text()).toContain("2026-12-19 11:06");
    expect(wrapper.find("#m3-task-id").exists()).toBe(false);
  });

  it("目录只展示编号和章节标题，要求与逐字依据只出现在选中章节详情", async () => {
    const wrapper = render(); await flushPromises();
    expect(wrapper.findAll(".outline-node").map(item => item.text())).toEqual(expect.arrayContaining([
      expect.stringContaining("1施工组织设计"),
      expect.stringContaining("1.1售后服务方案"),
    ]));
    expect(wrapper.get(".outline-list").text()).not.toContain("提供施工组织设计");
    expect(wrapper.get(".outline-detail").text()).toContain("提供施工组织设计");
    expect(wrapper.get(".outline-detail").text()).toContain("技术要求");
    expect(wrapper.get(".outline-detail").text()).not.toContain("置信度");
    expect(wrapper.get(".outline-detail").text()).toContain("施工组织设计");
    expect(wrapper.get(".outline-list [aria-current='true']").text()).toContain("施工组织设计");
    await wrapper.findAll(".outline-choice")[1]?.trigger("click");
    expect(wrapper.get(".outline-detail h3").text()).toBe("售后服务方案");
    expect(wrapper.get(".outline-list [aria-current='true']").text()).toContain("售后服务方案");
  });

  it("不把未识别的内部分类代码显示给编标人员", async () => {
    outline!.requirements[0]!.category = "delivery_schedule";
    const wrapper = render(); await flushPromises();
    expect(wrapper.get(".outline-detail").text()).not.toContain("delivery_schedule");
  });

  it("材料引用显示易懂名称而不暴露版本指纹", async () => {
    data.generations = [generationWithMaterial()];
    const wrapper = render(); await flushPromises();
    await wrapper.get("#m3-tab-2").trigger("click");
    const output = wrapper.get(".generation-progress").text();
    expect(output).toContain("已引用所选参考材料");
    expect(output).not.toContain("未命名材料");
    expect(output).not.toContain("b".repeat(64));
    expect(output).not.toContain("internal-model");
  });

  it("将失败 generation 映射为 Word 章节编号和标题，显示友好原因并只自动滚动一次", async () => {
    const failed = { ...generationWithMaterial(), id: "generation-failed", zone_id: "n2", status: "failed", error: "structured_response_invalid", output: [] };
    data.generations = [failed];
    data.task.status = "draft_ready_for_human_check";
    const wrapper = render(); await flushPromises();
    await wrapper.get("#m3-tab-2").trigger("click"); await flushPromises();

    const summary = wrapper.get(".failed-chapters");
    expect(summary.text()).toContain("1.1 售后服务方案");
    expect(summary.text()).toContain("本章内容暂时无法整理，请稍后重试。");
    expect(summary.text()).not.toContain("structured_response_invalid");
    expect(wrapper.get(".generation-progress").text()).toContain("1.1 售后服务方案");
    expect(wrapper.get(".generation-progress").text()).toContain("处理未完成");
    expect((wrapper.get(".output-details").element as HTMLDetailsElement).open).toBe(false);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);

    await wrapper.get("#m3-tab-1").trigger("click");
    await wrapper.get("#m3-tab-2").trigger("click"); await flushPromises();
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it("生成未结束或草案页不可见时不滚动失败摘要，完成后进入草案页才定位", async () => {
    const failed = { ...generationWithMaterial(), id: "generation-pending-failed", zone_id: "n1", status: "failed", error: "backend_internal_error", output: [] };
    data.generations = [failed];
    data.task.status = "generation_running";
    const wrapper = render(); await flushPromises();
    await wrapper.get("#m3-tab-1").trigger("click");
    expect(wrapper.get("#m3-panel-2").isVisible()).toBe(false);
    expect(scrollIntoView).not.toHaveBeenCalled();

    data.task.status = "draft_ready_for_human_check";
    data.task.version += 1;
    vi.advanceTimersByTime(3000);
    await flushPromises();
    expect(scrollIntoView).not.toHaveBeenCalled();
    await wrapper.get("#m3-tab-2").trigger("click"); await flushPromises();
    expect(wrapper.get(".failed-chapters").text()).toContain("1 施工组织设计");
    expect(wrapper.get(".failed-chapters").text()).toContain("本章暂时未能生成，请稍后重试或根据采购文件补充。");
    expect(wrapper.get(".failed-chapters").text()).not.toContain("backend_internal_error");
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it("将跨章要求引用导致的失败映射为可理解的本章提示", async () => {
    data.generations = [{ ...generationWithMaterial(), id: "generation-scope-failed", zone_id: "n2", status: "failed",
      error: "ValueError: A generation unit must produce at least one paragraph within the unit requirement scope; all requirements remain uncovered", output: [] }];
    data.task.status = "draft_ready_for_human_check";
    const wrapper = render(); await flushPromises();
    await wrapper.get("#m3-tab-2").trigger("click"); await flushPromises();
    expect(wrapper.get(".failed-chapter").text()).toContain("本章引用范围需要重新整理，请稍后重试。");
    expect(wrapper.get(".failed-chapter").text()).not.toContain("ValueError");
    expect(wrapper.get(".failed-chapter").text()).not.toContain("all requirements remain uncovered");
  });

  it("把统一投标响应草案作为默认结果并允许在未完成复核时下载", async () => {
    data.artifacts.push({ ...artifact(3, "response_draft"), manifest: {} });
    const wrapper = render(); await flushPromises();
    await wrapper.get("#m3-tab-2").trigger("click");
    expect(wrapper.get(".artifact-output").text()).toContain("投标响应草案");
    expect(wrapper.get(".artifact-output").text()).toContain("已生成按应答目录组织的独立响应草案；采购原件可单独下载。");
    expect((wrapper.get(".artifact-output select").element as HTMLSelectElement).value).toBe("a3");
    const download = wrapper.findAll(".artifact-output button").find(item => item.text() === "下载投标响应草案");
    expect(download?.attributes("disabled")).toBeUndefined();
  });

  it("部分投标响应草案显示可继续编辑的提醒，但仍可下载", async () => {
    data.artifacts.push({ ...artifact(3, "response_draft"), partial: true, manifest: {} });
    const wrapper = render(); await flushPromises();
    await wrapper.get("#m3-tab-2").trigger("click");
    expect(wrapper.get(".artifact-output").text()).toContain("这是可继续编辑的草案；请补齐文中标注的内容并处理需核对事项后，再用于正式投标。");
    const download = wrapper.findAll(".artifact-output button").find(item => item.text() === "下载投标响应草案");
    expect(download?.attributes("disabled")).toBeUndefined();
  });

  it("在草案页显示逐项商务格式件并可定位原文", async () => {
    data.artifacts.push({ ...artifact(3, "response_draft"), manifest: {
      business_form_items: [{ material_id: "mat-1", name: "投标函", condition: "按采购文件要求填写",
        responsibility: "企业负责人", status: "candidate", evidence_state: "evidence_verified",
        source_locations: "第 12 块", source_refs: [{ source_hash: hash, block: 12, start: 0, end: 3,
          quote: "投标函", block_kind: "paragraph", table: null }] }],
      requirement_destinations: [
        { requirement_id: "r1", title: "提供施工组织设计", destination: "technical_response", reason: "",
          node_id: "n1", node_number: "1", node_title: "施工组织设计", source_refs: [] },
        { requirement_id: "r2", title: "证据不足事项", destination: "evidence_pending", reason: "evidence_not_verified",
          node_id: null, node_number: null, node_title: null, source_refs: [] },
      ],
    } });
    const wrapper = render(); await flushPromises();
    await wrapper.get("#m3-tab-2").trigger("click"); await flushPromises();

    expect(wrapper.get(".business-form-checklist").text()).toContain("投标函");
    expect(wrapper.get(".business-form-checklist").text()).toContain("第 12 块");
    expect(wrapper.get(".requirement-destinations").text()).toContain("本轮要求去向（2）");
    expect(wrapper.get(".requirement-destinations").text()).toContain("技术响应 · 1");
    expect(wrapper.get(".requirement-destinations").text()).toContain("证据待核 · 1");
    await button(wrapper, "查看原文第 12 块").trigger("click");
    expect(wrapper.find(".source-dialog-stub").exists()).toBe(true);
  });

  it("选择原件保形副稿时不显示或请求 A6 核对，仍保留下载与生成提示", async () => {
    data.artifacts.push(
      { ...artifact(3, "response_draft"), manifest: {} },
      { ...artifact(4, "fillable_word"), manifest: { source_overlay: true } },
    );
    const wrapper = render(); await flushPromises();
    await wrapper.get("#m3-tab-2").trigger("click");
    const reviewCallsBeforeOverlay = request.mock.calls.filter(([config]) => config.url.includes("/reviews/")).length;
    const selector = wrapper.get(".artifact-output select");
    expect(selector.text()).toContain("原件保形副稿");
    await selector.setValue("a4"); await flushPromises();
    expect(wrapper.get(".artifact-output h4").text()).toContain("原件保形副稿");
    expect(wrapper.get(".artifact-output").text()).toContain("自动核对仅针对投标响应草案");
    expect(wrapper.find(".output-details .a6-status").exists()).toBe(false);
    expect(wrapper.find(".review-actions").exists()).toBe(false);
    expect(wrapper.get(".output-details").text()).toContain("起草进度");
    expect(wrapper.get(".output-details").text()).toContain("核对提示");
    expect(request.mock.calls.filter(([config]) => config.url.includes("/reviews/")).length).toBe(reviewCallsBeforeOverlay);
    expect(request.mock.calls.some(([config]) => config.url.endsWith("/reviews/run"))).toBe(false);
    const download = wrapper.findAll(".artifact-output button").find(item => item.text() === "下载 Word 草稿");
    expect(download?.attributes("disabled")).toBeUndefined();
  });

  it("响应草案有未解决阻断事项时显示提醒但不阻止下载", async () => {
    data.artifacts.push({ ...artifact(3, "response_draft"), partial: false, manifest: {} });
    reviewBinding = {
      review_id: "rev-3", artifact_id: "a3", revision: 3, artifact_hash: hash, source_hash: hash, scope_hash: hash,
      coverage: "complete", status: "succeeded", findings: [pipelineException("blocking-finding", { category: "a6_finding", blocking: true })],
    };
    const wrapper = render(); await flushPromises();
    await wrapper.get("#m3-tab-2").trigger("click");
    expect(wrapper.get(".artifact-output").text()).toContain("这是可继续编辑的草案；请补齐文中标注的内容并处理需核对事项后，再用于正式投标。");
    const download = wrapper.findAll(".artifact-output button").find(item => item.text() === "下载投标响应草案");
    expect(download?.attributes("disabled")).toBeUndefined();
  });

  it("自动检查失败时也在响应草案旁提示但仍允许下载", async () => {
    data.artifacts.push({ ...artifact(3, "response_draft"), partial: false, manifest: {} });
    reviewBinding = {
      review_id: "rev-3", artifact_id: "a3", revision: 3, artifact_hash: hash, source_hash: hash, scope_hash: hash,
      coverage: "complete", status: "failed", findings: [],
    };
    const wrapper = render(); await flushPromises();
    await wrapper.get("#m3-tab-2").trigger("click");
    expect(wrapper.get(".artifact-output").text()).toContain("这是可继续编辑的草案；请补齐文中标注的内容并处理需核对事项后，再用于正式投标。");
    const download = wrapper.findAll(".artifact-output button").find(item => item.text() === "下载投标响应草案");
    expect(download?.attributes("disabled")).toBeUndefined();
  });

  it("先呈现响应 Word 草案，进度、核对与操作记录默认收在披露区", async () => {
    data.artifacts.push({ ...artifact(3, "response_draft"), manifest: {} });
    const wrapper = render(); await flushPromises();
    await wrapper.get("#m3-tab-2").trigger("click");
    const artifactElement = wrapper.get(".artifact-output").element;
    const details = wrapper.get(".output-details");
    expect(artifactElement.compareDocumentPosition(details.element) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect((details.element as HTMLDetailsElement).open).toBe(false);
    expect(details.find(".a6-status").exists()).toBe(true);
    expect(details.find(".generation-progress").exists()).toBe(true);
    expect(details.find(".exception-queue").exists()).toBe(true);
  });

  it("把英文服务端错误转换为中文提示", async () => {
    request.mockImplementation(async (config: { url: string; method: string }) => {
      if (config.url.endsWith("/workspace")) throw new Error("Stale task version");
      if (config.url.endsWith("/outline")) return envelope({ version: data.task.version, outline: structuredClone(outline) });
      if (config.url.endsWith("/exceptions")) return envelope({ items: [], total: 0, overflow: false });
      return envelope({ items: [], total: 0, overflow: false });
    });
    const wrapper = render(); await flushPromises();
    expect(wrapper.text()).toContain("任务内容已更新，请刷新页面后重试。");
    expect(wrapper.text()).not.toContain("Stale task version");
  });

  it("范围确认失败时说明需要重新核对的内容", async () => {
    const fallback = request.getMockImplementation();
    if (!fallback) throw new Error("Missing mocked request handler");
    request.mockImplementation((config: { url: string; method: string }) => {
      if (config.url.endsWith("/scope")) {
        return Promise.reject(new Error("The confirmed range does not cover the evidence of the dispatched requirements"));
      }
      return fallback(config);
    });
    const wrapper = render(); await flushPromises();
    await button(wrapper, "生成投标响应草案").trigger("click"); await flushPromises();
    expect(wrapper.text()).toContain("部分采购要求的出处尚未核对或未包含在本轮内容中，请检查后再确认。");
    expect(wrapper.text()).not.toContain("The confirmed range does not cover the evidence");
  });

  it("覆盖账本在存在未分析与范围外原文时保持部分结论", async () => {
    outline!.coverage.push({ block: 5, kind: "paragraph", heading_path: [], status: "excluded", reason: "范围外" });
    outline!.coverage.find(entry => entry.block === 4)!.reason = "model_batch_failed";
    const wrapper = render(); await flushPromises();
    const ledger = wrapper.get(".coverage-ledger");
    expect(ledger.text()).toContain("还有内容待检查");
    expect(ledger.get(".fa-status-tag").text()).not.toBe("检查完成");
    expect(ledger.text()).toContain("尚未检查");
    expect(ledger.text()).toContain("本轮暂不处理");
    expect(ledger.text()).toContain("这部分内容暂时未能识别，请查看原文或稍后重试。");
    expect(ledger.text()).toContain("共 5 项采购内容");
    expect(ledger.text()).not.toContain("model_batch_failed");
  });

  it("将未完成覆盖状态汇总显示，展开后保留每个块且不依赖英文原因文本", async () => {
    outline!.coverage = [
      { block: 4, kind: "paragraph", heading_path: [], status: "failed", reason: "same backend error" },
      { block: 5, kind: "paragraph", heading_path: [], status: "failed", reason: "same backend error" },
      { block: 6, kind: "paragraph", heading_path: [], status: "unreadable", reason: "same backend error" },
    ];
    const wrapper = render(); await flushPromises();
    const summary = wrapper.get(".coverage-batches > summary");
    expect(summary.text()).toContain("3 项内容未完成检查");
    expect(summary.text()).toContain("未能识别 2 项");
    const details = wrapper.get(".coverage-batches").element as HTMLDetailsElement;
    details.open = true;
    await wrapper.vm.$nextTick();
    expect(wrapper.findAll(".coverage-blocks li")).toHaveLength(3);
    expect(wrapper.get(".coverage-blocks").text()).toContain("采购文件第 4 项");
    expect(wrapper.get(".coverage-blocks").text()).not.toContain("same backend error");
  });

  it("拟定章节待归位时不误报目录缺章，并说明原件没有安全写入位置", async () => {
    outline!.nodes.find(item => item.node_id === "pending")!.title = "拟定独立响应章节";
    outline!.requirements.push(requirement("r5", { title: "没有目录章节的要求" }), requirement("r6", { title: "已有章节的要求" }));
    outline!.nodes.push(node("proposal", "拟定服务章节", { node_type: "pending_placement", writable: false }), node("locked", "已存在但受保护章节", { writable: false }));
    outline!.mappings.push(
      { mapping_id: "map-r5", requirement_id: "r5", node_id: "proposal", rationale: "", confidence: "uncalibrated", validation: "pending_placement", reason: "" },
      { mapping_id: "map-r6", requirement_id: "r6", node_id: "locked", rationale: "", confidence: "uncalibrated", validation: "pending_placement", reason: "" },
    );
    const wrapper = render(); await flushPromises();
    const pendingDetails = wrapper.get(".pending-placement").text();
    expect(wrapper.get(".outline-list").text()).toContain("拟定独立响应章节");
    expect(pendingDetails).toContain("拟定服务章节");
    expect(pendingDetails).toContain("拟定独立响应章节");
    expect(pendingDetails).not.toContain("目录中没有对应章节");
    expect(pendingDetails).toContain("章节已存在，但没有安全写入位置");
    expect(pendingDetails).toContain("已存在但受保护章节");
    expect(pendingDetails).toContain("章节已存在，但没有安全写入位置");
  });

  it("密度控件可切换且只读例外组可折叠，人工决策例外仍直接可见", async () => {
    outline!.exceptions.push(pipelineException("readonly", { category: "coverage_gap" }));
    const wrapper = render(); await flushPromises();
    expect(wrapper.get("main").classes()).toContain("density-comfortable");
    const compact = button(wrapper, "紧凑");
    expect(compact.attributes("aria-pressed")).toBe("false");
    await compact.trigger("click");
    expect(wrapper.get("main").classes()).toContain("density-compact");
    expect(button(wrapper, "紧凑").attributes("aria-pressed")).toBe("true");
    expect(wrapper.find(".exception-queue details").exists()).toBe(true);
    expect(wrapper.find(".exception-queue form").exists()).toBe(false);
  });

  it("把常见的未处理原因显示为中文说明", async () => {
    const cases = [
      { reason: "input_budget_exceeded", status: "not_analyzed" as const, copy: "这部分内容较多，未能在本轮完成检查。" },
      { reason: "technical_response_output_placeholder", status: "excluded" as const, copy: "这是采购文件中的应答填写位置，系统已保留未改动。" },
      { reason: "no_readable_content", status: "unreadable" as const, copy: "这部分内容无法读取，请对照原文件查看。" },
    ];
    for (const [index, item] of cases.entries()) {
      outline = buildOutline();
      outline.coverage.push({ block: 8 + index, kind: "paragraph", heading_path: [], status: item.status, reason: item.reason });
      const wrapper = render(); await flushPromises();
      const text = wrapper.get(".coverage-ledger").text();
      expect(text).toContain(item.copy);
      expect(text).not.toContain(item.reason);
    }
  });

  it("也翻译超出处理量、预留位置和无法读取的原因", async () => {
    const cases = [
      { reason: "input_budget_exceeded", status: "not_analyzed" as const, copy: "这部分内容较多，未能在本轮完成检查。" },
      { reason: "technical_response_output_placeholder", status: "excluded" as const, copy: "这是采购文件中的应答填写位置，系统已保留未改动。" },
      { reason: "no_readable_content", status: "unreadable" as const, copy: "这部分内容无法读取，请对照原文件查看。" },
    ];
    for (const [index, item] of cases.entries()) {
      outline = buildOutline();
      outline.coverage.push({ block: 9 + index, kind: "paragraph", heading_path: [], status: item.status, reason: item.reason });
      const wrapper = render(); await flushPromises();
      const text = wrapper.get(".coverage-ledger").text();
      expect(text).toContain(item.copy);
      expect(text).not.toContain(item.reason);
    }
  });

  it("把内部异常代码和英文建议转换成编标人员能理解的中文", async () => {
    outline!.exceptions.push(pipelineException("e-internal", {
      category: "missing_fact",
      reason: "[missing_fact] Missing company credentials",
      suggested_action: "Provide company credentials before continuing.",
    }));
    const wrapper = render(); await flushPromises();
    const queue = wrapper.get(".exception-queue");
    expect(queue.text()).toContain("准备草稿需要补充企业信息。");
    expect(queue.text()).toContain("请补充对应的企业信息后再检查。");
    expect(queue.text()).not.toContain("[missing_fact]");
    expect(queue.text()).not.toContain("Provide company credentials");
  });

  it("不把后台生成的英文异常句子直接展示出来", async () => {
    outline!.exceptions = [
      pipelineException("e-evidence", {
        category: "evidence_failed",
        reason: "Evidence of a requirement did not hold: invalid quote.",
        suggested_action: "Read the source and add the requirement manually.",
      }),
      pipelineException("e-protected", {
        category: "protected_region",
        reason: "The target section may contain protected facts or signatures.",
        suggested_action: "The affected section is not drafted automatically.",
      }),
    ];
    const wrapper = render(); await flushPromises();
    const queue = wrapper.get(".exception-queue").text();
    expect(queue).toContain("暂时无法确认该要求在采购文件中的出处。");
    expect(queue).toContain("该部分涉及报价、承诺或签章内容，系统不会自动改写。");
    expect(queue).not.toContain("Evidence of a requirement did not hold");
    expect(queue).not.toContain("The target section may contain protected facts");
  });

  it("只有一次任务级范围授权，冻结目标章节、要求映射、原文范围与范围外块", async () => {
    const wrapper = render(); await flushPromises();
    expect(wrapper.findAll("#m3-confirm-scope")).toHaveLength(1);
    expect(wrapper.findAll(".scope-card button").filter(item => item.text().includes("生成"))).toHaveLength(1);
    await button(wrapper, "生成投标响应草案").trigger("click"); await flushPromises();
    expect(confirm).toHaveBeenCalledTimes(1);
    const post = request.mock.calls.find(([c]) => c.url.endsWith("/scope"));
    expect(post?.[0].method).toBe("post");
    expect(post?.[0].data).toMatchObject({
      version: 3,
      confirmation_version: 1,
      outline_node_ids: ["n1", "n2", "n3", "pending"],
      mapping_ids: ["map-r1", "map-r2", "map-r3"],
      input_blocks: [1, 2],
      exclusions: [
        { block: 3, kind: "operator_excluded", reason: "响应占位区域" },
        { block: 4, kind: "not_analyzed", reason: "批次失败" },
      ],
      material_policy: { mode: "auto_recommend", chapter_ids: [], versions: [] },
    });
    expect(request.mock.calls.filter(([c]) => c.url.endsWith("/scope"))).toHaveLength(1);
    expect(wrapper.get(".scope-card").text()).toContain("已开始生成");
  });

  it("例外队列只做信息聚合，不要求逐条关闭，也不阻断范围确认", async () => {
    const wrapper = render(); await flushPromises();
    const queue = wrapper.get(".exception-queue");
    expect(queue.text()).toContain("核对提示");
    expect(queue.text()).toContain("需要补充企业信息");
    expect(queue.text()).toContain("原文出处待核对");
    expect(queue.text()).toContain("待归位内容已放在独立草案中，不需要逐项安排或批准。");
    expect(wrapper.findAll("#m3-confirm-scope")[0]?.attributes("disabled")).toBeUndefined();
  });

  it("企业信息和冲突保留在按类别收起的提示中，不要求逐项审批", async () => {
    outline!.exceptions.push(pipelineException("e3", { category: "conflict", reason: "两处数值不一致", requirement_ids: ["r2"] }));
    const wrapper = render(); await flushPromises();
    const queue = wrapper.get(".exception-queue");
    expect(queue.findAll("details").length).toBeGreaterThanOrEqual(2);
    expect(queue.findAll("form")).toHaveLength(0);
    expect(queue.text()).toContain("需要补充企业信息");
    expect(queue.text()).toContain("采购要求不一致");
  });

  it("自动复核状态按绑定结果如实呈现，缺失复核报告时不谎称通过", async () => {
    data.artifacts = [artifact(2, "response_draft")];
    reviewBinding = {
      review_id: "rev-1", artifact_id: "a2", revision: 2, artifact_hash: hash, source_hash: hash, scope_hash: hash,
      coverage: "partial", status: "succeeded", findings: [],
    };
    const wrapper = render(); await flushPromises();
    expect(wrapper.get(".a6-status").text()).toContain("部分检查完成");
    expect(wrapper.get(".a6-status .fa-status-tag").text()).not.toBe("检查完成");
  });

  it("复核失败与阻断项不会显示为通过，但响应草案仍可下载并提示核对", async () => {
    data.artifacts = [artifact(2, "response_draft")];
    reviewBinding = {
      review_id: "rev-1", artifact_id: "a2", revision: 2, artifact_hash: hash, source_hash: hash, scope_hash: hash,
      coverage: "complete", status: "succeeded", findings: [pipelineException("f1", { category: "a6_finding", blocking: true })],
    };
    const wrapper = render(); await flushPromises();
    expect(wrapper.get(".a6-status .fa-status-tag").text()).toContain("有事项待处理");
    const download = wrapper.findAll(".artifact-output button").find(item => item.text() === "下载投标响应草案");
    expect(download?.attributes("disabled")).toBeUndefined();
    expect(wrapper.get(".artifact-output").text()).toContain("这是可继续编辑的草案");
  });

  it("授权范围复核完成但源覆盖仍部分时不作为整体通过", async () => {
    data.artifacts = [artifact(2, "response_draft")];
    reviewBinding = {
      review_id: "rev-1", artifact_id: "a2", revision: 2, artifact_hash: hash, source_hash: hash, scope_hash: hash,
      coverage: "complete", status: "succeeded", findings: [],
    };
    const wrapper = render(); await flushPromises();
    expect(wrapper.get(".a6-status").text()).toContain("本轮内容已检查，但采购文件还有内容未检查");
    expect(wrapper.get(".a6-status .fa-status-tag").text()).not.toBe("检查完成");
    const download = wrapper.findAll(".artifact-output button").find(item => item.text() === "下载投标响应草案");
    expect(download?.attributes("disabled")).toBeUndefined();
  });

  it("授权范围复核完成但原文覆盖不完整时不显示整体通过，也不放行排版稿", async () => {
    data.artifacts = [artifact(2, "response_draft")];
    outline!.coverage.push({ block: 4, kind: "paragraph", heading_path: [], status: "excluded", reason: "范围外" });
    reviewBinding = {
      review_id: "rev-1", artifact_id: "a2", revision: 2, artifact_hash: hash, source_hash: hash, scope_hash: hash,
      coverage: "complete", status: "succeeded", findings: [],
    };
    const wrapper = render(); await flushPromises();
    expect(wrapper.get(".a6-status").text()).toContain("本轮内容已检查，但采购文件还有内容未检查");
    expect(wrapper.get(".a6-status .fa-status-tag").text()).not.toBe("检查完成");
    const download = wrapper.findAll(".artifact-output button").find(item => item.text() === "下载投标响应草案");
    expect(download?.attributes("disabled")).toBeUndefined();
  });

  it("缺少复核报告时保持事实，不把没有复核当成通过", async () => {
    data.artifacts = [artifact(2, "response_draft")];
    const wrapper = render(); await flushPromises();
    expect(wrapper.get(".a6-status .fa-status-tag").text()).toContain("尚未检查");
    expect(wrapper.get(".a6-status .fa-status-tag").text()).not.toBe("检查完成");
  });

  it("引用可以定位回原文块，逐字不一致的引用不给出口", async () => {
    const wrapper = render(); await flushPromises();
    const evidence = wrapper.findAll(".outline-tree .plan-evidence");
    expect(evidence.length).toBeGreaterThan(0);
    expect(evidence[0]?.text()).toContain("查看采购文件原文（1 处）");
    const jump = evidence[0]?.findAll("button").find(item => item.text().includes("查看采购文件第 1 项"));
    expect(jump?.attributes("disabled")).toBeUndefined();
    expect(evidence[0]?.text()).toContain("施工组织设计");
  });
});
