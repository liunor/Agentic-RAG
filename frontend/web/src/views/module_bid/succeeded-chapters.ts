import BidWritingAPI from "@/api/module_bid/writing";
import type { BidWritingGeneration } from "@/api/module_bid/types";

export function chapterRuleIndex(chapter: BidWritingGeneration) {
  const index = chapter.rule_ref?.rule_index;
  return typeof index === "number" ? index : Number.MAX_SAFE_INTEGER;
}

export async function loadSucceededChapters(projectId: number) {
  const chapters: BidWritingGeneration[] = [];
  let pageNo = 1;
  let hasNext = true;
  while (hasNext) {
    const res = await BidWritingAPI.page({ project_id: projectId, status: "succeeded", page_no: pageNo, page_size: 100 });
    const page = res.data.data;
    chapters.push(...(page?.items ?? []).filter((chapter) => chapter.status === "succeeded"));
    hasNext = Boolean(page?.has_next && page.items.length);
    pageNo += 1;
  }
  return chapters.sort((a, b) => chapterRuleIndex(a) - chapterRuleIndex(b) || a.id - b.id);
}
