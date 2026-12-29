import type { BidRunStatusValue } from "@/api/module_bid/run";
import type { BidTenderParseStatus } from "@/api/module_bid/types";

export type BidTagType = "primary" | "success" | "warning" | "danger" | "info";

export const TENDER_PARSE_STATUS_LABEL: Record<BidTenderParseStatus, string> = {
  pending: "common.bid.parseStates.pending",
  parsing: "common.bid.parseStates.parsing",
  parsed: "common.bid.parseStates.parsed",
  failed: "common.bid.parseStates.failed",
};

export const TENDER_PARSE_STATUS_TAG: Record<BidTenderParseStatus, BidTagType> = {
  pending: "info",
  parsing: "primary",
  parsed: "success",
  failed: "danger",
};

export const RUN_STATUS_LABEL: Record<BidRunStatusValue, string> = {
  pending: "等待分析",
  running: "正在自动分析",
  blocked: "自动分析未完成",
  completed: "自动分析完成",
  failed: "分析失败",
};

export const RUN_STATUS_TAG: Record<BidRunStatusValue, BidTagType> = {
  pending: "info",
  running: "primary",
  blocked: "warning",
  completed: "success",
  failed: "danger",
};

/**
 * 后端运行阶段 → 中文短语。
 * 阶段是后端下发的内部枚举，只展示已收录的阶段；未收录的阶段回退到通用文案，
 * 不把内部标识直接抛给用户。
 */
export const RUN_STAGE_LABEL: Record<string, string> = {
  preparing: "准备分析",
  parsing: "解析招标文件",
  checking_coverage: "核对文件覆盖",
  scanning_markers: "扫描重点标记",
  checking_budget: "核对分批预算",
  calling_model: "分批抽取应标事项",
  validating: "校验抽取结果",
  persisting: "写入分析结果",
  completed: "分析完成",
  blocked: "分析受阻",
  failed: "分析失败",
};

const RUN_STATUS_UNKNOWN_LABEL = "状态未知";
const RUN_STAGE_UNKNOWN_LABEL = "正在分析";

/** 与执行器及服务层的阶段顺序一致；这是可能经过的阶段，不代表执行历史。 */
export const RUN_PROCESS_STAGES = [
  "preparing",
  "parsing",
  "checking_coverage",
  "scanning_markers",
  "checking_budget",
  "calling_model",
  "validating",
  "persisting",
] as const;

function hasLabel(map: object, key: string) {
  return Object.prototype.hasOwnProperty.call(map, key);
}

/** 运行状态文案；未知状态回退为「状态未知」，不直接展示后端原值。 */
export function runStatusLabel(status?: string | null): string {
  if (!status || !hasLabel(RUN_STATUS_LABEL, status)) return RUN_STATUS_UNKNOWN_LABEL;
  return RUN_STATUS_LABEL[status as BidRunStatusValue] ?? RUN_STATUS_UNKNOWN_LABEL;
}

/** 运行阶段文案；未知阶段回退为「正在分析」，不直接展示后端原值。 */
export function runStageLabel(stage?: string | null, translate?: (key: string) => string): string {
  if (!stage) return "";
  if (!hasLabel(RUN_STAGE_LABEL, stage)) return translate?.("common.bid.runStages.unknown") ?? RUN_STAGE_UNKNOWN_LABEL;
  if (translate) return translate(`common.bid.runStages.${stage}`);
  return RUN_STAGE_LABEL[stage] ?? RUN_STAGE_UNKNOWN_LABEL;
}
