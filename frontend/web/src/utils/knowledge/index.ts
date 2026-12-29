/**
 * 知识库台账的「资产类型」契约
 *
 * 台账把一般文本材料（kb_material）与问答对（kb_qa）合并为同一张列表。
 * 两张表的主键空间彼此独立 —— 同一个数字 id 可能同时存在于两表，因此
 * **行身份**必须是 `(asset_type, id)` 的组合，只用数字 id 定位行会误伤另一张表。
 *
 * 本模块只放纯函数，供台账页与审核页共用，避免两处各写一份分流逻辑。
 */

/** 台账资产类型：一般文本材料 / 问答对 */
export type KnowledgeAssetType = "material" | "qa";

/** 台账行的最小身份信息（材料行与问答对行都满足） */
export interface AssetRow {
  id?: number;
  asset_type?: KnowledgeAssetType | string | null;
  material_kind?: string | null;
}

/** 规范化资产类型：缺省或未知值一律按「一般文本」处理（后端 asset_type 默认值即 material） */
export function normalizeAssetType(type?: KnowledgeAssetType | string | null): KnowledgeAssetType {
  return type === "qa" ? "qa" : "material";
}

/** Content drawers belong to material rows, including QA collection parents. */
export function canOpenContentUnits(row: AssetRow): boolean {
  return normalizeAssetType(row.asset_type) === "material";
}

/** 行身份键：`(asset_type, id)`，用于判断两行是否是同一条记录 */
export function assetRowKey(row: AssetRow): string {
  return `${normalizeAssetType(row.asset_type)}:${row.id ?? ""}`;
}

/** 按资产类型分组；缺省类型归入 material 组，保证不丢行 */
export function groupRowsByAssetType<T extends AssetRow>(
  rows: readonly T[]
): Map<KnowledgeAssetType, T[]> {
  const groups = new Map<KnowledgeAssetType, T[]>([
    ["material", []],
    ["qa", []],
  ]);
  for (const row of rows) {
    groups.get(normalizeAssetType(row.asset_type))!.push(row);
  }
  return groups;
}

/** 取指定资产类型行的 id 列表（过滤掉没有 id 的行） */
export function idsByAssetType<T extends AssetRow>(
  rows: readonly T[],
  type: KnowledgeAssetType
): number[] {
  return rows
    .filter((row) => normalizeAssetType(row.asset_type) === type)
    .map((row) => row.id)
    .filter((id): id is number => typeof id === "number" && Number.isFinite(id));
}

/* ───────────────────────── 文件格式契约 ───────────────────────── */

/** 文档（一般文本材料）允许的扩展名：与后端 core/formats.KNOWLEDGE_FILE_EXTENSIONS 一致（Excel/Word 仅支持 OOXML 新格式） */
export const DOCUMENT_FILE_EXTENSIONS = ["pdf", "txt", "md", "markdown", "docx", "xlsx", "xlsm"] as const;

/** 问答对批量导入允许的扩展名：与后端 qa_import 支持的 .xlsx/.xlsm/.txt 一致 */
export const QA_FILE_EXTENSIONS = ["xlsx", "xlsm", "txt"] as const;

/**
 * 图片/附件允许的扩展名：与后端 core/formats.KNOWLEDGE_IMAGE_EXTENSIONS 一致。
 *
 * 独立于文档解析白名单 —— 图片不进入解析链路，也不能因为支持图片而放宽
 * 材料原件的解析格式。
 */
export const IMAGE_FILE_EXTENSIONS = ["png", "jpg", "jpeg", "gif", "bmp", "webp"] as const;

/** 取文件扩展名（小写，不含点）；无扩展名返回空串 */
export function fileExtensionOf(fileName: string): string {
  const dot = fileName.lastIndexOf(".");
  if (dot < 0 || dot === fileName.length - 1) return "";
  return fileName.slice(dot + 1).toLowerCase();
}

