/**
 * 商务格式件接口。
 *
 * 路径与后端 `backend/app/modules/bid/part/controller.py` 对齐（前缀 `/bid/parts`）：
 * - `POST   /bid/parts/upload`            上传格式件（multipart，同步解析并返回含空位清单的详情）
 * - `GET    /bid/parts/page`               分页查询格式件
 * - `GET    /bid/parts/profile`            查询投标主体档案
 * - `PUT    /bid/parts/profile`            维护投标主体档案（全量替换）
 * - `GET    /bid/parts/{id}`               格式件详情（含空位清单）
 * - `DELETE /bid/parts/{id}`               删除格式件（含空位与产物）
 * - `POST   /bid/parts/{id}/reparse`       重新解析空位（同步返回新清单）
 * - `GET    /bid/parts/{id}/slots`         查询空位清单
 * - `PUT    /bid/parts/{id}/slots`         批量保存空位值
 * - `POST   /bid/parts/{id}/fill`          写回格式件（三层自检）
 * - `GET    /bid/parts/{id}/download`      下载写回产物 docx
 */
import { request } from "@utils";
import type {
  BidPartDocDetail,
  BidPartDocOut,
  BidPartFillResult,
  BidPartProfile,
  BidPartQuery,
  BidPartSlotOut,
  BidPartSlotsUpdatePayload,
} from "./types";

const API_PATH = "/bid/parts";

export interface BidPartPageQuery extends BidPartQuery {
  page_no: number;
  page_size: number;
  order_by?: unknown;
}

const BidPartAPI = {
  /** 上传格式件原件（docx）：后端同步解析空位并返回含 slots 的详情 */
  upload(body: FormData) {
    return request<ApiResponse<BidPartDocDetail>>({
      url: `${API_PATH}/upload`,
      method: "post",
      data: body,
      headers: { "Content-Type": "multipart/form-data" },
    });
  },

  page(query: BidPartPageQuery) {
    return request<ApiResponse<PageResult<BidPartDocOut>>>({
      url: `${API_PATH}/page`,
      method: "get",
      params: query,
    });
  },

  /** 投标主体档案：enterprise_fact 值来源的取值字典 */
  profile(projectId: number) {
    return request<ApiResponse<BidPartProfile>>({
      url: `${API_PATH}/profile`,
      method: "get",
      params: { project_id: projectId },
    });
  },

  /** 维护投标主体档案（全量替换键值对） */
  updateProfile(projectId: number, body: BidPartProfile) {
    return request<ApiResponse<BidPartProfile>>({
      url: `${API_PATH}/profile`,
      method: "put",
      params: { project_id: projectId },
      data: body,
    });
  },

  /** 格式件详情（含空位清单） */
  detail(id: number) {
    return request<ApiResponse<BidPartDocDetail>>({
      url: `${API_PATH}/${id}`,
      method: "get",
    });
  },

  /** 删除格式件（物理删除：空位 + 格式件 + 产物） */
  remove(id: number) {
    return request<ApiResponse<null>>({
      url: `${API_PATH}/${id}`,
      method: "delete",
    });
  },

  /** 重新解析空位：同步返回新空位清单 */
  reparse(id: number) {
    return request<ApiResponse<BidPartDocDetail>>({
      url: `${API_PATH}/${id}/reparse`,
      method: "post",
    });
  },

  slots(id: number) {
    return request<ApiResponse<BidPartSlotOut[]>>({
      url: `${API_PATH}/${id}/slots`,
      method: "get",
    });
  },

  /** 批量保存空位值（人工映射 / 确认状态） */
  updateSlots(id: number, body: BidPartSlotsUpdatePayload) {
    return request<ApiResponse<BidPartSlotOut[]>>({
      url: `${API_PATH}/${id}/slots`,
      method: "put",
      data: body,
    });
  },

  /** 写回格式件：只写 mapped 空位，返回写回数与三层自检结果 */
  fill(id: number) {
    return request<ApiResponse<BidPartFillResult>>({
      url: `${API_PATH}/${id}/fill`,
      method: "post",
    });
  },

  /** 写回产物下载：二进制流，文件名取 Content-Disposition */
  download(id: number) {
    return request<Blob>({
      url: `${API_PATH}/${id}/download`,
      method: "get",
      responseType: "blob",
    });
  },
};

export default BidPartAPI;
