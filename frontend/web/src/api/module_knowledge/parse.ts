import { request, type ChunkStrategy } from "@utils";
import type { AxiosRequestConfig } from "axios";

const API_PATH = "/knowledge/parse";

/**
 * 解析预览返回的切片策略。
 *
 * - `dynamic`：动态结构分流（表格逐行、键值/实体按记录、其余正文按结构切分）；
 * - `legacy_record`：旧「记录级结构化切片」灰度行为；
 * - `legacy`：传统标题切块。
 */
export type ParseChunkStrategy = ChunkStrategy;

export interface ParseRunBody {
  kb_id: number;
  ids?: number[];
}

export interface ParseTaskItem {
  id: number;
  ok: boolean;
  error: string | null;
  stage: string;
}

/** 后台解析任务状态（与后端 task_service.ParseTaskStore 字段对齐） */
export interface ParseTaskStatus {
  task_id: string;
  kb_id: number;
  status: "running" | "success" | "partial" | "failed";
  total: number;
  done: number;
  success: number;
  failed: number;
  current: number | null;
  items: ParseTaskItem[];
  error: string | null;
  started_at: string;
  finished_at: string | null;
  /** 提交时若已有运行中的任务，后端会复用并返回该标记 */
  reused?: boolean;
}

/** 预览切片：与正式切片同结构，便于提交前核对页码 / 段落 / 结构类型 */
export interface ParsePreviewChunk {
  /** 切片序号 */
  index: number;
  /** 切片正文（已脱敏） */
  content: string;
  /** 所属页码；无分页信息时为空 */
  page?: number | null;
  /** 所属段落 / 标题路径 */
  paragraph?: string | null;
  /** 结构类型（paragraph/table/quote/table_row/kv_record/entity_block） */
  structure_type?: string | null;
  /** 检索模式（concept/fact） */
  retrieval_mode?: string | null;
  /** 脱敏后的切片字符数 */
  length?: number;
}

/** 预览里的图片出现（只报告数量与图题；预览不写对象、不写资产表） */
export interface ParsePreviewImage {
  /** 可核对描述（图题 / alt text / 标题路径） */
  description?: string | null;
  alt_text?: string | null;
  caption?: string | null;
  heading_path?: string | null;
  /** 出现位置：body=正文段落 / table=表格单元格 */
  location?: string | null;
  chunk_index?: number | null;
}

/** 文档解析预览结果（前端归一化后的形态） */
export interface ParsePreviewResult {
  /** 文件名 */
  file_name: string;
  /** 文件格式标识（pdf/txt/md…） */
  format: string;
  /** 页数；无分页时为 0 */
  page_count: number;
  /** 字符数 */
  char_count: number;
  /** 单块正文最大字符数（标题路径与重叠上下文会额外叠加） */
  max_chars: number;
  /** 相邻切片的重叠比例，0-0.5 */
  overlap_ratio: number;
  /** 预览切片列表 */
  chunks: ParsePreviewChunk[];
  /**
   * 实际生效的切片策略。
   *
   * 旧版后端不返回该字段时前端按 `legacy` 兜底（未知取值同样兜底，不臆测为动态策略）。
   */
  strategy?: ParseChunkStrategy;
  /** 按结构类型统计的切片数（如 `{ table_row: 12, paragraph: 3 }`）；缺省表示后端未提供统计 */
  structure_counts?: Record<string, number>;
  /** 回退原因统计（原因码 → 次数）；原因码由后端定义，未知码前端兜底展示 */
  fallback_reasons?: Record<string, number>;
  /** 被去重丢弃的切片数；缺省按 0 处理 */
  deduplicated_count?: number;
  /** 抽取到的图片数量；预览阶段不落库，缺省按 0 处理 */
  image_count?: number;
  /** 抽取到的图片出现列表（预览只报告图题，不写对象） */
  images?: ParsePreviewImage[];
  /** 通过 OCR 识别的 PDF 物理页码；旧后端可能不返回 */
  ocr_page_numbers?: number[];
  /** OCR 未能识别的 PDF 物理页码；旧后端可能不返回 */
  ocr_failed_pages?: number[];
}

const ParseAPI = {
  /** 提交后台解析：立即返回 task_id，长耗时解析在独立会话中执行 */
  submit(body: ParseRunBody) {
    return request<ApiResponse<ParseTaskStatus>>({
      url: `${API_PATH}/submit`,
      method: "post",
      data: body,
    });
  },
  /** 查询后台解析进度 */
  task(taskId: string, kbId: number) {
    return request<ApiResponse<ParseTaskStatus>>({
      url: `${API_PATH}/task/${taskId}`,
      method: "get",
      params: { kb_id: kbId },
    });
  },
  /** 文档解析预览（multipart）：只解析不入库，用户确认后才真正上传 */
  preview(body: FormData) {
    const config: AxiosRequestConfig & { showErrorMessage: boolean } = {
      url: `${API_PATH}/preview`,
      method: "post",
      data: body,
      headers: { "Content-Type": "multipart/form-data" },
      // Must exceed the backend's 60s OCR document budget plus upload/render overhead.
      timeout: 180000,
      showErrorMessage: false,
    };
    return request<ApiResponse<ParsePreviewResult>>(config);
  },
};

export default ParseAPI;
