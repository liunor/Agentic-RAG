import { request } from "@utils";
import type { AssetMetadata } from "./metadata";

const API_PATH = "/knowledge/qa-pair";

export interface QAPairTable extends BaseType {
  id: number;
  chunk_id: string;
  kb_id: number;
  material_id: number | null;
  question: string;
  answer: string;
  similar_questions?: string[] | null;
  content_type?: string | null;
  tags?: string[];
  metadata?: AssetMetadata;
  source?: string | null;
  view_count: number;
  desensitized: boolean;
  status: string;
  fail_reason?: string | null;
}

export interface QAPairForm {
  kb_id: number;
  material_id?: number;
  question: string;
  answer: string;
  similar_questions?: string[];
  content_type?: string | null;
  tags?: string[];
  metadata?: AssetMetadata;
  source?: string;
}

export interface QAPairImportResult {
  material_id: number | null;
  total: number;
  created: number;
  errors: { index: number; reason: string }[];
  status: string;
  hint?: string;
}

/** 预览问答行：与导入后的问答对结构一致 */
export interface QAPairPreviewItem {
  question: string;
  answer: string;
  similar_questions?: string[];
  content_type?: string | null;
  tags?: string[];
  metadata?: Record<string, string[]>;
}

/** 问答对导入预览结果（前端归一化后的形态） */
export interface QAPairPreviewResult {
  /** 文件名 */
  file_name: string;
  /** 解析出的问答对总数 */
  total: number;
  /** 解析成功、可导入的问答行 */
  items: QAPairPreviewItem[];
  /** 解析失败的行（不影响其它行） */
  errors: { index: number; reason: string }[];
}

const QAPairAPI = {
  page(query: QAPairPageQuery) {
    return request<ApiResponse<PageResult<QAPairTable>>>({
      url: `${API_PATH}/page`,
      method: "get",
      params: query,
    });
  },

  create(body: QAPairForm) {
    return request<ApiResponse<QAPairTable>>({
      url: `${API_PATH}/create`,
      method: "post",
      data: body,
    });
  },

  update(id: number, body: Partial<QAPairForm>) {
    return request<ApiResponse<QAPairTable>>({
      url: `${API_PATH}/update/${id}`,
      method: "put",
      data: body,
    });
  },

  delete(ids: number[]) {
    return request<ApiResponse<number>>({
      url: `${API_PATH}/delete`,
      method: "delete",
      data: ids,
    });
  },

  /** 用户侧状态动作：提交审核或下线；发布由审核工作台执行 */
  setStatus(ids: number[], status: "review" | "archived") {
    return request<ApiResponse<number>>({
      url: `${API_PATH}/status`,
      method: "put",
      data: ids,
      params: { status },
    });
  },

  /** 批量导入 Excel/TXT（multipart） */
  import(
    body: FormData,
    values?: { content_type: string | null; tags: string[]; material_id?: number }
  ) {
    if (values) {
      body.set("content_type", values.content_type ?? "");
      body.set("tags", JSON.stringify(values.tags));
      if (values.material_id != null) body.set("material_id", String(values.material_id));
    }
    return request<ApiResponse<QAPairImportResult>>({
      url: `${API_PATH}/import`,
      method: "post",
      data: body,
      headers: { "Content-Type": "multipart/form-data" },
    });
  },

  /** 导入预览（multipart）：只解析不入库，用户确认后才真正导入 */
  preview(body: FormData) {
    return request<ApiResponse<QAPairPreviewResult>>({
      url: `${API_PATH}/preview`,
      method: "post",
      data: body,
      headers: { "Content-Type": "multipart/form-data" },
    });
  },

  /** 下载 Excel 导入模板 */
  templateExcel(kbId?: number) {
    return request<Blob>({
      url: `${API_PATH}/template/excel`,
      method: "get",
      params: kbId ? { kb_id: kbId } : undefined,
      responseType: "blob",
    });
  },

  /** 下载 TXT 导入模板 */
  templateTxt() {
    return request<Blob>({
      url: `${API_PATH}/template/txt`,
      method: "get",
      responseType: "blob",
    });
  },
};

export interface QAPairPageQuery extends PageQuery {
  kb_id: number;
  material_id: number;
  question?: string;
}

export default QAPairAPI;
