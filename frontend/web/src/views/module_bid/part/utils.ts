/**
 * 商务格式件页面的展示工具。
 *
 * 放在页面目录内而不是全局 `utils`：空位行（slot row）是本页的**可编辑视图模型**，
 * 与后端契约里的空位（`BidPartSlotOut`）不是一回事，混在一起会让两套语义互相污染。
 */
import type {
  BidPartFillCheck,
  BidPartSlotKind,
  BidPartSlotOut,
  BidPartSlotStatus,
  BidPartSlotUpdateItem,
  BidPartValueSource,
} from "@/api/module_bid/types";

/** 盖章 / 签字位：线下动作位，不接受填写值（后端保存时一律 422）。 */
export const OFFLINE_SLOT_KINDS: BidPartSlotKind[] = ["seal", "sign"];

/** 投标主体档案条目：键 + 值（与后端 `profile: dict[str, str]` 一一对应）。 */
export interface BidPartProfileRow {
  key: string;
  value: string;
}

/** 空位行：页面上的可编辑视图模型。 */
export interface BidPartSlotRow {
  id: number;
  kind: BidPartSlotKind;
  anchor_text: string;
  context_text: string;
  value_source: BidPartValueSource | null;
  value_key: string | null;
  value_text: string;
  status: BidPartSlotStatus;
  /** 线下动作位（盖章 / 签字）：不可编辑。 */
  offline: boolean;
}

/** 是否线下动作位（盖章 / 签字）。 */
export function isOfflineSlotKind(kind: BidPartSlotKind): boolean {
  return OFFLINE_SLOT_KINDS.includes(kind);
}

/** 是否日期类空位：值必须是 YYYY-M-D。 */
export function isDateSlotKind(kind: BidPartSlotKind): boolean {
  return kind === "date" || kind === "blank_date";
}

/** 后端空位 → 页面可编辑行。 */
export function toSlotRow(slot: BidPartSlotOut): BidPartSlotRow {
  return {
    id: slot.id ?? -1,
    kind: slot.kind,
    anchor_text: slot.anchor_text ?? "",
    context_text: slot.context_text ?? "",
    value_source: slot.value_source ?? null,
    value_key: slot.value_key ?? null,
    value_text: slot.value_text ?? "",
    status: slot.status ?? "unmapped",
    offline: isOfflineSlotKind(slot.kind),
  };
}

/**
 * 可编辑行 → 批量保存请求体。
 *
 * 线下动作位整行剔除：后端对盖章 / 签字位带值或带来源一律 422。
 * `value_text` 原样提交（空串即清空），`value_source` 为 null 时后端视为「不变更」。
 */
export function toSlotUpdateItems(rows: BidPartSlotRow[]): BidPartSlotUpdateItem[] {
  return rows
    .filter((row) => !row.offline && row.id > 0)
    .map((row) => ({
      id: row.id,
      value_source: row.value_source,
      value_key: row.value_key,
      value_text: row.value_text,
      status: row.status,
    }));
}

/** 日期值格式：后端接受 YYYY-M-D，这里做同样宽松的校验。 */
export function isValidDateValue(value: string): boolean {
  return /^\d{4}-\d{1,2}-\d{1,2}$/.test(value.trim());
}

/** 格式件空位总数（按 slot_summary 汇总）。 */
export function slotSummaryTotal(summary?: Record<string, number> | null): number {
  if (!summary) return 0;
  return Object.values(summary).reduce((total, count) => total + (Number(count) || 0), 0);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
}

/**
 * 从写回失败里尽力取出三层自检详情。
 *
 * 后端自检不通过时把 `check` 放在错误体的 `data` 里；HTTP 拦截器只保留 msg，
 * 这里对原始错误体再做一次兜底解析，拿到就能把差异详情原样展示给用户。
 */
export function extractFillCheck(error: unknown): BidPartFillCheck | null {
  const root = asRecord(error);
  if (!root) return null;
  const data = asRecord(root.data);
  const candidates: unknown[] = [data, data ? asRecord(data.data) : null, root];
  for (const candidate of candidates) {
    const record = asRecord(candidate);
    if (!record) continue;
    const check = asRecord(record.check) ?? (typeof record.ok === "boolean" ? record : null);
    if (!check) continue;
    const details = Array.isArray(check.details)
      ? check.details.filter((item): item is string => typeof item === "string")
      : [];
    return {
      ok: check.ok === true,
      parts_ok: check.parts_ok === true,
      structure_ok: check.structure_ok === true,
      diff_ok: check.diff_ok === true,
      details,
    };
  }
  return null;
}
