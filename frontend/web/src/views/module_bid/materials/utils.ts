/**
 * 标书素材库页面的展示格式化工具。
 *
 * 放在页面目录内而不是全局 `utils`：这些口径只服务于技术方案库列表 / 详情 / 分流预览，
 * 与知识库（module_knowledge）的素材语义不同，避免两套「素材」概念互相污染。
 */

/** 可传参的翻译函数（vue-i18n Composer 的 t 签名子集）。 */
export type TranslateFn = (key: string, named?: Record<string, unknown>) => string;

/** 文件大小展示：不足 1KB 用 B，超过 1MB 用 MB。 */
export function formatFileSize(size: number | null | undefined, t: TranslateFn): string {
  const bytes = Number(size ?? 0);
  if (!Number.isFinite(bytes) || bytes <= 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return t("common.bid.material.fileSizeKb", { size: kb.toFixed(1) });
  return t("common.bid.material.fileSizeMb", { size: (kb / 1024).toFixed(2) });
}

/** 正文字数展示。 */
export function formatCharCount(count: number | null | undefined, t: TranslateFn): string {
  const value = Number(count ?? 0);
  if (!Number.isFinite(value) || value <= 0) return "—";
  return t("common.bid.material.charCount", { count: value.toLocaleString("zh-CN") });
}
