import { request } from "@utils";
import type { KnowledgeAssetType } from "@utils";
import type { AssetMetadata } from "./metadata";

const API_PATH = "/knowledge/material";

const MaterialAPI = {
  uploadLimits() {
    return request<ApiResponse<{ max_size_bytes: number }>>({
      url: `${API_PATH}/upload-limits`,
      method: "get",
    });
  },

  pageMaterial(query: MaterialPageQuery) {
    return request<ApiResponse<PageResult<MaterialTable>>>({
      url: `${API_PATH}/page`,
      method: "get",
      params: query,
    });
  },

  detailMaterial(id: number) {
    return request<ApiResponse<MaterialTable & { metadata: AssetMetadata }>>({
      url: `${API_PATH}/detail/${id}`,
      method: "get",
    });
  },

  /** 上传材料原件到 MinIO，台账保存完整访问 URL */
  uploadMaterial(body: FormData) {
    return request<ApiResponse<MaterialTable>>({
      url: `${API_PATH}/upload`,
      method: "post",
      data: body,
      headers: { "Content-Type": "multipart/form-data" },
    });
  },

  updateMaterial(id: number, body: MaterialForm) {
    const data = {
      title: body.title,
      category_id: body.category_id,
      content_type: body.content_type,
      tags: body.tags,
      metadata: body.metadata,
      owner: body.owner,
      source: body.source,
      version: body.version,
      effective_date: body.effective_date,
      expire_date: body.expire_date,
      description: body.description,
    };
    return request<ApiResponse<MaterialTable>>({
      url: `${API_PATH}/update/${id}`,
      method: "put",
      data,
    });
  },

  deleteMaterial(ids: number[]) {
    return request<ApiResponse>({
      url: `${API_PATH}/delete`,
      method: "delete",
      data: ids,
    });
  },
};

export interface MaterialForm extends BaseFormType {
  title?: string;
  category_id?: number;
  content_type?: string | null;
  tags?: string[];
  metadata: AssetMetadata;
  owner?: string;
  source?: string;
  source_file?: string;
  sha256?: string;
  version?: string;
  effective_date?: string;
  expire_date?: string;
  description?: string;
}

export interface MaterialTable extends BaseType {
  kb_id?: number;
  material_kind?: "document" | "qa_collection";
  title?: string;
  category_id?: number;
  content_type?: string | null;
  tags?: string[];
  metadata?: AssetMetadata;
  owner?: string;
  source?: string;
  source_file?: string;
  sha256?: string;
  version?: string;
  effective_date?: string;
  expire_date?: string;
  stage?: string;
  status?: string;
  desensitized?: boolean;
  fail_reason?: string;
  /** 切片数（后端按 kb_chunk 实时统计，用于列表展示与切片入口判断） */
  chunk_count?: number;
  qa_count?: number;
  description?: string;
  /** 资产类型：material=一般文本材料 / qa=问答对（问答对也是一种入库素材） */
  asset_type?: KnowledgeAssetType;
  material_id?: number | null;
  /** 标准问题（asset_type=qa 时有值，列表标题取此字段） */
  question?: string;
  /** 标准答案（asset_type=qa 时有值） */
  answer?: string;
  /** 相似问题列表（asset_type=qa 时有值） */
  similar_questions?: string[];
}

export interface MaterialPageQuery extends PageQuery {
  kb_id: number;
  /** Server-side sort order as a JSON array string, e.g. [{"created_time":"desc"}] */
  order_by?: string;
  title?: string;
  category_id?: number;
  source?: string;
  stage?: string;
  status?: string;
  /** 兼容过滤参数；材料台账固定只返回材料/问答集来源行 */
  asset_type?: KnowledgeAssetType;
}

export default MaterialAPI;