/** 文件扩展名是否在白名单内 */
export function isAllowedFileExtension(fileName: string, allowed: readonly string[]): boolean {
  return allowed.includes(fileExtensionOf(fileName));
}

/** 文件选择器 accept 取值（由扩展名白名单派生，保证两处永远一致） */
export function acceptOf(allowed: readonly string[]): string {
  return allowed.map((ext) => `.${ext}`).join(",");
}

/* ───────────────────────── 切片结构类型 ───────────────────────── */

/** 切片结构类型标签（取值与后端 record_extractor / infer_structure_type 一致） */
export const STRUCTURE_TYPE_LABELS: Record<string, string> = {
  paragraph: "正文段落",
  table: "表格块",
  quote: "引用块",
  table_row: "表格行（记录级）",
  kv_record: "键值记录（记录级）",
  entity_block: "实体块（记录级）",
};

/** 结构类型显示文案；未知取值原样返回，缺省返回占位符 */
export function structureTypeLabel(value?: string | null): string {
  if (!value) return "—";
  return STRUCTURE_TYPE_LABELS[value] ?? value;
}

/* ───────────────────────── 切片策略与回退诊断 ───────────────────────── */

/**
 * 切片策略（与后端解析服务返回的 `strategy` 对齐）。
 *
 * - `dynamic`：动态结构分流 —— 表格逐行成块、键值/实体按记录成块，其余正文按结构切分；
 * - `legacy_record`：旧「记录级结构化切片」灰度行为（结构化文档按行切分，叙述文本回落标题切块）；
 * - `legacy`：传统标题切块（按标题层级聚合正文，表格按行分组并重复表头）。
 */
export type ChunkStrategy = "dynamic" | "legacy_record" | "legacy";

/** 切片策略显示文案 */
export const CHUNK_STRATEGY_LABELS: Record<ChunkStrategy, string> = {
  dynamic: "动态切片（按结构分流）",
  legacy_record: "记录级切片（旧策略）",
  legacy: "传统标题切块（旧策略）",
};

/** 切片策略说明：一句话讲清该策略下的实际切片行为 */
export const CHUNK_STRATEGY_HINTS: Record<ChunkStrategy, string> = {
  dynamic: "按页或章节分流：表格逐行成块，键值与实体按记录成块，其余正文按结构切分。",
  legacy_record: "沿用「记录级结构化切片」：结构化文档按行切分，叙述文本回落标题切块。",
  legacy: "沿用传统切块：按标题层级聚合正文，表格按行分组并重复表头。",
};

/**
 * 规范化策略取值：未知或缺失一律回落 `legacy`。
 *
 * 后端可能先于前端上线新策略值；这里保守兜底，绝不把未知值当成 `dynamic`
 * 展示给用户（避免给出与实际行为不符的说明）。
 */
export function resolveChunkStrategy(value?: string | null): ChunkStrategy {
  if (value === "dynamic" || value === "legacy_record") return value;
  return "legacy";
}

/** 策略显示文案 */
export function chunkStrategyLabel(value?: string | null): string {
  return CHUNK_STRATEGY_LABELS[resolveChunkStrategy(value)];
}

/** 策略说明文案 */
export function chunkStrategyHint(value?: string | null): string {
  return CHUNK_STRATEGY_HINTS[resolveChunkStrategy(value)];
}

/**
 * 回退原因码显示文案（后端原因码 → 中文说明）。
 *
 * 原因码由后端切片器定义，前端只维护**已知码**的说明；新增原因码无需改前端即可
 * 展示（未知码走 `fallbackReasonLabel` 的兜底）。
 *
 * 已知码以解析服务已落地的 `title_path_truncated` 与动态切片的各类回退场景为准；
 * 后端新增原因码时前端会显示为「未知原因（原码）」，不会丢数据也不会显示 undefined。
 */
