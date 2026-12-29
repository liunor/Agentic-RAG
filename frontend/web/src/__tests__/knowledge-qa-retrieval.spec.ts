import { describe, expect, it } from "vitest";
import type { AskBody, AskResult, EvidenceItem } from "@/api/module_knowledge/qa";
import {
  boundedVisibleScope,
  citationLabel,
  evidenceKey,
  evidenceRows,
  kbLabel,
} from "@/views/module_knowledge/qa/evidence";

const bases = Array.from({ length: 6 }, (_, i) => ({ id: i + 1, name: `资料库 ${i + 1}` }));
const evidence: EvidenceItem = {
  kb_id: 1,
  chunk_id: "chunk-1",
  source_type: "material",
  content: "资料内容预览",
  source_file: "操作手册.pdf",
  page: 3,
};
const other: EvidenceItem = { ...evidence, kb_id: 2, source_type: "qa" };
const result: AskResult = { answer: "回答", hits: [evidence, other], selected: [other] };

describe("knowledge QA multi-scope evidence contract", () => {
  it("accepts the multi-KB request and legacy single-KB callers", () => {
    const body: AskBody = { kb_ids: [1, 2], question: "如何操作？", mode: "retrieve" };
    const legacy: AskBody = { kb_id: 1, question: "如何操作？" };
    expect(body.kb_ids).toEqual([1, 2]);
    expect(legacy.kb_id).toBe(1);
  });

  it("bounds the selection to five distinct visible bases without defaulting to all", () => {
    expect(boundedVisibleScope([], bases)).toEqual([]);
    expect(boundedVisibleScope([99, 1, 1, 2, 3, 4, 5, 6], bases)).toEqual([1, 2, 3, 4, 5]);
    expect(boundedVisibleScope([1], [])).toEqual([]);
  });

  it("uses exact selected evidence for ask and the candidate pool for retrieval", () => {
    expect(evidenceRows(result, "ask")).toEqual([other]);
    expect(evidenceRows(result, "retrieve")).toEqual([evidence, other]);
    expect(evidenceRows({ answer: "", hits: [evidence], selected: [] }, "ask")).toEqual([]);
    expect(evidenceRows({ answer: "" }, "ask")).toEqual([]);
    expect(evidenceRows(null, "retrieve")).toEqual([]);
  });

  it("distinguishes identical chunk IDs across knowledge bases", () => {
    expect(evidenceKey(evidence)).not.toBe(evidenceKey(other));
    expect(kbLabel(2, bases)).toBe("资料库 2");
    expect(kbLabel(99, bases)).toBe("知识库 #99");
    expect(kbLabel(undefined, bases)).toBe("知识库未标注");
  });

  it("labels citations from their own KB and exact selected evidence", () => {
    expect(citationLabel({ kb_id: 2, source_type: "qa", chunk_id: "chunk-1", quote: "引用" }, result, bases)).toBe(
      "资料库 2 · 问答对（qa） · 操作手册.pdf · 第 3 页 · Chunk ID：chunk-1"
    );
    expect(
      citationLabel({ kb_id: 1, source_type: "material", chunk_id: "chunk-1", quote: "引用" }, result, bases)
    ).toContain("普通材料（material）");
    expect(
      citationLabel({ kb_id: 2, chunk_id: "alias", quote: "引用", source_type: "material" }, result, bases)
    ).toBe("资料库 2 · 普通材料（material） · 未知来源 · Chunk ID：alias");
  });
});
