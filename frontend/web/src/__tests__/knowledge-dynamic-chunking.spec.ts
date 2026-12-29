/**
 * 知识库「动态切片」改造的前端守卫
 *
 * 后端按项目知识库主线引入两个默认关闭的全局参数：
 * - `knowledge.dynamic_chunk_enabled`：按页/章节与局部结构分流（表格逐行、键值/实体按记录）；
 * - `knowledge.bare_hash_enabled`：独占一行 `##` 的条目切分，**依赖**动态切片开启。
 *
 * 解析预览同时新增四个诊断字段：生效策略、结构分布、回退原因、去重块数。
 *
 * 这里守四件事：
 * 1. **类型契约**：配置类型与预览类型必须带这些键/字段（对象字面量的类型检查由 `pnpm ts:check` 兜底）；
 * 2. **依赖显式**：独占 `##` 依赖动态切片，界面必须把这条依赖写出来并真的禁掉开关；
 * 3. **可读性**：策略/结构/回退原因都有人话文案，未知原因码不能变成 `undefined`；
 * 4. **兜底**：后端还没上线新字段时，前端按旧行为展示，不能把缺字段说成「0 块回退」。
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import type { KnowledgeConfigMap } from "@/api/module_knowledge/config";
import type { ParseChunkStrategy, ParsePreviewResult } from "@/api/module_knowledge/parse";
import {
  chunkStrategyHint,
  chunkStrategyLabel,
  deduplicatedCountOf,
  fallbackReasonEntries,
  fallbackReasonLabel,
  resolveChunkStrategy,
  structureCountEntries,
} from "@/utils/knowledge";

const readSource = (relative: string): string =>
  readFileSync(fileURLToPath(new URL(relative, import.meta.url)), "utf-8");

const configView = readSource("../views/module_knowledge/config/index.vue");
const configApi = readSource("../api/module_knowledge/config.ts");
const parseApi = readSource("../api/module_knowledge/parse.ts");
const materialView = readSource("../views/module_knowledge/material/index.vue");

describe("知识库配置类型", () => {
  it("配置类型包含切片与证据选择开关", () => {
    // 类型层面的守卫：缺键时这里的对象字面量不再满足 KnowledgeConfigMap
    const configs: KnowledgeConfigMap = {
      "knowledge.top_k": 5,
      "knowledge.max_chars": 1200,
      "knowledge.overlap_ratio": 0.15,
      "knowledge.dedup_threshold": 0.9,
      "knowledge.rerank_enabled": true,
      "knowledge.customer_names": [],
      "knowledge.record_chunk_enabled": false,
      "knowledge.dynamic_chunk_enabled": false,
      "knowledge.bare_hash_enabled": false,
      "knowledge.evidence_dedup_enabled": false,
      "knowledge.evidence_diversity_enabled": false,
      "knowledge.evidence_structure_diversity_enabled": false,
      "knowledge.rewrite_supplemental_recall_enabled": false,
    };
    expect(configs["knowledge.dynamic_chunk_enabled"]).toBe(false);
    expect(configs["knowledge.bare_hash_enabled"]).toBe(false);
    expect(configs["knowledge.evidence_structure_diversity_enabled"]).toBe(false);
    expect(configs["knowledge.rewrite_supplemental_recall_enabled"]).toBe(false);
  });

  it("接口层声明了切片与证据选择开关", () => {
    expect(configApi).toContain('"knowledge.dynamic_chunk_enabled": boolean;');
    expect(configApi).toContain('"knowledge.bare_hash_enabled": boolean;');
    expect(configApi).toContain('"knowledge.evidence_structure_diversity_enabled": boolean;');
    expect(configApi).toContain('"knowledge.rewrite_supplemental_recall_enabled": boolean;');
  });
});

describe("知识库配置页：动态切片与独占 ## 条目", () => {
  it("页面渲染两个开关且默认关闭", () => {
    expect(configView).toContain('v-model="form.dynamic_chunk_enabled"');
    expect(configView).toContain('v-model="form.bare_hash_enabled"');
    expect(configView).toContain("dynamic_chunk_enabled: false");
    expect(configView).toContain("bare_hash_enabled: false");
  });

  it("页面读写两个配置键", () => {
    expect(configView).toContain('cfg["knowledge.dynamic_chunk_enabled"]');
    expect(configView).toContain('cfg["knowledge.bare_hash_enabled"]');
    expect(configView).toContain('"knowledge.dynamic_chunk_enabled":');
    expect(configView).toContain('"knowledge.bare_hash_enabled":');
  });

  it("独占 ## 依赖动态切片：开关被禁用且依赖写进了说明", () => {
    expect(configView).toContain(':disabled="!form.dynamic_chunk_enabled"');
    expect(configView).toContain("需先开启「动态切片策略」");
  });

  it("两个问号打开对应的说明，独占条目包含文件示例", () => {
    expect(configView).toContain(`@click.stop.prevent="chunkHelp = 'dynamic'"`);
    expect(configView).toContain(`@click.stop.prevent="chunkHelp = 'bareHash'"`);
    expect(configView).toContain(':model-value="chunkHelp !== null"');
    expect(configView).toContain("{{ bareHashExample }}");
  });

  it("依赖未开启时不写入开启值", () => {
    expect(configView).toContain(
      '"knowledge.bare_hash_enabled": form.dynamic_chunk_enabled && form.bare_hash_enabled',
    );
  });

  it("关闭动态切片会连带关掉独占 ## 条目", () => {
    expect(configView).toContain("form.bare_hash_enabled = false;");
    expect(configView).toContain("已关闭动态切片策略");
  });

  it("证据结构多样性配置默认关闭并说明结构优先和材料补齐", () => {
    expect(configView).toContain("evidence_structure_diversity_enabled: false");
    expect(configView).toContain('cfg["knowledge.evidence_structure_diversity_enabled"]');
    expect(configView).toContain('"knowledge.evidence_structure_diversity_enabled":');
    expect(configView).toContain("form.evidence_structure_diversity_enabled");
    expect(configView).toContain("优先选取结构类型不同的证据");
    expect(configView).toContain("结构席位用完后再按材料补齐");
    expect(configView).toContain("没有结构类型的存量切片不成组、不折叠");
    expect(configView).toContain('form.evidence_structure_diversity_enabled ? "结构多样性" : ""');
  });

  it("补充召回配置默认关闭并说明触发条件和额外调用成本", () => {
    expect(configView).toContain("rewrite_supplemental_recall_enabled: false");
    expect(configView).toContain('cfg["knowledge.rewrite_supplemental_recall_enabled"]');
    expect(configView).toContain('"knowledge.rewrite_supplemental_recall_enabled":');
    expect(configView).toContain("form.rewrite_supplemental_recall_enabled");
    expect(configView).toContain("多轮改写后补充召回原始问句");
    expect(configView).toContain("仅当多轮改写");
    expect(configView).toContain("校验通过");
    expect(configView).toContain("多 1 次 Embedding 接口请求");
    expect(configView).toContain("云端 Rerank 仍是 1 次调用");
  });
});

describe("解析预览类型：诊断字段", () => {
  it("预览结果带策略、结构分布、回退原因与去重块数", () => {
    const preview: ParsePreviewResult = {
      file_name: "报价.md",
      format: "md",
      page_count: 2,
      char_count: 1200,
      max_chars: 1200,
      overlap_ratio: 0.15,
      chunks: [],
      strategy: "dynamic",
      structure_counts: { table_row: 3, paragraph: 1 },
      fallback_reasons: { table_header_ambiguous: 1 },
      deduplicated_count: 2,
    };
    expect(preview.strategy).toBe("dynamic");
    expect(preview.structure_counts?.table_row).toBe(3);
    expect(preview.fallback_reasons?.table_header_ambiguous).toBe(1);
    expect(preview.deduplicated_count).toBe(2);
  });

  it("策略取值只有 dynamic / legacy_record / legacy 三种", () => {
    const strategies: ParseChunkStrategy[] = ["dynamic", "legacy_record", "legacy"];
    expect(strategies).toHaveLength(3);
    expect(parseApi).toContain('export type ParseChunkStrategy = ChunkStrategy;');
    expect(parseApi).toContain("strategy?: ParseChunkStrategy;");
    expect(parseApi).toContain("structure_counts?: Record<string, number>;");
    expect(parseApi).toContain("fallback_reasons?: Record<string, number>;");
    expect(parseApi).toContain("deduplicated_count?: number;");
  });
});

describe("切片策略文案", () => {
  it("已知策略给出可读文案与行为说明", () => {
    expect(chunkStrategyLabel("dynamic")).toContain("动态切片");
    expect(chunkStrategyLabel("legacy_record")).toContain("记录级切片");
    expect(chunkStrategyLabel("legacy")).toContain("传统标题切块");
    expect(chunkStrategyHint("dynamic")).toContain("表格");
  });

  it("未知或缺失的策略保守回落 legacy，不臆测为动态策略", () => {
    expect(resolveChunkStrategy("dynamic")).toBe("dynamic");
    expect(resolveChunkStrategy("legacy_record")).toBe("legacy_record");
    expect(resolveChunkStrategy("legacy")).toBe("legacy");
    expect(resolveChunkStrategy("dynamic_v2")).toBe("legacy");
    expect(resolveChunkStrategy(undefined)).toBe("legacy");
    expect(resolveChunkStrategy(null)).toBe("legacy");
    expect(chunkStrategyLabel("dynamic_v2")).toBe(chunkStrategyLabel("legacy"));
  });
});

describe("结构分布与回退原因", () => {
  it("结构分布按数量降序并用结构类型文案展示", () => {
    const entries = structureCountEntries({ table_row: 2, paragraph: 5, table: 1 });
    expect(entries.map((entry) => entry.key)).toEqual(["paragraph", "table_row", "table"]);
    expect(entries[0]?.label).toBe("正文段落");
    expect(entries[1]?.label).toBe("表格行（记录级）");
  });

  it("未知结构类型原样展示，不丢数据", () => {
    const entries = structureCountEntries({ mystery_type: 1 });
    expect(entries[0]?.label).toBe("mystery_type");
    expect(entries[0]?.count).toBe(1);
  });

  it("缺字段或非正计数不产生条目", () => {
    expect(structureCountEntries(undefined)).toEqual([]);
    expect(structureCountEntries({ table_row: 0, paragraph: -1 })).toEqual([]);
  });

  it("已知回退原因给出中文说明", () => {
    expect(fallbackReasonLabel("table_header_duplicate")).toContain("重复列名");
    expect(fallbackReasonLabel("title_path_truncated")).toContain("标题路径");
    expect(fallbackReasonEntries({ table_header_duplicate: 2 })[0]?.count).toBe(2);
  });

  it("未知原因码优雅兜底：标注为未知并保留原码", () => {
    expect(fallbackReasonLabel("brand_new_reason")).toBe("未知原因（brand_new_reason）");
    expect(fallbackReasonLabel("")).toBe("—");
    expect(fallbackReasonLabel(undefined)).toBe("—");
  });

  it("后端直接给中文说明时原样展示", () => {
    expect(fallbackReasonLabel("表头不明确")).toBe("表头不明确");
  });

  it("去重块数缺失或非法时按 0 处理", () => {
    expect(deduplicatedCountOf(3)).toBe(3);
    expect(deduplicatedCountOf(undefined)).toBe(0);
    expect(deduplicatedCountOf(null)).toBe(0);
    expect(deduplicatedCountOf(Number.NaN)).toBe(0);
    expect(deduplicatedCountOf(-2)).toBe(0);
  });
});

describe("材料页预览诊断", () => {
  it("预览展示策略、结构分布、回退原因与去重", () => {
    expect(materialView).toContain("生效策略");
    expect(materialView).toContain("结构分布");
    expect(materialView).toContain("回退原因");
    expect(materialView).toContain("去重切片");
    expect(materialView).toContain("previewStrategyLabel");
    expect(materialView).toContain("previewStructureCounts");
    expect(materialView).toContain("previewFallbackReasons");
    expect(materialView).toContain("previewDeduplicatedCount");
  });

  it("策略与回退原因都走可读文案工具", () => {
    expect(materialView).toContain("chunkStrategyLabel");
    expect(materialView).toContain("chunkStrategyHint");
    expect(materialView).toContain("fallbackReasonEntries");
    expect(materialView).toContain("structureCountEntries");
    expect(materialView).toContain("deduplicatedCountOf");
  });

  it("缺字段时按旧行为兜底，不把缺字段说成 0 块回退", () => {
    expect(materialView).toContain("后端未返回结构统计");
    expect(materialView).toContain("无回退");
  });

  it("切片规则说明随策略变化，不把动态策略说成标题聚合", () => {
    expect(materialView).toContain("previewChunkingDescription");
    expect(materialView).toContain("按页或章节分流：表格逐行成块");
    expect(materialView).toContain("切片按标题层级聚合");
  });
});