export const FALLBACK_REASON_LABELS: Record<string, string> = {
  title_path_truncated: "标题路径超长，已截断",
  table_separator_missing: "表格缺少分隔行，按原结构切分",
  table_single_column: "表格只有一列，按原结构切分",
  table_header_missing_name: "表头存在空列名，按原结构切分",
  table_header_duplicate: "表头存在重复列名，按原结构切分",
  table_column_mismatch: "表格列对应不明确，按原结构切分",
  table_no_data: "表格没有完整数据行，按原结构切分",
  excel_region_single_column: "工作表区域只有一列，按正文切分",
  excel_region_header_missing_name: "工作表区域表头缺少列名，按原结构切分",
  excel_region_header_duplicate: "工作表区域表头存在重复列名，按原结构切分",
  excel_region_column_mismatch: "工作表区域列对应不明确，按原结构切分",
  excel_region_ambiguous: "工作表区域不明确，整段回退正文切分",
  excel_region_no_data: "工作表区域只有表头，按原结构切分",
  record_gate_not_met: "记录条数或覆盖率未达门槛，按正文切分",
};

/**
 * 回退原因显示文案。
 *
 * - 已知原因码：取中文说明；
 * - 后端直接给中文说明：原样展示（不再套「未知原因」）；
 * - 未知原因码：标注为未知并保留原码，方便运维对照后端日志排查。
 */
export function fallbackReasonLabel(code?: string | null): string {
  const key = (code ?? "").trim();
  if (!key) return "—";
  const known = FALLBACK_REASON_LABELS[key];
  if (known) return known;
  if (/[^\x20-\x7E]/.test(key)) return key;
  return `未知原因（${key}）`;
}

/** 计数条目：结构分布与回退原因共用同一形状 */
export interface KnowledgeCountEntry {
  /** 原始键（结构类型或原因码） */
  key: string;
  /** 人类可读文案 */
  label: string;
  /** 计数 */
  count: number;
}

/* ───────────────────────── 图片说明文案 ───────────────────────── */

/** 图片来源标签的最小形状（与后端 AssetImage 的 origin 对齐） */
export interface AssetOriginLike {
  /** 来源：embedded=解析抽取 / uploaded=手动上传 */
  origin?: string | null;
}

/** 图片来源标签：解析抽取 / 手动上传 */
export function assetOriginLabel(asset: AssetOriginLike): string {
  return asset.origin === "uploaded" ? "手动上传" : "解析抽取";
}

/**
 * 图片说明文案：优先展示图片描述（图题 / alt text / 标题路径），
 * 描述为空时回落来源标签，避免出现空白缩略图。
 */
export function assetCaption(
  asset: AssetOriginLike & { description?: string | null }
): string {
  return asset.description?.trim() || assetOriginLabel(asset);
}


/** 计数字典 → 条目列表：丢弃非法与非正计数，按数量降序、同量按键名升序 */
function toCountEntries(
  counts: Record<string, number> | null | undefined,
  labelOf: (key: string) => string,
): KnowledgeCountEntry[] {
  return Object.entries(counts ?? {})
    .map(([key, count]) => ({ key, count: Number(count) }))
    .filter((entry) => Number.isFinite(entry.count) && entry.count > 0)
    .map((entry) => ({ ...entry, label: labelOf(entry.key) }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
}

/** 结构分布条目（未知结构类型原样展示编码） */
export function structureCountEntries(counts?: Record<string, number> | null): KnowledgeCountEntry[] {
  return toCountEntries(counts, structureTypeLabel);
}

/** 回退原因条目（未知原因码按 `fallbackReasonLabel` 兜底） */
export function fallbackReasonEntries(reasons?: Record<string, number> | null): KnowledgeCountEntry[] {
  return toCountEntries(reasons, fallbackReasonLabel);
}

/** 去重块数：缺失或非法值一律按 0 处理 */
export function deduplicatedCountOf(value?: number | null): number {
  const count = Number(value);
  return Number.isFinite(count) ? Math.max(0, Math.trunc(count)) : 0;
}
