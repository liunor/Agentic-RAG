/**
 * 投标项目接口。
 *
 * 路径与后端 `backend/app/modules/bid/project/controller.py` 对齐：
 * - `POST   /bid/projects`        创建
 * - `GET    /bid/projects/page`    分页查询
 * - `GET    /bid/projects/{id}`   详情
 * - `PUT    /bid/projects/{id}`   更新
 * - `DELETE /bid/projects/{id}`   删除
 */
import { request } from "@utils";
import type {
  BidProjectCreatePayload,
  BidProjectOut,
  BidProjectQuery,
  BidProjectUpdatePayload,
} from "./types";

const API_PATH = "/bid/projects";

export interface BidProjectPageQuery extends BidProjectQuery {
  page_no: number;
  page_size: number;
}

const BidProjectAPI = {
  create(body: BidProjectCreatePayload) {
    return request<ApiResponse<BidProjectOut>>({
      url: API_PATH,
      method: "post",
      data: body,
    });
  },

  page(query: BidProjectPageQuery) {
    return request<ApiResponse<PageResult<BidProjectOut>>>({
      url: `${API_PATH}/page`,
      method: "get",
      params: query,
    });
  },

  detail(id: number) {
    return request<ApiResponse<BidProjectOut>>({
      url: `${API_PATH}/${id}`,
      method: "get",
    });
  },

  update(id: number, body: BidProjectUpdatePayload) {
    return request<ApiResponse<BidProjectOut>>({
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
};

export default BidProjectAPI;
