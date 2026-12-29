/**
 * 标书方案生成页面的展示工具。
 *
 * 放在页面目录内而不是全局 `utils`：这些口径只服务于方案生成的
 * 质量门禁展示与下载文件名解析，与其它模块的同名概念无关。
 */

/** 门禁标注类别：与后端 `count_annotations` 的五类计数一一对应。 */
export type WritingMarkerKind =
  | "source"
  | "gap"
  | "needs_confirm"
  | "to_fill"
  | "to_verify";

/** 标注类别 → 产出文本中的标注前缀（后端按同一前缀计数）。 */
export const WRITING_MARKER_PREFIX: Record<WritingMarkerKind, string> = {
  source: "【来源",
  gap: "【gap",
  needs_confirm: "【needs_confirm",
  to_fill: "【待补",
  to_verify: "【待核",
};

/**
 * 从产出文本中抽取带指定标注前缀的行。
 *
 * 门禁只给计数，页面上要给人看的是**具体条目**：逐行扫描产出文本，
 * 把带该标注的行取出来作为清单（缺口 / 待确认 / 待补 / 待核）。
 */
export function extractMarkedLines(
  text: string | null | undefined,
  kind: WritingMarkerKind
): string[] {
  if (!text) return [];
  const prefix = WRITING_MARKER_PREFIX[kind];
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.includes(prefix));
}

/** 重叠率展示：百分比 + 一位小数（0.1234 → 12.3%）。 */
export function formatOverlapRatio(ratio: number | null | undefined): string {
  const value = Number(ratio ?? 0);
  if (!Number.isFinite(value)) return "—";
  return `${(value * 100).toFixed(1)}%`;
}

/**
 * 从 Content-Disposition 解析文件名。
 *
 * 后端同时下发 ASCII 兜底名与 `filename*=UTF-8''` 的中文名，
 * 这里优先取后者（中文标题），解析失败再回落 ASCII 名。
 */
export function filenameFromDisposition(header: string | undefined, fallback: string): string {
  if (!header) return fallback;
  const utf8 = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (utf8?.[1]) {
    try {
      return decodeURIComponent(utf8[1].trim());
    } catch {
      // 解码失败走下方回落
    }
  }
  const plain = /filename="?([^";]+)"?/i.exec(header);
  if (plain?.[1]) return plain[1].trim();
  return fallback;
}
