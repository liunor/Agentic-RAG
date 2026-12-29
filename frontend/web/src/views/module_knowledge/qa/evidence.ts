import type { AskResult, CitationItem, EvidenceItem } from "@/api/module_knowledge/qa";

export const MAX_KB_SELECTION = 5;
type BaseLabel = { id: number; name: string };
// kb_id 允许可空：证据项必带（经后端 DB 校验），引用项在失锚（如降级答案的
// 幻觉引用）时为 null/undefined——evidenceKey/kbLabel 都按可空设计。
type EvidenceIdentity = { kb_id?: number | null; chunk_id: string };

export function boundedVisibleScope(ids: number[], bases: BaseLabel[]): number[] {
  const visible = new Set(bases.map((base) => base.id));
  return [...new Set(ids)].filter((id) => visible.has(id)).slice(0, MAX_KB_SELECTION);
}

export function evidenceKey(item: EvidenceIdentity): string {
  return `${item.kb_id ?? "unknown"}:${item.chunk_id}`;
}

export function kbLabel(id: number | null | undefined, bases: BaseLabel[]): string {
  return (
    bases.find((base) => base.id === id)?.name ?? (id == null ? "知识库未标注" : `知识库 #${id}`)
  );
}

export function evidenceRows(result: AskResult | null, mode: "ask" | "retrieve"): EvidenceItem[] {
  return (mode === "ask" ? result?.selected : result?.hits) ?? [];
}

export function citationLabel(cite: CitationItem, result: AskResult, bases: BaseLabel[]): string {
  const evidence = result.selected?.find((item) => evidenceKey(item) === evidenceKey(cite));
  const source = cite.source_file ?? evidence?.source_file ?? evidence?.paragraph ?? "未知来源";
  const page = cite.page ?? evidence?.page;
  return [
    kbLabel(cite.kb_id, bases),
    cite.source_type === "qa"
      ? "问答对（qa）"
      : "普通材料（material）",
    source,
    ...(page == null ? [] : [`第 ${page} 页`]),
    `Chunk ID：${cite.chunk_id}`,
  ].join(" · ");
}
