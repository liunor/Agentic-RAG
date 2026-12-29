/**
 * 招标文件版本接口。
 *
 * 路径与后端 `backend/app/modules/bid/tender/controller.py` 对齐：
 * - `POST   /bid/tender/documents`            上传当前完整文件（multipart）
 * - `GET    /bid/tender/documents/page`       分页查询
 * - `GET    /bid/tender/documents/{id}`       详情
 * - `DELETE /bid/tender/documents/{id}`       删除
 */
import { request } from "@utils";
import type { BidTenderDocumentOut, BidTenderDocumentQuery } from "./types";

const API_PATH = "/bid/tender/documents";

export interface BidTenderPageQuery extends BidTenderDocumentQuery {
  page_no: number;
  page_size: number;
}

const BidTenderAPI = {
  /** 上传当前完整招标文件 */
  upload(body: FormData) {
    return request<ApiResponse<BidTenderDocumentOut>>({
      url: API_PATH,
      method: "post",
      data: body,
      headers: { "Content-Type": "multipart/form-data" },
    });
  },

  page(query: BidTenderPageQuery) {
    return request<ApiResponse<PageResult<BidTenderDocumentOut>>>({
      url: `${API_PATH}/page`,
      method: "get",
      params: query,
    });
  },

  remove(id: number) {
    return request<ApiResponse<null>>({
      url: `${API_PATH}/${id}`,
      method: "delete",
    });
  },
};

export default BidTenderAPI;
