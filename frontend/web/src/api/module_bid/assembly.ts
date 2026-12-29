/**
 * 整册装配接口。
 *
 * 路径与后端 `backend/app/modules/bid/assembly/controller.py` 对齐（前缀 `/bid/assembly`）：
 * - `POST   /bid/assembly/tasks`                         创建装配任务
 * - `GET    /bid/assembly/tasks/page`                   分页查询装配任务
 * - `GET    /bid/assembly/tasks/{task_id}`              装配任务详情
 * - `POST   /bid/assembly/tasks/{task_id}/retry`         重试装配任务
 * - `GET    /bid/assembly/tasks/{task_id}/download`      下载装配产物
 * - `DELETE /bid/assembly/tasks/{task_id}`              删除装配任务
 */
import { request, type ExtendedRequestConfig } from "@utils";
import type {
  BidAssemblyTaskCreatePayload,
  BidAssemblyTaskDetail,
  BidAssemblyTaskOut,
  BidAssemblyTaskQuery,
} from "./types";

const API_PATH = "/bid/assembly/tasks";

export interface BidAssemblyPageQuery extends BidAssemblyTaskQuery {
  page_no: number;
  page_size: number;
  order_by?: unknown;
}

const BidAssemblyAPI = {
  create(body: BidAssemblyTaskCreatePayload) {
    const config: ExtendedRequestConfig = {
      url: API_PATH,
      method: "post",
      data: body,
      showSuccessMessage: false,
    };
    return request<ApiResponse<BidAssemblyTaskOut>>(config);
  },

  page(query: BidAssemblyPageQuery) {
    return request<ApiResponse<PageResult<BidAssemblyTaskOut>>>({
      url: `${API_PATH}/page`,
      method: "get",
      params: query,
    });
  },

  detail(taskId: number) {
    return request<ApiResponse<BidAssemblyTaskDetail>>({
      url: `${API_PATH}/${taskId}`,
      method: "get",
    });
  },

  retry(taskId: number) {
    const config: ExtendedRequestConfig = {
      url: `${API_PATH}/${taskId}/retry`,
      method: "post",
      showSuccessMessage: false,
    };
    return request<ApiResponse<BidAssemblyTaskOut>>(config);
  },

  download(taskId: number) {
    return request<Blob>({
      url: `${API_PATH}/${taskId}/download`,
      method: "get",
      responseType: "blob",
    });
  },

  remove(taskId: number) {
    const config: ExtendedRequestConfig = {
      url: `${API_PATH}/${taskId}`,
      method: "delete",
      showSuccessMessage: false,
    };
    return request<ApiResponse<null>>(config);
  },
};

export default BidAssemblyAPI;
