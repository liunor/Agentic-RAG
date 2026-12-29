import type {
  BidPartParseStatus,
  BidPartSlotKind,
  BidPartSlotStatus,
  BidPartValueSource,
} from "@/api/module_bid/types";

export type BidPartTagType = "primary" | "success" | "warning" | "danger" | "info";

/** 徽章效果：同色徽章用 light / plain 区分，保证七种空位类型两两可辨。 */
export type BidPartTagEffect = "light" | "plain";

/** 空位类型文案（i18n 键）。 */
export const PART_KIND_LABEL: Record<BidPartSlotKind, string> = {
  label: "common.bid.parts.kindLabel",
  underline: "common.bid.parts.kindUnderline",
  date: "common.bid.parts.kindDate",
  blank_date: "common.bid.parts.kindBlankDate",
  cell: "common.bid.parts.kindCell",
  seal: "common.bid.parts.kindSeal",
  sign: "common.bid.parts.kindSign",
};

/** 空位类型配色：标签 / 下划线 / 日期 / 空白日期 / 单元格 / 盖章 / 签字。 */
export const PART_KIND_TAG: Record<BidPartSlotKind, { type: BidPartTagType; effect: BidPartTagEffect }> = {
  label: { type: "info", effect: "light" },
  underline: { type: "primary", effect: "light" },
  date: { type: "success", effect: "light" },
  blank_date: { type: "warning", effect: "light" },
  cell: { type: "info", effect: "plain" },
  seal: { type: "danger", effect: "light" },
  sign: { type: "danger", effect: "plain" },
};

/** 空位状态文案：未映射 → 已映射 → 已写回。 */
export const PART_SLOT_STATUS_LABEL: Record<BidPartSlotStatus, string> = {
  unmapped: "common.bid.parts.statusUnmapped",
  mapped: "common.bid.parts.statusMapped",
  filled: "common.bid.parts.statusFilled",
};

/** 空位状态配色：未映射灰、已映射蓝、已写回绿。 */
export const PART_SLOT_STATUS_TAG: Record<BidPartSlotStatus, BidPartTagType> = {
  unmapped: "info",
  mapped: "primary",
  filled: "success",
};

/** 格式件解析状态文案。 */
export const PART_PARSE_STATUS_LABEL: Record<BidPartParseStatus, string> = {
  pending: "common.bid.parts.parsePending",
  parsed: "common.bid.parts.parseParsed",
  failed: "common.bid.parts.parseFailed",
};

/** 格式件解析状态配色。 */
export const PART_PARSE_STATUS_TAG: Record<BidPartParseStatus, BidPartTagType> = {
  pending: "info",
  parsed: "success",
  failed: "danger",
};

/** 可选值来源（none 是盖章 / 签字位的占位，不出现在下拉里）。 */
export type BidPartSelectableSource = Exclude<BidPartValueSource, "none">;

/** 值来源文案。 */
export const PART_VALUE_SOURCE_LABEL: Record<BidPartSelectableSource, string> = {
  manual: "common.bid.parts.sourceManual",
  basic_info: "common.bid.parts.sourceBasicInfo",
  enterprise_fact: "common.bid.parts.sourceEnterpriseFact",
};

/** 值来源下拉的可选值（顺序即展示顺序）。 */
export const PART_SELECTABLE_SOURCES: BidPartSelectableSource[] = [
  "manual",
  "basic_info",
  "enterprise_fact",
];
