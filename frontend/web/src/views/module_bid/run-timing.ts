/**
 * 运行用时计算。
 *
 * 后端按 `settings.TIMEZONE`（Asia/Shanghai）把时间序列化成不带时区后缀的本地时间字符串，
 * 例如 `2026-12-03 09:13:26`。浏览器直接 `new Date(...)` 会按访问者本地时区解析，
 * 「已用时长」会整体偏移，因此这里显式补齐服务端偏移量后再换算。
 */

/** 服务端展示时区（Asia/Shanghai）的 UTC 偏移。 */
const SERVER_UTC_OFFSET = "+08:00";

/** 是否自带时区标识（`Z` 或 `±HH:MM` / `±HHMM`）。 */
const HAS_TIMEZONE = /(?:Z|[+-]\d{2}:?\d{2})$/i;

/** 是否包含具体时间部分；只有日期时无法计算用时。 */
const HAS_TIME_PART = /T\d{2}:\d{2}/;

/**
 * 解析后端时间字符串为时间戳（毫秒）；无法解析时返回 null。
 */
export function parseServerTime(value?: string | null): number | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  // "2026-12-03 09:13:26" → "2026-12-03T09:13:26"；毫秒最多保留 3 位以兼容各引擎。
  const normalized = trimmed.replace(" ", "T").replace(/(\.\d{3})\d+$/, "$1");
  if (!HAS_TIME_PART.test(normalized)) return null;
  const iso = HAS_TIMEZONE.test(normalized) ? normalized : `${normalized}${SERVER_UTC_OFFSET}`;
  const timestamp = Date.parse(iso);
  return Number.isNaN(timestamp) ? null : timestamp;
}

/**
 * 计算从 `startedAt` 到 `now` 的已用秒数；起始时间缺失或晚于当前时间时返回 null。
 */
export function elapsedSince(startedAt?: string | null, now: number = Date.now()): number | null {
  const start = parseServerTime(startedAt);
  if (start == null) return null;
  const seconds = Math.floor((now - start) / 1000);
  return seconds >= 0 ? seconds : null;
}

/**
 * 把秒数格式化成人类可读的用时文案（不估算剩余时间）。
 */
export function formatElapsedDuration(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = total % 60;
  const hh = String(hours).padStart(2, "0");
  const mm = String(minutes).padStart(2, "0");
  const ss = String(rest).padStart(2, "0");
  return hours > 0 ? `${hh} 小时 ${mm} 分 ${ss} 秒` : `${mm} 分 ${ss} 秒`;
}
