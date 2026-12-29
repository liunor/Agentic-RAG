/**
 * 标书素材库接口。
 *
 * 路径与后端 `backend/app/modules/bid/material/controller.py` 对齐：
 * - `POST   /bid/materials/upload`                        上传素材（multipart）
 * - `GET    /bid/materials/page`                           分页查询素材
 * - `GET    /bid/materials/chapters/page`                  跨素材章节检索
 * - `GET    /bid/materials/{id}`                           素材详情（含章节摘要）
 * - `PUT    /bid/materials/{id}`                           编辑素材信息
 * - `DELETE /bid/materials/{id}`                           物理删除素材（含章节、确认记录与相关生成记录）
 * - `POST   /bid/materials/{id}/reextract`                 重新切章
 * - `GET    /bid/materials/{material_id}/chapters/{chapter_id}`  章节正文
 * - `PUT    /bid/materials/{material_id}/chapters/{chapter_id}`  人工核对章节
 * - `GET    /bid/materials/{id}/extraction-preview`        只读分流对照预览
 */
import { request } from "@utils";
import type {
  BidMaterialChapterPageItem,
  BidMaterialChapterQuery,
  BidMaterialDetail,
  BidMaterialExtractionPreview,
  BidMaterialExtractionConfirmPayload,
  BidMaterialExtractionUndoPayload,
  BidMaterialOut,
  BidMaterialQuery,
  BidMaterialUpdatePayload,
} from "./types";


const API_PATH = "/bid/materials";

export interface BidMaterialPageQuery extends BidMaterialQuery {
  page_no: number;
  page_size: number;
  order_by?: unknown;
}

export interface BidMaterialChapterPageQuery extends BidMaterialChapterQuery {
  page_no: number;
  page_size: number;
  order_by?: unknown;
}

const BidMaterialAPI = {
  /** 上传素材原件（docx），后端同步切章并返回章节摘要 */
  upload(body: FormData) {
    return request<ApiResponse<BidMaterialDetail>>({
      url: `${API_PATH}/upload`,
      method: "post",
      data: body,
      headers: { "Content-Type": "multipart/form-data" },
    });
  },

  page(query: BidMaterialPageQuery) {
    return request<ApiResponse<PageResult<BidMaterialOut>>>({
      url: `${API_PATH}/page`,
      method: "get",
      params: query,
    });
  },

  /** 跨素材章节检索（P2 挑选挂载数据源） */
  chaptersPage(query: BidMaterialChapterPageQuery) {
    return request<ApiResponse<PageResult<BidMaterialChapterPageItem>>>({
      url: `${API_PATH}/chapters/page`,
      method: "get",
      params: query,
    });
  },

  detail(id: number) {
    return request<ApiResponse<BidMaterialDetail>>({
      url: `${API_PATH}/${id}`,
      method: "get",
    });
  },

  update(id: number, body: BidMaterialUpdatePayload) {
    return request<ApiResponse<BidMaterialOut>>({
      url: `${API_PATH}/${id}`,
      method: "put",
      data: body,
    });
  },

  remove(id: number) {
    return request<ApiResponse<null>>({
      url: `${API_PATH}/${id}`,
      method: "delete",
    });
  },

  /** 重新切章：章节已被生成引用过时后端返回 409 */
  reextract(id: number) {
    return request<ApiResponse<BidMaterialDetail>>({
      url: `${API_PATH}/${id}/reextract`,
      method: "post",
    });
  },


  /**
   * 只读分流对照预览：左侧基线切章回放，右侧技术 / 排除 / 待核三组结论。
   * 只读接口：不写章表、不改状态、不影响写作候选。
   */
  previewSource(id: number, params: { source_hash: string; start_block: number; end_block: number }) {
    return request<ApiResponse<{
      blocks: { index: number; text: string; rows: string[][]; has_unrendered_content: boolean }[];
      next_block: number | null;
    }>>({ url: `${API_PATH}/${id}/extraction-preview/source`, method: "get", params });
  },

  extractionPreview(id: number) {
    return request<ApiResponse<BidMaterialExtractionPreview>>({
      url: `${API_PATH}/${id}/extraction-preview`,
      method: "get",
    });
  },

  confirmExtraction(id: number, body: BidMaterialExtractionConfirmPayload) {

    return request<ApiResponse<unknown>>({
      url: `${API_PATH}/${id}/extraction-preview/confirm`, method: "post", data: body,
    });
  },

  undoExtraction(id: number, body: BidMaterialExtractionUndoPayload) {
    return request<ApiResponse<unknown>>({
      url: `${API_PATH}/${id}/extraction-preview/undo`, method: "post", data: body,
    });
  },
};

export default BidMaterialAPI;
