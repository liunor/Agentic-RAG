import type { BidWritingGenerationStatus } from "@/api/module_bid/types";

export type BidWritingTagType = "primary" | "success" | "warning" | "danger" | "info";

/** 生成状态文案（i18n 键）：同一状态全站同色同词。 */
export const WRITING_STATUS_LABEL: Record<BidWritingGenerationStatus, string> = {
  pending: "common.bid.writing.statusPending",
  generating: "common.bid.writing.statusGenerating",
  succeeded: "common.bid.writing.statusSucceeded",
  failed: "common.bid.writing.statusFailed",
};

/** 生成状态配色：处理中用主色，终态用语义色。 */
export const WRITING_STATUS_TAG: Record<BidWritingGenerationStatus, BidWritingTagType> = {
  pending: "info",
  generating: "primary",
  succeeded: "success",
  failed: "danger",
};

/** 需要轮询跟踪的状态：待生成 / 生成中。 */
export const WRITING_ACTIVE_STATUSES: BidWritingGenerationStatus[] = ["pending", "generating"];

/** 是否处于需要轮询的活动状态。 */
export function isActiveWritingStatus(status?: string | null): boolean {
  if (!status) return false;
  return WRITING_ACTIVE_STATUSES.includes(status as BidWritingGenerationStatus);
}
