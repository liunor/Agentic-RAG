import { request } from "@utils";
import type { KnowledgeAssetType } from "@utils";

const API_PATH = "/knowledge/review";

export interface ReviewActionBody {
  ids: number[];
  /** 每次请求只允许一种资产类型；材料与问答对主键空间独立。 */
  asset_type: KnowledgeAssetType;
  reason?: string;
}

const ReviewAPI = {
  pending() {
    return request<ApiResponse<ReviewMaterial[]>>({
      url: `${API_PATH}/pending`,
      method: "get",
    });
  },

  submit(ids: number[]) {
    return request<ApiResponse<number>>({
      url: `${API_PATH}/submit`,
      method: "post",
      data: ids,
    });
  },

  approve(body: ReviewActionBody) {
    return request<ApiResponse<number>>({
      url: `${API_PATH}/approve`,
      method: "post",
      data: body,
    });
  },

  reject(body: ReviewActionBody) {
    return request<ApiResponse<number>>({
      url: `${API_PATH}/reject`,
      method: "post",
      data: body,
    });
  },
};

export interface ReviewMaterial extends BaseType {
  asset_type?: KnowledgeAssetType;
  title?: string;
  category_id?: number;
  source?: string;
  stage?: string;
  status?: string;
  version?: string;
}

export default ReviewAPI;
